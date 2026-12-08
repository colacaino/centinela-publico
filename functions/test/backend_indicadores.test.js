"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {siteIndicators} = require("../src/indicadores");
const {setupApp, request, seedSite} = require("./helpers/backend");

setupApp(test);

const SITE = "site-indicadores";
const OTHER = "site-indicadores-otra";
const now = Date.now();
const period = {desdeMillis: now - 7 * 86_400_000, hastaMillis: now + 60_000};

test.before(async () => {
  await seedSite(SITE);
  await seedSite(OTHER);
  const db = getFirestore();
  const write = (id, site, nivel, ackSeconds) => db.collection("incidentes").doc(id).set({
    sedeId: site, nivel, nivelEfectivo: nivel, estado: ackSeconds === null ? "EXPIRED" : "RESOLVED", origen: "app",
    salaNombreSnapshot: "Sala 101", nombreEmisorSnapshot: "Ana Rojas", emisorUid: "docente-1",
    createdAt: Timestamp.fromMillis(now - 3_600_000),
    acknowledgedAt: ackSeconds === null ? null : Timestamp.fromMillis(now - 3_600_000 + ackSeconds * 1000),
    acknowledgedByName: "Pedro Soto", escaladoAt: null,
  });
  await Promise.all([
    write("ind-1", SITE, "1", 30),
    write("ind-2", SITE, "3", 120),
    write("ind-3", SITE, "2", null),
    write("ind-otra", OTHER, "3", 10),
  ]);
});

test("HU-14: dirección ve los indicadores de todos los niveles de su sede", async () => {
  const result = await siteIndicators(request("dir-ind", "direccion", SITE, period));
  assert.equal(result.total, 3, "no incluye la otra sede");
  assert.deepEqual(result.porNivel, {"1": 1, "2": 1, "3": 1});
  assert.equal(result.atencion.medianaSeg, 75);
  assert.equal(result.porEstado.EXPIRED, 1);
  assert.equal(result.simulacros, 1);
  assert.equal(result.truncado, false);
  assert.doesNotMatch(JSON.stringify(result), /Ana Rojas|Pedro Soto|docente-1/);
});

test("HU-14: el admin y el equipo los ven; docentes e inspectoría no", async () => {
  assert.equal((await siteIndicators(request("adm-ind", "admin", SITE, period))).total, 3);
  assert.equal((await siteIndicators(request("eq-ind", "inspector", SITE, period, {teamAdmin: true}))).total, 3);
  for (const role of ["docente", "inspector", "convivencia"]) {
    await assert.rejects(siteIndicators(request(`${role}-ind`, role, SITE, period)), (error) => error.code === "permission-denied");
  }
  await assert.rejects(
      siteIndicators(request("dir-ind", "direccion", SITE, period, {email_verified: false})),
      (error) => error.code === "failed-precondition",
  );
  await assert.rejects(siteIndicators(request("dir-ind", "direccion", SITE, {desdeMillis: 10})), (error) => error.code === "invalid-argument");
});
