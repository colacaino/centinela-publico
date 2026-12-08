"use strict";

// Bloque D: backend del botón (HU-16, HU-17, HU-28, HU-31, HU-33 y HU-34).
const test = require("node:test");
const assert = require("node:assert/strict");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const esp32 = require("../src/esp32");
const deviceAdmin = require("../src/device_admin");
const incidents = require("../src/incidents");
const {sweepDevices} = require("../src/sweep");
const {destroyDeviceSecret} = require("../src/secrets");
const {healthCheck} = require("../src/health");
const {setupApp, request, seedSite, seedUser, mockMessaging} = require("./helpers/backend");
const {alertBody, heartbeatBody, attemptsBody, send, nowSeconds} = require("./helpers/device");

setupApp(test);

const SITE = "site-boton";
const CLOSED_SITE = "site-boton-cerrada";
const admin = (data) => request("admin-boton", "admin", SITE, data);
let keyCounter = 0;
const newKey = (label = "k") => `btn-${label}-${Date.now().toString(36)}-${(keyCounter += 1)}`;

async function provision(siteAdmin = admin, extra = {}) {
  const result = await deviceAdmin.provisionDevice(siteAdmin({nombre: "Botón sala 101", salaId: "room-1", ...extra}));
  return {deviceId: result.deviceId, secret: result.secreto, secretId: result.secretId};
}

const db = () => getFirestore();
const deviceDoc = async (device) => (await db().collection("dispositivos").doc(device.deviceId).get()).data();
async function deviceEvents(device, tipo) {
  const snapshot = await db().collection("dispositivos").doc(device.deviceId).collection("eventos").where("tipo", "==", tipo).get();
  return snapshot.docs.map((item) => item.data());
}
async function incidentsOf(device) {
  return (await db().collection("incidentes").where("dispositivoId", "==", device.deviceId).get()).docs;
}
async function cancelActive(device) {
  const current = await deviceDoc(device);
  await incidents.cancelIncident(admin({incidentId: current.alertaActivaId, reason: "Prueba del botón"}));
}

// Botón común a los casos de falla (KPI-12).
let shared;

test.before(async () => {
  await seedSite(SITE, {contraparteUids: ["contra-boton"]});
  await seedSite(CLOSED_SITE, {}, {ventanaAbierta: false});
  await seedUser("contra-boton", "direccion", SITE, {token: "token-contraparte"});
  shared = await provision();
});

// ---------------------------------------------------------------- HU-17 provisión y revocación

test("HU-17: provisionar entrega el secreto una sola vez y nunca lo guarda en Firestore", async () => {
  const device = await provision();
  assert.match(device.secret, /^[a-f0-9]{64}$/);
  const stored = await deviceDoc(device);
  assert.equal(stored.estado, "activo");
  assert.equal(stored.salaId, "room-1");
  assert.equal(stored.secretId, `centinela-dispositivo-${device.deviceId}`);
  assert.equal(JSON.stringify(stored).includes(device.secret), false);
  assert.equal((await deviceEvents(device, "PROVISIONADO")).length, 1);
  const audit = await db().collection("auditoriaAdmin").where("objetivoId", "==", device.deviceId).get();
  assert.equal(audit.docs[0].data().accion, "DISPOSITIVO_PROVISIONADO");
});

test("HU-17: solo el admin provisiona, con una sala activa y un identificador libre", async () => {
  await assert.rejects(
      deviceAdmin.provisionDevice(request("docente-boton", "docente", SITE, {nombre: "X", salaId: "room-1"})),
      (error) => error.code === "permission-denied",
  );
  await assert.rejects(provision(admin, {salaId: "no-existe"}), (error) => error.details.motivo === "SALA_INVALIDA");
  const device = await provision(admin, {deviceId: "btn-fijo-01"});
  await assert.rejects(provision(admin, {deviceId: device.deviceId}), (error) => error.code === "already-exists");
});

