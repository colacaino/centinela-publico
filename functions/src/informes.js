"use strict";

const crypto = require("node:crypto");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {HttpsError} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const {EMITTER_ROLES, LEVEL_LABELS} = require("./constants");
const {principal} = require("./authz");
const {loadSiteConfig, retentionFrom, MS_PER_DAY} = require("./config");
const {computeIndicators} = require("./indicadores");
const {safeId} = require("./validation");
const ia = require("./ia");

// HU-26 y HU-15: cierre del ciclo del simulacro. El personal responde una encuesta breve y
// anónima; la dirección obtiene un informe que cruza los tiempos, la comparación con el
// simulacro anterior y lo que dijo el personal. El informe automático siempre existe; la
// redacción con IA (Claude Haiku) es una capa opcional encima, con límites de uso.

const SURVEY_DAYS = 7;
const MAX_COMMENT = 500;
const MAX_COMMENTS_FOR_AI = 40;
const DAILY_AI_LIMIT = 10;
const ALARM_ANSWERS = Object.freeze(["si", "tarde", "no_recibi", "no_aplica"]);
const REPORT_ROLES = Object.freeze(["admin", "direccion"]);

const dayFormat = new Intl.DateTimeFormat("sv-SE", {timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit"});

function millisOf(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return value;
  return typeof value.toMillis === "function" ? value.toMillis() : null;
}

// Una ventana terminó si se cerró o si ya pasó su hora de término.
function windowEnd(window, nowMillis) {
  if (!window || window.estado === "PLANIFICADA") return null;
  const closed = millisOf(window.cerradaAt);
  const end = millisOf(window.fin);
  if (window.estado === "CERRADA") return closed ?? end;
  return end !== null && end <= nowMillis ? end : null;
}

// La encuesta es anónima: el documento se identifica con un hash del uid solo para impedir
// respuestas duplicadas; no guarda el uid ni el nombre.
function surveyDocId(windowId, uid) {
  return `${windowId}_${crypto.createHash("sha256").update(`encuesta:${windowId}:${uid}`).digest("hex").slice(0, 32)}`;
}

function cleanComment(value) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new HttpsError("invalid-argument", "El comentario debe ser texto.");
  // Los caracteres de control se vuelven espacios.
  const printable = [...value].map((char) => (char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 ? " " : char)).join("");
  return printable.replace(/\s+/g, " ").trim().slice(0, MAX_COMMENT);
}

function parseSurveyAnswer(data) {
  const supo = data && data.supoQueHacer;
  if (!Number.isInteger(supo) || supo < 1 || supo > 5) {
    throw new HttpsError("invalid-argument", "supoQueHacer debe ser un entero de 1 a 5.");
  }
  if (!ALARM_ANSWERS.includes(data.alarmaATiempo)) {
    throw new HttpsError("invalid-argument", `alarmaATiempo debe ser: ${ALARM_ANSWERS.join(", ")}.`);
  }
  return {supoQueHacer: supo, alarmaATiempo: data.alarmaATiempo, comentario: cleanComment(data.comentario)};
}

async function latestEndedWindow(db, siteId, nowMillis) {
  const snapshot = await db.collection("ventanasSimulacro")
      .where("sedeId", "==", siteId)
      .orderBy("inicio", "desc")
      .limit(10)
      .get();
  for (const document of snapshot.docs) {
    const end = windowEnd(document.data(), nowMillis);
    if (end !== null && nowMillis - end <= SURVEY_DAYS * MS_PER_DAY) return {id: document.id, data: document.data(), end};
  }
  return null;
}

// Un solo callable para la encuesta: «pendiente» dice si hay una por responder; «responder»
// la guarda una vez por persona y simulacro.
async function drillSurvey(request) {
  const actor = principal(request, EMITTER_ROLES);
  const data = request.data || {};
  const db = getFirestore();
  const nowMillis = Date.now();
  if (data.accion === "pendiente") {
    const latest = await latestEndedWindow(db, actor.siteId, nowMillis);
    if (!latest) return {pendiente: null};
    // HU-25: si el plan indicó roles participantes, solo a ellos se les pide la encuesta.
    const roles = (latest.data.participantes && latest.data.participantes.roles) || [];
    if (roles.length && !roles.includes(actor.role)) return {pendiente: null};
    const answered = await db.collection("encuestasSimulacro").doc(surveyDocId(latest.id, actor.uid)).get();
    if (answered.exists) return {pendiente: null};
    return {pendiente: {ventanaId: latest.id, descripcion: String(latest.data.descripcion || "Simulacro"), terminoMillis: latest.end}};
  }
  if (data.accion !== "responder") throw new HttpsError("invalid-argument", "accion debe ser «pendiente» o «responder».");

  const windowId = safeId(data.ventanaId, "ventanaId");
  const answer = parseSurveyAnswer(data);
  const windowSnapshot = await db.collection("ventanasSimulacro").doc(windowId).get();
  const window = windowSnapshot.exists ? windowSnapshot.data() : null;
  if (!window || window.sedeId !== actor.siteId) throw new HttpsError("not-found", "El simulacro no existe.");
  const end = windowEnd(window, nowMillis);
  if (end === null) throw new HttpsError("failed-precondition", "La encuesta se abre cuando termina el simulacro.");
  if (nowMillis - end > SURVEY_DAYS * MS_PER_DAY) throw new HttpsError("failed-precondition", "La encuesta de este simulacro ya cerró.");
  const config = await loadSiteConfig(db, actor.siteId);
  try {
    await db.collection("encuestasSimulacro").doc(surveyDocId(windowId, actor.uid)).create({
      sedeId: actor.siteId,
      ventanaId: windowId,
      rol: actor.role,
      ...answer,
      respondidaAt: Timestamp.fromMillis(nowMillis),
      retentionDeleteAt: retentionFrom(config, nowMillis),
    });
  } catch (error) {
    if (error.code === 6) return {guardada: false, duplicada: true};
    throw error;
  }
  return {guardada: true, duplicada: false};
}

function surveySummary(answers) {
  const alarma = Object.fromEntries(ALARM_ANSWERS.map((key) => [key, 0]));
  let total = 0;
  for (const answer of answers) {
    total += answer.supoQueHacer;
    if (answer.alarmaATiempo in alarma) alarma[answer.alarmaATiempo] += 1;
  }
  return {
    respuestas: answers.length,
    promedioSupoQueHacer: answers.length ? Math.round((total / answers.length) * 10) / 10 : null,
    alarma,
    comentarios: answers.map((answer) => answer.comentario).filter(Boolean).slice(0, MAX_COMMENTS_FOR_AI),
  };
}

// Las salas donde alguna alerta escaló o venció: dónde el protocolo no alcanzó.
function roomsNeedingCover(incidents) {
  const rooms = new Map();
  for (const incident of incidents) {
    const escalated = millisOf(incident.escaladoAt) !== null || (incident.nivelEfectivo && incident.nivelEfectivo !== incident.nivel);
    if (!escalated && incident.estado !== "EXPIRED") continue;
    const name = String(incident.salaNombreSnapshot || "Sin sala").slice(0, 80);
    rooms.set(name, (rooms.get(name) || 0) + 1);
  }
  return [...rooms.entries()].sort((a, b) => b[1] - a[1]).map(([sala, veces]) => ({sala, veces}));
}

// HU-25: contrasta lo planificado con lo que pasó. Las salas participantes que no enviaron
// ninguna alerta son la señal más clara de que alguien no supo o no pudo pedir ayuda.
async function planSummary(db, siteId, window, incidents) {
  const expected = window.nivelEsperado || null;
  const participants = window.participantes || {};
  const roomIds = Array.isArray(participants.salaIds) ? participants.salaIds : [];
  const withAlert = new Set(incidents.map((incident) => incident.salaId).filter(Boolean));
  const silentIds = roomIds.filter((id) => !withAlert.has(id));
  let silent = [];
  if (silentIds.length) {
    const refs = silentIds.slice(0, 100).map((id) => db.collection("sedes").doc(siteId).collection("salas").doc(id));
    silent = (await db.getAll(...refs)).map((snapshot, index) => (snapshot.exists ? String(snapshot.get("nombre") || silentIds[index]) : silentIds[index]));
  }
  return {
    nivelEsperado: expected,
    alertasDelNivelEsperado: expected ? incidents.filter((incident) => incident.nivel === expected).length : null,
    salasParticipantes: roomIds.length,
    rolesParticipantes: Array.isArray(participants.roles) ? participants.roles : [],
    salasSinAlerta: silent,
  };
}

function seconds(value) {
  if (value === null || value === undefined) return "sin datos";
  const rounded = Math.round(value);
  return rounded < 60 ? `${rounded} s` : `${Math.floor(rounded / 60)} min ${String(rounded % 60).padStart(2, "0")} s`;
}

function list(items) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
}

