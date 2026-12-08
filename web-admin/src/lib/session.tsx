"use client";

import {createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode} from "react";
import {onIdTokenChanged, signOut, type User} from "firebase/auth";
import {firebase, firebaseConfigured} from "./firebase";
import type {Claims} from "./permissions";

type Status = "loading" | "signedOut" | "signedIn" | "unconfigured";

type Session = {
  status: Status;
  user: User | null;
  claims: Claims | null;
  refreshClaims: () => Promise<void>;
  logout: () => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

function pickClaims(raw: Record<string, unknown>, user: User): Claims {
  return {
    role: typeof raw.role === "string" ? raw.role : undefined,
    sedeId: typeof raw.sedeId === "string" ? raw.sedeId : undefined,
    active: raw.active === true,
    mustChangePassword: raw.mustChangePassword === true,
    // HU-21: el claim del token es lo que ven las reglas; se acepta también el usuario recién recargado.
    emailVerified: raw.email_verified === true || user.emailVerified === true,
    teamAdmin: raw.teamAdmin === true,
    name: user.displayName || user.email || "Usuario",
    email: user.email || undefined,
  };
}

export function SessionProvider({children}: {children: ReactNode}) {
  const configured = firebaseConfigured();
  const [status, setStatus] = useState<Status>(configured ? "loading" : "unconfigured");
  const [user, setUser] = useState<User | null>(null);
  const [claims, setClaims] = useState<Claims | null>(null);

  useEffect(() => {
    if (!configured) return undefined;
    // Los claims vienen del token: el panel nunca los deduce de Firestore.
    return onIdTokenChanged(firebase().auth, async (current) => {
      if (!current) {
        setUser(null);
        setClaims(null);
        setStatus("signedOut");
        return;
      }
      const token = await current.getIdTokenResult();
      setUser(current);
      setClaims(pickClaims(token.claims, current));
      setStatus("signedIn");
    });
  }, [configured]);

  const refreshClaims = useCallback(async () => {
    const current = firebase().auth.currentUser;
    if (!current) return;
    const token = await current.getIdTokenResult(true);
    setClaims(pickClaims(token.claims, current));
  }, []);

  const logout = useCallback(async () => {
    await signOut(firebase().auth);
  }, []);

  const value = useMemo(() => ({status, user, claims, refreshClaims, logout}), [status, user, claims, refreshClaims, logout]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession fuera de SessionProvider");
  return session;
}
