"use client";

import {useState} from "react";
import {collection, limit, orderBy, query, where, type Timestamp} from "firebase/firestore";
import {AsyncState} from "@/components/AsyncState";
import {DeviceStateBadge, OriginLabel} from "@/components/Badges";
import {ReasonDialog} from "@/components/Dialog";
import {Notice, useNotice} from "@/components/Notice";
import {Screen} from "@/components/Shell";
import {call, errorMessage, useLiveQuery, type Row} from "@/lib/data";
import {firebase} from "@/lib/firebase";
import {formatDateTime} from "@/lib/format";
import {isAdmin} from "@/lib/permissions";
import {useDevices, useSiteConfig, useSiteId, type Device} from "@/lib/queries";
import {useSession} from "@/lib/session";

type Attempt = {
  tipo: string;
  origen: string;
  salaNombreSnapshot?: string | null;
  nombreEmisorSnapshot?: string;
  ocurridoAt?: Timestamp | null;
  informadoAt: Timestamp;
  cantidad?: number;
  horaConfiable?: boolean;
};

// HU-33: intentos que no alcanzaron a enviarse, nunca convertidos en alerta. HU-31: botones
// que quedaron en revisión por exceso de alertas.
export default function IntentosPage() {
  const site = useSiteId();
  const {claims, user} = useSession();
  const config = useSiteConfig();
  const {notice, ok, clear} = useNotice();
  const [reviewing, setReviewing] = useState<Row<Device> | null>(null);
  const allowed = isAdmin(claims) || Boolean(user && config.data?.contraparteUids?.includes(user.uid));
  const attempts = useLiveQuery<Attempt>(() => site && allowed ? query(
      collection(firebase().db, "intentosNoEntregados"),
      where("sedeId", "==", site),
      orderBy("informadoAt", "desc"),
      limit(200),
  ) : null, [site, allowed]);
  const devices = useDevices(allowed);
  const inReview = devices.data.filter((device) => device.estado === "revisar");

  if (!config.loading && !allowed) {
    return (
      <Screen id="intentos" title="Intentos y revisión">
        <p className="state state-empty">Solo el administrador y la contraparte de la sede ven esta sección.</p>
      </Screen>
    );
  }

  return (
    <Screen id="intentos" title="Intentos y revisión" intro="Lo que no alcanzó a enviarse y los botones que requieren una revisión en terreno.">
      <Notice value={notice} onDismiss={clear} />
      <h2>Botones en revisión</h2>
      <AsyncState loading={devices.loading} error={devices.error} empty={!inReview.length} emptyText="Ningún botón está en revisión.">
        <div className="table-wrap">
          <table>
            <caption>Más de 3 alertas en 10 minutos: la alerta no se bloqueó, pero hay que revisar el botón</caption>
            <thead><tr><th scope="col">Botón</th><th scope="col">Estado</th><th scope="col">Desde</th><th scope="col">Acciones</th></tr></thead>
            <tbody>
              {inReview.map((device) => (
                <tr key={device.id}>
                  <td>{device.nombre}</td>
                  <td><DeviceStateBadge estado={device.estado} conectado={device.conectado} /></td>
                  <td>{formatDateTime(device.revisarDesde || null)}</td>
                  <td>
                    {isAdmin(claims) ? (
                      <button type="button" className="button primary small" onClick={() => setReviewing(device)}>
                        Marcar revisado<span className="sr-only"> {device.nombre}</span>
                      </button>
                    ) : "Lo marca el administrador"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AsyncState>

      <h2>Intentos no entregados</h2>
      <AsyncState loading={attempts.loading} error={attempts.error} empty={!attempts.data.length} emptyText="No hay intentos no entregados.">
        <div className="table-wrap">
          <table>
            <caption>Informados al recuperar la conexión. La hora del intento la informa el teléfono o el botón: es aproximada.</caption>
            <thead>
              <tr><th scope="col">Tipo</th><th scope="col">Origen</th><th scope="col">Sala</th><th scope="col">Quién</th><th scope="col">Ocurrió (aprox.)</th><th scope="col">Informado</th></tr>
            </thead>
            <tbody>
              {attempts.data.map((attempt) => (
                <tr key={attempt.id}>
                  <td>{attempt.tipo === "DESBORDE_INTENTOS" ? `Desborde: ${attempt.cantidad} intento(s) descartado(s)` : "Intento no entregado"}</td>
                  <td><OriginLabel origen={attempt.origen} /></td>
                  <td>{attempt.salaNombreSnapshot || "—"}</td>
                  <td>{attempt.nombreEmisorSnapshot || "—"}</td>
                  <td>{attempt.horaConfiable === false ? "Hora no disponible" : formatDateTime(attempt.ocurridoAt || null)}</td>
                  <td>{formatDateTime(attempt.informadoAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AsyncState>
      {reviewing ? (
        <ReasonDialog
          title={`Marcar revisado: ${reviewing.nombre}`}
          description="Anota qué se revisó en terreno (por ejemplo, la tapa o el montaje)."
          actionLabel="Marcar revisado"
          onClose={() => setReviewing(null)}
          onConfirm={async (nota) => {
            try {
              await call("marcarDispositivoRevisado", {deviceId: reviewing.id, nota});
              ok(`${reviewing.nombre} quedó revisado.`);
            } catch (caught) {
              throw new Error(errorMessage(caught));
            }
          }}
        />
      ) : null}
    </Screen>
  );
}
