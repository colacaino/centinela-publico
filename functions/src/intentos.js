"use strict";

const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {HttpsError} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const {EMITTER_ROLES} = require("./constants");
const {principal} = require("./authz");
const {loadSiteConfig, retentionFrom, integerInRange} = require("./config");
const {incidentIdFor, validateLevel} = require("./incidents");
const {sendNoticeToUsers} = require("./notifications");
const {idempotencyKey, safeId, sha256} = require("./validation");

const MAX_ATTEMPTS = 50;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_FUTURE_MS = 5 * 60 * 1000;

// La hora la informa el teléfono: se guarda como aproximada y no decide nada.
function reportedTime(value, nowMillis) {
  const millis = Number(value);
  if (!Number.isSafeInteger(millis) || millis < nowMillis - MAX_AGE_MS || millis > nowMillis + MAX_FUTURE_MS) {
    throw new HttpsError("invalid-argument", "La hora del intento no es válida.");
  }
  return Timestamp.fromMillis(millis);
}

function normalizeAttempts(data, nowMillis) {
  const source = data && Array.isArray(data.intentos) ? data.intentos : null;
  if (!source || source.length > MAX_ATTEMPTS) {
    throw new HttpsError("invalid-argument", `intentos debe ser una lista de hasta ${MAX_ATTEMPTS} elementos.`);
  }
  return source.map((attempt) => ({
    intentoId: safeId(attempt && attempt.intentoId, "intentoId"),
    idempotencyKey: idempotencyKey(attempt.idempotencyKey),
    nivel: validateLevel(attempt.nivel),
    salaId: safeId(attempt.salaId, "salaId"),
    ocurridoAt: reportedTime(attempt.ocurridoAtMillis, nowMillis),
  }));
}

// HU-33 y SP1.4: informa intentos que no alcanzaron a enviarse. Nunca crea una alerta,
// porque una alerta tardía movilizaría al personal hacia algo que ya terminó.
async function reportUndeliveredAttempts(request) {
  const actor = principal(request, EMITTER_ROLES);
  const data = request.data || {};
  const nowMillis = Date.now();
  const attempts = normalizeAttempts(data, nowMillis);
  const overflow = data.desbordados === undefined ? 0 : integerInRange(data.desbordados, "desbordados", 0, 100000);
  const db = getFirestore();
  const collection = db.collection("intentosNoEntregados");
  const config = await loadSiteConfig(db, actor.siteId);
  const refs = attempts.map((attempt) => collection.doc(`int_${sha256(`${actor.uid}:${attempt.intentoId}`).slice(0, 40)}`));
  const roomRefs = attempts.map((attempt) => db.collection("sedes").doc(actor.siteId).collection("salas").doc(attempt.salaId));
  // Si el último reintento alcanzó a llegar, la alerta ya existe y no hubo intento fallido.
  const incidentRefs = attempts.map((attempt) => db.collection("incidentes").doc(incidentIdFor(actor.uid, attempt.idempotencyKey)));
  const [existing, rooms, incidents] = attempts.length ? await Promise.all([
    db.getAll(...refs),
    db.getAll(...roomRefs),
    db.getAll(...incidentRefs),
  ]) : [[], [], []];
  const now = Timestamp.fromMillis(nowMillis);
  const base = {
    sedeId: actor.siteId,
    origen: "app",
    emisorUid: actor.uid,
    nombreEmisorSnapshot: actor.name,
    informadoAt: now,
    retentionDeleteAt: retentionFrom(config, nowMillis),
  };
  const batch = db.batch();
  let registered = 0;
  let alreadyCreated = 0;
  attempts.forEach((attempt, index) => {
    if (existing[index].exists) return;
    if (incidents[index].exists) {
      alreadyCreated += 1;
      return;
    }
    registered += 1;
    batch.create(refs[index], {
      ...base,
      tipo: "INTENTO_NO_ENTREGADO",
      intentoId: attempt.intentoId,
      nivel: attempt.nivel,
      salaId: attempt.salaId,
      salaNombreSnapshot: rooms[index].exists ? String(rooms[index].data().nombre || attempt.salaId) : attempt.salaId,
      ocurridoAt: attempt.ocurridoAt,
    });
  });
  if (overflow > 0) {
    batch.create(collection.doc(), {...base, tipo: "DESBORDE_INTENTOS", cantidad: overflow, ocurridoAt: now});
  }
  await batch.commit();
  logger.info("undelivered_attempts_reported", {siteId: actor.siteId, registered, alreadyCreated, overflow});
  if (registered > 0 || overflow > 0) {
    // El registro ya quedó guardado: si el aviso falla, no se debe perder ni repetir.
    await sendNoticeToUsers(db, config.contraparteUids, {
      type: "INTENTOS_NO_ENTREGADOS",
      sedeId: actor.siteId,
      cantidad: String(registered + overflow),
      titulo: "Intentos de alerta no entregados",
      cuerpo: `${registered + overflow} intento(s) no alcanzaron a enviarse. Revísalos en el panel.`,
    }).catch((error) => logger.error("attempt_notice_failed", {siteId: actor.siteId, code: error.code}));
  }
  return {registrados: registered, yaCreados: alreadyCreated, desbordados: overflow};
}

module.exports = {reportUndeliveredAttempts, normalizeAttempts};
