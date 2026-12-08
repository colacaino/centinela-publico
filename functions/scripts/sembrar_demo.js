"use strict";

// Sede de demostración con dos meses de simulacros ficticios, para mostrar indicadores,
// informes, clasificación por IA y propuesta del próximo simulacro con datos llenos, sin tocar
// los datos reales. Todo es inventado: personas, salas y textos. Se identifica con
// `demo: true` y se puede borrar con --borrar.
//
// Uso en la nube (solo centinela-inacap):
//   node scripts/sembrar_demo.js --project=centinela-inacap --confirm=centinela-inacap --claves=<archivo fuera del repo>
// Uso con emuladores (proyecto demo-*): node scripts/sembrar_demo.js --emulador --claves=<archivo>
// Borrar: agrega --borrar.

const crypto = require("node:crypto");
const fs = require("node:fs");
const {initializeApp} = require("firebase-admin/app");
const {getAuth} = require("firebase-admin/auth");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {normalizeConfig} = require("../src/config");

const SITE = "sede-demo";
const SITE_NAME = "Liceo Demostración Centinela";
const DAY = 86_400_000;
const RETENTION_DAYS = 365;

const ROOMS = [
  ["demo-101", "Sala 101", "Primer piso", "Pabellón A"],
  ["demo-102", "Sala 102", "Primer piso", "Pabellón A"],
  ["demo-103", "Sala 103", "Primer piso", "Pabellón A"],
  ["demo-104", "Sala 104", "Primer piso", "Pabellón A"],
  ["demo-201", "Sala 201", "Segundo piso", "Pabellón A"],
  ["demo-202", "Sala 202", "Segundo piso", "Pabellón A"],
  ["demo-203", "Sala 203", "Segundo piso", "Pabellón A"],
  ["demo-204", "Sala 204", "Segundo piso", "Pabellón A"],
  ["demo-lab", "Laboratorio de ciencias", "Primer piso", "Pabellón B"],
  ["demo-bib", "Biblioteca", "Primer piso", "Pabellón B"],
  ["demo-comp", "Sala de computación", "Segundo piso", "Pabellón B"],
  ["demo-gim", "Gimnasio", null, "Patio central"],
];

const USERS = [
  {uid: "demo-admin", email: "admin@demo.centinela.invalid", nombre: "Administración Demo", role: "admin"},
  {uid: "demo-direccion", email: "direccion@demo.centinela.invalid", nombre: "Dirección Demo", role: "direccion"},
  {uid: "demo-inspector", email: "inspectoria@demo.centinela.invalid", nombre: "Inspectoría Demo", role: "inspector"},
  {uid: "demo-convivencia", email: "convivencia@demo.centinela.invalid", nombre: "Convivencia Demo", role: "convivencia"},
  {uid: "demo-docente", email: "docente@demo.centinela.invalid", nombre: "Docente Demo", role: "docente"},
];

// Nombres ficticios para quienes envían y atienden en el historial.
const EMITTERS = ["Paula Méndez", "Jorge Salinas", "Camila Torres", "Felipe Araya", "Daniela Rivas", "Tomás Pizarro", "Valentina Soto", "Andrés Fuentes"];
const RESPONDERS = [["Rodrigo Vega", "inspector"], ["Carolina Muñoz", "inspector"], ["Marcela Rojas", "convivencia"], ["Ignacio Herrera", "direccion"]];

// Textos de cierre por tipo de situación. Describen situaciones simuladas, sin nombres.
const CLOSINGS = {
  salud: [
    "Estudiante con mareo, se llevó a enfermería y se avisó al apoderado",
    "Simulación de desmayo: se atendió en la sala y se llamó a enfermería",
    "Estudiante con crisis de pánico, se acompañó fuera de la sala hasta que se calmó",
    "Golpe en la rodilla durante educación física, se aplicó hielo",
  ],
  conducta: [
    "Discusión fuerte entre dos estudiantes, se separaron y conversó convivencia",
    "Pelea simulada en la sala, inspectoría contuvo la situación",
    "Estudiante desregulado, se acompañó a convivencia escolar",
  ],
  seguridad: [
    "Persona ajena al establecimiento en el pasillo, portería la acompañó a la salida",
    "Simulación de persona extraña, se cerró la puerta de la sala según protocolo",
  ],
  infraestructura: [
    "Olor a humo en el laboratorio, se cortó el gas y se ventiló la sala",
    "Enchufe con chispas, se cortó la luz del sector y se avisó a mantención",
  ],
};
const FALSE_ALARMS = [
  "Se apretó el botón sin querer al limpiar el escritorio",
  "El botón quedó bajo una mochila y se activó por error",
  "Error al probar el botón, no había nada que atender",
];

