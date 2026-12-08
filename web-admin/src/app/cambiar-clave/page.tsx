"use client";

import {useEffect, useState, type FormEvent} from "react";
import {homeFor} from "@/lib/permissions";
import {useRouter} from "next/navigation";
import {call, errorMessage} from "@/lib/data";
import {useSession} from "@/lib/session";
import {passwordErrors} from "@/lib/validation";

// HU-21 y CP-17: con clave temporal no se puede usar el panel hasta cambiarla.
export default function ChangePasswordPage() {
  const {status, claims, logout} = useSession();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (status === "signedOut" && !done) router.replace("/login/");
    if (status === "signedIn" && claims && !claims.mustChangePassword) router.replace(homeFor(claims));
  }, [status, claims, router, done]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problems = passwordErrors(password);
    if (problems.length) return setError(problems[0]);
    if (password !== confirm) return setError("Las contraseñas no coinciden.");
    setBusy(true);
    setError(null);
    try {
      await call("cambiarContrasenaInicialV2", {newPassword: password});
      setDone(true);
      // El backend revoca las sesiones: hay que volver a ingresar con la clave nueva.
      await logout();
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <div className="login-card">
        <h1>Cambia tu contraseña</h1>
        {done ? (
          <>
            <p role="status">Contraseña cambiada. Ingresa de nuevo con tu clave nueva.</p>
            <button type="button" className="button primary" onClick={() => router.replace("/login/")}>Ir al inicio de sesión</button>
          </>
        ) : (
          <form onSubmit={submit} noValidate>
            <p className="intro">Tu cuenta tiene una clave temporal. Elige una nueva para continuar.</p>
            <div className="field">
              <label htmlFor="new-password">Contraseña nueva</label>
              <span id="password-hint" className="hint">Entre 12 y 128 caracteres, con mayúscula, minúscula y número.</span>
              <input id="new-password" type="password" autoComplete="new-password" aria-describedby="password-hint" value={password} onChange={(event) => setPassword(event.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="confirm-password">Repite la contraseña</label>
              <input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
            </div>
            {error ? <p className="field-error" role="alert">{error}</p> : null}
            <button type="submit" className="button primary" disabled={busy}>{busy ? "Guardando…" : "Guardar contraseña"}</button>
            <button type="button" className="button secondary" onClick={() => logout()}>Cerrar sesión</button>
          </form>
        )}
      </div>
    </main>
  );
}
