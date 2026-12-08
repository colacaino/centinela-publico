"use strict";

const {AUTHORIZED_PROJECT_ID} = require("./project_guard");
const FIRST_BATCH = Object.freeze(["notificarIncidenteV2", "provisionarDispositivo", "salud", "crearUsuarioV2", "guardarSala"]);
// 33 del piloto + indicadoresSede (HU-14) + encuestaSimulacro e informeSimulacro (HU-26, HU-15)
// + clasificarIncidente y proponerSimulacro (IA con propósito, ADR-036)
// + 3 de horarios de simulacro y 3 del super admin del proveedor.
const EXPECTED_FUNCTIONS = 44;
const CRITICAL = Object.freeze(["alertaDesdeDispositivoV2", "notificarIncidenteV2", "crearUsuarioV2", "provisionarDispositivo"]);

// Solo inspecciona el manifiesto local; no llama Firebase CLI ni servicios remotos.
function getPlan(functions = require("../index")) {
  const endpoints = Object.entries(functions).filter(([, fn]) => fn.__endpoint);
  if (endpoints.length !== EXPECTED_FUNCTIONS) throw new Error(`Se esperaban exactamente ${EXPECTED_FUNCTIONS} Functions.`);
  let maxInstances = 0;
  for (const [name, fn] of endpoints) {
    const e = fn.__endpoint;
    if (e.minInstances !== 0 || e.maxInstances !== (CRITICAL.includes(name) ? 3 : 2) ||
        e.cpu !== "gcf_gen1" || e.availableMemoryMb !== 256 || e.concurrency !== 1 ||
        e.region?.length !== 1 || e.region[0] !== "southamerica-east1") {
      throw new Error(`Configuración de recursos insegura: ${name}`);
    }
    maxInstances += e.maxInstances;
  }
  if (FIRST_BATCH.some(name => !functions[name]?.__endpoint)) throw new Error("Faltan Functions del primer lote.");
  const groups = [[...FIRST_BATCH]];
  const remaining = endpoints.map(([name]) => name).filter(name => !FIRST_BATCH.includes(name)).sort();
  for (let i = 0; i < remaining.length; i += 5) groups.push(remaining.slice(i, i + 5));
  return {
    project: AUTHORIZED_PROJECT_ID, region: "southamerica-east1", functionCount: endpoints.length,
    minInstances: 0, maxInstancesTotal: maxInstances,
    // Redondeo conservador a mCPU: 1/6 CPU con 256MiB => 167 mCPU por instancia.
    maxCpuMilliConservative: maxInstances * 167,
    waitBetweenBatchesSeconds: 90,
    batches: groups.map((names, i) => ({batch: i + 1, functions: names, only: names.map(name => `functions:${name}`).join(",")})),
  };
}

if (require.main === module) {
  const batchArg = process.argv[2];
  const plan = getPlan();
  if (batchArg) {
    if (!/^--batch=[1-9]$/.test(batchArg)) throw new Error("Uso: node scripts/deploy_plan.js [--batch=1..9]");
    console.log(JSON.stringify(plan.batches[Number(batchArg.split("=")[1]) - 1]));
  } else console.log(JSON.stringify(plan, null, 2));
}

module.exports = {getPlan, EXPECTED_FUNCTIONS};