test("HU-17: revocar desactiva el botón, destruye el secreto y queda auditado", async () => {
  const device = await provision();
  const result = await deviceAdmin.revokeDevice(admin({deviceId: device.deviceId, motivo: "Botón extraviado"}));
  assert.deepEqual(result, {deviceId: device.deviceId, estado: "revocado", secretoDestruido: true});
  const stored = await deviceDoc(device);
  assert.equal(stored.active, false);
  assert.equal(stored.estado, "revocado");
  const secret = await db().collection("_secretosEmulador").doc(device.secretId).get();
  assert.equal(secret.data().destroyed, true);
  assert.equal(secret.data().value, null);
  assert.equal((await deviceEvents(device, "REVOCADO")).length, 1);
  const response = await send(esp32.receiveDeviceAlert, alertBody(device, newKey()));
  assert.equal(response.statusCode, 403);
});

test("HU-17: el admin cambia la sala del botón, pero no la de uno revocado", async () => {
  await db().collection("sedes").doc(SITE).collection("salas").doc("room-2").set({nombre: "Sala 102", active: true});
  const device = await provision();
  await deviceAdmin.updateDevice(admin({deviceId: device.deviceId, salaId: "room-2"}));
  assert.equal((await deviceDoc(device)).salaId, "room-2");
  await deviceAdmin.revokeDevice(admin({deviceId: device.deviceId, motivo: "Cambio"}));
  await assert.rejects(deviceAdmin.updateDevice(admin({deviceId: device.deviceId, nombre: "Otro"})), (error) => error.code === "failed-precondition");
});

// ---------------------------------------------------------------- HU-16 y HU-31 alertas

test("HU-16: el botón crea una alerta de nivel 2 aunque envíe otro nivel", async () => {
  const device = await provision();
  const response = await send(esp32.receiveDeviceAlert, alertBody(device, newKey()));
  assert.equal(response.statusCode, 200);
  const incident = (await db().collection("incidentes").doc(response.body.incidentId).get()).data();
  assert.equal(incident.nivel, "2");
  assert.equal(incident.etiqueta, "Urgente");
  assert.equal(incident.origen, "dispositivo");
  assert.equal(incident.salaId, "room-1");
  assert.equal(incident.salaNombreSnapshot, "Sala 101");
  assert.equal(incident.simulacro, true);
  assert.equal(incident.ventanaId, `ventana-${SITE}`);
  assert.equal((await deviceDoc(device)).alertaActivaId, response.body.incidentId);
});

test("HU-16: un reintento con la misma clave y otro nonce no crea otra alerta", async () => {
  const device = await provision();
  const key = newKey("retry");
  const first = await send(esp32.receiveDeviceAlert, alertBody(device, key));
  const retry = await send(esp32.receiveDeviceAlert, alertBody(device, key));
  assert.equal(retry.statusCode, 200);
  assert.equal(retry.body.duplicate, true);
  assert.equal(retry.body.incidentId, first.body.incidentId);
  assert.equal((await incidentsOf(device)).length, 1);
});

test("KPI-14: las pulsaciones durante una alerta activa solo quedan como evento", async () => {
  const device = await provision();
  const first = await send(esp32.receiveDeviceAlert, alertBody(device, newKey()));
  const second = await send(esp32.receiveDeviceAlert, alertBody(device, newKey()));
  assert.equal(second.statusCode, 200);
  assert.equal(second.body.repetida, true);
  assert.equal(second.body.incidentId, first.body.incidentId);
  assert.equal((await incidentsOf(device)).length, 1);
  const events = await deviceEvents(device, "PULSACION_REPETIDA");
  assert.equal(events.length, 1);
  assert.ok(events[0].retentionDeleteAt);
});

