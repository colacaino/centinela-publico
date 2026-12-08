"use strict";

// De punta a punta en emuladores: el trigger real encola tareas reales en el emulador
// de Cloud Tasks, y estas ejecutan las funciones de escalamiento y vencimiento.
// Usa plazos cortos en la configuración de la sede para no esperar 5 minutos.
const test = require("node:test");
const assert = require("node:assert/strict");
const {getFirestore} = require("firebase-admin/firestore");
const incidents = require("../src/incidents");
const {setupApp, request, seedSite} = require("./helpers/backend");

setupApp(test);

const SITE = "site-e2e";

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function waitForState(ref, state, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let current;
  while (Date.now() < deadline) {
    current = (await ref.get()).data();
    if (current.estado === state) return current;
    await sleep(500);
  }
  assert.fail(`No llegó a ${state} a tiempo; estado actual: ${current && current.estado}`);
}

test("HU-35: sin ACK escala con Cloud Tasks y luego vence", {timeout: 120_000}, async () => {
  await seedSite(SITE, {escalamientoSeg: 4, vencimientoSeg: 12});
  const created = await incidents.createIncident(request("teacher-e2e", "docente", SITE, {
    nivel: "1", salaId: "room-1", idempotencyKey: "request-e2e-tasks-0001",
  }));
  const ref = getFirestore().collection("incidentes").doc(created.incidentId);
  const escalated = await waitForState(ref, "ESCALATED", 40_000);
  assert.equal(escalated.nivelEfectivo, "2");
  assert.ok(escalated.escaladoAt);
  await waitForState(ref, "EXPIRED", 60_000);
  const events = await ref.collection("eventos").get();
  const types = events.docs.map((event) => event.data().tipo);
  assert.equal(types.filter((type) => type === "ESCALATED").length, 1);
  assert.equal(types.filter((type) => type === "EXPIRED").length, 1);
});

test("HU-35: un ACK a tiempo deja las tareas sin efecto", {timeout: 120_000}, async () => {
  const created = await incidents.createIncident(request("teacher-e2e-ack", "docente", SITE, {
    nivel: "1", salaId: "room-1", idempotencyKey: "request-e2e-tasks-0002",
  }));
  await incidents.acknowledgeIncident(request("inspector-e2e", "inspector", SITE, {incidentId: created.incidentId}));
  const ref = getFirestore().collection("incidentes").doc(created.incidentId);
  await sleep(16_000);
  const stored = (await ref.get()).data();
  assert.equal(stored.estado, "ACKNOWLEDGED");
  assert.equal(stored.nivelEfectivo, "1");
  assert.equal(stored.escaladoAt, null);
});
