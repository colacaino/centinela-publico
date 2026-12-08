import type {ReactNode} from "react";
import {DeviceStateBadge} from "./Badges";
import {formatDateTime, formatElapsed, toMillis} from "@/lib/format";
import type {Row} from "@/lib/data";
import type {Device} from "@/lib/queries";

// HU-28: un botón físico con su latido en vivo. El botón envía señal de vida cada 60 s; si
// pasaron menos de 150 s desde la última, el latido se muestra encendido.
export const LATIDO_VIVO_SEG = 150;

export function TarjetaBoton({device, sala, now, children}: {device: Row<Device>; sala: string; now: number; children?: ReactNode}) {
  const seen = toMillis(device.lastSeenAt);
  const seconds = seen === null ? null : Math.floor((now - seen) / 1000);
  const revoked = device.estado === "revocado";
  const alive = seconds !== null && seconds < LATIDO_VIVO_SEG && device.conectado !== false && !revoked;
  return (
    <li className={`boton-tarjeta ${revoked ? "revocado" : ""}`}>
      <div className="boton-cabeza">
        <div>
          <h3>{device.nombre}</h3>
          <p className="placa-sala compacta">{sala}</p>
        </div>
        <DeviceStateBadge estado={device.estado} conectado={device.conectado} />
      </div>
      <p className={`boton-latido ${alive ? "vivo" : ""}`}>
        <span className="tabular">{seen === null ? "Nunca se ha conectado" : `Visto hace ${formatElapsed(seen, now)}`}</span>
        <span className="hint">{seen === null ? "Espera su primera señal de vida" : formatDateTime(device.lastSeenAt)}</span>
      </p>
      <dl className="kv boton-datos">
        <dt>Identificador</dt><dd><code>{device.id}</code></dd>
        <dt>Firmware</dt><dd>{device.firmwareVersion || "—"}</dd>
      </dl>
      {children ? <div className="row-actions">{children}</div> : null}
    </li>
  );
}