test("HU-16: cuando la alerta termina, una nueva pulsación crea otra alerta", async () => {
  const device = await provision();
  await send(esp32.receiveDeviceAlert, alertBody(device, newKey()));
  await cancelActive(device);
  const next = await send(esp32.receiveDeviceAlert, alertBody(device, newKey()));
  assert.equal(next.statusCode, 200);
  assert.equal(next.body.duplicate, false);
  assert.equal((await incidentsOf(device)).length, 2);
});

test("HU-31: más de 3 alertas en 10 minutos deja el botón en revisar y avisa a la contraparte", async (t) => {
  const sent = mockMessaging(t);
  const device = await provision();
  for (let index = 0; index < 3; index += 1) {
    await send(esp32.receiveDeviceAlert, alertBody(device, newKey()));
    await cancelActive(device);
  }
  assert.equal((await deviceDoc(device)).estado, "activo");
  const fourth = await send(esp32.receiveDeviceAlert, alertBody(device, newKey()));
  assert.equal(fourth.statusCode, 200, "la alerta no se bloquea");
  assert.equal(fourth.body.duplicate, false);
  const stored = await deviceDoc(device);
  assert.equal(stored.estado, "revisar");
  assert.equal((await deviceEvents(device, "REVISAR")).length, 1);
  const notice = sent.find((message) => message.data.type === "BOTON_REVISAR");
  assert.deepEqual(notice.tokens, ["token-contraparte"]);
  await deviceAdmin.markDeviceReviewed(admin({deviceId: device.deviceId, nota: "Revisado en terreno"}));
  assert.equal((await deviceDoc(device)).estado, "activo");
  assert.equal((await deviceEvents(device, "REVISADO")).length, 1);
});

test("HU-36: fuera de ventana el botón recibe 409 y queda un evento", async () => {
  const device = await provision(() => request("admin-cerrada", "admin", CLOSED_SITE, {nombre: "Botón", salaId: "room-1"}));
  const response = await send(esp32.receiveDeviceAlert, alertBody(device, newKey()));
  assert.equal(response.statusCode, 409);
  assert.equal(response.body.code, "fuera_de_ventana");
  assert.equal((await incidentsOf(device)).length, 0);
  assert.equal((await deviceEvents(device, "FUERA_VENTANA")).length, 1);
});

// ---------------------------------------------------------------- HU-28 y HU-34 señal de vida

test("HU-28: la señal de vida actualiza el contacto y responde la ventana y la hora", async () => {
  const device = await provision();
  const response = await send(esp32.receiveHeartbeat, heartbeatBody(device, {firmwareVersion: "3.1.0"}));
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.ventanaAbierta, true);
  assert.ok(Math.abs(response.body.serverTime - Date.now()) < 10_000);
  const stored = await deviceDoc(device);
  assert.equal(stored.firmwareVersion, "3.1.0");
  assert.equal(stored.conectado, true);
  assert.ok(stored.lastSeenAt);
  const closed = await provision(() => request("admin-cerrada", "admin", CLOSED_SITE, {nombre: "Botón", salaId: "room-1"}));
  const outside = await send(esp32.receiveHeartbeat, heartbeatBody(closed));
  assert.equal(outside.body.ventanaAbierta, false);
});

test("HU-31: mantenido más de 30 s deja el evento BOTON_MANTENIDO", async () => {
  const device = await provision();
  const response = await send(esp32.receiveHeartbeat, heartbeatBody(device, {mantenido: true}));
  assert.equal(response.statusCode, 200);
  const events = await deviceEvents(device, "BOTON_MANTENIDO");
  assert.equal(events.length, 1);
  assert.equal(events[0].detalle, "posible trabado");
});

