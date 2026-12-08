"use client";

import Link from "next/link";
import {Suspense, useMemo, useState} from "react";
import {useSearchParams} from "next/navigation";
import {collection, doc, limit, orderBy, query, Timestamp, where} from "firebase/firestore";
import {AsyncState} from "@/components/AsyncState";
import {DispatchBadge, LevelBadge, OriginLabel, Senal, StateBadge} from "@/components/Badges";
import {IncidentActions} from "@/components/IncidentActions";
import {Notice, useNotice} from "@/components/Notice";
import {Screen} from "@/components/Shell";
import {useLiveDoc, useLiveQuery, useNow} from "@/lib/data";
import {firebase} from "@/lib/firebase";
import {ACTIVE_STATES, EVENT_LABELS, formatDateTime, formatElapsed, LEVEL_LABELS, ORIGIN_LABELS, PENDING_STATES, ROLE_LABELS, STATE_LABELS, TIME_ZONE, TIPO_LABELS, toMillis} from "@/lib/format";
import {incidentScope, useSiteConfig, type Incident} from "@/lib/queries";
import {useSession} from "@/lib/session";

export default function IncidentesPage() {
  return (
    <Suspense fallback={<p className="state state-loading" role="status">Cargando…</p>}>
      <IncidentesRouter />
    </Suspense>
  );
}

// El export estático no admite rutas dinámicas: el detalle usa ?id=.
function IncidentesRouter() {
  const id = useSearchParams().get("id");
  return id ? <IncidentDetail incidentId={id} /> : <IncidentList />;
}

