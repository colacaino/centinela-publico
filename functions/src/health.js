"use strict";

const {getFirestore} = require("firebase-admin/firestore");
const logger = require("firebase-functions/logger");
const {REGION} = require("./constants");

// KPI-09: la sonda sintética consulta este endpoint cada 5 minutos. Hace una lectura mínima
// de Firestore para comprobar el camino real, y no expone datos ni configuración.
async function healthCheck(req, res) {
  res.set("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.status(405).json({ok: false});
    return;
  }
  const startedAt = Date.now();
  try {
    await getFirestore().collection("salud").doc("sonda").get();
    res.status(200).json({ok: true, servicio: "centinela", region: REGION, firestoreMs: Date.now() - startedAt, hora: Date.now()});
  } catch (error) {
    logger.error("health_check_failed", {code: error.code || error.message});
    res.status(503).json({ok: false, servicio: "centinela"});
  }
}

module.exports = {healthCheck};
