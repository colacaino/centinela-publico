import {sendEmailVerification, sendPasswordResetEmail, type ActionCodeSettings} from "firebase/auth";
import {firebase} from "./firebase";

// HU-21: los correos de Firebase llevan de vuelta al login del panel del mismo origen
// (localhost en desarrollo, centinela-inacap.web.app en Hosting); ambos están autorizados.
function returnSettings(): ActionCodeSettings {
  const origin = typeof window === "undefined" ? "https://centinela-inacap.web.app" : window.location.origin;
  return {url: `${origin}/login/`, handleCodeInApp: false};
}

// Un solo enlace sirve para la invitación de una cuenta nueva y para recuperar la contraseña:
// la persona define su clave y, al usar el enlace, demuestra que el correo es suyo.
export async function sendAccessLink(email: string): Promise<void> {
  const {auth} = firebase();
  auth.languageCode = "es";
  await sendPasswordResetEmail(auth, email.trim(), returnSettings());
}

export async function sendVerificationLink(): Promise<void> {
  const {auth} = firebase();
  if (!auth.currentUser) return;
  auth.languageCode = "es";
  await sendEmailVerification(auth.currentUser, returnSettings());
}

// Recarga la cuenta y pide un token nuevo, para que email_verified llegue a las reglas.
export async function confirmVerification(): Promise<boolean> {
  const current = firebase().auth.currentUser;
  if (!current) return false;
  await current.reload();
  if (!current.emailVerified) return false;
  await current.getIdToken(true);
  return true;
}
