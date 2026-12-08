"use client";

import {useState, type FormEvent} from "react";
import {collection, limit, orderBy, query, where, type Timestamp} from "firebase/firestore";
import {AsyncState} from "@/components/AsyncState";
import {TarjetaBoton} from "@/components/TarjetaBoton";
import {Dialog, ReasonDialog} from "@/components/Dialog";
import {Notice, useNotice} from "@/components/Notice";
import {Screen} from "@/components/Shell";
import {call, errorMessage, useLiveQuery, useNow, type Row} from "@/lib/data";
import {firebase} from "@/lib/firebase";
import {EVENT_LABELS, formatDateTime} from "@/lib/format";
import {useDevices, useRooms, useSiteId, type Device} from "@/lib/queries";

type Provisioned = {deviceId: string; secreto: string};

export default function BotonesPage() {
  const devices = useDevices();
  const rooms = useRooms();
  const now = useNow(1000);
  const {notice, ok, fail, clear} = useNotice();
  const [provisioning, setProvisioning] = useState(false);
  const [secret, setSecret] = useState<Provisioned | null>(null);
  const [revoking, setRevoking] = useState<Row<Device> | null>(null);
  const [moving, setMoving] = useState<Row<Device> | null>(null);
  const [eventsOf, setEventsOf] = useState<string | null>(null);
  const roomName = (id: string) => rooms.data.find((room) => room.id === id)?.nombre || id;

  return (
    <Screen
      id="botones"
      title="Botones físicos"
      intro="Cada botón tiene su propio secreto. Al provisionarlo, el secreto se muestra una sola vez para cargarlo en el firmware."
      actions={<button type="button" className="button primary" onClick={() => setProvisioning(true)}>Provisionar botón</button>}
    >
      <Notice value={notice} onDismiss={clear} />
      {secret ? <SecretOnce value={secret} onClose={() => setSecret(null)} /> : null}
      <AsyncState loading={devices.loading} error={devices.error} empty={!devices.data.length} emptyText="Aún no hay botones provisionados.">
        <ul className="botones" aria-label="Botones de la sede">
          {devices.data.map((device) => (
            <TarjetaBoton key={device.id} device={device} sala={roomName(device.salaId)} now={now}>
              <button type="button" className="button secondary small" aria-expanded={eventsOf === device.id} onClick={() => setEventsOf(eventsOf === device.id ? null : device.id)}>
                Eventos<span className="sr-only"> de {device.nombre}</span>
              </button>
              {device.estado !== "revocado" ? (
                <>
                  <button type="button" className="button secondary small" onClick={() => setMoving(device)}>Cambiar sala<span className="sr-only"> de {device.nombre}</span></button>
                  <button type="button" className="button danger small" onClick={() => setRevoking(device)}>Revocar<span className="sr-only"> {device.nombre}</span></button>
                </>
              ) : null}
            </TarjetaBoton>
          ))}
        </ul>
      </AsyncState>
      {eventsOf ? <DeviceEvents deviceId={eventsOf} /> : null}
      {provisioning ? (
        <ProvisionDialog
          rooms={rooms.data.filter((room) => room.active !== false)}
          onClose={() => setProvisioning(false)}
          onDone={(result) => {
            setSecret(result);
            ok(`Botón ${result.deviceId} provisionado.`);
          }}
        />
      ) : null}
      {revoking ? (
        <ReasonDialog
          title={`Revocar ${revoking.nombre}`}
          description="El servidor rechazará el botón desde ahora y se destruirá su secreto. No se puede deshacer: para volver a usarlo hay que provisionar uno nuevo."
          actionLabel="Revocar botón"
          danger
          onClose={() => setRevoking(null)}
          onConfirm={async (motivo) => {
            try {
              const result = await call<{secretoDestruido: boolean}>("revocarDispositivo", {deviceId: revoking.id, motivo});
              if (result.secretoDestruido) {
                ok(`${revoking.nombre} quedó revocado y su secreto fue destruido.`);
              } else {
                fail(`${revoking.nombre} quedó revocado, pero el secreto no se pudo destruir. Vuelve a revocarlo para reintentar.`);
              }
            } catch (caught) {
              throw new Error(errorMessage(caught));
            }
          }}
        />
      ) : null}
      {moving ? (
        <MoveDialog
          device={moving}
          rooms={rooms.data.filter((room) => room.active !== false)}
          onClose={() => setMoving(null)}
          onDone={(text) => ok(text)}
        />
      ) : null}
    </Screen>
  );
}

