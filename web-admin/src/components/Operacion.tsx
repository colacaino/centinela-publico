"use client";

import Link from "next/link";
import type {ReactNode} from "react";
import {LevelBadge, OriginLabel, Senal, StateBadge} from "./Badges";
import {IncidentActions} from "./IncidentActions";
import {LEVEL_LABELS, PENDING_STATES, ROLE_LABELS, formatElapsed, toMillis} from "@/lib/format";
import type {Row} from "@/lib/data";
import type {Device, Incident, Room, Window} from "@/lib/queries";

// Piezas de la operación en vivo: la franja de simulacro, la alerta activa y el tablero de
// salas. Las comparten el Inicio y la guía de diseño.

const horaCorta = new Intl.DateTimeFormat("es-CL", {timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit"});

export function FranjaSimulacro({ventana, accion}: {ventana: Window | null | undefined; accion?: ReactNode}) {
  if (ventana) {
    return (
      <div className="franja-simulacro" role="status">
        <p>
          <Senal tono="apoyo" patron="lenta" />
          <span>Simulacro autorizado hasta las {horaCorta.format(ventana.fin.toMillis())}<span className="franja-detalle">{ventana.descripcion}</span></span>
          {accion}
        </p>
      </div>
    );
  }
  return (
    <p className="franja-cerrada" role="status">
      <Senal tono="niebla" patron="hueca" />
      <span>No hay simulacro abierto. Los teléfonos muestran «Usa el canal habitual» y el sistema no recibe alertas.</span>
      {accion}
    </p>
  );
}

function quienAtiende(incident: Incident): string | null {
  if (!incident.acknowledgedByName) return null;
  const role = ROLE_LABELS[incident.acknowledgedByRole || ""] || incident.acknowledgedByRole;
  return role ? `${incident.acknowledgedByName} (${role})` : incident.acknowledgedByName;
}

// Una alerta activa: la franja con el color del nivel, la sala como letrero de puerta y la
// cuenta del escalamiento como un medidor que se va llenando.
export function AlertaViva({incident, now, escalamientoSeg, onDone}: {
  incident: Row<Incident>;
  now: number;
  escalamientoSeg: number;
  onDone?: (text: string) => void;
}) {
  const created = toMillis(incident.createdAt);
  const pending = PENDING_STATES.includes(incident.estado);
  const elapsed = created === null ? 0 : Math.max(0, (now - created) / 1000);
  const toEscalate = Math.max(0, Math.ceil(escalamientoSeg - elapsed));
  const atiende = quienAtiende(incident);
  const nivel = incident.nivelEfectivo || incident.nivel;
  return (
    <li className={`alerta-viva nivel-${nivel} ${pending ? "pendiente" : "en-camino"}`}>
      <div className="alerta-cabeza">
        <LevelBadge nivel={incident.nivel} efectivo={incident.nivelEfectivo} />
        <StateBadge estado={incident.estado} />
        <span className="alerta-tiempo tabular"><span className="sr-only">Hace </span>{formatElapsed(created, now)}</span>
      </div>
      <h3 className="placa-sala">{incident.salaNombreSnapshot}</h3>
      <p className="alerta-origen">
        {incident.origen === "dispositivo" ? "Desde el botón físico de la sala" : <>Envía {incident.nombreEmisorSnapshot} desde la <OriginLabel origen={incident.origen} /></>}
      </p>
      {pending ? (
        <div className="medidor" role="meter" aria-label="Tiempo para escalar" aria-valuemin={0} aria-valuemax={escalamientoSeg}
          aria-valuenow={Math.min(escalamientoSeg, Math.round(elapsed))}
          aria-valuetext={toEscalate > 0 ? `Escala en ${toEscalate} s` : "Plazo de escalamiento cumplido"}>
          <span className="medidor-barra"><span style={{width: `${Math.min(100, (elapsed / escalamientoSeg) * 100)}%`}} /></span>
          <span className="medidor-texto">
            <strong>Nadie aún</strong>
            <span className="tabular">{toEscalate > 0 ? `escala en ${toEscalate} s` : "plazo cumplido"}</span>
          </span>
        </div>
      ) : (
        <p className="alerta-atiende"><Senal tono="salida" />En camino: {atiende || "alguien del equipo"}</p>
      )}
      <div className="row-actions">
        <Link className="button secondary small" href={`/incidentes/?id=${incident.id}`}>Ver detalle<span className="sr-only"> de {incident.salaNombreSnapshot}</span></Link>
        <IncidentActions incidentId={incident.id} estado={incident.estado} onDone={onDone} />
      </div>
    </li>
  );
}

type Zona = {
  id: string;
  sala: string;
  detalle: string;
  incidente: Row<Incident> | null;
  boton: Row<Device> | null;
};

const SEVERIDAD = (incident: Incident) => Number(incident.nivelEfectivo || incident.nivel) * 10 + (PENDING_STATES.includes(incident.estado) ? 1 : 0);

export function armarZonas(rooms: Row<Room>[], incidents: Row<Incident>[], devices: Row<Device>[]): Zona[] {
  return rooms.filter((room) => room.active !== false).map((room) => {
    const own = incidents.filter((incident) => incident.salaId === room.id).sort((a, b) => SEVERIDAD(b) - SEVERIDAD(a));
    return {
      id: room.id,
      sala: room.nombre,
      detalle: [room.piso, room.edificio].filter(Boolean).join(", "),
      incidente: own[0] || null,
      boton: devices.find((device) => device.salaId === room.id && device.estado !== "revocado") || null,
    };
  });
}

function estadoBoton(device: Device | null): {texto: string; tono: "salida" | "critico" | "apoyo" | "niebla"; patron: "fija" | "hueca"} {
  if (!device) return {texto: "Sin botón", tono: "niebla", patron: "hueca"};
  if (device.estado === "revisar") return {texto: "Botón en revisión", tono: "apoyo", patron: "fija"};
  if (device.estado === "desconectado" || device.conectado === false) return {texto: "Botón sin señal", tono: "critico", patron: "hueca"};
  if (device.conectado === null) return {texto: "Botón aún sin señal", tono: "niebla", patron: "hueca"};
  return {texto: "Botón en línea", tono: "salida", patron: "fija"};
}

// El tablero de salas funciona como el panel de zonas de una central de alarmas: cada sala
// conserva su lugar y se enciende con el color de la urgencia mientras nadie la atiende.
export function TableroSalas({zonas, now, conBotones}: {zonas: Zona[]; now: number; conBotones: boolean}) {
  return (
    <div className="tablero">
      {zonas.map((zona) => {
        const incident = zona.incidente;
        const pending = incident ? PENDING_STATES.includes(incident.estado) : false;
        const nivel = incident ? incident.nivelEfectivo || incident.nivel : null;
        const boton = estadoBoton(zona.boton);
        const clase = incident ? (pending ? `alerta-${nivel}` : "atendida") : "";
        const contenido = (
          <>
            <div>
              <h3 className="placa-sala compacta">{zona.sala}</h3>
              {zona.detalle ? <p className="placa-detalle">{zona.detalle}</p> : null}
            </div>
            <p className="zona-estado">
              {incident && pending ? (
                <><Senal tono="critico" patron={nivel === "3" || incident.estado === "ESCALATED" ? "rapida" : "lenta"} />
                  <span>{LEVEL_LABELS[nivel || ""]}, sin atender hace <span className="tabular">{formatElapsed(toMillis(incident.createdAt), now)}</span></span></>
              ) : incident ? (
                <><Senal tono="salida" /><span>En camino: {incident.acknowledgedByName || "alguien del equipo"}</span></>
              ) : (
                <><Senal tono="niebla" patron="hueca" />En calma</>
              )}
            </p>
            {conBotones ? <p className="zona-boton"><Senal tono={boton.tono} patron={boton.patron} />{boton.texto}</p> : null}
          </>
        );
        return incident ? (
          <Link key={zona.id} href={`/incidentes/?id=${incident.id}`} className={`zona ${clase}`}
            aria-label={`${zona.sala}: ${LEVEL_LABELS[nivel || ""]}, ${pending ? "sin atender" : "en atención"}. Ver detalle`}>
            {contenido}
          </Link>
        ) : (
          <article key={zona.id} className="zona" aria-label={`${zona.sala}: en calma`}>{contenido}</article>
        );
      })}
    </div>
  );
}

export function resumenZonas(zonas: Zona[]): string {
  const alerta = zonas.filter((zona) => zona.incidente && PENDING_STATES.includes(zona.incidente.estado)).length;
  const atencion = zonas.filter((zona) => zona.incidente && !PENDING_STATES.includes(zona.incidente.estado)).length;
  const calma = zonas.length - alerta - atencion;
  const partes = [];
  if (alerta) partes.push(`${alerta} con alerta sin atender`);
  if (atencion) partes.push(`${atencion} en atención`);
  partes.push(`${calma} en calma`);
  return `${zonas.length} ${zonas.length === 1 ? "sala" : "salas"}: ${partes.join(", ")}.`;
}
