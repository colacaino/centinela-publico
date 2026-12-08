"use strict";

const crypto = require("node:crypto");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const logger = require("firebase-functions/logger");
const {TERMINAL_STATES} = require("./constants");
const {configFromSnapshot, configRef, loadSiteConfig, materializeConfigIfMissing, retentionFrom} = require("./config");
const {addEvent} = require("./events");
const {buildIncident, incidentIdFor} = require("./incidents");
const {findOpenWindow} = require("./ventanas");
const {sendNoticeToUsers} = require("./notifications");
const {accessDeviceSecret} = require("./secrets");
const {
  DEVICE_LEVEL,
  DEVICE_STATES,
  REVIEW_THRESHOLD,
  addDeviceEvent,
  connectionUpdate,
  deviceEventData,
  recentAlerts,
} = require("./dispositivos");
const {safeId, idempotencyKey, requestFingerprint, sha256} = require("./validation");

// Protocolo firmado del botón (Bloque D). El tipo de solicitud va dentro de lo firmado,
// así una firma de señal de vida nunca sirve para emitir una alerta.
const PROTOCOL = "centinela-v3";
const KINDS = Object.freeze({ALERT: "alerta", HEARTBEAT: "senal", ATTEMPTS: "intentos"});
const MAX_BODY_BYTES = 8192;
// CP-13: ventana de ±60 s y nonce de un solo uso, que vence a los 10 minutos.
const CLOCK_WINDOW_SECONDS = 60;
const NONCE_TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 50;
const MAX_ATTEMPT_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const NONCE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const FIRMWARE_PATTERN = /^[0-9A-Za-z._+-]{1,32}$/;

class DeviceRequestError extends Error {}

function canonicalRequest(kind, input, payload) {
  return [PROTOCOL, kind, input.deviceId, String(input.timestamp), input.nonce, payload].join("\n");
}

function validSignature(canonical, signature, secret) {
  if (!/^[a-fA-F0-9]{64}$/.test(String(signature || ""))) return false;
  const expected = crypto.createHmac("sha256", secret).update(canonical).digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

function bodyOf(req) {
  return typeof req.body === "object" && req.body !== null && !Array.isArray(req.body) ? req.body : {};
}

function parseBase(body) {
  const deviceId = safeId(body.deviceId, "deviceId");
  const timestamp = Number(body.timestamp);
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) throw new DeviceRequestError("timestamp");
  const nonce = String(body.nonce || "");
  if (!NONCE_PATTERN.test(nonce)) throw new DeviceRequestError("nonce");
  return {deviceId, timestamp, nonce, signature: String(body.signature || "").trim()};
}

// El nivel que envíe el dispositivo se ignora: el servidor lo fija en 2 (decisión D2).
function parseAlert(body) {
  const key = idempotencyKey(body.idempotencyKey);
  return {idempotencyKey: key, canonical: key};
}

// CP-27: las pulsaciones de menos de 2 s se cuentan en el botón y viajan en la señal de vida.
function parseHeartbeat(body) {
  const firmwareVersion = String(body.firmwareVersion || "");
  if (!FIRMWARE_PATTERN.test(firmwareVersion)) throw new DeviceRequestError("firmwareVersion");
  const held = body.mantenido === true;
  const discarded = body.descartadas === undefined ? 0 : Number(body.descartadas);
  if (!Number.isSafeInteger(discarded) || discarded < 0 || discarded > 1000) throw new DeviceRequestError("descartadas");
  return {firmwareVersion, held, discarded, canonical: `${firmwareVersion}\n${held ? 1 : 0}\n${discarded}`};
}

function attemptsCanonical(overflow, attempts) {
  return [String(overflow), ...attempts.map((item) => `${item.idempotencyKey},${item.ocurridoAt}`)].join(";");
}

