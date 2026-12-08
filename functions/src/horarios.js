"use strict";

// Horarios de simulacro (como una alarma): «lunes a viernes de 08:00 a 13:00, para siempre o
// hasta una fecha, con pausa». Cada horario genera, para hoy y mañana, una ventana normal de
// `ventanasSimulacro` con id determinista `h_<horario>_<AAAAMMDD>`. Así el botón, la app, los
// informes y los indicadores siguen funcionando igual que con una ventana abierta a mano.

const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {HttpsError} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const {principal} = require("./authz");
const {writeAudit} = require("./audit");
const {configFromSnapshot, configRef, retentionFrom} = require("./config");
const {requiredString, safeId} = require("./validation");
const {WINDOW_STATES} = require("./ventanas");

const ZONE = "America/Santiago";
const SCHEDULE_ROLES = Object.freeze(["admin", "direccion"]);
const STATES = Object.freeze({ACTIVE: "ACTIVO", PAUSED: "PAUSADO"});
const MAX_SCHEDULES = 20;
const DAYS_AHEAD = 2; // hoy y mañana
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

// ---------------------------------------------------------------- tiempo local
const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

function localParts(millis) {
  const parts = Object.fromEntries(formatter.formatToParts(new Date(millis)).map((p) => [p.type, p.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second),
  };
}

function offsetAt(millis) {
  const p = localParts(millis);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(millis / 1000) * 1000;
}

// «2026-12-05» + «08:00» en hora de Chile -> milisegundos UTC (considera el horario de verano).
function localToMillis(date, time) {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let result = guess - offsetAt(guess);
  const second = guess - offsetAt(result);
  if (second !== result) result = second;
  return result;
}

// 1 = lunes … 7 = domingo (ISO 8601).
function isoWeekday(date) {
  const [y, m, d] = date.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 ? 7 : day;
}

function addDays(date, days) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- validación
function parseSchedule(data) {
  const days = data.dias;
  if (!Array.isArray(days) || !days.length || days.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) {
    throw new HttpsError("invalid-argument", "dias debe ser una lista con valores de 1 (lunes) a 7 (domingo).");
  }
  const from = String(data.desde || "");
  const to = String(data.hasta || "");
  if (!TIME.test(from) || !TIME.test(to)) {
    throw new HttpsError("invalid-argument", "desde y hasta deben tener el formato HH:MM.");
  }
  if (to <= from) {
    throw new HttpsError("invalid-argument", "La hora de término debe ser posterior a la de inicio.");
  }
  const validFrom = data.vigenteDesde ? String(data.vigenteDesde) : localParts(Date.now()).date;
  const validTo = data.vigenteHasta ? String(data.vigenteHasta) : null;
  if (!DATE.test(validFrom) || (validTo && !DATE.test(validTo))) {
    throw new HttpsError("invalid-argument", "Las fechas de vigencia deben tener el formato AAAA-MM-DD.");
  }
  if (validTo && validTo < validFrom) {
    throw new HttpsError("invalid-argument", "La vigencia termina antes de comenzar.");
  }
  return {
    descripcion: requiredString(data.descripcion, "descripcion", 240),
    dias: [...new Set(days)].sort(),
    desde: from,
    hasta: to,
    vigenteDesde: validFrom,
    vigenteHasta: validTo,
  };
}

// La ocurrencia de un horario en una fecha local, o null si ese día no aplica.
function occurrenceOn(schedule, date) {
  if (schedule.estado !== STATES.ACTIVE) return null;
  if (date < schedule.vigenteDesde) return null;
  if (schedule.vigenteHasta && date > schedule.vigenteHasta) return null;
  if (!schedule.dias.includes(isoWeekday(date))) return null;
  return {date, startMillis: localToMillis(date, schedule.desde), endMillis: localToMillis(date, schedule.hasta)};
}

function occurrenceId(scheduleId, date) {
  return `h_${scheduleId}_${date.replace(/-/g, "")}`;
}

// ---------------------------------------------------------------- generación de ventanas
// Crea las ventanas que falten para hoy y mañana. Nunca reabre una ventana que ya existe
// (por ejemplo, una cerrada a mano «por hoy»).
async function materializeSchedules(db, nowMillis, {siteId = null, scheduleIds = null} = {}) {
  let query = db.collection("horariosSimulacro").where("estado", "==", STATES.ACTIVE);
  if (siteId) query = query.where("sedeId", "==", siteId);
  const snapshot = await query.get();
  const today = localParts(nowMillis).date;
  const configs = new Map();
  let created = 0;
  for (const document of snapshot.docs) {
    if (scheduleIds && !scheduleIds.includes(document.id)) continue;
    const schedule = document.data();
    for (let offset = 0; offset < DAYS_AHEAD; offset += 1) {
      const occurrence = occurrenceOn(schedule, addDays(today, offset));
      if (!occurrence || occurrence.endMillis <= nowMillis) continue;
      if (!configs.has(schedule.sedeId)) {
        configs.set(schedule.sedeId, configFromSnapshot(await configRef(db, schedule.sedeId).get()));
      }
      const ref = db.collection("ventanasSimulacro").doc(occurrenceId(document.id, occurrence.date));
      try {
        await ref.create({
          sedeId: schedule.sedeId,
          horarioId: document.id,
          descripcion: schedule.descripcion,
          inicio: Timestamp.fromMillis(occurrence.startMillis),
          fin: Timestamp.fromMillis(occurrence.endMillis),
          estado: WINDOW_STATES.OPEN,
          creadaPor: "horario",
          abiertaPor: "horario",
          nivelEsperado: null,
          participantes: {roles: [], salaIds: []},
          createdAt: Timestamp.fromMillis(nowMillis),
          retentionDeleteAt: retentionFrom(configs.get(schedule.sedeId), occurrence.endMillis),
        });
        created += 1;
      } catch (error) {
        if (error.code !== 6) throw error; // 6 = ALREADY_EXISTS: ya estaba creada
      }
    }
  }
  return {ventanasCreadas: created};
}

// Al pausar, eliminar o editar: borra las ocurrencias que aún no comienzan y, si se pide,
// cierra la que está en curso.
async function retireOccurrences(db, scheduleId, nowMillis, {closeCurrent}) {
  const windows = await db.collection("ventanasSimulacro").where("horarioId", "==", scheduleId).get();
  const batch = db.batch();
  let changes = 0;
  for (const document of windows.docs) {
    const window = document.data();
    if (window.estado !== WINDOW_STATES.OPEN) continue;
    if (window.inicio.toMillis() > nowMillis) {
      batch.delete(document.ref);
      changes += 1;
    } else if (closeCurrent && window.fin.toMillis() > nowMillis) {
      batch.update(document.ref, {estado: WINDOW_STATES.CLOSED, cerradaPor: "horario", cerradaAt: Timestamp.fromMillis(nowMillis)});
      changes += 1;
    }
  }
  if (changes) await batch.commit();
}

// ---------------------------------------------------------------- callables
async function loadOwnSchedule(db, actor, scheduleId) {
  const ref = db.collection("horariosSimulacro").doc(safeId(scheduleId, "horarioId"));
  const snapshot = await ref.get();
  if (!snapshot.exists || snapshot.data().sedeId !== actor.siteId) {
    throw new HttpsError("not-found", "El horario no existe en esta sede.");
  }
  return {ref, data: snapshot.data()};
}

async function audit(db, actor, action, scheduleId, detail) {
  const config = configFromSnapshot(await configRef(db, actor.siteId).get());
  const batch = db.batch();
  writeAudit(batch, db, actor, config, {accion: action, objetivoTipo: "horario", objetivoId: scheduleId, detalle: detail});
  await batch.commit();
}

// Crea o edita un horario. Editar reemplaza las ocurrencias futuras; la de hoy, si ya
// comenzó, se respeta hasta su término.
async function saveSchedule(request) {
  const actor = principal(request, SCHEDULE_ROLES);
  const data = request.data || {};
  const values = parseSchedule(data);
  const db = getFirestore();
  const nowMillis = Date.now();
  let ref;
  if (data.horarioId) {
    const current = await loadOwnSchedule(db, actor, data.horarioId);
    ref = current.ref;
    await ref.update({...values, updatedAt: Timestamp.fromMillis(nowMillis), updatedBy: actor.uid});
    await retireOccurrences(db, ref.id, nowMillis, {closeCurrent: false});
  } else {
    const existing = await db.collection("horariosSimulacro").where("sedeId", "==", actor.siteId).count().get();
    if (existing.data().count >= MAX_SCHEDULES) {
      throw new HttpsError("resource-exhausted", `Una sede admite hasta ${MAX_SCHEDULES} horarios.`);
    }
    ref = db.collection("horariosSimulacro").doc();
    await ref.create({
      ...values,
      sedeId: actor.siteId,
      estado: STATES.ACTIVE,
      creadoPor: actor.uid,
      createdAt: Timestamp.fromMillis(nowMillis),
      updatedAt: Timestamp.fromMillis(nowMillis),
    });
  }
  await audit(db, actor, data.horarioId ? "HORARIO_EDITADO" : "HORARIO_CREADO", ref.id, {
    descripcion: values.descripcion, dias: values.dias, desde: values.desde, hasta: values.hasta, vigenteHasta: values.vigenteHasta,
  });
  const result = await materializeSchedules(db, nowMillis, {siteId: actor.siteId, scheduleIds: [ref.id]});
  logger.info("drill_schedule_saved", {actorUid: actor.uid, siteId: actor.siteId, scheduleId: ref.id});
  return {horarioId: ref.id, ...result};
}

// Pausar cierra de inmediato la ventana en curso; reanudar vuelve a generar las ventanas.
async function setScheduleState(request) {
  const actor = principal(request, SCHEDULE_ROLES);
  const data = request.data || {};
  const db = getFirestore();
  const {ref, data: current} = await loadOwnSchedule(db, actor, data.horarioId);
  const pause = data.pausar === true;
  const nowMillis = Date.now();
  const target = pause ? STATES.PAUSED : STATES.ACTIVE;
  if (current.estado !== target) {
    await ref.update({estado: target, updatedAt: Timestamp.fromMillis(nowMillis), updatedBy: actor.uid});
    await audit(db, actor, pause ? "HORARIO_PAUSADO" : "HORARIO_REANUDADO", ref.id, {descripcion: current.descripcion});
  }
  if (pause) {
    await retireOccurrences(db, ref.id, nowMillis, {closeCurrent: true});
    return {horarioId: ref.id, estado: target};
  }
  const result = await materializeSchedules(db, nowMillis, {siteId: actor.siteId, scheduleIds: [ref.id]});
  return {horarioId: ref.id, estado: target, ...result};
}

async function deleteSchedule(request) {
  const actor = principal(request, SCHEDULE_ROLES);
  const db = getFirestore();
  const {ref, data: current} = await loadOwnSchedule(db, actor, (request.data || {}).horarioId);
  await retireOccurrences(db, ref.id, Date.now(), {closeCurrent: true});
  await ref.delete();
  await audit(db, actor, "HORARIO_ELIMINADO", ref.id, {descripcion: current.descripcion});
  return {horarioId: ref.id, eliminado: true};
}

module.exports = {
  STATES,
  localParts,
  localToMillis,
  isoWeekday,
  addDays,
  parseSchedule,
  occurrenceOn,
  occurrenceId,
  materializeSchedules,
  saveSchedule,
  setScheduleState,
  deleteSchedule,
};
