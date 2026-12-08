"use strict";

const {Timestamp} = require("firebase-admin/firestore");
const {HttpsError} = require("firebase-functions/v2/https");
const {DEFAULT_CONFIG, LEVELS, RECEIVER_ROLES} = require("./constants");

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function configRef(db, siteId) {
  return db.collection("configuracion").doc(siteId);
}

function positiveInteger(value, fallback) {
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

function stringList(value, fallback) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [...fallback];
}

// Completa con los valores de respaldo lo que falte en el documento de la sede.
function normalizeConfig(data) {
  const source = data || {};
  const matriz = {};
  for (const level of LEVELS) {
    matriz[level] = stringList(source.matriz && source.matriz[level], DEFAULT_CONFIG.matriz[level]);
    if (!matriz[level].length) matriz[level] = [...DEFAULT_CONFIG.matriz[level]];
  }
  return {
    matriz,
    escalamientoSeg: positiveInteger(source.escalamientoSeg, DEFAULT_CONFIG.escalamientoSeg),
    vencimientoSeg: positiveInteger(source.vencimientoSeg, DEFAULT_CONFIG.vencimientoSeg),
    retencionDias: positiveInteger(source.retencionDias, DEFAULT_CONFIG.retencionDias),
    contraparteUids: stringList(source.contraparteUids, DEFAULT_CONFIG.contraparteUids),
    piseUids: stringList(source.piseUids, DEFAULT_CONFIG.piseUids),
  };
}

function configFromSnapshot(snapshot) {
  return normalizeConfig(snapshot.exists ? snapshot.data() : null);
}

async function loadSiteConfig(db, siteId) {
  return configFromSnapshot(await configRef(db, siteId).get());
}

// Las reglas leen la matriz desde este documento, así que debe existir antes de
// que haya incidentes de la sede. Se llama dentro de la transacción que lo requiere.
function materializeConfigIfMissing(transaction, db, siteId, snapshot) {
  if (!snapshot.exists) {
    transaction.set(configRef(db, siteId), {
      ...normalizeConfig(null),
      sedeId: siteId,
      updatedAt: Timestamp.now(),
    });
  }
}

function recipientRoles(config, level) {
  return config.matriz[String(level)] || [];
}

function retentionFrom(config, millis) {
  return Timestamp.fromMillis(millis + config.retencionDias * MS_PER_DAY);
}

function integerInRange(value, field, minimum, maximum) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new HttpsError("invalid-argument", `${field} debe ser un entero entre ${minimum} y ${maximum}.`);
  }
  return value;
}

function validateMatrix(value) {
  if (typeof value !== "object" || value === null) {
    throw new HttpsError("invalid-argument", "La matriz debe definir los niveles 1, 2 y 3.");
  }
  const matriz = {};
  for (const level of LEVELS) {
    const roles = value[level];
    if (!Array.isArray(roles) || !roles.length || roles.some((role) => !RECEIVER_ROLES.includes(role))) {
      throw new HttpsError(
          "invalid-argument",
          `El nivel ${level} debe tener al menos un rol receptor: ${RECEIVER_ROLES.join(", ")}.`,
      );
    }
    matriz[level] = [...new Set(roles)];
  }
  return matriz;
}

function validatePeriods(escalamientoSeg, vencimientoSeg) {
  integerInRange(escalamientoSeg, "escalamientoSeg", 30, 600);
  integerInRange(vencimientoSeg, "vencimientoSeg", 60, 3600);
  if (vencimientoSeg <= escalamientoSeg) {
    throw new HttpsError("invalid-argument", "vencimientoSeg debe ser mayor que escalamientoSeg.");
  }
}

module.exports = {
  MS_PER_DAY,
  configRef,
  normalizeConfig,
  configFromSnapshot,
  loadSiteConfig,
  materializeConfigIfMissing,
  recipientRoles,
  retentionFrom,
  integerInRange,
  validateMatrix,
  validatePeriods,
};
