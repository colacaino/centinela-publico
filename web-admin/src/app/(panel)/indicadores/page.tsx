"use client";

import {useCallback, useEffect, useState} from "react";
import {AsyncState} from "@/components/AsyncState";
import {Senal} from "@/components/Badges";
import {Columnas, Hileras, ReglaPlazo, segundos, type Barra} from "@/components/Graficos";
import {Screen} from "@/components/Shell";
import {call, errorMessage} from "@/lib/data";
import {LEVEL_LABELS, TIME_ZONE, TIPO_LABELS} from "@/lib/format";

// HU-14: indicadores del protocolo. Los calcula el servidor (indicadoresSede) y solo
// devuelve agregados: ninguna persona aparece en esta pantalla.
type Indicadores = {
  desdeMillis: number;
  hastaMillis: number;
  escalamientoSeg: number;
  total: number;
  porNivel: Record<string, number>;
  porEstado: Record<string, number>;
  porOrigen: {app: number; dispositivo: number};
  escaladas: number;
  simulacros: number;
  truncado: boolean;
  atencion: {
    atendidas: number;
    medianaSeg: number | null;
    p90Seg: number | null;
    dentroDelPlazo: number;
    pctDentroDelPlazo: number | null;
    histograma: {hastaSeg: number | null; n: number}[];
    medianaPorNivel: Record<string, number | null>;
  };
  porSala: {sala: string; total: number; medianaSeg: number | null}[];
  porDia: ({dia: string; total: number} & Record<string, number | string>)[];
  porTipo?: Record<string, number>;
  tipos?: {clasificadas: number; sinClasificar: number; conIa: number; falsasAlarmasPorSala: {sala: string; veces: number}[]};
};

const DAY = 86_400_000;
const PERIODOS = [
  {clave: "7", etiqueta: "7 días"},
  {clave: "30", etiqueta: "30 días"},
  {clave: "90", etiqueta: "90 días"},
  {clave: "anio", etiqueta: "Año escolar"},
] as const;

