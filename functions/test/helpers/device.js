"use strict";

const crypto = require("node:crypto");
const {canonicalRequest, attemptsCanonical, KINDS} = require("../../src/esp32");

function nonce() {
  return crypto.randomBytes(16).toString("hex");
}

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function sign(kind, base, payload, secret) {
  return crypto.createHmac("sha256", secret).update(canonicalRequest(kind, base, payload)).digest("hex");
}

// Cuerpos firmados igual que el firmware. `overrides` permite construir solicitudes inválidas.
function alertBody(device, key, overrides = {}) {
  const base = {deviceId: device.deviceId, timestamp: nowSeconds(), nonce: nonce(), ...overrides.base};
  const body = {...base, idempotencyKey: key, nivel: "3"};
  body.signature = overrides.signature || sign(KINDS.ALERT, base, overrides.signedKey || key, overrides.secret || device.secret);
  return {...body, ...overrides.body};
}

function heartbeatBody(device, {firmwareVersion = "3.0.0", mantenido = false, descartadas = 0, ...overrides} = {}) {
  const base = {deviceId: device.deviceId, timestamp: nowSeconds(), nonce: nonce(), ...overrides.base};
  const payload = `${firmwareVersion}\n${mantenido ? 1 : 0}\n${descartadas}`;
  const body = {...base, firmwareVersion, mantenido, descartadas};
  body.signature = overrides.signature || sign(KINDS.HEARTBEAT, base, payload, overrides.secret || device.secret);
  return {...body, ...overrides.body};
}

function attemptsBody(device, intentos, desbordados = 0, overrides = {}) {
  const base = {deviceId: device.deviceId, timestamp: nowSeconds(), nonce: nonce(), ...overrides.base};
  const body = {...base, intentos, desbordados};
  body.signature = overrides.signature || sign(KINDS.ATTEMPTS, base, attemptsCanonical(desbordados, intentos), overrides.secret || device.secret);
  return {...body, ...overrides.body};
}

function fakeResponse() {
  const response = {
    statusCode: 0,
    body: null,
    headers: {},
    set(name, value) {
      response.headers[name] = value;
      return response;
    },
    status(code) {
      response.statusCode = code;
      return response;
    },
    json(value) {
      response.body = value;
      return response;
    },
  };
  return response;
}

async function send(handler, body, {method = "POST", contentLength} = {}) {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  const request = {
    method,
    body,
    get: (header) => header.toLowerCase() === "content-length" ? String(contentLength ?? Buffer.byteLength(raw)) : undefined,
  };
  const response = fakeResponse();
  await handler(request, response);
  return response;
}

module.exports = {nonce, nowSeconds, sign, alertBody, heartbeatBody, attemptsBody, send};