const DRILLS = [
  {id: "demo-sim-1", daysAgo: 68, descripcion: "Evacuación por sismo", nivel: "3", tipo: "seguridad", alerts: 9, medianSec: 92, expired: 1, falseAlarms: 0, surveys: 14, supo: 3.1},
  {id: "demo-sim-2", daysAgo: 56, descripcion: "Emergencia de salud en sala", nivel: "2", tipo: "salud", alerts: 10, medianSec: 78, expired: 1, falseAlarms: 1, surveys: 16, supo: 3.4},
  {id: "demo-sim-3", daysAgo: 44, descripcion: "Conflicto entre estudiantes", nivel: "2", tipo: "conducta", alerts: 11, medianSec: 64, expired: 0, falseAlarms: 1, surveys: 17, supo: 3.7},
  {id: "demo-sim-4", daysAgo: 31, descripcion: "Persona extraña en el patio", nivel: "3", tipo: "seguridad", alerts: 8, medianSec: 55, expired: 0, falseAlarms: 1, surveys: 15, supo: 3.9, salas: 8},
  {id: "demo-sim-5", daysAgo: 17, descripcion: "Humo en el laboratorio", nivel: "3", tipo: "infraestructura", alerts: 9, medianSec: 47, expired: 0, falseAlarms: 1, surveys: 18, supo: 4.1, salas: 9},
  {id: "demo-sim-6", daysAgo: 4, descripcion: "Emergencia de salud en recreo", nivel: "2", tipo: "salud", alerts: 10, medianSec: 38, expired: 0, falseAlarms: 0, surveys: 19, supo: 4.3, salas: 10},
];

const COMMENTS = [
  "Tenía el teléfono en silencio y no escuché la alarma",
  "La alarma sonó fuerte y se entendía qué sala era",
  "No supe si era nivel urgente o crítico",
  "El botón de la sala 203 está muy cerca del borde del escritorio",
  "Llegué rápido porque estaba en el pasillo",
  "Me costó encontrar la sala porque no conocía el pabellón B",
  "Sería bueno repasar qué hacer después de llegar",
  "Todo funcionó bien esta vez",
  "La notificación llegó con unos segundos de atraso",
  "Bien que diga quién va en camino, así no fuimos dos",
];

// Generador pseudoaleatorio con semilla: los datos son iguales en cada ejecución.
function generator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const pick = (random, list) => list[Math.floor(random() * list.length)];

// Hora de Chile (UTC-3 en primavera) de un día del pasado, a las 10:00.
function drillStart(now, daysAgo) {
  const day = new Date(now - daysAgo * DAY);
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 13, 0, 0);
}