test("CP-27: las pulsaciones de menos de 2 s quedan como PULSACION_DESCARTADA", async () => {
  const device = await provision();
  const response = await send(esp32.receiveHeartbeat, heartbeatBody(device, {descartadas: 2}));
  assert.equal(response.statusCode, 200);
  const events = await deviceEvents(device, "PULSACION_DESCARTADA");
  assert.equal(events.length, 1);
  assert.equal(events[0].cantidad, 2);
  assert.equal((await incidentsOf(device)).length, 0);
  const tampered = heartbeatBody(device, {descartadas: 0});
  tampered.descartadas = 5;
  assert.equal((await send(esp32.receiveHeartbeat, tampered)).statusCode, 403, "el conteo va firmado");
});

test("HU-34: sin señal 3 min dentro de una ventana queda desconectado, y vuelve con su evento", async (t) => {
  const sent = mockMessaging(t);
  const site = "site-boton-senal";
  await seedSite(site, {contraparteUids: ["contra-senal"]});
  await seedUser("contra-senal", "direccion", site, {token: "token-senal"});
  const siteAdmin = (data) => request("admin-senal", "admin", site, data);
  const device = await provision(siteAdmin);
  await send(esp32.receiveHeartbeat, heartbeatBody(device));
  const later = Date.now() + 4 * 60_000;
  assert.equal((await sweepDevices(db(), later, {siteId: site})).desconectados, 1);
  const stored = await deviceDoc(device);
  assert.equal(stored.conectado, false);
  assert.equal(stored.estado, "desconectado");
  const disconnected = await deviceEvents(device, "DESCONECTADO");
  assert.equal(disconnected.length, 1);
  assert.equal(disconnected[0].origen, "barrido");
  assert.ok(sent.some((message) => message.data.type === "BOTON_DESCONECTADO" && message.tokens.includes("token-senal")));
  assert.equal((await sweepDevices(db(), later + 60_000, {siteId: site})).desconectados, 0, "no se repite el aviso");
  await send(esp32.receiveHeartbeat, heartbeatBody(device));
  const back = await deviceDoc(device);
  assert.equal(back.conectado, true);
  assert.equal(back.estado, "activo");
  assert.equal((await deviceEvents(device, "CONECTADO")).length, 1);
});

test("HU-34: fuera de ventana o con la ventana recién abierta no se marca desconectado", async () => {
  const closed = await provision(() => request("admin-cerrada", "admin", CLOSED_SITE, {nombre: "Botón", salaId: "room-1"}));
  assert.equal((await sweepDevices(db(), Date.now() + 10 * 60_000, {siteId: CLOSED_SITE})).desconectados, 0);
  assert.notEqual((await deviceDoc(closed)).conectado, false);
  const site = "site-boton-reciente";
  await seedSite(site);
  await db().collection("ventanasSimulacro").doc(`ventana-${site}`).update({
    inicio: Timestamp.fromMillis(Date.now()), abiertaAt: Timestamp.fromMillis(Date.now()),
  });
  await provision((data) => request("admin-reciente", "admin", site, data));
  assert.equal((await sweepDevices(db(), Date.now() + 60_000, {siteId: site})).desconectados, 0);
});

// ---------------------------------------------------------------- HU-33 intentos diferidos

test("HU-33: los intentos del botón se registran como intentos y nunca como alerta", async (t) => {
  const sent = mockMessaging(t);
  const device = await provision();
  const attempts = [
    {idempotencyKey: newKey("int"), ocurridoAt: nowSeconds() - 120},
    {idempotencyKey: newKey("int"), ocurridoAt: 0},
  ];
  const response = await send(esp32.receiveDeviceAttempts, attemptsBody(device, attempts, 4));
  assert.equal(response.statusCode, 200);
  assert.deepEqual({...response.body}, {ok: true, registrados: 2, yaCreados: 0, desbordados: 4});
  assert.equal((await incidentsOf(device)).length, 0);
  const stored = await db().collection("intentosNoEntregados").where("dispositivoId", "==", device.deviceId).get();
  const byType = stored.docs.map((item) => item.data());
  assert.equal(byType.filter((item) => item.tipo === "INTENTO_NO_ENTREGADO").length, 2);
  assert.equal(byType.find((item) => item.tipo === "DESBORDE_INTENTOS").cantidad, 4);
  assert.ok(byType.every((item) => item.origen === "dispositivo" && item.nivel === "2"));
  assert.equal(byType.find((item) => item.ocurridoAt === null).horaConfiable, false);
  assert.ok(sent.some((message) => message.data.type === "INTENTOS_NO_ENTREGADOS"));
  const again = await send(esp32.receiveDeviceAttempts, attemptsBody(device, attempts));
  assert.equal(again.body.registrados, 0, "un reenvío no duplica");
});

