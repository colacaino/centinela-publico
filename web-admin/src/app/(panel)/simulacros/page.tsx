"use client";

import Link from "next/link";
import {Suspense, useState, type FormEvent} from "react";
import {useSearchParams} from "next/navigation";
import {collection, limit, orderBy, query, where} from "firebase/firestore";
import {AsyncState} from "@/components/AsyncState";
import {Horarios} from "@/components/Horarios";
import {InformeSimulacro} from "@/components/InformeSimulacro";
import {WindowBadge} from "@/components/Badges";
import {Notice, useNotice} from "@/components/Notice";
import {Screen} from "@/components/Shell";
import {call, errorMessage, useLiveQuery, useNow} from "@/lib/data";
import {firebase} from "@/lib/firebase";
import {formatDateTime, fromLocalInput, LEVEL_LABELS, toLocalInput} from "@/lib/format";
import {canSee} from "@/lib/permissions";
import {useRooms, useSiteId, windowIsOpen, type Window} from "@/lib/queries";
import {useSession} from "@/lib/session";

const HOUR = 3_600_000;

export default function SimulacrosPage() {
  return (
    <Suspense fallback={<p className="state state-loading" role="status">Cargando…</p>}>
      <SimulacrosRouter />
    </Suspense>
  );
}

// El export estático no admite rutas dinámicas: el informe usa ?informe=.
function SimulacrosRouter() {
  const {claims} = useSession();
  const informe = useSearchParams().get("informe");
  if (informe && canSee(claims, "simulacros")) return <InformeSimulacro ventanaId={informe} />;
  return <Simulacros />;
}

// Una ventana terminó si se cerró o ya pasó su fin: entonces tiene encuesta e informe.
function ended(window: Window, now: number): boolean {
  return window.estado === "CERRADA" || (window.estado === "ABIERTA" && window.fin.toMillis() <= now);
}

