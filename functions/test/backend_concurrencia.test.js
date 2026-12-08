"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {getFirestore} = require("firebase-admin/firestore");
const incidents = require("../src/incidents");
const {setupApp, request, seedSite} = require("./helpers/backend");

setupApp(test);

const SITE = "site-concurrency";
const RUNS = 200;
const BATCH = 20;
const CONTENDERS = ["inspector-a", "inspector-b", "inspector-c"];

async function concurrentRun(db, run) {
  const created = await incidents.createIncident(request(`teacher-${run}`, "docente", SITE, {
    nivel: "3", salaId: "room-1", idempotencyKey: `request-concurrency-${run}-000`,
  }));
  const results = await Promise.all(CONTENDERS.map((uid) => incidents.acknowledgeIncident(
      request(uid, "inspector", SITE, {incidentId: created.incidentId}),
  )));
  const ref = db.collection("incidentes").doc(created.incidentId);
  const stored = (await ref.get()).data();
  const winners = results.filter((result) => result.duplicate === false);
  assert.equal(winners.length, 1, `ejecución ${run}: más de un ganador`);
  assert.equal(stored.acknowledgedBy, winners[0].acknowledgedBy);
  results.forEach((result) => assert.equal(result.acknowledgedBy, stored.acknowledgedBy));
  const events = await ref.collection("eventos").where("tipo", "==", "ACKNOWLEDGED").get();
  assert.equal(events.size, 1, `ejecución ${run}: más de un evento de ACK`);
}

// En cada ejecución tres responsables compiten por el mismo incidente. Los lotes corren
// en paralelo porque incidentes distintos no compiten entre sí y el emulador tarda
// unos 3 s en resolver cada conflicto.
test("KPI-06: 200 ACK concurrentes, siempre un único responsable", {timeout: 400_000}, async () => {
  await seedSite(SITE);
  const db = getFirestore();
  for (let start = 0; start < RUNS; start += BATCH) {
    const runs = Array.from({length: BATCH}, (_, index) => start + index);
    await Promise.all(runs.map((run) => concurrentRun(db, run)));
  }
});

test("CP-04: reintentos simultáneos con la misma clave crean una sola alerta", async () => {
  const site = "site-concurrency-create";
  await seedSite(site);
  const input = request("teacher-parallel", "docente", site, {
    nivel: "2", salaId: "room-1", idempotencyKey: "request-parallel-00001",
  });
  const results = await Promise.all(Array.from({length: 5}, () => incidents.createIncident(input)));
  assert.equal(new Set(results.map((result) => result.incidentId)).size, 1);
  assert.equal(results.filter((result) => result.duplicate === false).length, 1);
  const created = await getFirestore().collection("incidentes").where("sedeId", "==", site).get();
  assert.equal(created.size, 1);
});
