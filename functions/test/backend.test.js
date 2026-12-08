"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {getFirestore} = require("firebase-admin/firestore");
const incidents = require("../src/incidents");
const notifications = require("../src/notifications");
const intentos = require("../src/intentos");
const {setupApp, request, seedSite, seedUser, mockMessaging, mockTasks, tokensOf} = require("./helpers/backend");

setupApp(test);

const SITE = "site-backend";
const createRequest = (uid, key, data = {}, role = "docente") => request(uid, role, SITE, {
  nivel: "2",
  salaId: "room-1",
  idempotencyKey: key,
  ...data,
});

test.before(async () => {
  await seedSite(SITE);
});

test("CP-02: docente crea una alerta con evento, simulacro y retención desde el servidor", async () => {
  const before = Date.now();
  const created = await incidents.createIncident(createRequest("teacher-create", "request-create-0001", {simulacro: false}));
  assert.equal(created.duplicate, false);
  assert.equal(created.salaNombre, "Sala 101");
  const ref = getFirestore().collection("incidentes").doc(created.incidentId);
  const stored = (await ref.get()).data();
  assert.equal(stored.estado, "CREATED");
  assert.equal(stored.etiqueta, "Urgente");
  assert.equal(stored.nivelEfectivo, "2");
  assert.equal(stored.simulacro, true, "el cliente no decide la marca de simulacro");
  assert.equal(stored.salaNombreSnapshot, "Sala 101");
  const days = (stored.retentionDeleteAt.toMillis() - before) / 86_400_000;
  assert.ok(days >= 89.9 && days <= 90.1, "retención de 90 días desde la creación");
  const expiry = (stored.expiresAt.toMillis() - stored.createdAt.toMillis()) / 1000;
  assert.equal(expiry, 300);
  const events = await ref.collection("eventos").where("tipo", "==", "CREATED").get();
  assert.equal(events.size, 1);
  assert.ok(events.docs[0].data().retentionDeleteAt);
});

test("CP-04: un reintento con la misma clave devuelve el mismo incidente", async () => {
  const input = createRequest("teacher-idempotent", "request-idempotent-0001");
  const first = await incidents.createIncident(input);
  const duplicate = await incidents.createIncident(input);
  assert.equal(first.duplicate, false);
  assert.equal(duplicate.duplicate, true);
  assert.equal(first.incidentId, duplicate.incidentId);
});

test("CP-05: la misma clave con datos distintos se rechaza", async () => {
  await incidents.createIncident(createRequest("teacher-conflict", "request-conflict-0001"));
  await assert.rejects(
      incidents.createIncident(createRequest("teacher-conflict", "request-conflict-0001", {nivel: "3"})),
      (error) => error.code === "already-exists",
  );
});

test("J5: la app no puede emitir sin sala", async () => {
  await assert.rejects(
      incidents.createIncident(createRequest("teacher-room", "request-room-00001", {salaId: null})),
      (error) => error.code === "invalid-argument" && error.details.motivo === "SALA_OBLIGATORIA",
  );
  await assert.rejects(
      incidents.createIncident(createRequest("teacher-room", "request-room-00002", {salaId: "no-existe"})),
      (error) => error.code === "failed-precondition" && error.details.motivo === "SALA_INVALIDA",
  );
});

test("J3: el admin no emite", async () => {
  await assert.rejects(
      incidents.createIncident(createRequest("admin-emit", "request-admin-00001", {}, "admin")),
      (error) => error.code === "permission-denied",
  );
});

test("CP-03: una sede no puede usar salas de otra", async () => {
  await seedSite("site-backend-b");
  await getFirestore().collection("sedes").doc("site-backend-b").collection("salas").doc("room-1").delete();
  await assert.rejects(
      incidents.createIncident(request("teacher-b", "docente", "site-backend-b", {
        nivel: "2", salaId: "room-1", idempotencyKey: "request-other-site-1",
      })),
      (error) => error.code === "failed-precondition",
  );
});

