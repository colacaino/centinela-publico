"use strict";

const {Timestamp} = require("firebase-admin/firestore");
const logger = require("firebase-functions/logger");

const MAX_EVENT_AGE_MS = 10 * 60_000;
const EXPIRED_DISPATCH = "DESPACHO_VENCIDO";

// CloudEvent.time no cambia al reintentar. createTime permite llamadas internas
// con un snapshot real, sin usar updatedAt ni la fecha editable del incidente.
async function discardStaleDispatch(event, db, {nowMillis = Date.now(), logError = logger.error} = {}) {
  const snapshot = event.data;
  if (!snapshot) return false;
  const eventMillis = event.time ? Date.parse(event.time) : snapshot.createTime?.toMillis();
  const validTime = Number.isFinite(eventMillis);
  const eventAgeMs = validTime ? nowMillis - eventMillis : null;
  if (validTime && eventAgeMs <= MAX_EVENT_AGE_MS) return false;

  const incidentId = snapshot.id;
  const reason = validTime ? "event_age_exceeded" : "invalid_event_time";
  logError("incident_dispatch_expired", {incidentId, eventAgeMs, reason});
  const dispatchRef = db.collection("despachosNotificacion").doc(incidentId);
  const now = Timestamp.fromMillis(nowMillis);
  // No recrear incidentes borrados ni sobrescribir un despacho ya completado.
  // La misma clave por incidentId hace idempotente incluso la marca de vencimiento.
  await db.runTransaction(async (transaction) => {
    const [incident, dispatch] = await Promise.all([
      transaction.get(snapshot.ref), transaction.get(dispatchRef),
    ]);
    if (!incident.exists) return;
    if (incident.data().fanoutStatus === "COMPLETED" ||
        (dispatch.exists && ["COMPLETED", EXPIRED_DISPATCH].includes(dispatch.data().status))) return;
    transaction.update(snapshot.ref, {
      fanoutStatus: EXPIRED_DISPATCH,
      fanoutExpiredAt: now,
      fanoutEventAgeMs: eventAgeMs,
      updatedAt: now,
    });
    transaction.set(dispatchRef, {
      incidentId, status: EXPIRED_DISPATCH, reason, eventAgeMs,
      completedAt: now, updatedAt: now,
    }, {merge: true});
  }, {maxAttempts: 3});
  // Solo confirmar el evento después de persistir la marca. Si Firestore falla,
  // se conserva el error para reintentar esa escritura, nunca el envío de FCM.
  return true;
}

module.exports = {MAX_EVENT_AGE_MS, EXPIRED_DISPATCH, discardStaleDispatch};
