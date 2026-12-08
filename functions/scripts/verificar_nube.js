"use strict";

// Verificación de solo lectura de centinela-inacap, para correr después de cada deploy.
// Revisa que la invocación de Cloud Run sea la esperada en cada Function (incidente del
// 18/11/2026: 9 callables quedaron privadas), las políticas TTL de retención, PITR, la
// protección de borrado y el respaldo diario. No cambia nada; termina con código 1 si algo
// no coincide.
//
// Uso: cd functions && npm run verify:cloud

const fs = require("node:fs");
const path = require("node:path");
const {firebaseCliCredential} = require("./firebase_cli_credential");
const {AUTHORIZED_PROJECT_ID, assertProjectId} = require("./project_guard");
const {REGION} = require("../src/constants");

// Las invocan Eventarc, Cloud Tasks y Cloud Scheduler con la cuenta de servicio del
// proyecto: deben quedar privadas. Todas las demás (callables y endpoints del botón) son
// públicas en Cloud Run; su autorización real ocurre dentro del código.
const PRIVATE_FUNCTIONS = Object.freeze(["notificarIncidenteV2", "clasificarIncidente", "escalarIncidente", "vencerIncidente", "barridoRespaldo"]);

// Grupo de colecciones → campo con TTL. Ojo: incidentes.expiresAt es el vencimiento de
// 5 minutos de la alerta y NUNCA debe tener TTL.
const TTL_FIELDS = Object.freeze([
  ["nonces", "expiresAt"],
  ["incidentes", "retentionDeleteAt"],
  ["eventos", "retentionDeleteAt"],
  ["intentosNoEntregados", "retentionDeleteAt"],
  ["auditoriaAdmin", "retentionDeleteAt"],
  ["ventanasSimulacro", "retentionDeleteAt"],
  // Parte 6: encuestas e informes del simulacro y contador diario de la IA.
  ["encuestasSimulacro", "retentionDeleteAt"],
  ["informesSimulacro", "retentionDeleteAt"],
  ["limitesIa", "retentionDeleteAt"],
]);

function exportedFunctions(indexSource) {
  return [...indexSource.matchAll(/^exports\.([A-Za-z0-9]+)\s*=/gm)].map((match) => match[1]);
}

function expectedPublic(name) {
  return !PRIVATE_FUNCTIONS.includes(name);
}

async function main() {
  assertProjectId(AUTHORIZED_PROJECT_ID);
  const project = AUTHORIZED_PROJECT_ID;
  const {access_token: token} = await firebaseCliCredential(project).getAccessToken();
  const get = async (url) => {
    const response = await fetch(url, {headers: {"Authorization": `Bearer ${token}`, "x-goog-user-project": project}});
    return {status: response.status, body: await response.json().catch(() => ({}))};
  };
  const names = exportedFunctions(fs.readFileSync(path.join(__dirname, "..", "index.js"), "utf8"));
  let failures = 0;

  console.log(`Proyecto: ${project} · ${names.length} Functions en index.js\n`);
  console.log("Invocación en Cloud Run");
  for (const name of names) {
    const service = `https://run.googleapis.com/v2/projects/${project}/locations/${REGION}/services/${name.toLowerCase()}`;
    const policy = await get(`${service}:getIamPolicy`);
    if (policy.status !== 200) {
      failures += 1;
      console.log(`  ✗ ${name}: no se pudo leer (${policy.status}); ¿está desplegada?`);
      continue;
    }
    const isPublic = (policy.body.bindings || []).some((binding) =>
      binding.role === "roles/run.invoker" && binding.members.includes("allUsers"));
    const ok = isPublic === expectedPublic(name);
    if (!ok) failures += 1;
    console.log(`  ${ok ? "✓" : "✗"} ${name}: ${isPublic ? "pública" : "privada"}${ok ? "" : ` (debería ser ${expectedPublic(name) ? "pública" : "privada"})`}`);
  }

  console.log("\nTTL de retención");
  const database = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)`;
  for (const [group, field] of TTL_FIELDS) {
    const result = await get(`${database}/collectionGroups/${group}/fields/${field}`);
    const state = result.body.ttlConfig && result.body.ttlConfig.state;
    const ok = state === "ACTIVE" || state === "CREATING";
    if (!ok) failures += 1;
    console.log(`  ${ok ? "✓" : "✗"} ${group}.${field}: ${state || "sin TTL"}`);
  }
  const forbidden = await get(`${database}/collectionGroups/incidentes/fields/expiresAt`);
  if (forbidden.body.ttlConfig) {
    failures += 1;
    console.log("  ✗ incidentes.expiresAt tiene TTL: borraría las alertas a los 5 minutos");
  }

  console.log("\nRecuperación");
  const db = (await get(database)).body;
  const pitr = db.pointInTimeRecoveryEnablement === "POINT_IN_TIME_RECOVERY_ENABLED";
  const protection = db.deleteProtectionState === "DELETE_PROTECTION_ENABLED";
  const schedules = (await get(`${database}/backupSchedules`)).body.backupSchedules || [];
  const daily = schedules.some((schedule) => schedule.dailyRecurrence);
  for (const [ok, label] of [[pitr, "PITR (recuperación a un punto en el tiempo)"], [protection, "Protección contra borrado"], [daily, "Respaldo diario"]]) {
    if (!ok) failures += 1;
    console.log(`  ${ok ? "✓" : "✗"} ${label}`);
  }

  console.log(failures ? `\n${failures} problema(s). Revisa REVISION_MIGRACION_INACAP.md.` : "\nTodo coincide con lo esperado.");
  process.exitCode = failures ? 1 : 0;
}

if (require.main === module) {
  main().catch((error) => {
    console.error("No se completó la verificación:", error.message);
    process.exitCode = 1;
  });
}

module.exports = {PRIVATE_FUNCTIONS, TTL_FIELDS, exportedFunctions, expectedPublic};
