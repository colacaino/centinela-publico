"use client";

import {useState, type FormEvent} from "react";
import {doc} from "firebase/firestore";
import {AsyncState} from "@/components/AsyncState";
import {Dialog} from "@/components/Dialog";
import {Notice, useNotice} from "@/components/Notice";
import {Screen} from "@/components/Shell";
import {call, errorMessage, useLiveDoc, type Row} from "@/lib/data";
import {firebase} from "@/lib/firebase";
import {LEVEL_LABELS, RECEIVER_ROLES, ROLE_LABELS} from "@/lib/format";
import {useRooms, useSiteConfig, useSiteId, useUsers, type Room, type SiteConfig} from "@/lib/queries";
import {matrixErrors, periodErrors, retentionErrors, type Matrix} from "@/lib/validation";

export default function SedesPage() {
  const {notice, ok, fail, clear} = useNotice();
  return (
    <Screen id="sedes" title="Sede y salas" intro="Datos de la sede, catálogo de salas y matriz de niveles. Las salas no se eliminan: se desactivan.">
      <Notice value={notice} onDismiss={clear} />
      <SiteForm ok={ok} fail={fail} />
      <Rooms ok={ok} fail={fail} />
      <ConfigForm ok={ok} fail={fail} />
    </Screen>
  );
}

type Feedback = {ok: (text: string) => void; fail: (text: string) => void};

function SiteForm({ok, fail}: Feedback) {
  const site = useSiteId();
  const sede = useLiveDoc<{nombre?: string; direccion?: string | null}>(() => (site ? doc(firebase().db, "sedes", site) : null), [site]);
  return (
    <>
      <h2>Sede</h2>
      <AsyncState loading={sede.loading} error={sede.error}>
        <SiteFields key={`${sede.data?.nombre}|${sede.data?.direccion}`} initial={sede.data} ok={ok} fail={fail} />
      </AsyncState>
    </>
  );
}

