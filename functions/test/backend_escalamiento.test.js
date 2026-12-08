"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const incidents = require("../src/incidents");
const maintenance = require("../src/maintenance");
const notifications = require("../src/notifications");
const presentacion = require("../src/presentacion");
const installations = require("../src/installations");
const {setupApp, request, seedSite, seedUser, mockMessaging, mockTasks, tokensOf} = require("./helpers/backend");

setupApp(test);

const SITE = "site-escalation";
let counter = 0;

async function createIncident(nivel, {uid} = {}) {
  counter += 1;
  const emitter = uid || `teacher-esc-${counter}`;
  const created = await incidents.createIncident(request(emitter, "docente", SITE, {
    nivel, salaId: "room-1", idempotencyKey: `request-escalation-${counter}-0000`,
  }));
  return getFirestore().collection("incidentes").doc(created.incidentId);
}

async function eventsOf(ref, tipo) {
  return (await ref.collection("eventos").where("tipo", "==", tipo).get()).size;
}

async function setExpired(ref) {
  await ref.update({expiresAt: Timestamp.fromMillis(Date.now() - 1000)});
}

test.before(async () => {
  await seedSite(SITE);
  await seedUser("esc-inspector", "inspector", SITE, {token: "t-inspector"});
  await seedUser("esc-convivencia", "convivencia", SITE, {token: "t-convivencia"});
  await seedUser("esc-direccion", "direccion", SITE, {token: "t-direccion"});
  await seedUser("esc-emisor", "docente", SITE, {token: "t-emisor"});
  await seedUser("esc-emisor-2", "docente", SITE, {token: "t-emisor-2"});
});

test("SP1.5: el trigger programa dos tareas idempotentes a 90 s y 5 min", async (t) => {
  mockMessaging(t);
  const tasks = mockTasks(t);
  const ref = await createIncident("2");
  await notifications.notifyCreatedIncident({data: await ref.get()});
  assert.equal(tasks.length, 2);
  const byName = Object.fromEntries(tasks.map((task) => [task.name.split("/").pop(), task]));
  assert.equal(byName.escalarIncidente.options.id, `esc-${ref.id}`);
  assert.equal(byName.vencerIncidente.options.id, `exp-${ref.id}`);
  assert.ok(Math.abs(byName.escalarIncidente.options.scheduleDelaySeconds - 90) <= 3);
  assert.ok(Math.abs(byName.vencerIncidente.options.scheduleDelaySeconds - 300) <= 3);
  assert.equal(byName.escalarIncidente.data.incidentId, ref.id);
});

test("SP1.5: si la tarea ya existe, el reintento del trigger no falla", async (t) => {
  mockMessaging(t);
  const {getFunctions} = require("firebase-admin/functions");
  t.mock.method(getFunctions(), "taskQueue", () => ({
    enqueue: async () => {
      throw Object.assign(new Error("existe"), {code: "functions/task-already-exists"});
    },
  }));
  const ref = await createIncident("1");
  await notifications.notifyCreatedIncident({data: await ref.get()});
  assert.equal((await ref.get()).data().estado, "NOTIFIED");
});

test("HU-35: a los 90 s sube el nivel, registra el evento y avisa al nivel siguiente y al emisor", async (t) => {
  const sent = mockMessaging(t);
  const ref = await createIncident("1", {uid: "esc-emisor"});
  await maintenance.escalateIncident(ref.id);
  const stored = (await ref.get()).data();
  assert.equal(stored.estado, "ESCALATED");
  assert.equal(stored.nivel, "1");
  assert.equal(stored.nivelEfectivo, "2");
  assert.ok(stored.escaladoAt);
  assert.equal(await eventsOf(ref, "ESCALATED"), 1);
  const alarm = sent.find((message) => message.data.type === "INCIDENT_ESCALATED");
  assert.deepEqual(alarm.tokens, ["t-convivencia"]);
  assert.equal(alarm.data.nivelEfectivo, "2");
  const notice = sent.find((message) => message.data.type === "AVISO_ESCALADA");
  assert.deepEqual(notice.tokens, ["t-emisor"]);
  assert.match(notice.data.cuerpo, /canal habitual/);
});

