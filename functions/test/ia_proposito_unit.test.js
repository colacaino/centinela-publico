"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const ia = require("../src/ia");
const {ruleClassify, closingText} = require("../src/clasificacion");
const {ruleProposal, roomsFromIncidents} = require("../src/propuesta");
const {computeIndicators} = require("../src/indicadores");
const {automaticReport} = require("../src/informes");

const DAY = 86_400_000;
test("las reglas clasifican el texto de cierre sin IA", () => {
  assert.equal(ruleClassify("Estudiante se desmayó, se llevó a enfermería"), "salud");
  assert.equal(ruleClassify("Pelea entre dos estudiantes, se separaron"), "conducta");
  assert.equal(ruleClassify("Lo apreté sin querer"), "falsa_alarma");
  assert.equal(ruleClassify("Olor a humo en el laboratorio"), "infraestructura");
  assert.equal(ruleClassify("Persona extraña en el pasillo"), "seguridad");
  assert.equal(ruleClassify("Todo bien"), "otro");
});

test("solo se clasifica una alerta cerrada con texto", () => {
  assert.deepEqual(closingText({estado: "RESOLVED", resolutionReason: "Se atendió"}), {texto: "Se atendió", accion: "resuelta"});
  assert.deepEqual(closingText({estado: "CANCELLED", cancellationReason: "Error"}), {texto: "Error", accion: "cancelada"});
  assert.equal(closingText({estado: "ACKNOWLEDGED"}), null);
  assert.equal(closingText({estado: "EXPIRED"}), null);
});

test("la IA clasifica con un esquema cerrado", () => {
  const schema = ia.CLASSIFY_SCHEMA;
  assert.deepEqual(schema.properties.tipo.enum, ["salud", "conducta", "seguridad", "infraestructura", "falsa_alarma", "otro"]);
  assert.equal(schema.additionalProperties, false);
});

test("los indicadores cuentan los tipos y las falsas alarmas por sala", () => {
  const base = {nivel: "1", estado: "RESOLVED", origen: "app", createdAt: 1000};
  const result = computeIndicators([
    {...base, salaNombreSnapshot: "Sala 1", clasificacion: {tipo: "falsa_alarma", origen: "ia"}},
    {...base, salaNombreSnapshot: "Sala 1", clasificacion: {tipo: "falsa_alarma", origen: "reglas"}},
    {...base, salaNombreSnapshot: "Sala 2", clasificacion: {tipo: "salud", origen: "ia"}},
    {...base, salaNombreSnapshot: "Sala 3"},
  ], {from: 0, to: DAY, escalamientoSeg: 90});
  assert.equal(result.porTipo.falsa_alarma, 2);
  assert.equal(result.porTipo.salud, 1);
  assert.equal(result.tipos.sinClasificar, 1);
  assert.equal(result.tipos.conIa, 2);
  assert.deepEqual(result.tipos.falsasAlarmasPorSala, [{sala: "Sala 1", veces: 2}]);
});

test("el informe automático señala las falsas alarmas y dónde ocurren", () => {
  const base = {nivel: "1", estado: "CANCELLED", origen: "dispositivo", createdAt: 1000, salaNombreSnapshot: "Sala 7"};
  const current = computeIndicators([
    {...base, clasificacion: {tipo: "falsa_alarma"}},
    {...base, clasificacion: {tipo: "falsa_alarma"}},
  ], {from: 0, to: DAY, escalamientoSeg: 90});
  const report = automaticReport({window: {descripcion: "Prueba"}, current, previous: null, survey: {respuestas: 0, alarma: {}}, rooms: []});
  assert.ok(report.hallazgos.some((item) => /falsas alarmas/.test(item.titulo)));
  assert.ok(report.recomendaciones.some((item) => /Sala 7/.test(item.accion)));
});

test("la propuesta por reglas apunta a lo más débil y se explica con cifras", () => {
  const rooms = [{id: "r1", nombre: "Sala 1"}, {id: "r2", nombre: "Sala 2"}, {id: "r3", nombre: "Sala 3"}, {id: "r4", nombre: "Sala 4"}];
  const incidents = [
    {salaId: "r1", nivel: "1", estado: "RESOLVED", origen: "app", createdAt: 1000, acknowledgedAt: 1000 + 200_000, clasificacion: {tipo: "salud"}},
    {salaId: "r2", nivel: "1", estado: "RESOLVED", origen: "app", createdAt: 1000, acknowledgedAt: 1000 + 20_000, clasificacion: {tipo: "salud"}},
  ];
  const recent = computeIndicators(incidents, {from: 0, to: DAY, escalamientoSeg: 90});
  const proposal = ruleProposal({
    rooms,
    roomStats: roomsFromIncidents(incidents, 90),
    recent,
    plazo: 90,
    lastReport: {descripcion: "Sismo", plan: {salasSinAlerta: ["Sala 4"]}},
  });
  assert.equal(proposal.salaIds[0], "r4", "primero la sala que no envió alertas en el plan");
  assert.ok(proposal.salaIds.includes("r1"), "la sala lenta");
  assert.ok(proposal.salaIds.includes("r3"), "la sala sin alertas en 90 días");
  assert.ok(!proposal.salaIds.includes("r2"), "la sala que respondió bien queda fuera");
  assert.ok(["2", "3"].includes(proposal.nivelEsperado), "el nivel es coherente con el escenario");
  assert.notEqual(proposal.descripcion, "Emergencia de salud en sala", "propone un tipo de situación no ensayado");
  assert.match(proposal.porque, /Sismo/);
});
