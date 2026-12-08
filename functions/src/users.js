"use strict";

const crypto = require("node:crypto");
const {getAuth} = require("firebase-admin/auth");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {HttpsError} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const {ROLES} = require("./constants");
const {principal, protectSystemAccount, requireSameSite} = require("./authz");
const {writeAudit} = require("./audit");
const {loadSiteConfig} = require("./config");
const {requiredString, safeId, email} = require("./validation");

function validateRole(value) {
  const role = String(value || "");
  if (!ROLES.includes(role)) {
    throw new HttpsError("invalid-argument", "El rol solicitado no existe.");
  }
  return role;
}

function password(value) {
  const result = String(value || "");
  if (result.length < 12 || result.length > 128 ||
      !/[a-z]/.test(result) || !/[A-Z]/.test(result) || !/[0-9]/.test(result)) {
    throw new HttpsError(
        "invalid-argument",
        "La contraseña temporal debe tener 12–128 caracteres, mayúscula, minúscula y número.",
    );
  }
  return result;
}

async function claimsOf(uid) {
  try {
    return (await getAuth().getUser(uid)).customClaims || {};
  } catch {
    return {};
  }
}

async function targetProfile(db, uid) {
  const ref = db.collection("usuarios").doc(uid);
  const snapshot = await ref.get();
  if (!snapshot.exists) throw new HttpsError("not-found", "Usuario no encontrado.");
  return {ref, data: snapshot.data()};
}

// Los claims se reescriben completos: teamAdmin (decisión J4) no debe perderse.
async function claimsFor(uid, claims) {
  const current = (await getAuth().getUser(uid)).customClaims || {};
  return current.teamAdmin === true ? {...claims, teamAdmin: true} : claims;
}

// Clave inicial de una invitación: aleatoria, nunca se muestra ni se guarda. El usuario
// define la suya con el enlace del correo, lo que además prueba que el correo es suyo.
function invitationPassword() {
  return `${crypto.randomBytes(32).toString("base64url")}Aa1`;
}

// HU-02 y HU-21. Sin temporaryPassword es una invitación: la app o el panel envían luego el
// correo de Firebase para definir la contraseña. Con temporaryPassword se mantiene el flujo
// anterior de clave temporal (mustChangePassword).
async function createUser(request) {
  const actor = principal(request, ["admin"]);
  return createAccount(actor, actor.siteId, request.data || {});
}

// Crea la cuenta en una sede. La usa el admin de la sede (su propia sede) y el super admin
// del proveedor al registrar una sede nueva con su primer administrador.
async function createAccount(actor, siteId, data) {
  const normalizedEmail = email(data.email);
  const displayName = requiredString(data.nombre, "nombre", 120);
  const role = validateRole(data.role);
  const invitation = data.temporaryPassword === undefined || data.temporaryPassword === null || data.temporaryPassword === "";
  const temporaryPassword = invitation ? invitationPassword() : password(data.temporaryPassword);
  const auth = getAuth();
  const db = getFirestore();
  let created = null;
  try {
    created = await auth.createUser({
      email: normalizedEmail,
      password: temporaryPassword,
      displayName,
      disabled: false,
      emailVerified: false,
    });
    const claims = {role, sedeId: siteId, active: true, mustChangePassword: !invitation};
    await auth.setCustomUserClaims(created.uid, claims);
    const config = await loadSiteConfig(db, siteId);
    const batch = db.batch();
    batch.create(db.collection("usuarios").doc(created.uid), {
      schemaVersion: 2,
      email: normalizedEmail,
      nombre: displayName,
      role,
      sedeId: siteId,
      active: true,
      mustChangePassword: !invitation,
      invitacion: invitation,
      createdAt: Timestamp.now(),
      createdBy: actor.uid,
      updatedAt: Timestamp.now(),
    });
    writeAudit(batch, db, actor, config, {
      accion: "USUARIO_CREADO",
      objetivoTipo: "usuario",
      objetivoId: created.uid,
      detalle: {role, invitacion: invitation},
    });
    await batch.commit();
    logger.info("user_created", {actorUid: actor.uid, targetUid: created.uid, siteId: siteId, role, invitation});
    return {uid: created.uid, invitacion: invitation, email: normalizedEmail};
  } catch (error) {
    if (created) {
      try {
        await auth.deleteUser(created.uid);
      } catch (rollbackError) {
        logger.error("user_create_rollback_failed", {targetUid: created.uid, code: rollbackError.code});
      }
    }
    if (error instanceof HttpsError) throw error;
    if (String(error.code || "").startsWith("auth/")) {
      throw new HttpsError("already-exists", "No fue posible crear la cuenta; verifica el correo.");
    }
    logger.error("user_create_failed", {code: error.code});
    throw new HttpsError("internal", "No fue posible crear la cuenta.");
  }
}

