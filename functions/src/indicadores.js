"use strict";

const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {HttpsError} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const {LEVELS, STATES} = require("./constants");
const {principal} = require("./authz");
const {loadSiteConfig, MS_PER_DAY} = require("./config");

// HU-14: indicadores del protocolo de la sede. Se calculan en el servidor porque dirección no
// puede leer todos los niveles con las reglas, y porque solo deben salir agregados: ni nombres
// ni identificadores de personas. Los indicadores miden el protocolo, nunca a las personas.
const TIME_ZONE = "America/Santiago";
const MAX_DAYS = 366;
const MAX_INCIDENTS = 5000;
// Tramos del tiempo hasta que alguien atiende, en segundos. El último no tiene tope.
const BUCKETS = Object.freeze([30, 60, 90, 180, null]);
const MAX_ROOMS = 8;
// Tipos de situación (clasificación por IA o reglas). Se repite aquí para no cargar el SDK.
const TYPES = Object.freeze(["salud", "conducta", "seguridad", "infraestructura", "falsa_alarma", "otro"]);

const dayFormat = new Intl.DateTimeFormat("sv-SE", {timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit"});

function dayKey(millis) {
  return dayFormat.format(new Date(millis));
}

function millisOf(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return value;
  return typeof value.toMillis === "function" ? value.toMillis() : null;
}

// Percentil con interpolación lineal; null si no hay datos.
function percentile(sortedValues, fraction) {
  if (!sortedValues.length) return null;
  const position = (sortedValues.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const value = sortedValues[lower] + (sortedValues[upper] - sortedValues[lower]) * (position - lower);
  return Math.round(value * 10) / 10;
}

function readRange(data) {
  const from = data && data.desdeMillis;
  const to = data && data.hastaMillis;
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to <= from) {
    throw new HttpsError("invalid-argument", "El periodo debe tener desdeMillis anterior a hastaMillis.");
  }
  if (to - from > MAX_DAYS * MS_PER_DAY) {
    throw new HttpsError("invalid-argument", `El periodo puede abarcar hasta ${MAX_DAYS} días.`);
  }
  return {from, to};
}

// Días del periodo en hora de Chile, para que la serie diaria no tenga huecos.
function daysBetween(from, to) {
  const days = [];
  let cursor = from;
  let last = null;
  while (cursor < to) {
    const key = dayKey(cursor);
    if (key !== last) days.push(key);
    last = key;
    cursor += MS_PER_DAY / 4;
  }
  const end = dayKey(to - 1);
  if (end !== last) days.push(end);
  return days;
}

function computeIndicators(incidents, {from, to, escalamientoSeg}) {
  const byLevel = Object.fromEntries(LEVELS.map((level) => [level, 0]));
  const byState = Object.fromEntries(Object.values(STATES).map((state) => [state, 0]));
  const byOrigin = {app: 0, dispositivo: 0};
  const histogram = BUCKETS.map((limit) => ({hastaSeg: limit, n: 0}));
  const series = new Map(daysBetween(from, to).map((day) => [day, {dia: day, total: 0, "1": 0, "2": 0, "3": 0}]));
  const rooms = new Map();
  const ackSeconds = [];
  const ackByLevel = Object.fromEntries(LEVELS.map((level) => [level, []]));
  const byType = Object.fromEntries(TYPES.map((type) => [type, 0]));
  const falseAlarmRooms = new Map();
  let unclassified = 0;
  let classifiedByAi = 0;
  let escalated = 0;

  for (const incident of incidents) {
    const level = LEVELS.includes(incident.nivel) ? incident.nivel : null;
    const created = millisOf(incident.createdAt);
    if (!level || created === null) continue;
    byLevel[level] += 1;
    if (incident.estado in byState) byState[incident.estado] += 1;
    if (incident.origen in byOrigin) byOrigin[incident.origen] += 1;
    if (millisOf(incident.escaladoAt) !== null || (incident.nivelEfectivo && incident.nivelEfectivo !== incident.nivel)) escalated += 1;

    const day = series.get(dayKey(created));
    if (day) {
      day.total += 1;
      day[level] += 1;
    }

    const roomName = String(incident.salaNombreSnapshot || "Sin sala").slice(0, 80);
    const room = rooms.get(roomName) || {sala: roomName, total: 0, segundos: []};
    room.total += 1;
    rooms.set(roomName, room);

    const type = incident.clasificacion && TYPES.includes(incident.clasificacion.tipo) ? incident.clasificacion.tipo : null;
    if (type) {
      byType[type] += 1;
      if (incident.clasificacion.origen === "ia") classifiedByAi += 1;
      if (type === "falsa_alarma") falseAlarmRooms.set(roomName, (falseAlarmRooms.get(roomName) || 0) + 1);
    } else {
      unclassified += 1;
    }

    const acknowledged = millisOf(incident.acknowledgedAt);
    if (acknowledged !== null && acknowledged >= created) {
      const seconds = (acknowledged - created) / 1000;
      ackSeconds.push(seconds);
      ackByLevel[level].push(seconds);
      room.segundos.push(seconds);
      const bucket = histogram.find((item) => item.hastaSeg === null || seconds <= item.hastaSeg);
      bucket.n += 1;
    }
  }

  const sorted = (values) => [...values].sort((a, b) => a - b);
  const allSorted = sorted(ackSeconds);
  const total = LEVELS.reduce((sum, level) => sum + byLevel[level], 0);
  const withinDeadline = allSorted.filter((seconds) => seconds <= escalamientoSeg).length;
  // Las canceladas se descartan del porcentaje: suelen ser alertas enviadas por error.
  const answerable = total - byState.CANCELLED;

  return {
    desdeMillis: from,
    hastaMillis: to,
    escalamientoSeg,
    total,
    porNivel: byLevel,
    porEstado: byState,
    porOrigen: byOrigin,
    escaladas: escalated,
    atencion: {
      atendidas: allSorted.length,
      medianaSeg: percentile(allSorted, 0.5),
      p90Seg: percentile(allSorted, 0.9),
      dentroDelPlazo: withinDeadline,
      pctDentroDelPlazo: answerable > 0 ? Math.round((withinDeadline / answerable) * 1000) / 10 : null,
      histograma: histogram,
      medianaPorNivel: Object.fromEntries(LEVELS.map((level) => [level, percentile(sorted(ackByLevel[level]), 0.5)])),
    },
    porSala: [...rooms.values()]
        .sort((a, b) => b.total - a.total || a.sala.localeCompare(b.sala, "es"))
        .slice(0, MAX_ROOMS)
        .map((room) => ({sala: room.sala, total: room.total, medianaSeg: percentile(sorted(room.segundos), 0.5)})),
    porDia: [...series.values()],
    // Qué pasó en las alertas: sale del texto de cierre, que solo la IA puede leer bien.
    porTipo: byType,
    tipos: {
      clasificadas: total - unclassified,
      sinClasificar: unclassified,
      conIa: classifiedByAi,
      falsasAlarmasPorSala: [...falseAlarmRooms.entries()]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"))
          .slice(0, MAX_ROOMS)
          .map(([sala, veces]) => ({sala, veces})),
    },
  };
}

async function siteIndicators(request) {
  const actor = principal(request);
  if (!["admin", "direccion"].includes(actor.role) && !actor.teamAdmin) {
    throw new HttpsError("permission-denied", "Los indicadores son para administración, dirección y el equipo del proyecto.");
  }
  const {from, to} = readRange(request.data);
  const db = getFirestore();
  const [config, snapshot, windows] = await Promise.all([
    loadSiteConfig(db, actor.siteId),
    db.collection("incidentes")
        .where("sedeId", "==", actor.siteId)
        .where("createdAt", ">=", Timestamp.fromMillis(from))
        .where("createdAt", "<", Timestamp.fromMillis(to))
        .orderBy("createdAt", "desc")
        .select("nivel", "nivelEfectivo", "estado", "origen", "salaNombreSnapshot", "createdAt", "acknowledgedAt", "escaladoAt", "clasificacion")
        .limit(MAX_INCIDENTS)
        .get(),
    db.collection("ventanasSimulacro").where("sedeId", "==", actor.siteId).select("inicio", "estado").get(),
  ]);
  const result = computeIndicators(snapshot.docs.map((document) => document.data()), {from, to, escalamientoSeg: config.escalamientoSeg});
  result.simulacros = windows.docs.filter((document) => {
    const start = millisOf(document.get("inicio"));
    return start !== null && start >= from && start < to && document.get("estado") !== "PLANIFICADA";
  }).length;
  result.truncado = snapshot.size >= MAX_INCIDENTS;
  logger.info("site_indicators", {siteId: actor.siteId, total: result.total, truncated: result.truncado});
  return result;
}

module.exports = {siteIndicators, computeIndicators, percentile, readRange, daysBetween, millisOf, BUCKETS, TYPES};
