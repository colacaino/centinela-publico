"use strict";

const {getFirestore, FieldValue, Timestamp} = require("firebase-admin/firestore");
const {HttpsError} = require("firebase-functions/v2/https");
const {principal, requireSameSite} = require("./authz");
const {configFromSnapshot, configRef, recipientRoles} = require("./config");
const {eventData} = require("./events");
const {safeId, sha256} = require("./validation");

const PRESENTATION_TYPES = Object.freeze(["notificacion", "alarma"]);

// HU-18, KPI-01 y KPI-04: la presentación se registra aunque nadie reconozca la alerta.
// Un solo evento por instalación, para que KPI-04 cuente teléfonos y no repeticiones.
async function registerPresentation(request) {
  const actor = principal(request);
  const data = request.data || {};
  const incidentId = safeId(data.incidentId, "incidentId");
  const installationId = safeId(data.installationId, "installationId");
  const kind = String(data.tipo || "");
  if (!PRESENTATION_TYPES.includes(kind)) {
    throw new HttpsError("invalid-argument", "tipo debe ser notificacion o alarma.");
  }
  const reported = Number(data.presentadaAtMillis);
  const db = getFirestore();
  const ref = db.collection("incidentes").doc(incidentId);
  const eventRef = ref.collection("eventos").doc(`presentada_${sha256(installationId).slice(0, 32)}`);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) throw new HttpsError("not-found", "Incidente no encontrado.");
    const incident = snapshot.data();
    requireSameSite(actor, incident);
    const [config, existing] = await Promise.all([
      transaction.get(configRef(db, incident.sedeId)).then(configFromSnapshot),
      transaction.get(eventRef),
    ]);
    if (!recipientRoles(config, incident.nivelEfectivo).includes(actor.role)) {
      throw new HttpsError("permission-denied", "Tu rol no recibe este nivel.");
    }
    if (existing.exists) return {incidentId, duplicate: true};
    const now = Timestamp.now();
    transaction.create(eventRef, eventData("PRESENTADA", incident, {
      at: now,
      origen: "app",
      actorUid: actor.uid,
      actorRole: actor.role,
      installationId,
      presentacion: kind,
      // Reloj del teléfono: sirve para medir, no para decidir.
      clientPresentedAt: Number.isSafeInteger(reported) && reported > 0 ? Timestamp.fromMillis(reported) : null,
    }));
    transaction.update(ref, {presentationCount: FieldValue.increment(1)});
    return {incidentId, duplicate: false};
  });
}

module.exports = {registerPresentation};
