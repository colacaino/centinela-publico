"use strict";

const test = require("node:test");
const {assertFails, assertSucceeds} = require("@firebase/rules-unit-testing");
const {doc, getDoc, setDoc, collection, getDocs, query, where} = require("firebase/firestore");
const {rulesEnvironment} = require("./helpers/rules_env");

let environment;
const MATRIX = {"1": ["inspector"], "2": ["inspector", "convivencia"], "3": ["inspector", "convivencia", "direccion"]};

test.before(async () => {
  environment = await rulesEnvironment();
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "configuracion/site-a"), {sedeId: "site-a", matriz: MATRIX, contraparteUids: ["u-contraparte"]});
    await setDoc(doc(db, "configuracion/site-b"), {sedeId: "site-b", matriz: MATRIX});
    await setDoc(doc(db, "usuarios/u-docente"), {nombre: "Docente", role: "docente", sedeId: "site-a", active: true});
    await setDoc(doc(db, "usuarios/u-admin-b"), {nombre: "Admin B", role: "admin", sedeId: "site-b", active: true});
    await setDoc(doc(db, "usuarios/u-inspector"), {nombre: "Inspector", role: "inspector", sedeId: "site-a", active: true});
    await setDoc(doc(db, "usuarios/u-temporal"), {nombre: "Temporal", role: "inspector", sedeId: "site-a", active: true});
    await setDoc(doc(db, "usuarios/u-docente/instalaciones/install-a"), {uid: "u-docente", sedeId: "site-a", active: true});
    await setDoc(doc(db, "sedes/site-a"), {nombre: "Sede A", sedeId: "site-a"});
    await setDoc(doc(db, "sedes/site-a/salas/room-1"), {nombre: "Sala 1", active: true});
    const incident = (nivel, sedeId, emisorUid) => ({nivel, nivelEfectivo: nivel, sedeId, emisorUid, estado: "NOTIFIED"});
    await setDoc(doc(db, "incidentes/inc-level-1"), incident("1", "site-a", "u-docente"));
    await setDoc(doc(db, "incidentes/inc-level-2"), incident("2", "site-a", "someone"));
    await setDoc(doc(db, "incidentes/inc-level-3"), incident("3", "site-a", "someone"));
    await setDoc(doc(db, "incidentes/inc-escalated"), {...incident("1", "site-a", "someone"), nivelEfectivo: "2"});
    await setDoc(doc(db, "incidentes/inc-site-b"), incident("3", "site-b", "someone"));
    await setDoc(doc(db, "incidentes/inc-level-1/eventos/ev-1"), {tipo: "CREATED"});
    await setDoc(doc(db, "auditoriaAdmin/entry-a"), {sedeId: "site-a", accion: "SALA_CREADA"});
    await setDoc(doc(db, "intentosNoEntregados/int-a"), {sedeId: "site-a", tipo: "INTENTO_NO_ENTREGADO"});
    await setDoc(doc(db, "ventanasSimulacro/v-a"), {sedeId: "site-a", estado: "ABIERTA"});
    await setDoc(doc(db, "horariosSimulacro/h-a"), {sedeId: "site-a", estado: "ACTIVO"});
    await setDoc(doc(db, "horariosSimulacro/h-b"), {sedeId: "site-b", estado: "ACTIVO"});
    await setDoc(doc(db, "alertas/legacy"), {sede: "site-a", nivel: "3"});
    await setDoc(doc(db, "dispositivos/d1"), {sedeId: "site-a", salaId: "room-1", estado: "activo", secretId: "s"});
    await setDoc(doc(db, "dispositivos/d1/eventos/e1"), {sedeId: "site-a", tipo: "PULSACION_REPETIDA"});
    await setDoc(doc(db, "dispositivos/d1/nonces/n1"), {usedAt: 1});
    await setDoc(doc(db, "dispositivos/d-b"), {sedeId: "site-b", estado: "activo"});
  });
});

test.after(async () => {
  await environment.cleanup();
});

function authenticated(uid, role, siteId = "site-a", extra = {}) {
  return environment.authenticatedContext(uid, {role, sedeId: siteId, active: true, email_verified: true, ...extra}).firestore();
}

test("la matriz de configuracion decide quién lee cada nivel", async () => {
  const inspector = authenticated("u-inspector", "inspector");
  const convivencia = authenticated("u-conv", "convivencia");
  const direccion = authenticated("u-dir", "direccion");
  await assertSucceeds(getDoc(doc(inspector, "incidentes/inc-level-1")));
  await assertSucceeds(getDoc(doc(convivencia, "incidentes/inc-level-2")));
  await assertSucceeds(getDoc(doc(direccion, "incidentes/inc-level-3")));
});