function buildDrill(drill, now, config) {
  const random = generator(drill.daysAgo * 7919);
  const start = drillStart(now, drill.daysAgo);
  const end = start + 45 * 60_000;
  const retention = Timestamp.fromMillis(start + RETENTION_DAYS * DAY);
  const participants = drill.salas ? ROOMS.slice(0, drill.salas).map(([id]) => id) : [];
  // En los simulacros planificados, dos salas participantes no envían alertas.
  const silent = new Set(participants.slice(-2));
  const emitting = (participants.length ? participants.filter((id) => !silent.has(id)) : ROOMS.map(([id]) => id));
  const window = {
    sedeId: SITE, descripcion: drill.descripcion, estado: "CERRADA",
    inicio: Timestamp.fromMillis(start), fin: Timestamp.fromMillis(end),
    abiertaAt: Timestamp.fromMillis(start), cerradaAt: Timestamp.fromMillis(end),
    abiertaPor: "demo-direccion", cerradaPor: "demo-direccion",
    nivelEsperado: drill.nivel,
    participantes: {roles: [], salaIds: participants},
    retentionDeleteAt: retention, demo: true,
  };

  const incidents = [];
  for (let index = 0; index < drill.alerts; index += 1) {
    const isFalse = index < drill.falseAlarms;
    const isExpired = !isFalse && index === drill.falseAlarms && drill.expired > 0;
    // Las falsas alarmas se concentran en la Sala 203 (el botón está mal ubicado).
    const roomId = isFalse ? (index === 0 ? "demo-203" : pick(random, ["demo-203", "demo-104"])) : emitting[index % emitting.length];
    const room = ROOMS.find(([id]) => id === roomId);
    const created = start + (3 + index * 3.6 + random() * 2) * 60_000;
    const level = isFalse ? "1" : (random() < 0.6 ? drill.nivel : pick(random, ["1", "2", "3"]));
    const fromButton = isFalse || random() < 0.3;
    const id = `${drill.id}-a${String(index + 1).padStart(2, "0")}`;
    const base = {
      schemaVersion: 2, nivel: level, nivelEfectivo: level, etiqueta: {"1": "Apoyo", "2": "Urgente", "3": "Crítico"}[level],
      sedeId: SITE, salaId: roomId, salaNombreSnapshot: room[1],
      origen: fromButton ? "dispositivo" : "app",
      emisorUid: fromButton ? null : `demo-emisor-${index % EMITTERS.length}`,
      nombreEmisorSnapshot: fromButton ? `Botón ${room[1]}` : EMITTERS[index % EMITTERS.length],
      dispositivoId: fromButton ? `demo-boton-${roomId}` : null,
      simulacro: true, ventanaId: drill.id,
      createdAt: Timestamp.fromMillis(created),
      expiresAt: Timestamp.fromMillis(created + config.vencimientoSeg * 1000),
      retentionDeleteAt: retention,
      escaladoAt: null, acknowledgedAt: null, acknowledgedBy: null, acknowledgedByName: null, acknowledgedByRole: null,
      resolvedAt: null, resolvedBy: null, resolutionReason: null, cancelledAt: null, cancelledBy: null, cancellationReason: null,
      fanoutStatus: "DONE", fanoutAttempts: 1, deliveredCount: 3 + Math.floor(random() * 3), failedCount: 0,
      demo: true,
    };
    const events = [
      {tipo: "CREATED", at: created, origen: base.origen},
      {tipo: "NOTIFIED", at: created + 2000, entregados: base.deliveredCount},
    ];
    let incident;
    if (isFalse) {
      const cancelled = created + (20 + random() * 30) * 1000;
      const reason = FALSE_ALARMS[index % FALSE_ALARMS.length];
      incident = {...base, estado: "CANCELLED", cancelledAt: Timestamp.fromMillis(cancelled), cancelledBy: "demo-admin", cancellationReason: reason, updatedAt: Timestamp.fromMillis(cancelled)};
      events.push({tipo: "CANCELLED", at: cancelled, actorRole: "admin", reason});
    } else if (isExpired) {
      const escalated = created + config.escalamientoSeg * 1000;
      const nextLevel = String(Math.min(3, Number(level) + 1));
      incident = {...base, estado: "EXPIRED", nivelEfectivo: nextLevel, escaladoAt: Timestamp.fromMillis(escalated), updatedAt: base.expiresAt};
      events.push({tipo: "ESCALATED", at: escalated, nivelAnterior: level, nivelEfectivo: nextLevel});
      events.push({tipo: "EXPIRED", at: base.expiresAt.toMillis()});
    } else {
      // Tiempo hasta que alguien va: alrededor de la mediana del simulacro.
      const seconds = Math.max(12, Math.round(drill.medianSec * (0.55 + random() * 0.9)));
      const acknowledged = created + seconds * 1000;
      const [responder, role] = pick(random, RESPONDERS);
      const resolved = acknowledged + (3 + random() * 6) * 60_000;
      const type = random() < 0.7 ? drill.tipo : pick(random, Object.keys(CLOSINGS));
      const reason = pick(random, CLOSINGS[type]);
      const escalatedAt = seconds > config.escalamientoSeg ? created + config.escalamientoSeg * 1000 : null;
      const effective = escalatedAt ? String(Math.min(3, Number(level) + 1)) : level;
      incident = {
        ...base, estado: "RESOLVED", nivelEfectivo: effective,
        escaladoAt: escalatedAt ? Timestamp.fromMillis(escalatedAt) : null,
        acknowledgedAt: Timestamp.fromMillis(acknowledged), acknowledgedBy: `demo-${role}-${responder.split(" ")[0].toLowerCase()}`,
        acknowledgedByName: responder, acknowledgedByRole: role,
        resolvedAt: Timestamp.fromMillis(resolved), resolvedBy: `demo-${role}`, resolutionReason: reason,
        updatedAt: Timestamp.fromMillis(resolved),
      };
      if (escalatedAt) events.push({tipo: "ESCALATED", at: escalatedAt, nivelAnterior: level, nivelEfectivo: effective});
      events.push({tipo: "ACKNOWLEDGED", at: acknowledged, actorRole: role});
      events.push({tipo: "RESOLVED", at: resolved, actorRole: role, reason});
    }
    incidents.push({id, incident, events});
  }

  const surveys = [];
  for (let index = 0; index < drill.surveys; index += 1) {
    const supo = Math.max(1, Math.min(5, Math.round(drill.supo + (random() - 0.5) * 2.2)));
    const alarmRoll = random();
    const late = drill.daysAgo > 40 ? 0.25 : 0.1;
    surveys.push({
      id: `${drill.id}_demo_${String(index + 1).padStart(2, "0")}`,
      data: {
        sedeId: SITE, ventanaId: drill.id, rol: pick(random, ["docente", "docente", "docente", "inspector", "convivencia"]),
        supoQueHacer: supo,
        alarmaATiempo: alarmRoll < late / 2 ? "no_recibi" : alarmRoll < late ? "tarde" : alarmRoll < 0.9 ? "si" : "no_aplica",
        comentario: random() < 0.45 ? pick(random, COMMENTS) : "",
        respondidaAt: Timestamp.fromMillis(end + (1 + random() * 40) * 3_600_000),
        retentionDeleteAt: retention, demo: true,
      },
    });
  }
  return {window, incidents, surveys};
}

