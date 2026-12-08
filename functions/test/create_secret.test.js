"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {createSecret, main} = require("../scripts/crear_secret_dispositivo");
const {enableSecretManagerApi} = require("../scripts/firebase_cli_credential");

function fixture() {
  const calls = [];
  const client = {
    async createSecret(request) {
      calls.push(request);
      return [{name: `${request.parent}/secrets/${request.secretId}`}];
    },
    async addSecretVersion(request) { calls.push(request); },
  };
  return {calls, input: {projectId: "centinela-inacap", deviceId: "btn-test", value: "a".repeat(64), repeated: "a".repeat(64), client}};
}

test("el secret conserva guiones y recibe bytes exactos sin saltos de línea", async () => {
  const f = fixture();
  const name = await createSecret(f.input);
  assert.equal(name, "projects/centinela-inacap/secrets/centinela-dispositivo-btn-test");
  assert.equal(f.calls[0].secretId, "centinela-dispositivo-btn-test");
  assert.equal(f.calls[0].parent, "projects/centinela-inacap");
  assert.equal(f.calls[1].payload.data.toString("utf8"), f.input.value);
  assert.equal(f.calls.length, 2);
});

test("bloquea otros proyectos y valores inválidos antes de cualquier llamada", async () => {
  const f = fixture();
  for (const projectId of ["centinela-staging", "centinela-96d6f", "otro"]) {
    await assert.rejects(createSecret({...f.input, projectId}), /Proyecto bloqueado/);
    await assert.rejects(enableSecretManagerApi(projectId), /Proyecto bloqueado/);
  }
  await assert.rejects(createSecret({...f.input, repeated: "distinto"}), /hmac_confirmation_mismatch/);
  await assert.rejects(createSecret({...f.input, value: `${f.input.value}\n`}), /invalid_hmac/);
  await assert.rejects(main(["--secret=no-pasar-valores-por-argumentos"]), /only_device_id_and_project_arguments_allowed/);
  assert.equal(f.calls.length, 0);
});

test("un secret existente no se sobrescribe ni recibe una versión automáticamente", async () => {
  const f = fixture();
  f.input.client.createSecret = async () => { throw Object.assign(new Error("already_exists"), {code: 6}); };
  await assert.rejects(createSecret(f.input), (error) => error.code === 6);
  assert.equal(f.calls.length, 0);
});
