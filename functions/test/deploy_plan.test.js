"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {getPlan} = require("../scripts/deploy_plan");

test("los lotes cubren las 44 Functions una vez y priorizan la prueba de hoy", () => {
  const plan = getPlan();
  assert.deepEqual(plan.batches[0].functions, ["notificarIncidenteV2", "provisionarDispositivo", "salud", "crearUsuarioV2", "guardarSala"]);
  const names = plan.batches.flatMap(b => b.functions);
  assert.equal(names.length, 44);
  assert.equal(new Set(names).size, 44);
  assert.ok(plan.batches.every(b => b.functions.length <= 5));
  assert.equal(plan.waitBetweenBatchesSeconds, 90);
  assert.equal(plan.maxInstancesTotal, 92);
  assert.equal(plan.maxCpuMilliConservative, 15364);
  assert.equal(plan.project, "centinela-inacap");
});

test("el plan bloquea una Function fuera de la política antes de desplegar", () => {
  const source = require("../index");
  const unsafe = {...source, salud: {__endpoint: {...source.salud.__endpoint, cpu: 1}}};
  assert.throws(() => getPlan(unsafe), /salud/);
});
