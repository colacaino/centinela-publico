"use client";

import {useEffect, useState} from "react";
import {homeFor} from "@/lib/permissions";
import {useRouter} from "next/navigation";
import {confirmVerification, sendVerificationLink} from "@/lib/accountLinks";
import {errorMessage} from "@/lib/data";
import {useSession} from "@/lib/session";

// HU-21: sin correo verificado no se entra al panel; las reglas y las Functions también lo exigen.
export default function VerificarCorreoPage() {
  const {status, user, claims, refreshClaims, logout} = useSession();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{text: string; ok: boolean} | null>(null);

  useEffect(() => {
    if (status === "signedOut") router.replace("/login/");
    if (status === "signedIn" && claims?.emailVerified) router.replace(homeFor(claims));
  }, [status, claims, router]);

  async function run(action: () => Promise<{text: string; ok: boolean}>) {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await action());
    } catch (caught) {
      setMessage({text: errorMessage(caught), ok: false});
    } finally {
      setBusy(false);
    }
  }

  const email = user?.email || "tu correo";
  return (
    <main className="login">
      <div className="login-card">
        <h1>Verifica tu correo</h1>
        <p className="intro">
          Para proteger las alertas de tu sede, confirma que <strong>{email}</strong> es tuyo.
          Si entraste con una invitación, ya está verificado: usa «Ya lo verifiqué».
        </p>
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => run(async () => {
            if (await confirmVerification()) {
              await refreshClaims();
              return {text: "Correo verificado. Entrando…", ok: true};
            }
            return {text: "Aún no aparece verificado. Abre el enlace del correo y vuelve a intentarlo.", ok: false};
          })}
        >
          Ya lo verifiqué
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => run(async () => {
            await sendVerificationLink();
            return {text: `Te enviamos un correo a ${email}. Abre el enlace y vuelve aquí.`, ok: true};
          })}
        >
          Enviar el correo de verificación
        </button>
        {message ? <p className={`state ${message.ok ? "state-ok" : "state-error"}`} role={message.ok ? "status" : "alert"}>{message.text}</p> : null}
        <button type="button" className="link-button login-link" onClick={() => logout()}>Usar otra cuenta</button>
      </div>
    </main>
  );
}
