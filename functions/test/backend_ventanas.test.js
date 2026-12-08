"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {getFirestore} = require("firebase-admin/firestore");
const incidents = require("../src/incidents");
const ventanas = require("../src/ventanas");
const {setupApp, request, seedSite} = require("./helpers/backend");

setupApp(test);

const SITE = "site-windows";
const admin = (data) => request("admin-windows", "admin", SITE, data);
const direccion = (data) => request("direccion-windows", "direccion", SITE, data);
const HOUR = 3_600_000;
let counter = 0;

function emit(site = SITE) {
  counter += 1;
  return incidents.createIncident(request(`teacher-windows-${counter}`, "docente", site, {
    nivel: "2", salaId: "room-1", idempotencyKey: `request-windows-${counter}-00000`,
  }));
}

const isOutOfWindow = (error) => error.code === "failed-precondition" && error.details.motivo === "FUERA_DE_VENTANA";

test.before(async () => {
  await seedSite(SITE, {}, {ventanaAbierta: false});
});

test("HU-36, CP-36: fuera de ventana el backend rechaza con un código claro", async () => {
  await assert.rejects(emit(), isOutOfWindow);
  const created = await getFirestore().collection("incidentes").where("sedeId", "==", SITE).get();
  assert.equal(created.size, 0);
});

test("SP2.4: abrir habilita la emisión con marca de simulacro y cerrar la bloquea", async () => {
  const opened = await ventanas.openWindow(direccion({finMillis: Date.now() + HOUR, descripcion: "Simulacro 1"}));
  assert.equal(opened.estado, "ABIERTA");
  const created = await emit();
  const stored = (await getFirestore().collection("incidentes").doc(created.incidentId).get()).data();
  assert.equal(stored.simulacro, true);
  assert.equal(stored.ventanaId, opened.ventanaId);
  await assert.rejects(
      ventanas.openWindow(admin({finMillis: Date.now() + HOUR, descripcion: "Otra"})),
      (error) => error.details.motivo === "VENTANA_YA_ABIERTA",
  );
  const closed = await ventanas.closeWindow(admin({ventanaId: opened.ventanaId}));
  assert.equal(closed.estado, "CERRADA");
  assert.equal((await ventanas.closeWindow(admin({ventanaId: opened.ventanaId}))).duplicate, true);
  await assert.rejects(emit(), isOutOfWindow);
});

test("HU-36: un reintento de una alerta ya creada funciona aunque la ventana cerró", async () => {
  const opened = await ventanas.openWindow(admin({finMillis: Date.now() + HOUR, descripcion: "Reintento"}));
  const input = request("teacher-retry", "docente", SITE, {
    nivel: "1", salaId: "room-1", idempotencyKey: "request-window-retry-1",
  });
  const first = await incidents.createIncident(input);
  await ventanas.closeWindow(admin({ventanaId: opened.ventanaId}));
  const retry = await incidents.createIncident(input);
  assert.equal(retry.duplicate, true);
  assert.equal(retry.incidentId, first.incidentId);
});

test("CU-17: una ventana planificada no habilita la emisión hasta abrirla", async () => {
  const now = Date.now();
  const planned = await ventanas.planWindow(direccion({
    inicioMillis: now - 1000, finMillis: now + HOUR, descripcion: "Plan",
    nivelEsperado: "2", participantes: {roles: ["docente"], salaIds: ["room-1"]},
  }));
  assert.equal(planned.estado, "PLANIFICADA");
  await assert.rejects(emit(), isOutOfWindow);
  const stored = getFirestore().collection("ventanasSimulacro").doc(planned.ventanaId);
  assert.equal((await stored.get()).data().creadaPor, "direccion-windows");
  await ventanas.openWindow(admin({ventanaId: planned.ventanaId}));
  // HU-25: abrir la ventana planificada conserva su plan.
  const opened = (await stored.get()).data();
  assert.equal(opened.nivelEsperado, "2");
  assert.deepEqual(opened.participantes, {roles: ["docente"], salaIds: ["room-1"]});
  await emit();
  await assert.rejects(ventanas.openWindow(admin({ventanaId: planned.ventanaId})), (error) => error.code === "failed-precondition");
  await ventanas.closeWindow(admin({ventanaId: planned.ventanaId}));
});

test("CU-17 A1: una ventana con fecha vencida no se habilita", async () => {
  const ref = getFirestore().collection("ventanasSimulacro").doc("window-past");
  const {Timestamp} = require("firebase-admin/firestore");
  await ref.set({
    sedeId: SITE,
    estado: "PLANIFICADA",
    inicio: Timestamp.fromMillis(Date.now() - 2 * HOUR),
    fin: Timestamp.fromMillis(Date.now() - HOUR),
    descripcion: "Vencida",
  });
  await assert.rejects(ventanas.openWindow(admin({ventanaId: "window-past"})), (error) => error.details.motivo === "VENTANA_VENCIDA");
  await assert.rejects(
      ventanas.planWindow(admin({inicioMillis: Date.now() - 2 * HOUR, finMillis: Date.now() - HOUR, descripcion: "X"})),
      (error) => error.code === "invalid-argument",
  );
});

test("HU-36: una ventana abierta que ya pasó su término no permite emitir", async () => {
  const {Timestamp} = require("firebase-admin/firestore");
  const site = "site-windows-stale";
  await seedSite(site, {}, {ventanaAbierta: false});
  await getFirestore().collection("ventanasSimulacro").doc("window-stale").set({
    sedeId: site,
    estado: "ABIERTA",
    inicio: Timestamp.fromMillis(Date.now() - 2 * HOUR),
    fin: Timestamp.fromMillis(Date.now() - 1000),
  });
  await assert.rejects(emit(site), isOutOfWindow);
  const opened = await ventanas.openWindow(request("admin-stale", "admin", site, {finMillis: Date.now() + HOUR, descripcion: "Nueva"}));
  assert.equal(opened.estado, "ABIERTA");
  assert.equal((await getFirestore().collection("ventanasSimulacro").doc("window-stale").get()).data().estado, "CERRADA");
});

test("CP-21: solo admin o dirección de la sede manejan ventanas", async () => {
  for (const role of ["docente", "inspector", "convivencia"]) {
    const data = {inicioMillis: Date.now(), finMillis: Date.now() + HOUR, descripcion: "X"};
    await assert.rejects(ventanas.planWindow(request("u", role, SITE, data)), (error) => error.code === "permission-denied");
    await assert.rejects(ventanas.openWindow(request("u", role, SITE, data)), (error) => error.code === "permission-denied");
    await assert.rejects(ventanas.closeWindow(request("u", role, SITE, {ventanaId: "x"})), (error) => error.code === "permission-denied");
  }
  const opened = await ventanas.openWindow(admin({finMillis: Date.now() + HOUR, descripcion: "Otra sede"}));
  await assert.rejects(
      ventanas.closeWindow(request("admin-other", "admin", "site-other", {ventanaId: opened.ventanaId})),
      (error) => error.code === "not-found",
  );
  await ventanas.closeWindow(admin({ventanaId: opened.ventanaId}));
});

test("las ventanas quedan en la auditoría administrativa", async () => {
  const entries = await getFirestore().collection("auditoriaAdmin")
      .where("sedeId", "==", SITE)
      .where("accion", "==", "VENTANA_ABIERTA")
      .get();
  assert.ok(entries.size >= 1);
});
