"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("../src/horarios");
const {slug} = require("../src/proveedor");

test("horarios: la hora de Chile se convierte a UTC con y sin horario de verano", () => {
  // Diciembre: verano en Chile (UTC-3).
  assert.equal(new Date(h.localToMillis("2026-12-05", "08:00")).toISOString(), "2026-12-05T11:00:00.000Z");
  // Julio: invierno (UTC-4).
  assert.equal(new Date(h.localToMillis("2026-07-06", "08:00")).toISOString(), "2026-07-06T12:00:00.000Z");
  assert.equal(h.localParts(Date.parse("2026-12-05T11:00:00Z")).date, "2026-12-05");
});

test("horarios: día de la semana ISO y suma de días", () => {
  assert.equal(h.isoWeekday("2026-12-05"), 6); // sábado
  assert.equal(h.isoWeekday("2026-11-16"), 1); // lunes
  assert.equal(h.isoWeekday("2026-11-22"), 7); // domingo
  assert.equal(h.addDays("2026-12-31", 1), "2027-01-01");
});

test("horarios: una ocurrencia solo existe en los días, la vigencia y el estado activos", () => {
  const base = {estado: "ACTIVO", dias: [1, 2, 3, 4, 5], desde: "08:00", hasta: "13:00", vigenteDesde: "2026-11-01", vigenteHasta: "2026-12-31"};
  const lunes = h.occurrenceOn(base, "2026-11-30");
  assert.equal(new Date(lunes.startMillis).toISOString(), "2026-11-30T11:00:00.000Z");
  assert.equal(lunes.endMillis - lunes.startMillis, 5 * 3_600_000);
  assert.equal(h.occurrenceOn(base, "2026-12-05"), null); // sábado
  assert.equal(h.occurrenceOn(base, "2027-01-04"), null); // fuera de vigencia
  assert.equal(h.occurrenceOn({...base, estado: "PAUSADO"}, "2026-11-30"), null);
  assert.ok(h.occurrenceOn({...base, vigenteHasta: null}, "2030-01-07")); // para siempre
  assert.equal(h.occurrenceId("abc", "2026-11-30"), "h_abc_20261130");
});

test("horarios: la validación rechaza horas, días y vigencias inválidas", () => {
  const ok = {descripcion: "Jornada", dias: [5, 1, 1], desde: "08:00", hasta: "13:00", vigenteDesde: "2026-11-01"};
  const parsed = h.parseSchedule(ok);
  assert.deepEqual(parsed.dias, [1, 5]);
  assert.equal(parsed.vigenteHasta, null);
  const invalid = (data) => assert.throws(() => h.parseSchedule({...ok, ...data}), (e) => e.code === "invalid-argument");
  invalid({dias: []});
  invalid({dias: [0]});
  invalid({desde: "8:00"});
  invalid({hasta: "07:00"});
  invalid({vigenteHasta: "2026-10-01"});
});

test("proveedor: el id de una sede nueva es legible y válido", () => {
  const id = slug("Escuela de Lenguaje El Castillo Infantil");
  assert.match(id, /^escuela-de-lenguaje-el-castillo-infantil-[0-9a-f]{4}$/);
  assert.match(slug("¡¡!!"), /^sede-[0-9a-f]{4}$/);
});
