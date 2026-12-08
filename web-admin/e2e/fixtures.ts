// Datos ficticios de la prueba de punta a punta. Nunca tocan un proyecto real.
export const PROJECT_ID = "demo-centinela";
export const SITE = "sede-e2e";
export const ROOM = {id: "sala-e2e", nombre: "Sala E2E 101"};
export const PASSWORD = "PruebaE2E-Segura123";

export const USERS = {
  admin: {uid: "e2e-admin", email: "admin.e2e@example.com", nombre: "Admin E2E", role: "admin"},
  docente: {uid: "e2e-docente", email: "docente.e2e@example.com", nombre: "Docente E2E", role: "docente"},
  inspector: {uid: "e2e-inspector", email: "inspector.e2e@example.com", nombre: "Inspector E2E", role: "inspector"},
} as const;

export function requireEmulators(): void {
  for (const name of ["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST"]) {
    if (!process.env[name]) {
      throw new Error(`Falta ${name}: ejecuta la prueba con «npm run test:e2e:emuladores».`);
    }
  }
}
