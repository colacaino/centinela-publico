"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {automaticReport, surveySummary, surveyDocId, parseSurveyAnswer, roomsNeedingCover, windowEnd, aiInput} = require("../src/informes");
const {computeIndicators} = require("../src/indicadores");
const {sanitize, SCHEMA} = require("../src/ia");

const T0 = Date.UTC(2026, 11, 1, 13, 0, 0);
const inc = (over) => ({nivel: "2", nivelEfectivo: "2", estado: "RESOLVED", origen: "app", salaNombreSnapshot: "Sala 101",
  createdAt: T0, acknowledgedAt: T0 + 30_000, escaladoAt: null, ...over});
const indicators = (list) => computeIndicators(list, {from: T0 - 60_000, to: T0 + 3_600_000, escalamientoSeg: 90});

test("HU-26: la encuesta valida sus respuestas y limpia el comentario", () => {
  assert.deepEqual(parseSurveyAnswer({supoQueHacer: 4, alarmaATiempo: "si", comentario: "  Bien\n\n todo  "}),
      {supoQueHacer: 4, alarmaATiempo: "si", comentario: "Bien todo"});
  assert.equal(parseSurveyAnswer({supoQueHacer: 3, alarmaATiempo: "tarde", comentario: "x".repeat(900)}).comentario.length, 500);
  assert.throws(() => parseSurveyAnswer({supoQueHacer: 6, alarmaATiempo: "si"}), /1 a 5/);
  assert.throws(() => parseSurveyAnswer({supoQueHacer: 2, alarmaATiempo: "quizas"}), /alarmaATiempo/);
});

test("HU-26: la encuesta es anónima pero no admite duplicados", () => {
  const id = surveyDocId("ventana1", "uid-ana");
  assert.equal(id, surveyDocId("ventana1", "uid-ana"));
  assert.notEqual(id, surveyDocId("ventana1", "uid-pedro"));
  assert.doesNotMatch(id, /uid-ana/);
});

test("una ventana termina al cerrarse o al pasar su fin; la planificada no", () => {
  assert.equal(windowEnd({estado: "CERRADA", cerradaAt: 50, fin: 100}, 60), 50);
  assert.equal(windowEnd({estado: "ABIERTA", fin: 100}, 99), null);
  assert.equal(windowEnd({estado: "ABIERTA", fin: 100}, 101), 100);
  assert.equal(windowEnd({estado: "PLANIFICADA", fin: 1}, 101), null);
});

test("HU-15: el informe automático explica con cifras y recomienda", () => {
  const current = indicators([
    inc({}), inc({acknowledgedAt: T0 + 150_000, escaladoAt: T0 + 90_000, nivelEfectivo: "3", salaNombreSnapshot: "Laboratorio"}),
    inc({estado: "EXPIRED", acknowledgedAt: null, salaNombreSnapshot: "Gimnasio"}),
  ]);
  const previous = indicators([inc({acknowledgedAt: T0 + 120_000})]);
  const survey = surveySummary([
    {supoQueHacer: 2, alarmaATiempo: "no_recibi", comentario: "No sonó"},
    {supoQueHacer: 3, alarmaATiempo: "si", comentario: ""},
  ]);
  const rooms = roomsNeedingCover([
    inc({escaladoAt: T0, salaNombreSnapshot: "Laboratorio"}), inc({estado: "EXPIRED", salaNombreSnapshot: "Gimnasio"}), inc({}),
  ]);
  const report = automaticReport({window: {descripcion: "Evacuación"}, current, previous, survey, rooms});
  assert.match(report.resumen, /«Evacuación» se enviaron 3 alertas/);
  const titles = report.hallazgos.map((item) => item.titulo).join(" | ");
  assert.match(titles, /1 alerta escaló/);
  assert.match(titles, /venció sin atención/);
  assert.match(titles, /más rápido que en el simulacro anterior/);
  assert.match(titles, /no tuvo claro qué hacer/);
  assert.match(titles, /teléfonos que no avisaron/);
  assert.ok(report.recomendaciones.length >= 2 && report.recomendaciones.length <= 4);
  assert.match(report.recomendaciones[0].accion, /Laboratorio y Gimnasio|Gimnasio y Laboratorio/);
});

test("HU-15: sin alertas ni encuesta igual hay un informe útil", () => {
  const report = automaticReport({window: {descripcion: "S"}, current: indicators([]), previous: null, survey: surveySummary([]), rooms: []});
  assert.match(report.resumen, /no se envió ninguna alerta/);
  assert.ok(report.recomendaciones.length >= 1);
});

test("HU-15: la IA recibe agregados, no nombres ni identificadores", () => {
  const current = indicators([{...inc({}), nombreEmisorSnapshot: "Ana Rojas", acknowledgedByName: "Pedro Soto", emisorUid: "u1"}]);
  const input = JSON.stringify(aiInput({window: {descripcion: "S"}, current, previous: null, survey: surveySummary([]), rooms: []}));
  assert.doesNotMatch(input, /Ana Rojas|Pedro Soto|u1/);
  assert.match(input, /medianaSegHastaQueAlguienVa/);
});

test("HU-15: la salida de la IA se recorta y valida, y el esquema es estricto", () => {
  const clean = sanitize({
    resumen: "x".repeat(2000),
    hallazgos: Array.from({length: 9}, (_, i) => ({titulo: `H${i}`, evidencia: "e", tono: i === 0 ? "raro" : "positivo"})),
    recomendaciones: [{accion: "", porque: "p"}, {accion: "A", porque: "p"}],
    temasEncuesta: [{tema: "T", menciones: -2}],
  });
  assert.equal(clean.resumen.length, 900);
  assert.equal(clean.hallazgos.length, 5);
  assert.equal(clean.hallazgos[0].tono, "atencion");
  assert.deepEqual(clean.recomendaciones, [{accion: "A", porque: "p"}]);
  assert.equal(clean.temasEncuesta[0].menciones, 0);
  assert.equal(SCHEMA.additionalProperties, false);
});

test("HU-25: el plan valida nivel y participantes; vacío significa todos", () => {
  const {parsePlan} = require("../src/ventanas");
  assert.deepEqual(parsePlan({}), {nivelEsperado: null, participantes: {roles: [], salaIds: []}});
  assert.deepEqual(parsePlan({nivelEsperado: "3", participantes: {roles: ["docente", "docente", "inspector"], salaIds: ["s1", "s1"]}}),
      {nivelEsperado: "3", participantes: {roles: ["docente", "inspector"], salaIds: ["s1"]}});
  assert.throws(() => parsePlan({nivelEsperado: "4"}), /nivelEsperado/);
  assert.throws(() => parsePlan({participantes: {roles: ["admin"]}}), /roles/);
  assert.throws(() => parsePlan({participantes: {salaIds: ["a/b"]}}), /salaId/);
});

test("HU-25: el informe contrasta el plan con lo que pasó", () => {
  const current = indicators([inc({})]);
  const plan = {nivelEsperado: "3", alertasDelNivelEsperado: 0, salasParticipantes: 3, rolesParticipantes: [], salasSinAlerta: ["Sala 102", "Biblioteca"]};
  const report = automaticReport({window: {descripcion: "S"}, current, previous: null, survey: surveySummary([]), rooms: [], plan});
  const titles = report.hallazgos.map((item) => item.titulo).join(" | ");
  assert.match(titles, /2 salas participantes no enviaron alertas/);
  assert.match(titles, /No se usó el nivel Crítico/);
  assert.match(report.recomendaciones.map((item) => item.accion).join(), /Sala 102 y Biblioteca/);
});