test("HU-30: el retraso se guarda solo si es plausible, como dato no confiable", async () => {
  const valid = await incidents.createIncident(createRequest("teacher-delay", "request-delay-00001", {retrasoEnvioSeg: 42}));
  const stored = (await getFirestore().collection("incidentes").doc(valid.incidentId).get()).data();
  assert.equal(stored.retrasoEnvioSeg, 42);
  assert.equal(incidents.normalizeIncidentRequest({
    nivel: "1", salaId: "room-1", idempotencyKey: "request-delay-00002", retrasoEnvioSeg: 99999,
  }).delaySeconds, null);
});

test("CP-07, CP-08: ACK first-wins, respeta sede y rol, y resuelve el responsable con motivo", async () => {
  const created = await incidents.createIncident(createRequest("teacher-state", "request-state-00000001", {nivel: "3"}));
  const ack = (uid, role, site = SITE) => incidents.acknowledgeIncident(request(uid, role, site, {incidentId: created.incidentId}));
  await assert.rejects(ack("inspector-other", "inspector", "site-other"), (error) => error.code === "permission-denied");
  await assert.rejects(ack("admin-ack", "admin"), (error) => error.code === "permission-denied", "J3: el admin no reconoce");
  await assert.rejects(ack("teacher-ack", "docente"), (error) => error.code === "permission-denied");
  const first = await ack("inspector-state", "inspector");
  assert.equal(first.duplicate, false);
  assert.equal(first.acknowledgedByRole, "inspector");
  const second = await ack("direction-state", "direccion");
  assert.equal(second.duplicate, true);
  assert.equal(second.acknowledgedBy, "inspector-state");
  await assert.rejects(
      incidents.resolveIncident(request("teacher-state", "docente", SITE, {incidentId: created.incidentId, reason: "Resuelto"})),
      (error) => error.code === "permission-denied",
  );
  await assert.rejects(
      incidents.resolveIncident(request("inspector-state", "inspector", SITE, {incidentId: created.incidentId})),
      (error) => error.code === "invalid-argument",
      "HU-07: el motivo es obligatorio",
  );
  await incidents.resolveIncident(request("inspector-state", "inspector", SITE, {incidentId: created.incidentId, reason: "Atendido en la sala"}));
  const stored = (await getFirestore().collection("incidentes").doc(created.incidentId).get()).data();
  assert.equal(stored.estado, "RESOLVED");
  assert.equal(stored.resolvedBy, "inspector-state");
  assert.equal(stored.resolutionReason, "Atendido en la sala");
});

test("el emisor no reconoce su propia alerta", async () => {
  const created = await incidents.createIncident(createRequest("inspector-own", "request-own-0000001", {}, "inspector"));
  await assert.rejects(
      incidents.acknowledgeIncident(request("inspector-own", "inspector", SITE, {incidentId: created.incidentId})),
      (error) => error.code === "permission-denied",
  );
});

test("la matriz viene de configuracion: un cambio se aplica sin tocar el código", async () => {
  const site = "site-custom-matrix";
  await seedSite(site, {matriz: {"1": ["convivencia"], "2": ["convivencia"], "3": ["direccion"]}});
  const created = await incidents.createIncident(request("teacher-custom", "docente", site, {
    nivel: "1", salaId: "room-1", idempotencyKey: "request-custom-00001",
  }));
  await assert.rejects(
      incidents.acknowledgeIncident(request("inspector-custom", "inspector", site, {incidentId: created.incidentId})),
      (error) => error.code === "permission-denied",
  );
  const result = await incidents.acknowledgeIncident(request("conv-custom", "convivencia", site, {incidentId: created.incidentId}));
  assert.equal(result.duplicate, false);
});

test("CP-06: el fan-out sigue la matriz, sin admin y sin usuarios inactivos (R-2)", async (t) => {
  const site = "site-fanout";
  await seedSite(site);
  await seedUser("fan-inspector", "inspector", site, {token: "token-inspector"});
  await seedUser("fan-convivencia", "convivencia", site, {token: "token-convivencia"});
  await seedUser("fan-direccion", "direccion", site, {token: "token-direccion"});
  await seedUser("fan-admin", "admin", site, {token: "token-admin"});
  await seedUser("fan-inactive", "inspector", site, {active: false, token: "token-inactive"});
  const sent = mockMessaging(t);
  mockTasks(t);
  const createdByLevel = async (nivel) => {
    const created = await incidents.createIncident(request(`fan-teacher-${nivel}`, "docente", site, {
      nivel, salaId: "room-1", idempotencyKey: `request-fanout-level-${nivel}`,
    }));
    const snapshot = await getFirestore().collection("incidentes").doc(created.incidentId).get();
    sent.length = 0;
    await notifications.notifyCreatedIncident({data: snapshot});
    return tokensOf(sent);
  };
  assert.deepEqual(await createdByLevel("1"), ["token-inspector"]);
  assert.deepEqual(await createdByLevel("2"), ["token-convivencia", "token-inspector"]);
  assert.deepEqual(await createdByLevel("3"), ["token-convivencia", "token-direccion", "token-inspector"]);
});

