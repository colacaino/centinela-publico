"use strict";

const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {HttpsError} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const {principal} = require("./authz");
const {writeAudit} = require("./audit");
const {
  configFromSnapshot,
  configRef,
  materializeConfigIfMissing,
  retentionFrom,
} = require("./config");
const {requiredString, safeId} = require("./validation");
const {EMITTER_ROLES, LEVELS} = require("./constants");

const WINDOW_ROLES = Object.freeze(["admin", "direccion"]);
const WINDOW_STATES = Object.freeze({
  PLANNED: "PLANIFICADA",
  OPEN: "ABIERTA",
  CLOSED: "CERRADA",
});
const MAX_DURATION_MS = 12 * 60 * 60 * 1000;
const MAX_PLANNED_ROOMS = 300;

// HU-25: el plan del simulacro. El nivel esperado y los participantes no restringen la
// emisión (cualquiera puede pedir ayuda dentro de la ventana): sirven para el informe y para
// decidir a quién se le pide la encuesta. Listas vacías significan «todos».
function parsePlan(data) {
  const level = data.nivelEsperado;
  if (level !== undefined && level !== null && level !== "" && !LEVELS.includes(level)) {
    throw new HttpsError("invalid-argument", "nivelEsperado debe ser 1, 2 o 3.");
  }
  const source = data.participantes || {};
  const roles = source.roles === undefined ? [] : source.roles;
  const rooms = source.salaIds === undefined ? [] : source.salaIds;
  if (!Array.isArray(roles) || roles.some((role) => !EMITTER_ROLES.includes(role))) {
    throw new HttpsError("invalid-argument", `participantes.roles admite: ${EMITTER_ROLES.join(", ")}.`);
  }
  if (!Array.isArray(rooms) || rooms.length > MAX_PLANNED_ROOMS) {
    throw new HttpsError("invalid-argument", `participantes.salaIds debe ser una lista de hasta ${MAX_PLANNED_ROOMS} salas.`);
  }
  return {
    nivelEsperado: level ? level : null,
    participantes: {
      roles: [...new Set(roles)],
      salaIds: [...new Set(rooms.map((room) => safeId(room, "salaId")))],
    },
  };
}

function isOpenAt(window, nowMillis) {
  return window.estado === WINDOW_STATES.OPEN &&
    window.inicio.toMillis() <= nowMillis &&
    nowMillis < window.fin.toMillis();
}

function openWindowsQuery(db, siteId) {
  return db.collection("ventanasSimulacro")
      .where("sedeId", "==", siteId)
      .where("estado", "==", WINDOW_STATES.OPEN);
}

// Devuelve la ventana abierta en este instante, o null. Lee dentro de la transacción si
// se entrega una; si no, lee directamente (señal de vida y barrido).
async function findOpenWindow(transaction, db, siteId, nowMillis) {
  const query = openWindowsQuery(db, siteId);
  const windows = transaction ? await transaction.get(query) : await query.get();
  const open = windows.docs.find((document) => isOpenAt(document.data(), nowMillis));
  return open ? {id: open.id, data: open.data()} : null;
}

// HU-36: dentro de una transacción, para que la decisión sea coherente con el cierre.
async function requireOpenWindow(transaction, db, siteId, nowMillis) {
  const open = await findOpenWindow(transaction, db, siteId, nowMillis);
  if (!open) {
    throw new HttpsError(
        "failed-precondition",
        "No hay una ventana de simulacro abierta. Use el canal habitual.",
        {motivo: "FUERA_DE_VENTANA"},
    );
  }
  return open.id;
}

function windowTime(value, field) {
  const millis = Number(value);
  if (!Number.isSafeInteger(millis) || millis <= 0) {
    throw new HttpsError("invalid-argument", `${field} no es una fecha válida.`);
  }
  return millis;
}

function validateRange(startMillis, endMillis, nowMillis) {
  if (endMillis <= nowMillis) {
    throw new HttpsError("invalid-argument", "La ventana debe terminar en el futuro.");
  }
  if (endMillis <= startMillis || endMillis - startMillis > MAX_DURATION_MS) {
    throw new HttpsError("invalid-argument", "La ventana debe durar entre un instante y 12 horas.");
  }
}

// CU-17: registrar la ventana es su autorización, solo para admin o dirección.
async function planWindow(request) {
  const actor = principal(request, WINDOW_ROLES);
  const data = request.data || {};
  const nowMillis = Date.now();
  const startMillis = windowTime(data.inicioMillis, "inicioMillis");
  const endMillis = windowTime(data.finMillis, "finMillis");
  validateRange(startMillis, endMillis, nowMillis);
  const description = requiredString(data.descripcion, "descripcion", 240);
  const plan = parsePlan(data);
  const db = getFirestore();
  const ref = db.collection("ventanasSimulacro").doc();
  const config = configFromSnapshot(await configRef(db, actor.siteId).get());
  const batch = db.batch();
  batch.create(ref, {
    sedeId: actor.siteId,
    inicio: Timestamp.fromMillis(startMillis),
    fin: Timestamp.fromMillis(endMillis),
    estado: WINDOW_STATES.PLANNED,
    creadaPor: actor.uid,
    descripcion: description,
    ...plan,
    createdAt: Timestamp.fromMillis(nowMillis),
    retentionDeleteAt: retentionFrom(config, nowMillis),
  });
  writeAudit(batch, db, actor, config, {
    accion: "VENTANA_PLANIFICADA",
    objetivoTipo: "ventana",
    objetivoId: ref.id,
    detalle: {descripcion: description, nivelEsperado: plan.nivelEsperado, salas: plan.participantes.salaIds.length, roles: plan.participantes.roles},
  });
  await batch.commit();
  return {ventanaId: ref.id, estado: WINDOW_STATES.PLANNED};
}

