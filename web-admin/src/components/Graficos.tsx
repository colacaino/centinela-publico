"use client";

import {useId, useState, type ReactNode} from "react";

// Gráficos del panel en HTML y CSS, sin librerías: barras finas con extremo redondeado,
// cuadrícula tenue, etiqueta directa solo donde importa, tooltip al pasar el mouse o al
// enfocar con el teclado, y siempre una tabla equivalente (ver la habilidad de dataviz).

export type Barra = {clave: string; etiqueta: string; valor: number; detalle?: string; tono?: "dato" | "plazo" | "fuera"};

function niceMax(value: number): number {
  if (value <= 4) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate * 4 >= value) || magnitude * 10;
  return step * 4;
}

const numero = new Intl.NumberFormat("es-CL");

export function Columnas({barras, titulo, unidad, marcas = "dispersas", leyenda, umbral}: {
  barras: Barra[];
  titulo: string;
  unidad: string;
  marcas?: "todas" | "dispersas";
  leyenda?: ReactNode;
  umbral?: {indice: number; texto: string};
}) {
  const [activa, setActiva] = useState<number | null>(null);
  const id = useId();
  const max = niceMax(Math.max(0, ...barras.map((barra) => barra.valor)));
  const ticks = [0, 1, 2, 3, 4].map((step) => (max / 4) * step);
  const etiquetaVisible = (index: number) => marcas === "todas" || index === 0 || index === barras.length - 1 ||
    (barras.length > 2 && index === Math.floor((barras.length - 1) / 2));
  const actual = activa === null ? null : barras[activa];
  return (
    <figure className="grafico" aria-labelledby={`${id}-t`}>
      <figcaption id={`${id}-t`} className="grafico-titulo">{titulo}</figcaption>
      {leyenda ? <div className="leyenda">{leyenda}</div> : null}
      <div className="columnas" onMouseLeave={() => setActiva(null)} aria-hidden="true">
        <div className="eje-y" aria-hidden="true">
          {[...ticks].reverse().map((tick) => <span key={tick} className="tabular">{numero.format(tick)}</span>)}
        </div>
        <div className="area">
          {ticks.slice(1).map((tick) => <span key={tick} className="rejilla" style={{bottom: `${(tick / max) * 100}%`}} aria-hidden="true" />)}
          {umbral ? (
            <span className="umbral" style={{left: `${(umbral.indice / barras.length) * 100}%`}} aria-hidden="true"><span>{umbral.texto}</span></span>
          ) : null}
          <div className="barras" style={{gridTemplateColumns: `repeat(${barras.length}, minmax(0, 1fr))`}}>
            {barras.map((barra, index) => (
              // Las columnas responden al mouse; con teclado o lector de pantalla, la tabla
              // equivalente entrega los mismos valores (sin metas táctiles de 2 px).
              <div
                key={barra.clave}
                className={`columna ${activa === index ? "activa" : ""}`}
                onMouseEnter={() => setActiva(index)}
              >
                <span className={`relleno tono-${barra.tono || "dato"}`} style={{height: `${(barra.valor / max) * 100}%`}} />
              </div>
            ))}
          </div>
          {actual && activa !== null ? (
            <div className="tooltip" role="presentation" style={{left: `${((activa + 0.5) / barras.length) * 100}%`}}>
              <strong>{actual.etiqueta}</strong>
              <span className="tabular">{numero.format(actual.valor)} {unidad}</span>
              {actual.detalle ? <span className="tooltip-detalle">{actual.detalle}</span> : null}
            </div>
          ) : null}
        </div>
        <div className="eje-x" aria-hidden="true" style={{gridTemplateColumns: `repeat(${barras.length}, minmax(0, 1fr))`}}>
          {barras.map((barra, index) => <span key={barra.clave}>{etiquetaVisible(index) ? barra.etiqueta : ""}</span>)}
        </div>
      </div>
      <TablaEquivalente titulo={titulo} filas={barras.map((barra) => [barra.etiqueta, `${numero.format(barra.valor)} ${unidad}`, barra.detalle || ""])} />
    </figure>
  );
}