// Informe automático: reglas simples y explicables, sin IA. Es la base y el respaldo.
function automaticReport({window, current, previous, survey, rooms, plan = null}) {
  const findings = [];
  const actions = [];
  const plazo = current.escalamientoSeg;
  const attended = current.atencion;
  const name = String(window.descripcion || "Simulacro");
  const summary = current.total === 0 ?
    `En «${name}» no se envió ninguna alerta.` :
    `En «${name}» se enviaron ${current.total} ${current.total === 1 ? "alerta" : "alertas"}` +
    `${current.porOrigen.dispositivo ? ` (${current.porOrigen.dispositivo} desde botones físicos)` : ""}. ` +
    (attended.atendidas ?
      `La mitad se atendió en ${seconds(attended.medianaSeg)} o menos, y ${attended.pctDentroDelPlazo ?? 0} % antes de escalar a los ${plazo} s.` :
      "Ninguna alerta fue atendida.");

  if (current.total === 0) {
    findings.push({titulo: "Sin alertas en el simulacro", evidencia: "No hubo alertas para medir la respuesta.", tono: "atencion"});
    actions.push({accion: "Definir antes del próximo simulacro quiénes enviarán alertas y desde qué salas.", porque: "Sin alertas no se puede medir el tiempo de respuesta."});
  }
  if (attended.pctDentroDelPlazo !== null && attended.pctDentroDelPlazo >= 80) {
    findings.push({titulo: "La respuesta llegó a tiempo", evidencia: `${attended.dentroDelPlazo} de ${current.total - (current.porEstado.CANCELLED || 0)} alertas se atendieron antes de ${plazo} s.`, tono: "positivo"});
  }
  if (current.escaladas > 0) {
    findings.push({titulo: `${current.escaladas} ${current.escaladas === 1 ? "alerta escaló" : "alertas escalaron"}`, evidencia: `Nadie respondió en ${plazo} s${rooms.length ? ` en ${list(rooms.map((room) => room.sala))}` : ""}.`, tono: "atencion"});
  }
  if (current.porEstado.EXPIRED > 0) {
    findings.push({titulo: `${current.porEstado.EXPIRED} ${current.porEstado.EXPIRED === 1 ? "alerta venció" : "alertas vencieron"} sin atención`, evidencia: "Nadie tocó «Voy yo» antes del vencimiento.", tono: "critico"});
  }
  if (rooms.length) {
    actions.push({accion: `Definir quién cubre ${list(rooms.slice(0, 3).map((room) => room.sala))} durante los simulacros.`, porque: "Ahí la alerta escaló o venció sin que alguien fuera."});
  }
  if (previous && previous.atencion.medianaSeg !== null && attended.medianaSeg !== null) {
    const delta = Math.round(attended.medianaSeg - previous.atencion.medianaSeg);
    if (Math.abs(delta) >= 5) {
      findings.push({
        titulo: delta < 0 ? "Respondieron más rápido que en el simulacro anterior" : "Respondieron más lento que en el simulacro anterior",
        evidencia: `La mediana pasó de ${seconds(previous.atencion.medianaSeg)} a ${seconds(attended.medianaSeg)}.`,
        tono: delta < 0 ? "positivo" : "atencion",
      });
    }
  }
  if (plan && plan.salasSinAlerta.length) {
    const names = plan.salasSinAlerta;
    findings.push({
      titulo: `${names.length} ${names.length === 1 ? "sala participante no envió" : "salas participantes no enviaron"} alertas`,
      evidencia: `De ${plan.salasParticipantes} salas planificadas, sin alerta: ${list(names.slice(0, 6))}${names.length > 6 ? " y otras" : ""}.`,
      tono: "atencion",
    });
    actions.push({accion: `Preguntar en ${list(names.slice(0, 3))} si supieron cómo pedir apoyo.`, porque: "Estaban en el plan del simulacro y no enviaron ninguna alerta."});
  }
  if (plan && plan.nivelEsperado && plan.alertasDelNivelEsperado === 0 && current.total > 0) {
    findings.push({
      titulo: `No se usó el nivel ${LEVEL_LABELS[plan.nivelEsperado]}`,
      evidencia: `El escenario esperaba alertas de nivel ${LEVEL_LABELS[plan.nivelEsperado]} y no se envió ninguna.`,
      tono: "atencion",
    });
    actions.push({accion: "Repasar con el personal qué situación corresponde a cada nivel.", porque: "El nivel elegido no coincidió con el escenario planificado."});
  }
  const types = current.porTipo || {};
  const falseAlarms = types.falsa_alarma || 0;
  if (falseAlarms > 0 && (falseAlarms >= 2 || falseAlarms / Math.max(1, current.total) >= 0.25)) {
    const where = (current.tipos && current.tipos.falsasAlarmasPorSala) || [];
    findings.push({
      titulo: `${falseAlarms} ${falseAlarms === 1 ? "alerta fue una falsa alarma" : "alertas fueron falsas alarmas"}`,
      evidencia: `Según lo que escribió quien las cerró${where.length ? `; sobre todo en ${list(where.slice(0, 3).map((room) => room.sala))}` : ""}.`,
      tono: "atencion",
    });
    actions.push({
      accion: where.length ? `Revisar dónde está el botón y cómo se cancela una alerta en ${list(where.slice(0, 2).map((room) => room.sala))}.` : "Recordar cómo cancelar una alerta enviada por error.",
      porque: "Las falsas alarmas sacan a alguien de su puesto y cansan al equipo.",
    });
  }
  const slow = current.porSala.filter((room) => room.medianaSeg !== null && room.medianaSeg > plazo);
  if (slow.length) {
    findings.push({titulo: "Salas con respuesta lenta", evidencia: list(slow.map((room) => `${room.sala} (mediana ${seconds(room.medianaSeg)})`)) + ".", tono: "atencion"});
  }
  if (survey.respuestas > 0) {
    if (survey.promedioSupoQueHacer !== null && survey.promedioSupoQueHacer < 3.5) {
      findings.push({titulo: "El personal no tuvo claro qué hacer", evidencia: `Promedio ${String(survey.promedioSupoQueHacer).replace(".", ",")} de 5 en la encuesta (${survey.respuestas} respuestas).`, tono: "atencion"});
      actions.push({accion: "Repasar el protocolo con el personal antes del próximo simulacro.", porque: "La encuesta muestra dudas sobre qué hacer al recibir una alerta."});
    }
    const missed = survey.alarma.no_recibi + survey.alarma.tarde;
    if (missed > 0) {
      findings.push({titulo: "Hubo teléfonos que no avisaron bien", evidencia: `${survey.alarma.no_recibi} ${survey.alarma.no_recibi === 1 ? "persona dice" : "personas dicen"} que no recibió la alarma y ${survey.alarma.tarde} que llegó tarde.`, tono: "atencion"});
      actions.push({accion: "Pedir que revisen «Diagnóstico del teléfono» en Perfil quienes no recibieron la alarma.", porque: "Un permiso de notificaciones o de batería desactivado silencia la alarma."});
    }
  } else {
    actions.push({accion: "Recordar al personal que responda la encuesta del simulacro en la app.", porque: "Sin encuesta no se sabe cómo lo vivió el equipo."});
  }
  if (!actions.length) {
    actions.push({accion: "Repetir el simulacro con otro escenario o en otro horario.", porque: "Este salió bien; variar las condiciones pone a prueba el protocolo."});
  }
  return {resumen: summary, hallazgos: findings.slice(0, 6), recomendaciones: actions.slice(0, 4)};
}

