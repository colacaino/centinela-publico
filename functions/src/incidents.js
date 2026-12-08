"use strict";

const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {HttpsError} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const {
  EMITTER_ROLES,
  LEVELS,
  LEVEL_LABELS,
  PENDING_STATES,
  STATES,
} = require("./constants");
const {principal, requireSameSite} = require("./authz");
const {
  configFromSnapshot,
  configRef,
  materializeConfigIfMissing,
  recipientRoles,
  retentionFrom,
} = require("./config");
const {addEvent} = require("./events");
const {requireOpenWindow} = require("./ventanas");
const {
  safeId,
  requiredString,
  idempotencyKey,
  requestFingerprint,
  sha256,
} = require("./validation");

const RATE_WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 10;
const MIN_INTERVAL_MS = 3_000;
// La app reintenta durante 60 s; un valor mayor no proviene de un reintento real.
const MAX_REPORTED_DELAY_SECONDS = 120;

function validateLevel(value) {
  const level = String(value || "");
  if (!LEVELS.includes(level)) {
    throw new HttpsError("invalid-argument", "nivel debe ser 1, 2 o 3.");
  }
  return level;
}

function reportedDelay(value) {
  const delay = Number(value);
  return Number.isSafeInteger(delay) && delay > 0 && delay <= MAX_REPORTED_DELAY_SECONDS ? delay : null;
}

function normalizeIncidentRequest(data) {
  const source = data || {};
  if (!source.salaId) {
    throw new HttpsError("invalid-argument", "Debes seleccionar una sala.", {motivo: "SALA_OBLIGATORIA"});
  }
  return {
    level: validateLevel(source.nivel),
    roomId: safeId(source.salaId, "salaId"),
    idempotencyKey: idempotencyKey(source.idempotencyKey),
    // Lo informa el teléfono, así que es un dato no confiable: nunca decide nada.
    delaySeconds: reportedDelay(source.retrasoEnvioSeg),
  };
}

function incidentIdFor(scope, key) {
  return `inc_${sha256(`${scope}:${key}`).slice(0, 40)}`;
}

function rateLimitValue(snapshot, nowMillis) {
  const previous = snapshot.exists && Array.isArray(snapshot.data().timestamps) ?
    snapshot.data().timestamps.filter((item) => Number.isFinite(item) && item > nowMillis - RATE_WINDOW_MS) : [];
  const last = previous.length ? previous[previous.length - 1] : 0;
  if (nowMillis - last < MIN_INTERVAL_MS || previous.length >= MAX_PER_WINDOW) {
    throw new HttpsError("resource-exhausted", "Demasiadas solicitudes; espera unos segundos.", {motivo: "FRECUENCIA"});
  }
  previous.push(nowMillis);
  return {timestamps: previous, updatedAt: Timestamp.fromMillis(nowMillis)};
}

async function roomSnapshot(transaction, db, siteId, roomId) {
  const roomRef = db.collection("sedes").doc(siteId).collection("salas").doc(roomId);
  const snapshot = await transaction.get(roomRef);
  if (!snapshot.exists || snapshot.data().active === false) {
    throw new HttpsError("failed-precondition", "La sala no existe o está inactiva.", {motivo: "SALA_INVALIDA"});
  }
  return {id: roomId, name: String(snapshot.data().nombre || roomId).slice(0, 120)};
}

// Documento de incidente común a la app y al botón. Todos los incidentes del piloto
// son simulacros, y lo decide siempre el servidor (decisión J6).
function buildIncident({level, siteId, room, origin, emitterUid, emitterName, deviceId, nowMillis, config, fingerprint, delaySeconds, windowId}) {
  const createdAt = Timestamp.fromMillis(nowMillis);
  return {
    schemaVersion: 2,
    nivel: level,
    nivelEfectivo: level,
    etiqueta: LEVEL_LABELS[level],
    sedeId: siteId,
    salaId: room.id,
    salaNombreSnapshot: room.name,
    origen: origin,
    emisorUid: emitterUid,
    nombreEmisorSnapshot: emitterName,
    dispositivoId: deviceId,
    simulacro: true,
    ventanaId: windowId,
    estado: STATES.CREATED,
    createdAt,
    expiresAt: Timestamp.fromMillis(nowMillis + config.vencimientoSeg * 1000),
    retentionDeleteAt: retentionFrom(config, nowMillis),
    retrasoEnvioSeg: delaySeconds || null,
    escaladoAt: null,
    acknowledgedAt: null,
    acknowledgedBy: null,
    acknowledgedByName: null,
    acknowledgedByRole: null,
    resolvedAt: null,
    resolvedBy: null,
    resolutionReason: null,
    cancelledAt: null,
    cancelledBy: null,
    cancellationReason: null,
    fanoutStatus: "PENDING",
    fanoutAttempts: 0,
    deliveredCount: 0,
    failedCount: 0,
    requestFingerprint: fingerprint,
    updatedAt: createdAt,
  };
}

