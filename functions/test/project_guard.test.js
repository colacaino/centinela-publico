"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {spawnSync} = require("node:child_process");
const path = require("node:path");
const {AUTHORIZED_PROJECT_ID, assertProjectId} = require("../scripts/project_guard");
const {firebaseCliCredential, STAGING_PROJECT_ID} = require("../scripts/firebase_cli_credential");

test("solo centinela-inacap pasa la guardia de proyecto real", () => {
  assert.equal(assertProjectId("centinela-inacap"), AUTHORIZED_PROJECT_ID);
  for (const project of ["centinela-staging", "centinela-96d6f", "otro", "", undefined]) {
    assert.throws(() => assertProjectId(project), /Proyecto bloqueado/);
    assert.throws(() => firebaseCliCredential(project), /Proyecto bloqueado/);
  }
  assert.equal(STAGING_PROJECT_ID, "centinela-staging");
});

test("bootstrap, seed y respaldo rechazan proyectos ajenos antes de autenticarse", () => {
  for (const script of ["bootstrap_admin.js", "seed_staging.js", "respaldo_staging.js"]) {
    for (const project of ["centinela-staging", "centinela-96d6f", "otro"]) {
      const result = spawnSync(process.execPath, [
        path.join(__dirname, "../scripts", script),
        `--project=${project}`, "--uid=test-uid", "--site-id=test-site",
        `--confirm=${script === "bootstrap_admin.js" ? `${project}:test-uid` : project}`,
      ], {encoding: "utf8", windowsHide: true});
      assert.ifError(result.error);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /Proyecto bloqueado/);
    }
  }
});