// Datos para la IA: solo agregados y comentarios anónimos; nunca nombres del sistema.
function aiInput({window, current, previous, survey, rooms, plan = null}) {
  const pick = (value) => value && {
    alertas: value.total,
    porNivel: Object.fromEntries(Object.entries(value.porNivel).map(([level, count]) => [LEVEL_LABELS[level], count])),
    desdeBotonFisico: value.porOrigen.dispositivo,
    atendidas: value.atencion.atendidas,
    medianaSegHastaQueAlguienVa: value.atencion.medianaSeg,
    p90Seg: value.atencion.p90Seg,
    pctAntesDeEscalar: value.atencion.pctDentroDelPlazo,
    escaladas: value.escaladas,
    vencidasSinAtencion: value.porEstado.EXPIRED,
    canceladas: value.porEstado.CANCELLED,
    porSala: value.porSala,
    // Tipo de situación según el texto de cierre de cada alerta (salud, conducta, etc.).
    porTipoDeSituacion: value.porTipo,
    falsasAlarmasPorSala: value.tipos && value.tipos.falsasAlarmasPorSala,
  };
  return {
    simulacro: {descripcion: String(window.descripcion || "Simulacro").slice(0, 200), plazoEscalamientoSeg: current.escalamientoSeg},
    esteSimulacro: pick(current),
    simulacroAnterior: previous ? pick(previous) : null,
    salasDondeEscaloOVencio: rooms,
    plan: plan && {
      nivelEsperado: plan.nivelEsperado ? LEVEL_LABELS[plan.nivelEsperado] : null,
      alertasDelNivelEsperado: plan.alertasDelNivelEsperado,
      salasParticipantes: plan.salasParticipantes,
      salasParticipantesSinAlerta: plan.salasSinAlerta,
    },
    encuesta: survey,
  };
}

