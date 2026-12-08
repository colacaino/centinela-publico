"use client";

import {collection, doc, limit, orderBy, query, where, type QueryConstraint, type Timestamp} from "firebase/firestore";
import {firebase} from "./firebase";
import {useLiveDoc, useLiveQuery} from "./data";
import {useSession} from "./session";
import type {Claims} from "./permissions";

export type SiteConfig = {
  matriz: Record<string, string[]>;
  escalamientoSeg: number;
  vencimientoSeg: number;
  retencionDias: number;
  contraparteUids: string[];
  piseUids: string[];
};

export type Incident = {
  nivel: string;
  nivelEfectivo: string;
  etiqueta: string;
  sedeId: string;
  salaId: string | null;
  salaNombreSnapshot: string;
  origen: string;
  emisorUid: string | null;
  nombreEmisorSnapshot: string;
  dispositivoId: string | null;
  estado: string;
  fanoutStatus?: string;
  createdAt: Timestamp;
  expiresAt: Timestamp;
  acknowledgedAt: Timestamp | null;
  acknowledgedByName: string | null;
  acknowledgedByRole: string | null;
  resolvedAt: Timestamp | null;
  resolutionReason: string | null;
  cancelledAt: Timestamp | null;
  cancellationReason: string | null;
  escaladoAt: Timestamp | null;
  // Tipo de situación leído del texto de cierre (IA o, sin clave, palabras clave).
  clasificacion?: {tipo: string; resumen: string | null; origen: "ia" | "reglas"} | null;
};

export type Device = {
  deviceId: string;
  nombre: string;
  sedeId: string;
  salaId: string;
  estado: string;
  conectado: boolean | null;
  lastSeenAt: Timestamp | null;
  firmwareVersion: string | null;
  revisarDesde?: Timestamp | null;
  createdAt: Timestamp;
};

export type Window = {
  sedeId: string;
  descripcion: string;
  estado: string;
  inicio: Timestamp;
  fin: Timestamp;
  abiertaAt?: Timestamp;
  cerradaAt?: Timestamp;
  nivelEsperado?: string | null;
  participantes?: {roles: string[]; salaIds: string[]};
  horarioId?: string;
};

export type UserProfile = {nombre: string; email: string; role: string; active: boolean; mustChangePassword?: boolean; sedeId: string};
export type Room = {nombre: string; piso?: string | null; edificio?: string | null; active: boolean};

export function useSiteId(): string | null {
  return useSession().claims?.sedeId || null;
}

export function useSiteConfig() {
  const site = useSiteId();
  return useLiveDoc<SiteConfig>(() => (site ? doc(firebase().db, "configuracion", site) : null), [site]);
}

// Niveles que el rol recibe según la matriz: las reglas solo permiten consultas acotadas a ellos.
export function levelsFor(config: SiteConfig | null, role: string | undefined): string[] {
  if (!config || !role) return [];
  return ["1", "2", "3"].filter((level) => (config.matriz?.[level] || []).includes(role));
}

// Restricciones de una consulta de incidentes según el rol (ver firestore.rules).
export function incidentScope(claims: Claims | null, config: SiteConfig | null): QueryConstraint[] | null {
  if (!claims?.sedeId) return null;
  if (claims.role === "admin") return [where("sedeId", "==", claims.sedeId)];
  const levels = levelsFor(config, claims.role);
  if (!levels.length) return null;
  return [where("sedeId", "==", claims.sedeId), where("nivelEfectivo", "in", levels)];
}

export function useOpenWindow() {
  const site = useSiteId();
  return useLiveQuery<Window>(() => site ? query(
      collection(firebase().db, "ventanasSimulacro"),
      where("sedeId", "==", site),
      where("estado", "==", "ABIERTA"),
  ) : null, [site]);
}

// Solo el admin y la contraparte leen los botones (ADR-027): para el resto no se consulta.
export function useDevices(enabled = true) {
  const site = useSiteId();
  return useLiveQuery<Device>(() => site && enabled ? query(
      collection(firebase().db, "dispositivos"),
      where("sedeId", "==", site),
      orderBy("nombre"),
  ) : null, [site, enabled]);
}

export function useRooms() {
  const site = useSiteId();
  return useLiveQuery<Room>(() => site ? query(collection(firebase().db, "sedes", site, "salas"), orderBy("nombre")) : null, [site]);
}

export function useUsers(enabled = true) {
  const site = useSiteId();
  return useLiveQuery<UserProfile>(() => site && enabled ? query(
      collection(firebase().db, "usuarios"),
      where("sedeId", "==", site),
      orderBy("nombre"),
      limit(500),
  ) : null, [site, enabled]);
}

export function windowIsOpen(window: Window, nowMillis: number): boolean {
  return window.estado === "ABIERTA" && window.inicio.toMillis() <= nowMillis && nowMillis < window.fin.toMillis();
}
