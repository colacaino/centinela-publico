"use client";

import {collection, limit, orderBy, query, where, type Timestamp} from "firebase/firestore";
import {AsyncState} from "@/components/AsyncState";
import {Screen} from "@/components/Shell";
import {useLiveQuery} from "@/lib/data";
import {firebase} from "@/lib/firebase";
import {formatDateTime} from "@/lib/format";
import {useSiteId, useUsers} from "@/lib/queries";

type Entry = {accion: string; objetivoTipo: string; objetivoId: string; actorUid: string; detalle?: Record<string, unknown>; at: Timestamp};

const ACTION_LABELS: Record<string, string> = {
  USUARIO_CREADO: "Usuario creado",
  USUARIO_EDITADO: "Usuario editado",
  USUARIO_DESACTIVADO: "Usuario desactivado",
  USUARIO_REACTIVADO: "Usuario reactivado",
  USUARIO_ELIMINADO: "Usuario eliminado",
  USUARIO_CLAVE_RESTABLECIDA: "Clave temporal reenviada",
  SALA_CREADA: "Sala creada",
  SALA_EDITADA: "Sala editada",
  SEDE_EDITADA: "Sede editada",
  CONFIGURACION_EDITADA: "Matriz o plazos editados",
  VENTANA_PLANIFICADA: "Simulacro planificado",
  VENTANA_ABIERTA: "Ventana abierta",
  VENTANA_CERRADA: "Ventana cerrada",
  HORARIO_CREADO: "Horario de simulacro creado",
  HORARIO_EDITADO: "Horario de simulacro editado",
  HORARIO_PAUSADO: "Horario de simulacro pausado",
  HORARIO_REANUDADO: "Horario de simulacro reanudado",
  HORARIO_ELIMINADO: "Horario de simulacro eliminado",
  SEDE_CREADA: "Sede creada",
  DISPOSITIVO_PROVISIONADO: "Botón provisionado",
  DISPOSITIVO_REVOCADO: "Botón revocado",
  DISPOSITIVO_EDITADO: "Botón editado",
  DISPOSITIVO_REVISADO: "Botón marcado como revisado",
};

function summary(detail: Record<string, unknown> | undefined): string {
  if (!detail) return "—";
  const parts = Object.entries(detail)
      .filter(([, value]) => value !== null && value !== undefined && typeof value !== "object")
      .map(([key, value]) => `${key}: ${String(value)}`);
  if (Array.isArray(detail.campos)) parts.push(`campos: ${(detail.campos as string[]).join(", ")}`);
  return parts.join(", ") || "—";
}

// R-12: cambios administrativos de la sede, de solo lectura.
export default function AuditoriaPage() {
  const site = useSiteId();
  const users = useUsers();
  const entries = useLiveQuery<Entry>(() => site ? query(
      collection(firebase().db, "auditoriaAdmin"),
      where("sedeId", "==", site),
      orderBy("at", "desc"),
      limit(200),
  ) : null, [site]);
  const nameOf = (uid: string) => users.data.find((user) => user.id === uid)?.nombre || uid;
  return (
    <Screen id="auditoria" title="Auditoría administrativa" intro="Últimos 200 cambios de usuarios, salas, configuración, ventanas y botones. No se pueden editar.">
      <AsyncState loading={entries.loading} error={entries.error} empty={!entries.data.length} emptyText="Sin cambios registrados.">
        <div className="table-wrap">
          <table>
            <caption>Del cambio más reciente al más antiguo</caption>
            <thead><tr><th scope="col">Fecha</th><th scope="col">Acción</th><th scope="col">Quién</th><th scope="col">Objetivo</th><th scope="col">Detalle</th></tr></thead>
            <tbody>
              {entries.data.map((entry) => (
                <tr key={entry.id}>
                  <td>{formatDateTime(entry.at)}</td>
                  <td>{ACTION_LABELS[entry.accion] || entry.accion}</td>
                  <td>{nameOf(entry.actorUid)}</td>
                  <td>{entry.objetivoTipo}: <code>{entry.objetivoTipo === "usuario" ? nameOf(entry.objetivoId) : entry.objetivoId}</code></td>
                  <td>{summary(entry.detalle)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AsyncState>
    </Screen>
  );
}
