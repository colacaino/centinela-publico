"use client";

import {useEffect, useMemo, useState} from "react";
import {onSnapshot, type DocumentReference, type Query} from "firebase/firestore";
import {httpsCallable} from "firebase/functions";
import {firebase} from "./firebase";

export type Row<T> = T & {id: string};
export type Live<T> = {data: T; loading: boolean; error: string | null};

// Mensaje en español para el usuario. Los callables ya responden en español; para el resto
// se traduce el código de Firebase.
export function errorMessage(error: unknown): string {
  const code = String((error as {code?: string})?.code || "");
  const message = String((error as {message?: string})?.message || "");
  if (code.endsWith("permission-denied")) return message && !message.startsWith("Missing or insufficient") ? message : "No tienes permiso para ver o hacer esto.";
  if (code.endsWith("unavailable")) return "Sin conexión con el servidor. Revisa la red e inténtalo de nuevo.";
  if (code.endsWith("failed-precondition") && message.includes("index")) return "Falta un índice en Firestore; avisa al equipo.";
  if (code.startsWith("functions/") && message) return message;
  if (code.startsWith("auth/")) {
    if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email"].includes(code)) {
      return "Correo o contraseña incorrectos.";
    }
    if (code === "auth/too-many-requests") return "Demasiados intentos. Espera unos minutos.";
    if (code === "auth/user-disabled") return "Tu cuenta está desactivada.";
    if (code === "auth/network-request-failed") return "Sin conexión. Revisa la red.";
  }
  return message || "Ocurrió un error inesperado.";
}

// Suscripción en tiempo real con estados de carga y error. `build` devuelve null si aún
// faltan datos para construir la consulta (por ejemplo, la sede). El estado se asocia a la
// clave de dependencias: mientras llega la primera respuesta de una consulta nueva, se
// informa «cargando» sin escribir estado dentro del efecto.
export function useLiveQuery<T>(build: () => Query | null, deps: unknown[]): Live<Row<T>[]> {
  const key = JSON.stringify(deps);
  // La consulta se reconstruye solo cuando cambian las dependencias declaradas.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const target = useMemo(() => build(), [key]);
  const [state, setState] = useState<{key: string; data: Row<T>[]; error: string | null} | null>(null);
  useEffect(() => {
    if (!target) return undefined;
    return onSnapshot(
        target,
        (snapshot) => setState({key, data: snapshot.docs.map((document) => ({id: document.id, ...(document.data() as T)})), error: null}),
        (error) => setState({key, data: [], error: errorMessage(error)}),
    );
  }, [target, key]);
  if (!target) return {data: [], loading: false, error: null};
  if (!state || state.key !== key) return {data: [], loading: true, error: null};
  return {data: state.data, loading: false, error: state.error};
}

export function useLiveDoc<T>(build: () => DocumentReference | null, deps: unknown[]): Live<Row<T> | null> {
  const key = JSON.stringify(deps);
  // La consulta se reconstruye solo cuando cambian las dependencias declaradas.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const target = useMemo(() => build(), [key]);
  const [state, setState] = useState<{key: string; data: Row<T> | null; error: string | null} | null>(null);
  useEffect(() => {
    if (!target) return undefined;
    return onSnapshot(
        target,
        (snapshot) => setState({key, data: snapshot.exists() ? {id: snapshot.id, ...(snapshot.data() as T)} : null, error: null}),
        (error) => setState({key, data: null, error: errorMessage(error)}),
    );
  }, [target, key]);
  if (!target) return {data: null, loading: false, error: null};
  if (!state || state.key !== key) return {data: null, loading: true, error: null};
  return {data: state.data, loading: false, error: state.error};
}

export async function call<T = unknown>(name: string, data: Record<string, unknown>): Promise<T> {
  const result = await httpsCallable(firebase().functions, name)(data);
  return result.data as T;
}

// Reloj que avanza cada segundo, para el tiempo transcurrido de las alertas.
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
