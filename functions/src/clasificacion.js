"use strict";

const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const logger = require("firebase-functions/logger");
const {STATES} = require("./constants");
const {MS_PER_DAY} = require("./config");
const ia = require("./ia");

// Clasificación de cada alerta por tipo de situación, a partir del texto que escribió quien
// la resolvió («Qué se hizo») o la canceló. Corre después de cerrar la alerta, en un trigger:
// nunca demora ni condiciona el aviso. Con IA entiende texto libre; sin clave o sin cupo,
// unas reglas por palabras clave dan una clasificación más gruesa, marcada como tal.

const TYPES = ia.INCIDENT_TYPES;
const TYPE_LABELS = Object.freeze({
  salud: "Salud",
  conducta: "Conducta y convivencia",
  seguridad: "Seguridad",
  infraestructura: "Infraestructura",
  falsa_alarma: "Falsa alarma",
  otro: "Otro",
});
const DAILY_CLASSIFY_LIMIT = 300;
const dayFormat = new Intl.DateTimeFormat("sv-SE", {timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit"});

const RULES = [
  ["falsa_alarma", /\b(error|equivoc|sin querer|por accidente|prueba|duplicad|falsa alarma|no habia nada|no paso nada|se apreto|apretado)/],
  ["infraestructura", /\b(incendio|fuego|humo|gas|fuga|inund|agua|corte de luz|electric|enchufe|cortocircuito|vidrio roto|techo)/],
  ["seguridad", /\b(intruso|extran|desconocid|arma|cuchillo|robo|hurto|amenaza externa|persona ajena|evacu)/],
  ["salud", /\b(desmay|mareo|malestar|enfermer|herid|lesion|sangr|convuls|asma|alergi|fiebre|dolor|vomit|panico|ansiedad|golpe en la cabeza|ambulancia|samu)/],
  ["conducta", /\b(pelea|agresi|golpe|insult|conflicto|discusi|desregul|berrinche|amenaz|bullying|acoso|convivencia)/],
];

function normalize(value) {
  return String(value || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function ruleClassify(texto) {
  const plain = normalize(texto);
  for (const [tipo, pattern] of RULES) {
    if (pattern.test(plain)) return tipo;
  }
  return "otro";
}

// Texto que describe cómo terminó la alerta, o null si no hay nada que clasificar.
function closingText(incident) {
  if (incident.estado === STATES.RESOLVED && incident.resolutionReason) {
    return {texto: String(incident.resolutionReason), accion: "resuelta"};
  }
  if (incident.estado === STATES.CANCELLED && incident.cancellationReason) {
    return {texto: String(incident.cancellationReason), accion: "cancelada"};
  }
  return null;
}

async function consumeClassifyQuota(db, siteId, nowMillis) {
  const ref = db.collection("limitesIa").doc(`${siteId}_${dayFormat.format(new Date(nowMillis))}_clasificacion`);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const used = snapshot.exists ? Number(snapshot.data().usados || 0) : 0;
    if (used >= DAILY_CLASSIFY_LIMIT) return false;
    transaction.set(ref, {sedeId: siteId, usados: used + 1, retentionDeleteAt: Timestamp.fromMillis(nowMillis + 2 * MS_PER_DAY)}, {merge: true});
    return true;
  });
}

async function classify(db, incident, nowMillis = Date.now()) {
  const closing = closingText(incident);
  if (!closing) return null;
  let estadoIa = "limite";
  if (await consumeClassifyQuota(db, incident.sedeId, nowMillis)) {
    const result = await ia.classifyIncident({...closing, nivel: incident.nivelEfectivo || incident.nivel});
    estadoIa = result.estado;
    if (result.clasificacion) {
      return {...result.clasificacion, origen: "ia", modelo: ia.MODEL, at: Timestamp.fromMillis(nowMillis)};
    }
  }
  return {tipo: ruleClassify(closing.texto), resumen: null, origen: "reglas", estadoIa, at: Timestamp.fromMillis(nowMillis)};
}

// Trigger de escritura en incidentes/{id}. Sale enseguida si no corresponde: solo actúa una
// vez, cuando la alerta quedó resuelta o cancelada con texto y aún no tiene clasificación.
async function onIncidentWritten(event) {
  const after = event.data && event.data.after;
  if (!after || !after.exists) return;
  const incident = after.data();
  if (incident.clasificacion || !closingText(incident)) return;
  const db = getFirestore();
  const clasificacion = await classify(db, incident);
  if (!clasificacion) return;
  await db.runTransaction(async (transaction) => {
    const fresh = await transaction.get(after.ref);
    if (!fresh.exists || fresh.get("clasificacion")) return;
    transaction.update(after.ref, {clasificacion});
  });
  logger.info("incident_classified", {incidentId: after.id, tipo: clasificacion.tipo, origen: clasificacion.origen});
}

module.exports = {onIncidentWritten, classify, ruleClassify, closingText, TYPES, TYPE_LABELS, DAILY_CLASSIFY_LIMIT};