// CU-17 y SP2.4: solo con una ventana abierta se puede emitir (HU-36).
function Simulacros() {
  const site = useSiteId();
  const now = useNow(5000);
  const {notice, ok, fail, clear} = useNotice();
  const history = useLiveQuery<Window>(() => site ? query(
      collection(firebase().db, "ventanasSimulacro"),
      where("sedeId", "==", site),
      orderBy("inicio", "desc"),
      limit(50),
  ) : null, [site]);
  const open = history.data.find((window) => windowIsOpen(window, now));

  async function run(name: string, data: Record<string, unknown>, text: string) {
    try {
      await call(name, data);
      ok(text);
      return true;
    } catch (caught) {
      fail(errorMessage(caught));
      return false;
    }
  }

  return (
    <Screen id="simulacros" title="Simulacros" intro="Fuera de una ventana abierta, la app y los botones no emiten y muestran «Usa el canal habitual». Al terminar cada simulacro, el personal responde una encuesta y queda su informe.">
      <Notice value={notice} onDismiss={clear} />
      {open ? (
        <div className="banner abierta" role="status">
          <p>{open.horarioId ? "Ventana abierta por horario" : "Ventana abierta"}: «{open.descripcion}», hasta las {formatDateTime(open.fin)}.</p>
          <button type="button" className="button danger" onClick={() => run("cerrarVentana", {ventanaId: open.id}, open.horarioId ? "Ventana cerrada por hoy. El horario sigue activo para los próximos días." : "Ventana cerrada. La emisión quedó bloqueada.")}>
            {open.horarioId ? "Cerrar por hoy" : "Cerrar ventana ahora"}
          </button>
        </div>
      ) : (
        <OpenNow onOpen={(descripcion, minutes) => run("abrirVentana", {descripcion, finMillis: Date.now() + minutes * 60_000}, "Ventana abierta. Ya se puede emitir en modo simulacro.")} />
      )}
      <Horarios onOk={ok} onFail={fail} />
      <PlanForm onPlan={(descripcion, inicioMillis, finMillis, plan) => run("planificarVentana", {descripcion, inicioMillis, finMillis, ...plan}, "Simulacro planificado.")} />
      <h2>Historial</h2>
      <AsyncState loading={history.loading} error={history.error} empty={!history.data.length} emptyText="Aún no hay simulacros.">
        <div className="table-wrap">
          <table>
            <caption>Ventanas de simulacro, de la más reciente a la más antigua</caption>
            <thead>
              <tr><th scope="col">Descripción</th><th scope="col">Inicio</th><th scope="col">Fin</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr>
            </thead>
            <tbody>
              {history.data.map((window) => (
                <tr key={window.id}>
                  <td>
                    {window.descripcion}
                    {window.nivelEsperado || window.participantes?.salaIds?.length ? (
                      <span className="hint plan-resumen">
                        {window.nivelEsperado ? `Nivel esperado: ${LEVEL_LABELS[window.nivelEsperado]}. ` : ""}
                        {window.participantes?.salaIds?.length ? `${window.participantes.salaIds.length} salas participantes.` : ""}
                      </span>
                    ) : null}
                  </td>
                  <td>{formatDateTime(window.inicio)}</td>
                  <td>{formatDateTime(window.fin)}</td>
                  <td><WindowBadge estado={window.estado === "ABIERTA" && window.inicio.toMillis() > now ? "PROGRAMADA" : window.estado} /></td>
                  <td>
                    {window.estado === "PLANIFICADA" && window.fin.toMillis() > now && !open ? (
                      <button type="button" className="button primary small" onClick={() => run("abrirVentana", {ventanaId: window.id}, "Ventana planificada abierta.")}>
                        Abrir<span className="sr-only"> {window.descripcion}</span>
                      </button>
                    ) : null}
                    {ended(window, now) ? (
                      <Link className="button secondary small" href={`/simulacros/?informe=${window.id}`}>
                        Ver informe<span className="sr-only"> de {window.descripcion}</span>
                      </Link>
                    ) : null}
                    {window.estado === "ABIERTA" && !ended(window, now) && window.inicio.toMillis() <= now ? (
                      <button type="button" className="button danger small" onClick={() => run("cerrarVentana", {ventanaId: window.id}, "Ventana cerrada.")}>
                        Cerrar<span className="sr-only"> {window.descripcion}</span>
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AsyncState>
    </Screen>
  );
}

function OpenNow({onOpen}: {onOpen: (descripcion: string, minutes: number) => Promise<boolean>}) {
  const [descripcion, setDescripcion] = useState("");
  const [minutes, setMinutes] = useState(60);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!descripcion.trim()) return setError("Describe el simulacro (por ejemplo, «Simulacro 1, grupo reducido»).");
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 720) return setError("La duración debe estar entre 5 y 720 minutos.");
    setError(null);
    if (await onOpen(descripcion.trim(), minutes)) setDescripcion("");
  }
  return (
    <form className="card" onSubmit={submit} noValidate aria-labelledby="abrir-titulo">
      <h2 id="abrir-titulo">Abrir una ventana ahora</h2>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="v-desc">Descripción</label>
          <input id="v-desc" value={descripcion} maxLength={240} onChange={(event) => setDescripcion(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="v-min">Duración (minutos)</label>
          <input id="v-min" type="number" min={5} max={720} value={minutes} onChange={(event) => setMinutes(Number(event.target.value))} />
        </div>
        <button type="submit" className="button primary">Abrir ventana</button>
      </div>
      {error ? <p className="field-error" role="alert">{error}</p> : null}
    </form>
  );
}

type Plan = {nivelEsperado: string | null; participantes: {roles: string[]; salaIds: string[]}};

const PLAN_ROLES = [
  {clave: "docente", etiqueta: "Docentes"},
  {clave: "inspector", etiqueta: "Inspectoría"},
  {clave: "convivencia", etiqueta: "Convivencia"},
  {clave: "direccion", etiqueta: "Dirección"},
];

// HU-25: el plan no restringe la emisión; orienta el informe y la encuesta.
type Propuesta = {
  propuesta: {descripcion: string; escenario: string; nivelEsperado: string; salaIds: string[]; salas: {id: string; nombre: string}[]; objetivos: string[]; porque: string};
  origen: "ia" | "reglas";
  basadoEn: {simulacros: number; alertas: number; dias: number};
};

function PlanForm({onPlan}: {onPlan: (descripcion: string, inicio: number, fin: number, plan: Plan) => Promise<boolean>}) {
  const rooms = useRooms();
  const [descripcion, setDescripcion] = useState("");
  const [inicio, setInicio] = useState(() => toLocalInput(Date.now() + 24 * HOUR));
  const [fin, setFin] = useState(() => toLocalInput(Date.now() + 25 * HOUR));
  const [nivel, setNivel] = useState("");
  const [roles, setRoles] = useState<string[]>(PLAN_ROLES.map((role) => role.clave));
  const [todasLasSalas, setTodasLasSalas] = useState(true);
  const [salas, setSalas] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [propuesta, setPropuesta] = useState<Propuesta | null>(null);
  const [proponiendo, setProponiendo] = useState(false);
  const activas = rooms.data.filter((room) => room.active !== false);
  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  // Cierra el ciclo: con lo que mostraron los simulacros anteriores, la IA (o las reglas,
  // sin clave) propone el siguiente. Solo rellena el formulario: la decisión es de dirección.
  async function proponer() {
    setProponiendo(true);
    setError(null);
    try {
      const result = await call<Propuesta>("proponerSimulacro", {});
      setPropuesta(result);
      setDescripcion(result.propuesta.descripcion);
      setNivel(result.propuesta.nivelEsperado || "");
      if (result.propuesta.salaIds.length) {
        setTodasLasSalas(false);
        setSalas(result.propuesta.salaIds);
      }
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setProponiendo(false);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    const start = fromLocalInput(inicio);
    const end = fromLocalInput(fin);
    if (!descripcion.trim()) return setError("Describe el simulacro.");
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return setError("El fin debe ser posterior al inicio.");
    if (end - start > 12 * HOUR) return setError("Una ventana dura como máximo 12 horas.");
    if (end <= Date.now()) return setError("La ventana debe terminar en el futuro.");
    if (!roles.length) return setError("Elige al menos un rol participante.");
    if (!todasLasSalas && !salas.length) return setError("Elige al menos una sala o marca «Todas las salas».");
    setError(null);
    const plan: Plan = {
      nivelEsperado: nivel || null,
      participantes: {roles: roles.length === PLAN_ROLES.length ? [] : roles, salaIds: todasLasSalas ? [] : salas},
    };
    if (await onPlan(descripcion.trim(), start, end, plan)) {
      setDescripcion("");
      setSalas([]);
      setTodasLasSalas(true);
    }
  }
  return (
    <form className="card plan" onSubmit={submit} noValidate aria-labelledby="plan-titulo">
      <div className="plan-cabeza">
        <h2 id="plan-titulo">Planificar un simulacro</h2>
        <button type="button" className="button secondary" disabled={proponiendo} onClick={proponer}>
          {proponiendo ? "Analizando simulacros anteriores…" : "Proponer el próximo simulacro"}
        </button>
      </div>
      <p className="hint">El plan no limita quién puede pedir apoyo: sirve para que el informe compare lo esperado con lo que pasó y para enviar la encuesta a quienes participaron.</p>
      {propuesta ? (
        <aside className="propuesta" aria-labelledby="propuesta-titulo">
          <h3 id="propuesta-titulo">{propuesta.propuesta.descripcion}</h3>
          <p>{propuesta.propuesta.escenario}</p>
          {propuesta.propuesta.objetivos.length ? (
            <ul>{propuesta.propuesta.objetivos.map((objetivo) => <li key={objetivo}>{objetivo}</li>)}</ul>
          ) : null}
          <p className="propuesta-porque">{propuesta.propuesta.porque}</p>
          <p className="hint">
            {propuesta.origen === "ia" ? "Propuesta de Claude Haiku" : "Propuesta automática por reglas"} a partir de {propuesta.basadoEn.simulacros} {propuesta.basadoEn.simulacros === 1 ? "simulacro anterior" : "simulacros anteriores"} y {propuesta.basadoEn.alertas} alertas de los últimos {propuesta.basadoEn.dias} días.
            {" "}Ya quedó en el formulario: revísala y ajusta lo que quieras.
          </p>
        </aside>
      ) : null}
      <div className="form-grid">
        <div className="field">
          <label htmlFor="p-desc">Escenario</label>
          <input id="p-desc" value={descripcion} maxLength={240} placeholder="Por ejemplo: incendio en el laboratorio" onChange={(event) => setDescripcion(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="p-ini">Inicio</label>
          <input id="p-ini" type="datetime-local" value={inicio} onChange={(event) => setInicio(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="p-fin">Fin</label>
          <input id="p-fin" type="datetime-local" value={fin} onChange={(event) => setFin(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="p-nivel">Nivel esperado</label>
          <select id="p-nivel" value={nivel} onChange={(event) => setNivel(event.target.value)}>
            <option value="">Sin definir</option>
            {Object.entries(LEVEL_LABELS).map(([key, label]) => <option key={key} value={key}>{label} (nivel {key})</option>)}
          </select>
        </div>
      </div>
      <fieldset>
        <legend>Roles que participan</legend>
        <div className="checks">
          {PLAN_ROLES.map((role) => (
            <label key={role.clave}><input type="checkbox" checked={roles.includes(role.clave)} onChange={() => setRoles(toggle(roles, role.clave))} />{role.etiqueta}</label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Salas que participan</legend>
        <div className="checks">
          <label><input type="checkbox" checked={todasLasSalas} onChange={() => setTodasLasSalas(!todasLasSalas)} />Todas las salas</label>
        </div>
        {!todasLasSalas ? (
          <div className="checks salas-plan">
            {activas.map((room) => (
              <label key={room.id}><input type="checkbox" checked={salas.includes(room.id)} onChange={() => setSalas(toggle(salas, room.id))} />{room.nombre}</label>
            ))}
          </div>
        ) : null}
      </fieldset>
      {error ? <p className="field-error" role="alert">{error}</p> : null}
      <p><button type="submit" className="button primary">Planificar simulacro</button></p>
    </form>
  );
}
