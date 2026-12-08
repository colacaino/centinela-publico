"use client";

import Link from "next/link";
import {collection, limit, orderBy, query, where} from "firebase/firestore";
import {AsyncState} from "@/components/AsyncState";
import {DeviceStateBadge} from "@/components/Badges";
import {Notice, useNotice} from "@/components/Notice";
import {AlertaViva, armarZonas, FranjaSimulacro, resumenZonas, TableroSalas} from "@/components/Operacion";
import {Screen} from "@/components/Shell";
import {useLiveQuery, useNow} from "@/lib/data";
import {firebase} from "@/lib/firebase";
import {ACTIVE_STATES, formatElapsed, toMillis} from "@/lib/format";
import {canManageWindows} from "@/lib/permissions";
import {incidentScope, useDevices, useOpenWindow, useRooms, useSiteConfig, windowIsOpen, type Incident} from "@/lib/queries";
import {useSession} from "@/lib/session";

export default function InicioPage() {
  const {claims, user} = useSession();
  const config = useSiteConfig();
  const now = useNow();
  const {notice, ok, clear} = useNotice();
  const windows = useOpenWindow();
  const rooms = useRooms();
  const isAdmin = claims?.role === "admin";
  const readsDevices = isAdmin || Boolean(user && config.data?.contraparteUids?.includes(user.uid));
  const devices = useDevices(readsDevices);
  const scope = incidentScope(claims, config.data);
  const alerts = useLiveQuery<Incident>(() => {
    if (!scope) return null;
    const base = collection(firebase().db, "incidentes");
    return isAdmin ?
      query(base, ...scope, where("estado", "in", ACTIVE_STATES), orderBy("createdAt", "desc"), limit(50)) :
      query(base, ...scope, orderBy("createdAt", "desc"), limit(100));
  }, [JSON.stringify(scope && scope.length), claims?.sedeId, isAdmin, JSON.stringify(config.data?.matriz || null)]);

  const active = alerts.data.filter((incident) => ACTIVE_STATES.includes(incident.estado));
  const open = windows.data.find((window) => windowIsOpen(window, now));
  const problems = devices.data.filter((device) => device.estado !== "revocado" && (device.estado !== "activo" || device.conectado === false));
  const zonas = armarZonas(rooms.data, active, devices.data);
  const escalamientoSeg = config.data?.escalamientoSeg || 90;
  const manage = canManageWindows(claims);

  return (
    <Screen id="inicio" title="Inicio" intro="Lo que pasa ahora en la sede: alertas activas, salas y botones.">
      <Notice value={notice} onDismiss={clear} />
      <AsyncState loading={windows.loading} error={windows.error}>
        <FranjaSimulacro
          ventana={open}
          accion={manage ? <Link className="franja-accion" href="/simulacros/">{open ? "Gestionar" : "Abrir un simulacro"}</Link> : null}
        />
      </AsyncState>

      <section aria-labelledby="titulo-activas">
        <h2 id="titulo-activas">Alertas activas{active.length ? <span className="contador tabular">{active.length}</span> : null}</h2>
        <AsyncState
          loading={alerts.loading || config.loading}
          error={alerts.error || config.error}
          empty={!active.length}
          emptyText={scope ? "No hay alertas activas." : "Tu rol no recibe alertas según la matriz de la sede."}
        >
          <ul className="alertas-vivas" aria-label="Alertas activas">
            {active.map((incident) => (
              <AlertaViva key={incident.id} incident={incident} now={now} escalamientoSeg={escalamientoSeg} onDone={ok} />
            ))}
          </ul>
        </AsyncState>
      </section>

      <section aria-labelledby="titulo-tablero">
        <div className="seccion-cabeza">
          <h2 id="titulo-tablero">Tablero de salas</h2>
          {!rooms.loading && zonas.length ? <p className="hint">{resumenZonas(zonas)}</p> : null}
        </div>
        <AsyncState loading={rooms.loading} error={rooms.error} empty={!zonas.length} emptyText="La sede aún no tiene salas activas.">
          <TableroSalas zonas={zonas} now={now} conBotones={readsDevices} />
        </AsyncState>
        {!isAdmin && scope ? <p className="hint nota-tablero">Solo se encienden las salas con alertas de los niveles que recibe tu rol.</p> : null}
      </section>

      {readsDevices ? (
        <section aria-labelledby="titulo-problemas">
          <h2 id="titulo-problemas">Botones con problema</h2>
          <AsyncState
            loading={devices.loading}
            error={devices.error}
            empty={!problems.length}
            emptyText="Todos los botones están activos y con señal."
          >
            <ul className="lista-botones">
              {problems.map((device) => (
                <li key={device.id}>
                  <strong>{device.nombre}</strong>
                  <DeviceStateBadge estado={device.estado} conectado={device.conectado} />
                  <span className="hint tabular">{device.lastSeenAt ? `Visto hace ${formatElapsed(toMillis(device.lastSeenAt), now)}` : "Nunca se ha conectado"}</span>
                  {isAdmin ? <Link href="/botones/">Revisar<span className="sr-only"> {device.nombre}</span></Link> : null}
                </li>
              ))}
            </ul>
          </AsyncState>
        </section>
      ) : null}
    </Screen>
  );
}
