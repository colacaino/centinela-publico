"use strict";

const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {getMessaging} = require("firebase-admin/messaging");
const logger = require("firebase-functions/logger");
const {LEVEL_LABELS, STATES, TERMINAL_STATES} = require("./constants");
const {configFromSnapshot, configRef, recipientRoles} = require("./config");
const {addEvent} = require("./events");
const {scheduleIncidentTasks} = require("./tasks");
const {discardStaleDispatch, EXPIRED_DISPATCH} = require("./dispatch_guard");

const MAX_MULTICAST = 500;
const NOTICE_TTL_MS = 60 * 60 * 1000;
const PACKAGE_NAME = "com.example.centinela";
const INVALID_TOKEN_CODES = Object.freeze([
  "messaging/invalid-registration-token",
  "messaging/registration-token-not-registered",
]);

async function claimDispatch(db, incidentRef, dispatchRef) {
  return db.runTransaction(async (transaction) => {
    const [incidentSnapshot, dispatchSnapshot] = await Promise.all([
      transaction.get(incidentRef),
      transaction.get(dispatchRef),
    ]);
    if (!incidentSnapshot.exists) return {claimed: false, reason: "missing"};
    const incident = incidentSnapshot.data();
    // Un reintento tardío del trigger nunca toca un incidente reconocido o cerrado.
    if (TERMINAL_STATES.includes(incident.estado) || incident.estado === STATES.ACKNOWLEDGED) {
      return {claimed: false, reason: "not_pending"};
    }
    if (dispatchSnapshot.exists && ["COMPLETED", EXPIRED_DISPATCH].includes(dispatchSnapshot.data().status)) {
      return {claimed: false, reason: "completed"};
    }
    if (dispatchSnapshot.exists && dispatchSnapshot.data().status === "IN_PROGRESS") {
      const updatedAt = dispatchSnapshot.data().updatedAt;
      if (updatedAt && Date.now() - updatedAt.toMillis() < 45_000) {
        throw new Error("dispatch_already_in_progress");
      }
    }
    const now = Timestamp.now();
    if (!incident.expiresAt || incident.expiresAt.toMillis() <= now.toMillis()) {
      transaction.update(incidentRef, {
        estado: STATES.EXPIRED,
        fanoutStatus: "SKIPPED_EXPIRED",
        fanoutCompletedAt: now,
        updatedAt: now,
      });
      addEvent(transaction, incidentRef, "EXPIRED", incident, {at: now});
      transaction.set(dispatchRef, {status: "COMPLETED", reason: "expired", completedAt: now, updatedAt: now}, {merge: true});
      return {claimed: false, reason: "expired"};
    }
    const attempts = (dispatchSnapshot.exists ? Number(dispatchSnapshot.data().attempts || 0) : 0) + 1;
    transaction.set(dispatchRef, {
      incidentId: incidentRef.id,
      status: "IN_PROGRESS",
      attempts,
      startedAt: now,
      updatedAt: now,
    }, {merge: true});
    transaction.update(incidentRef, {
      fanoutStatus: "IN_PROGRESS",
      fanoutAttempts: attempts,
      fanoutStartedAt: now,
      updatedAt: now,
    });
    return {claimed: true, incident, attempts};
  });
}

// R-2: además de la instalación, el usuario debe seguir activo y con un rol vigente.
async function activeUsers(db, uids, roles) {
  if (!uids.length) return new Set();
  const profiles = await db.getAll(...uids.map((uid) => db.collection("usuarios").doc(uid)));
  return new Set(profiles
      .filter((profile) => profile.exists && profile.data().active === true &&
        (!roles || roles.includes(profile.data().role)))
      .map((profile) => profile.id));
}

async function recipientInstallations(db, incident, roles) {
  if (!roles.length) return new Map();
  const snapshot = await db.collectionGroup("instalaciones")
      .where("sedeId", "==", incident.sedeId)
      .where("role", "in", roles)
      .where("active", "==", true)
      .get();
  const uids = [...new Set(snapshot.docs.map((document) => document.data().uid).filter(Boolean))];
  const allowed = await activeUsers(db, uids, roles);
  const byToken = new Map();
  snapshot.forEach((document) => {
    const installation = document.data();
    const token = typeof installation.fcmToken === "string" ? installation.fcmToken.trim() : "";
    if (!token || installation.uid === incident.emisorUid || !allowed.has(installation.uid)) return;
    if (!byToken.has(token)) byToken.set(token, []);
    byToken.get(token).push(document.ref);
  });
  return byToken;
}

