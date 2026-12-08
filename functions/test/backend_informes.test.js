"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const informes = require("../src/informes");
const ia = require("../src/ia");
const {setupApp, request, seedSite} = require("./helpers/backend");

setupApp(test);

const SITE = "site-informes";
const now = Date.now();
const as = (uid, role, data, extra) => request(uid, role, SITE, data, extra);
let calls = [];

// Cliente falso de Anthropic: registra lo que se enviaría y responde con el esquema.
function fakeClaude(reply) {
  ia.setClientFactory((apiKey) => ({
    messages: {
      create: async (params) => {
        calls.push({apiKey, params});
        return reply(params);
      },
    },
  }));
}

const okReply = () => ({
  stop_reason: "end_turn",
  usage: {input_tokens: 1200, output_tokens: 400},
  content: [{type: "text", text: JSON.stringify({
    resumen: "El simulacro mostró una respuesta rápida.",
    hallazgos: [{titulo: "Respuesta rápida", evidencia: "Mediana 30 s.", tono: "positivo"}],
    recomendaciones: [{accion: "Repetir en otro horario.", porque: "Para variar condiciones."}],
    temasEncuesta: [{tema: "Alarma clara", menciones: 1}],
  })}],
});

test.before(async () => {
  await seedSite(SITE, {}, {ventanaAbierta: false});
  const db = getFirestore();
  await db.collection("ventanasSimulacro").doc("v-anterior").set({
    sedeId: SITE, estado: "CERRADA", descripcion: "Primer simulacro",
    inicio: Timestamp.fromMillis(now - 10 * 86_400_000), fin: Timestamp.fromMillis(now - 10 * 86_400_000 + 3_600_000),
    cerradaAt: Timestamp.fromMillis(now - 10 * 86_400_000 + 1_800_000),
  });
  await db.collection("ventanasSimulacro").doc("v-actual").set({
    sedeId: SITE, estado: "CERRADA", descripcion: "Evacuación",
    inicio: Timestamp.fromMillis(now - 3_600_000), fin: Timestamp.fromMillis(now), cerradaAt: Timestamp.fromMillis(now - 600_000),
  });
  await db.collection("ventanasSimulacro").doc("v-abierta").set({
    sedeId: SITE, estado: "ABIERTA", descripcion: "En curso",
    inicio: Timestamp.fromMillis(now - 60_000), fin: Timestamp.fromMillis(now + 3_600_000),
  });
  const incident = (id, ventanaId, created, ackSeconds) => db.collection("incidentes").doc(id).set({
    sedeId: SITE, ventanaId, nivel: "2", nivelEfectivo: "2", estado: "RESOLVED", origen: "app",
    salaNombreSnapshot: "Sala 101", nombreEmisorSnapshot: "Ana Rojas",
    createdAt: Timestamp.fromMillis(created), acknowledgedAt: Timestamp.fromMillis(created + ackSeconds * 1000), escaladoAt: null,
  });
  await incident("inf-1", "v-actual", now - 3_000_000, 30);
  await incident("inf-2", "v-actual", now - 2_000_000, 50);
  await incident("inf-0", "v-anterior", now - 10 * 86_400_000 + 600_000, 80);
});

test.afterEach(() => {
  calls = [];
});

test("HU-26: la encuesta aparece al terminar el simulacro y se responde una vez", async () => {
  const pending = await informes.drillSurvey(as("docente-enc", "docente", {accion: "pendiente"}));
  assert.equal(pending.pendiente.ventanaId, "v-actual");
  const answer = {accion: "responder", ventanaId: "v-actual", supoQueHacer: 4, alarmaATiempo: "si", comentario: "La alarma sonó fuerte"};
  assert.deepEqual(await informes.drillSurvey(as("docente-enc", "docente", answer)), {guardada: true, duplicada: false});
  assert.deepEqual(await informes.drillSurvey(as("docente-enc", "docente", answer)), {guardada: false, duplicada: true});
  assert.equal((await informes.drillSurvey(as("docente-enc", "docente", {accion: "pendiente"}))).pendiente, null);
  const stored = await getFirestore().collection("encuestasSimulacro").where("ventanaId", "==", "v-actual").get();
  assert.equal(stored.size, 1);
  const text = JSON.stringify(stored.docs[0].data());
  assert.doesNotMatch(text, /docente-enc/, "no guarda el uid");
  assert.ok(stored.docs[0].get("retentionDeleteAt"));
  await assert.rejects(informes.drillSurvey(as("insp-enc", "inspector", {...answer, ventanaId: "v-abierta"})),
      (error) => error.code === "failed-precondition");
  await assert.rejects(informes.drillSurvey(as("admin-enc", "admin", {accion: "pendiente"})), (error) => error.code === "permission-denied");
});

test("HU-15: sin clave de IA el informe automático igual se genera", async () => {
  await getFirestore().collection("_secretosEmulador").doc(ia.SECRET_ID).delete();
  fakeClaude(okReply);
  const report = await informes.drillReport(as("dir-inf", "direccion", {ventanaId: "v-actual"}));
  assert.equal(report.iaEstado, "sin_clave");
  assert.equal(report.ia, null);
  assert.equal(calls.length, 0);
  assert.equal(report.indicadores.total, 2);
  assert.equal(report.anterior.ventanaId, "v-anterior");
  assert.match(report.automatico.resumen, /Evacuación/);
  assert.match(report.automatico.hallazgos.map((item) => item.titulo).join(), /más rápido que en el simulacro anterior/);
  assert.equal(report.encuesta.respuestas, 1);
});

