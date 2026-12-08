"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {canonicalRequest, validSignature, attemptsCanonical, parseAlert, parseAttempts, parseHeartbeat, KINDS} = require("../src/esp32");
const {incidentIdFor, isExpired} = require("../src/incidents");
const {normalizeConfig, recipientRoles, retentionFrom, MS_PER_DAY} = require("../src/config");
const {principal, requireTeamAdmin} = require("../src/authz");
const {Timestamp} = require("firebase-admin/firestore");
const {requireEmulators} = require("./helpers/emulator_guard");
const {LEVEL_LABELS} = require("../src/constants");
const {escalationRoles, nextLevel} = require("../src/maintenance");
const {queueName, secondsUntil} = require("../src/tasks");
const {isOpenAt} = require("../src/ventanas");

test("la clave de idempotencia produce un identificador estable y aislado", () => {
  assert.equal(incidentIdFor("user-a", "request-1234"), incidentIdFor("user-a", "request-1234"));
  assert.notEqual(incidentIdFor("user-a", "request-1234"), incidentIdFor("user-b", "request-1234"));
  assert.match(incidentIdFor("user-a", "request-1234"), /^inc_[a-f0-9]{40}$/);
});

test("HMAC valida el contenido canónico y rechaza alteraciones", () => {
  const input = {deviceId: "device_01", timestamp: 1_800_000_000, nonce: "nonce-1234567890ab"};
  const secret = "a-secure-test-secret-with-at-least-32-bytes";
  const canonical = canonicalRequest(KINDS.ALERT, input, "request-12345678");
  const signature = crypto.createHmac("sha256", secret).update(canonical).digest("hex");
  assert.equal(validSignature(canonical, signature, secret), true);
  assert.equal(validSignature(canonicalRequest(KINDS.HEARTBEAT, input, "request-12345678"), signature, secret), false);
  assert.equal(validSignature(canonicalRequest(KINDS.ALERT, input, "request-87654321"), signature, secret), false);
  assert.equal(validSignature(canonical, "not-a-signature", secret), false);
});

test("el botón ignora el nivel enviado y el informe de intentos firma su contenido", () => {
  assert.deepEqual(parseAlert({idempotencyKey: "request-12345678", nivel: "3"}), {
    idempotencyKey: "request-12345678", canonical: "request-12345678",
  });
  assert.equal(attemptsCanonical(2, [{idempotencyKey: "k-12345678", ocurridoAt: 10}]), "2;k-12345678,10");
  assert.throws(() => parseAttempts({intentos: [], desbordados: 0}));
  assert.equal(parseHeartbeat({firmwareVersion: "3.0.0", mantenido: true}).canonical, "3.0.0\n1\n0");
});

test("R-4: el guardia aborta sin emuladores y usa el proyecto demo", () => {
  assert.throws(() => requireEmulators({}), /Prueba abortada/);
  assert.throws(() => requireEmulators({FIRESTORE_EMULATOR_HOST: "x"}), /FIREBASE_AUTH_EMULATOR_HOST/);
  assert.equal(requireEmulators({FIRESTORE_EMULATOR_HOST: "x", FIREBASE_AUTH_EMULATOR_HOST: "y"}), "demo-centinela");
});

test("la vigencia usa expiresAt y no el reloj del emisor", () => {
  assert.equal(isExpired({expiresAt: Timestamp.fromMillis(Date.now() - 1)}, Date.now()), true);
  assert.equal(isExpired({expiresAt: Timestamp.fromMillis(Date.now() + 10_000)}, Date.now()), false);
});

test("los niveles expresan urgencia", () => {
  assert.deepEqual(LEVEL_LABELS, {"1": "Apoyo", "2": "Urgente", "3": "Crítico"});
});

test("la configuración de respaldo es la matriz y los plazos del Informe 2", () => {
  const config = normalizeConfig(null);
  assert.deepEqual(recipientRoles(config, "1"), ["inspector"]);
  assert.deepEqual(recipientRoles(config, "2"), ["inspector", "convivencia"]);
  assert.deepEqual(recipientRoles(config, "3"), ["inspector", "convivencia", "direccion"]);
  assert.equal(config.escalamientoSeg, 90);
  assert.equal(config.vencimientoSeg, 300);
  assert.equal(config.retencionDias, 90);
});

test("la configuración de la sede tiene prioridad y se completa si le falta algo", () => {
  const config = normalizeConfig({matriz: {"1": ["convivencia"]}, retencionDias: 10, vencimientoSeg: -1});
  assert.deepEqual(recipientRoles(config, "1"), ["convivencia"]);
  assert.deepEqual(recipientRoles(config, "3"), ["inspector", "convivencia", "direccion"]);
  assert.equal(config.vencimientoSeg, 300);
  assert.equal(retentionFrom(config, 0).toMillis(), 10 * MS_PER_DAY);
});

test("HU-35: el nivel efectivo sube y en el nivel 3 se repite a todos", () => {
  const config = normalizeConfig(null);
  assert.equal(nextLevel("1"), "2");
  assert.equal(nextLevel("2"), "3");
  assert.equal(nextLevel("3"), "3");
  assert.deepEqual(escalationRoles(config, "1", "2"), ["convivencia"]);
  assert.deepEqual(escalationRoles(config, "2", "3"), ["direccion"]);
  assert.deepEqual(escalationRoles(config, "3", "3"), ["inspector", "convivencia", "direccion"]);
});