function readArgs(argv) {
  return new Map(argv.map((arg) => {
    const [key, ...value] = arg.replace(/^--/, "").split("=");
    return [key, value.length ? value.join("=") : true];
  }));
}

function strongPassword() {
  // 20 caracteres con mayúsculas, minúsculas y dígitos garantizados.
  const body = crypto.randomBytes(15).toString("base64url").replace(/[-_]/g, "x");
  return `Cn${body}7q`;
}

async function writeAll(db, operations) {
  for (let index = 0; index < operations.length; index += 400) {
    const batch = db.batch();
    operations.slice(index, index + 400).forEach((operation) => operation(batch));
    await batch.commit();
  }
}

async function seed({db, auth, now, passwordFile}) {
  const config = {...normalizeConfig(null), retencionDias: RETENTION_DAYS};
  const operations = [];
  const nowTs = Timestamp.fromMillis(now);
  operations.push((batch) => batch.set(db.collection("sedes").doc(SITE), {sedeId: SITE, nombre: SITE_NAME, active: true, schemaVersion: 2, updatedAt: nowTs, demo: true}));
  operations.push((batch) => batch.set(db.collection("configuracion").doc(SITE), {...config, sedeId: SITE, updatedAt: nowTs, demo: true}));
  for (const [id, nombre, piso, edificio] of ROOMS) {
    operations.push((batch) => batch.set(db.collection("sedes").doc(SITE).collection("salas").doc(id), {nombre, piso, edificio, active: true, schemaVersion: 2, updatedAt: nowTs, demo: true}));
  }
  let incidentCount = 0;
  let surveyCount = 0;
  for (const drill of DRILLS) {
    const built = buildDrill(drill, now, config);
    operations.push((batch) => batch.set(db.collection("ventanasSimulacro").doc(drill.id), built.window));
    for (const {id, incident, events} of built.incidents) {
      const ref = db.collection("incidentes").doc(id);
      operations.push((batch) => batch.set(ref, incident));
      events.forEach((event, index) => {
        const {at, ...rest} = event;
        operations.push((batch) => batch.set(ref.collection("eventos").doc(`e${index}`), {
          origen: "sistema", ...rest, at: Timestamp.fromMillis(at), retentionDeleteAt: incident.retentionDeleteAt,
        }));
      });
      incidentCount += 1;
    }
    for (const survey of built.surveys) {
      operations.push((batch) => batch.set(db.collection("encuestasSimulacro").doc(survey.id), survey.data));
      surveyCount += 1;
    }
  }
  await writeAll(db, operations);

  const password = strongPassword();
  for (const user of USERS) {
    const properties = {email: user.email, password, displayName: user.nombre, disabled: false, emailVerified: true};
    try {
      await auth.updateUser(user.uid, properties);
    } catch (error) {
      if (error.code !== "auth/user-not-found") throw error;
      await auth.createUser({uid: user.uid, ...properties});
    }
    await auth.setCustomUserClaims(user.uid, {role: user.role, sedeId: SITE, active: true, mustChangePassword: false});
    await db.collection("usuarios").doc(user.uid).set({
      email: user.email, nombre: user.nombre, role: user.role, sedeId: SITE, active: true,
      schemaVersion: 2, mustChangePassword: false, createdAt: nowTs, demo: true,
    });
  }
  // La contraseña va a un archivo local fuera del repositorio; nunca a la consola.
  fs.writeFileSync(passwordFile, [
    `Sede de demostración: ${SITE_NAME} (${SITE})`,
    `Contraseña común de las cuentas demo: ${password}`,
    "",
    ...USERS.map((user) => `${user.role.padEnd(12)} ${user.email}`),
    "",
  ].join("\n"), {encoding: "utf8", mode: 0o600});
  return {sede: SITE, salas: ROOMS.length, simulacros: DRILLS.length, alertas: incidentCount, encuestas: surveyCount, cuentas: USERS.length};
}