function notificationData(incidentId, incident, type = "INCIDENT_CREATED") {
  const room = String(incident.salaNombreSnapshot || "Sala no informada");
  return {
    schemaVersion: "2",
    type,
    incidentId,
    nivel: String(incident.nivel),
    nivelEfectivo: String(incident.nivelEfectivo || incident.nivel),
    sedeId: String(incident.sedeId),
    salaId: String(incident.salaId || ""),
    salaNombre: room,
    nombreEmisor: String(incident.nombreEmisorSnapshot || "CENTINELA"),
    estado: String(incident.estado),
    createdAtMillis: String(incident.createdAt.toMillis()),
    expiresAtMillis: String(incident.expiresAt.toMillis()),
    simulacro: "true",
    titulo: `SIMULACRO · ${LEVEL_LABELS[incident.nivel] || "Alerta CENTINELA"}`,
    cuerpo: `${room} · ${incident.nombreEmisorSnapshot || "CENTINELA"}`,
    click_action: "FLUTTER_NOTIFICATION_CLICK",
  };
}

async function deactivateInvalidTokens(db, invalidEntries) {
  for (let offset = 0; offset < invalidEntries.length; offset += 450) {
    const batch = db.batch();
    invalidEntries.slice(offset, offset + 450).forEach(({ref}) => {
      batch.set(ref, {active: false, fcmToken: null, invalidatedAt: Timestamp.now(), updatedAt: Timestamp.now()}, {merge: true});
    });
    await batch.commit();
  }
}

async function multicast(db, recipients, data, ttlMillis) {
  const tokens = [...recipients.keys()];
  let successCount = 0;
  let failureCount = 0;
  const invalidEntries = [];
  for (let offset = 0; offset < tokens.length; offset += MAX_MULTICAST) {
    const chunk = tokens.slice(offset, offset + MAX_MULTICAST);
    const response = await getMessaging().sendEachForMulticast({
      tokens: chunk,
      data,
      android: {priority: "high", ttl: ttlMillis, restrictedPackageName: PACKAGE_NAME},
    });
    successCount += response.successCount;
    failureCount += response.failureCount;
    response.responses.forEach((result, index) => {
      if (!result.success && INVALID_TOKEN_CODES.includes(result.error && result.error.code)) {
        (recipients.get(chunk[index]) || []).forEach((ref) => invalidEntries.push({ref}));
      }
    });
  }
  if (invalidEntries.length) await deactivateInvalidTokens(db, invalidEntries);
  return {recipients: tokens.length, successCount, failureCount, invalidTokens: invalidEntries.length};
}

// Envía una alerta a los roles indicados. El mensaje vive lo que dura el plazo de vencimiento.
async function sendIncidentPush(db, incidentId, incident, roles, config, type) {
  const recipients = await recipientInstallations(db, incident, roles);
  return multicast(db, recipients, notificationData(incidentId, incident, type), config.vencimientoSeg * 1000);
}

// HU-24: avisa a los receptores que la alerta ya no está activa, aunque no la tengan abierta.
async function closedNotice(db, incidentId, incident, config) {
  const recipients = await recipientInstallations(db, incident, recipientRoles(config, incident.nivelEfectivo));
  const cancelled = incident.estado === STATES.CANCELLED;
  return multicast(db, recipients, {
    schemaVersion: "2",
    type: "INCIDENT_CLOSED",
    incidentId,
    estado: String(incident.estado),
    titulo: cancelled ? "Alerta cancelada" : "Alerta vencida",
    cuerpo: `${incident.salaNombreSnapshot || "Sala no informada"}: ya no está activa.`,
  }, NOTICE_TTL_MS);
}