test("HU-35: del nivel 2 sube a 3 y avisa a dirección", async (t) => {
  const sent = mockMessaging(t);
  const ref = await createIncident("2");
  await maintenance.escalateIncident(ref.id);
  assert.equal((await ref.get()).data().nivelEfectivo, "3");
  assert.deepEqual(tokensOf(sent), ["t-direccion"]);
});

test("CP-34: en el nivel 3 sin ACK se repite el aviso a todos sus receptores", async (t) => {
  const sent = mockMessaging(t);
  const ref = await createIncident("3");
  await maintenance.escalateIncident(ref.id);
  const stored = (await ref.get()).data();
  assert.equal(stored.estado, "ESCALATED");
  assert.equal(stored.nivelEfectivo, "3");
  assert.deepEqual(tokensOf(sent), ["t-convivencia", "t-direccion", "t-inspector"]);
});

test("HU-35: quien entra por escalamiento puede reconocer", async (t) => {
  mockMessaging(t);
  const ref = await createIncident("1");
  await assert.rejects(
      incidents.acknowledgeIncident(request("esc-convivencia", "convivencia", SITE, {incidentId: ref.id})),
      (error) => error.code === "permission-denied",
  );
  await maintenance.escalateIncident(ref.id);
  const ack = await incidents.acknowledgeIncident(request("esc-convivencia", "convivencia", SITE, {incidentId: ref.id}));
  assert.equal(ack.acknowledgedByRole, "convivencia");
});

test("la tarea de escalamiento es idempotente", async (t) => {
  const sent = mockMessaging(t);
  const ref = await createIncident("1");
  await maintenance.escalateIncident(ref.id);
  const count = sent.length;
  await maintenance.escalateIncident(ref.id);
  assert.equal(sent.length, count, "no repite los avisos");
  assert.equal(await eventsOf(ref, "ESCALATED"), 1);
  assert.equal((await ref.get()).data().nivelEfectivo, "2");
});

test("si el aviso de escalamiento falla, el reintento lo completa sin repetir la transición", async (t) => {
  const {getMessaging} = require("firebase-admin/messaging");
  const ref = await createIncident("1");
  const failing = t.mock.method(getMessaging(), "sendEachForMulticast", async () => {
    throw Object.assign(new Error("fcm"), {code: "messaging/internal-error"});
  });
  await assert.rejects(maintenance.escalateIncident(ref.id));
  assert.equal((await ref.get()).data().estado, "ESCALATED");
  failing.mock.restore();
  const sent = mockMessaging(t);
  await maintenance.escalateIncident(ref.id);
  assert.deepEqual(sent[0].tokens, ["t-convivencia"]);
  assert.equal(await eventsOf(ref, "ESCALATED"), 1);
});

test("las tareas no hacen nada si el incidente ya no está pendiente", async (t) => {
  const sent = mockMessaging(t);
  const acknowledged = await createIncident("2");
  await incidents.acknowledgeIncident(request("esc-inspector", "inspector", SITE, {incidentId: acknowledged.id}));
  await maintenance.escalateIncident(acknowledged.id);
  await setExpired(acknowledged);
  await maintenance.expireIncident(acknowledged.id);
  const stored = (await acknowledged.get()).data();
  assert.equal(stored.estado, "ACKNOWLEDGED");
  assert.equal(stored.nivelEfectivo, "2");
  assert.equal(await eventsOf(acknowledged, "ESCALATED"), 0);
  assert.equal(await eventsOf(acknowledged, "EXPIRED"), 0);
  const cancelled = await createIncident("1");
  await incidents.cancelIncident(request((await cancelled.get()).data().emisorUid, "docente", SITE, {incidentId: cancelled.id, reason: "Error"}));
  sent.length = 0;
  await maintenance.escalateIncident(cancelled.id);
  await setExpired(cancelled);
  await maintenance.expireIncident(cancelled.id);
  assert.equal((await cancelled.get()).data().estado, "CANCELLED");
  assert.equal(sent.length, 0);
  assert.deepEqual((await maintenance.escalateIncident("no-existe")).notify, false);
  assert.deepEqual((await maintenance.expireIncident("no-existe")).expired, false);
});

