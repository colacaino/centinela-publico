"use client";

import {Fragment, useCallback, useEffect, useState, type FormEvent} from "react";
import {AsyncState} from "@/components/AsyncState";
import {Notice, useNotice} from "@/components/Notice";
import {Screen} from "@/components/Shell";
import {sendAccessLink} from "@/lib/accountLinks";
import {call, errorMessage} from "@/lib/data";
import {formatDateTime, ROLE_LABELS} from "@/lib/format";

type Sede = {
  sedeId: string;
  nombre: string;
  direccion: string | null;
  active: boolean;
  usuarios: number;
  salas: number;
  botones: number;
  roles: Record<string, number>;
  admins: Persona[];
  personas: Persona[];
  listaBotones: {deviceId: string; nombre: string; sala: string | null; estado: string | null; conectado: boolean | null; ultimoContactoMillis: number | null}[];
};

type Persona = {nombre: string | null; email: string | null; role: string | null; active: boolean};

const ORDEN_ROLES = ["admin", "direccion", "inspector", "convivencia", "docente"];

function resumenRoles(roles: Record<string, number>): string {
  const claves = [...ORDEN_ROLES.filter((rol) => roles[rol]), ...Object.keys(roles).filter((rol) => !ORDEN_ROLES.includes(rol))];
  return claves.map((rol) => `${roles[rol]} ${ROLE_LABELS[rol] || rol}`).join(" · ") || "Sin personas";
}

function estadoBoton(boton: Sede["listaBotones"][number]): string {
  if (boton.estado === "revocado") return "Revocado";
  if (boton.conectado === false) return "Desconectado";
  if (!boton.ultimoContactoMillis) return "Sin señal aún";
  return "En línea";
}

