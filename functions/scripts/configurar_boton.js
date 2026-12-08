"use strict";

// Configura un botón físico de punta a punta desde la terminal:
//   1. eliges la sede y la sala (o creas la sala),
//   2. escribes el Wi-Fi del establecimiento,
//   3. el botón se registra con su propio secreto (Secret Manager),
//   4. se genera include/config.h y se carga el firmware al ESP32,
//   5. se espera la primera señal de vida del botón.
//
// Uso (desde la raíz del repositorio, con el ESP32 conectado por USB):
//   node functions/scripts/configurar_boton.js            (detecta el puerto)
//   node functions/scripts/configurar_boton.js --puerto=COM7
//
// El secreto nunca se muestra: va directo a Secret Manager y a config.h (ignorado por Git).

const fs = require("node:fs");
const path = require("node:path");
const {spawn} = require("node:child_process");
const {initializeApp, deleteApp} = require("firebase-admin/app");
const {getFirestore} = require("firebase-admin/firestore");
const {createPrompter} = require("./crear_primer_admin");
const {firebaseCliCredential} = require("./firebase_cli_credential");
const {AUTHORIZED_PROJECT_ID, assertProjectId} = require("./project_guard");

const FIRMWARE = path.resolve(__dirname, "..", "..", "firmware", "esp32_button");
const CONFIG = path.join(FIRMWARE, "include", "config.h");
const EXAMPLE = path.join(FIRMWARE, "include", "config.example.h");
const API_BASE = `https://southamerica-east1-${AUTHORIZED_PROJECT_ID}.cloudfunctions.net`;
const PROVIDER_SITE = "proveedor";

const negrita = (texto) => `\x1b[1m${texto}\x1b[0m`;
const rojo = (texto) => `\x1b[1;31m${texto}\x1b[0m`;
const verde = (texto) => `\x1b[1;32m${texto}\x1b[0m`;

// Las callables se ejecutan con su misma lógica (validación, auditoría, secreto), con una
// identidad de administrador de la sede elegida que firma como «terminal».
function asAdmin(siteId, data) {
  return {
    auth: {uid: "terminal-configurar-boton", token: {
      role: "admin", sedeId: siteId, active: true, email_verified: true, name: "Terminal (configurar botón)",
    }},
    data,
  };
}

function cString(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
}

function setDefine(source, name, value) {
  const pattern = new RegExp(`^#define ${name} "[^"\\n]*"`, "m");
  if (!pattern.test(source)) throw new Error(`config_sin_${name}`);
  return source.replace(pattern, () => `#define ${name} "${cString(value)}"`);
}

function writeConfig({ssid, password, deviceId, secret}) {
  const base = fs.existsSync(CONFIG) ? fs.readFileSync(CONFIG, "utf8") : fs.readFileSync(EXAMPLE, "utf8");
  if (base.includes("REEMPLAZAR_POR_CA_RAIZ_VIGENTE")) {
    throw new Error("falta_la_CA_raiz_en_config_h: copia la CA vigente en include/config.h (ver README.md)");
  }
  let next = base;
  next = setDefine(next, "WIFI_SSID", ssid);
  next = setDefine(next, "WIFI_PASSWORD", password);
  next = setDefine(next, "API_BASE", API_BASE);
  next = setDefine(next, "DEVICE_ID", deviceId);
  next = setDefine(next, "DEVICE_SECRET", secret);
  if (fs.existsSync(CONFIG)) fs.copyFileSync(CONFIG, `${CONFIG}.anterior`);
  fs.writeFileSync(CONFIG, next, "utf8");
}

async function choose(prompt, title, items, label, {allowNew = false} = {}) {
  console.log(`\n${negrita(title)}`);
  items.forEach((item, index) => console.log(`  ${index + 1}. ${label(item)}`));
  if (allowNew) console.log("  n. Crear una nueva");
  for (;;) {
    const answer = (await prompt.ask("Elige un número: ")).trim().toLowerCase();
    if (allowNew && answer === "n") return null;
    const index = Number(answer) - 1;
    if (Number.isInteger(index) && items[index]) return items[index];
    console.log("Opción no válida.");
  }
}

function runPlatformio(port) {
  const args = ["-m", "platformio", "run", "-t", "upload"];
  if (port) args.push("--upload-port", port);
  return new Promise((resolve, reject) => {
    const child = spawn("python", args, {cwd: FIRMWARE, stdio: ["ignore", "pipe", "pipe"], windowsHide: true});
    let warned = false;
    const relay = (chunk) => {
      const text = chunk.toString();
      process.stdout.write(text);
      if (!warned && /Connecting/i.test(text)) {
        warned = true;
        console.log(`\n${rojo(">>> AHORA: mantén apretado el botón BOOT del ESP32 hasta que empiece «Writing at…». Luego suéltalo. <<<")}\n`);
      }
    };
    child.stdout.on("data", relay);
    child.stderr.on("data", relay);
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`platformio_termino_con_codigo_${code}`))));
  });
}

