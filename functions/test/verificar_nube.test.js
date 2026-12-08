"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {PRIVATE_FUNCTIONS, TTL_FIELDS, exportedFunctions, expectedPublic} = require("../scripts/verificar_nube");

const names = exportedFunctions(fs.readFileSync(path.join(__dirname, "..", "index.js"), "utf8"));

test("la verificación lee las 44 Functions de index.js", () => {
  assert.equal(names.length, 44);
  PRIVATE_FUNCTIONS.forEach((name) => assert.ok(names.includes(name), name));
});

test("solo las 5 internas quedan privadas; el botón y las callables son públicas", () => {
  assert.equal(names.filter((name) => !expectedPublic(name)).length, 5);
  ["alertaDesdeDispositivoV2", "heartbeatDispositivo", "reportarIntentosDispositivo", "provisionarDispositivo", "resolverIncidenteV2"]
      .forEach((name) => assert.equal(expectedPublic(name), true, name));
});

test("el TTL de incidentes usa retentionDeleteAt, nunca expiresAt (vencimiento de 5 min)", () => {
  assert.deepEqual(TTL_FIELDS.find(([group]) => group === "incidentes"), ["incidentes", "retentionDeleteAt"]);
  assert.equal(TTL_FIELDS.some(([group, field]) => group === "incidentes" && field === "expiresAt"), false);
});
