"use strict";

// R-4: estas pruebas crean y borran usuarios y documentos. Solo pueden correr
// contra Emulator Suite y con un proyecto demo, que nunca toca servicios reales.
const PROJECT_ID = "demo-centinela";

function requireEmulators(env = process.env) {
  const missing = ["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST"].filter((name) => !env[name]);
  if (missing.length) {
    throw new Error(
        `Prueba abortada: faltan ${missing.join(" y ")}. ` +
        "Ejecuta `npm run test:emulator`; estas pruebas nunca corren contra un proyecto real.",
    );
  }
  return PROJECT_ID;
}

module.exports = {PROJECT_ID, requireEmulators};
