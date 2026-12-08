"use strict";

const {Timestamp} = require("firebase-admin/firestore");
const {retentionFrom} = require("./config");

// Estado visible del botón. `conectado` se guarda aparte, porque un botón en «revisar»
// también puede perder la señal: el estado muestra lo más grave y el panel muestra ambos.
const DEVICE_STATES = Object.freeze({
  ACTIVE: "activo",
  REVIEW: "revisar",
  DISCONNECTED: "desconectado",
  REVOKED: "revocado",
});

// El botón siempre emite nivel 2 «Urgente» (decisión D2). El servidor lo fija.
const DEVICE_LEVEL = "2";
// HU-31: más de 3 alertas en 10 minutos deja el botón en «revisar», sin bloquear la alerta.
const REVIEW_WINDOW_MS = 10 * 60_000;
const REVIEW_THRESHOLD = 3;
// HU-34: sin señal durante 3 minutos dentro de una ventana, queda desconectado.
const HEARTBEAT_TIMEOUT_MS = 3 * 60_000;

const DEVICE_EVENTS = Object.freeze([
  "PROVISIONADO",
  "ACTUALIZADO",
  "REVOCADO",
  "PULSACION_REPETIDA",
  "PULSACION_DESCARTADA",
  "BOTON_MANTENIDO",
  "REVISAR",
  "REVISADO",
  "DESCONECTADO",
  "CONECTADO",
  "FUERA_VENTANA",
  "REPLAY_RECHAZADO",
  "TIMESTAMP_VENCIDO",
  "INTENTOS_INFORMADOS",
]);

function eventsOf(deviceRef) {
  return deviceRef.collection("eventos");
}

// Cada evento lleva su fecha de eliminación desde su creación (TTL sobre retentionDeleteAt).
function deviceEventData(tipo, device, config, nowMillis, fields = {}) {
  if (!DEVICE_EVENTS.includes(tipo)) throw new Error(`device_event_unknown:${tipo}`);
  return {
    tipo,
    sedeId: device.sedeId,
    salaId: device.salaId || null,
    origen: "dispositivo",
    at: Timestamp.fromMillis(nowMillis),
    retentionDeleteAt: retentionFrom(config, nowMillis),
    ...fields,
  };
}

// Escribe en una transacción o batch. Con `id` el evento es idempotente: un mismo nonce
// repetido muchas veces deja un solo evento, para que un atacante no multiplique escrituras.
function addDeviceEvent(writer, deviceRef, tipo, device, config, nowMillis, fields = {}, id = null) {
  const ref = id ? eventsOf(deviceRef).doc(id) : eventsOf(deviceRef).doc();
  writer.set(ref, deviceEventData(tipo, device, config, nowMillis, fields), {merge: false});
  return ref;
}

// Cualquier solicitud firmada prueba que el botón tiene señal.
function connectionUpdate(device, nowMillis) {
  const update = {conectado: true, lastSeenAt: Timestamp.fromMillis(nowMillis)};
  const reconnected = device.conectado === false;
  if (device.estado === DEVICE_STATES.DISCONNECTED) update.estado = DEVICE_STATES.ACTIVE;
  return {update, reconnected};
}

function recentAlerts(device, nowMillis) {
  const list = Array.isArray(device.alertasRecientes) ? device.alertasRecientes : [];
  return list.filter((value) => Number.isFinite(value) && value > nowMillis - REVIEW_WINDOW_MS);
}

module.exports = {
  DEVICE_STATES,
  DEVICE_LEVEL,
  REVIEW_WINDOW_MS,
  REVIEW_THRESHOLD,
  HEARTBEAT_TIMEOUT_MS,
  DEVICE_EVENTS,
  deviceEventData,
  addDeviceEvent,
  connectionUpdate,
  recentAlerts,
};