function SecretOnce({value, onClose}: {value: Provisioned; onClose: () => void}) {
  return (
    <div className="card" role="status">
      <h2>Secreto del botón {value.deviceId}</h2>
      <p><strong>Se muestra una sola vez.</strong> Cópialo ahora en <code>include/config.h</code> del firmware. No lo guardes en notas, chats ni fotos.</p>
      <p className="secret-box">
        #define DEVICE_ID &quot;{value.deviceId}&quot;<br />
        #define DEVICE_SECRET &quot;{value.secreto}&quot;
      </p>
      <button type="button" className="button primary" onClick={onClose}>Ya lo copié: ocultar</button>
    </div>
  );
}

function ProvisionDialog({rooms, onClose, onDone}: {
  rooms: Row<{nombre: string}>[];
  onClose: () => void;
  onDone: (result: Provisioned) => void;
}) {
  const [nombre, setNombre] = useState("");
  const [salaId, setSalaId] = useState(rooms[0]?.id || "");
  const [deviceId, setDeviceId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!nombre.trim() || !salaId) return setError("Indica el nombre y la sala.");
    if (deviceId && !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(deviceId)) return setError("El identificador solo admite letras, números, guion y guion bajo.");
    setBusy(true);
    setError(null);
    try {
      const result = await call<Provisioned>("provisionarDispositivo", {nombre: nombre.trim(), salaId, ...(deviceId ? {deviceId} : {})});
      onDone(result);
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }
  return (
    <Dialog title="Provisionar botón" onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="b-nombre">Nombre</label>
          <input id="b-nombre" value={nombre} maxLength={80} placeholder="Botón sala 101" onChange={(event) => setNombre(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="b-sala">Sala donde se instala</label>
          {rooms.length ? (
            <select id="b-sala" value={salaId} onChange={(event) => setSalaId(event.target.value)}>
              {rooms.map((room) => <option key={room.id} value={room.id}>{room.nombre}</option>)}
            </select>
          ) : <p className="field-error">Primero crea una sala activa en «Sede y salas».</p>}
        </div>
        <div className="field">
          <label htmlFor="b-id">Identificador (opcional)</label>
          <span id="b-id-ayuda" className="hint">Si lo dejas vacío, se genera uno.</span>
          <input id="b-id" value={deviceId} maxLength={64} aria-describedby="b-id-ayuda" onChange={(event) => setDeviceId(event.target.value)} />
        </div>
        {error ? <p className="field-error" role="alert">{error}</p> : null}
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose} disabled={busy}>Volver</button>
          <button type="submit" className="button primary" disabled={busy || !rooms.length}>{busy ? "Provisionando…" : "Provisionar"}</button>
        </div>
      </form>
    </Dialog>
  );
}

function MoveDialog({device, rooms, onClose, onDone}: {
  device: Row<Device>;
  rooms: Row<{nombre: string}>[];
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const [salaId, setSalaId] = useState(device.salaId);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await call("actualizarDispositivo", {deviceId: device.id, salaId});
      onDone(`${device.nombre} quedó asignado a otra sala.`);
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }
  return (
    <Dialog title={`Cambiar la sala de ${device.nombre}`} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="m-sala">Sala</label>
          <select id="m-sala" value={salaId} onChange={(event) => setSalaId(event.target.value)}>
            {rooms.map((room) => <option key={room.id} value={room.id}>{room.nombre}</option>)}
          </select>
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

type DeviceEvent = {tipo: string; at: Timestamp; origen: string; motivo?: string; nota?: string; detalle?: string};

function DeviceEvents({deviceId}: {deviceId: string}) {
  const site = useSiteId();
  const events = useLiveQuery<DeviceEvent>(() => site ? query(
      collection(firebase().db, "dispositivos", deviceId, "eventos"),
      where("sedeId", "==", site),
      orderBy("at", "desc"),
      limit(50),
  ) : null, [site, deviceId]);
  return (
    <section aria-labelledby="eventos-boton">
      <h2 id="eventos-boton">Eventos de <code>{deviceId}</code></h2>
      <AsyncState loading={events.loading} error={events.error} empty={!events.data.length} emptyText="Sin eventos.">
        <ol className="timeline">
          {events.data.map((event) => (
            <li key={event.id}>
              <time>{formatDateTime(event.at)}</time>
              <strong>{EVENT_LABELS[event.tipo] || event.tipo}</strong>
              {event.origen === "barrido" ? ", detectado por el barrido" : ""}
              {event.motivo ? `: «${event.motivo}»` : ""}
              {event.nota ? `: «${event.nota}»` : ""}
            </li>
          ))}
        </ol>
      </AsyncState>
    </section>
  );
}