test("HU-15: con clave, Haiku redacta con datos anónimos y el informe queda guardado", async () => {
  await getFirestore().collection("_secretosEmulador").doc(ia.SECRET_ID).set({value: "sk-ant-prueba-".padEnd(48, "x"), destroyed: false});
  fakeClaude(okReply);
  const report = await informes.drillReport(as("dir-inf", "direccion", {ventanaId: "v-actual", regenerar: true}));
  assert.equal(report.iaEstado, "ok");
  assert.equal(report.ia.hallazgos[0].titulo, "Respuesta rápida");
  assert.equal(report.iaModelo, "claude-haiku-5-5");
  assert.equal(calls.length, 1);
  const sent = calls[0].params;
  assert.equal(sent.model, "claude-haiku-5-5");
  assert.equal(sent.output_config.format.type, "json_schema");
  assert.doesNotMatch(JSON.stringify(sent.messages), /Ana Rojas|docente-enc|dir-inf/);
  assert.match(JSON.stringify(sent.messages), /La alarma sonó fuerte/);
  // Ya generado: se devuelve guardado, sin gastar otra llamada.
  const again = await informes.drillReport(as("adm-inf", "admin", {ventanaId: "v-actual", regenerar: true}));
  assert.equal(again.iaEstado, "ok");
  assert.equal(calls.length, 1);
});

test("HU-15: si la IA falla o rechaza, queda el informe automático", async () => {
  fakeClaude(() => ({stop_reason: "refusal", stop_details: {category: null}, content: []}));
  const refused = await informes.drillReport(as("dir-inf", "direccion", {ventanaId: "v-anterior"}));
  assert.equal(refused.iaEstado, "rechazo");
  assert.ok(refused.automatico.resumen);
  fakeClaude(() => {
    throw Object.assign(new Error("boom"), {status: 500});
  });
  const failed = await informes.drillReport(as("dir-inf", "direccion", {ventanaId: "v-anterior", regenerar: true}));
  assert.equal(failed.iaEstado, "error");
});

test("HU-15: el límite diario corta el uso de la IA", async () => {
  const day = new Intl.DateTimeFormat("sv-SE", {timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit"}).format(new Date());
  await getFirestore().collection("limitesIa").doc(`${SITE}_${day}`).set({usados: informes.DAILY_AI_LIMIT});
  fakeClaude(okReply);
  const report = await informes.drillReport(as("dir-inf", "direccion", {ventanaId: "v-anterior", regenerar: true}));
  assert.equal(report.iaEstado, "limite");
  assert.equal(calls.length, 0);
});

test("HU-15: solo admin, dirección o equipo; y solo simulacros terminados", async () => {
  for (const role of ["docente", "inspector", "convivencia"]) {
    await assert.rejects(informes.drillReport(as(`${role}-inf`, role, {ventanaId: "v-actual"})), (error) => error.code === "permission-denied");
  }
  await assert.rejects(informes.drillReport(as("dir-inf", "direccion", {ventanaId: "v-abierta"})), (error) => error.code === "failed-precondition");
  await assert.rejects(informes.drillReport(request("dir-otra", "direccion", "otra-sede", {ventanaId: "v-actual"})), (error) => error.code === "not-found");
});

test("HU-25: el plan dirige la encuesta y revela salas que no pidieron apoyo", async () => {
  const db = getFirestore();
  await db.collection("sedes").doc(SITE).collection("salas").doc("room-2").set({nombre: "Sala 102", active: true});
  await db.collection("ventanasSimulacro").doc("v-plan").set({
    sedeId: SITE, estado: "CERRADA", descripcion: "Incendio en laboratorio",
    inicio: Timestamp.fromMillis(now - 1_800_000), fin: Timestamp.fromMillis(now + 600_000), cerradaAt: Timestamp.fromMillis(now - 300_000),
    nivelEsperado: "3", participantes: {roles: ["inspector"], salaIds: ["room-1", "room-2"]},
  });
  await db.collection("incidentes").doc("inf-plan").set({
    sedeId: SITE, ventanaId: "v-plan", nivel: "2", nivelEfectivo: "2", estado: "RESOLVED", origen: "app", salaId: "room-1",
    salaNombreSnapshot: "Sala 101", createdAt: Timestamp.fromMillis(now - 1_000_000), acknowledgedAt: Timestamp.fromMillis(now - 980_000), escaladoAt: null,
  });
  assert.equal((await informes.drillSurvey(as("docente-plan", "docente", {accion: "pendiente"}))).pendiente, null, "docente no participa");
  assert.equal((await informes.drillSurvey(as("insp-plan", "inspector", {accion: "pendiente"}))).pendiente.ventanaId, "v-plan");
  // La prueba anterior dejó el contador diario al tope.
  const limits = await db.collection("limitesIa").get();
  await Promise.all(limits.docs.filter((document) => document.id.startsWith(SITE)).map((document) => document.ref.delete()));
  fakeClaude(okReply);
  const report = await informes.drillReport(as("dir-inf", "direccion", {ventanaId: "v-plan"}));
  assert.deepEqual(report.plan.salasSinAlerta, ["Sala 102"]);
  assert.equal(report.plan.alertasDelNivelEsperado, 0);
  const titles = report.automatico.hallazgos.map((item) => item.titulo).join(" | ");
  assert.match(titles, /1 sala participante no envió alertas/);
  assert.match(titles, /No se usó el nivel Crítico/);
  assert.match(JSON.stringify(calls[0].params.messages), /salasParticipantesSinAlerta/);
});