function parseAttempts(body) {
  if (!Array.isArray(body.intentos) || body.intentos.length > MAX_ATTEMPTS) throw new DeviceRequestError("intentos");
  const attempts = body.intentos.map((item) => {
    const seconds = Number(item && item.ocurridoAt);
    if (!Number.isSafeInteger(seconds) || seconds < 0) throw new DeviceRequestError("ocurridoAt");
    return {idempotencyKey: idempotencyKey(item.idempotencyKey), ocurridoAt: seconds};
  });
  const overflow = body.desbordados === undefined ? 0 : Number(body.desbordados);
  if (!Number.isSafeInteger(overflow) || overflow < 0 || overflow > 100000) throw new DeviceRequestError("desbordados");
  if (!attempts.length && !overflow) throw new DeviceRequestError("vacio");
  return {attempts, overflow, canonical: attemptsCanonical(overflow, attempts)};
}

// La hora la informa el botón; si no es creíble, se guarda sin hora en vez de inventarla.
function attemptTime(seconds, nowMillis) {
  const millis = seconds * 1000;
  if (!seconds || millis < nowMillis - MAX_ATTEMPT_AGE_MS || millis > nowMillis + 5 * 60_000) return null;
  return Timestamp.fromMillis(millis);
}

function authorizedDevice(device) {
  return Boolean(device && device.active === true && device.estado !== DEVICE_STATES.REVOKED &&
    device.sedeId && device.secretId);
}

// Un evento por nonce: repetir la misma solicitud muchas veces deja un solo registro.
async function recordOnce(deviceRef, id, tipo, device, config, nowMillis, fields) {
  try {
    await deviceRef.collection("eventos").doc(id).create(deviceEventData(tipo, device, config, nowMillis, fields));
  } catch (error) {
    if (error.code !== 6 && error.code !== "already-exists") {
      logger.error("device_event_failed", {deviceId: deviceRef.id, tipo, code: error.code});
    }
  }
}

async function notifyCounterpart(db, config, data) {
  try {
    await sendNoticeToUsers(db, config.contraparteUids, data);
  } catch (error) {
    logger.error("device_notice_failed", {type: data.type, code: error.code});
  }
}

