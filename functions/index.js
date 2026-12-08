"use strict";

const {setGlobalOptions} = require("firebase-functions/v2");
const {onCall, onRequest} = require("firebase-functions/v2/https");
const {onDocumentCreated, onDocumentWritten} = require("firebase-functions/v2/firestore");
const {onTaskDispatched} = require("firebase-functions/v2/tasks");
const {onSchedule} = require("firebase-functions/v2/scheduler");
const {initializeApp} = require("firebase-admin/app");
const {REGION, ENFORCE_APP_CHECK} = require("./src/constants");
const incidents = require("./src/incidents");
const users = require("./src/users");
const installations = require("./src/installations");
const notifications = require("./src/notifications");
const esp32 = require("./src/esp32");
const maintenance = require("./src/maintenance");
const sedeAdmin = require("./src/sede_admin");
const intentos = require("./src/intentos");
const ventanas = require("./src/ventanas");
const horarios = require("./src/horarios");
const proveedor = require("./src/proveedor");
const presentacion = require("./src/presentacion");
const deviceAdmin = require("./src/device_admin");
const sweep = require("./src/sweep");
const health = require("./src/health");
const indicadores = require("./src/indicadores");
const informes = require("./src/informes");
const clasificacion = require("./src/clasificacion");
const propuesta = require("./src/propuesta");

initializeApp();
setGlobalOptions({
  region: REGION,
  cpu: "gcf_gen1",
  memory: "256MiB",
  minInstances: 0,
  maxInstances: 2,
  concurrency: 1,
});

const callableOptions = {
  region: REGION,
  enforceAppCheck: ENFORCE_APP_CHECK,
};

exports.crearIncidenteV2 = onCall(callableOptions, incidents.createIncident);
exports.reconocerIncidenteV2 = onCall(callableOptions, incidents.acknowledgeIncident);
exports.resolverIncidenteV2 = onCall(callableOptions, incidents.resolveIncident);
exports.cancelarIncidenteV2 = onCall(callableOptions, incidents.cancelIncident);

exports.reportarIntentosNoEntregados = onCall(callableOptions, intentos.reportUndeliveredAttempts);

exports.registrarPresentacion = onCall(callableOptions, presentacion.registerPresentation);

exports.planificarVentana = onCall(callableOptions, ventanas.planWindow);
exports.abrirVentana = onCall(callableOptions, ventanas.openWindow);
exports.cerrarVentana = onCall(callableOptions, ventanas.closeWindow);
// Horarios de simulacro (como una alarma): generan las ventanas de cada día.
exports.guardarHorario = onCall(callableOptions, horarios.saveSchedule);
exports.estadoHorario = onCall(callableOptions, horarios.setScheduleState);
exports.eliminarHorario = onCall(callableOptions, horarios.deleteSchedule);

// Super admin del proveedor: registra sedes y sus administradores.
exports.crearSede = onCall(callableOptions, proveedor.createSite);
exports.crearAdminSede = onCall(callableOptions, proveedor.createSiteAdmin);
exports.listarSedes = onCall(callableOptions, proveedor.listSites);

// HU-14: indicadores agregados del protocolo (sin datos personales).
exports.indicadoresSede = onCall(callableOptions, indicadores.siteIndicators);
// HU-26 y HU-15: encuesta anónima del simulacro e informe (automático + redacción con IA).
exports.encuestaSimulacro = onCall(callableOptions, informes.drillSurvey);
exports.informeSimulacro = onCall({...callableOptions, timeoutSeconds: 90}, informes.drillReport);
// IA con propósito: propone el próximo simulacro a partir de los anteriores.
exports.proponerSimulacro = onCall({...callableOptions, timeoutSeconds: 60}, propuesta.proposeDrill);

exports.registrarDiagnostico = onCall(callableOptions, installations.saveDiagnostic);
exports.registrarInstalacionV2 = onCall(callableOptions, installations.registerInstallation);
exports.desactivarInstalacionV2 = onCall(callableOptions, installations.deactivateInstallation);