async function updateUser(request) {
  const actor = principal(request, ["admin"]);
  const data = request.data || {};
  const uid = safeId(data.uid, "uid");
  const displayName = requiredString(data.nombre, "nombre", 120);
  const role = validateRole(data.role);
  const db = getFirestore();
  const target = await targetProfile(db, uid);
  requireSameSite(actor, target.data);
  protectSystemAccount(actor, target.data, await claimsOf(uid));
  await getAuth().updateUser(uid, {displayName});
  await getAuth().setCustomUserClaims(uid, await claimsFor(uid, {
    role,
    sedeId: actor.siteId,
    active: target.data.active === true,
    mustChangePassword: target.data.mustChangePassword === true,
  }));
  // R-2: el fan-out filtra por instalaciones.role, que debe seguir al rol del usuario.
  const now = Timestamp.now();
  const installations = await target.ref.collection("instalaciones").get();
  const config = await loadSiteConfig(db, actor.siteId);
  const batch = db.batch();
  batch.update(target.ref, {nombre: displayName, role, updatedAt: now, updatedBy: actor.uid});
  installations.docs.forEach((installation) => batch.update(installation.ref, {role, updatedAt: now}));
  writeAudit(batch, db, actor, config, {
    accion: "USUARIO_EDITADO",
    objetivoTipo: "usuario",
    objetivoId: uid,
    detalle: {rolAnterior: target.data.role || null, role},
  });
  await batch.commit();
  await getAuth().revokeRefreshTokens(uid);
  logger.info("user_updated", {actorUid: actor.uid, targetUid: uid, siteId: actor.siteId, role});
  return {uid};
}

async function setUserActive(request) {
  const actor = principal(request, ["admin"]);
  const data = request.data || {};
  const uid = safeId(data.uid, "uid");
  const active = data.active === true;
  if (uid === actor.uid && !active) {
    throw new HttpsError("failed-precondition", "No puedes desactivar tu propia cuenta.");
  }
  const db = getFirestore();
  const target = await targetProfile(db, uid);
  requireSameSite(actor, target.data);
  protectSystemAccount(actor, target.data, await claimsOf(uid));
  await getAuth().updateUser(uid, {disabled: !active});
  await getAuth().setCustomUserClaims(uid, await claimsFor(uid, {
    role: target.data.role,
    sedeId: actor.siteId,
    active,
    mustChangePassword: target.data.mustChangePassword === true,
  }));
  const now = Timestamp.now();
  const config = await loadSiteConfig(db, actor.siteId);
  const batch = db.batch();
  batch.update(target.ref, {active, updatedAt: now, updatedBy: actor.uid});
  if (!active) {
    // R-2: una cuenta desactivada no debe seguir recibiendo pushes.
    const installations = await target.ref.collection("instalaciones").get();
    installations.docs.forEach((installation) => {
      batch.update(installation.ref, {active: false, fcmToken: null, updatedAt: now});
    });
  }
  writeAudit(batch, db, actor, config, {
    accion: active ? "USUARIO_REACTIVADO" : "USUARIO_DESACTIVADO",
    objetivoTipo: "usuario",
    objetivoId: uid,
  });
  await batch.commit();
  await getAuth().revokeRefreshTokens(uid);
  logger.info("user_activation_changed", {actorUid: actor.uid, targetUid: uid, siteId: actor.siteId, active});
  return {uid, active};
}