// Super admin del proveedor: registra cada sede con su primer administrador. Desde ahí, el
// administrador de la sede crea a su personal, sus salas y sus botones (solo de su sede).
export default function ProveedorPage() {
  const {notice, ok, fail, clear} = useNotice();
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nuevoAdminPara, setNuevoAdminPara] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const totalPersonas = sedes.reduce((suma, sede) => suma + sede.usuarios, 0);
  const totalBotones = sedes.reduce((suma, sede) => suma + sede.botones, 0);

  const cargar = useCallback(async () => {
    try {
      const result = await call<{sedes: Sede[]}>("listarSedes", {});
      setSedes(result.sedes);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // La lista se pide al servidor; el estado se escribe al llegar la respuesta.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar();
  }, [cargar]);

  async function invitar(email: string, texto: string) {
    let enviado = true;
    try {
      await sendAccessLink(email);
    } catch {
      enviado = false;
    }
    ok(enviado ? `${texto} Le enviamos a ${email} el correo para definir su contraseña.` :
      `${texto} No se pudo enviar el correo a ${email}: usa «¿Olvidaste tu contraseña?» en el inicio de sesión.`);
    await cargar();
  }

  return (
    <Screen id="proveedor" title="Sedes del sistema"
      intro="Como proveedor, registras cada establecimiento (sede) con su primer administrador. Ese administrador crea a su personal, sus salas y sus botones, y solo ve su propia sede.">
      <Notice value={notice} onDismiss={clear} />
      <NuevaSede onCreated={(email, nombre) => invitar(email, `Sede «${nombre}» creada.`)} onFail={fail} />
      <h2>Sedes registradas</h2>
      {sedes.length ? (
        <p className="resumen-proveedor">
          <strong>{sedes.length}</strong> {sedes.length === 1 ? "sede" : "sedes"} · <strong>{totalPersonas}</strong> personas · <strong>{totalBotones}</strong> botones
        </p>
      ) : null}
      <AsyncState loading={loading} error={error} empty={!sedes.length} emptyText="Aún no hay sedes.">
        <div className="table-wrap">
          <table>
            <caption>Sedes con su personal, salas, botones y administradores</caption>
            <thead>
              <tr><th scope="col">Sede</th><th scope="col">Personas por rol</th><th scope="col">Salas</th><th scope="col">Botones</th><th scope="col">Administradores</th><th scope="col">Acciones</th></tr>
            </thead>
            <tbody>
              {sedes.map((sede) => (
                <Fragment key={sede.sedeId}>
                <tr>
                  <td>
                    <strong>{sede.nombre}</strong>
                    <span className="hint plan-resumen">{sede.direccion ? `${sede.direccion} · ` : ""}ID {sede.sedeId}</span>
                  </td>
                  <td>
                    <strong>{sede.usuarios}</strong>
                    <span className="hint plan-resumen">{resumenRoles(sede.roles)}</span>
                  </td>
                  <td>{sede.salas}</td>
                  <td>{sede.botones}</td>
                  <td>
                    {sede.admins.length ? sede.admins.map((admin) => (
                      <span key={admin.email || admin.nombre} className="hint plan-resumen">{admin.nombre} ({admin.email}){admin.active ? "" : " · desactivado"}</span>
                    )) : <span className="hint">Sin administrador</span>}
                  </td>
                  <td>
                    <button type="button" className="button secondary small" aria-expanded={abierta === sede.sedeId}
                      onClick={() => setAbierta(abierta === sede.sedeId ? null : sede.sedeId)}>
                      {abierta === sede.sedeId ? "Ocultar detalle" : "Ver detalle"}<span className="sr-only"> de {sede.nombre}</span>
                    </button>{" "}
                    <button type="button" className="button secondary small" onClick={() => setNuevoAdminPara(nuevoAdminPara === sede.sedeId ? null : sede.sedeId)}>
                      Agregar administrador<span className="sr-only"> a {sede.nombre}</span>
                    </button>
                    {nuevoAdminPara === sede.sedeId ? (
                      <NuevoAdmin sedeId={sede.sedeId} onFail={fail}
                        onCreated={(email) => {
                          setNuevoAdminPara(null);
                          void invitar(email, `Administrador agregado a «${sede.nombre}».`);
                        }} />
                    ) : null}
                  </td>
                </tr>
                {abierta === sede.sedeId ? (
                  <tr className="detalle-sede">
                    <td colSpan={6}><DetalleSede sede={sede} /></td>
                  </tr>
                ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </AsyncState>
    </Screen>
  );
}

function NuevaSede({onCreated, onFail}: {onCreated: (email: string, nombre: string) => void; onFail: (text: string) => void}) {
  const [nombre, setNombre] = useState("");
  const [direccion, setDireccion] = useState("");
  const [adminNombre, setAdminNombre] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!nombre.trim()) return setError("Escribe el nombre del establecimiento.");
    if (!adminNombre.trim()) return setError("Escribe el nombre del administrador de la sede.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail.trim())) return setError("Escribe un correo válido para el administrador.");
    setError(null);
    setBusy(true);
    try {
      await call("crearSede", {nombre: nombre.trim(), direccion: direccion.trim() || null, admin: {nombre: adminNombre.trim(), email: adminEmail.trim()}});
      onCreated(adminEmail.trim(), nombre.trim());
      setNombre("");
      setDireccion("");
      setAdminNombre("");
      setAdminEmail("");
    } catch (caught) {
      onFail(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="card" onSubmit={submit} noValidate aria-labelledby="sede-nueva-titulo">
      <h2 id="sede-nueva-titulo">Registrar una sede</h2>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="s-nombre">Establecimiento</label>
          <input id="s-nombre" value={nombre} maxLength={120} placeholder="Escuela de Lenguaje El Castillo Infantil" onChange={(event) => setNombre(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="s-dir">Dirección o comuna (opcional)</label>
          <input id="s-dir" value={direccion} maxLength={160} placeholder="Curicó" onChange={(event) => setDireccion(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="s-admin">Nombre del administrador</label>
          <input id="s-admin" value={adminNombre} maxLength={120} onChange={(event) => setAdminNombre(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="s-email">Correo del administrador</label>
          <input id="s-email" type="email" value={adminEmail} maxLength={254} onChange={(event) => setAdminEmail(event.target.value)} />
        </div>
      </div>
      {error ? <p className="field-error" role="alert">{error}</p> : null}
      <p><button type="submit" className="button primary" disabled={busy}>{busy ? "Creando…" : "Crear sede e invitar al administrador"}</button></p>
    </form>
  );
}

function NuevoAdmin({sedeId, onCreated, onFail}: {sedeId: string; onCreated: (email: string) => void; onFail: (text: string) => void}) {
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!nombre.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return onFail("Escribe el nombre y un correo válido.");
    setBusy(true);
    try {
      await call("crearAdminSede", {sedeId, nombre: nombre.trim(), email: email.trim()});
      onCreated(email.trim());
    } catch (caught) {
      onFail(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="nuevo-admin" onSubmit={submit} noValidate>
      <label htmlFor={`a-n-${sedeId}`}>Nombre</label>
      <input id={`a-n-${sedeId}`} value={nombre} maxLength={120} onChange={(event) => setNombre(event.target.value)} />
      <label htmlFor={`a-e-${sedeId}`}>Correo</label>
      <input id={`a-e-${sedeId}`} type="email" value={email} maxLength={254} onChange={(event) => setEmail(event.target.value)} />
      <button type="submit" className="button primary small" disabled={busy}>{busy ? "Creando…" : "Crear e invitar"}</button>
    </form>
  );
}

function DetalleSede({sede}: {sede: Sede}) {
  return (
    <div className="detalle-grid">
      <section aria-label={`Personas de ${sede.nombre}`}>
        <h3>Personas ({sede.personas.length})</h3>
        {sede.personas.length ? (
          <ul className="lista-simple">
            {sede.personas.map((persona) => (
              <li key={persona.email || persona.nombre}>
                <span className="badge window-planificada">{ROLE_LABELS[persona.role || ""] || persona.role}</span>{" "}
                {persona.nombre} <span className="hint">({persona.email}){persona.active ? "" : " · desactivada"}</span>
              </li>
            ))}
          </ul>
        ) : <p className="hint">Aún no tiene personas.</p>}
      </section>
      <section aria-label={`Botones de ${sede.nombre}`}>
        <h3>Botones ({sede.listaBotones.length})</h3>
        {sede.listaBotones.length ? (
          <ul className="lista-simple">
            {sede.listaBotones.map((boton) => (
              <li key={boton.deviceId}>
                <strong>{boton.nombre}</strong> · {boton.sala || "sin sala"} · {estadoBoton(boton)}
                <span className="hint"> {boton.ultimoContactoMillis ? `(último contacto ${formatDateTime(boton.ultimoContactoMillis)})` : ""}</span>
              </li>
            ))}
          </ul>
        ) : <p className="hint">Aún no tiene botones. Se configuran con <code>node functions/scripts/configurar_boton.js</code>.</p>}
      </section>
    </div>
  );
}
