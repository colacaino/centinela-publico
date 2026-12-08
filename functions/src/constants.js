"use strict";

const REGION = "southamerica-east1";
const ROLES = Object.freeze(["docente", "inspector", "convivencia", "direccion", "admin"]);
// El admin solo consulta: no emite ni recibe alertas (decisión J3).
const EMITTER_ROLES = Object.freeze(["docente", "inspector", "convivencia", "direccion"]);
const RECEIVER_ROLES = Object.freeze(["inspector", "convivencia", "direccion"]);
const LEVELS = Object.freeze(["1", "2", "3"]);
const STATES = Object.freeze({
  CREATED: "CREATED",
  NOTIFIED: "NOTIFIED",
  ESCALATED: "ESCALATED",
  ACKNOWLEDGED: "ACKNOWLEDGED",
  RESOLVED: "RESOLVED",
  CANCELLED: "CANCELLED",
  EXPIRED: "EXPIRED",
});
// Alerta enviada que aún nadie reconoce.
const PENDING_STATES = Object.freeze([STATES.CREATED, STATES.NOTIFIED, STATES.ESCALATED]);
const TERMINAL_STATES = Object.freeze([
  STATES.RESOLVED,
  STATES.CANCELLED,
  STATES.EXPIRED,
]);
// Los niveles expresan urgencia, no el tipo de incidente (Informe 2, Tabla 16).
const LEVEL_LABELS = Object.freeze({
  "1": "Apoyo",
  "2": "Urgente",
  "3": "Crítico",
});
// Respaldo si una sede aún no tiene configuracion/{sedeId}. La fuente es ese documento.
const DEFAULT_CONFIG = Object.freeze({
  matriz: Object.freeze({
    "1": Object.freeze(["inspector"]),
    "2": Object.freeze(["inspector", "convivencia"]),
    "3": Object.freeze(["inspector", "convivencia", "direccion"]),
  }),
  escalamientoSeg: 90,
  vencimientoSeg: 300,
  retencionDias: 90,
  contraparteUids: Object.freeze([]),
  piseUids: Object.freeze([]),
});

const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === "true";

module.exports = {
  REGION,
  ROLES,
  EMITTER_ROLES,
  RECEIVER_ROLES,
  LEVELS,
  STATES,
  PENDING_STATES,
  TERMINAL_STATES,
  LEVEL_LABELS,
  DEFAULT_CONFIG,
  ENFORCE_APP_CHECK,
};