// Fin del día de hoy en Chile, para que el periodo incluya el día completo.
function endOfTodayChile(): number {
  const today = new Intl.DateTimeFormat("sv-SE", {timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit"}).format(new Date());
  return new Date(`${today}T00:00:00`).getTime() + DAY;
}

function rango(clave: string): {desdeMillis: number; hastaMillis: number} {
  const hasta = endOfTodayChile();
  if (clave === "anio") {
    const year = new Date(hasta - 1).getFullYear();
    const marzo = new Date(`${year}-03-01T00:00:00`).getTime();
    return {desdeMillis: marzo < hasta ? marzo : new Date(`${year - 1}-03-01T00:00:00`).getTime(), hastaMillis: hasta};
  }
  return {desdeMillis: hasta - Number(clave) * DAY, hastaMillis: hasta};
}

const diaCorto = new Intl.DateTimeFormat("es-CL", {day: "numeric", month: "short", timeZone: "UTC"});
const fechaLarga = new Intl.DateTimeFormat("es-CL", {day: "numeric", month: "long", year: "numeric", timeZone: TIME_ZONE});

function etiquetaDia(dia: string): string {
  return diaCorto.format(new Date(`${dia}T12:00:00Z`)).replace(".", "");
}

// Semanas en vez de días cuando el periodo es largo: 90 columnas no se leen.
function agruparDias(porDia: Indicadores["porDia"]): Barra[] {
  const semanal = porDia.length > 45;
  if (!semanal) {
    return porDia.map((day) => ({
      clave: day.dia,
      etiqueta: etiquetaDia(day.dia),
      valor: day.total,
      detalle: day.total ? ["1", "2", "3"].filter((level) => Number(day[level])).map((level) => `${day[level]} ${LEVEL_LABELS[level].toLowerCase()}`).join(", ") : undefined,
    }));
  }
  const semanas: Barra[] = [];
  for (let index = 0; index < porDia.length; index += 7) {
    const tramo = porDia.slice(index, index + 7);
    const total = tramo.reduce((sum, day) => sum + day.total, 0);
    semanas.push({clave: tramo[0].dia, etiqueta: `Sem. ${etiquetaDia(tramo[0].dia)}`, valor: total, detalle: `del ${etiquetaDia(tramo[0].dia)} al ${etiquetaDia(tramo[tramo.length - 1].dia)}`});
  }
  return semanas;
}

// Tramos cortos para que quepan bajo cada columna: «0–30 s», «90 s–3 min», «+3 min».
function corto(value: number): string {
  return value >= 120 && value % 60 === 0 ? `${value / 60} min` : `${value} s`;
}

function tramoTexto(desde: number, hasta: number | null): string {
  if (hasta === null) return `+${corto(desde)}`;
  const a = corto(desde);
  const b = corto(hasta);
  return a.endsWith(" s") && b.endsWith(" s") ? `${desde}–${b}` : `${a}–${b}`;
}

export default function IndicadoresPage() {
  const [periodo, setPeriodo] = useState<string>("30");
  const [datos, setDatos] = useState<Indicadores | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);

  const cargar = useCallback(async (clave: string) => {
    setCargando(true);
    setError(null);
    try {
      setDatos(await call<Indicadores>("indicadoresSede", rango(clave)));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    // La carga se dispara al elegir el periodo; el estado se escribe al llegar la respuesta.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar(periodo);
  }, [periodo, cargar]);

  const atencion = datos?.atencion;
  const plazo = datos?.escalamientoSeg || 90;
  const histograma: Barra[] = atencion ? atencion.histograma.map((tramo, index, all) => {
    const desde = index === 0 ? 0 : all[index - 1].hastaSeg || 0;
    const dentro = tramo.hastaSeg !== null && tramo.hastaSeg <= plazo;
    return {clave: String(tramo.hastaSeg), etiqueta: tramoTexto(desde, tramo.hastaSeg), valor: tramo.n, tono: dentro ? "plazo" : "fuera", detalle: dentro ? "antes de escalar" : "después del plazo"};
  }) : [];
  const indiceUmbral = atencion ? atencion.histograma.findIndex((tramo) => tramo.hastaSeg === null || tramo.hastaSeg > plazo) : -1;

  return (
    <Screen
      id="indicadores"
      title="Indicadores"
      intro="Cuánto tarda la sede en responder a una alerta. Miden el protocolo, no a las personas: aquí no aparece ningún nombre."
      actions={
        <div className="segmentos" role="group" aria-label="Periodo">
          {PERIODOS.map((item) => (
            <button key={item.clave} type="button" aria-pressed={periodo === item.clave} onClick={() => setPeriodo(item.clave)}>{item.etiqueta}</button>
          ))}
        </div>
      }
    >
      <AsyncState loading={cargando && !datos} error={error} loadingText="Calculando indicadores…">
        {datos && atencion ? (
          <div className={`indicadores ${cargando ? "recalculando" : ""}`} aria-busy={cargando}>
            <p className="periodo-texto">
              Del {fechaLarga.format(datos.desdeMillis)} al {fechaLarga.format(datos.hastaMillis - 1)}
              {datos.simulacros ? `, ${datos.simulacros} ${datos.simulacros === 1 ? "simulacro" : "simulacros"}` : ""}.
              {datos.truncado ? " Hay demasiadas alertas: se calcularon las 5.000 más recientes." : ""}
            </p>

            <section className="titular" aria-labelledby="titulo-respuesta">
              <div className="titular-cifra">
                <h2 id="titulo-respuesta">Hasta que alguien va</h2>
                <p className="cifra-grande tabular">{atencion.medianaSeg === null ? "Sin datos" : segundos(atencion.medianaSeg)}</p>
                <p className="hint">Mediana de {atencion.atendidas} {atencion.atendidas === 1 ? "alerta atendida" : "alertas atendidas"}: la mitad se atendió en este tiempo o menos.</p>
              </div>
              <ReglaPlazo mediana={atencion.medianaSeg} p90={atencion.p90Seg} plazo={plazo} />
            </section>

            <dl className="cifras cifras-indicadores">
              <div>
                <dt>Atendidas antes de escalar</dt>
                <dd className="tabular">{atencion.pctDentroDelPlazo === null ? "—" : `${atencion.pctDentroDelPlazo.toLocaleString("es-CL")} %`}</dd>
                <dd className="cifra-nota">{atencion.dentroDelPlazo} de {datos.total - (datos.porEstado.CANCELLED || 0)}, sin contar las canceladas</dd>
              </div>
              <div>
                <dt>Alertas</dt>
                <dd className="tabular">{datos.total}</dd>
                <dd className="cifra-nota">{datos.porOrigen.dispositivo} desde botones físicos</dd>
              </div>
              <div>
                <dt>Escaladas</dt>
                <dd className="tabular">{datos.escaladas}</dd>
                <dd className="cifra-nota">nadie fue en {plazo} s y subió de nivel</dd>
              </div>
              <div className={datos.porEstado.EXPIRED ? "cifra-alerta" : ""}>
                <dt>Vencidas sin atención</dt>
                <dd className="tabular">{datos.porEstado.EXPIRED || 0}</dd>
                <dd className="cifra-nota">{datos.porEstado.EXPIRED ? "revisa el protocolo de esos casos" : "ninguna alerta quedó sin respuesta"}</dd>
              </div>
            </dl>

            {datos.total === 0 ? (
              <p className="state state-empty">No hubo alertas en este periodo. Abre un simulacro en «Simulacros» para medir la respuesta.</p>
            ) : (
              <div className="graficos">
                <Columnas
                  titulo={datos.porDia.length > 45 ? "Alertas por semana" : "Alertas por día"}
                  unidad="alertas"
                  barras={agruparDias(datos.porDia)}
                />
                <Columnas
                  titulo="Tiempo hasta que alguien va"
                  unidad="alertas"
                  marcas="todas"
                  barras={histograma}
                  umbral={indiceUmbral > 0 ? {indice: indiceUmbral, texto: `escala a los ${plazo} s`} : undefined}
                  leyenda={<><span className="clave tono-plazo" />Antes de escalar<span className="clave tono-fuera" />Después del plazo</>}
                />
                <Hileras
                  titulo="Por urgencia"
                  unidad="alertas"
                  marcador="nivel"
                  filas={["1", "2", "3"].map((level) => ({
                    clave: level,
                    etiqueta: LEVEL_LABELS[level],
                    valor: datos.porNivel[level] || 0,
                    senal: <Senal tono={level === "1" ? "apoyo" : level === "2" ? "urgente" : "critico"} />,
                    nota: atencion.medianaPorNivel[level] === null ? "sin atenciones" : `mediana ${segundos(atencion.medianaPorNivel[level] as number)}`,
                  }))}
                />
                <Hileras
                  titulo="Salas con más alertas"
                  unidad="alertas"
                  filas={datos.porSala.map((sala) => ({
                    clave: sala.sala,
                    etiqueta: sala.sala,
                    valor: sala.total,
                    nota: sala.medianaSeg === null ? "sin atenciones" : `mediana ${segundos(sala.medianaSeg)}`,
                  }))}
                />
              </div>
            )}

            {datos.total > 0 && datos.porTipo && datos.tipos ? (
              <section className="que-paso" aria-labelledby="titulo-que-paso">
                <h2 id="titulo-que-paso">Qué pasó en las alertas</h2>
                <p className="hint">
                  Se lee en lo que escribió quien cerró cada alerta.{" "}
                  {datos.tipos.clasificadas === 0 ?
                    "Aún no hay alertas cerradas con texto en este periodo." :
                    `${datos.tipos.clasificadas} de ${datos.total} alertas clasificadas, ${datos.tipos.conIa === datos.tipos.clasificadas ? "todas" : datos.tipos.conIa} con IA${datos.tipos.conIa === datos.tipos.clasificadas ? "" : "; el resto, por palabras clave"}.`}
                </p>
                {datos.tipos.clasificadas > 0 ? (
                  <div className="graficos">
                    <Hileras
                      titulo="Tipo de situación"
                      unidad="alertas"
                      filas={Object.keys(TIPO_LABELS)
                          .map((tipo) => ({clave: tipo, etiqueta: TIPO_LABELS[tipo], valor: datos.porTipo?.[tipo] || 0}))
                          .filter((fila) => fila.valor > 0)
                          .sort((a, b) => b.valor - a.valor)}
                    />
                    {datos.tipos.falsasAlarmasPorSala.length ? (
                      <Hileras
                        titulo="Dónde hubo falsas alarmas"
                        unidad="falsas alarmas"
                        filas={datos.tipos.falsasAlarmasPorSala.map((sala) => ({clave: sala.sala, etiqueta: sala.sala, valor: sala.veces}))}
                      />
                    ) : (
                      <p className="state state-empty">Ninguna falsa alarma en este periodo.</p>
                    )}
                  </div>
                ) : null}
              </section>
            ) : null}
            <p className="hint nota-privacidad">
              Cálculo en el servidor con las alertas de la sede del periodo. El plazo para escalar viene de la configuración de la sede.
            </p>
          </div>
        ) : null}
      </AsyncState>
    </Screen>
  );
}
