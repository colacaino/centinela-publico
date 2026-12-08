"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {getFirestore} = require("firebase-admin/firestore");
const {getAuth} = require("firebase-admin/auth");
const incidents = require("../src/incidents");
const ventanas = require("../src/ventanas");
const horarios = require("../src/horarios");
const proveedor = require("../src/proveedor");
const {setupApp, request, seedSite} = require("./helpers/backend");

setupApp(test);

const SITE = "site-schedules";
const OTHER = "site-schedules-other";
const admin = (data, site = SITE) => request("admin-schedules", "admin", site, data);
const teacher = (n) => request(`teacher-schedules-${n}`, "docente", SITE, {nivel: "2", salaId: "room-1", idempotencyKey: `request-schedules-${n}-0000`});
const pad = (n) => String(n).padStart(2, "0");

// Un horario que cubre «ahora» en hora de Chile, todos los días.
function coveringNow(extra = {}) {
  const now = horarios.localParts(Date.now());
  const from = `${pad(Math.max(0, now.hour - 1))}:00`;
  const to = now.hour >= 22 ? "23:59" : `${pad(now.hour + 2)}:00`;
  return {descripcion: "Jornada de prueba", dias: [1, 2, 3, 4, 5, 6, 7], desde: from, hasta: to, ...extra};
}

async function windowsOf(scheduleId) {
  const snapshot = await getFirestore().collection("ventanasSimulacro").where("horarioId", "==", scheduleId).get();
  return snapshot.docs.map((document) => ({id: document.id, ...document.data()}));
}

test.before(async () => {
  await seedSite(SITE, {}, {ventanaAbierta: false});
  await seedSite(OTHER, {}, {ventanaAbierta: false});
});

test("Horarios: crear un horario abre la ventana de hoy y permite emitir", async () => {
  const saved = await horarios.saveSchedule(admin(coveringNow()));
  const windows = await windowsOf(saved.horarioId);
  const today = windows.find((w) => w.inicio.toMillis() <= Date.now() && Date.now() < w.fin.toMillis());
  assert.ok(today, "debe existir la ventana de hoy");
  assert.equal(today.estado, "ABIERTA");
  const created = await incidents.createIncident(teacher(1));
  const stored = (await getFirestore().collection("incidentes").doc(created.incidentId).get()).data();
  assert.equal(stored.ventanaId, today.id);
  // Repetir la generación no duplica ventanas.
  await horarios.materializeSchedules(getFirestore(), Date.now(), {siteId: SITE});
  assert.equal((await windowsOf(saved.horarioId)).length, windows.length);
  // Una ventana abierta a mano choca con la del horario en curso.
  await assert.rejects(ventanas.openWindow(admin({finMillis: Date.now() + 3_600_000, descripcion: "Manual"})),
      (error) => error.details.motivo === "VENTANA_YA_ABIERTA");

  // Pausar cierra la ventana en curso y borra las futuras.
  await horarios.setScheduleState(admin({horarioId: saved.horarioId, pausar: true}));
  const paused = await windowsOf(saved.horarioId);
  assert.ok(paused.every((w) => w.estado === "CERRADA"));
  await assert.rejects(incidents.createIncident(teacher(2)), (error) => error.details.motivo === "FUERA_DE_VENTANA");
  // Reanudar no reabre la ventana de hoy (ya se cerró), pero sí genera las siguientes.
  const resumed = await horarios.setScheduleState(admin({horarioId: saved.horarioId, pausar: false}));
  assert.equal(resumed.estado, "ACTIVO");
  await horarios.deleteSchedule(admin({horarioId: saved.horarioId}));
  assert.equal((await getFirestore().collection("horariosSimulacro").doc(saved.horarioId).get()).exists, false);
});

test("Horarios: validación, roles y aislamiento por sede", async () => {
  await assert.rejects(horarios.saveSchedule(admin(coveringNow({dias: []}))), (e) => e.code === "invalid-argument");
  await assert.rejects(horarios.saveSchedule(request("t", "docente", SITE, coveringNow())), (e) => e.code === "permission-denied");
  const saved = await horarios.saveSchedule(admin(coveringNow({vigenteDesde: "2030-01-01"})));
  assert.equal(saved.ventanasCreadas, 0, "un horario que aún no está vigente no abre ventanas");
  await assert.rejects(horarios.setScheduleState(admin({horarioId: saved.horarioId, pausar: true}, OTHER)), (e) => e.code === "not-found");
  await horarios.deleteSchedule(admin({horarioId: saved.horarioId}));
});