// HU-16: una alerta activa por botón; las pulsaciones durante ella solo se registran (KPI-14).
async function alertAction(context) {
  const {transaction, db, deviceRef, device, config, input, nowMillis, markNonce} = context;
  const key = input.payload.idempotencyKey;
  const incidentId = incidentIdFor(`device:${input.deviceId}`, key);
  const incidentRef = db.collection("incidentes").doc(incidentId);
  const fingerprint = requestFingerprint({nivel: DEVICE_LEVEL, dispositivoId: input.deviceId});
  const configSnapshot = await transaction.get(configRef(db, device.sedeId));
  const existing = await transaction.get(incidentRef);
  const activeId = device.alertaActivaId && device.alertaActivaId !== incidentId ? device.alertaActivaId : null;
  const active = activeId ? await transaction.get(db.collection("incidentes").doc(activeId)) : null;
  const window = await findOpenWindow(transaction, db, device.sedeId, nowMillis);
  const room = device.salaId ?
    await transaction.get(db.collection("sedes").doc(device.sedeId).collection("salas").doc(device.salaId)) : null;

  markNonce();
  const now = Timestamp.fromMillis(nowMillis);
  const connection = connectionUpdate(device, nowMillis);
  const deviceUpdate = {...connection.update, updatedAt: now};
  if (connection.reconnected) addDeviceEvent(transaction, deviceRef, "CONECTADO", device, config, nowMillis);

  if (existing.exists) {
    transaction.update(deviceRef, deviceUpdate);
    if (existing.data().requestFingerprint !== fingerprint) {
      return {status: 409, body: {ok: false, code: "idempotency_conflict"}};
    }
    // Reintento del firmware con la misma clave: no crea nada nuevo.
    return {status: 200, body: {ok: true, duplicate: true, incidentId, estado: existing.data().estado}};
  }
  if (active && active.exists && !TERMINAL_STATES.includes(active.data().estado)) {
    addDeviceEvent(transaction, deviceRef, "PULSACION_REPETIDA", device, config, nowMillis, {incidentId: activeId});
    transaction.update(deviceRef, deviceUpdate);
    return {status: 200, body: {ok: true, repetida: true, incidentId: activeId, estado: active.data().estado}};
  }
  if (!window) {
    addDeviceEvent(transaction, deviceRef, "FUERA_VENTANA", device, config, nowMillis);
    transaction.update(deviceRef, deviceUpdate);
    return {status: 409, body: {ok: false, code: "fuera_de_ventana"}};
  }

  const roomName = room && room.exists && room.data().active !== false ?
    String(room.data().nombre || device.salaId).slice(0, 120) : "Ubicación no especificada";
  const siteConfig = configFromSnapshot(configSnapshot);
  const incident = buildIncident({
    level: DEVICE_LEVEL,
    siteId: device.sedeId,
    room: {id: device.salaId || null, name: roomName},
    origin: "dispositivo",
    emitterUid: null,
    emitterName: String(device.nombre || "Botón físico").slice(0, 120),
    deviceId: input.deviceId,
    nowMillis,
    config: siteConfig,
    fingerprint,
    windowId: window.id,
  });
  materializeConfigIfMissing(transaction, db, device.sedeId, configSnapshot);
  transaction.create(incidentRef, incident);
  addEvent(transaction, incidentRef, "CREATED", incident, {
    at: now, actorUid: null, actorRole: null, origen: "dispositivo", dispositivoId: input.deviceId,
  });
  const recent = [...recentAlerts(device, nowMillis), nowMillis];
  Object.assign(deviceUpdate, {alertaActivaId: incidentId, alertasRecientes: recent, ultimaAlertaAt: now});
  const review = recent.length > REVIEW_THRESHOLD && device.estado !== DEVICE_STATES.REVIEW;
  if (review) {
    Object.assign(deviceUpdate, {estado: DEVICE_STATES.REVIEW, revisarDesde: now});
    addDeviceEvent(transaction, deviceRef, "REVISAR", device, config, nowMillis, {alertasEn10Min: recent.length});
  }
  transaction.update(deviceRef, deviceUpdate);
  return {
    status: 200,
    body: {ok: true, duplicate: false, incidentId, expiresAt: incident.expiresAt.toMillis()},
    after: review ? () => notifyCounterpart(db, config, {
      type: "BOTON_REVISAR",
      sedeId: device.sedeId,
      dispositivoId: input.deviceId,
      titulo: "Botón en revisión",
      cuerpo: `${device.nombre || input.deviceId}: más de ${REVIEW_THRESHOLD} alertas en 10 minutos. Revísalo en el panel.`,
    }) : null,
  };
}

// HU-28 y HU-34: la señal de vida cada 60 s. Responde si hay ventana para el LED ámbar.
async function heartbeatAction(context) {
  const {transaction, db, deviceRef, device, config, input, nowMillis, markNonce} = context;
  const window = await findOpenWindow(transaction, db, device.sedeId, nowMillis);
  markNonce();
  const connection = connectionUpdate(device, nowMillis);
  const update = {
    ...connection.update,
    firmwareVersion: input.payload.firmwareVersion,
    updatedAt: Timestamp.fromMillis(nowMillis),
  };
  if (connection.reconnected) addDeviceEvent(transaction, deviceRef, "CONECTADO", device, config, nowMillis);
  if (input.payload.held) {
    addDeviceEvent(transaction, deviceRef, "BOTON_MANTENIDO", device, config, nowMillis, {detalle: "posible trabado"});
  }
  if (input.payload.discarded > 0) {
    addDeviceEvent(transaction, deviceRef, "PULSACION_DESCARTADA", device, config, nowMillis, {cantidad: input.payload.discarded});
  }
  transaction.update(deviceRef, update);
  return {
    status: 200,
    body: {ok: true, ventanaAbierta: Boolean(window), serverTime: nowMillis, estado: update.estado || device.estado},
  };
}

