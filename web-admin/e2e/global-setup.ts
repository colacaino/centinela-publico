import {deleteApp, getApps, initializeApp} from "firebase-admin/app";
import {getAuth} from "firebase-admin/auth";
import {getFirestore, Timestamp} from "firebase-admin/firestore";
import {PASSWORD, PROJECT_ID, ROOM, SITE, USERS, requireEmulators} from "./fixtures";

// Siembra la sede, la sala, la configuración y tres cuentas con sus claims.
export default async function globalSetup(): Promise<void> {
  requireEmulators();
  const app = getApps()[0] ?? initializeApp({projectId: PROJECT_ID});
  const auth = getAuth(app);
  const db = getFirestore(app);
  for (const user of Object.values(USERS)) {
    try {
      await auth.deleteUser(user.uid);
    } catch {
      // No existía.
    }
    await auth.createUser({uid: user.uid, email: user.email, emailVerified: true, password: PASSWORD, displayName: user.nombre});
    await auth.setCustomUserClaims(user.uid, {role: user.role, sedeId: SITE, active: true, mustChangePassword: false});
    await db.collection("usuarios").doc(user.uid).set({
      email: user.email, nombre: user.nombre, role: user.role, sedeId: SITE, active: true, mustChangePassword: false, schemaVersion: 2,
    });
  }
  await db.collection("sedes").doc(SITE).set({sedeId: SITE, nombre: "Sede E2E", active: true});
  await db.collection("sedes").doc(SITE).collection("salas").doc(ROOM.id).set({nombre: ROOM.nombre, active: true});
  await db.collection("configuracion").doc(SITE).set({
    sedeId: SITE,
    matriz: {"1": ["inspector"], "2": ["inspector", "convivencia"], "3": ["inspector", "convivencia", "direccion"]},
    escalamientoSeg: 90,
    vencimientoSeg: 300,
    retencionDias: 90,
    contraparteUids: [USERS.admin.uid],
    piseUids: [],
    updatedAt: Timestamp.now(),
  });
  // Cierra ventanas que hubieran quedado de una corrida anterior.
  const open = await db.collection("ventanasSimulacro").where("sedeId", "==", SITE).where("estado", "==", "ABIERTA").get();
  await Promise.all(open.docs.map((document) => document.ref.update({estado: "CERRADA"})));
  await deleteApp(app);
}
