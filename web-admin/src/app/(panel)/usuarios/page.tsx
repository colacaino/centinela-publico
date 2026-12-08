"use client";

import {useState, type FormEvent} from "react";
import {AsyncState} from "@/components/AsyncState";
import {Dialog} from "@/components/Dialog";
import {Notice, useNotice} from "@/components/Notice";
import {Screen} from "@/components/Shell";
import {call, errorMessage, type Row} from "@/lib/data";
import {ROLE_LABELS} from "@/lib/format";
import {useUsers, type UserProfile} from "@/lib/queries";
import {useSession} from "@/lib/session";
import {sendAccessLink} from "@/lib/accountLinks";

type Mode = {kind: "crear"} | {kind: "editar"; user: Row<UserProfile>} | {kind: "acceso"; user: Row<UserProfile>} | {kind: "estado"; user: Row<UserProfile>} | null;

export default function UsuariosPage() {
  const {user: me} = useSession();
  const users = useUsers();
  const {notice, ok, fail, clear} = useNotice();
  const [mode, setMode] = useState<Mode>(null);

  return (
    <Screen
      id="usuarios"
      title="Usuarios"
      intro="Cuentas de la sede. Cada persona recibe una invitación por correo para definir su contraseña; el servidor asigna los permisos y deja auditoría."
      actions={<button type="button" className="button primary" onClick={() => setMode({kind: "crear"})}>Nuevo usuario</button>}
    >
      <Notice value={notice} onDismiss={clear} />
      <AsyncState loading={users.loading} error={users.error} empty={!users.data.length} emptyText="No hay usuarios en la sede.">
        <div className="table-wrap">
          <table>
            <caption>{users.data.length} usuario(s)</caption>
            <thead>
              <tr><th scope="col">Nombre</th><th scope="col">Correo</th><th scope="col">Rol</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr>
            </thead>
            <tbody>
              {users.data.map((user) => (
                <tr key={user.id}>
                  <td>{user.nombre}</td>
                  <td>{user.email}</td>
                  <td>{ROLE_LABELS[user.role] || user.role}</td>
                  <td>
                    {user.active ? "Activo" : "Desactivado"}
                    {user.mustChangePassword ? ", clave temporal" : ""}
                  </td>
                  <td>
                    <div className="row-actions">
                      <button type="button" className="button secondary small" onClick={() => setMode({kind: "editar", user})}>
                        Editar<span className="sr-only"> a {user.nombre}</span>
                      </button>
                      {user.id !== me?.uid ? (
                        <>
                          <button type="button" className="button secondary small" onClick={() => setMode({kind: "estado", user})}>
                            {user.active ? "Desactivar" : "Activar"}<span className="sr-only"> a {user.nombre}</span>
                          </button>
                          <button type="button" className="button secondary small" onClick={() => setMode({kind: "acceso", user})}>
                            Enviar enlace de acceso<span className="sr-only"> a {user.nombre}</span>
                          </button>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AsyncState>

      {mode?.kind === "crear" || mode?.kind === "editar" ? (
        <UserForm
          user={mode.kind === "editar" ? mode.user : null}
          onClose={() => setMode(null)}
          onCreated={(email, sent) => {
            if (sent) ok(`Invitación enviada a ${email}. La persona define su contraseña desde el correo.`);
            else fail(`Se creó ${email}, pero no se pudo enviar el correo. Usa «Enviar enlace de acceso».`);
          }}
          onSaved={(text) => ok(text)}
        />
      ) : null}
      {mode?.kind === "estado" ? (
        <Dialog
          title={mode.user.active ? `Desactivar a ${mode.user.nombre}` : `Activar a ${mode.user.nombre}`}
          onClose={() => setMode(null)}
          footer={(
            <>
              <button type="button" className="button secondary" onClick={() => setMode(null)}>Volver</button>
              <button
                type="button"
                className={`button ${mode.user.active ? "danger" : "primary"}`}
                onClick={async () => {
                  const target = mode.user;
                  setMode(null);
                  try {
                    await call("establecerUsuarioActivoV2", {uid: target.id, active: !target.active});
                    ok(target.active ? `${target.nombre} quedó desactivado y dejó de recibir alertas.` : `${target.nombre} quedó activo.`);
                  } catch (caught) {
                    fail(errorMessage(caught));
                  }
                }}
              >
                {mode.user.active ? "Desactivar" : "Activar"}
              </button>
            </>
          )}
        >
          <p>{mode.user.active ? "La cuenta no podrá ingresar, se cierran sus sesiones y deja de recibir alertas." : "La cuenta podrá volver a ingresar."}</p>
        </Dialog>
      ) : null}
      {mode?.kind === "acceso" ? (
        <Dialog
          title={`Enviar enlace de acceso a ${mode.user.nombre}`}
          onClose={() => setMode(null)}
          footer={(
            <>
              <button type="button" className="button secondary" onClick={() => setMode(null)}>Volver</button>
              <button
                type="button"
                className="button primary"
                onClick={async () => {
                  const target = mode.user;
                  setMode(null);
                  try {
                    await sendAccessLink(target.email);
                    ok(`Enlace enviado a ${target.email}.`);
                  } catch (caught) {
                    fail(errorMessage(caught));
                  }
                }}
              >
                Enviar enlace
              </button>
            </>
          )}
        >
          <p>{mode.user.email} recibirá un correo para definir una contraseña nueva. Sirve para reenviar una invitación o si la persona olvidó su clave. Nadie más conoce la contraseña.</p>
        </Dialog>
      ) : null}
    </Screen>
  );
}

function UserForm({user, onClose, onCreated, onSaved}: {
  user: Row<UserProfile> | null;
  onClose: () => void;
  onCreated: (email: string, sent: boolean) => void;
  onSaved: (text: string) => void;
}) {
  const [nombre, setNombre] = useState(user?.nombre || "");
  const [email, setEmail] = useState(user?.email || "");
  const [role, setRole] = useState(user?.role || "docente");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!nombre.trim()) return setError("Escribe el nombre.");
    if (!user && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("Escribe un correo válido.");
    setBusy(true);
    setError(null);
    try {
      if (user) {
        await call("actualizarUsuarioV2", {uid: user.id, nombre: nombre.trim(), role});
        onSaved(`Cambios de ${nombre.trim()} guardados. Debe volver a ingresar para ver su rol nuevo.`);
      } else {
        // HU-21: sin clave temporal el servidor crea una invitación; luego se envía el correo.
        await call("crearUsuarioV2", {nombre: nombre.trim(), email: email.trim(), role});
        let sent = true;
        try {
          await sendAccessLink(email);
        } catch {
          sent = false;
        }
        onCreated(email.trim(), sent);
      }
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }
  return (
    <Dialog title={user ? `Editar a ${user.nombre}` : "Nuevo usuario"} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="u-nombre">Nombre</label>
          <input id="u-nombre" value={nombre} maxLength={120} onChange={(event) => setNombre(event.target.value)} />
        </div>
        {!user ? (
          <div className="field">
            <label htmlFor="u-email">Correo institucional</label>
            <input id="u-email" type="email" value={email} maxLength={254} onChange={(event) => setEmail(event.target.value)} />
          </div>
        ) : null}
        <div className="field">
          <label htmlFor="u-rol">Rol</label>
          <select id="u-rol" value={role} onChange={(event) => setRole(event.target.value)}>
            {Object.entries(ROLE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        {!user ? <p className="hint">La persona recibirá un correo para definir su contraseña. Nadie más la conoce.</p> : null}
        {error ? <p className="field-error" role="alert">{error}</p> : null}
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose} disabled={busy}>Volver</button>
          <button type="submit" className="button primary" disabled={busy}>{busy ? "Guardando…" : user ? "Guardar cambios" : "Crear y enviar invitación"}</button>
        </div>
      </form>
    </Dialog>
  );
}