// HU-33: intentos guardados en el botón. Nunca crean una alerta (decisión D4).
async function attemptsAction(context) {
  const {transaction, db, deviceRef, device, config, input, nowMillis, markNonce} = context;
  const {attempts, overflow} = input.payload;
  const collection = db.collection("intentosNoEntregados");
  const attemptRefs = attempts.map((item) => collection.doc(`int_${sha256(`device:${input.deviceId}:${item.idempotencyKey}`).slice(0, 40)}`));
  const incidentRefs = attempts.map((item) => db.collection("incidentes").doc(incidentIdFor(`device:${input.deviceId}`, item.idempotencyKey)));
  const [existing, incidents] = attempts.length ?
    [await transaction.getAll(...attemptRefs), await transaction.getAll(...incidentRefs)] : [[], []];
  const room = device.salaId ?
    await transaction.get(db.collection("sedes").doc(device.sedeId).collection("salas").doc(device.salaId)) : null;

  markNonce();
  const now = Timestamp.fromMillis(nowMillis);
  const connection = connectionUpdate(device, nowMillis);
  if (connection.reconnected) addDeviceEvent(transaction, deviceRef, "CONECTADO", device, config, nowMillis);
  const base = {
    sedeId: device.sedeId,
    salaId: device.salaId || null,
    salaNombreSnapshot: room && room.exists ? String(room.data().nombre || device.salaId) : (device.salaId || null),
    nivel: DEVICE_LEVEL,
    origen: "dispositivo",
    dispositivoId: input.deviceId,
    emisorUid: null,
    nombreEmisorSnapshot: String(device.nombre || "Botón físico").slice(0, 120),
    informadoAt: now,
    retentionDeleteAt: retentionFrom(config, nowMillis),
  };
  let registered = 0;
  let alreadyCreated = 0;
  attempts.forEach((item, index) => {
    if (existing[index].exists) return;
    // ADR-018: si la alerta sí alcanzó a crearse con esa clave, no hubo intento fallido.
    if (incidents[index].exists) {
      alreadyCreated += 1;
      return;
    }
    registered += 1;
    const ocurridoAt = attemptTime(item.ocurridoAt, nowMillis);
    transaction.create(attemptRefs[index], {
      ...base,
      tipo: "INTENTO_NO_ENTREGADO",
      intentoId: item.idempotencyKey,
      ocurridoAt,
      horaConfiable: ocurridoAt !== null,
    });
  });
  if (overflow > 0) {
    transaction.set(collection.doc(`des_${sha256(input.nonce).slice(0, 40)}`), {
      ...base, tipo: "DESBORDE_INTENTOS", cantidad: overflow, ocurridoAt: now, horaConfiable: false,
    });
  }
  addDeviceEvent(transaction, deviceRef, "INTENTOS_INFORMADOS", device, config, nowMillis, {
    registrados: registered, yaCreados: alreadyCreated, desbordados: overflow,
  });
  transaction.update(deviceRef, {...connection.update, updatedAt: now});
  const total = registered + overflow;
  return {
    status: 200,
    body: {ok: true, registrados: registered, yaCreados: alreadyCreated, desbordados: overflow},
    after: total > 0 ? () => notifyCounterpart(db, config, {
      type: "INTENTOS_NO_ENTREGADOS",
      sedeId: device.sedeId,
      cantidad: String(total),
      titulo: "Intentos de alerta no entregados",
      cuerpo: `${device.nombre || input.deviceId}: ${total} intento(s) no alcanzaron a enviarse. Revísalos en el panel.`,
    }) : null,
  };
}