function SiteFields({initial, ok, fail}: Feedback & {initial: {nombre?: string; direccion?: string | null} | null}) {
  const [nombre, setNombre] = useState(initial?.nombre || "");
  const [direccion, setDireccion] = useState(initial?.direccion || "");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!nombre.trim()) return fail("El nombre de la sede es obligatorio.");
    try {
      await call("guardarSede", {nombre: nombre.trim(), direccion: direccion.trim() || null});
      ok("Datos de la sede guardados.");
    } catch (caught) {
      fail(errorMessage(caught));
    }
  }
  return (
    <form className="form-grid card" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="sede-nombre">Nombre</label>
        <input id="sede-nombre" value={nombre} maxLength={120} onChange={(event) => setNombre(event.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="sede-direccion">Dirección (opcional)</label>
        <input id="sede-direccion" value={direccion} maxLength={160} onChange={(event) => setDireccion(event.target.value)} />
      </div>
      <button type="submit" className="button primary">Guardar sede</button>
    </form>
  );
}

function Rooms({ok, fail}: Feedback) {
  const rooms = useRooms();
  const [editing, setEditing] = useState<Row<Room> | "nueva" | null>(null);
  async function toggle(room: Row<Room>) {
    try {
      await call("guardarSala", {salaId: room.id, nombre: room.nombre, piso: room.piso || null, edificio: room.edificio || null, active: !room.active});
      ok(room.active ? `Sala ${room.nombre} desactivada.` : `Sala ${room.nombre} activada.`);
    } catch (caught) {
      fail(errorMessage(caught));
    }
  }
  return (
    <>
      <div className="screen-head">
        <h2>Salas</h2>
        <button type="button" className="button primary" onClick={() => setEditing("nueva")}>Nueva sala</button>
      </div>
      <AsyncState loading={rooms.loading} error={rooms.error} empty={!rooms.data.length} emptyText="Aún no hay salas. Crea la primera.">
        <div className="table-wrap">
          <table>
            <caption>Catálogo de salas: la app y los botones usan estos identificadores</caption>
            <thead>
              <tr><th scope="col">Nombre</th><th scope="col">Piso</th><th scope="col">Edificio</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr>
            </thead>
            <tbody>
              {rooms.data.map((room) => (
                <tr key={room.id}>
                  <td>{room.nombre}</td>
                  <td>{room.piso || "—"}</td>
                  <td>{room.edificio || "—"}</td>
                  <td>{room.active === false ? "Inactiva" : "Activa"}</td>
                  <td>
                    <div className="row-actions">
                      <button type="button" className="button secondary small" onClick={() => setEditing(room)}>Editar<span className="sr-only"> {room.nombre}</span></button>
                      <button type="button" className="button secondary small" onClick={() => toggle(room)}>
                        {room.active === false ? "Activar" : "Desactivar"}<span className="sr-only"> {room.nombre}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AsyncState>
      {editing ? <RoomDialog room={editing === "nueva" ? null : editing} onClose={() => setEditing(null)} ok={ok} /> : null}
    </>
  );
}

function RoomDialog({room, onClose, ok}: {room: Row<Room> | null; onClose: () => void; ok: (text: string) => void}) {
  const [nombre, setNombre] = useState(room?.nombre || "");
  const [piso, setPiso] = useState(room?.piso || "");
  const [edificio, setEdificio] = useState(room?.edificio || "");
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!nombre.trim()) return setError("El nombre es obligatorio.");
    try {
      await call("guardarSala", {
        ...(room ? {salaId: room.id} : {}),
        nombre: nombre.trim(),
        piso: piso.trim() || null,
        edificio: edificio.trim() || null,
        active: room ? room.active !== false : true,
      });
      ok(room ? `Sala ${nombre.trim()} actualizada.` : `Sala ${nombre.trim()} creada.`);
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }
  return (
    <Dialog title={room ? `Editar ${room.nombre}` : "Nueva sala"} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="sala-nombre">Nombre</label>
          <input id="sala-nombre" value={nombre} maxLength={120} onChange={(event) => setNombre(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="sala-piso">Piso</label>
          <input id="sala-piso" value={piso} maxLength={40} onChange={(event) => setPiso(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="sala-edificio">Edificio</label>
          <input id="sala-edificio" value={edificio} maxLength={80} onChange={(event) => setEdificio(event.target.value)} />
        </div>
        {error ? <p className="field-error" role="alert">{error}</p> : null}
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose}>Volver</button>
          <button type="submit" className="button primary">Guardar</button>
        </div>
      </form>
    </Dialog>
  );
}

function ConfigForm({ok, fail}: Feedback) {
  const config = useSiteConfig();
  return (
    <>
      <h2>Matriz de niveles y plazos</h2>
      <AsyncState loading={config.loading} error={config.error} empty={!config.data} emptyText="La sede aún no tiene configuración; se crea al abrir la primera ventana.">
        {config.data ? <ConfigFields key={JSON.stringify(config.data)} initial={config.data} ok={ok} fail={fail} /> : null}
      </AsyncState>
    </>
  );
}

function ConfigFields({initial, ok, fail}: Feedback & {initial: SiteConfig}) {
  const users = useUsers();
  const [draft, setDraft] = useState<SiteConfig>(initial);
  const [errors, setErrors] = useState<string[]>([]);
  function toggleRole(level: string, role: string) {
    const current = draft.matriz[level] || [];
    const next = current.includes(role) ? current.filter((item) => item !== role) : [...current, role];
    setDraft({...draft, matriz: {...draft.matriz, [level]: next}});
  }
  function toggleUid(field: "contraparteUids" | "piseUids", uid: string) {
    const list = draft[field] || [];
    setDraft({...draft, [field]: list.includes(uid) ? list.filter((item) => item !== uid) : [...list, uid]});
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    const problems = [
      ...matrixErrors(draft.matriz as Matrix),
      ...periodErrors(draft.escalamientoSeg, draft.vencimientoSeg),
      ...retentionErrors(draft.retencionDias),
    ];
    setErrors(problems);
    if (problems.length) return;
    try {
      await call("actualizarConfiguracion", {
        matriz: draft.matriz,
        escalamientoSeg: draft.escalamientoSeg,
        vencimientoSeg: draft.vencimientoSeg,
        retencionDias: draft.retencionDias,
        contraparteUids: draft.contraparteUids || [],
        piseUids: draft.piseUids || [],
      });
      ok("Matriz y plazos guardados. Se aplican a las alertas nuevas.");
    } catch (caught) {
      fail(errorMessage(caught));
    }
  }
  const people = users.data.filter((user) => user.active);
  return (
          <form className="card" onSubmit={submit} noValidate aria-describedby={errors.length ? "config-errores" : undefined}>
            {(["1", "2", "3"] as const).map((level) => (
              <fieldset key={level}>
                <legend>{LEVEL_LABELS[level]} (nivel {level}): quién recibe</legend>
                <div className="checks">
                  {RECEIVER_ROLES.map((role) => (
                    <label key={role}>
                      <input type="checkbox" checked={(draft.matriz[level] || []).includes(role)} onChange={() => toggleRole(level, role)} />
                      {ROLE_LABELS[role]}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            <div className="form-grid">
              <div className="field">
                <label htmlFor="cfg-esc">Escalar sin atención a los (segundos)</label>
                <input id="cfg-esc" type="number" min={30} max={600} value={draft.escalamientoSeg} onChange={(event) => setDraft({...draft, escalamientoSeg: Number(event.target.value)})} />
              </div>
              <div className="field">
                <label htmlFor="cfg-ven">Vencer sin atención a los (segundos)</label>
                <input id="cfg-ven" type="number" min={60} max={3600} value={draft.vencimientoSeg} onChange={(event) => setDraft({...draft, vencimientoSeg: Number(event.target.value)})} />
              </div>
              <div className="field">
                <label htmlFor="cfg-ret">Conservar registros (días)</label>
                <input id="cfg-ret" type="number" min={1} max={3650} value={draft.retencionDias} onChange={(event) => setDraft({...draft, retencionDias: Number(event.target.value)})} />
              </div>
            </div>
            <fieldset>
              <legend>Contraparte (recibe avisos de intentos y botones)</legend>
              <AsyncState loading={users.loading} error={users.error} empty={!people.length} emptyText="No hay usuarios activos.">
                <div className="checks">
                  {people.map((user) => (
                    <label key={user.id}>
                      <input type="checkbox" checked={(draft.contraparteUids || []).includes(user.id)} onChange={() => toggleUid("contraparteUids", user.id)} />
                      {user.nombre} ({ROLE_LABELS[user.role] || user.role})
                    </label>
                  ))}
                </div>
              </AsyncState>
            </fieldset>
            <fieldset>
              <legend>Responsables del PISE</legend>
              <div className="checks">
                {people.map((user) => (
                  <label key={user.id}>
                    <input type="checkbox" checked={(draft.piseUids || []).includes(user.id)} onChange={() => toggleUid("piseUids", user.id)} />
                    {user.nombre}
                  </label>
                ))}
              </div>
            </fieldset>
            {errors.length ? (
              <ul id="config-errores" className="field-error" role="alert">
                {errors.map((item) => <li key={item}>{item}</li>)}
              </ul>
            ) : null}
            <button type="submit" className="button primary">Guardar matriz y plazos</button>
          </form>
  );
}
