"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {computeIndicators, percentile, readRange, daysBetween} = require("../src/indicadores");

// 1 de diciembre de 2026, 12:00 en Chile (UTC-3 en verano).
const BASE = Date.UTC(2026, 11, 1, 15, 0, 0);
const DAY = 86_400_000;

function incident(overrides) {
  const created = overrides.created ?? BASE;
  return {
    nivel: "2",
    nivelEfectivo: overrides.nivel || "2",
    estado: "RESOLVED",
    origen: "app",
    salaNombreSnapshot: "Sala 101",
    createdAt: created,
    acknowledgedAt: overrides.ack === undefined ? created + 40_000 : overrides.ack,
    escaladoAt: null,
    ...overrides,
  };
}

test("HU-14: percentiles con interpolación y sin datos", () => {
  assert.equal(percentile([], 0.5), null);
  assert.equal(percentile([10], 0.5), 10);
  assert.equal(percentile([10, 20, 30, 40], 0.5), 25);
  assert.equal(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 0.9), 91);
});

test("HU-14: el periodo debe ser válido y de hasta un año", () => {
  assert.deepEqual(readRange({desdeMillis: 1, hastaMillis: 2}), {from: 1, to: 2});
  assert.throws(() => readRange({desdeMillis: 5, hastaMillis: 5}), /anterior/);
  assert.throws(() => readRange({desdeMillis: "1", hastaMillis: 2}), /anterior/);
  assert.throws(() => readRange({desdeMillis: 0, hastaMillis: 367 * DAY}), /366 días/);
});

test("HU-14: la serie diaria usa la hora de Chile y no tiene huecos", () => {
  const days = daysBetween(Date.UTC(2026, 11, 1, 3), Date.UTC(2026, 11, 4, 3));
  assert.deepEqual(days, ["2026-12-01", "2026-12-02", "2026-12-03"]);
});

test("HU-14: calcula tiempos de atención, plazo, niveles, salas y días", () => {
  const incidents = [
    incident({ack: BASE + 20_000}),
    incident({nivel: "3", ack: BASE + 80_000, salaNombreSnapshot: "Laboratorio", origen: "dispositivo"}),
    incident({nivel: "1", ack: BASE + 150_000, escaladoAt: BASE + 90_000, nivelEfectivo: "2"}),
    incident({estado: "EXPIRED", ack: null, created: BASE + DAY}),
    incident({estado: "CANCELLED", ack: null, created: BASE + DAY}),
    incident({nivel: "9"}),
  ];
  const result = computeIndicators(incidents, {from: BASE - 3_600_000, to: BASE + 2 * DAY, escalamientoSeg: 90});
  assert.equal(result.total, 5, "el nivel inválido no cuenta");
  assert.deepEqual(result.porNivel, {"1": 1, "2": 3, "3": 1});
  assert.equal(result.porOrigen.dispositivo, 1);
  assert.equal(result.porEstado.EXPIRED, 1);
  assert.equal(result.escaladas, 1);
  assert.equal(result.atencion.atendidas, 3);
  assert.equal(result.atencion.medianaSeg, 80);
  assert.equal(result.atencion.dentroDelPlazo, 2);
  assert.equal(result.atencion.pctDentroDelPlazo, 50, "2 de 4: las canceladas no cuentan");
  assert.deepEqual(result.atencion.histograma.map((item) => item.n), [1, 0, 1, 1, 0]);
  assert.equal(result.atencion.medianaPorNivel["3"], 80);
  assert.equal(result.atencion.medianaPorNivel["2"], 20);
  assert.deepEqual(result.porSala[0], {sala: "Sala 101", total: 4, medianaSeg: 85});
  assert.deepEqual(result.porDia.map((day) => day.total), [3, 2, 0]);
  assert.equal(result.porDia[0]["3"], 1);
});

test("HU-14: los indicadores no exponen personas", () => {
  const result = computeIndicators([incident({nombreEmisorSnapshot: "Ana Rojas", acknowledgedByName: "Pedro Soto"})],
      {from: BASE - 1, to: BASE + 1, escalamientoSeg: 90});
  const text = JSON.stringify(result);
  assert.doesNotMatch(text, /Ana Rojas|Pedro Soto|emisor|acknowledgedBy/);
  assert.equal(result.atencion.pctDentroDelPlazo, 100);
});