// Orden de validación: forma → dispositivo → firma → hora → nonce → regla del endpoint.
// La firma va antes que la hora y el nonce para que solo se registren eventos auténticos.
function signedEndpoint(kind, parsePayload, action) {
  return async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (req.method !== "POST") {
      res.status(405).json({ok: false, code: "method_not_allowed"});
      return;
    }
    if (Number(req.get("content-length") || 0) > MAX_BODY_BYTES) {
      res.status(413).json({ok: false, code: "payload_too_large"});
      return;
    }
    let input;
    try {
      const body = bodyOf(req);
      input = parseBase(body);
      input.payload = parsePayload(body);
    } catch (error) {
      res.status(400).json({ok: false, code: "invalid_request"});
      return;
    }
    const db = getFirestore();
    const deviceRef = db.collection("dispositivos").doc(input.deviceId);
    try {
      const snapshot = await deviceRef.get();
      const device = snapshot.exists ? snapshot.data() : null;
      if (!authorizedDevice(device)) {
        logger.warn("device_not_authorized", {deviceId: input.deviceId, kind});
        res.status(403).json({ok: false, code: "device_not_authorized"});
        return;
      }
      let secret;
      try {
        secret = await accessDeviceSecret(device.secretId);
      } catch (error) {
        logger.error("device_secret_unavailable", {deviceId: input.deviceId, code: error.code || error.message});
        res.status(403).json({ok: false, code: "device_not_authorized"});
        return;
      }
      if (!validSignature(canonicalRequest(kind, input, input.payload.canonical), input.signature, secret)) {
        logger.warn("device_signature_rejected", {deviceId: input.deviceId, kind});
        res.status(403).json({ok: false, code: "invalid_signature"});
        return;
      }
      const nowMillis = Date.now();
      const config = await loadSiteConfig(db, device.sedeId);
      const nonceHash = sha256(input.nonce);
      const skew = Math.floor(nowMillis / 1000) - input.timestamp;
      if (Math.abs(skew) > CLOCK_WINDOW_SECONDS) {
        await recordOnce(deviceRef, `ts_${nonceHash.slice(0, 40)}`, "TIMESTAMP_VENCIDO", device, config, nowMillis, {
          solicitud: kind, desfaseSeg: skew,
        });
        res.status(401).json({ok: false, code: "stale_request", serverTime: nowMillis});
        return;
      }
      const result = await db.runTransaction(async (transaction) => {
        const nonceRef = deviceRef.collection("nonces").doc(nonceHash);
        const [used, fresh] = await Promise.all([transaction.get(nonceRef), transaction.get(deviceRef)]);
        // CP-13: el nonce se valida ANTES que el duplicado de la clave de idempotencia.
        if (used.exists) return {replay: true};
        const current = fresh.exists ? fresh.data() : null;
        if (!authorizedDevice(current)) return {status: 403, body: {ok: false, code: "device_not_authorized"}};
        const markNonce = () => transaction.create(nonceRef, {
          solicitud: kind,
          usedAt: Timestamp.fromMillis(nowMillis),
          expiresAt: Timestamp.fromMillis(nowMillis + NONCE_TTL_MS),
        });
        return action({transaction, db, deviceRef, device: current, config, input, nowMillis, markNonce});
      });
      if (result.replay) {
        await recordOnce(deviceRef, `replay_${nonceHash.slice(0, 40)}`, "REPLAY_RECHAZADO", device, config, nowMillis, {
          solicitud: kind,
        });
        logger.warn("device_replay_rejected", {deviceId: input.deviceId, kind});
        res.status(409).json({ok: false, code: "replayed_nonce"});
        return;
      }
      if (result.after) await result.after();
      logger.info("device_request", {deviceId: input.deviceId, kind, status: result.status, code: result.body.code || null});
      res.status(result.status).json(result.body);
    } catch (error) {
      logger.error("device_request_failed", {deviceId: input.deviceId, kind, code: error.code || error.message});
      res.status(500).json({ok: false, code: "internal"});
    }
  };
}

const receiveDeviceAlert = signedEndpoint(KINDS.ALERT, parseAlert, alertAction);
const receiveHeartbeat = signedEndpoint(KINDS.HEARTBEAT, parseHeartbeat, heartbeatAction);
const receiveDeviceAttempts = signedEndpoint(KINDS.ATTEMPTS, parseAttempts, attemptsAction);

module.exports = {
  PROTOCOL,
  KINDS,
  CLOCK_WINDOW_SECONDS,
  NONCE_TTL_MS,
  canonicalRequest,
  validSignature,
  attemptsCanonical,
  parseBase,
  parseAlert,
  parseHeartbeat,
  parseAttempts,
  receiveDeviceAlert,
  receiveHeartbeat,
  receiveDeviceAttempts,
};
