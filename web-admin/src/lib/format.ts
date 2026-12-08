// Textos y formatos en español de Chile. El nivel siempre se muestra con texto, nunca solo
// con color (WCAG 1.4.1).
export const TIME_ZONE = "America/Santiago";

// Tipo de situación de una alerta, según el texto con que se cerró (IA o reglas).
export const TIPO_LABELS: Record<string, string> = {
  salud: "Salud",
  conducta: "Conducta y convivencia",
  seguridad: "Seguridad",
  infraestructura: "Infraestructura",
  falsa_alarma: "Falsa alarma",
  otro: "Otro",
};

export const LEVEL_LABELS: Record<string, string> = {"1": "Apoyo", "2": "Urgente", "3": "Crítico"};

export const STATE_LABELS: Record<string, string> = {
  CREATED: "Creada",
  NOTIFIED: "Notificada",
  ESCALATED: "Escalada",
  ACKNOWLEDGED: "Atendida",
  RESOLVED: "Resuelta",
  CANCELLED: "Cancelada",
  EXPIRED: "Vencida",
};

export const ACTIVE_STATES = ["CREATED", "NOTIFIED", "ESCALATED", "ACKNOWLEDGED"];
export const PENDING_STATES = ["CREATED", "NOTIFIED", "ESCALATED"];

export const ORIGIN_LABELS: Record<string, string> = {app: "Aplicación", dispositivo: "Botón físico"};

export const ROLE_LABELS: Record<string, string> = {
  docente: "Docente",
  inspector: "Inspectoría",
  convivencia: "Convivencia",
  direccion: "Dirección",
  admin: "Administración",
};

export const RECEIVER_ROLES = ["inspector", "convivencia", "direccion"];

export const DEVICE_STATE_LABELS: Record<string, string> = {
  activo: "Activo",
  revisar: "En revisión",
  desconectado: "Desconectado",
  revocado: "Revocado",
};

export const WINDOW_STATE_LABELS: Record<string, string> = {
  PLANIFICADA: "Planificada",
  PROGRAMADA: "Programada",
  ABIERTA: "Abierta",
  CERRADA: "Cerrada",
};

export const EVENT_LABELS: Record<string, string> = {
  CREATED: "Alerta creada",
  NOTIFIED: "Notificación enviada",
  ESCALATED: "Escalada al nivel siguiente",
  PRESENTADA: "Mostrada en un teléfono",
  ACKNOWLEDGED: "Atendida",
  RESOLVED: "Resuelta",
  CANCELLED: "Cancelada",
  EXPIRED: "Vencida sin atención",
  PROVISIONADO: "Botón provisionado",
  ACTUALIZADO: "Botón editado",
  REVOCADO: "Botón revocado",
  PULSACION_REPETIDA: "Pulsación con una alerta activa",
  PULSACION_DESCARTADA: "Pulsación corta descartada (menos de 2 s)",
  BOTON_MANTENIDO: "Mantenido más de 30 s (posible trabado)",
  REVISAR: "Más de 3 alertas en 10 minutos",
  REVISADO: "Marcado como revisado",
  DESCONECTADO: "Sin señal de vida",
  CONECTADO: "Volvió la señal",
  FUERA_VENTANA: "Pulsado fuera de ventana",
  REPLAY_RECHAZADO: "Solicitud repetida rechazada",
  TIMESTAMP_VENCIDO: "Hora del botón fuera de rango",
  INTENTOS_INFORMADOS: "Informó intentos no entregados",
};

type TimestampLike = {toMillis(): number} | number | null | undefined;

export function toMillis(value: TimestampLike): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return value;
  return typeof value.toMillis === "function" ? value.toMillis() : null;
}

const dateTime = new Intl.DateTimeFormat("es-CL", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export function formatDateTime(value: TimestampLike): string {
  const millis = toMillis(value);
  return millis === null ? "—" : dateTime.format(new Date(millis));
}

// Tiempo transcurrido legible: «45 s», «2 min 05 s», «1 h 03 min».
export function formatElapsed(fromMillis: number | null, nowMillis: number): string {
  if (fromMillis === null) return "—";
  const seconds = Math.max(0, Math.floor((nowMillis - fromMillis) / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ${String(seconds % 60).padStart(2, "0")} s`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

// Valor para <input type="datetime-local"> en hora de Chile, y su inverso.
export function toLocalInput(millis: number): string {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date(millis));
  return parts.replace(" ", "T");
}

export function fromLocalInput(value: string): number {
  // El navegador interpreta el valor en su propia zona; en el piloto es la de Chile.
  return new Date(value).getTime();
}
