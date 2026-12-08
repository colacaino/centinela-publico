"use strict";

const readline = require("node:readline/promises");
const {Writable} = require("node:stream");
const {initializeApp, applicationDefault, deleteApp} = require("firebase-admin/app");
const {getAuth} = require("firebase-admin/auth");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {firebaseCliCredential} = require("./firebase_cli_credential");
const {AUTHORIZED_PROJECT_ID, assertProjectId} = require("./project_guard");
const {DEFAULT_CONFIG} = require("../src/constants");
const {safeId, email: validEmail, requiredString} = require("../src/validation");

function createPrompter(input = process.stdin, output = process.stdout) {
  if (!input.isTTY || !output.isTTY) throw new Error("interactive_terminal_required");
  let muted = false;
  const quietOutput = new Writable({
    write(chunk, encoding, done) {
      if (!muted) output.write(chunk, encoding);
      done();
    },
  });
  const terminal = readline.createInterface({input, output: quietOutput, terminal: true, historySize: 0});
  const controller = new AbortController();
  terminal.on("SIGINT", () => controller.abort());
  return {
    async ask(prompt, {secret = false} = {}) {
      if (!secret) return terminal.question(prompt, {signal: controller.signal});
      output.write(prompt);
      muted = true;
      try {
        return await terminal.question("", {signal: controller.signal});
      } finally {
        muted = false;
        output.write("\n");
      }
    },
    close() { terminal.close(); },
  };
}

function validateInput({email, password, siteId, name, siteName}) {
  if (typeof password !== "string" || password.length < 16 || password.length > 128) {
    throw new Error("password_length_16_to_128_required");
  }
  return {
    email: validEmail(email), password,
    siteId: safeId(siteId, "sedeId"),
    name: requiredString(name, "nombre", 120),
    siteName: requiredString(siteName, "nombreSede", 120),
  };
}

// No recibe credenciales por argumentos ni las persiste fuera de Authentication.
// La cuenta se habilita al final, después de guardar claims y perfil.
async function createFirstAdmin({auth, db, teamAdmin = false, ...input}) {
  const {email, password, siteId, name, siteName} = validateInput(input);
  const adminQuery = db.collection("usuarios").where("role", "==", "admin").limit(1);
  if (!(await adminQuery.get()).empty) throw new Error("admin_already_exists");
  let created = null;
  try {
    created = await auth.createUser({email, password, displayName: name, disabled: true});
    const claims = {
      role: "admin", sedeId: siteId, active: true, mustChangePassword: false,
      ...(teamAdmin ? {teamAdmin: true} : {}),
    };
    await auth.setCustomUserClaims(created.uid, claims);
    const siteRef = db.collection("sedes").doc(siteId);
    const configRef = db.collection("configuracion").doc(siteId);
    await db.runTransaction(async (transaction) => {
      const [admins, site, config] = await Promise.all([
        transaction.get(adminQuery), transaction.get(siteRef), transaction.get(configRef),
      ]);
      if (!admins.empty) throw new Error("admin_already_exists");
      const now = Timestamp.now();
      transaction.create(db.collection("usuarios").doc(created.uid), {
        ...claims, email, nombre: name, schemaVersion: 2, updatedAt: now, bootstrappedAt: now,
      });
      if (!site.exists) transaction.create(siteRef, {sedeId: siteId, nombre: siteName, active: true, createdAt: now, updatedAt: now});
      if (!config.exists) transaction.create(configRef, {...DEFAULT_CONFIG, sedeId: siteId, updatedAt: now});
    });
    await auth.updateUser(created.uid, {disabled: false});
    return {uid: created.uid};
  } catch (error) {
    // Nunca borrar usuarios ni reemplazar cuentas existentes para resolver un fallo.
    if (created) error.pendingUid = created.uid;
    throw error;
  }
}

async function main(args = process.argv.slice(2)) {
  let useAdc = false;
  for (const arg of args) {
    if (arg === "--adc") useAdc = true;
    else if (arg.startsWith("--project=")) assertProjectId(arg.slice("--project=".length));
    else throw new Error("only_project_and_adc_arguments_allowed");
  }
  assertProjectId(AUTHORIZED_PROJECT_ID);
  if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error("disable_emulator_variables_before_bootstrap");
  }
  if (useAdc && process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    throw new Error("use_user_adc_without_service_account_key_file");
  }
  console.log(`Proyecto activo y destino: ${AUTHORIZED_PROJECT_ID}`);
  const prompt = createPrompter();
  let app;
  let password = "";
  let repeated = "";
  try {
    if (await prompt.ask("Escribe centinela-inacap para crear el primer admin: ") !== AUTHORIZED_PROJECT_ID) {
      throw new Error("bootstrap_cancelled");
    }
    const siteId = await prompt.ask("ID de la sede: ");
    const siteName = await prompt.ask("Nombre de la sede: ");
    const name = await prompt.ask("Nombre del administrador: ");
    const email = await prompt.ask("Correo del administrador: ");
    password = await prompt.ask("Contraseña (16 a 128 caracteres, oculta): ", {secret: true});
    repeated = await prompt.ask("Repite la contraseña (oculta): ", {secret: true});
    if (password !== repeated) throw new Error("password_confirmation_mismatch");
    const teamAdmin = (await prompt.ask("¿Habilitar administración del equipo del proyecto? (s/N): ")).trim().toLowerCase() === "s";
    const input = validateInput({email, password, siteId, name, siteName});
    app = initializeApp({projectId: AUTHORIZED_PROJECT_ID, credential: useAdc ? applicationDefault() : firebaseCliCredential(AUTHORIZED_PROJECT_ID)});
    const result = await createFirstAdmin({auth: getAuth(app), db: getFirestore(app), ...input, teamAdmin});
    console.log(`Administrador creado: ${result.uid}. Inicia sesión en el panel para obtener sus claims.`);
  } finally {
    password = "";
    repeated = "";
    prompt.close();
    if (app) await deleteApp(app);
  }
}

if (require.main === module) {
  main().catch((error) => {
    const code = error.code || (/^[a-z_0-9]+$/.test(error.message || "") ? error.message : "unknown");
    console.error("No se completó la creación del admin. Código:", code);
    if (error.pendingUid) console.error(`Revisa en Authentication la cuenta ${error.pendingUid} antes de reintentar; no se borró automáticamente.`);
    process.exitCode = 1;
  });
}

module.exports = {createPrompter, createFirstAdmin, main};
