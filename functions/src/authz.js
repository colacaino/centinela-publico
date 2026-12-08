"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const {ROLES} = require("./constants");

// La sede del proveedor (el equipo CENTINELA) no es un establecimiento: su cuenta solo
// registra sedes y administradores. Nada de salas, personas, botones ni simulacros ahí.
const PROVIDER_SITE = "proveedor";

function principal(request, allowedRoles = ROLES) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Debes iniciar sesión.");
  }
  const token = request.auth.token || {};
  const role = String(token.role || "");
  const siteId = String(token.sedeId || "");
  if (token.active !== true || !ROLES.includes(role) || !siteId) {
    throw new HttpsError("permission-denied", "La cuenta no tiene autorización activa.");
  }
  if (token.mustChangePassword === true) {
    throw new HttpsError("failed-precondition", "Debes cambiar la contraseña temporal antes de continuar.");
  }
  // HU-21: solo cuentas con el correo verificado (la invitación o el enlace de verificación).
  if (token.email_verified !== true) {
    throw new HttpsError("failed-precondition", "Debes verificar tu correo antes de continuar.", {motivo: "CORREO_NO_VERIFICADO"});
  }
  if (!allowedRoles.includes(role)) {
    throw new HttpsError("permission-denied", "Tu rol no permite esta operación.");
  }
  if (siteId === PROVIDER_SITE && allowedRoles !== ROLES) {
    throw new HttpsError("permission-denied", "La cuenta del proveedor no opera una sede: registra las sedes y sus administradores en «Sedes del sistema».");
  }
  return {
    uid: request.auth.uid,
    role,
    siteId,
    name: String(token.name || token.email || "Usuario").slice(0, 120),
    teamAdmin: token.teamAdmin === true,
  };
}

// Administrador del equipo del proyecto (decisión J4): un claim aparte, no un rol.
function requireTeamAdmin(request) {
  const actor = principal(request);
  if (!actor.teamAdmin) {
    throw new HttpsError("permission-denied", "Solo un administrador del equipo puede ejecutar esta operación.");
  }
  return actor;
}

function requireSameSite(actor, resource) {
  if (!resource || resource.sedeId !== actor.siteId) {
    throw new HttpsError("permission-denied", "El recurso pertenece a otra sede.");
  }
}

// Nadie que no sea administrador del sistema puede editar, desactivar, borrar ni reiniciar
// la clave de una cuenta del sistema (teamAdmin), aunque esté en su misma sede.
function protectSystemAccount(actor, target, targetClaims = {}) {
  const isSystem = (target && target.teamAdmin === true) || targetClaims.teamAdmin === true;
  if (isSystem && !actor.teamAdmin) {
    throw new HttpsError("permission-denied", "La cuenta del administrador del sistema solo la gestiona el proveedor.");
  }
}

module.exports = {PROVIDER_SITE, principal, requireTeamAdmin, requireSameSite, protectSystemAccount};