// SP2.4: abre una ventana planificada, o una nueva hasta finMillis. Solo una por sede.
async function openWindow(request) {
  const actor = principal(request, WINDOW_ROLES);
  const data = request.data || {};
  const db = getFirestore();
  const windows = db.collection("ventanasSimulacro");
  const plannedId = data.ventanaId ? safeId(data.ventanaId, "ventanaId") : null;
  const nowMillis = Date.now();
  const ref = plannedId ? windows.doc(plannedId) : windows.doc();
  const result = await db.runTransaction(async (transaction) => {
    const configSnapshot = await transaction.get(configRef(db, actor.siteId));
    const open = await transaction.get(openWindowsQuery(db, actor.siteId));
    const config = configFromSnapshot(configSnapshot);
    const now = Timestamp.fromMillis(nowMillis);
    let values;
    if (plannedId) {
      const planned = await transaction.get(ref);
      if (!planned.exists || planned.data().sedeId !== actor.siteId) {
        throw new HttpsError("not-found", "La ventana no existe en esta sede.");
      }
      if (planned.data().estado !== WINDOW_STATES.PLANNED) {
        throw new HttpsError("failed-precondition", "Esa ventana ya se abrió o se cerró.");
      }
      if (planned.data().fin.toMillis() <= nowMillis) {
        throw new HttpsError("failed-precondition", "La fecha de esa ventana ya pasó.", {motivo: "VENTANA_VENCIDA"});
      }
      values = {
        inicio: planned.data().inicio.toMillis() < nowMillis ? planned.data().inicio : now,
        descripcion: planned.data().descripcion,
      };
    } else {
      const endMillis = windowTime(data.finMillis, "finMillis");
      validateRange(nowMillis, endMillis, nowMillis);
      values = {
        inicio: now,
        fin: Timestamp.fromMillis(endMillis),
        descripcion: requiredString(data.descripcion, "descripcion", 240),
        ...parsePlan(data),
        creadaPor: actor.uid,
        sedeId: actor.siteId,
        createdAt: now,
        retentionDeleteAt: retentionFrom(config, nowMillis),
      };
    }
    for (const document of open.docs) {
      if (isOpenAt(document.data(), nowMillis)) {
        throw new HttpsError("failed-precondition", "Ya hay una ventana abierta en esta sede.", {motivo: "VENTANA_YA_ABIERTA"});
      }
      // Pasó su hora de término sin que nadie la cerrara. Las de un horario que aún no
      // comienzan (inicio futuro) se dejan como están.
      if (document.data().fin.toMillis() <= nowMillis) {
        transaction.update(document.ref, {estado: WINDOW_STATES.CLOSED, cerradaAt: now});
      }
    }
    materializeConfigIfMissing(transaction, db, actor.siteId, configSnapshot);
    transaction.set(ref, {...values, estado: WINDOW_STATES.OPEN, abiertaPor: actor.uid, abiertaAt: now}, {merge: true});
    writeAudit(transaction, db, actor, config, {
      accion: "VENTANA_ABIERTA",
      objetivoTipo: "ventana",
      objetivoId: ref.id,
      detalle: {descripcion: values.descripcion},
    });
    return {ventanaId: ref.id, estado: WINDOW_STATES.OPEN};
  });
  logger.info("drill_window_opened", {actorUid: actor.uid, siteId: actor.siteId, windowId: ref.id});
  return result;
}

async function closeWindow(request) {
  const actor = principal(request, WINDOW_ROLES);
  const windowId = safeId(request.data && request.data.ventanaId, "ventanaId");
  const db = getFirestore();
  const ref = db.collection("ventanasSimulacro").doc(windowId);
  const config = configFromSnapshot(await configRef(db, actor.siteId).get());
  const result = await db.runTransaction(async (transaction) => {
    const window = await transaction.get(ref);
    if (!window.exists || window.data().sedeId !== actor.siteId) {
      throw new HttpsError("not-found", "La ventana no existe en esta sede.");
    }
    if (window.data().estado === WINDOW_STATES.CLOSED) {
      return {ventanaId: windowId, estado: WINDOW_STATES.CLOSED, duplicate: true};
    }
    const now = Timestamp.now();
    transaction.update(ref, {estado: WINDOW_STATES.CLOSED, cerradaPor: actor.uid, cerradaAt: now});
    writeAudit(transaction, db, actor, config, {
      accion: "VENTANA_CERRADA",
      objetivoTipo: "ventana",
      objetivoId: windowId,
    });
    return {ventanaId: windowId, estado: WINDOW_STATES.CLOSED, duplicate: false};
  });
  logger.info("drill_window_closed", {actorUid: actor.uid, siteId: actor.siteId, windowId});
  return result;
}

module.exports = {
  WINDOW_STATES,
  isOpenAt,
  openWindowsQuery,
  findOpenWindow,
  requireOpenWindow,
  planWindow,
  parsePlan,
  openWindow,
  closeWindow,
};
