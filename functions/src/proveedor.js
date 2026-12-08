"use strict";

// Super admin del proveedor (equipo CENTINELA): registra sedes y su primer administrador.
// Cada administrador pertenece a una sola sede y desde ahí crea a su personal. El super admin
// es el claim `teamAdmin` (decisión J4), que solo se asigna por script.

const crypto = require("node:crypto");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {HttpsError} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const {PROVIDER_SITE, requireTeamAdmin} = require("./authz");
const {writeAudit} = require("./audit");
const {configRef, normalizeConfig} = require("./config");
const {optionalString, requiredString, safeId} = require("./validation");
const {createAccount} = require("./users");

const MAX_SITES = 200;

function slug(name) {
  const base = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "sede";
  return `${base}-${crypto.randomBytes(2).toString("hex")}`;
}

// Registra una sede con su configuración por defecto y, en el mismo paso, su primer
// administrador (invitación por correo).
async function createSite(request) {
  const actor = requireTeamAdmin(request);
  const data = request.data || {};
  const name = requiredString(data.nombre, "nombre", 120);
  const address = optionalString(data.direccion, "direccion", 160);
  const admin = data.admin || {};
  const db = getFirestore();
  const total = await db.collection("sedes").count().get();
  if (total.data().count >= MAX_SITES) throw new HttpsError("resource-exhausted", "Se alcanzó el máximo de sedes.");
  const siteId = slug(name);
  const now = Timestamp.now();
  const config = {...normalizeConfig(null), sedeId: siteId, updatedAt: now};
  const batch = db.batch();
  batch.create(db.collection("sedes").doc(siteId), {
    sedeId: siteId,
    nombre: name,
    direccion: address,
    active: true,
    createdAt: now,
    createdBy: actor.uid,
    updatedAt: now,
  });
  batch.set(configRef(db, siteId), config);
  writeAudit(batch, db, {...actor, siteId}, config, {
    accion: "SEDE_CREADA",
    objetivoTipo: "sede",
    objetivoId: siteId,
    detalle: {nombre: name},
  });
  await batch.commit();
  let account;
  try {
    account = await createAccount({...actor, siteId}, siteId, {email: admin.email, nombre: admin.nombre, role: "admin"});
  } catch (error) {
    // Sin administrador la sede no sirve: se deshace para poder reintentar con otro correo.
    await Promise.all([db.collection("sedes").doc(siteId).delete(), configRef(db, siteId).delete()]);
    throw error;
  }
  logger.info("site_created", {actorUid: actor.uid, siteId});
  return {sedeId: siteId, admin: account};
}

// Agrega otro administrador a una sede existente.
async function createSiteAdmin(request) {
  const actor = requireTeamAdmin(request);
  const data = request.data || {};
  const siteId = safeId(data.sedeId, "sedeId");
  if (siteId === PROVIDER_SITE) {
    throw new HttpsError("invalid-argument", "La sede del proveedor no lleva administradores de sede.");
  }
  const db = getFirestore();
  const site = await db.collection("sedes").doc(siteId).get();
  if (!site.exists) throw new HttpsError("not-found", "La sede no existe.");
  const account = await createAccount({...actor, siteId}, siteId, {email: data.email, nombre: data.nombre, role: "admin"});
  return {sedeId: siteId, admin: account};
}

// Resumen de todas las sedes para el panel del proveedor: personas por rol, salas y botones
// con su estado. Nunca incluye alertas ni datos de incidentes.
async function listSites(request) {
  requireTeamAdmin(request);
  const db = getFirestore();
  const sites = await db.collection("sedes").orderBy("nombre").limit(MAX_SITES).get();
  const result = [];
  for (const site of sites.docs) {
    const id = site.id;
    if (id === PROVIDER_SITE) continue; // la cuenta del sistema no es un establecimiento
    const [users, rooms, devices] = await Promise.all([
      db.collection("usuarios").where("sedeId", "==", id).limit(500).get(),
      site.ref.collection("salas").get(),
      db.collection("dispositivos").where("sedeId", "==", id).limit(200).get(),
    ]);
    const roomNames = new Map(rooms.docs.map((room) => [room.id, room.get("nombre") || room.id]));
    const people = users.docs.map((doc) => ({
      nombre: doc.get("nombre") || null,
      email: doc.get("email") || null,
      role: doc.get("role") || null,
      active: doc.get("active") !== false,
    })).sort((a, b) => String(a.role).localeCompare(String(b.role)) || String(a.nombre).localeCompare(String(b.nombre), "es"));
    const roles = {};
    for (const person of people) roles[person.role || "sin_rol"] = (roles[person.role || "sin_rol"] || 0) + 1;
    const buttons = devices.docs
        .filter((doc) => doc.get("estado") !== "revocado")
        .map((doc) => {
          const seen = doc.get("lastSeenAt");
          return {
            deviceId: doc.id,
            nombre: doc.get("nombre") || doc.id,
            sala: roomNames.get(doc.get("salaId")) || null,
            estado: doc.get("estado") || null,
            conectado: doc.get("conectado") === undefined ? null : doc.get("conectado"),
            ultimoContactoMillis: seen && seen.toMillis ? seen.toMillis() : null,
          };
        });
    result.push({
      sedeId: id,
      nombre: site.get("nombre") || id,
      direccion: site.get("direccion") || null,
      active: site.get("active") !== false,
      usuarios: people.length,
      roles,
      salas: rooms.docs.filter((room) => room.get("active") !== false).length,
      botones: buttons.length,
      admins: people.filter((person) => person.role === "admin").slice(0, 10),
      personas: people,
      listaBotones: buttons,
    });
  }
  return {sedes: result};
}

module.exports = {createSite, createSiteAdmin, listSites, slug};
