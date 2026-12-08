"use strict";

const crypto = require("node:crypto");
const {getApp} = require("firebase-admin/app");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");

// Un secreto por botón (ADR-009 y Bloque D). El valor nunca se guarda en Firestore ni en Git:
// se genera aquí, se entrega UNA vez al administrador y vive solo en Secret Manager.
const CACHE_MS = 5 * 60_000;
const MIN_SECRET_LENGTH = 32;
const cache = new Map();
let client = null;

function projectId() {
  return process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || getApp().options.projectId || "";
}

// Solo con un proyecto demo y el emulador de Firestore: así las pruebas y el panel local
// funcionan sin Secret Manager, y esta rama jamás puede activarse en staging.
function emulated() {
  return projectId().startsWith("demo-") && Boolean(process.env.FIRESTORE_EMULATOR_HOST);
}

function secretIdFor(deviceId) {
  return `centinela-dispositivo-${deviceId}`;
}

function newSecretValue() {
  return crypto.randomBytes(32).toString("hex");
}

function manager() {
  if (!client) {
    const {SecretManagerServiceClient} = require("@google-cloud/secret-manager");
    client = new SecretManagerServiceClient();
  }
  return client;
}

function fakeRef(secretId) {
  return getFirestore().collection("_secretosEmulador").doc(secretId);
}

async function createDeviceSecret(secretId, value, labels = {}) {
  if (emulated()) {
    await fakeRef(secretId).create({value, destroyed: false, createdAt: Timestamp.now()});
    return;
  }
  const parent = `projects/${projectId()}`;
  const [secret] = await manager().createSecret({
    parent,
    secretId,
    secret: {replication: {automatic: {}}, labels: {app: "centinela", ...labels}},
  });
  await manager().addSecretVersion({parent: secret.name, payload: {data: Buffer.from(value, "utf8")}});
}

async function accessDeviceSecret(secretId) {
  const cached = cache.get(secretId);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  let value = "";
  if (emulated()) {
    const snapshot = await fakeRef(secretId).get();
    value = snapshot.exists && snapshot.data().destroyed !== true ? String(snapshot.data().value || "") : "";
  } else {
    const [version] = await manager().accessSecretVersion({
      name: `projects/${projectId()}/secrets/${secretId}/versions/latest`,
    });
    value = version.payload && version.payload.data ? version.payload.data.toString("utf8") : "";
  }
  if (value.length < MIN_SECRET_LENGTH) throw new Error("device_secret_invalid");
  cache.set(secretId, {value, expiresAt: Date.now() + CACHE_MS});
  return value;
}

// Revocación: destruye toda versión aún utilizable. Es irreversible, como pide el Bloque D.
async function destroyDeviceSecret(secretId) {
  cache.delete(secretId);
  if (emulated()) {
    await fakeRef(secretId).set({value: null, destroyed: true, destroyedAt: Timestamp.now()}, {merge: true});
    return 1;
  }
  const parent = `projects/${projectId()}/secrets/${secretId}`;
  const [versions] = await manager().listSecretVersions({parent});
  let destroyed = 0;
  for (const version of versions) {
    if (version.state === "DESTROYED") continue;
    await manager().destroySecretVersion({name: version.name});
    destroyed += 1;
  }
  return destroyed;
}

function forgetCachedSecret(secretId) {
  cache.delete(secretId);
}

module.exports = {
  MIN_SECRET_LENGTH,
  emulated,
  secretIdFor,
  newSecretValue,
  createDeviceSecret,
  accessDeviceSecret,
  destroyDeviceSecret,
  forgetCachedSecret,
};