// Borra todo lo marcado como demo de la sede de demostración, incluidas las cuentas.
async function erase({db, auth}) {
  const refs = [];
  const incidents = await db.collection("incidentes").where("sedeId", "==", SITE).get();
  for (const document of incidents.docs) {
    (await document.ref.collection("eventos").get()).docs.forEach((event) => refs.push(event.ref));
    refs.push(document.ref);
  }
  for (const name of ["ventanasSimulacro", "encuestasSimulacro", "informesSimulacro"]) {
    (await db.collection(name).where("sedeId", "==", SITE).get()).docs.forEach((document) => refs.push(document.ref));
  }
  (await db.collection("sedes").doc(SITE).collection("salas").get()).docs.forEach((document) => refs.push(document.ref));
  refs.push(db.collection("sedes").doc(SITE), db.collection("configuracion").doc(SITE));
  USERS.forEach((user) => refs.push(db.collection("usuarios").doc(user.uid)));
  await writeAll(db, refs.map((ref) => (batch) => batch.delete(ref)));
  await auth.deleteUsers(USERS.map((user) => user.uid));
  return {borrados: refs.length, cuentas: USERS.length};
}

async function main() {
  const args = readArgs(process.argv.slice(2));
  let projectId;
  if (args.get("emulador")) {
    projectId = process.env.GCLOUD_PROJECT || "demo-centinela";
    if (!projectId.startsWith("demo-") || !process.env.FIRESTORE_EMULATOR_HOST) {
      throw new Error("--emulador exige FIRESTORE_EMULATOR_HOST y un proyecto demo-*.");
    }
    initializeApp({projectId});
  } else {
    const {assertProjectId, AUTHORIZED_PROJECT_ID} = require("./project_guard");
    projectId = assertProjectId(String(args.get("project") || ""));
    if (args.get("confirm") !== AUTHORIZED_PROJECT_ID) {
      throw new Error(`Uso: node scripts/sembrar_demo.js --project=${AUTHORIZED_PROJECT_ID} --confirm=${AUTHORIZED_PROJECT_ID} --claves=<archivo>`);
    }
    const {firebaseCliCredential} = require("./firebase_cli_credential");
    initializeApp({credential: firebaseCliCredential(projectId), projectId});
  }
  const db = getFirestore();
  const auth = getAuth();
  if (args.get("borrar")) {
    console.log(JSON.stringify({projectId, ...(await erase({db, auth}))}, null, 2));
    return;
  }
  const passwordFile = String(args.get("claves") || "");
  if (!passwordFile) throw new Error("Indica --claves=<archivo> fuera del repositorio para guardar la contraseña de las cuentas demo.");
  console.log(JSON.stringify({projectId, ...(await seed({db, auth, now: Date.now(), passwordFile})), claves: passwordFile}, null, 2));
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {buildDrill, DRILLS, ROOMS, USERS, SITE, seed, erase};
