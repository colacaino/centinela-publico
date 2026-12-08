"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {Timestamp} = require("firebase-admin/firestore");
const {discardStaleDispatch, MAX_EVENT_AGE_MS, EXPIRED_DISPATCH} = require("../src/dispatch_guard");
const {claimDispatch} = require("../src/notifications");

const NOW = 1_800_000_000_000;

function fixture({status = "FAILED", missing = false} = {}) {
  const incidentId = "inc-test-age";
  const ref = {id: incidentId, path: `incidentes/${incidentId}`};
  const dispatchRef = {path: `despachosNotificacion/${incidentId}`};
  const documents = new Map([
    [ref.path, {estado: "ACKNOWLEDGED", fanoutStatus: status}],
    [dispatchRef.path, {status}],
  ]);
  if (missing) documents.delete(ref.path);
  const writes = [];
  const db = {
    collection(name) {
      assert.equal(name, "despachosNotificacion");
      return {doc(id) { assert.equal(id, incidentId); return dispatchRef; }};
    },
    async runTransaction(fn) {
      return fn({
        async get(target) { return {exists: documents.has(target.path), data: () => documents.get(target.path)}; },
        update(target, data) { writes.push(target.path); documents.set(target.path, {...documents.get(target.path), ...data}); },
        set(target, data) { writes.push(target.path); documents.set(target.path, {...documents.get(target.path), ...data}); },
      });
    },
  };
  const event = {time: new Date(NOW - MAX_EVENT_AGE_MS - 1).toISOString(), data: {id: incidentId, ref}};
  const errors = [];
  const options = {nowMillis: NOW, logError: (...args) => errors.push(args)};
  return {db, ref, dispatchRef, documents, writes, event, errors, options};
}

test("evento de más de diez minutos registra error, persiste el vencimiento y termina sin lanzar", async () => {
  const f = fixture();
  assert.equal(await discardStaleDispatch(f.event, f.db, f.options), true);
  assert.deepEqual(f.errors[0], ["incident_dispatch_expired", {
    incidentId: f.ref.id, eventAgeMs: MAX_EVENT_AGE_MS + 1, reason: "event_age_exceeded",
  }]);
  const incident = f.documents.get(f.ref.path);
  assert.equal(incident.estado, "ACKNOWLEDGED");
  assert.equal(incident.fanoutStatus, EXPIRED_DISPATCH);
  assert.equal(incident.fanoutEventAgeMs, MAX_EVENT_AGE_MS + 1);
  assert.equal(f.documents.get(f.dispatchRef.path).status, EXPIRED_DISPATCH);
  assert.equal(f.writes.length, 2);
  await discardStaleDispatch(f.event, f.db, {...f.options, nowMillis: NOW + 1000});
  assert.equal(f.writes.length, 2, "el mismo incidentId no vuelve a escribir");
});

test("diez minutos exactos y eventos recientes siguen al despacho sin leer Firestore", async () => {
  for (const age of [0, MAX_EVENT_AGE_MS]) {
    const f = fixture();
    f.event.time = new Date(NOW - age).toISOString();
    assert.equal(await discardStaleDispatch(f.event, {}, f.options), false);
    assert.equal(f.errors.length, 0);
  }
});

test("un despacho completado o un incidente eliminado no se sobrescribe ni recrea", async () => {
  for (const options of [{status: "COMPLETED"}, {missing: true}]) {
    const f = fixture(options);
    assert.equal(await discardStaleDispatch(f.event, f.db, f.options), true);
    assert.equal(f.writes.length, 0);
  }
});

test("sin CloudEvent.time usa createTime inmutable; tiempo inválido queda registrado", async () => {
  const f = fixture();
  delete f.event.time;
  f.event.data.createTime = Timestamp.fromMillis(NOW - MAX_EVENT_AGE_MS - 5);
  assert.equal(await discardStaleDispatch(f.event, f.db, f.options), true);
  assert.equal(f.errors[0][1].eventAgeMs, MAX_EVENT_AGE_MS + 5);
  const invalid = fixture();
  invalid.event.time = "invalid";
  assert.equal(await discardStaleDispatch(invalid.event, invalid.db, invalid.options), true);
  assert.equal(invalid.errors[0][1].reason, "invalid_event_time");
});

test("si la marca no se puede persistir no se confirma el evento en silencio", async () => {
  const f = fixture();
  f.db.runTransaction = async () => { throw new Error("firestore_unavailable"); };
  await assert.rejects(discardStaleDispatch(f.event, f.db, f.options), /firestore_unavailable/);
  assert.equal(f.errors.length, 1);
  assert.equal(f.writes.length, 0);
});

test("claimDispatch tampoco puede reabrir un despacho vencido por incidentId", async () => {
  const f = fixture({status: EXPIRED_DISPATCH});
  f.documents.get(f.ref.path).estado = "CREATED";
  assert.equal((await claimDispatch(f.db, f.ref, f.dispatchRef)).claimed, false);
  assert.equal(f.writes.length, 0);
});
