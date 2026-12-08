"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {getAuth} = require("firebase-admin/auth");
const {getFirestore} = require("firebase-admin/firestore");
const users = require("../src/users");
const sedeAdmin = require("../src/sede_admin");
const {setupApp, request, seedSite, seedUser} = require("./helpers/backend");

setupApp(test);

const SITE = "site-users";
const adminRequest = (data) => request("admin-users", "admin", SITE, data);
let counter = 0;

async function newUser(role = "inspector") {
  counter += 1;
  const created = await users.createUser(adminRequest({
    nombre: "Usuario Prueba",
    email: `users-${Date.now()}-${counter}@example.com`,
    temporaryPassword: "Temporary1234",
    role,
  }));
  return created.uid;
}

async function auditEntries(action, targetId) {
  const entries = await getFirestore().collection("auditoriaAdmin")
      .where("sedeId", "==", SITE)
      .where("accion", "==", action)
      .where("objetivoId", "==", targetId)
      .get();
  return entries.size;
}

test.before(async () => {
  await seedSite(SITE);
});

test("HU-02, HU-21: crea claims, exige cambiar la clave y audita", async () => {
  const uid = await newUser("convivencia");
  const authUser = await getAuth().getUser(uid);
  assert.equal(authUser.customClaims.role, "convivencia");
  assert.equal(authUser.customClaims.sedeId, SITE);
  assert.equal(authUser.customClaims.mustChangePassword, true);
  assert.equal(await auditEntries("USUARIO_CREADO", uid), 1);
  await users.changeInitialPassword(request(uid, "convivencia", SITE, {newPassword: "ChangedSecure456"}, {mustChangePassword: true}));
  assert.equal((await getAuth().getUser(uid)).customClaims.mustChangePassword, false);
  assert.equal((await getFirestore().collection("usuarios").doc(uid).get()).data().mustChangePassword, false);
});

test("HU-21: sin clave temporal es una invitación, sin cambio obligatorio y con clave desconocida", async () => {
  const email = `invitado-${Date.now()}@example.com`;
  const created = await users.createUser(adminRequest({nombre: "Invitado Prueba", email, role: "inspector"}));
  assert.equal(created.invitacion, true);
  assert.equal(created.email, email);
  const authUser = await getAuth().getUser(created.uid);
  assert.equal(authUser.customClaims.mustChangePassword, false);
  assert.equal(authUser.emailVerified, false);
  const profile = (await getFirestore().collection("usuarios").doc(created.uid).get()).data();
  assert.equal(profile.invitacion, true);
  assert.equal(profile.mustChangePassword, false);
  assert.equal(await auditEntries("USUARIO_CREADO", created.uid), 1);
  const generated = users.invitationPassword();
  assert.ok(generated.length >= 40 && generated !== users.invitationPassword());
  assert.doesNotThrow(() => users.password(generated));
});

test("R-2: desactivar deja todas las instalaciones inactivas y sin token", async () => {
  const uid = await newUser();
  const profile = getFirestore().collection("usuarios").doc(uid);
  await profile.collection("instalaciones").doc("phone-1").set({uid, sedeId: SITE, role: "inspector", active: true, fcmToken: "t1"});
  await profile.collection("instalaciones").doc("phone-2").set({uid, sedeId: SITE, role: "inspector", active: true, fcmToken: "t2"});
  await users.setUserActive(adminRequest({uid, active: false}));
  assert.equal((await getAuth().getUser(uid)).disabled, true);
  const installations = await profile.collection("instalaciones").get();
  assert.equal(installations.size, 2);
  installations.forEach((installation) => {
    assert.equal(installation.data().active, false);
    assert.equal(installation.data().fcmToken, null);
  });
  assert.equal(await auditEntries("USUARIO_DESACTIVADO", uid), 1);
});