async function createIncident(request) {
  const actor = principal(request, EMITTER_ROLES);
  const input = normalizeIncidentRequest(request.data);
  const db = getFirestore();
  const incidentId = incidentIdFor(actor.uid, input.idempotencyKey);
  const incidentRef = db.collection("incidentes").doc(incidentId);
  const rateRef = db.collection("limites").doc(`usuario_${actor.uid}`);
  const nowMillis = Date.now();
  const fingerprint = requestFingerprint({nivel: input.level, salaId: input.roomId});

  const result = await db.runTransaction(async (transaction) => {
    const existing = await transaction.get(incidentRef);
    if (existing.exists) {
      if (existing.data().requestFingerprint !== fingerprint) {
        throw new HttpsError("already-exists", "La clave de idempotencia ya se usó con otros datos.");
      }
      return {incidentId, duplicate: true, state: existing.data().estado};
    }

    const [rateSnapshot, configSnapshot] = await Promise.all([
      transaction.get(rateRef),
      transaction.get(configRef(db, actor.siteId)),
    ]);
    // HU-36 y CP-36: fuera de una ventana abierta se rechaza toda emisión.
    const windowId = await requireOpenWindow(transaction, db, actor.siteId, nowMillis);
    const room = await roomSnapshot(transaction, db, actor.siteId, input.roomId);
    const rateValue = rateLimitValue(rateSnapshot, nowMillis);
    const config = configFromSnapshot(configSnapshot);
    const incident = buildIncident({
      level: input.level,
      siteId: actor.siteId,
      room,
      origin: "app",
      emitterUid: actor.uid,
      emitterName: actor.name,
      deviceId: null,
      nowMillis,
      config,
      fingerprint,
      delaySeconds: input.delaySeconds,
      windowId,
    });
    materializeConfigIfMissing(transaction, db, actor.siteId, configSnapshot);
    transaction.set(rateRef, rateValue);
    transaction.create(incidentRef, incident);
    addEvent(transaction, incidentRef, "CREATED", incident, {
      at: incident.createdAt,
      actorUid: actor.uid,
      actorRole: actor.role,
      origen: "app",
    });
    return {
      incidentId,
      duplicate: false,
      state: STATES.CREATED,
      expiresAt: incident.expiresAt.toMillis(),
      salaNombre: room.name,
    };
  });

  logger.info("incident_created", {
    incidentId,
    siteId: actor.siteId,
    level: input.level,
    duplicate: result.duplicate,
  });
  return result;
}

function incidentIdFrom(data) {
  return safeId(data && data.incidentId, "incidentId");
}

function isExpired(incident, nowMillis) {
  return incident.expiresAt && typeof incident.expiresAt.toMillis === "function" &&
    incident.expiresAt.toMillis() <= nowMillis;
}

function clientTelemetry(data) {
  const source = data && typeof data.telemetry === "object" && data.telemetry !== null ? data.telemetry : {};
  const result = {};
  const now = Date.now();
  const minimum = now - 24 * 60 * 60 * 1000;
  const maximum = now + 5 * 60 * 1000;
  for (const [inputName, outputName] of [
    ["receivedAtMillis", "clientReceivedAt"],
    ["notificationPresentedAtMillis", "clientNotificationPresentedAt"],
    ["alarmPresentedAtMillis", "clientAlarmPresentedAt"],
  ]) {
    const value = Number(source[inputName]);
    if (Number.isSafeInteger(value) && value >= minimum && value <= maximum) {
      result[outputName] = Timestamp.fromMillis(value);
    }
  }
  if (source.installationId !== undefined && source.installationId !== null && source.installationId !== "") {
    result.installationId = safeId(source.installationId, "telemetry.installationId");
  }
  return result;
}

