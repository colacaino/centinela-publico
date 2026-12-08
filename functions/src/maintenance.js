"use strict";

const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const logger = require("firebase-functions/logger");
const {PENDING_STATES, STATES} = require("./constants");
const {loadSiteConfig, recipientRoles} = require("./config");
const {addEvent} = require("./events");
const {isExpired} = require("./incidents");
const {sendIncidentPush, sendNoticeToUsers, closedNotice} = require("./notifications");

// Margen ante pequeñas diferencias de reloj entre Cloud Tasks y Firestore.
const CLOCK_TOLERANCE_MS = 2_000;

function nextLevel(level) {
  return String(Math.min(3, Number(level) + 1));
}

// Tabla 16: el nivel siguiente recibe la alerta; en el nivel 3 se repite el aviso a todos.
function escalationRoles(config, previousLevel, effectiveLevel) {
  const targets = recipientRoles(config, effectiveLevel);
  if (String(previousLevel) === "3") return targets;
  const previous = recipientRoles(config, previousLevel);
  return targets.filter((role) => !previous.includes(role));
}

// HU-35: a los 90 s sin ACK. Idempotente: si el aviso falló, el reintento lo completa
// sin repetir la transición; y no hace nada si el incidente ya no está pendiente.
// `origen` es "sistema" para la tarea de Cloud Tasks y "barrido" para el respaldo (ADR-022).
async function escalateIncident(incidentId, {origen = "sistema"} = {}) {
  const db = getFirestore();
  const ref = db.collection("incidentes").doc(incidentId);
  const transition = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) return {notify: false, reason: "missing"};
    const incident = snapshot.data();
    if (incident.estado === STATES.ESCALATED) {
      return {notify: !incident.escalationNotifiedAt, incident};
    }
    if (![STATES.CREATED, STATES.NOTIFIED].includes(incident.estado)) {
      return {notify: false, reason: incident.estado};
    }
    const now = Timestamp.now();
    if (isExpired(incident, now.toMillis())) return {notify: false, reason: "expired"};
    const effectiveLevel = nextLevel(incident.nivel);
    const update = {
      estado: STATES.ESCALATED,
      nivelEfectivo: effectiveLevel,
      escaladoAt: now,
      updatedAt: now,
    };
    transaction.update(ref, update);
    addEvent(transaction, ref, "ESCALATED", incident, {
      at: now,
      origen,
      nivelAnterior: incident.nivel,
      nivelEfectivo: effectiveLevel,
    });
    return {notify: true, incident: {...incident, ...update}};
  });
  if (!transition.notify) {
    logger.info("incident_escalation_skipped", {incidentId, reason: transition.reason || "already_notified"});
    return transition;
  }
  const incident = transition.incident;
  const config = await loadSiteConfig(db, incident.sedeId);
  await sendIncidentPush(db, incidentId, incident, escalationRoles(config, incident.nivel, incident.nivelEfectivo), config, "INCIDENT_ESCALATED");
  await sendNoticeToUsers(db, [incident.emisorUid], {
    type: "AVISO_ESCALADA",
    incidentId,
    titulo: "Nadie ha atendido tu alerta",
    cuerpo: "Use el canal habitual. La alerta se avisó también al nivel siguiente.",
  });
  await ref.update({escalationNotifiedAt: Timestamp.now()});
  logger.info("incident_escalated", {incidentId, siteId: incident.sedeId, level: incident.nivelEfectivo, origen});
  return {notify: true};
}

// HU-35: a los 5 min sin atención queda como no atendida.
async function expireIncident(incidentId, {origen = "sistema"} = {}) {
  const db = getFirestore();
  const ref = db.collection("incidentes").doc(incidentId);
  const transition = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) return {expired: false, reason: "missing"};
    const incident = snapshot.data();
    if (!PENDING_STATES.includes(incident.estado)) return {expired: false, reason: incident.estado};
    const now = Timestamp.now();
    if (!isExpired(incident, now.toMillis() + CLOCK_TOLERANCE_MS)) {
      // Una tarea adelantada no debe perder el vencimiento: Cloud Tasks la reintenta.
      throw new Error("expiration_too_early");
    }
    const update = {estado: STATES.EXPIRED, updatedAt: now};
    transaction.update(ref, update);
    addEvent(transaction, ref, "EXPIRED", incident, {at: now, origen});
    return {expired: true, incident: {...incident, ...update}};
  });
  if (!transition.expired) {
    logger.info("incident_expiration_skipped", {incidentId, reason: transition.reason});
    return transition;
  }
  // El vencimiento ya quedó registrado; un aviso fallido no debe reintentar la tarea.
  const incident = transition.incident;
  try {
    const config = await loadSiteConfig(db, incident.sedeId);
    await closedNotice(db, incidentId, incident, config);
    await sendNoticeToUsers(db, [incident.emisorUid], {
      type: "AVISO_VENCIDA",
      incidentId,
      titulo: "Tu alerta venció sin atención",
      cuerpo: "Nadie la atendió a tiempo. Use el canal habitual.",
    });
  } catch (error) {
    logger.error("incident_expiration_notice_failed", {incidentId, code: error.code});
  }
  logger.info("incident_expired", {incidentId, siteId: incident.sedeId, origen});
  return {expired: true};
}

module.exports = {nextLevel, escalationRoles, escalateIncident, expireIncident};