test("la consulta por nivel efectivo funciona para los receptores", async () => {
  const convivencia = authenticated("u-conv", "convivencia");
  await assertSucceeds(getDocs(query(
      collection(convivencia, "incidentes"),
      where("sedeId", "==", "site-a"),
      where("nivelEfectivo", "in", ["2", "3"]),
  )));
});

test("quien entra por escalamiento lee según el nivel efectivo", async () => {
  const convivencia = authenticated("u-conv", "convivencia");
  await assertSucceeds(getDoc(doc(convivencia, "incidentes/inc-escalated")));
});

test("el emisor lee su incidente y sus eventos", async () => {
  const docente = authenticated("u-docente", "docente");
  await assertSucceeds(getDoc(doc(docente, "incidentes/inc-level-1")));
  await assertSucceeds(getDocs(collection(docente, "incidentes/inc-level-1/eventos")));
  await assertSucceeds(getDocs(query(
      collection(docente, "incidentes"),
      where("sedeId", "==", "site-a"),
      where("emisorUid", "==", "u-docente"),
  )));
});

test("el admin consulta todos los incidentes de su sede", async () => {
  const admin = authenticated("u-admin", "admin");
  await assertSucceeds(getDoc(doc(admin, "incidentes/inc-level-3")));
  await assertSucceeds(getDocs(query(collection(admin, "incidentes"), where("sedeId", "==", "site-a"))));
  await assertSucceeds(getDoc(doc(admin, "auditoriaAdmin/entry-a")));
});

test("un usuario lee lo propio y un admin lista solo su sede", async () => {
  const docente = authenticated("u-docente", "docente");
  const adminB = authenticated("u-admin-b", "admin", "site-b");
  await assertSucceeds(getDoc(doc(docente, "usuarios/u-docente")));
  await assertSucceeds(getDoc(doc(docente, "usuarios/u-docente/instalaciones/install-a")));
  await assertSucceeds(getDocs(query(collection(adminB, "usuarios"), where("sedeId", "==", "site-b"))));
  await assertSucceeds(getDoc(doc(docente, "sedes/site-a/salas/room-1")));
  await assertSucceeds(getDoc(doc(docente, "configuracion/site-a")));
});

test("HU-33: la contraparte y el admin de la sede ven los intentos no entregados", async () => {
  const contraparte = authenticated("u-contraparte", "direccion");
  await assertSucceeds(getDoc(doc(contraparte, "intentosNoEntregados/int-a")));
  await assertSucceeds(getDocs(query(collection(contraparte, "intentosNoEntregados"), where("sedeId", "==", "site-a"))));
  await assertSucceeds(getDoc(doc(authenticated("u-admin", "admin"), "intentosNoEntregados/int-a")));
});

test("HU-28: el admin y la contraparte de la sede ven los botones y sus eventos", async () => {
  const admin = authenticated("u-admin", "admin");
  const contraparte = authenticated("u-contraparte", "direccion");
  await assertSucceeds(getDoc(doc(admin, "dispositivos/d1")));
  await assertSucceeds(getDocs(query(collection(admin, "dispositivos"), where("sedeId", "==", "site-a"))));
  await assertSucceeds(getDocs(query(collection(admin, "dispositivos/d1/eventos"), where("sedeId", "==", "site-a"))));
  await assertSucceeds(getDoc(doc(contraparte, "dispositivos/d1")));
  await assertFails(getDoc(doc(admin, "dispositivos/d1/nonces/n1")));
});

test("HU-36: todos los usuarios de la sede ven la ventana", async () => {
  const docente = authenticated("u-docente", "docente");
  await assertSucceeds(getDoc(doc(docente, "ventanasSimulacro/v-a")));
  await assertSucceeds(getDocs(query(
      collection(docente, "ventanasSimulacro"),
      where("sedeId", "==", "site-a"),
      where("estado", "==", "ABIERTA"),
  )));
});

test("Horarios: la sede ve sus horarios, no los de otra, y ningún cliente los escribe", async () => {
  const docente = authenticated("u-docente", "docente");
  const admin = authenticated("u-admin", "admin");
  await assertSucceeds(getDoc(doc(docente, "horariosSimulacro/h-a")));
  await assertSucceeds(getDocs(query(collection(admin, "horariosSimulacro"), where("sedeId", "==", "site-a"))));
  await assertFails(getDoc(doc(admin, "horariosSimulacro/h-b")));
  await assertFails(setDoc(doc(admin, "horariosSimulacro/nuevo"), {sedeId: "site-a", estado: "ACTIVO"}));
});

