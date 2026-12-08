"use strict";

const crypto = require("node:crypto");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {HttpsError} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const {principal, requireSameSite} = require("./authz");
const {writeAudit} = require("./audit");
const {loadSiteConfig} = require("./config");
const {DEVICE_STATES, addDeviceEvent} = require("./dispositivos");
const {
  createDeviceSecret,
  destroyDeviceSecret,
  forgetCachedSecret,
  newSecretValue,
  secretIdFor,
} = require("./secrets");
const {requiredString, safeId} = require("./validation");

async function activeRoom(db, siteId, roomId) {
  const room = await db.collection("sedes").doc(siteId).collection("salas").doc(roomId).get();
  if (!room.exists || room.data().active === false) {
    throw new HttpsError("failed-precondition", "La sala no existe o está inactiva.", {motivo: "SALA_INVALIDA"});
  }
  return room;
}

async function deviceOf(db, actor, deviceId) {
  const ref = db.collection("dispositivos").doc(deviceId);
  const snapshot = await ref.get();
  if (!snapshot.exists) throw new HttpsError("not-found", "El botón no existe.");
  requireSameSite(actor, snapshot.data());
  return {ref, data: snapshot.data()};
}

function actorFields(actor) {
  return {origen: "panel", actorUid: actor.uid, actorRole: actor.role};
}

// HU-17 y CU-12: crea el botón con su sala y un secreto propio. El secreto se devuelve UNA
// sola vez, para cargarlo en config.h; después no hay forma de leerlo desde el sistema.
async function provisionDevice(request) {
  const actor = principal(request, ["admin"]);
  const data = request.data || {};
  const db = getFirestore();
  const name = requiredString(data.nombre, "nombre", 80);
  const roomId = safeId(data.salaId, "salaId");
  const deviceId = data.deviceId ? safeId(data.deviceId, "deviceId") : `btn-${crypto.randomBytes(4).toString("hex")}`;
  await activeRoom(db, actor.siteId, roomId);
  const ref = db.collection("dispositivos").doc(deviceId);
  if ((await ref.get()).exists) {
    throw new HttpsError("already-exists", "Ya existe un botón con ese identificador.");
  }
  const secretId = secretIdFor(deviceId);
  const secret = newSecretValue();
  try {
    await createDeviceSecret(secretId, secret, {dispositivo: deviceId.toLowerCase()});
  } catch (error) {
    logger.error("device_secret_create_failed", {deviceId, code: error.code});
    throw new HttpsError("internal", "No fue posible crear el secreto del botón.");
  }
  const config = await loadSiteConfig(db, actor.siteId);
  const nowMillis = Date.now();
  const now = Timestamp.fromMillis(nowMillis);
  const device = {
    schemaVersion: 3,
    deviceId,
    nombre: name,
    sedeId: actor.siteId,
    salaId: roomId,
    secretId,
    active: true,
    estado: DEVICE_STATES.ACTIVE,
    // null: aún no envía señal. El barrido lo marca desconectado si no aparece en una ventana.
    conectado: null,
    lastSeenAt: null,
    firmwareVersion: null,
    alertaActivaId: null,
    alertasRecientes: [],
    simulacro: true,
    createdAt: now,
    createdBy: actor.uid,
    updatedAt: now,
  };
  try {
    await db.runTransaction(async (transaction) => {
      transaction.create(ref, device);
      addDeviceEvent(transaction, ref, "PROVISIONADO", device, config, nowMillis, actorFields(actor));
      writeAudit(transaction, db, actor, config, {
        accion: "DISPOSITIVO_PROVISIONADO",
        objetivoTipo: "dispositivo",
        objetivoId: deviceId,
        detalle: {salaId: roomId, nombre: name},
      });
    });
  } catch (error) {
    // Compensación: un secreto sin botón registrado no debe quedar utilizable.
    await destroyDeviceSecret(secretId).catch((cleanup) => logger.error("device_secret_cleanup_failed", {deviceId, code: cleanup.code}));
    if (error instanceof HttpsError) throw error;
    logger.error("device_provision_failed", {deviceId, code: error.code});
    throw new HttpsError("internal", "No fue posible registrar el botón.");
  }
  logger.info("device_provisioned", {actorUid: actor.uid, siteId: actor.siteId, deviceId});
  return {deviceId, secretId, secreto: secret, mostrarUnaVez: true};
}

