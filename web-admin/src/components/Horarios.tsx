"use client";

import {useState, type FormEvent} from "react";
import {collection, query, where} from "firebase/firestore";
import {AsyncState} from "@/components/AsyncState";
import {call, errorMessage, useLiveQuery} from "@/lib/data";
import {firebase} from "@/lib/firebase";
import {describirDias, DIAS, type Horario} from "@/lib/horarios";
import {useSiteId} from "@/lib/queries";

type Props = {onOk: (text: string) => void; onFail: (text: string) => void};

const VACIO = {descripcion: "", dias: [1, 2, 3, 4, 5], desde: "08:00", hasta: "13:00", vigencia: "siempre", vigenteHasta: ""};

// Horarios de simulacro, como una alarma: se configuran una vez y abren la ventana solos.
export function Horarios({onOk, onFail}: Props) {
  const site = useSiteId();
  const horarios = useLiveQuery<Horario>(() => site ? query(
      collection(firebase().db, "horariosSimulacro"),
      where("sedeId", "==", site),
  ) : null, [site]);
  const [form, setForm] = useState(VACIO);
  const [editando, setEditando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function ejecutar(nombre: string, data: Record<string, unknown>, texto: string) {
    setOcupado(true);
    try {
      await call(nombre, data);
      onOk(texto);
      return true;
    } catch (caught) {
      onFail(errorMessage(caught));
      return false;
    } finally {
      setOcupado(false);
    }
  }

  function editar(horario: Horario & {id: string}) {
    setEditando(horario.id);
    setForm({
      descripcion: horario.descripcion,
      dias: horario.dias,
      desde: horario.desde,
      hasta: horario.hasta,
      vigencia: horario.vigenteHasta ? "hasta" : "siempre",
      vigenteHasta: horario.vigenteHasta || "",
    });
    setError(null);
  }

  async function guardar(event: FormEvent) {
    event.preventDefault();
    if (!form.descripcion.trim()) return setError("Ponle un nombre al horario (por ejemplo, «Jornada de mañana»).");
    if (!form.dias.length) return setError("Elige al menos un día.");
    if (form.hasta <= form.desde) return setError("La hora de término debe ser posterior a la de inicio.");
    if (form.vigencia === "hasta" && !form.vigenteHasta) return setError("Indica hasta qué fecha funciona.");
    setError(null);
    const data = {
      ...(editando ? {horarioId: editando} : {}),
      descripcion: form.descripcion.trim(),
      dias: form.dias,
      desde: form.desde,
      hasta: form.hasta,
      vigenteHasta: form.vigencia === "hasta" ? form.vigenteHasta : null,
    };
    if (await ejecutar("guardarHorario", data, editando ? "Horario actualizado." : "Horario creado. La ventana se abrirá sola en cada día y hora indicados.")) {
      setForm(VACIO);
      setEditando(null);
    }
  }

  const alternar = (dia: number) => setForm((actual) => ({
    ...actual,
    dias: actual.dias.includes(dia) ? actual.dias.filter((d) => d !== dia) : [...actual.dias, dia].sort(),
  }));

  return (
    <section className="card horarios" aria-labelledby="horarios-titulo">
      <h2 id="horarios-titulo">Horarios de simulacro</h2>
      <p className="hint">Como una alarma: elige los días y las horas, y la ventana se abre y se cierra sola. Pausa el horario cuando no quieras simulacros (por ejemplo, en vacaciones).</p>
      <AsyncState loading={horarios.loading} error={horarios.error} empty={!horarios.data.length} emptyText="Aún no hay horarios. Crea el primero abajo.">
        <ul className="horarios-lista">
          {horarios.data.map((horario) => {
            const pausado = horario.estado === "PAUSADO";
            return (
              <li key={horario.id} className={pausado ? "pausado" : ""}>
                <div>
                  <strong>{horario.descripcion}</strong>
                  <span className="horario-detalle">{describirDias(horario.dias)} · {horario.desde} a {horario.hasta} · {horario.vigenteHasta ? `hasta el ${horario.vigenteHasta.split("-").reverse().join("/")}` : "sin fecha de término"}</span>
                </div>
                <span className={`badge ${pausado ? "window-cerrada" : "window-abierta"}`}>{pausado ? "Pausado" : "Activo"}</span>
                <div className="horario-acciones">
                  <button type="button" className="button secondary small" disabled={ocupado}
                    onClick={() => ejecutar("estadoHorario", {horarioId: horario.id, pausar: !pausado}, pausado ? "Horario reanudado." : "Horario pausado. Si había una ventana abierta, se cerró.")}>
                    {pausado ? "Reanudar" : "Pausar"}<span className="sr-only"> {horario.descripcion}</span>
                  </button>
                  <button type="button" className="button secondary small" disabled={ocupado} onClick={() => editar(horario)}>
                    Editar<span className="sr-only"> {horario.descripcion}</span>
                  </button>
                  <button type="button" className="button danger small" disabled={ocupado}
                    onClick={() => window.confirm(`¿Eliminar el horario «${horario.descripcion}»?`) && ejecutar("eliminarHorario", {horarioId: horario.id}, "Horario eliminado.")}>
                    Eliminar<span className="sr-only"> {horario.descripcion}</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </AsyncState>

      <form onSubmit={guardar} noValidate aria-labelledby="horario-form-titulo" className="horario-form">
        <h3 id="horario-form-titulo">{editando ? "Editar horario" : "Nuevo horario"}</h3>
        <div className="field">
          <label htmlFor="h-desc">Nombre</label>
          <input id="h-desc" value={form.descripcion} maxLength={240} placeholder="Por ejemplo: Jornada de mañana"
            onChange={(event) => setForm({...form, descripcion: event.target.value})} />
        </div>
        <fieldset>
          <legend>Días</legend>
          <div className="dias">
            {DIAS.map((dia) => (
              <button key={dia.n} type="button" className={`dia ${form.dias.includes(dia.n) ? "activo" : ""}`}
                aria-pressed={form.dias.includes(dia.n)} aria-label={dia.nombre} onClick={() => alternar(dia.n)}>
                {dia.corto}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="h-desde">Desde</label>
            <input id="h-desde" type="time" value={form.desde} onChange={(event) => setForm({...form, desde: event.target.value})} />
          </div>
          <div className="field">
            <label htmlFor="h-hasta">Hasta</label>
            <input id="h-hasta" type="time" value={form.hasta} onChange={(event) => setForm({...form, hasta: event.target.value})} />
          </div>
          <div className="field">
            <label htmlFor="h-vig">Funciona</label>
            <select id="h-vig" value={form.vigencia} onChange={(event) => setForm({...form, vigencia: event.target.value})}>
              <option value="siempre">Siempre, hasta que lo pause</option>
              <option value="hasta">Hasta una fecha</option>
            </select>
          </div>
          {form.vigencia === "hasta" ? (
            <div className="field">
              <label htmlFor="h-fecha">Hasta el</label>
              <input id="h-fecha" type="date" value={form.vigenteHasta} onChange={(event) => setForm({...form, vigenteHasta: event.target.value})} />
            </div>
          ) : null}
        </div>
        {error ? <p className="field-error" role="alert">{error}</p> : null}
        <p className="horario-botones">
          <button type="submit" className="button primary" disabled={ocupado}>{editando ? "Guardar cambios" : "Crear horario"}</button>
          {editando ? <button type="button" className="button secondary" onClick={() => { setEditando(null); setForm(VACIO); }}>Cancelar</button> : null}
        </p>
      </form>
    </section>
  );
}
