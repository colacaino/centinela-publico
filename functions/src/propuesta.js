"use strict";

const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {HttpsError} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const {LEVELS, LEVEL_LABELS} = require("./constants");
const {principal} = require("./authz");
const {loadSiteConfig, MS_PER_DAY} = require("./config");
const {computeIndicators, millisOf} = require("./indicadores");
const {consumeAiQuota} = require("./informes");
const ia = require("./ia");

// Cierra el ciclo del simulacro: con lo que mostraron los anteriores, propone el siguiente
// (escenario, nivel esperado y salas). Hay una propuesta por reglas que siempre existe; la IA
// la mejora cruzando hallazgos, encuesta y tipos de situación. Nada se guarda: la dirección
// la revisa en el formulario y decide.

const LOOKBACK_DAYS = 90;
const REPORTS_FOR_CONTEXT = 3;
const MAX_ROOMS_IN_PROPOSAL = 6;

// Escenarios para la propuesta por reglas, según el tipo de situación menos ensayado.
const SCENARIOS = Object.freeze({
  salud: {
    descripcion: "Emergencia de salud en sala",
    escenario: "Un estudiante se desmaya durante la clase; el docente pide apoyo sin salir de la sala.",
    nivel: "2",
  },
  conducta: {
    descripcion: "Conflicto entre estudiantes",
    escenario: "Se produce una pelea en la sala; el docente pide apoyo de inspectoría y convivencia.",
    nivel: "2",
  },
  seguridad: {
    descripcion: "Persona extraña en el establecimiento",
    escenario: "Una persona ajena al establecimiento entra a un pasillo; quien la ve avisa con nivel crítico.",
    nivel: "3",
  },
  infraestructura: {
    descripcion: "Humo en una sala",
    escenario: "Se detecta olor a humo en una sala; el docente avisa y espera instrucciones de evacuación.",
    nivel: "3",
  },
});

function roomsFromIncidents(incidents, plazo) {
  const rooms = new Map();
  for (const incident of incidents) {
    if (!incident.salaId) continue;
    const room = rooms.get(incident.salaId) || {alertas: 0, segundos: [], escaladas: 0};
    room.alertas += 1;
    const created = millisOf(incident.createdAt);
    const acknowledged = millisOf(incident.acknowledgedAt);
    if (created !== null && acknowledged !== null && acknowledged >= created) room.segundos.push((acknowledged - created) / 1000);
    if (millisOf(incident.escaladoAt) !== null || incident.estado === "EXPIRED") room.escaladas += 1;
    rooms.set(incident.salaId, room);
  }
  const result = new Map();
  for (const [id, room] of rooms) {
    const sorted = [...room.segundos].sort((a, b) => a - b);
    const median = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
    result.set(id, {alertas: room.alertas, medianaSeg: median === null ? null : Math.round(median), escaladas: room.escaladas, lenta: median !== null && median > plazo});
  }
  return result;
}

// Propuesta explicable, sin IA. También es la base que recibe la IA.
function ruleProposal({rooms, roomStats, recent, plazo, lastReport}) {
  const reasons = [];
  const byName = new Map(rooms.map((room) => [room.nombre, room.id]));
  const picked = [];
  const add = (id) => {
    if (id && !picked.includes(id) && picked.length < MAX_ROOMS_IN_PROPOSAL) picked.push(id);
  };

  const silent = (lastReport && lastReport.plan && lastReport.plan.salasSinAlerta) || [];
  silent.forEach((name) => add(byName.get(name)));
  if (silent.length) reasons.push(`en «${lastReport.descripcion}» ${silent.length === 1 ? "una sala participante no envió" : `${silent.length} salas participantes no enviaron`} alertas`);

  // Una sala que nunca ha probado el sistema pesa más que una lenta.
  const untested = rooms.filter((room) => !roomStats.has(room.id));
  untested.forEach((room) => add(room.id));
  if (untested.length) reasons.push(`${untested.length === 1 ? `${untested[0].nombre} no ha` : `${untested.length} salas no han`} enviado alertas en ${LOOKBACK_DAYS} días`);

  const weak = rooms.filter((room) => roomStats.get(room.id)?.escaladas || roomStats.get(room.id)?.lenta);
  weak.forEach((room) => add(room.id));
  if (weak.length) reasons.push(`en ${weak.length === 1 ? "una sala" : `${weak.length} salas`} la respuesta fue lenta o la alerta escaló`);
  rooms.forEach((room) => picked.length < 2 && add(room.id));

  const types = recent.porTipo || {};
  const practiced = Object.keys(SCENARIOS).sort((a, b) => (types[a] || 0) - (types[b] || 0) || a.localeCompare(b));
  const type = practiced[0];
  const scenario = SCENARIOS[type];
  if (recent.total) reasons.push(`las situaciones de tipo ${type.replace("_", " ")} son las menos ensayadas (${types[type] || 0} de ${recent.total} alertas)`);

  // El nivel lo fija el escenario, para que sea coherente (el humo no es «Apoyo»). Si además
  // es el nivel menos practicado, se dice.
  const level = scenario.nivel;
  const leastLevel = [...LEVELS].sort((a, b) => recent.porNivel[a] - recent.porNivel[b] || Number(b) - Number(a))[0];
  if (recent.total && leastLevel === level) reasons.push(`el nivel ${LEVEL_LABELS[level]} es el menos practicado (${recent.porNivel[level]} alertas)`);

  const goals = [`Que la mitad de las alertas se atienda en menos de ${plazo} s.`, "Que cada sala participante envíe al menos una alerta."];
  if (types.falsa_alarma) goals.push("Ninguna falsa alarma: si alguien se equivoca, que cancele la alerta.");

  return {
    descripcion: scenario.descripcion,
    escenario: scenario.escenario,
    nivelEsperado: level,
    salaIds: picked,
    objetivos: goals.slice(0, 3),
    porque: reasons.length ? `Se propone porque ${reasons.join("; ")}.` : "Es el primer simulacro: conviene probar el protocolo completo en pocas salas.",
  };
}