exports.crearUsuarioV2 = onCall({...callableOptions, maxInstances: 3}, users.createUser);
exports.actualizarUsuarioV2 = onCall(callableOptions, users.updateUser);
exports.establecerUsuarioActivoV2 = onCall(callableOptions, users.setUserActive);
exports.eliminarUsuarioV2 = onCall(callableOptions, users.deleteUser);
exports.cambiarContrasenaInicialV2 = onCall(callableOptions, users.changeInitialPassword);
exports.restablecerClaveTemporal = onCall(callableOptions, users.resetTemporaryPassword);

exports.guardarSala = onCall(callableOptions, sedeAdmin.saveRoom);
exports.guardarSede = onCall(callableOptions, sedeAdmin.saveSite);

// HU-17: un secreto por botón en Secret Manager, que se muestra una sola vez.
exports.provisionarDispositivo = onCall({...callableOptions, maxInstances: 3}, deviceAdmin.provisionDevice);
exports.revocarDispositivo = onCall(callableOptions, deviceAdmin.revokeDevice);
exports.actualizarDispositivo = onCall(callableOptions, deviceAdmin.updateDevice);
exports.marcarDispositivoRevisado = onCall(callableOptions, deviceAdmin.markDeviceReviewed);
exports.actualizarConfiguracion = onCall(callableOptions, sedeAdmin.updateConfiguration);

exports.notificarIncidenteV2 = onDocumentCreated(
    {
      document: "incidentes/{incidentId}",
      region: REGION,
      retry: true,
      maxInstances: 3,
    },
    notifications.notifyCreatedIncident,
);

// Clasifica la alerta por tipo de situación cuando se cierra con texto. Va después del
// aviso y nunca lo condiciona; sin clave de IA usa reglas por palabras clave.
exports.clasificarIncidente = onDocumentWritten(
    {document: "incidentes/{incidentId}", region: REGION, retry: false, timeoutSeconds: 60},
    clasificacion.onIncidentWritten,
);

// SP1.5: una tarea por incidente. Si el incidente ya no está pendiente, no hacen nada.
const taskOptions = {
  region: REGION,
  retryConfig: {maxAttempts: 5, minBackoffSeconds: 5},
  rateLimits: {maxConcurrentDispatches: 2},
};

exports.escalarIncidente = onTaskDispatched(taskOptions, (request) => maintenance.escalateIncident(request.data.incidentId));
exports.vencerIncidente = onTaskDispatched(taskOptions, (request) => maintenance.expireIncident(request.data.incidentId));

// Endpoints firmados del botón (HU-16, HU-28, HU-33 y HU-34). Cada botón tiene su propio
// secreto en Secret Manager; ya no existe el secreto global CENTINELA_ESP32_DEVICE.
const deviceEndpointOptions = {
  region: REGION,
  invoker: "public",
  maxInstances: 2,
  timeoutSeconds: 30,
};

exports.alertaDesdeDispositivoV2 = onRequest({...deviceEndpointOptions, maxInstances: 3}, esp32.receiveDeviceAlert);
exports.heartbeatDispositivo = onRequest(deviceEndpointOptions, esp32.receiveHeartbeat);
exports.reportarIntentosDispositivo = onRequest(deviceEndpointOptions, esp32.receiveDeviceAttempts);

// ADR-022: barrido de respaldo cada 5 minutos para plazos vencidos y señal de vida.
exports.barridoRespaldo = onSchedule(
    {schedule: "every 5 minutes", timeZone: "America/Santiago", region: REGION, retryCount: 0, timeoutSeconds: 120},
    () => sweep.runSweep(),
);

// KPI-09: sonda de salud para la verificación sintética.
exports.salud = onRequest({region: REGION, invoker: "public", maxInstances: 2, timeoutSeconds: 10}, health.healthCheck);