// Revocar: el botón deja de ser aceptado y se destruye su secreto. Si la destrucción falla,
// el botón ya quedó revocado y se puede volver a llamar para completarla.
async function revokeDevice(request) {
  const actor = principal(request, ["admin"]);
  const data = request.data || {};
  const db = getFirestore();
  const deviceId = safeId(data.deviceId, "deviceId");
  const reason = requiredString(data.motivo, "motivo", 240);
  const {ref, data: device} = await deviceOf(db, actor, deviceId);
  const config = await loadSiteConfig(db, actor.siteId);
  const nowMillis = Date.now();
  if (device.estado !== DEVICE_STATES.REVOKED) {
    const now = Timestamp.fromMillis(nowMillis);
    const batch = db.batch();
    batch.update(ref, {
      active: false,
      estado: DEVICE_STATES.REVOKED,
      conectado: false,
      revocadoAt: now,
      revocadoPor: actor.uid,
      motivoRevocacion: reason,
      updatedAt: now,
    });
    addDeviceEvent(batch, ref, "REVOCADO", device, config, nowMillis, {...actorFields(actor), motivo: reason});
    writeAudit(batch, db, actor, config, {
      accion: "DISPOSITIVO_REVOCADO",
      objetivoTipo: "dispositivo",
      objetivoId: deviceId,
      detalle: {motivo: reason},
    });
    await batch.commit();
  }
  forgetCachedSecret(device.secretId);
  let destroyed = false;
  try {
    await destroyDeviceSecret(device.secretId);
    destroyed = true;
    await ref.update({secretoDestruidoAt: Timestamp.now()});
  } catch (error) {
    logger.error("device_secret_destroy_failed", {deviceId, code: error.code});
  }
  logger.info("device_revoked", {actorUid: actor.uid, siteId: actor.siteId, deviceId, destroyed});
  return {deviceId, estado: DEVICE_STATES.REVOKED, secretoDestruido: destroyed};
}

// Cambia el nombre o la sala de un botón vigente.
async function updateDevice(request) {
  const actor = principal(request, ["admin"]);
  const data = request.data || {};
  const db = getFirestore();
  const deviceId = safeId(data.deviceId, "deviceId");
  const {ref, data: device} = await deviceOf(db, actor, deviceId);
  if (device.estado === DEVICE_STATES.REVOKED) {
    throw new HttpsError("failed-precondition", "Un botón revocado no se edita; provisiona uno nuevo.");
  }
  const update = {};
  if (data.nombre !== undefined) update.nombre = requiredString(data.nombre, "nombre", 80);
  if (data.salaId !== undefined) {
    update.salaId = safeId(data.salaId, "salaId");
    await activeRoom(db, actor.siteId, update.salaId);
  }
  if (!Object.keys(update).length) throw new HttpsError("invalid-argument", "No hay cambios.");
  const config = await loadSiteConfig(db, actor.siteId);
  const nowMillis = Date.now();
  const batch = db.batch();
  batch.update(ref, {...update, updatedAt: Timestamp.fromMillis(nowMillis)});
  addDeviceEvent(batch, ref, "ACTUALIZADO", {...device, ...update}, config, nowMillis, {...actorFields(actor), cambios: update});
  writeAudit(batch, db, actor, config, {
    accion: "DISPOSITIVO_EDITADO",
    objetivoTipo: "dispositivo",
    objetivoId: deviceId,
    detalle: update,
  });
  await batch.commit();
  return {deviceId, ...update};
}

// HU-31: la contraparte o el admin revisó el botón tras el exceso de alertas.
async function markDeviceReviewed(request) {
  const actor = principal(request, ["admin"]);
  const data = request.data || {};
  const db = getFirestore();
  const deviceId = safeId(data.deviceId, "deviceId");
  const note = requiredString(data.nota, "nota", 240);
  const {ref, data: device} = await deviceOf(db, actor, deviceId);
  if (device.estado !== DEVICE_STATES.REVIEW) {
    throw new HttpsError("failed-precondition", "El botón no está en revisión.");
  }
  const estado = device.conectado === false ? DEVICE_STATES.DISCONNECTED : DEVICE_STATES.ACTIVE;
  const config = await loadSiteConfig(db, actor.siteId);
  const nowMillis = Date.now();
  const batch = db.batch();
  batch.update(ref, {estado, revisarDesde: null, alertasRecientes: [], updatedAt: Timestamp.fromMillis(nowMillis)});
  addDeviceEvent(batch, ref, "REVISADO", device, config, nowMillis, {...actorFields(actor), nota: note});
  writeAudit(batch, db, actor, config, {
    accion: "DISPOSITIVO_REVISADO",
    objetivoTipo: "dispositivo",
    objetivoId: deviceId,
    detalle: {nota: note},
  });
  await batch.commit();
  return {deviceId, estado};
}

module.exports = {provisionDevice, revokeDevice, updateDevice, markDeviceReviewed};