async function consumeAiQuota(db, siteId, nowMillis) {
  const ref = db.collection("limitesIa").doc(`${siteId}_${dayFormat.format(new Date(nowMillis))}`);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const used = snapshot.exists ? Number(snapshot.data().usados || 0) : 0;
    if (used >= DAILY_AI_LIMIT) return false;
    transaction.set(ref, {sedeId: siteId, usados: used + 1, retentionDeleteAt: Timestamp.fromMillis(nowMillis + 2 * MS_PER_DAY)}, {merge: true});
    return true;
  });
}

async function windowIndicators(db, siteId, windowId, window, config, endMillis) {
  const snapshot = await db.collection("incidentes")
      .where("sedeId", "==", siteId)
      .where("ventanaId", "==", windowId)
      .select("nivel", "nivelEfectivo", "estado", "origen", "salaId", "salaNombreSnapshot", "createdAt", "acknowledgedAt", "escaladoAt", "clasificacion")
      .limit(2000)
      .get();
  const incidents = snapshot.docs.map((document) => document.data());
  const from = millisOf(window.inicio) ?? endMillis - MS_PER_DAY;
  const indicators = computeIndicators(incidents, {from, to: Math.max(from + 1, endMillis + 10 * 60_000), escalamientoSeg: config.escalamientoSeg});
  return {indicators, incidents};
}