test("CP-17: con clave temporal solo se lee el perfil propio", async () => {
  const temporal = authenticated("u-temporal", "inspector", "site-a", {mustChangePassword: true});
  await assertSucceeds(getDoc(doc(temporal, "usuarios/u-temporal")));
});

test("HU-21: sin correo verificado solo se lee el perfil propio", async () => {
  const pending = authenticated("u-pendiente", "inspector", "site-a", {email_verified: false});
  await assertSucceeds(getDoc(doc(pending, "usuarios/u-pendiente")));
});

// KPI-05: cada caso negativo es una prueba con nombre propio.
const inactive = () => environment.authenticatedContext("u-inspector", {role: "inspector", sedeId: "site-a", active: false}).firestore();
const anonymous = () => environment.unauthenticatedContext().firestore();
const temporal = () => authenticated("u-temporal", "inspector", "site-a", {mustChangePassword: true});
const unverified = () => authenticated("u-pendiente", "inspector", "site-a", {email_verified: false});
const docente = () => authenticated("u-docente", "docente");
const inspector = () => authenticated("u-inspector", "inspector");
const convivencia = () => authenticated("u-conv", "convivencia");
const direccion = () => authenticated("u-dir", "direccion");
const admin = () => authenticated("u-admin", "admin");
const adminB = () => authenticated("u-admin-b", "admin", "site-b");
const inspectorB = () => authenticated("u-insp-b", "inspector", "site-b");
const noRole = () => authenticated("u-x", "externo");
const noSite = () => environment.authenticatedContext("u-y", {role: "admin", active: true, email_verified: true}).firestore();

const read = (path) => (db) => getDoc(doc(db, path));
const list = (name, ...filters) => (db) => getDocs(query(collection(db, name), ...filters));
const write = (path, data = {x: 1}) => (db) => setDoc(doc(db, path), data);
const SITE_A = where("sedeId", "==", "site-a");