function todayInChile(offsetDays = 0): string {
  const date = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("sv-SE", {timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit"}).format(date);
}

function IncidentList() {
  const {claims} = useSession();
  const config = useSiteConfig();
  const [from, setFrom] = useState(todayInChile(-7));
  const [to, setTo] = useState(todayInChile());
  const [nivel, setNivel] = useState("");
  const [estado, setEstado] = useState("");
  const [origen, setOrigen] = useState("");
  const scope = incidentScope(claims, config.data);
  const fromMillis = new Date(`${from}T00:00:00`).getTime();
  const toMillis = new Date(`${to}T00:00:00`).getTime() + 86_400_000;
  const validRange = Number.isFinite(fromMillis) && Number.isFinite(toMillis) && fromMillis < toMillis;
  // La consulta filtra por sede y fechas; nivel, estado y origen se filtran aquí para no
  // requerir un índice por cada combinación.
  const incidents = useLiveQuery<Incident>(() => scope && validRange ? query(
      collection(firebase().db, "incidentes"),
      ...scope,
      where("createdAt", ">=", Timestamp.fromMillis(fromMillis)),
      where("createdAt", "<", Timestamp.fromMillis(toMillis)),
      orderBy("createdAt", "desc"),
      limit(300),
  ) : null, [claims?.sedeId, claims?.role, JSON.stringify(config.data?.matriz || null), fromMillis, toMillis, validRange]);
  const rows = useMemo(() => incidents.data.filter((incident) =>
    (!nivel || incident.nivel === nivel) && (!estado || incident.estado === estado) && (!origen || incident.origen === origen),
  ), [incidents.data, nivel, estado, origen]);

  return (
    <Screen id="incidentes" title="Incidentes" intro="Historial de alertas de la sede con su línea de tiempo. Todas ocurren dentro de las ventanas de simulacro.">
      <form className="form-grid" aria-label="Filtros" onSubmit={(event) => event.preventDefault()}>
        <div className="field">
          <label htmlFor="desde">Desde</label>
          <input id="desde" type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="hasta">Hasta</label>
          <input id="hasta" type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="nivel">Nivel</label>
          <select id="nivel" value={nivel} onChange={(event) => setNivel(event.target.value)}>
            <option value="">Todos</option>
            {Object.entries(LEVEL_LABELS).map(([key, label]) => <option key={key} value={key}>{label} (nivel {key})</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="estado">Estado</label>
          <select id="estado" value={estado} onChange={(event) => setEstado(event.target.value)}>
            <option value="">Todos</option>
            {Object.entries(STATE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="origen">Origen</label>
          <select id="origen" value={origen} onChange={(event) => setOrigen(event.target.value)}>
            <option value="">Todos</option>
            {Object.entries(ORIGIN_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
      </form>
      {!validRange ? <p className="field-error" role="alert">La fecha «desde» debe ser anterior o igual a «hasta».</p> : null}
      <h2>Resultados</h2>
      <AsyncState loading={incidents.loading || config.loading} error={incidents.error || config.error} empty={!rows.length} emptyText="No hay incidentes con esos filtros.">
        <div className="table-wrap">
          <table>
            <caption>{rows.length} incidente(s), del más reciente al más antiguo</caption>
            <thead>
              <tr>
                <th scope="col">Fecha</th><th scope="col">Nivel</th><th scope="col">Sala</th><th scope="col">Origen</th>
                <th scope="col">Estado</th><th scope="col">Atendida por</th><th scope="col"><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((incident) => (
                <tr key={incident.id}>
                  <td>{formatDateTime(incident.createdAt)}</td>
                  <td><LevelBadge nivel={incident.nivel} efectivo={incident.nivelEfectivo} /></td>
                  <td className="celda-sala">{incident.salaNombreSnapshot}</td>
                  <td><OriginLabel origen={incident.origen} /></td>
                  <td><StateBadge estado={incident.estado} /> <DispatchBadge status={incident.fanoutStatus} /></td>
                  <td>{incident.acknowledgedByName || "—"}</td>
                  <td><Link href={`/incidentes/?id=${incident.id}`}>Ver detalle<span className="sr-only"> de {incident.salaNombreSnapshot}</span></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AsyncState>
    </Screen>
  );
}

type IncidentEvent = {tipo: string; at: Timestamp; origen: string; actorUid?: string | null; actorRole?: string | null; reason?: string; nivelEfectivo?: string; deliveredCount?: number};

// Cómo se ve cada evento en la línea de tiempo: la señal repite el lenguaje del LED.
const EVENT_SIGNAL: Record<string, {tono: "apoyo" | "urgente" | "critico" | "salida" | "niebla"; patron?: "fija" | "hueca"}> = {
  CREATED: {tono: "urgente"},
  NOTIFIED: {tono: "urgente", patron: "hueca"},
  PRESENTADA: {tono: "niebla", patron: "hueca"},
  ESCALATED: {tono: "critico"},
  ACKNOWLEDGED: {tono: "salida"},
  RESOLVED: {tono: "salida", patron: "hueca"},
  CANCELLED: {tono: "niebla"},
  EXPIRED: {tono: "critico", patron: "hueca"},
};

// Desfase desde la creación: «+41 s», «+6 min 03 s».
function offset(fromMillis: number | null, atMillis: number | null): string {
  if (fromMillis === null || atMillis === null) return "";
  return `+${formatElapsed(fromMillis, atMillis)}`;
}

function eventDetail(event: IncidentEvent): string[] {
  const parts: string[] = [];
  if (event.actorRole) parts.push(ROLE_LABELS[event.actorRole] || event.actorRole);
  if (event.tipo === "ESCALATED" && event.nivelEfectivo) parts.push(`ahora ${LEVEL_LABELS[event.nivelEfectivo] || event.nivelEfectivo}`);
  if (typeof event.deliveredCount === "number") parts.push(`${event.deliveredCount} ${event.deliveredCount === 1 ? "teléfono" : "teléfonos"}`);
  if (event.origen === "barrido") parts.push("por el barrido de respaldo");
  return parts;
}

// Base de HU-08: línea de tiempo de eventos inmutables del incidente.
function IncidentDetail({incidentId}: {incidentId: string}) {
  const {notice, ok, clear} = useNotice();
  const now = useNow();
  const incident = useLiveDoc<Incident>(() => doc(firebase().db, "incidentes", incidentId), [incidentId]);
  const events = useLiveQuery<IncidentEvent>(() => query(
      collection(firebase().db, "incidentes", incidentId, "eventos"),
      orderBy("at", "asc"),
  ), [incidentId]);
  const data = incident.data;
  const created = data ? toMillis(data.createdAt) : null;
  const ack = data ? toMillis(data.acknowledgedAt) : null;
  const closed = data ? toMillis(data.resolvedAt) ?? toMillis(data.cancelledAt) : null;
  const nivel = data ? data.nivelEfectivo || data.nivel : "2";
  const delivered = events.data.find((event) => event.tipo === "NOTIFIED" && typeof event.deliveredCount === "number");
  return (
    <Screen id="incidentes" title="Detalle del incidente" actions={<Link className="button secondary" href="/incidentes/">Volver al listado</Link>}>
      <Notice value={notice} onDismiss={clear} />
      <AsyncState loading={incident.loading} error={incident.error} empty={!data} emptyText="El incidente no existe o no tienes acceso.">
        {data ? (
          <article className={`ficha nivel-${nivel}`}>
            <div className="ficha-cabeza">
              <div>
                <p className="row-actions"><LevelBadge nivel={data.nivel} efectivo={data.nivelEfectivo} /><StateBadge estado={data.estado} /><DispatchBadge status={data.fanoutStatus} /></p>
                <h2 className="placa-sala">{data.salaNombreSnapshot}</h2>
                <p className="placa-detalle">
                  {data.origen === "dispositivo" ? "Desde el botón físico de la sala" : <>Envía {data.nombreEmisorSnapshot} desde la <OriginLabel origen={data.origen} /></>}
                  , {formatDateTime(data.createdAt)}
                </p>
              </div>
              <IncidentActions incidentId={incidentId} estado={data.estado} onDone={ok} />
            </div>
            <dl className="cifras">
              <div>
                <dt>Hasta que alguien fue</dt>
                <dd className="tabular">{ack !== null ? formatElapsed(created, ack) : PENDING_STATES.includes(data.estado) ? `${formatElapsed(created, now)}…` : "Nadie"}</dd>
              </div>
              <div>
                <dt>Quién fue</dt>
                <dd>{data.acknowledgedByName ? `${data.acknowledgedByName}` : "Nadie aún"}<span className="cifra-nota">{data.acknowledgedByRole ? ROLE_LABELS[data.acknowledgedByRole] || data.acknowledgedByRole : ""}</span></dd>
              </div>
              <div>
                <dt>Aviso entregado a</dt>
                <dd className="tabular">{delivered ? `${delivered.deliveredCount} ${delivered.deliveredCount === 1 ? "teléfono" : "teléfonos"}` : "Sin registro"}</dd>
              </div>
              <div>
                <dt>Duración total</dt>
                <dd className="tabular">{closed !== null ? formatElapsed(created, closed) : ACTIVE_STATES.includes(data.estado) ? "En curso" : "—"}</dd>
              </div>
            </dl>
            {data.resolutionReason ? <p className="ficha-motivo"><strong>Motivo de resolución:</strong> «{data.resolutionReason}»</p> : null}
            {data.cancellationReason ? <p className="ficha-motivo"><strong>Motivo de cancelación:</strong> «{data.cancellationReason}»</p> : null}
            {data.clasificacion ? (
              <p className="ficha-tipo">
                <span className="chip-tipo">{TIPO_LABELS[data.clasificacion.tipo] || "Otro"}</span>
                {data.clasificacion.resumen ? <span>{data.clasificacion.resumen}</span> : null}
                <span className="hint">{data.clasificacion.origen === "ia" ? "Clasificada con IA a partir del texto de cierre." : "Clasificada por palabras clave del texto de cierre."}</span>
              </p>
            ) : null}
          </article>
        ) : null}
      </AsyncState>
      <h2>Línea de tiempo</h2>
      <AsyncState loading={events.loading} error={events.error} empty={!events.data.length} emptyText="Sin eventos registrados.">
        <ol className="linea-tiempo">
          {events.data.map((event) => {
            const signal = EVENT_SIGNAL[event.tipo] || {tono: "niebla" as const, patron: "hueca" as const};
            const detail = eventDetail(event);
            return (
              <li key={event.id} className={`hito hito-${event.tipo.toLowerCase()}`}>
                <span className="hito-desfase tabular">{offset(created, toMillis(event.at)) || " "}</span>
                <Senal tono={signal.tono} patron={signal.patron} />
                <div className="hito-cuerpo">
                  <strong>{EVENT_LABELS[event.tipo] || event.tipo}</strong>
                  {detail.length ? <span className="hito-detalle">{detail.join(", ")}</span> : null}
                  {event.reason ? <span className="hito-motivo">«{event.reason}»</span> : null}
                  <time className="hito-hora tabular">{formatDateTime(event.at)}</time>
                </div>
              </li>
            );
          })}
        </ol>
      </AsyncState>
    </Screen>
  );
}
