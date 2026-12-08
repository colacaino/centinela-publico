import type {Metadata} from "next";
import {LevelBadge, StateBadge, DeviceStateBadge} from "@/components/Badges";
import {MuestraInforme, MuestrasIndicadores, MuestrasOperacion} from "./Muestras";

export const metadata: Metadata = {title: "Guía de diseño de Centinela", robots: {index: false, follow: false}};

// Guía visual del sistema «Señal y pizarra» (ADR-033). Página estática y pública: muestra los
// componentes reales del panel con datos de ejemplo, sin leer nada de Firebase.
export default function GuiaPage() {
  return (
    <main className="content guia">
      <p className="marca"><span className="senal" aria-hidden="true" />Centinela</p>
      <h1>Guía de diseño</h1>
      <p className="intro">Señal y pizarra: el color solo comunica urgencia o seguridad, y cada estado se reconoce también por su forma y su texto.</p>

      <MuestrasOperacion />

      <h2>Indicadores</h2>
      <MuestrasIndicadores />

      <h2>Informe del simulacro</h2>
      <MuestraInforme />

      <h2>Placa de sala</h2>
      <p className="placa-sala">Sala 204</p>
      <p className="placa-detalle">Segundo piso, pabellón B</p>

      <h2>Niveles y estados</h2>
      <p className="row-actions"><LevelBadge nivel="1" /><LevelBadge nivel="2" /><LevelBadge nivel="3" /><LevelBadge nivel="1" efectivo="2" /></p>
      <p className="row-actions">
        {["CREATED", "ESCALATED", "ACKNOWLEDGED", "RESOLVED", "CANCELLED", "EXPIRED"].map((estado) => <StateBadge key={estado} estado={estado} />)}
      </p>
      <p className="row-actions">
        <DeviceStateBadge estado="activo" conectado={true} /><DeviceStateBadge estado="revisar" conectado={true} />
        <DeviceStateBadge estado="desconectado" conectado={false} /><DeviceStateBadge estado="activo" conectado={null} />
      </p>

      <h2>Controles</h2>
      <div className="card">
        <form>
          <div className="field"><label htmlFor="g-correo">Correo institucional</label><input id="g-correo" type="email" placeholder="nombre@colegio.cl" /></div>
          <p className="row-actions">
            <button type="button" className="button primary">Crear y enviar invitación</button>
            <button type="button" className="button secondary">Volver</button>
            <button type="button" className="button danger">Revocar botón</button>
          </p>
        </form>
      </div>
      <p className="state state-ok">Invitación enviada a ana.rojas@colegio.cl.</p>
      <p className="state state-error">No se pudo enviar el correo. Revisa la conexión e inténtalo de nuevo.</p>
    </main>
  );
}
