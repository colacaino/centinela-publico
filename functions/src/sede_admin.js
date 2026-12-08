"use strict";

const {getFirestore, Timestamp, FieldPath} = require("firebase-admin/firestore");
const {HttpsError} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const {principal} = require("./authz");
const {writeAudit} = require("./audit");
const {
  configRef,
  configFromSnapshot,
  integerInRange,
  validateMatrix,
  validatePeriods,
} = require("./config");
const {optionalString, requiredString, safeId} = require("./validation");

const MAX_RESPONSIBLES = 20;

// HU-10 y CU-11: crea o edita una sala. Las salas nunca se eliminan, solo se desactivan.
async function saveRoom(request) {
  const actor = principal(request, ["admin"]);
  const data = request.data || {};
  const db = getFirestore();
  const rooms = db.collection("sedes").doc(actor.siteId).collection("salas");
  const roomId = data.salaId ? safeId(data.salaId, "salaId") : null;
  const roomRef = roomId ? rooms.doc(roomId) : rooms.doc();
  const values = {
    nombre: requiredString(data.nombre, "nombre", 120),
    piso: optionalString(data.piso, "piso", 40),
    edificio: optionalString(data.edificio, "edificio", 80),
    active: data.active !== false,
    updatedAt: Timestamp.now(),
    updatedBy: actor.uid,
  };
  const config = configFromSnapshot(await configRef(db, actor.siteId).get());
  await db.runTransaction(async (transaction) => {
    if (roomId) {
      const current = await transaction.get(roomRef);
      if (!current.exists) throw new HttpsError("not-found", "La sala no existe en esta sede.");
      transaction.update(roomRef, values);
    } else {
      transaction.create(roomRef, {...values, schemaVersion: 2, createdAt: values.updatedAt});
    }
    writeAudit(transaction, db, actor, config, {
      accion: roomId ? "SALA_EDITADA" : "SALA_CREADA",
      objetivoTipo: "sala",
      objetivoId: roomRef.id,
      detalle: {nombre: values.nombre, active: values.active},
    });
  });
  logger.info("room_saved", {actorUid: actor.uid, siteId: actor.siteId, roomId: roomRef.id});
  return {salaId: roomRef.id};
}

async function validateResponsibles(db, siteId, value, field) {
  if (!Array.isArray(value) || value.length > MAX_RESPONSIBLES) {
    throw new HttpsError("invalid-argument", `${field} debe ser una lista de hasta ${MAX_RESPONSIBLES} usuarios.`);
  }
  const uids = [...new Set(value.map((uid) => safeId(uid, field)))];
  if (!uids.length) return uids;
  const users = await db.collection("usuarios").where(FieldPath.documentId(), "in", uids).get();
  const valid = new Set(users.docs.filter((user) => user.data().sedeId === siteId).map((user) => user.id));
  if (uids.some((uid) => !valid.has(uid))) {
    throw new HttpsError("invalid-argument", `${field} solo admite usuarios existentes de la sede.`);
  }
  return uids;
}

// HU-10 y CU-11: la matriz, los plazos, la retención y los responsables de la sede.
async function updateConfiguration(request) {
  const actor = principal(request, ["admin"]);
  const data = request.data || {};
  const db = getFirestore();
  const ref = configRef(db, actor.siteId);
  const current = configFromSnapshot(await ref.get());
  const next = {...current};
  if (data.matriz !== undefined) next.matriz = validateMatrix(data.matriz);
  if (data.escalamientoSeg !== undefined) next.escalamientoSeg = data.escalamientoSeg;
  if (data.vencimientoSeg !== undefined) next.vencimientoSeg = data.vencimientoSeg;
  validatePeriods(next.escalamientoSeg, next.vencimientoSeg);
  if (data.retencionDias !== undefined) {
    next.retencionDias = integerInRange(data.retencionDias, "retencionDias", 1, 3650);
  }
  if (data.contraparteUids !== undefined) {
    next.contraparteUids = await validateResponsibles(db, actor.siteId, data.contraparteUids, "contraparteUids");
  }
  if (data.piseUids !== undefined) {
    next.piseUids = await validateResponsibles(db, actor.siteId, data.piseUids, "piseUids");
  }
  const batch = db.batch();
  batch.set(ref, {...next, sedeId: actor.siteId, updatedAt: Timestamp.now(), updatedBy: actor.uid});
  writeAudit(batch, db, actor, next, {
    accion: "CONFIGURACION_EDITADA",
    objetivoTipo: "configuracion",
    objetivoId: actor.siteId,
    detalle: {campos: Object.keys(data).slice(0, 10)},
  });
  await batch.commit();
  logger.info("site_config_updated", {actorUid: actor.uid, siteId: actor.siteId});
  return next;
}

// HU-10: el admin edita el nombre y la dirección de su sede. Crear sedes queda fuera del
// piloto: cada sede la prepara el equipo con el seed.
async function saveSite(request) {
  const actor = principal(request, ["admin"]);
  const data = request.data || {};
  const db = getFirestore();
  const values = {
    sedeId: actor.siteId,
    nombre: requiredString(data.nombre, "nombre", 120),
    direccion: optionalString(data.direccion, "direccion", 160),
    updatedAt: Timestamp.now(),
    updatedBy: actor.uid,
  };
  const config = configFromSnapshot(await configRef(db, actor.siteId).get());
  const batch = db.batch();
  batch.set(db.collection("sedes").doc(actor.siteId), values, {merge: true});
  writeAudit(batch, db, actor, config, {
    accion: "SEDE_EDITADA",
    objetivoTipo: "sede",
    objetivoId: actor.siteId,
    detalle: {nombre: values.nombre},
  });
  await batch.commit();
  return {sedeId: actor.siteId};
}

module.exports = {saveRoom, saveSite, updateConfiguration};