async function waitForHeartbeat(db, deviceId, timeoutMs = 120_000) {
  const ref = db.collection("dispositivos").doc(deviceId);
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const snapshot = await ref.get();
    if (snapshot.get("lastSeenAt")) return true;
    process.stdout.write(".");
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  return false;
}

async function main(args = process.argv.slice(2)) {
  let port = null;
  for (const arg of args) {
    if (arg.startsWith("--puerto=")) port = arg.slice("--puerto=".length);
    else if (arg.startsWith("--project=")) assertProjectId(arg.slice("--project=".length));
    else throw new Error("argumentos_validos: --puerto=COMx");
  }
  console.log(negrita(`\nCENTINELA · Configurar un botón físico (${AUTHORIZED_PROJECT_ID})`));
  console.log("Conecta el ESP32 por USB antes de seguir.\n");
  const prompt = createPrompter();
  const app = initializeApp({projectId: AUTHORIZED_PROJECT_ID, credential: firebaseCliCredential(AUTHORIZED_PROJECT_ID)});
  // Se cargan después de inicializar Firebase: usan la app por defecto.
  const deviceAdmin = require("../src/device_admin");
  const siteAdmin = require("../src/sede_admin");
  const db = getFirestore(app);
  let password = "";
  try {
    const sites = (await db.collection("sedes").orderBy("nombre").get()).docs
        .filter((doc) => doc.id !== PROVIDER_SITE && doc.get("active") !== false)
        .map((doc) => ({id: doc.id, nombre: doc.get("nombre") || doc.id}));
    if (!sites.length) throw new Error("no_hay_sedes: crea primero la sede en el panel (Sedes del sistema)");
    const site = await choose(prompt, "Sede", sites, (s) => s.nombre);

    const rooms = (await db.collection("sedes").doc(site.id).collection("salas").get()).docs
        .filter((doc) => doc.get("active") !== false)
        .map((doc) => ({id: doc.id, nombre: doc.get("nombre") || doc.id}))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    let room = await choose(prompt, `Sala de «${site.nombre}»`, rooms, (r) => r.nombre, {allowNew: true});
    if (!room) {
      const nombre = (await prompt.ask("Nombre de la sala nueva: ")).trim();
      const created = await siteAdmin.saveRoom(asAdmin(site.id, {nombre}));
      room = {id: created.salaId, nombre};
      console.log(verde(`✓ Sala «${nombre}» creada.`));
    }

    const defaultName = `Botón ${room.nombre}`;
    const name = (await prompt.ask(`Nombre del botón [${defaultName}]: `)).trim() || defaultName;
    console.log(`\n${negrita("Wi-Fi del establecimiento")} (el ESP32 solo usa redes de 2,4 GHz)`);
    const ssid = (await prompt.ask("Nombre de la red (SSID): ")).trim();
    password = await prompt.ask("Clave del Wi-Fi (oculta): ", {secret: true});
    if (!ssid) throw new Error("ssid_vacio");

    console.log(`\nResumen: «${name}» en ${site.nombre} → ${room.nombre}, red «${ssid}».`);
    if ((await prompt.ask("¿Registrar el botón y cargar el firmware? (s/N): ")).trim().toLowerCase() !== "s") {
      throw new Error("cancelado");
    }

    const result = await deviceAdmin.provisionDevice(asAdmin(site.id, {nombre: name, salaId: room.id}));
    console.log(verde(`✓ Botón registrado: ${result.deviceId} (secreto guardado en Secret Manager).`));
    writeConfig({ssid, password, deviceId: result.deviceId, secret: result.secreto});
    password = "";
    console.log(verde("✓ include/config.h generado (el anterior quedó como config.h.anterior)."));

    console.log(`\n${negrita("Cargando el firmware…")} Cuando aparezca «Connecting…», mantén apretado BOOT.\n`);
    await runPlatformio(port);
    console.log(verde("\n✓ Firmware cargado."));

    console.log(`\n${negrita("Esperando la primera señal de vida del botón")} (hasta 2 minutos)`);
    if (await waitForHeartbeat(db, result.deviceId)) {
      console.log(verde(`\n✓ ¡Listo! «${name}» está en línea en ${site.nombre} → ${room.nombre}.`));
      console.log("Prueba: abre una ventana o un horario de simulacro y mantén el botón 2 segundos.");
    } else {
      console.log(rojo("\nEl botón aún no envía señal. Revisa el Wi-Fi (2,4 GHz y clave) y mira el monitor:"));
      console.log("  cd firmware/esp32_button && python -m platformio device monitor");
    }
  } finally {
    password = "";
    prompt.close();
    await deleteApp(app);
  }
}

if (require.main === module) {
  main().then(() => process.exit(0)).catch((error) => {
    console.error(rojo(`\nNo se completó: ${error.message || error.code}`));
    process.exit(1);
  });
}

module.exports = {setDefine, cString};