async function acknowledgeIncident(request) {
  const actor = principal(request);
  const incidentId = incidentIdFrom(request.data);
  const telemetry = clientTelemetry(request.data);
  const db = getFirestore();
  const ref = db.collection("incidentes").doc(incidentId);
  const result = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) throw new HttpsError("not-found", "Incidente no encontrado.");
    const incident = snapshot.data();
    requireSameSite(actor, incident);
    const config = configFromSnapshot(await transaction.get(configRef(db, incident.sedeId)));
    if (!recipientRoles(config, incident.nivelEfectivo).includes(actor.role)) {
      throw new HttpsError("permission-denied", "Tu rol no recibe este nivel.");
    }
    if (incident.emisorUid === actor.uid) {
      throw new HttpsError("permission-denied", "No puedes reconocer tu propia alerta.");
    }
    if (incident.estado === STATES.ACKNOWLEDGED) {
      return {
        incidentId,
        duplicate: true,
        acknowledgedBy: incident.acknowledgedBy,
        acknowledgedByName: incident.acknowledgedByName,
        acknowledgedByRole: incident.acknowledgedByRole,
      };
    }
    if (!PENDING_STATES.includes(incident.estado)) {
      throw new HttpsError("failed-precondition", `No se puede reconocer desde ${incident.estado}.`);
    }
    const now = Timestamp.now();
    if (isExpired(incident, now.toMillis())) {
      transaction.update(ref, {estado: STATES.EXPIRED, updatedAt: now});
      addEvent(transaction, ref, "EXPIRED", incident, {at: now});
      return {incidentId, expired: true};
    }
    transaction.update(ref, {
      estado: STATES.ACKNOWLEDGED,
      acknowledgedAt: now,
      acknowledgedBy: actor.uid,
      acknowledgedByName: actor.name,
      acknowledgedByRole: actor.role,
      updatedAt: now,
    });
    addEvent(transaction, ref, "ACKNOWLEDGED", incident, {
      at: now,
      actorUid: actor.uid,
      actorRole: actor.role,
      origen: "app",
      telemetryServerReceivedAt: now,
      ...telemetry,
    });
    return {
      incidentId,
      duplicate: false,
      acknowledgedBy: actor.uid,
      acknowledgedByName: actor.name,
      acknowledgedByRole: actor.role,
    };
  });
  if (result.expired) throw new HttpsError("deadline-exceeded", "El incidente ya expiró.");
  return result;
}

async function resolveIncident(request) {
  const actor = principal(request);
  const incidentId = incidentIdFrom(request.data);
  const reason = requiredString(request.data && request.data.reason, "reason", 240);
  const db = getFirestore();
  const ref = db.collection("incidentes").doc(incidentId);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) throw new HttpsError("not-found", "Incidente no encontrado.");
    const incident = snapshot.data();
    requireSameSite(actor, incident);
    if (incident.estado === STATES.RESOLVED) return {incidentId, duplicate: true};
    if (incident.estado !== STATES.ACKNOWLEDGED) {
      throw new HttpsError("failed-precondition", "Solo un incidente reconocido puede resolverse.");
    }
    if (actor.role !== "admin" && incident.acknowledgedBy !== actor.uid) {
      throw new HttpsError("permission-denied", "Solo quien reconoció el incidente o un administrador puede resolverlo.");
    }
    const now = Timestamp.now();
    transaction.update(ref, {
      estado: STATES.RESOLVED,
      resolvedAt: now,
      resolvedBy: actor.uid,
      resolutionReason: reason,
      updatedAt: now,
    });
    addEvent(transaction, ref, "RESOLVED", incident, {
      at: now, actorUid: actor.uid, actorRole: actor.role, origen: "app", reason,
    });
    return {incidentId, duplicate: false};
  });
}

async function cancelIncident(request) {
  const actor = principal(request);
  const incidentId = incidentIdFrom(request.data);
  const reason = requiredString(request.data && request.data.reason, "reason", 240);
  const db = getFirestore();
  const ref = db.collection("incidentes").doc(incidentId);
  const result = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) throw new HttpsError("not-found", "Incidente no encontrado.");
    const incident = snapshot.data();
    requireSameSite(actor, incident);
    if (incident.estado === STATES.CANCELLED) return {incidentId, duplicate: true};
    if (!PENDING_STATES.includes(incident.estado)) {
      throw new HttpsError("failed-precondition", "La alerta ya no puede cancelarse; contacta a quien la atiende.");
    }
    if (actor.role !== "admin" && incident.emisorUid !== actor.uid) {
      throw new HttpsError("permission-denied", "Solo el emisor o un administrador puede cancelar.");
    }
    const now = Timestamp.now();
    transaction.update(ref, {
      estado: STATES.CANCELLED,
      cancelledAt: now,
      cancelledBy: actor.uid,
      cancellationReason: reason,
      updatedAt: now,
    });
    addEvent(transaction, ref, "CANCELLED", incident, {
      at: now, actorUid: actor.uid, actorRole: actor.role, origen: "app", reason,
    });
    return {incidentId, duplicate: false, incident: {...incident, estado: STATES.CANCELLED}};
  });
  if (result.duplicate) return result;
  // HU-24: los receptores lo ven aunque no tengan la alerta abierta. La cancelación ya
  // quedó registrada, así que un aviso fallido no debe informarse como error al emisor.
  try {
    const {closedNotice} = require("./notifications");
    const config = configFromSnapshot(await configRef(db, result.incident.sedeId).get());
    await closedNotice(db, incidentId, result.incident, config);
  } catch (error) {
    logger.error("incident_cancel_notice_failed", {incidentId, code: error.code});
  }
  return {incidentId, duplicate: false};
}

module.exports = {
  createIncident,
  acknowledgeIncident,
  resolveIncident,
  cancelIncident,
  validateLevel,
  normalizeIncidentRequest,
  buildIncident,
  incidentIdFor,
  isExpired,
  rateLimitValue,
  clientTelemetry,
};
