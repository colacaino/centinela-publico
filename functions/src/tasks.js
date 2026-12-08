"use strict";

const {getFunctions} = require("firebase-admin/functions");
const {REGION} = require("./constants");

const ESCALATION_FUNCTION = "escalarIncidente";
const EXPIRATION_FUNCTION = "vencerIncidente";

function queueName(functionName) {
  return `locations/${REGION}/functions/${functionName}`;
}

async function enqueue(functionName, taskId, incidentId, delaySeconds) {
  try {
    await getFunctions().taskQueue(queueName(functionName)).enqueue(
        {incidentId},
        {id: taskId, scheduleDelaySeconds: delaySeconds},
    );
  } catch (error) {
    // El identificador fijo hace idempotente el reintento del trigger.
    if (error.code !== "functions/task-already-exists") throw error;
  }
}

function secondsUntil(targetMillis, nowMillis) {
  return Math.max(0, Math.ceil((targetMillis - nowMillis) / 1000));
}

// SP1.5: una tarea por plazo, calculada desde la creación para que un reintento no la atrase.
async function scheduleIncidentTasks(incidentId, incident, config, nowMillis = Date.now()) {
  const escalationAt = incident.createdAt.toMillis() + config.escalamientoSeg * 1000;
  await Promise.all([
    enqueue(ESCALATION_FUNCTION, `esc-${incidentId}`, incidentId, secondsUntil(escalationAt, nowMillis)),
    enqueue(EXPIRATION_FUNCTION, `exp-${incidentId}`, incidentId, secondsUntil(incident.expiresAt.toMillis(), nowMillis)),
  ]);
}

module.exports = {ESCALATION_FUNCTION, EXPIRATION_FUNCTION, queueName, secondsUntil, scheduleIncidentTasks};
