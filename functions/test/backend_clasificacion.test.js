"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const ia = require("../src/ia");
const clasificacion = require("../src/clasificacion");
const propuesta = require("../src/propuesta");
const {setupApp, request, seedSite} = require("./helpers/backend");

setupApp(test);

const SITE = "site-ia-proposito";
const now = Date.now();
let calls = [];
let reply = () => ({});

ia.setClientFactory(() => ({
  messages: {
    create: async (params) => {
      calls.push(params);
      return {stop_reason: "end_turn", usage: {input_tokens: 50, output_tokens: 20}, content: [{type: "text", text: JSON.stringify(reply(params))}]};
    },
  },
}));

const db = () => getFirestore();
const keyRef = () => db().collection("_secretosEmulador").doc(ia.SECRET_ID);
const withKey = () => keyRef().set({value: "sk-ant-prueba-".padEnd(48, "x"), destroyed: false});
const withoutKey = () => keyRef().delete();

async function incident(id, data) {
  const ref = db().collection("incidentes").doc(id);
  await ref.set({
    sedeId: SITE, nivel: "2", nivelEfectivo: "2", estado: "RESOLVED", origen: "app",
    salaId: "room-1", salaNombreSnapshot: "Sala 101", nombreEmisorSnapshot: "Ana Rojas",
    createdAt: Timestamp.fromMillis(now - 600_000), acknowledgedAt: Timestamp.fromMillis(now - 560_000),
    ...data,
  });
  return ref;
}

const fire = async (ref) => clasificacion.onIncidentWritten({data: {after: await ref.get()}});

test.before(async () => {
  await seedSite(SITE, {}, {ventanaAbierta: false});
  await db().collection("sedes").doc(SITE).collection("salas").doc("room-2").set({nombre: "Laboratorio", active: true});
  await db().collection("sedes").doc(SITE).collection("salas").doc("room-3").set({nombre: "Biblioteca", active: true});
});

test.afterEach(() => {
  calls = [];
});

test("sin clave, la alerta resuelta se clasifica por reglas", async () => {
  await withoutKey();
  const ref = await incident("cls-reglas", {resolutionReason: "Estudiante con malestar, se llevó a enfermería"});
  await fire(ref);
  const stored = (await ref.get()).get("clasificacion");
  assert.equal(stored.tipo, "salud");
  assert.equal(stored.origen, "reglas");
  assert.equal(calls.length, 0);
});

// La clave se guarda en caché unos minutos: las pruebas sin clave van primero.
test("sin clave la propuesta sale por reglas, y un docente no puede pedirla", async () => {
  await withoutKey();
  const result = await propuesta.proposeDrill(request("admin-ia", "admin", SITE, {}));
  assert.equal(result.origen, "reglas");
  assert.equal(result.iaEstado, "sin_clave");
  assert.ok(result.propuesta.salaIds.length >= 2);
  assert.match(result.propuesta.porque, /\S/);
  await assert.rejects(propuesta.proposeDrill(request("doc-ia", "docente", SITE, {})), (error) => error.code === "permission-denied");
});

test("con clave, la IA lee el texto de cierre y no recibe nombres del sistema", async () => {
  await withKey();
  reply = () => ({tipo: "conducta", resumen: "Conflicto entre estudiantes resuelto en la sala"});
  const ref = await incident("cls-ia", {resolutionReason: "Dos alumnos discutían; se conversó con ellos"});
  await fire(ref);
  const stored = (await ref.get()).get("clasificacion");
  assert.equal(stored.tipo, "conducta");
  assert.equal(stored.origen, "ia");
  assert.equal(stored.modelo, ia.MODEL);
  assert.equal(calls.length, 1);
  const prompt = JSON.stringify(calls[0].messages);
  assert.match(prompt, /Dos alumnos discutían/);
  assert.doesNotMatch(prompt, /Ana Rojas/);
  assert.equal(calls[0].output_config.format.type, "json_schema");

  await fire(ref);
  assert.equal(calls.length, 1, "una alerta ya clasificada no vuelve a llamar a la IA");
});

test("la cancelación también se clasifica y un tipo inventado cae en «otro»", async () => {
  await withKey();
  reply = () => ({tipo: "inventado", resumen: "x"});
  const ref = await incident("cls-cancel", {estado: "CANCELLED", cancellationReason: "Lo apreté sin querer"});
  await fire(ref);
  assert.equal((await ref.get()).get("clasificacion.tipo"), "otro");
});

test("una alerta abierta o vencida sin texto no se clasifica", async () => {
  const open = await incident("cls-abierta", {estado: "ACKNOWLEDGED"});
  const expired = await incident("cls-vencida", {estado: "EXPIRED"});
  await fire(open);
  await fire(expired);
  assert.equal((await open.get()).get("clasificacion"), undefined);
  assert.equal((await expired.get()).get("clasificacion"), undefined);
  assert.equal(calls.length, 0);
});

test("la propuesta del próximo simulacro solo usa salas reales de la sede", async () => {
  await withKey();
  reply = () => ({
    descripcion: "Conflicto en la biblioteca",
    escenario: "Una discusión escala en la biblioteca; quien está a cargo pide apoyo.",
    nivelEsperado: "2",
    salaIds: ["room-3", "sala-inventada", "room-2", "room-3"],
    objetivos: ["Atender en menos de 90 s"],
    porque: "La biblioteca no ha enviado alertas en 90 días.",
  });
  const result = await propuesta.proposeDrill(request("dir-ia", "direccion", SITE, {}));
  assert.equal(result.origen, "ia");
  assert.deepEqual(result.propuesta.salaIds, ["room-3", "room-2"]);
  assert.deepEqual(result.propuesta.salas.map((room) => room.nombre), ["Biblioteca", "Laboratorio"]);
  const input = calls[0].messages[0].content;
  assert.match(input, /propuestaPorReglas/);
  assert.doesNotMatch(input, /Ana Rojas/);
  // El emulador es compartido entre archivos: no dejar la clave falsa para las demás pruebas.
  await withoutKey();
});