function compact(value) {
  return value && {
    alertas: value.total,
    porNivel: Object.fromEntries(Object.entries(value.porNivel).map(([level, count]) => [LEVEL_LABELS[level], count])),
    medianaSegHastaQueAlguienVa: value.atencion.medianaSeg,
    pctAntesDeEscalar: value.atencion.pctDentroDelPlazo,
    escaladas: value.escaladas,
    vencidas: value.porEstado.EXPIRED,
    porTipoDeSituacion: value.porTipo,
    falsasAlarmasPorSala: value.tipos && value.tipos.falsasAlarmasPorSala,
  };
}

async function proposeDrill(request) {
  const actor = principal(request);
  if (!["admin", "direccion"].includes(actor.role) && !actor.teamAdmin) {
    throw new HttpsError("permission-denied", "La propuesta es para administración, dirección y el equipo del proyecto.");
  }
  const db = getFirestore();
  const nowMillis = Date.now();
  const from = nowMillis - LOOKBACK_DAYS * MS_PER_DAY;
  const [config, roomsSnapshot, reportsSnapshot, incidentsSnapshot] = await Promise.all([
    loadSiteConfig(db, actor.siteId),
    db.collection("sedes").doc(actor.siteId).collection("salas").where("active", "==", true).limit(200).get(),
    db.collection("informesSimulacro").where("sedeId", "==", actor.siteId).limit(30).get(),
    db.collection("incidentes")
        .where("sedeId", "==", actor.siteId)
        .where("createdAt", ">=", Timestamp.fromMillis(from))
        .orderBy("createdAt", "desc")
        .select("nivel", "nivelEfectivo", "estado", "origen", "salaId", "salaNombreSnapshot", "createdAt", "acknowledgedAt", "escaladoAt", "clasificacion")
        .limit(3000)
        .get(),
  ]);
  const rooms = roomsSnapshot.docs
      .map((document) => ({id: document.id, nombre: String(document.get("nombre") || document.id).slice(0, 80)}))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  if (!rooms.length) throw new HttpsError("failed-precondition", "La sede aún no tiene salas activas.");

  const incidents = incidentsSnapshot.docs.map((document) => document.data());
  const plazo = config.escalamientoSeg;
  const recent = computeIndicators(incidents, {from, to: nowMillis, escalamientoSeg: plazo});
  const roomStats = roomsFromIncidents(incidents, plazo);
  const reports = reportsSnapshot.docs.map((document) => document.data())
      .sort((a, b) => (b.inicioMillis || 0) - (a.inicioMillis || 0))
      .slice(0, REPORTS_FOR_CONTEXT);
  const rules = ruleProposal({rooms, roomStats, recent, plazo, lastReport: reports[0]});

  let result = {estado: "limite", propuesta: null};
  if (await consumeAiQuota(db, actor.siteId, nowMillis)) {
    const input = {
      plazoEscalamientoSeg: plazo,
      ultimos90Dias: compact(recent),
      simulacrosAnteriores: reports.map((report) => ({
        descripcion: report.descripcion,
        indicadores: compact(report.indicadores),
        plan: report.plan && {nivelEsperado: report.plan.nivelEsperado ? LEVEL_LABELS[report.plan.nivelEsperado] : null, salasSinAlerta: report.plan.salasSinAlerta},
        encuesta: report.encuesta,
        hallazgos: ((report.ia || report.automatico || {}).hallazgos || []).map((item) => `${item.titulo}: ${item.evidencia}`),
      })),
      salas: rooms.map((room) => ({id: room.id, nombre: room.nombre, ...(roomStats.get(room.id) || {alertas: 0})})),
      propuestaPorReglas: rules,
    };
    result = await ia.proposeNextDrill(input, new Set(rooms.map((room) => room.id)));
  }
  const fromAi = Boolean(result.propuesta);
  const proposal = fromAi ? {...result.propuesta, nivelEsperado: result.propuesta.nivelEsperado || rules.nivelEsperado} : rules;
  if (fromAi && proposal.salaIds.length < 2) proposal.salaIds = rules.salaIds;
  const names = new Map(rooms.map((room) => [room.id, room.nombre]));
  logger.info("drill_proposal", {siteId: actor.siteId, origen: fromAi ? "ia" : "reglas", aiStatus: result.estado, rooms: proposal.salaIds.length});
  return {
    propuesta: {...proposal, salas: proposal.salaIds.map((id) => ({id, nombre: names.get(id)}))},
    origen: fromAi ? "ia" : "reglas",
    iaEstado: result.estado,
    basadoEn: {simulacros: reports.length, alertas: recent.total, dias: LOOKBACK_DAYS},
  };
}

module.exports = {proposeDrill, ruleProposal, roomsFromIncidents, SCENARIOS};