test("Super admin: crea una sede con su administrador; un admin común no puede", async () => {
  const team = request("team-admin", "admin", SITE, {
    nombre: "Escuela de Prueba", direccion: "Curicó", admin: {nombre: "Admin Escuela", email: "admin.escuela@example.com"},
  }, {teamAdmin: true});
  const created = await proveedor.createSite(team);
  assert.match(created.sedeId, /^escuela-de-prueba-/);
  const user = await getAuth().getUser(created.admin.uid);
  assert.equal(user.customClaims.role, "admin");
  assert.equal(user.customClaims.sedeId, created.sedeId);
  const config = await getFirestore().collection("configuracion").doc(created.sedeId).get();
  assert.equal(config.exists, true);
  const listed = await proveedor.listSites(request("team-admin", "admin", SITE, {}, {teamAdmin: true}));
  const site = listed.sedes.find((s) => s.sedeId === created.sedeId);
  assert.equal(site.usuarios, 1);
  assert.equal(site.admins[0].email, "admin.escuela@example.com");
  assert.deepEqual(site.roles, {admin: 1});
  assert.equal(site.personas[0].role, "admin");
  assert.deepEqual(site.listaBotones, []);
  await assert.rejects(proveedor.createSite(admin({nombre: "X", admin: {nombre: "Y", email: "y@example.com"}})),
      (e) => e.code === "permission-denied");
  await assert.rejects(proveedor.listSites(admin({})), (e) => e.code === "permission-denied");
  // La sede del proveedor no aparece como establecimiento ni recibe administradores de sede.
  await getFirestore().collection("sedes").doc("proveedor").set({nombre: "CENTINELA · Proveedor", active: true});
  const again = await proveedor.listSites(request("team-admin", "admin", SITE, {}, {teamAdmin: true}));
  assert.equal(again.sedes.some((s) => s.sedeId === "proveedor"), false);
  await assert.rejects(proveedor.createSiteAdmin(request("team-admin", "admin", SITE, {
    sedeId: "proveedor", nombre: "X", email: "x.prov@example.com",
  }, {teamAdmin: true})), (e) => e.code === "invalid-argument");
  await getFirestore().collection("sedes").doc("proveedor").delete();
  // Un correo repetido no deja una sede sin administrador.
  const before = (await getFirestore().collection("sedes").count().get()).data().count;
  await assert.rejects(proveedor.createSite(request("team-admin", "admin", SITE, {
    nombre: "Otra", admin: {nombre: "Repetido", email: "admin.escuela@example.com"},
  }, {teamAdmin: true})));
  assert.equal((await getFirestore().collection("sedes").count().get()).data().count, before);
});

test("Proveedor: un admin de sede no puede desactivar, editar ni borrar la cuenta del sistema", async () => {
  const users = require("../src/users");
  const site = "site-system-account";
  await seedSite(site, {}, {ventanaAbierta: false});
  const system = await getAuth().createUser({email: "sistema@example.com", password: "Clave-segura-123456"});
  await getAuth().setCustomUserClaims(system.uid, {role: "admin", sedeId: site, active: true, teamAdmin: true});
  await getFirestore().collection("usuarios").doc(system.uid).set({nombre: "Sistema", role: "admin", sedeId: site, active: true, teamAdmin: true});
  const otherAdmin = (data) => request("otro-admin", "admin", site, data);
  const denied = (e) => e.code === "permission-denied";
  await assert.rejects(users.setUserActive(otherAdmin({uid: system.uid, active: false})), denied);
  await assert.rejects(users.updateUser(otherAdmin({uid: system.uid, nombre: "X", role: "docente"})), denied);
  await assert.rejects(users.deleteUser(otherAdmin({uid: system.uid, confirmUid: system.uid})), denied);
  assert.equal((await getAuth().getUser(system.uid)).disabled, false);
  // La sede del proveedor no crea personas desde «Usuarios».
  await assert.rejects(users.createUser(request("prov", "admin", "proveedor", {nombre: "Y", email: "y2@example.com", role: "admin"}, {teamAdmin: true})), denied);
});