test("CP-30, CP-31: un intento no entregado se registra sin crear alerta ni duplicados y avisa a la contraparte", async (t) => {
  const site = "site-attempts";
  await seedSite(site);
  await seedUser("attempts-contraparte", "direccion", site, {token: "token-contraparte"});
  await getFirestore().collection("configuracion").doc(site).update({contraparteUids: ["attempts-contraparte"]});
  const sent = mockMessaging(t);
  const attempt = {
    intentoId: "attempt-0001",
    idempotencyKey: "request-attempt-0001",
    nivel: "2",
    salaId: "room-1",
    ocurridoAtMillis: Date.now() - 120_000,
  };
  const report = () => intentos.reportUndeliveredAttempts(request("attempts-teacher", "docente", site, {intentos: [attempt]}));
  const first = await report();
  assert.equal(first.registrados, 1);
  assert.deepEqual(tokensOf(sent), ["token-contraparte"]);
  assert.equal(sent[0].data.type, "INTENTOS_NO_ENTREGADOS");
  const second = await report();
  assert.equal(second.registrados, 0, "el reenvío no duplica el intento");
  const db = getFirestore();
  const stored = await db.collection("intentosNoEntregados").where("sedeId", "==", site).get();
  assert.equal(stored.size, 1);
  const data = stored.docs[0].data();
  assert.equal(data.tipo, "INTENTO_NO_ENTREGADO");
  assert.equal(data.salaNombreSnapshot, "Sala 101");
  assert.ok(data.retentionDeleteAt);
  const created = await db.collection("incidentes").where("sedeId", "==", site).get();
  assert.equal(created.size, 0, "nunca se crea una alerta activa");
});

test("HU-33: si el último reintento sí creó la alerta, no se informa como intento", async () => {
  const key = "request-attempt-race-1";
  await incidents.createIncident(createRequest("attempts-race", key));
  const result = await intentos.reportUndeliveredAttempts(request("attempts-race", "docente", SITE, {
    intentos: [{intentoId: "attempt-race", idempotencyKey: key, nivel: "2", salaId: "room-1", ocurridoAtMillis: Date.now()}],
  }));
  assert.equal(result.registrados, 0);
  assert.equal(result.yaCreados, 1);
});

test("CP-38: el desborde de la cola local queda registrado", async () => {
  const site = "site-overflow";
  await seedSite(site);
  const result = await intentos.reportUndeliveredAttempts(request("overflow-teacher", "docente", site, {intentos: [], desbordados: 3}));
  assert.equal(result.desbordados, 3);
  const stored = await getFirestore().collection("intentosNoEntregados").where("sedeId", "==", site).get();
  assert.equal(stored.docs[0].data().tipo, "DESBORDE_INTENTOS");
  assert.equal(stored.docs[0].data().cantidad, 3);
});

test("HU-33: rechaza listas demasiado grandes, horas inválidas y al admin", async () => {
  const attempt = {intentoId: "a-1", idempotencyKey: "request-attempt-bad-1", nivel: "1", salaId: "room-1", ocurridoAtMillis: Date.now()};
  await assert.rejects(
      intentos.reportUndeliveredAttempts(request("u", "docente", SITE, {intentos: Array(51).fill(attempt)})),
      (error) => error.code === "invalid-argument",
  );
  await assert.rejects(
      intentos.reportUndeliveredAttempts(request("u", "docente", SITE, {intentos: [{...attempt, ocurridoAtMillis: 1}]})),
      (error) => error.code === "invalid-argument",
  );
  await assert.rejects(
      intentos.reportUndeliveredAttempts(request("u", "admin", SITE, {intentos: []})),
      (error) => error.code === "permission-denied",
  );
});