test("ADR-018: un intento cuya alerta sí se creó no se informa", async () => {
  const device = await provision();
  const key = newKey("creada");
  await send(esp32.receiveDeviceAlert, alertBody(device, key));
  const response = await send(esp32.receiveDeviceAttempts, attemptsBody(device, [{idempotencyKey: key, ocurridoAt: nowSeconds()}]));
  assert.equal(response.body.registrados, 0);
  assert.equal(response.body.yaCreados, 1);
});

test("KPI-09: la sonda de salud responde sin datos sensibles", async () => {
  const response = await send(healthCheck, {}, {method: "GET"});
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.ok, true);
  assert.deepEqual(Object.keys(response.body).sort(), ["firestoreMs", "hora", "ok", "region", "servicio"]);
});

// ---------------------------------------------------------------- KPI-14: 50 activaciones

// Cada caso combina reintentos con la misma clave, pulsaciones repetidas y repeticiones
// exactas (replay). En todos debe existir exactamente una alerta por activación.
for (let index = 1; index <= 50; index += 1) {
  const retries = index % 5;
  const presses = (index * 7) % 6;
  const replays = index % 3;
  test(`KPI-14 caso ${String(index).padStart(2, "0")}: ${retries} reintentos, ${presses} pulsaciones y ${replays} replay → una alerta`, async () => {
    const device = await provision();
    const key = newKey("kpi14");
    const first = alertBody(device, key);
    assert.equal((await send(esp32.receiveDeviceAlert, first)).statusCode, 200);
    for (let step = 0; step < Math.max(retries, presses, replays); step += 1) {
      if (step < retries) assert.equal((await send(esp32.receiveDeviceAlert, alertBody(device, key))).statusCode, 200);
      if (step < presses) assert.equal((await send(esp32.receiveDeviceAlert, alertBody(device, newKey("press")))).body.repetida, true);
      if (step < replays) assert.equal((await send(esp32.receiveDeviceAlert, first)).statusCode, 409);
    }
    assert.equal((await incidentsOf(device)).length, 1);
    assert.equal((await deviceEvents(device, "PULSACION_REPETIDA")).length, presses);
  });
}

// ---------------------------------------------------------------- KPI-12: casos de falla

const OTHER_SECRET = "f".repeat(64);

async function expectRejected(body, status, code, handler = esp32.receiveDeviceAlert, options = {}) {
  const before = (await incidentsOf(shared)).length;
  const response = await send(handler, body, options);
  assert.equal(response.statusCode, status);
  if (code) assert.equal(response.body.code, code);
  assert.ok(response.statusCode < 200 || response.statusCode >= 300, "una falla nunca responde 2xx");
  assert.equal((await incidentsOf(shared)).length, before, "una falla no crea alertas");
  return response;
}

