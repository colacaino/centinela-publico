"use strict";

const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const logger = require("firebase-functions/logger");
const {PENDING_STATES, STATES} = require("./constants");
const {loadSiteConfig} = require("./config");
const {DEVICE_STATES, HEARTBEAT_TIMEOUT_MS, addDeviceEvent} = require("./dispositivos");
const {escalateIncident, expireIncident} = require("./maintenance");
const {sendNoticeToUsers} = require("./notifications");
const {findOpenWindow} = require("./ventanas");

// ADR-022: respaldo de Cloud Tasks. Actúa solo cuando el plazo se pasó por más de 2 minutos
// sin que la tarea lo hiciera, y usa las mismas transiciones (transacción y evento).
const GRACE_MS = 2 * 60_000;
const MIN_ESCALATION_MS = 30_000;
const BATCH_LIMIT = 200;

async function sweepIncidents(db, nowMillis) {
  const result = {vencidos: 0, escalados: 0, errores: 0};
  const overdue = await db.collection("incidentes")
      .where("estado", "in", PENDING_STATES)
      .where("expiresAt", "<=", Timestamp.fromMillis(nowMillis - GRACE_MS))
      .limit(BATCH_LIMIT)
      .get();
  for (const document of overdue.docs) {
    try {
      const outcome = await expireIncident(document.id, {origen: "barrido"});
      if (outcome.expired) result.vencidos += 1;
    } catch (error) {
      result.errores += 1;
      logger.error("sweep_expire_failed", {incidentId: document.id, code: error.code || error.message});
    }
  }
  // El plazo de escalamiento depende de la sede; la consulta trae candidatos y se filtra aquí.
  const candidates = await db.collection("incidentes")
      .where("estado", "in", [STATES.CREATED, STATES.NOTIFIED])
      .where("createdAt", "<=", Timestamp.fromMillis(nowMillis - GRACE_MS - MIN_ESCALATION_MS))
      .limit(BATCH_LIMIT)
      .get();
  const configs = new Map();
  for (const document of candidates.docs) {
    const incident = document.data();
    if (!configs.has(incident.sedeId)) configs.set(incident.sedeId, await loadSiteConfig(db, incident.sedeId));
    const dueAt = incident.createdAt.toMillis() + configs.get(incident.sedeId).escalamientoSeg * 1000;
    if (nowMillis < dueAt + GRACE_MS) continue;
    try {
      const outcome = await escalateIncident(document.id, {origen: "barrido"});
      if (outcome.notify) result.escalados += 1;
    } catch (error) {
      result.errores += 1;
      logger.error("sweep_escalate_failed", {incidentId: document.id, code: error.code || error.message});
    }
  }
  return result;
}

// HU-34: dentro de una ventana abierta hace 3 minutos o más, un botón sin señal en 3 minutos
// queda desconectado. Fuera de ventana los botones se retiran, así que no se avisa.
// `siteId` limita el barrido a una sede; lo usan las pruebas para aislar sus datos.
async function sweepDevices(db, nowMillis, {siteId = null} = {}) {
  const result = {desconectados: 0};
  let query = db.collection("dispositivos").where("active", "==", true);
  if (siteId) query = query.where("sedeId", "==", siteId);
  const devices = await query.get();
  const windows = new Map();
  for (const document of devices.docs) {
    const device = document.data();
    if (device.estado === DEVICE_STATES.REVOKED || device.conectado === false) continue;
    if (!windows.has(device.sedeId)) windows.set(device.sedeId, await findOpenWindow(null, db, device.sedeId, nowMillis));
    const window = windows.get(device.sedeId);
    if (!window) continue;
    const openedAt = Math.max(window.data.inicio.toMillis(), window.data.abiertaAt ? window.data.abiertaAt.toMillis() : 0);
    if (nowMillis - openedAt < HEARTBEAT_TIMEOUT_MS) continue;
    const lastSeen = device.lastSeenAt ? device.lastSeenAt.toMillis() : 0;
    if (nowMillis - lastSeen < HEARTBEAT_TIMEOUT_MS) continue;
    const config = await loadSiteConfig(db, device.sedeId);
    const marked = await db.runTransaction(async (transaction) => {
      const fresh = await transaction.get(document.ref);
      const current = fresh.data();
      const seen = current.lastSeenAt ? current.lastSeenAt.toMillis() : 0;
      // Una señal de vida pudo llegar mientras tanto.
      if (current.conectado === false || current.active !== true || nowMillis - seen < HEARTBEAT_TIMEOUT_MS) return false;
      const update = {conectado: false, desconectadoAt: Timestamp.fromMillis(nowMillis), updatedAt: Timestamp.fromMillis(nowMillis)};
      if (current.estado === DEVICE_STATES.ACTIVE) update.estado = DEVICE_STATES.DISCONNECTED;
      transaction.update(document.ref, update);
      addDeviceEvent(transaction, document.ref, "DESCONECTADO", current, config, nowMillis, {
        origen: "barrido",
        ultimaSenalAt: current.lastSeenAt || null,
        ventanaId: window.id,
      });
      return true;
    });
    if (!marked) continue;
    result.desconectados += 1;
    await sendNoticeToUsers(db, config.contraparteUids, {
      type: "BOTON_DESCONECTADO",
      sedeId: device.sedeId,
      dispositivoId: document.id,
      titulo: "Botón sin conexión",
      cuerpo: `${device.nombre || document.id} no envía señal hace más de 3 minutos. Use el canal habitual y revíselo.`,
    }).catch((error) => logger.error("sweep_device_notice_failed", {deviceId: document.id, code: error.code}));
  }
  return result;
}

async function runSweep(nowMillis = Date.now()) {
  const db = getFirestore();
  const incidents = await sweepIncidents(db, nowMillis);
  const devices = await sweepDevices(db, nowMillis);
  // Horarios de simulacro: deja creadas las ventanas de hoy y mañana.
  const {materializeSchedules} = require("./horarios");
  const schedules = await materializeSchedules(db, nowMillis);
  const result = {...incidents, ...devices, ...schedules};
  logger.info("sweep_completed", result);
  return result;
}

module.exports = {GRACE_MS, runSweep, sweepIncidents, sweepDevices};
