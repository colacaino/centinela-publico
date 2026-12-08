"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {PassThrough, Writable} = require("node:stream");
const {createPrompter, createFirstAdmin, main} = require("../scripts/crear_primer_admin");

function fixture({existing = false, failClaims = false} = {}) {
  const writes = new Map();
  const calls = [];
  const query = {where() { return this; }, limit() { return this; }, async get() { return {empty: !existing}; }};
  const db = {
    collection(name) { return {...query, doc: (id) => ({path: `${name}/${id}`})}; },
    async runTransaction(fn) {
      return fn({
        async get(ref) { return ref.get ? ref.get() : {exists: false}; },
        create(ref, data) { calls.push("write"); writes.set(ref.path, data); },
      });
    },
  };
  const auth = {
    async createUser(data) { calls.push(["create", data]); return {uid: "admin-test"}; },
    async setCustomUserClaims(uid, claims) {
      if (failClaims) throw new Error("claims_failed");
      calls.push(["claims", uid, claims]);
    },
    async updateUser(uid, data) { calls.push(["enable", uid, data]); },
  };
  const input = {email: "admin@example.test", password: "only-a-test-password", siteId: "site-test", name: "Admin de prueba", siteName: "Sede de prueba"};
  return {db, auth, writes, calls, input};
}

test("primer admin: claims y perfil se guardan antes de habilitar; clave fuera de Firestore", async () => {
  const f = fixture();
  assert.deepEqual(await createFirstAdmin({...f, ...f.input, teamAdmin: true}), {uid: "admin-test"});
  assert.equal(f.calls[0][1].disabled, true);
  assert.deepEqual(f.calls[1], ["claims", "admin-test", {
    role: "admin", sedeId: "site-test", active: true, mustChangePassword: false, teamAdmin: true,
  }]);
  assert.deepEqual(f.calls.at(-1), ["enable", "admin-test", {disabled: false}]);
  assert.equal(f.writes.size, 3);
  assert.equal(f.writes.get("usuarios/admin-test").role, "admin");
  assert.ok(!JSON.stringify([...f.writes]).includes(f.input.password));
});

test("si ya hay admin no crea cuentas; si fallan claims no habilita la cuenta", async () => {
  const existing = fixture({existing: true});
  await assert.rejects(createFirstAdmin({...existing, ...existing.input}), /admin_already_exists/);
  assert.equal(existing.calls.length, 0);
  const failed = fixture({failClaims: true});
  await assert.rejects(createFirstAdmin({...failed, ...failed.input}), (error) => error.pendingUid === "admin-test");
  assert.equal(failed.calls.length, 1);
  assert.equal(failed.writes.size, 0);
});

test("no sobrescribe sede o configuración existentes", async () => {
  const f = fixture();
  f.db.runTransaction = async (fn) => fn({
    async get(ref) { return ref.get ? ref.get() : {exists: true}; },
    create(ref, data) { f.writes.set(ref.path, data); },
  });
  await createFirstAdmin({...f, ...f.input});
  assert.deepEqual([...f.writes.keys()], ["usuarios/admin-test"]);
});

test("rechaza otros proyectos y credenciales por argumentos antes de abrir la terminal", async () => {
  await assert.rejects(main(["--project=centinela-staging"]), /Proyecto bloqueado/);
  await assert.rejects(main(["--project=centinela-96d6f"]), /Proyecto bloqueado/);
  await assert.rejects(main(["--password=not-a-real-password"]), /only_project_and_adc_arguments_allowed/);
});

test("la pregunta secreta no refleja la contraseña en la salida de la terminal", async () => {
  const input = new PassThrough();
  input.isTTY = true;
  input.setRawMode = () => {};
  let captured = "";
  const output = new Writable({write(chunk, encoding, done) { captured += chunk.toString(); done(); }});
  output.isTTY = true;
  const prompt = createPrompter(input, output);
  try {
    const answer = prompt.ask("Clave oculta: ", {secret: true});
    input.write("only-test-no-echo\r");
    assert.equal(await answer, "only-test-no-echo");
    assert.ok(!captured.includes("only-test-no-echo"));
    assert.ok(captured.includes("Clave oculta:"));
  } finally {
    prompt.close(); input.destroy(); output.destroy();
  }
});
