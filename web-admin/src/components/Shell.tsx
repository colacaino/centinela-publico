"use client";

import Link from "next/link";
import {usePathname, useRouter} from "next/navigation";
import {useEffect, useState, type ReactNode} from "react";
import {useSession} from "@/lib/session";
import {canSee, homeFor, panelAccess, SCREENS, screensFor, type ScreenId} from "@/lib/permissions";
import {ROLE_LABELS} from "@/lib/format";
import {USES_EMULATORS} from "@/lib/firebase";
import {Icono} from "./Icono";

// Marco del panel: exige sesión, clave definitiva y un rol con acceso.
export function Shell({children}: {children: ReactNode}) {
  const {status, claims, logout} = useSession();
  // Tema por tipo de cuenta: oscuro para el administrador del sistema, claro para las sedes.
  useEffect(() => {
    if (!claims) return;
    const raiz = document.documentElement;
    raiz.dataset.tema = homeFor(claims) === "/proveedor/" ? "oscuro" : "claro";
    return () => {
      delete raiz.dataset.tema;
    };
  }, [claims]);
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (status === "signedOut") router.replace("/login/");
    if (status === "signedIn" && claims?.mustChangePassword) router.replace("/cambiar-clave/");
    else if (status === "signedIn" && claims && !claims.emailVerified) router.replace("/verificar-correo/");
  }, [status, claims, router]);

  if (status === "unconfigured") return <Unconfigured />;
  if (status !== "signedIn" || !claims || claims.mustChangePassword || !claims.emailVerified) {
    return <p className="state state-loading page-center" role="status"><span className="spinner" aria-hidden="true" />Verificando sesión…</p>;
  }
  const access = panelAccess(claims);
  if (!access.allowed) {
    return (
      <main className="page-center narrow">
        <h1>Sin acceso al panel</h1>
        <p>{access.reason}</p>
        <button type="button" className="button secondary" onClick={() => logout()}>Cerrar sesión</button>
      </main>
    );
  }
  const visible = SCREENS.filter((screen) => screensFor(claims).includes(screen.id));
  const role = homeFor(claims) === "/proveedor/" ? "Administrador del sistema" : ROLE_LABELS[claims.role || ""] || claims.role;
  return (
    <div className="layout">
      <a className="skip-link" href="#contenido">Saltar al contenido</a>
      <div className="lateral">
      <header className="cabecera">
        <Link href={homeFor(claims)} className="marca marca-cromo" aria-label="Centinela, ir al inicio">
          <span className="senal" aria-hidden="true" />Centinela
        </Link>
        <span className="entorno">{USES_EMULATORS ? "Emuladores" : "Simulacros"}</span>
        <button
          type="button"
          className="menu-toggle"
          aria-expanded={menuOpen}
          aria-controls="navegacion"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <Icono nombre="menu" />Menú
        </button>
      </header>
      <nav id="navegacion" className={`sidebar ${menuOpen ? "open" : ""}`} aria-label="Secciones del panel">
        <ul>
          {visible.map((screen) => {
            const current = pathname?.startsWith(screen.href.replace(/\/$/, ""));
            return (
              <li key={screen.id}>
                <Link href={screen.href} aria-current={current ? "page" : undefined} onClick={() => setMenuOpen(false)}>
                  <Icono nombre={screen.id} />{screen.label}
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="cuenta">
          <p className="cuenta-nombre">{claims.name}</p>
          <p className="cuenta-rol">{role}{claims.teamAdmin ? ", equipo del proyecto" : ""}</p>
          <button type="button" className="button ghost small" onClick={() => logout()}><Icono nombre="salir" size={18} />Cerrar sesión</button>
        </div>
      </nav>
      </div>
      <main id="contenido" className="content" tabIndex={-1}>{children}</main>
    </div>
  );
}

// Cada pantalla confirma que el rol la puede ver.
export function Screen({id, title, intro, actions, children}: {id: ScreenId; title: string; intro?: ReactNode; actions?: ReactNode; children: ReactNode}) {
  const {claims} = useSession();
  if (!canSee(claims, id)) {
    return (
      <section>
        <h1>{title}</h1>
        <p className="state state-empty">Tu rol no tiene acceso a esta sección.</p>
      </section>
    );
  }
  return (
    <section aria-labelledby={`titulo-${id}`}>
      <div className="screen-head">
        <div>
          <h1 id={`titulo-${id}`}>{title}</h1>
          {intro ? <p className="intro">{intro}</p> : null}
        </div>
        {actions ? <div className="screen-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

function Unconfigured() {
  return (
    <main className="page-center narrow">
      <h1>Panel sin configurar</h1>
      <p>Falta la configuración de la app web de Firebase. Revisa <code>web-admin/README.md</code>.</p>
    </main>
  );
}