const NEGATIVE_CASES = [
  ["anónimo lee incidente", anonymous, read("incidentes/inc-level-1")],
  ["anónimo lee perfil", anonymous, read("usuarios/u-docente")],
  ["anónimo lee sala", anonymous, read("sedes/site-a/salas/room-1")],
  ["anónimo lee configuración", anonymous, read("configuracion/site-a")],
  ["inactivo lee incidente", inactive, read("incidentes/inc-level-1")],
  ["inactivo lee su perfil", inactive, read("usuarios/u-inspector")],
  ["inactivo lee sala", inactive, read("sedes/site-a/salas/room-1")],
  ["rol desconocido lee incidente", noRole, read("incidentes/inc-level-1")],
  ["cuenta sin sede lee incidente", noSite, read("incidentes/inc-level-1")],
  ["clave temporal lee incidente (CP-17)", temporal, read("incidentes/inc-level-1")],
  ["clave temporal lista incidentes (CP-17)", temporal, list("incidentes", SITE_A, where("nivelEfectivo", "==", "1"))],
  ["clave temporal lee sala (CP-17)", temporal, read("sedes/site-a/salas/room-1")],
  ["clave temporal lee configuración (CP-17)", temporal, read("configuracion/site-a")],
  ["clave temporal lee su instalación (CP-17)", temporal, read("usuarios/u-temporal/instalaciones/any")],
  ["correo sin verificar lee incidente (HU-21)", unverified, read("incidentes/inc-level-1")],
  ["correo sin verificar lee sala (HU-21)", unverified, read("sedes/site-a/salas/room-1")],
  ["correo sin verificar lee configuración (HU-21)", unverified, read("configuracion/site-a")],
  ["docente lee incidente ajeno", docente, read("incidentes/inc-level-2")],
  ["docente lista toda la sede", docente, list("incidentes", SITE_A)],
  ["docente lee eventos ajenos", docente, read("incidentes/inc-level-2/eventos/ev-1")],
  ["convivencia lee nivel 1 sin escalar (CP-06)", convivencia, read("incidentes/inc-level-1")],
  ["convivencia consulta nivel 1", convivencia, list("incidentes", SITE_A, where("nivelEfectivo", "==", "1"))],
  ["dirección lee nivel 1 (CP-06)", direccion, read("incidentes/inc-level-1")],
  ["dirección lee nivel 2 (CP-06)", direccion, read("incidentes/inc-level-2")],
  ["dirección lee nivel 1 escalado a 2", direccion, read("incidentes/inc-escalated")],
  ["inspector lee otra sede (CP-03)", inspector, read("incidentes/inc-site-b")],
  ["inspector de otra sede lee incidente", inspectorB, read("incidentes/inc-level-1")],
  ["admin lee otra sede", admin, read("incidentes/inc-site-b")],
  ["admin de otra sede lista la sede", adminB, list("incidentes", SITE_A)],
  ["admin de otra sede lee perfil", adminB, read("usuarios/u-docente")],
  ["admin de otra sede lee sala", adminB, read("sedes/site-a/salas/room-1")],
  ["admin de otra sede lee configuración", adminB, read("configuracion/site-a")],
  ["admin de otra sede lee auditoría", adminB, read("auditoriaAdmin/entry-a")],
  ["inspector lee auditoría", inspector, read("auditoriaAdmin/entry-a")],
  ["usuario lee perfil ajeno", docente, read("usuarios/u-inspector")],
  ["usuario lee instalación ajena", inspector, read("usuarios/u-docente/instalaciones/install-a")],
  ["admin lee instalación ajena", admin, read("usuarios/u-docente/instalaciones/install-a")],
  ["usuario lista las sedes", docente, list("sedes")],
  ["admin de otra sede lee un botón (HU-28)", adminB, read("dispositivos/d1")],
  ["admin de otra sede lee eventos del botón", adminB, read("dispositivos/d1/eventos/e1")],
  ["docente lee un botón", docente, read("dispositivos/d1")],
  ["inspector lista los botones", inspector, list("dispositivos", SITE_A)],
  ["admin escribe un botón directo", admin, write("dispositivos/d1", {estado: "activo"})],
  ["admin crea un botón directo", admin, write("dispositivos/attack", {sedeId: "site-a"})],
  ["admin escribe un evento del botón", admin, write("dispositivos/d1/eventos/attack", {sedeId: "site-a"})],
  ["admin lee nonces", admin, read("dispositivos/d1/nonces/n1")],
  ["admin lee límites", admin, read("limites/usuario_u-docente")],
  ["admin lee despachos", admin, read("despachosNotificacion/inc-level-1")],
  ["admin lee colección legada", admin, read("alertas/legacy")],
  ["admin lee colección desconocida", admin, read("otra/doc")],
  ["docente lee intentos (HU-33)", docente, read("intentosNoEntregados/int-a")],
  ["inspector lista intentos (HU-33)", inspector, list("intentosNoEntregados", SITE_A)],
  ["admin de otra sede lee intentos (HU-33)", adminB, read("intentosNoEntregados/int-a")],
  ["usuario crea un intento directo (HU-33)", docente, write("intentosNoEntregados/attack", {sedeId: "site-a"})],
  ["usuario de otra sede lee la ventana (HU-36)", inspectorB, read("ventanasSimulacro/v-a")],
  ["clave temporal lee la ventana (CP-17)", temporal, read("ventanasSimulacro/v-a")],
  ["admin abre una ventana directo (HU-36)", admin, write("ventanasSimulacro/attack", {sedeId: "site-a", estado: "ABIERTA"})],
  ["dirección modifica una ventana directo (HU-36)", direccion, write("ventanasSimulacro/v-a", {estado: "CERRADA"})],
  ["admin crea incidente", admin, write("incidentes/attack", {nivel: "3", sedeId: "site-a"})],
  ["emisor modifica su incidente", docente, write("incidentes/inc-level-1", {estado: "RESOLVED"})],
  ["inspector escribe un ACK directo", inspector, write("incidentes/inc-level-1", {acknowledgedBy: "u-inspector"})],
  ["admin escribe evento", admin, write("incidentes/inc-level-1/eventos/attack")],
  ["admin escribe la matriz", admin, write("configuracion/site-a", {matriz: {}})],
  ["admin crea sala directo", admin, write("sedes/site-a/salas/attack", {nombre: "X"})],
  ["admin escribe perfil", admin, write("usuarios/u-docente", {role: "admin"})],
  ["usuario se cambia el rol", docente, write("usuarios/u-docente", {role: "admin"})],
  ["usuario escribe su instalación", docente, write("usuarios/u-docente/instalaciones/install-a", {active: true})],
  ["admin escribe auditoría", admin, write("auditoriaAdmin/attack", {sedeId: "site-a"})],
  ["admin escribe colección legada", admin, write("alertas/attack", {nivel: "3"})],
];

for (const [name, context, operation] of NEGATIVE_CASES) {
  test(`KPI-05 niega: ${name}`, async () => {
    await assertFails(operation(context()));
  });
}