async function deleteUser(request) {
  const actor = principal(request, ["admin"]);
  const data = request.data || {};
  const uid = safeId(data.uid, "uid");
  const confirmation = safeId(data.confirmUid, "confirmUid");
  if (uid !== confirmation) {
    throw new HttpsError("invalid-argument", "La confirmación no coincide con el usuario.");
  }
  if (uid === actor.uid) {
    throw new HttpsError("failed-precondition", "No puedes eliminar tu propia cuenta.");
  }
  const db = getFirestore();
  const target = await targetProfile(db, uid);
  requireSameSite(actor, target.data);
  protectSystemAccount(actor, target.data, await claimsOf(uid));
  // R-12: se deshabilita primero, que es reversible. Si algo falla, se restaura todo.
  const auth = getAuth();
  const installations = await target.ref.collection("instalaciones").get();
  const wasDisabled = (await auth.getUser(uid)).disabled === true;
  await auth.updateUser(uid, {disabled: true});
  try {
    await db.recursiveDelete(target.ref);
    await auth.deleteUser(uid);
  } catch (error) {
    const restore = db.batch();
    restore.set(target.ref, target.data);
    installations.docs.forEach((installation) => restore.set(installation.ref, installation.data()));
    await restore.commit();
    await auth.updateUser(uid, {disabled: wasDisabled});
    logger.error("user_delete_compensated", {actorUid: actor.uid, targetUid: uid, code: error.code});
    throw new HttpsError("internal", "No fue posible eliminar la cuenta; se restauró su estado anterior.");
  }
  const batch = db.batch();
  writeAudit(batch, db, actor, await loadSiteConfig(db, actor.siteId), {
    accion: "USUARIO_ELIMINADO",
    objetivoTipo: "usuario",
    objetivoId: uid,
    detalle: {role: target.data.role || null},
  });
  await batch.commit();
  logger.info("user_deleted", {actorUid: actor.uid, targetUid: uid, siteId: actor.siteId});
  return {uid, deleted: true};
}

// HU-02: el panel reenvía una clave temporal. La cuenta vuelve a exigir cambiarla y se
// cierran sus sesiones abiertas.
async function resetTemporaryPassword(request) {
  const actor = principal(request, ["admin"]);
  const data = request.data || {};
  const uid = safeId(data.uid, "uid");
  if (uid === actor.uid) {
    throw new HttpsError("failed-precondition", "Para tu propia cuenta usa el cambio de contraseña.");
  }
  const temporaryPassword = password(data.temporaryPassword);
  const db = getFirestore();
  const target = await targetProfile(db, uid);
  requireSameSite(actor, target.data);
  protectSystemAccount(actor, target.data, await claimsOf(uid));
  await getAuth().updateUser(uid, {password: temporaryPassword});
  await getAuth().setCustomUserClaims(uid, await claimsFor(uid, {
    role: target.data.role,
    sedeId: actor.siteId,
    active: target.data.active === true,
    mustChangePassword: true,
  }));
  const config = await loadSiteConfig(db, actor.siteId);
  const batch = db.batch();
  batch.update(target.ref, {mustChangePassword: true, updatedAt: Timestamp.now(), updatedBy: actor.uid});
  writeAudit(batch, db, actor, config, {
    accion: "USUARIO_CLAVE_RESTABLECIDA",
    objetivoTipo: "usuario",
    objetivoId: uid,
  });
  await batch.commit();
  await getAuth().revokeRefreshTokens(uid);
  logger.info("user_password_reset", {actorUid: actor.uid, targetUid: uid, siteId: actor.siteId});
  return {uid, mustChangePassword: true};
}

async function changeInitialPassword(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Debes iniciar sesión.");
  const token = request.auth.token || {};
  if (token.active !== true || token.mustChangePassword !== true ||
      !ROLES.includes(String(token.role || "")) || !token.sedeId) {
    throw new HttpsError("failed-precondition", "La cuenta no requiere un cambio inicial.");
  }
  const newPassword = password(request.data && request.data.newPassword);
  const uid = request.auth.uid;
  const db = getFirestore();
  const target = await targetProfile(db, uid);
  if (target.data.sedeId !== token.sedeId || target.data.mustChangePassword !== true) {
    throw new HttpsError("permission-denied", "El perfil no coincide con la sesión.");
  }
  await getAuth().updateUser(uid, {password: newPassword});
  await getAuth().setCustomUserClaims(uid, await claimsFor(uid, {
    role: token.role,
    sedeId: token.sedeId,
    active: true,
    mustChangePassword: false,
  }));
  await target.ref.update({
    mustChangePassword: false,
    passwordChangedAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  });
  await getAuth().revokeRefreshTokens(uid);
  logger.info("initial_password_changed", {targetUid: uid, siteId: token.sedeId});
  return {changed: true, signInAgain: true};
}

module.exports = {
  createUser,
  createAccount,
  updateUser,
  setUserActive,
  deleteUser,
  resetTemporaryPassword,
  changeInitialPassword,
  validateRole,
  password,
  invitationPassword,
};
