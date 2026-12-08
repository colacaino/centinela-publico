"use strict";

// Evento de auditoría de un incidente (Informe 2, Tabla 84). Lleva la misma fecha de
// eliminación que su incidente, porque el TTL de Firestore no borra subcolecciones.
function eventData(tipo, incident, fields) {
  return {
    tipo,
    origen: "sistema",
    retentionDeleteAt: incident.retentionDeleteAt || null,
    ...fields,
  };
}

function addEvent(transaction, incidentRef, tipo, incident, fields) {
  transaction.create(incidentRef.collection("eventos").doc(), eventData(tipo, incident, fields));
}

module.exports = {eventData, addEvent};
