"use strict";

// ADR-022: barrido de respaldo cuando Cloud Tasks no venció ni escaló a tiempo.
const test = require("node:test");
const assert = require("node:assert/strict");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {sweepIncidents, GRACE_MS} = require("../src/sweep");
const {setupApp, seedSite, mockMessaging} = require("./helpers/backend");

setupApp(test);

const SITE = "site-barrido";
const MINUTE = 60_000;
let counter = 0;

async function pending({createdAgoMs, expiresInMs, estado = "NOTIFIED", nivel = "1"}) {
  counter += 1;
  const now = Date.now();
  const ref = getFirestore().collection("incidentes").doc(`inc-barrido-${counter}-${now.toString(36)}`);
  await ref.set({
    schemaVersion: 2,
    nivel,
    nivelEfectivo: nivel,
    etiqueta: "Apoyo",
    sedeId: SITE,
    salaId: "room-1",
    salaNombreSnapshot: "Sala 101",
    origen: "app",
    emisorUid: "docente-barrido",
    nombreEmisorSnapshot: "Docente",
    simulacro: true,
    estado,
    createdAt: Timestamp.fromMillis(now - createdAgoMs),
    expiresAt: Timestamp.fromMillis(now + expiresInMs),
    retentionDeleteAt: Timestamp.fromMillis(now + 90 * 24 * 60 * MINUTE),
  });
  return ref;
}

async function eventsOf(ref, tipo) {
  return (await ref.collection("eventos").where("tipo", "==", tipo).get()).docs.map((item) => item.data());
}

test.before(async () => {
  await seedSite(SITE);
});

test("ADR-022: vence con evento de origen barrido lo que la tarea no venció", async (t) => {
  mockMessaging(t);
  const ref = await pending({createdAgoMs: 10 * MINUTE, expiresInMs: -5 * MINUTE});
  await sweepIncidents(getFirestore(), Date.now());
  assert.equal((await ref.get()).data().estado, "EXPIRED");
  const events = await eventsOf(ref, "EXPIRED");
  assert.equal(events.length, 1);
  assert.equal(events[0].origen, "barrido");
});

test("ADR-022: escala con evento de origen barrido lo que la tarea no escaló", async (t) => {
  mockMessaging(t);
  const ref = await pending({createdAgoMs: 90_000 + GRACE_MS + 30_000, expiresInMs: MINUTE});
  await sweepIncidents(getFirestore(), Date.now());
  const stored = (await ref.get()).data();
  assert.equal(stored.estado, "ESCALATED");
  assert.equal(stored.nivelEfectivo, "2");
  const events = await eventsOf(ref, "ESCALATED");
  assert.equal(events.length, 1);
  assert.equal(events[0].origen, "barrido");
});

test("ADR-022: respeta los 2 minutos de gracia y no toca lo que la tarea aún puede hacer", async (t) => {
  mockMessaging(t);
  const recentExpiry = await pending({createdAgoMs: 6 * MINUTE, expiresInMs: -MINUTE});
  const recentEscalation = await pending({createdAgoMs: 90_000 + MINUTE, expiresInMs: 2 * MINUTE});
  await sweepIncidents(getFirestore(), Date.now());
  assert.equal((await recentExpiry.get()).data().estado, "NOTIFIED");
  assert.equal((await recentEscalation.get()).data().estado, "NOTIFIED");
});

test("ADR-022: no toca incidentes reconocidos ni cerrados, y es idempotente", async (t) => {
  mockMessaging(t);
  const acknowledged = await pending({createdAgoMs: 10 * MINUTE, expiresInMs: -5 * MINUTE, estado: "ACKNOWLEDGED"});
  const overdue = await pending({createdAgoMs: 10 * MINUTE, expiresInMs: -5 * MINUTE});
  await sweepIncidents(getFirestore(), Date.now());
  await sweepIncidents(getFirestore(), Date.now());
  assert.equal((await acknowledged.get()).data().estado, "ACKNOWLEDGED");
  assert.equal((await eventsOf(overdue, "EXPIRED")).length, 1);
});