test("R-2: cambiar el rol actualiza instalaciones.role", async () => {
  const uid = await newUser();
  const profile = getFirestore().collection("usuarios").doc(uid);
  await profile.collection("instalaciones").doc("phone-1").set({uid, sedeId: SITE, role: "inspector", active: true, fcmToken: "t3"});
  await users.updateUser(adminRequest({uid, nombre: "Nuevo Nombre", role: "direccion"}));
  assert.equal((await profile.collection("instalaciones").doc("phone-1").get()).data().role, "direccion");
  assert.equal((await getAuth().getUser(uid)).customClaims.role, "direccion");
  assert.equal(await auditEntries("USUARIO_EDITADO", uid), 1);
});

test("J4: solo el sistema edita una cuenta teamAdmin, y al editarla conserva el claim", async () => {
  const uid = await newUser();
  const current = (await getAuth().getUser(uid)).customClaims;
  await getAuth().setCustomUserClaims(uid, {...current, teamAdmin: true});
  await assert.rejects(users.updateUser(adminRequest({uid, nombre: "Equipo", role: "inspector"})), (error) => error.code === "permission-denied");
  const system = {...adminRequest({uid, nombre: "Equipo", role: "inspector"})};
  system.auth = {...system.auth, token: {...system.auth.token, teamAdmin: true}};
  await users.updateUser(system);
  assert.equal((await getAuth().getUser(uid)).customClaims.teamAdmin, true);
});

test("eliminar borra Auth, perfil e instalaciones, y queda auditado", async () => {
  const uid = await newUser();
  await getFirestore().collection("usuarios").doc(uid).collection("instalaciones").doc("phone-1").set({uid, active: true});
  await users.deleteUser(adminRequest({uid, confirmUid: uid}));
  await assert.rejects(getAuth().getUser(uid), (error) => error.code === "auth/user-not-found");
  assert.equal((await getFirestore().collection("usuarios").doc(uid).get()).exists, false);
  assert.equal(await auditEntries("USUARIO_ELIMINADO", uid), 1);
});

test("R-12: si falla eliminar en Auth, se restauran perfil, instalaciones y estado", async (t) => {
  const uid = await newUser();
  const profile = getFirestore().collection("usuarios").doc(uid);
  await profile.collection("instalaciones").doc("phone-1").set({uid, active: true, fcmToken: "t4"});
  t.mock.method(getAuth(), "deleteUser", async () => {
    throw Object.assign(new Error("falla simulada"), {code: "auth/internal-error"});
  });
  await assert.rejects(users.deleteUser(adminRequest({uid, confirmUid: uid})), (error) => error.code === "internal");
  t.mock.restoreAll();
  assert.equal((await getAuth().getUser(uid)).disabled, false);
  assert.equal((await profile.get()).data().role, "inspector");
  assert.equal((await profile.collection("instalaciones").doc("phone-1").get()).data().fcmToken, "t4");
  assert.equal(await auditEntries("USUARIO_ELIMINADO", uid), 0);
});

test("HU-10: el admin crea y edita salas con piso y edificio, y queda auditado", async () => {
  const {salaId} = await sedeAdmin.saveRoom(adminRequest({nombre: "Laboratorio", piso: "2", edificio: "Norte"}));
  const ref = getFirestore().collection("sedes").doc(SITE).collection("salas").doc(salaId);
  assert.equal((await ref.get()).data().edificio, "Norte");
  await sedeAdmin.saveRoom(adminRequest({salaId, nombre: "Laboratorio 2", active: false}));
  const stored = (await ref.get()).data();
  assert.equal(stored.nombre, "Laboratorio 2");
  assert.equal(stored.active, false);
  assert.equal(await auditEntries("SALA_CREADA", salaId), 1);
  assert.equal(await auditEntries("SALA_EDITADA", salaId), 1);
  await assert.rejects(
      sedeAdmin.saveRoom(adminRequest({salaId: "no-existe", nombre: "X"})),
      (error) => error.code === "not-found",
  );
});

