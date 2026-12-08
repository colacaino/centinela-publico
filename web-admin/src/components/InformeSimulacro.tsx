"use client";

import Link from "next/link";
import {useCallback, useEffect, useState} from "react";
import {AsyncState} from "./AsyncState";
import {Senal} from "./Badges";
import {Hileras, segundos} from "./Graficos";
import {call, errorMessage} from "@/lib/data";
import {LEVEL_LABELS, TIME_ZONE} from "@/lib/format";

// HU-15 y HU-26: informe del simulacro. Siempre trae el informe automático (reglas
// explicables); si la redacción con IA resultó, se muestra esa versión y se puede comparar.
type Hallazgo = {titulo: string; evidencia: string; tono: "positivo" | "atencion" | "critico"};
type Recomendacion = {accion: string; porque: string};
type Redaccion = {resumen: string; hallazgos: Hallazgo[]; recomendaciones: Recomendacion[]; temasEncuesta?: {tema: string; menciones: number}[]};
type Ind = {
  total: number;
  escaladas: number;
  escalamientoSeg: number;
  porEstado: Record<string, number>;
  porOrigen: {app: number; dispositivo: number};
  atencion: {atendidas: number; medianaSeg: number | null; pctDentroDelPlazo: number | null};
};
export type Informe = {
  ventanaId: string;
  descripcion: string;
  inicioMillis: number;
  terminoMillis: number;
  indicadores: Ind;
  anterior: {descripcion: string; indicadores: Ind} | null;
  encuesta: {respuestas: number; promedioSupoQueHacer: number | null; alarma: Record<string, number>};
  plan?: {nivelEsperado: string | null; alertasDelNivelEsperado: number | null; salasParticipantes: number; salasSinAlerta: string[]} | null;
  automatico: Redaccion;
  ia: Redaccion | null;
  iaEstado: "ok" | "sin_clave" | "limite" | "error" | "rechazo" | "no_solicitada";
  generadoAtMillis: number;
};

