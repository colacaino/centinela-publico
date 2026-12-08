"use strict";

const {initializeApp, deleteApp} = require("firebase-admin/app");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {requireEmulators} = require("./emulator_guard");
const {normalizeConfig} = require("../../src/config");

const PROJECT_ID = requireEmulators();

function setupApp(test) {
  let app;
  test.before(() => {
    app = initializeApp({projectId: PROJECT_ID});
  });
  test.after(async () => {
    await deleteApp(app);
  });
}

function request(uid, role, siteId, data, extraClaims = {}) {
  return {
    auth: {uid, token: {role, sedeId: siteId, active: true, email_verified: true, name: uid, ...extraClaims}},
    app: {appId: "emulator-test"},
    data,
  };
}

// Sede lista para probar: configuración, una sala y una ventana de simulacro abierta.
async function seedSite(siteId, config = {}, {ventanaAbierta = true} = {}) {
  const db = getFirestore();
  if (ventanaAbierta) {
    await db.collection("ventanasSimulacro").doc(`ventana-${siteId}`).set({
      sedeId: siteId,
      estado: "ABIERTA",
      inicio: Timestamp.fromMillis(Date.now() - 60_000),
      fin: Timestamp.fromMillis(Date.now() + 3_600_000),
      creadaPor: "seed",
      descripcion: "Ventana de prueba",
    });
  }
  await db.collection("configuracion").doc(siteId).set({...normalizeConfig(config), sedeId: siteId});
  await db.collection("sedes").doc(siteId).collection("salas").doc("room-1").set({nombre: "Sala 101", active: true});
}

async function seedUser(uid, role, siteId, {active = true, token, installationId = `${uid}-install`} = {}) {
  const db = getFirestore();
  const ref = db.collection("usuarios").doc(uid);
  await ref.set({nombre: uid, role, sedeId: siteId, active, email: `${uid}@example.com`});
  if (token) {
    await ref.collection("instalaciones").doc(installationId).set({
      uid, sedeId: siteId, role, active: true, fcmToken: token,
    });
  }
  return ref;
}

// Reemplaza el envío real de FCM. Nada sale a la red en las pruebas.
function mockMessaging(t, {invalidTokens = []} = {}) {
  const {getMessaging} = require("firebase-admin/messaging");
  const sent = [];
  t.mock.method(getMessaging(), "sendEachForMulticast", async (message) => {
    sent.push(message);
    const responses = message.tokens.map((token) => invalidTokens.includes(token) ?
      {success: false, error: {code: "messaging/registration-token-not-registered"}} : {success: true});
    const successCount = responses.filter((item) => item.success).length;
    return {successCount, failureCount: responses.length - successCount, responses};
  });
  return sent;
}

// Reemplaza Cloud Tasks y devuelve lo que se habría encolado.
function mockTasks(t) {
  const {getFunctions} = require("firebase-admin/functions");
  const tasks = [];
  t.mock.method(getFunctions(), "taskQueue", (name) => ({
    enqueue: async (data, options) => {
      tasks.push({name, data, options});
    },
  }));
  return tasks;
}

function tokensOf(sent) {
  return sent.flatMap((message) => message.tokens).sort();
}

module.exports = {setupApp, request, seedSite, seedUser, mockMessaging, mockTasks, tokensOf};
