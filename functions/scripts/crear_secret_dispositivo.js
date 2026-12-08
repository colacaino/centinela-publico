"use strict";

const {SecretManagerServiceClient} = require("@google-cloud/secret-manager");
const {createPrompter} = require("./crear_primer_admin");
const {firebaseCliCredential, enableSecretManagerApi} = require("./firebase_cli_credential");
const {AUTHORIZED_PROJECT_ID, assertProjectId} = require("./project_guard");
const {safeId} = require("../src/validation");
const {secretIdFor, MIN_SECRET_LENGTH} = require("../src/secrets");

async function createSecret({projectId, deviceId, value, repeated, client}) {
  assertProjectId(projectId);
  const id = safeId(deviceId, "deviceId");
  if (typeof value !== "string" || value.length < MIN_SECRET_LENGTH || value.length > 4096 ||
      value !== value.trim() || /[\r\n]/.test(value)) throw new Error("invalid_hmac_length_or_whitespace");
  if (value !== repeated) throw new Error("hmac_confirmation_mismatch");
  const [secret] = await client.createSecret({
    parent: `projects/${AUTHORIZED_PROJECT_ID}`,
    secretId: secretIdFor(id),
    secret: {replication: {automatic: {}}, labels: {app: "centinela", dispositivo: id.toLowerCase()}},
  });
  try {
    await client.addSecretVersion({parent: secret.name, payload: {data: Buffer.from(value, "utf8")}});
  } catch (error) {
    error.pendingSecret = secret.name;
    throw error;
  }
  return secret.name;
}

async function main(args = process.argv.slice(2)) {
  let deviceId;
  let enableApi = false;
  for (const arg of args) {
    if (arg === "--enable-api") enableApi = true;
    else if (arg.startsWith("--device-id=")) deviceId = safeId(arg.slice("--device-id=".length), "deviceId");
    else if (arg.startsWith("--project=")) assertProjectId(arg.slice("--project=".length));
    else throw new Error("only_device_id_and_project_arguments_allowed");
  }
  console.log(`Proyecto activo y destino: ${AUTHORIZED_PROJECT_ID}`);
  const prompt = createPrompter();
  let client;
  let value = "";
  let repeated = "";
  try {
    deviceId = deviceId || safeId(await prompt.ask("ID del dispositivo: "), "deviceId");
    console.log(`Nombre del secret: ${secretIdFor(deviceId)}`);
    console.log("Provisión manual: no crea el documento del botón. No usar si vas a crear ese mismo botón desde Provisionar en el panel.");
    if (enableApi) console.log("También se habilitará la API de Secret Manager si falta.");
    if (await prompt.ask("Para crear este secret, escribe centinela-inacap: ") !== AUTHORIZED_PROJECT_ID) {
      throw new Error("secret_creation_cancelled");
    }
    if (enableApi) await enableSecretManagerApi(AUTHORIZED_PROJECT_ID);
    value = await prompt.ask("HMAC (oculto, mínimo 32 caracteres): ", {secret: true});
    repeated = await prompt.ask("Repite el HMAC (oculto): ", {secret: true});
    // Usa la sesión OAuth de la CLI; no lee la key antigua ni crea una key nueva.
    firebaseCliCredential(AUTHORIZED_PROJECT_ID);
    client = new SecretManagerServiceClient({projectId: AUTHORIZED_PROJECT_ID});
    const name = await createSecret({projectId: AUTHORIZED_PROJECT_ID, deviceId, value, repeated, client});
    console.log(`Secret creado: ${name}. No se imprimió su valor.`);
  } finally {
    value = "";
    repeated = "";
    prompt.close();
    if (client) await client.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    const code = error.code || (/^[a-z_0-9]+$/.test(error.message || "") ? error.message : "unknown");
    console.error("No se completó la creación del secret. Código:", code);
    if (error.pendingSecret) console.error(`Contenedor creado sin versión confirmada: ${error.pendingSecret}. Revisarlo en consola; no se eliminó ni sobrescribió.`);
    process.exitCode = 1;
  });
}

module.exports = {createSecret, main};