// Barras horizontales con el nombre y el valor escritos: para categorías con nombre largo.
export function Hileras({filas, titulo, unidad, marcador}: {
  filas: {clave: string; etiqueta: string; valor: number; nota?: string; senal?: ReactNode}[];
  titulo: string;
  unidad: string;
  marcador?: "nivel";
}) {
  const id = useId();
  const max = Math.max(1, ...filas.map((fila) => fila.valor));
  return (
    <figure className="grafico" aria-labelledby={`${id}-t`}>
      <figcaption id={`${id}-t`} className="grafico-titulo">{titulo}</figcaption>
      <ul className={`hileras ${marcador ? `con-${marcador}` : ""}`}>
        {filas.map((fila) => (
          <li key={fila.clave}>
            <span className="hilera-nombre">{fila.senal}{fila.etiqueta}</span>
            <span className="hilera-pista" aria-hidden="true">
              <span className={`hilera-barra ${marcador ? `barra-${fila.clave}` : ""}`} style={{width: `${Math.max(fila.valor ? 1.5 : 0, (fila.valor / max) * 100)}%`}} />
            </span>
            <span className="hilera-valor tabular">{numero.format(fila.valor)}<span className="sr-only"> {unidad}</span></span>
            {fila.nota ? <span className="hilera-nota">{fila.nota}</span> : null}
          </li>
        ))}
      </ul>
    </figure>
  );
}

function TablaEquivalente({titulo, filas, abierta}: {titulo: string; filas: string[][]; abierta?: boolean}) {
  return (
    <details className="tabla-equivalente" open={abierta}>
      <summary>Ver como tabla</summary>
      <div className="table-wrap">
        <table>
          <caption className="sr-only">{titulo}</caption>
          <tbody>
            {filas.map((fila) => (
              <tr key={fila[0]}>{fila.map((celda, index) => index === 0 ? <th key={index} scope="row">{celda}</th> : <td key={index} className="tabular">{celda}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// La regla del plazo: una escala de 0 a 2 veces el plazo de escalamiento, con la mediana y
// el percentil 90 marcados. Responde de un vistazo «¿llegamos antes de que escale?».
export function ReglaPlazo({mediana, p90, plazo}: {mediana: number | null; p90: number | null; plazo: number}) {
  const bruto = Math.max(plazo * 2, (p90 || 0) * 1.1);
  const paso = bruto <= 240 ? 30 : bruto <= 600 ? 60 : 300;
  const tope = Math.ceil(bruto / paso) * paso;
  const pos = (value: number) => `${Math.min(100, (value / tope) * 100)}%`;
  // Si la mediana y el percentil 90 quedan muy cerca, sus etiquetas se juntan en una.
  const juntas = mediana !== null && p90 !== null && (p90 - mediana) / tope < 0.22;
  const marcas = Array.from({length: Math.floor(tope / paso) + 1}, (_, index) => index * paso);
  return (
    <div className="regla" role="img" aria-label={mediana === null ?
      "Aún no hay alertas atendidas en el periodo." :
      `La mitad de las alertas se atendió en ${segundos(mediana)} o menos; nueve de cada diez en ${segundos(p90 || 0)} o menos. El plazo para escalar es ${plazo} s.`}>
      <div className="regla-pista">
        <span className="regla-dentro" style={{width: pos(plazo)}} />
        <span className="regla-plazo" style={{left: pos(plazo)}}><span>Escala a los {plazo} s</span></span>
        {p90 !== null && !juntas ? <span className="regla-marca p90" style={{left: pos(p90)}}><span>9 de 10: {segundos(p90)}</span></span> : null}
        {mediana !== null ? (
          <span className={`regla-marca mediana ${mediana / tope < 0.2 ? "al-inicio" : ""}`} style={{left: pos(mediana)}}>
            <span>Mediana: {segundos(mediana)}{juntas && p90 !== null ? `; 9 de 10: ${segundos(p90)}` : ""}</span>
          </span>
        ) : null}
      </div>
      <div className="regla-escala" aria-hidden="true">
        {marcas.map((marca) => <span key={marca} style={{left: pos(marca)}} className="tabular">{marca} s</span>)}
      </div>
    </div>
  );
}

export function segundos(value: number): string {
  const rounded = Math.round(value);
  if (rounded < 60) return `${rounded} s`;
  return `${Math.floor(rounded / 60)} min ${String(rounded % 60).padStart(2, "0")} s`;
}