async function drillReport(request) {
  const actor = principal(request);
  if (!REPORT_ROLES.includes(actor.role) && !actor.teamAdmin) {
    throw new HttpsError("permission-denied", "Los informes son para administración, dirección y el equipo del proyecto.");
  }
  const data = request.data || {};
  const windowId = safeId(data.ventanaId, "ventanaId");
  const db = getFirestore();
  const reportRef = db.collection("informesSimulacro").doc(windowId);
  const existing = await reportRef.get();
  if (existing.exists && existing.data().sedeId === actor.siteId) {
    const stored = existing.data();
    // Solo se vuelve a pedir a la IA si la vez anterior no resultó (por ejemplo, aún no había clave).
    if (data.regenerar !== true || stored.iaEstado === "ok") return serialize(windowId, stored);
  }

  const nowMillis = Date.now();
  const windowSnapshot = await db.collection("ventanasSimulacro").doc(windowId).get();
  const window = windowSnapshot.exists ? windowSnapshot.data() : null;
  if (!window || window.sedeId !== actor.siteId) throw new HttpsError("not-found", "El simulacro no existe.");
  const end = windowEnd(window, nowMillis);
  if (end === null) throw new HttpsError("failed-precondition", "El informe se genera cuando termina el simulacro.");

  const config = await loadSiteConfig(db, actor.siteId);
  const [{indicators: current, incidents}, surveys, history] = await Promise.all([
    windowIndicators(db, actor.siteId, windowId, window, config, end),
    db.collection("encuestasSimulacro").where("sedeId", "==", actor.siteId).where("ventanaId", "==", windowId).limit(500).get(),
    db.collection("ventanasSimulacro").where("sedeId", "==", actor.siteId).orderBy("inicio", "desc").limit(20).get(),
  ]);
  const startMillis = millisOf(window.inicio);
  const previousDoc = history.docs.find((document) => document.id !== windowId &&
    millisOf(document.get("inicio")) < startMillis && windowEnd(document.data(), nowMillis) !== null);
  const previous = previousDoc ?
    (await windowIndicators(db, actor.siteId, previousDoc.id, previousDoc.data(), config, windowEnd(previousDoc.data(), nowMillis))).indicators :
    null;
  const survey = surveySummary(surveys.docs.map((document) => document.data()));
  const rooms = roomsNeedingCover(incidents);
  const plan = await planSummary(db, actor.siteId, window, incidents);
  const context = {window, current, previous, survey, rooms, plan};
  const automatic = automaticReport(context);

  let aiResult = {estado: "no_solicitada", informe: null};
  if (await consumeAiQuota(db, actor.siteId, nowMillis)) {
    aiResult = await ia.writeDrillReport(aiInput(context));
  } else {
    aiResult = {estado: "limite", informe: null};
  }

  const report = {
    sedeId: actor.siteId,
    ventanaId: windowId,
    descripcion: String(window.descripcion || "Simulacro"),
    inicioMillis: startMillis,
    terminoMillis: end,
    indicadores: current,
    anterior: previous ? {ventanaId: previousDoc.id, descripcion: String(previousDoc.get("descripcion") || "Simulacro"), indicadores: previous} : null,
    encuesta: {respuestas: survey.respuestas, promedioSupoQueHacer: survey.promedioSupoQueHacer, alarma: survey.alarma},
    plan,
    automatico: automatic,
    ia: aiResult.informe,
    iaEstado: aiResult.estado,
    iaModelo: aiResult.informe ? ia.MODEL : null,
    generadoAt: Timestamp.fromMillis(nowMillis),
    generadoPor: actor.uid,
    retentionDeleteAt: retentionFrom(config, nowMillis),
  };
  await reportRef.set(report);
  logger.info("drill_report", {siteId: actor.siteId, windowId, aiStatus: aiResult.estado, alerts: current.total, surveys: survey.respuestas});
  return serialize(windowId, report);
}

function serialize(windowId, report) {
  return {...report, ventanaId: windowId, generadoAtMillis: millisOf(report.generadoAt), generadoAt: undefined, retentionDeleteAt: undefined, generadoPor: undefined};
}

module.exports = {
  consumeAiQuota,
  drillSurvey,
  drillReport,
  automaticReport,
  surveySummary,
  surveyDocId,
  parseSurveyAnswer,
  roomsNeedingCover,
  planSummary,
  windowEnd,
  aiInput,
  DAILY_AI_LIMIT,
};