// Aviso informativo a usuarios específicos, sin alarma (contraparte o emisor).
async function sendNoticeToUsers(db, uids, data) {
  const unique = [...new Set((uids || []).filter(Boolean))];
  if (!unique.length) return {recipients: 0};
  const allowed = await activeUsers(db, unique);
  const recipients = new Map();
  for (const uid of allowed) {
    const installations = await db.collection("usuarios").doc(uid).collection("instalaciones")
        .where("active", "==", true)
        .get();
    installations.docs.forEach((document) => {
      const token = document.data().fcmToken;
      if (typeof token === "string" && token.trim()) recipients.set(token.trim(), [document.ref]);
    });
  }
  return multicast(db, recipients, {schemaVersion: "2", ...data}, NOTICE_TTL_MS);
}

async function executeNotificationDispatch(event) {
  const snapshot = event.data;
  if (!snapshot) return;
  const db = getFirestore();
  const incidentRef = snapshot.ref;
  const dispatchRef = db.collection("despachosNotificacion").doc(incidentRef.id);
  const claim = await claimDispatch(db, incidentRef, dispatchRef);
  if (!claim.claimed) {
    logger.info("incident_dispatch_skipped", {incidentId: incidentRef.id, reason: claim.reason});
    return;
  }

  const incident = claim.incident;
  const config = configFromSnapshot(await configRef(db, incident.sedeId).get());
  // Solo quien obtuvo el despacho programa tareas, antes de enviar FCM.
  // Los IDs de tareas siguen siendo estables en cada reintento.
  await scheduleIncidentTasks(incidentRef.id, incident, config);
  const result = await sendIncidentPush(
      db, incidentRef.id, incident, recipientRoles(config, incident.nivelEfectivo), config, "INCIDENT_CREATED",
  );

  const completedAt = Timestamp.now();
  await db.runTransaction(async (transaction) => {
    const current = await transaction.get(incidentRef);
    if (current.exists) {
      const update = {
        fanoutStatus: "COMPLETED",
        deliveredCount: result.successCount,
        failedCount: result.failureCount,
        notifiedAt: completedAt,
        fanoutCompletedAt: completedAt,
        updatedAt: completedAt,
      };
      if (current.data().estado === STATES.CREATED) update.estado = STATES.NOTIFIED;
      transaction.update(incidentRef, update);
      addEvent(transaction, incidentRef, "NOTIFIED", incident, {
        at: completedAt,
        deliveredCount: result.successCount,
        failedCount: result.failureCount,
        recipientInstallations: result.recipients,
      });
    }
    transaction.set(dispatchRef, {
      status: "COMPLETED",
      successCount: result.successCount,
      failureCount: result.failureCount,
      recipientInstallations: result.recipients,
      completedAt,
      updatedAt: completedAt,
    }, {merge: true});
  });
  logger.info("incident_dispatched", {
    incidentId: incidentRef.id,
    siteId: incident.sedeId,
    level: incident.nivel,
    attempt: claim.attempts,
    ...result,
  });
}

async function notifyCreatedIncident(event) {
  if (!event.data) return;
  if (await discardStaleDispatch(event, getFirestore())) return;
  try {
    return await executeNotificationDispatch(event);
  } catch (error) {
    if (String(error.message) === "dispatch_already_in_progress") throw error;
    const snapshot = event.data;
    if (snapshot) {
      const now = Timestamp.now();
      await Promise.allSettled([
        snapshot.ref.set({fanoutStatus: "FAILED_RETRYABLE", updatedAt: now}, {merge: true}),
        getFirestore().collection("despachosNotificacion").doc(snapshot.id).set({
          status: "FAILED",
          errorCode: String(error.code || "unknown").slice(0, 120),
          updatedAt: now,
        }, {merge: true}),
      ]);
      logger.error("incident_dispatch_failed", {
        incidentId: snapshot.id,
        errorCode: error.code || "unknown",
      });
    }
    throw error;
  }
}

module.exports = {
  notifyCreatedIncident,
  notificationData,
  recipientInstallations,
  sendIncidentPush,
  sendNoticeToUsers,
  closedNotice,
  claimDispatch,
};
