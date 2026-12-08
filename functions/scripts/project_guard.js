"use strict";

const AUTHORIZED_PROJECT_ID = "centinela-inacap";
const BLOCKED_PROJECTS = Object.freeze(["centinela-staging", "centinela-96d6f"]);

function assertProjectId(projectId) {
  if (BLOCKED_PROJECTS.includes(projectId) || projectId !== AUTHORIZED_PROJECT_ID) {
    throw new Error(`Proyecto bloqueado: ${projectId || "(sin proyecto)"}. Solo se permite ${AUTHORIZED_PROJECT_ID}.`);
  }
  return projectId;
}

module.exports = {AUTHORIZED_PROJECT_ID, assertProjectId};