test("HU-35: las tareas se calculan desde la creación, sin retrasos negativos", () => {
  assert.equal(secondsUntil(10_000, 1_000), 9);
  assert.equal(secondsUntil(1_000, 10_000), 0);
  assert.equal(queueName("escalarIncidente"), "locations/southamerica-east1/functions/escalarIncidente");
});

test("HU-36: una ventana está abierta solo en su estado y su horario", () => {
  const window = (estado) => ({estado, inicio: Timestamp.fromMillis(1000), fin: Timestamp.fromMillis(2000)});
  assert.equal(isOpenAt(window("ABIERTA"), 1500), true);
  assert.equal(isOpenAt(window("ABIERTA"), 999), false);
  assert.equal(isOpenAt(window("ABIERTA"), 2000), false);
  assert.equal(isOpenAt(window("CERRADA"), 1500), false);
  assert.equal(isOpenAt(window("PLANIFICADA"), 1500), false);
});

test("index exporta las funciones, con el escalamiento en Cloud Tasks y sin scheduler", () => {
  const functions = require("../index");
  for (const name of ["crearIncidenteV2", "escalarIncidente", "vencerIncidente", "abrirVentana", "cerrarVentana",
    "planificarVentana", "registrarPresentacion", "registrarDiagnostico", "reportarIntentosNoEntregados",
    "guardarSala", "actualizarConfiguracion"]) {
    assert.ok(functions[name], name);
  }
  assert.equal(functions.expirarIncidentesV2, undefined);
  assert.ok(functions.escalarIncidente.__endpoint.taskQueueTrigger);
});

test("J4: teamAdmin es un claim aparte del rol", () => {
  const request = (claims) => ({auth: {uid: "u", token: {role: "admin", sedeId: "s", active: true, email_verified: true, ...claims}}});
  assert.equal(requireTeamAdmin(request({teamAdmin: true})).teamAdmin, true);
  assert.throws(() => requireTeamAdmin(request({})), (error) => error.code === "permission-denied");
  assert.equal(principal(request({})).teamAdmin, false);
});

test("HU-21: sin correo verificado ninguna callable autoriza", () => {
  const request = (claims) => ({auth: {uid: "u", token: {role: "inspector", sedeId: "s", active: true, ...claims}}});
  assert.throws(() => principal(request({})), (error) => error.code === "failed-precondition" && error.details.motivo === "CORREO_NO_VERIFICADO");
  assert.throws(() => principal(request({email_verified: false})), (error) => error.code === "failed-precondition");
  assert.equal(principal(request({email_verified: true})).role, "inspector");
});

test("las 44 Functions usan CPU fraccional, 256MiB, mínimo 0 y máximos 2/3 autorizados", () => {
  const functions = require("../index");
  const endpoints = Object.entries(functions).filter(([, fn]) => fn.__endpoint);
  const critical = new Set(["alertaDesdeDispositivoV2", "notificarIncidenteV2", "crearUsuarioV2", "provisionarDispositivo"]);
  assert.equal(endpoints.length, 44);
  for (const [name, fn] of endpoints) {
    const endpoint = fn.__endpoint;
    assert.equal(endpoint.minInstances, 0, `${name}: minInstances`);
    assert.equal(endpoint.maxInstances, critical.has(name) ? 3 : 2, `${name}: maxInstances`);
    assert.equal(endpoint.cpu, "gcf_gen1", `${name}: cpu`);
    assert.equal(endpoint.availableMemoryMb, 256, `${name}: memory`);
    assert.equal(endpoint.concurrency, 1, `${name}: concurrency`);
    assert.deepEqual(endpoint.region, ["southamerica-east1"], `${name}: region`);
  }
  assert.equal(functions.escalarIncidente.__endpoint.taskQueueTrigger.rateLimits.maxConcurrentDispatches, 2);
  assert.equal(functions.vencerIncidente.__endpoint.taskQueueTrigger.rateLimits.maxConcurrentDispatches, 2);
});

test("Proveedor: la sede del proveedor no opera como establecimiento y la cuenta del sistema está protegida", () => {
  const {PROVIDER_SITE, protectSystemAccount} = require("../src/authz");
  const request = (claims) => ({auth: {uid: "u", token: {role: "admin", sedeId: PROVIDER_SITE, active: true, email_verified: true, ...claims}}});
  assert.throws(() => principal(request({teamAdmin: true}), ["admin"]), (error) => error.code === "permission-denied");
  assert.equal(requireTeamAdmin(request({teamAdmin: true})).siteId, PROVIDER_SITE);
  assert.throws(() => protectSystemAccount({teamAdmin: false}, {teamAdmin: true}), (error) => error.code === "permission-denied");
  assert.throws(() => protectSystemAccount({teamAdmin: false}, {}, {teamAdmin: true}), (error) => error.code === "permission-denied");
  assert.doesNotThrow(() => protectSystemAccount({teamAdmin: true}, {teamAdmin: true}));
  assert.doesNotThrow(() => protectSystemAccount({teamAdmin: false}, {role: "docente"}));
});