const fecha = new Intl.DateTimeFormat("es-CL", {timeZone: TIME_ZONE, weekday: "long", day: "numeric", month: "long", year: "numeric"});
const hora = new Intl.DateTimeFormat("es-CL", {timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit"});

const TONO: Record<Hallazgo["tono"], {senal: "salida" | "urgente" | "critico"; texto: string}> = {
  positivo: {senal: "salida", texto: "Funcionó"},
  atencion: {senal: "urgente", texto: "Por mejorar"},
  critico: {senal: "critico", texto: "Crítico"},
};

const ESTADO_IA: Record<Informe["iaEstado"], string> = {
  ok: "",
  sin_clave: "La redacción con IA aún no está activa en esta sede: falta configurar la clave.",
  limite: "Se alcanzó el límite diario de informes con IA. Inténtalo mañana.",
  error: "La redacción con IA no respondió esta vez.",
  rechazo: "La IA no redactó este informe.",
  no_solicitada: "",
};

function Delta({actual, anterior}: {actual: number | null; anterior: number | null | undefined}) {
  if (actual === null || anterior === null || anterior === undefined) return null;
  const diff = Math.round(actual - anterior);
  if (Math.abs(diff) < 1) return <dd className="cifra-nota">igual que el anterior</dd>;
  return (
    <dd className={`cifra-nota delta ${diff < 0 ? "mejor" : "peor"}`}>
      {diff < 0 ? "▼" : "▲"} {segundos(Math.abs(diff))} {diff < 0 ? "más rápido" : "más lento"} que el anterior
    </dd>
  );
}

export function InformeSimulacro({ventanaId}: {ventanaId: string}) {
  const [informe, setInforme] = useState<Informe | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);

  const cargar = useCallback(async (regenerar: boolean) => {
    setCargando(true);
    setError(null);
    try {
      setInforme(await call<Informe>("informeSimulacro", {ventanaId, regenerar}));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setCargando(false);
    }
  }, [ventanaId]);

  useEffect(() => {
    // La respuesta llega después; el estado se escribe al recibirla.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar(false);
  }, [cargar]);


  return (
    <section className="informe" aria-labelledby="titulo-informe">
      <div className="screen-head no-imprimir">
        <div>
          <h1 id="titulo-informe">Informe del simulacro</h1>
          <p className="intro">Tiempos de respuesta, comparación con el simulacro anterior y lo que dijo el personal. No incluye nombres.</p>
        </div>
        <div className="screen-actions">
          <Link className="button secondary" href="/simulacros/">Volver</Link>
          {informe ? <button type="button" className="button primary" onClick={() => window.print()}>Imprimir o guardar PDF</button> : null}
        </div>
      </div>
      <AsyncState loading={cargando && !informe} error={error} loadingText="Preparando el informe…">
        {informe ? (
          <HojaInforme informe={informe} cargando={cargando} onRegenerar={() => cargar(true)} />
        ) : null}
      </AsyncState>
    </section>
  );
}

export function HojaInforme({informe, cargando = false, onRegenerar}: {informe: Informe; cargando?: boolean; onRegenerar?: () => void}) {
  const [version, setVersion] = useState<"ia" | "automatico">("ia");
  const conIa = Boolean(informe.ia);
  const texto = conIa && version === "ia" ? informe.ia! : informe.automatico;
  const ind = informe.indicadores;
  const prev = informe.anterior?.indicadores;
  return (
    <article className="informe-hoja">
      <header className="informe-cabeza">
        <p className="marca"><span className="senal" aria-hidden="true" />Centinela</p>
        <h2 className="placa-sala">{informe.descripcion}</h2>
        <p className="placa-detalle">{fecha.format(informe.inicioMillis)}, de {hora.format(informe.inicioMillis)} a {hora.format(informe.terminoMillis)}</p>
        {informe.plan && (informe.plan.nivelEsperado || informe.plan.salasParticipantes) ? (
          <p className="informe-plan">
            {informe.plan.nivelEsperado ? <>Nivel esperado: <strong>{LEVEL_LABELS[informe.plan.nivelEsperado]}</strong> ({informe.plan.alertasDelNivelEsperado} {informe.plan.alertasDelNivelEsperado === 1 ? "alerta" : "alertas"} de ese nivel). </> : null}
            {informe.plan.salasParticipantes ? <>Participaron {informe.plan.salasParticipantes} salas; {informe.plan.salasSinAlerta.length ? `${informe.plan.salasSinAlerta.length} no enviaron alertas.` : "todas enviaron al menos una alerta."}</> : null}
          </p>
        ) : null}
      </header>

      <div className="informe-version no-imprimir">
        {conIa ? (
          <div className="segmentos" role="group" aria-label="Versión del informe">
            <button type="button" aria-pressed={version === "ia"} onClick={() => setVersion("ia")}>Redactado con IA</button>
            <button type="button" aria-pressed={version === "automatico"} onClick={() => setVersion("automatico")}>Automático</button>
          </div>
        ) : (
          <>
            {ESTADO_IA[informe.iaEstado] ? <p className="hint">{ESTADO_IA[informe.iaEstado]}</p> : null}
            {["sin_clave", "error"].includes(informe.iaEstado) && onRegenerar ? (
              <button type="button" className="button secondary small" disabled={cargando} onClick={onRegenerar}>
                {cargando ? "Redactando…" : "Intentar redactar con IA"}
              </button>
            ) : null}
          </>
        )}
      </div>
      <p className="informe-origen">
        {conIa && version === "ia" ?
          "Redactado por Claude Haiku a partir de las cifras de abajo y los comentarios anónimos de la encuesta. Revísalo antes de compartirlo." :
          "Informe automático: reglas fijas sobre las cifras del simulacro, sin IA."}
      </p>

      <p className="informe-resumen">{texto.resumen}</p>

      <dl className="cifras">
        <div>
          <dt>Hasta que alguien fue</dt>
          <dd className="tabular">{ind.atencion.medianaSeg === null ? "Sin datos" : segundos(ind.atencion.medianaSeg)}</dd>
          <Delta actual={ind.atencion.medianaSeg} anterior={prev?.atencion.medianaSeg} />
        </div>
        <div>
          <dt>Antes de escalar ({ind.escalamientoSeg} s)</dt>
          <dd className="tabular">{ind.atencion.pctDentroDelPlazo === null ? "—" : `${ind.atencion.pctDentroDelPlazo.toLocaleString("es-CL")} %`}</dd>
          {prev && prev.atencion.pctDentroDelPlazo !== null ? <dd className="cifra-nota">anterior: {prev.atencion.pctDentroDelPlazo.toLocaleString("es-CL")} %</dd> : null}
        </div>
        <div>
          <dt>Alertas</dt>
          <dd className="tabular">{ind.total}</dd>
          <dd className="cifra-nota">{ind.escaladas} escaladas, {ind.porEstado.EXPIRED || 0} vencidas</dd>
        </div>
        <div>
          <dt>Encuesta</dt>
          <dd className="tabular">{informe.encuesta.respuestas} {informe.encuesta.respuestas === 1 ? "respuesta" : "respuestas"}</dd>
          {informe.encuesta.promedioSupoQueHacer !== null ? <dd className="cifra-nota">«Supe qué hacer»: {String(informe.encuesta.promedioSupoQueHacer).replace(".", ",")} de 5</dd> : null}
        </div>
      </dl>

      <div className="informe-columnas">
        <section aria-labelledby="titulo-hallazgos">
          <h3 id="titulo-hallazgos">Hallazgos</h3>
          <ul className="hallazgos">
            {texto.hallazgos.map((item) => (
              <li key={item.titulo} className={`hallazgo tono-${item.tono}`}>
                <Senal tono={TONO[item.tono].senal} />
                <div>
                  <strong>{item.titulo}</strong>
                  <span className="sr-only"> ({TONO[item.tono].texto})</span>
                  <p>{item.evidencia}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="titulo-recomendaciones">
          <h3 id="titulo-recomendaciones">Para el próximo simulacro</h3>
          <ol className="recomendaciones">
            {texto.recomendaciones.map((item) => (
              <li key={item.accion}>
                <strong>{item.accion}</strong>
                <p>{item.porque}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>

      {informe.encuesta.respuestas > 0 ? (
        <div className="informe-columnas">
          <Hileras
            titulo="¿La alarma llegó a tiempo?"
            unidad="respuestas"
            filas={[
              {clave: "si", etiqueta: "Sí", valor: informe.encuesta.alarma.si || 0},
              {clave: "tarde", etiqueta: "Llegó tarde", valor: informe.encuesta.alarma.tarde || 0},
              {clave: "no_recibi", etiqueta: "No la recibí", valor: informe.encuesta.alarma.no_recibi || 0},
              {clave: "no_aplica", etiqueta: "No me tocaba", valor: informe.encuesta.alarma.no_aplica || 0},
            ]}
          />
          {conIa && version === "ia" && informe.ia?.temasEncuesta?.length ? (
            <Hileras
              titulo="Lo que más se comentó"
              unidad="comentarios"
              filas={informe.ia.temasEncuesta.map((tema) => ({clave: tema.tema, etiqueta: tema.tema, valor: tema.menciones}))}
            />
          ) : null}
        </div>
      ) : null}

      <footer className="informe-pie">
        {informe.anterior ? <p>Comparado con «{informe.anterior.descripcion}».</p> : <p>Es el primer simulacro registrado: no hay con qué comparar.</p>}
        <p>Generado el {fecha.format(informe.generadoAtMillis)} a las {hora.format(informe.generadoAtMillis)}</p>
        <p>Mide el protocolo, no a las personas.</p>
      </footer>
    </article>
  );
}