test("HU-10: solo el admin de la sede administra salas y configuración", async () => {
  for (const role of ["docente", "inspector", "convivencia", "direccion"]) {
    await assert.rejects(
        sedeAdmin.saveRoom(request("not-admin", role, SITE, {nombre: "X"})),
        (error) => error.code === "permission-denied",
    );
    await assert.rejects(
        sedeAdmin.updateConfiguration(request("not-admin", role, SITE, {retencionDias: 10})),
        (error) => error.code === "permission-denied",
    );
  }
});

test("HU-10: edita matriz, plazos y responsables con validación", async () => {
  await seedUser("contraparte-a", "direccion", SITE);
  await seedUser("otra-sede", "direccion", "site-users-other");
  const updated = await sedeAdmin.updateConfiguration(adminRequest({
    matriz: {"1": ["convivencia"], "2": ["convivencia"], "3": ["convivencia", "direccion"]},
    escalamientoSeg: 60,
    vencimientoSeg: 240,
    retencionDias: 30,
    contraparteUids: ["contraparte-a"],
  }));
  assert.deepEqual(updated.matriz["1"], ["convivencia"]);
  const stored = (await getFirestore().collection("configuracion").doc(SITE).get()).data();
  assert.equal(stored.vencimientoSeg, 240);
  assert.deepEqual(stored.contraparteUids, ["contraparte-a"]);
  assert.equal(await auditEntries("CONFIGURACION_EDITADA", SITE), 1);
  const rejected = [
    {matriz: {"1": ["admin"], "2": ["inspector"], "3": ["inspector"]}},
    {matriz: {"1": [], "2": ["inspector"], "3": ["inspector"]}},
    {escalamientoSeg: 400, vencimientoSeg: 300},
    {retencionDias: 0},
    {contraparteUids: ["otra-sede"]},
    {piseUids: ["no-existe"]},
  ];
  for (const data of rejected) {
    await assert.rejects(sedeAdmin.updateConfiguration(adminRequest(data)), (error) => error.code === "invalid-argument");
  }
});

test("HU-02: el panel reenvía una clave temporal, que obliga a cambiarla", async () => {
  const uid = await newUser("inspector");
  await users.changeInitialPassword(request(uid, "inspector", SITE, {newPassword: "ChangedSecure456"}, {mustChangePassword: true}));
  const result = await users.resetTemporaryPassword(adminRequest({uid, temporaryPassword: "Temporal98765X"}));
  assert.equal(result.mustChangePassword, true);
  assert.equal((await getAuth().getUser(uid)).customClaims.mustChangePassword, true);
  assert.equal((await getFirestore().collection("usuarios").doc(uid).get()).data().mustChangePassword, true);
  assert.equal(await auditEntries("USUARIO_CLAVE_RESTABLECIDA", uid), 1);
  await assert.rejects(users.resetTemporaryPassword(adminRequest({uid, temporaryPassword: "corta"})), (error) => error.code === "invalid-argument");
  await assert.rejects(users.resetTemporaryPassword(adminRequest({uid: "admin-users", temporaryPassword: "Temporal98765X"})), (error) => error.code === "failed-precondition");
  await assert.rejects(
      users.resetTemporaryPassword(request("docente-x", "docente", SITE, {uid, temporaryPassword: "Temporal98765X"})),
      (error) => error.code === "permission-denied",
  );
});

test("HU-10: el admin edita el nombre de su sede y queda auditado", async () => {
  await sedeAdmin.saveSite(adminRequest({nombre: "Liceo Piloto", direccion: "Santiago"}));
  const site = (await getFirestore().collection("sedes").doc(SITE).get()).data();
  assert.equal(site.nombre, "Liceo Piloto");
  assert.equal(site.direccion, "Santiago");
  assert.equal(await auditEntries("SEDE_EDITADA", SITE), 1);
  await assert.rejects(sedeAdmin.saveSite(adminRequest({nombre: ""})), (error) => error.code === "invalid-argument");
});