test("CP-09: a los 300 s sin ACK queda EXPIRED con su evento, también si ya escaló", async (t) => {
  const sent = mockMessaging(t);
  const ref = await createIncident("1", {uid: "esc-emisor-2"});
  await maintenance.escalateIncident(ref.id);
  await setExpired(ref);
  sent.length = 0;
  await maintenance.expireIncident(ref.id);
  await maintenance.expireIncident(ref.id);
  assert.equal((await ref.get()).data().estado, "EXPIRED");
  assert.equal(await eventsOf(ref, "EXPIRED"), 1, "idempotente");
  assert.ok(sent.some((message) => message.data.type === "INCIDENT_CLOSED"));
  assert.ok(sent.some((message) => message.data.type === "AVISO_VENCIDA"));
  await assert.rejects(
      incidents.acknowledgeIncident(request("esc-inspector", "inspector", SITE, {incidentId: ref.id})),
      (error) => error.code === "failed-precondition",
  );
});

test("una tarea de vencimiento adelantada se reintenta y no vence antes de tiempo", async () => {
  const ref = await createIncident("1");
  await assert.rejects(maintenance.expireIncident(ref.id), /expiration_too_early/);
  assert.equal((await ref.get()).data().estado, "CREATED");
});

test("el escalamiento no ocurre si el plazo de vencimiento ya pasó", async (t) => {
  const sent = mockMessaging(t);
  const ref = await createIncident("1");
  await setExpired(ref);
  await maintenance.escalateIncident(ref.id);
  assert.equal((await ref.get()).data().estado, "CREATED");
  assert.equal(sent.length, 0);
});

test("regresión: un fan-out tardío nunca cambia un incidente reconocido", async (t) => {
  mockMessaging(t);
  mockTasks(t);
  const ref = await createIncident("2");
  await incidents.acknowledgeIncident(request("esc-inspector", "inspector", SITE, {incidentId: ref.id}));
  await setExpired(ref);
  await notifications.notifyCreatedIncident({data: await ref.get()});
  const stored = (await ref.get()).data();
  assert.equal(stored.estado, "ACKNOWLEDGED");
  assert.equal(await eventsOf(ref, "EXPIRED"), 0);
});

test("regresión: un fan-out tardío nunca cambia un incidente terminal", async (t) => {
  mockMessaging(t);
  mockTasks(t);
  const ref = await createIncident("2");
  await incidents.cancelIncident(request((await ref.get()).data().emisorUid, "docente", SITE, {incidentId: ref.id, reason: "Error"}));
  await setExpired(ref);
  await notifications.notifyCreatedIncident({data: await ref.get()});
  assert.equal((await ref.get()).data().estado, "CANCELLED");
});

test("regresión: si el fan-out encuentra un incidente vencido, lo cierra con evento en una transacción", async (t) => {
  const sent = mockMessaging(t);
  mockTasks(t);
  const ref = await createIncident("2");
  await setExpired(ref);
  await notifications.notifyCreatedIncident({data: await ref.get()});
  const stored = (await ref.get()).data();
  assert.equal(stored.estado, "EXPIRED");
  assert.equal(stored.fanoutStatus, "SKIPPED_EXPIRED");
  assert.equal(await eventsOf(ref, "EXPIRED"), 1);
  assert.equal(sent.length, 0);
  const dispatch = await getFirestore().collection("despachosNotificacion").doc(ref.id).get();
  assert.equal(dispatch.data().status, "COMPLETED");
});

test("HU-24: cancelar pide motivo, lo guarda y avisa a los receptores", async (t) => {
  const sent = mockMessaging(t);
  const ref = await createIncident("2");
  const uid = (await ref.get()).data().emisorUid;
  await assert.rejects(
      incidents.cancelIncident(request(uid, "docente", SITE, {incidentId: ref.id})),
      (error) => error.code === "invalid-argument",
  );
  await assert.rejects(
      incidents.cancelIncident(request("otro", "docente", SITE, {incidentId: ref.id, reason: "X"})),
      (error) => error.code === "permission-denied",
  );
  await incidents.cancelIncident(request(uid, "docente", SITE, {incidentId: ref.id, reason: "Fue un error de sala"}));
  assert.equal((await ref.get()).data().cancellationReason, "Fue un error de sala");
  assert.deepEqual(tokensOf(sent), ["t-convivencia", "t-inspector"]);
  assert.equal(sent[0].data.type, "INCIDENT_CLOSED");
  assert.equal(sent[0].data.titulo, "Alerta cancelada");
});

