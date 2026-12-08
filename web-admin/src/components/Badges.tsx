import {DEVICE_STATE_LABELS, LEVEL_LABELS, ORIGIN_LABELS, STATE_LABELS, WINDOW_STATE_LABELS} from "@/lib/format";

// La señal imita el LED del botón físico: el patrón (fija, lenta, rápida, hueca) distingue el
// estado sin depender del color, y el texto siempre lo nombra (WCAG 1.4.1, ADR-033).
type Patron = "fija" | "lenta" | "rapida" | "hueca";

export function Senal({tono, patron = "fija"}: {tono: "apoyo" | "urgente" | "critico" | "salida" | "niebla"; patron?: Patron}) {
  return <span className={`senal senal-${tono} ${patron === "fija" ? "" : patron}`} aria-hidden="true" />;
}

const STATE_SIGNAL: Record<string, {tono: "urgente" | "critico" | "salida" | "niebla"; patron: Patron}> = {
  CREATED: {tono: "urgente", patron: "lenta"},
  NOTIFIED: {tono: "urgente", patron: "lenta"},
  ESCALATED: {tono: "critico", patron: "rapida"},
  ACKNOWLEDGED: {tono: "salida", patron: "fija"},
  RESOLVED: {tono: "salida", patron: "hueca"},
  CANCELLED: {tono: "niebla", patron: "hueca"},
  EXPIRED: {tono: "niebla", patron: "hueca"},
};

const DEVICE_SIGNAL: Record<string, {tono: "apoyo" | "critico" | "salida" | "niebla"; patron: Patron}> = {
  activo: {tono: "salida", patron: "lenta"},
  revisar: {tono: "apoyo", patron: "fija"},
  desconectado: {tono: "critico", patron: "rapida"},
  revocado: {tono: "niebla", patron: "hueca"},
};

// El nivel lleva siempre su número y su nombre: el color es solo un refuerzo (WCAG 1.4.1).
export function LevelBadge({nivel, efectivo}: {nivel: string; efectivo?: string}) {
  const escalated = efectivo && efectivo !== nivel;
  return (
    <span className={`badge level level-${nivel}`}>
      {LEVEL_LABELS[nivel] || "Sin nivel"}{" "}
      <span className="badge-note">{escalated ? `(nivel ${nivel}), escalada a ${efectivo}` : `(nivel ${nivel})`}</span>
    </span>
  );
}

export function StateBadge({estado}: {estado: string}) {
  const signal = STATE_SIGNAL[estado];
  return (
    <span className={`badge state-${estado.toLowerCase()}`}>
      {signal ? <Senal tono={signal.tono} patron={signal.patron} /> : null}
      {STATE_LABELS[estado] || estado}
    </span>
  );
}

export function DispatchBadge({status}: {status?: string}) {
  return status === "DESPACHO_VENCIDO" ?
    <span className="badge state-escalated" role="status">Despacho vencido: usa el canal habitual</span> : null;
}

export function DeviceStateBadge({estado, conectado}: {estado: string; conectado?: boolean | null}) {
  return (
    <span className={`badge device-${estado}`}>
      {DEVICE_SIGNAL[estado] ? (
        <Senal
          tono={conectado === false && estado === "activo" ? "critico" : DEVICE_SIGNAL[estado].tono}
          patron={conectado === null && estado !== "revocado" ? "hueca" : DEVICE_SIGNAL[estado].patron}
        />
      ) : null}
      {DEVICE_STATE_LABELS[estado] || estado}
      {estado !== "desconectado" && estado !== "revocado" && conectado === false ? ", sin señal" : null}
      {conectado === null && estado !== "revocado" ? ", aún sin señal" : null}
    </span>
  );
}

export function WindowBadge({estado}: {estado: string}) {
  return <span className={`badge window-${estado.toLowerCase()}`}>{WINDOW_STATE_LABELS[estado] || estado}</span>;
}

export function OriginLabel({origen}: {origen: string}) {
  return <>{ORIGIN_LABELS[origen] || origen}</>;
}
