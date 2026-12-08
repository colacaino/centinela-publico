"use strict";

const {Timestamp} = require("firebase-admin/firestore");
const {retentionFrom} = require("./config");

// R-12: los cambios administrativos quedan en una colección de solo lectura para
// el admin de la sede. Recibe un batch o una transacción para ser atómico con el cambio.
function writeAudit(writer, db, actor, config, entry) {
  const now = Timestamp.now();
  writer.create(db.collection("auditoriaAdmin").doc(), {
    sedeId: actor.siteId,
    actorUid: actor.uid,
    accion: entry.accion,
    objetivoTipo: entry.objetivoTipo,
    objetivoId: entry.objetivoId,
    detalle: entry.detalle || {},
    at: now,
    retentionDeleteAt: retentionFrom(config, now.toMillis()),
  });
}

module.exports = {writeAudit};