const FAULTS = [
  ["replay de una alerta (CP-13)", async () => {
    const body = alertBody(shared, newKey());
    await send(esp32.receiveDeviceAlert, body);
    await cancelActive(shared);
    await expectRejected(body, 409, "replayed_nonce");
    assert.ok((await deviceEvents(shared, "REPLAY_RECHAZADO")).length >= 1);
  }],
  ["replay de la señal de vida", async () => {
    const body = heartbeatBody(shared);
    await send(esp32.receiveHeartbeat, body);
    await expectRejected(body, 409, "replayed_nonce", esp32.receiveHeartbeat);
  }],
  ["replay del informe de intentos", async () => {
    const body = attemptsBody(shared, [{idempotencyKey: newKey(), ocurridoAt: nowSeconds()}]);
    await send(esp32.receiveDeviceAttempts, body);
    await expectRejected(body, 409, "replayed_nonce", esp32.receiveDeviceAttempts);
  }],
  ["cinco replays dejan un solo evento", async () => {
    const body = heartbeatBody(shared);
    await send(esp32.receiveHeartbeat, body);
    for (let index = 0; index < 5; index += 1) await send(esp32.receiveHeartbeat, body);
    const id = `replay_${require("../src/validation").sha256(body.nonce).slice(0, 40)}`;
    const events = await db().collection("dispositivos").doc(shared.deviceId).collection("eventos").doc(id).get();
    assert.equal(events.exists, true);
  }],
  ["timestamp 61 s en el futuro", () => expectRejected(alertBody(shared, newKey(), {base: {timestamp: nowSeconds() + 61}}), 401, "stale_request")],
  ["timestamp 61 s en el pasado", async () => {
    await expectRejected(alertBody(shared, newKey(), {base: {timestamp: nowSeconds() - 61}}), 401, "stale_request");
    assert.ok((await deviceEvents(shared, "TIMESTAMP_VENCIDO")).length >= 1);
  }],
  ["timestamp de hace una hora", () => expectRejected(alertBody(shared, newKey(), {base: {timestamp: nowSeconds() - 3600}}), 401, "stale_request")],
  ["timestamp vencido en la señal de vida", () => expectRejected(heartbeatBody(shared, {base: {timestamp: nowSeconds() - 300}}), 401, "stale_request", esp32.receiveHeartbeat)],
  ["firma con otro secreto", () => expectRejected(alertBody(shared, newKey(), {secret: OTHER_SECRET}), 403, "invalid_signature")],
  ["firma alterada en un carácter", () => {
    const body = alertBody(shared, newKey());
    body.signature = (body.signature[0] === "a" ? "b" : "a") + body.signature.slice(1);
    return expectRejected(body, 403, "invalid_signature");
  }],
  ["firma de otra clave de idempotencia", () => expectRejected(alertBody(shared, newKey(), {signedKey: newKey()}), 403, "invalid_signature")],
  ["firma que no es hexadecimal", () => expectRejected(alertBody(shared, newKey(), {signature: "z".repeat(64)}), 403, "invalid_signature")],
  ["firma vacía", () => expectRejected({...alertBody(shared, newKey()), signature: ""}, 403, "invalid_signature")],
  ["firma de señal de vida usada para emitir", () => {
    const heartbeat = heartbeatBody(shared);
    const body = {...alertBody(shared, newKey()), timestamp: heartbeat.timestamp, nonce: heartbeat.nonce, signature: heartbeat.signature};
    return expectRejected(body, 403, "invalid_signature");
  }],
  ["firma de un botón enviada con el id de otro", async () => {
    const other = await provision();
    const body = {...alertBody(shared, newKey()), deviceId: other.deviceId};
    return expectRejected(body, 403, "invalid_signature");
  }],
  ["timestamp alterado después de firmar", () => {
    const body = alertBody(shared, newKey());
    body.timestamp -= 1;
    return expectRejected(body, 403, "invalid_signature");
  }],
  ["dispositivo desconocido", () => expectRejected(alertBody({deviceId: "btn-no-existe", secret: OTHER_SECRET}, newKey()), 403, "device_not_authorized")],
  ["dispositivo revocado emite", async () => {
    const device = await provision();
    await deviceAdmin.revokeDevice(admin({deviceId: device.deviceId, motivo: "Prueba"}));
    const response = await send(esp32.receiveDeviceAlert, alertBody(device, newKey()));
    assert.equal(response.statusCode, 403);
    assert.equal((await incidentsOf(device)).length, 0);
  }],
  ["dispositivo revocado envía señal de vida", async () => {
    const device = await provision();
    await deviceAdmin.revokeDevice(admin({deviceId: device.deviceId, motivo: "Prueba"}));
    assert.equal((await send(esp32.receiveHeartbeat, heartbeatBody(device))).statusCode, 403);
  }],
  ["dispositivo inactivo", async () => {
    const device = await provision();
    await db().collection("dispositivos").doc(device.deviceId).update({active: false});
    assert.equal((await send(esp32.receiveDeviceAlert, alertBody(device, newKey()))).statusCode, 403);
  }],
  ["secreto destruido con el botón aún activo", async () => {
    const device = await provision();
    await destroyDeviceSecret(device.secretId);
    assert.equal((await send(esp32.receiveDeviceAlert, alertBody(device, newKey()))).statusCode, 403);
  }],
  ["fuera de ventana consume el nonce", async () => {
    const device = await provision(() => request("admin-cerrada", "admin", CLOSED_SITE, {nombre: "Botón", salaId: "room-1"}));
    const body = alertBody(device, newKey());
    assert.equal((await send(esp32.receiveDeviceAlert, body)).statusCode, 409);
    assert.equal((await send(esp32.receiveDeviceAlert, body)).body.code, "replayed_nonce");
  }],
  ["método GET", () => expectRejected({}, 405, "method_not_allowed", esp32.receiveDeviceAlert, {method: "GET"})],
  ["cuerpo de más de 8 KB", () => expectRejected(alertBody(shared, newKey()), 413, "payload_too_large", esp32.receiveDeviceAlert, {contentLength: 9000})],
  ["sin deviceId", () => expectRejected({...alertBody(shared, newKey()), deviceId: undefined}, 400, "invalid_request")],
  ["deviceId con caracteres no permitidos", () => expectRejected({...alertBody(shared, newKey()), deviceId: "../dispositivos"}, 400, "invalid_request")],
  ["timestamp que no es número", () => expectRejected({...alertBody(shared, newKey()), timestamp: "ayer"}, 400, "invalid_request")],
  ["nonce demasiado corto", () => expectRejected({...alertBody(shared, newKey()), nonce: "abc"}, 400, "invalid_request")],
  ["clave de idempotencia inválida", () => expectRejected({...alertBody(shared, newKey()), idempotencyKey: "x"}, 400, "invalid_request")],
  ["señal de vida sin versión de firmware", () => expectRejected({...heartbeatBody(shared), firmwareVersion: ""}, 400, "invalid_request", esp32.receiveHeartbeat)],
  ["más de 50 intentos", () => {
    const list = Array.from({length: 51}, () => ({idempotencyKey: newKey(), ocurridoAt: nowSeconds()}));
    return expectRejected(attemptsBody(shared, list), 400, "invalid_request", esp32.receiveDeviceAttempts);
  }],
  ["informe de intentos vacío", () => expectRejected(attemptsBody(shared, []), 400, "invalid_request", esp32.receiveDeviceAttempts)],
  ["hora de intento negativa", () => expectRejected(attemptsBody(shared, [{idempotencyKey: newKey(), ocurridoAt: -5}]), 400, "invalid_request", esp32.receiveDeviceAttempts)],
  ["cuerpo que no es JSON", () => expectRejected("no-es-json", 400, "invalid_request")],
  ["intentos alterados después de firmar", () => {
    const body = attemptsBody(shared, [{idempotencyKey: newKey(), ocurridoAt: nowSeconds()}], 0);
    body.desbordados = 10;
    return expectRejected(body, 403, "invalid_signature", esp32.receiveDeviceAttempts);
  }],
];

FAULTS.forEach(([name, run], index) => {
  test(`KPI-12 falla ${String(index + 1).padStart(2, "0")}: ${name}`, run);
});
