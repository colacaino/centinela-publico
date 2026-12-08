import {getApps, initializeApp, type FirebaseApp} from "firebase/app";
import {connectAuthEmulator, getAuth, type Auth} from "firebase/auth";
import {connectFirestoreEmulator, getFirestore, type Firestore} from "firebase/firestore";
import {connectFunctionsEmulator, getFunctions, type Functions} from "firebase/functions";

export const REGION = "southamerica-east1";
export const USES_EMULATORS = process.env.NEXT_PUBLIC_USE_EMULATORS === "true";
const AUTHORIZED_PROJECT = "centinela-inacap";
const FORBIDDEN_PROJECTS = ["centinela-staging", "centinela-96d6f"];

const config = USES_EMULATORS ?
  {apiKey: "demo-api-key", authDomain: "demo-centinela.firebaseapp.com", projectId: "demo-centinela", appId: "demo-centinela-web"} :
  {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "",
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "",
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "",
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "",
  };

export function firebaseConfigured(): boolean {
  return Boolean(config.apiKey && config.projectId && config.appId) &&
    !FORBIDDEN_PROJECTS.includes(config.projectId) &&
    (USES_EMULATORS ? config.projectId === "demo-centinela" : config.projectId === AUTHORIZED_PROJECT);
}

export const PROJECT_ID = config.projectId;

type Services = {app: FirebaseApp; auth: Auth; db: Firestore; functions: Functions};
let services: Services | null = null;

export function firebase(): Services {
  if (services) return services;
  if (!firebaseConfigured()) throw new Error("firebase_no_configurado");
  const app = getApps()[0] ?? initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const functions = getFunctions(app, REGION);
  if (USES_EMULATORS) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", {disableWarnings: true});
    connectFirestoreEmulator(db, "127.0.0.1", 8085);
    connectFunctionsEmulator(functions, "127.0.0.1", 5001);
  }
  services = {app, auth, db, functions};
  return services;
}