test("HU-24: una alerta escalada se puede cancelar y una reconocida no", async (t) => {
  mockMessaging(t);
  const escalated = await createIncident("1");
  const uid = (await escalated.get()).data().emisorUid;
  await maintenance.escalateIncident(escalated.id);
  await incidents.cancelIncident(request(uid, "docente", SITE, {incidentId: escalated.id, reason: "Se resolvió"}));
  assert.equal((await escalated.get()).data().estado, "CANCELLED");
  const acknowledged = await createIncident("1");
  const emitter = (await acknowledged.get()).data().emisorUid;
  await incidents.acknowledgeIncident(request("esc-inspector", "inspector", SITE, {incidentId: acknowledged.id}));
  await assert.rejects(
      incidents.cancelIncident(request(emitter, "docente", SITE, {incidentId: acknowledged.id, reason: "X"})),
      (error) => error.code === "failed-precondition",
  );
});

test("un fallo de FCM no revierte una cancelación ya registrada", async (t) => {
  const {getMessaging} = require("firebase-admin/messaging");
  t.mock.method(getMessaging(), "sendEachForMulticast", async () => {
    throw new Error("fcm");
  });
  const ref = await createIncident("2");
  const uid = (await ref.get()).data().emisorUid;
  await incidents.cancelIncident(request(uid, "docente", SITE, {incidentId: ref.id, reason: "Error"}));
  assert.equal((await ref.get()).data().estado, "CANCELLED");
});

test("HU-18, KPI-04: la presentación se registra sin ACK y una vez por instalación", async () => {
  const ref = await createIncident("1");
  const presentar = (uid, role, installationId, tipo = "alarma") => presentacion.registerPresentation(request(uid, role, SITE, {
    incidentId: ref.id, installationId, tipo, presentadaAtMillis: Date.now(),
  }));
  assert.equal((await presentar("esc-inspector", "inspector", "phone-1", "notificacion")).duplicate, false);
  assert.equal((await presentar("esc-inspector", "inspector", "phone-1", "alarma")).duplicate, true);
  assert.equal((await presentar("esc-inspector", "inspector", "phone-2")).duplicate, false);
  const stored = (await ref.get()).data();
  assert.equal(stored.presentationCount, 2);
  assert.equal(stored.estado, "CREATED", "registrar no cambia el estado");
  assert.equal(await eventsOf(ref, "PRESENTADA"), 2);
  await assert.rejects(presentar("esc-direccion", "direccion", "phone-3"), (error) => error.code === "permission-denied");
  await assert.rejects(presentar("esc-inspector", "inspector", "phone-1", "otro"), (error) => error.code === "invalid-argument");
  await assert.rejects(
      presentacion.registerPresentation(request("other", "inspector", "other-site", {incidentId: ref.id, installationId: "p", tipo: "alarma"})),
      (error) => error.code === "permission-denied",
  );
});

test("HU-22, CP-18: el diagnóstico queda guardado en la instalación propia", async () => {
  await seedUser("diag-user", "inspector", SITE, {token: "t-diag", installationId: "phone-diag"});
  await installations.saveDiagnostic(request("diag-user", "inspector", SITE, {
    installationId: "phone-diag", notificaciones: true, pantallaCompleta: false, bateriaExenta: true, sonido: true,
  }));
  const stored = await getFirestore().collection("usuarios").doc("diag-user").collection("instalaciones").doc("phone-diag").get();
  assert.equal(stored.data().diagnostico.pantallaCompleta, false);
  assert.equal(stored.data().diagnostico.bateriaExenta, true);
  assert.ok(stored.data().diagnostico.at);
  await assert.rejects(
      installations.saveDiagnostic(request("otro-user", "inspector", SITE, {installationId: "phone-diag"})),
      (error) => error.code === "not-found",
  );
});
