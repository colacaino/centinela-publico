// SLA-01: 5 alertas simultáneas en una sede, cada una desde una cuenta emisora distinta.
// Solo contra centinela-staging, con datos ficticios y una ventana de simulacro abierta.
//
//   k6 run -e API_KEY=... -e PASSWORD=... -e EMAILS=a@x,b@x,c@x,d@x,e@x -e SALA_ID=sala_a_101 \
//          scripts/k6/sla01_alertas_simultaneas.js
//
// Nunca se versionan la clave ni las contraseñas: se pasan como variables de entorno.
import http from "k6/http";
import {check, fail} from "k6";
import exec from "k6/execution";

const PROJECT = __ENV.PROJECT || "centinela-staging";
const REGION = "southamerica-east1";
const EMAILS = String(__ENV.EMAILS || "").split(",").map((value) => value.trim()).filter(Boolean);
const ALERTS = 5;

if (PROJECT !== "centinela-staging") fail("Este script solo corre contra centinela-staging.");

export const options = {
  scenarios: {
    simultaneas: {executor: "per-vu-iterations", vus: ALERTS, iterations: 1, maxDuration: "60s"},
  },
  thresholds: {
    // Meta provisoria: todas aceptadas y p95 de creación bajo 5 s. La latencia hasta la
    // presentación en el teléfono (KPI-01, p95 ≤ 10 s) se mide aparte, en los teléfonos.
    checks: ["rate==1"],
    http_req_failed: ["rate==0"],
    "http_req_duration{tipo:crear}": ["p(95)<5000"],
  },
};

export function setup() {
  if (!__ENV.API_KEY || !__ENV.PASSWORD || EMAILS.length < ALERTS || !__ENV.SALA_ID) {
    fail(`Faltan API_KEY, PASSWORD, SALA_ID o ${ALERTS} correos en EMAILS.`);
  }
  // Identity Toolkit entrega un ID token por cuenta; no se crean cuentas.
  return EMAILS.slice(0, ALERTS).map((email) => {
    const response = http.post(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${__ENV.API_KEY}`,
        JSON.stringify({email, password: __ENV.PASSWORD, returnSecureToken: true}),
        {headers: {"Content-Type": "application/json"}, tags: {tipo: "login"}},
    );
    if (response.status !== 200) fail(`No se pudo iniciar sesión con ${email}: ${response.status}`);
    return response.json("idToken");
  });
}

export default function (tokens) {
  const index = exec.vu.idInTest - 1;
  const response = http.post(
      `https://${REGION}-${PROJECT}.cloudfunctions.net/crearIncidenteV2`,
      JSON.stringify({data: {nivel: "1", salaId: __ENV.SALA_ID, idempotencyKey: `k6-sla01-${Date.now()}-${index}`}}),
      {headers: {"Content-Type": "application/json", "Authorization": `Bearer ${tokens[index]}`}, tags: {tipo: "crear"}},
  );
  check(response, {
    "alerta aceptada (200)": (result) => result.status === 200,
    "devuelve incidentId": (result) => Boolean(result.json("result.incidentId")),
    "no es duplicada": (result) => result.json("result.duplicate") === false,
  });
}
