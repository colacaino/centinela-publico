"use client";

import {useEffect, useState, type FormEvent} from "react";
import {homeFor} from "@/lib/permissions";
import {useRouter} from "next/navigation";
import {signInWithEmailAndPassword} from "firebase/auth";
import {sendAccessLink} from "@/lib/accountLinks";
import {firebase, firebaseConfigured} from "@/lib/firebase";
import {errorMessage} from "@/lib/data";
import {useSession} from "@/lib/session";

export default function LoginPage() {
  const {status, claims} = useSession();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  useEffect(() => {
    if (status !== "signedIn") return;
    if (claims?.mustChangePassword) router.replace("/cambiar-clave/");
    else if (!claims?.emailVerified) router.replace("/verificar-correo/");
    else router.replace(homeFor(claims));
  }, [status, claims, router]);

  // HU-21: el mismo enlace recupera la contraseña o activa una invitación. El aviso es el
  // mismo exista o no la cuenta, para no revelar qué correos están registrados.
  async function recover(event: FormEvent) {
    event.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Escribe tu correo para enviarte el enlace.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await sendAccessLink(email);
      setSent(email.trim());
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim() || !password) {
      setError("Ingresa tu correo y tu contraseña.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signInWithEmailAndPassword(firebase().auth, email.trim(), password);
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <div className="login-card">
        <h1>CENTINELA</h1>
        <p className="intro">Panel de administración de CENTINELA.</p>
        {!firebaseConfigured() ? (
          <p className="state state-error" role="alert">El panel no tiene configurada la app web de Firebase.</p>
        ) : recovering ? (
          <form onSubmit={recover} noValidate aria-describedby={error ? "login-error" : undefined}>
            <h2>Recuperar contraseña</h2>
            <p className="hint">Te enviaremos un enlace para crear una contraseña nueva. Sirve también para activar una invitación.</p>
            <div className="field">
              <label htmlFor="recover-email">Correo institucional</label>
              <input id="recover-email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
            </div>
            {sent ? <p className="state state-ok" role="status">Si {sent} tiene una cuenta, recibirás el enlace en unos minutos. Revisa también la carpeta de spam.</p> : null}
            {error ? <p id="login-error" className="field-error" role="alert">{error}</p> : null}
            <button type="submit" className="button primary" disabled={busy}>{busy ? "Enviando…" : "Enviar enlace"}</button>
            <button type="button" className="link-button login-link" onClick={() => { setRecovering(false); setSent(null); setError(null); }}>Volver a ingresar</button>
          </form>
        ) : (
          <form onSubmit={submit} noValidate aria-describedby={error ? "login-error" : undefined}>
            <div className="field">
              <label htmlFor="email">Correo institucional</label>
              <input id="email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="password">Contraseña</label>
              <input id="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
            </div>
            {error ? <p id="login-error" className="field-error" role="alert">{error}</p> : null}
            <button type="submit" className="button primary" disabled={busy}>{busy ? "Ingresando…" : "Ingresar"}</button>
            <button type="button" className="link-button login-link" onClick={() => { setRecovering(true); setError(null); }}>¿Olvidaste tu contraseña?</button>
          </form>
        )}
      </div>
    </main>
  );
}
