"use client";

import {useEffect, useState} from "react";
import type {Timestamp} from "firebase/firestore";
import {Columnas, Hileras, ReglaPlazo} from "@/components/Graficos";
import {Senal} from "@/components/Badges";
import {TarjetaBoton} from "@/components/TarjetaBoton";
import {HojaInforme, type Informe} from "@/components/InformeSimulacro";
import {AlertaViva, armarZonas, FranjaSimulacro, resumenZonas, TableroSalas} from "@/components/Operacion";
import type {Row} from "@/lib/data";
import {useNow} from "@/lib/data";
import type {Device, Incident, Room, Window} from "@/lib/queries";

// Datos de ejemplo para la guía: mismos componentes que el panel, sin leer Firebase.
const marca = (millis: number) => ({toMillis: () => millis}) as unknown as Timestamp;

function incidente(id: string, salaId: string, sala: string, nivel: string, segundos: number, now: number, extra: Partial<Incident> = {}): Row<Incident> {
  return {
    id, nivel, nivelEfectivo: nivel, etiqueta: "", sedeId: "demo", salaId, salaNombreSnapshot: sala, origen: "app",
    emisorUid: "d", nombreEmisorSnapshot: "Ana Rojas", dispositivoId: null, estado: "NOTIFIED",
    createdAt: marca(now - segundos * 1000), expiresAt: marca(now + 240_000), acknowledgedAt: null,
    acknowledgedByName: null, acknowledgedByRole: null, resolvedAt: null, resolutionReason: null,
    cancelledAt: null, cancellationReason: null, escaladoAt: null, ...extra,
  };
}

const SALAS: Row<Room>[] = [
  {id: "s101", nombre: "Sala 101", piso: "Primer piso", active: true},
  {id: "s204", nombre: "Sala 204", piso: "Segundo piso", active: true},
  {id: "lab", nombre: "Laboratorio", edificio: "Pabellón B", active: true},
  {id: "bib", nombre: "Biblioteca", piso: "Primer piso", active: true},
  {id: "s305", nombre: "Sala 305", piso: "Tercer piso", active: true},
  {id: "gim", nombre: "Gimnasio", edificio: "Patio", active: true},
];

// Los ejemplos dependen de la hora: se dibujan solo en el navegador para no chocar con el HTML estático.
function useMontado(): boolean {
  const [montado, setMontado] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMontado(true), []);
  return montado;
}

export function MuestrasOperacion() {
  const montado = useMontado();
  const now = useNow();
  const base = Math.floor(now / 1000) * 1000;
  const activas = [
    incidente("a", "s204", "Sala 204", "2", 27, base),
    incidente("b", "s305", "Sala 305", "3", 64, base, {estado: "ESCALATED", origen: "dispositivo", nivel: "2", nivelEfectivo: "3"}),
    incidente("c", "lab", "Laboratorio", "1", 95, base, {estado: "ACKNOWLEDGED", acknowledgedByName: "Pedro Soto", acknowledgedByRole: "inspector"}),
  ];
  const botones = [
    {id: "b1", salaId: "s101", estado: "activo", conectado: true},
    {id: "b2", salaId: "s204", estado: "activo", conectado: true},
    {id: "b3", salaId: "s305", estado: "activo", conectado: true},
    {id: "b4", salaId: "gim", estado: "activo", conectado: false},
  ] as unknown as Row<Device>[];
  const zonas = armarZonas(SALAS, activas, botones);
  const ventana = {fin: marca(base + 3_600_000), descripcion: "Simulacro de evacuación, segundo semestre"} as unknown as Window;
  if (!montado) return <p className="state state-loading" role="status">Cargando ejemplos…</p>;
  return (
    <>
      <h2>Simulacro</h2>
      <FranjaSimulacro ventana={ventana} accion={<a className="franja-accion" href="#">Gestionar</a>} />
      <FranjaSimulacro ventana={null} accion={<a className="franja-accion" href="#">Abrir un simulacro</a>} />

      <h2>Alertas activas</h2>
      <ul className="alertas-vivas" aria-label="Alertas de ejemplo">
        {activas.map((item) => <AlertaViva key={item.id} incident={item} now={now} escalamientoSeg={90} />)}
      </ul>

      <div className="seccion-cabeza">
        <h2>Tablero de salas</h2>
        <p className="hint">{resumenZonas(zonas)}</p>
      </div>
      <TableroSalas zonas={zonas} now={now} conBotones />

      <h2>Botones físicos</h2>
      <ul className="botones" aria-label="Botones de ejemplo">
        {[
          {id: "btn-sala204", nombre: "Botón Sala 204", salaId: "s204", estado: "activo", conectado: true, lastSeenAt: marca(base - 23_000), firmwareVersion: "3.0.0"},
          {id: "btn-gimnasio", nombre: "Botón Gimnasio", salaId: "gim", estado: "desconectado", conectado: false, lastSeenAt: marca(base - 412_000), firmwareVersion: "3.0.0"},
          {id: "btn-nuevo", nombre: "Botón Biblioteca", salaId: "bib", estado: "activo", conectado: null, lastSeenAt: null, firmwareVersion: null},
        ].map((item) => (
          <TarjetaBoton key={item.id} device={item as unknown as Row<Device>} sala={SALAS.find((sala) => sala.id === item.salaId)?.nombre || ""} now={now}>
            <button type="button" className="button secondary small">Eventos</button>
            <button type="button" className="button danger small">Revocar</button>
          </TarjetaBoton>
        ))}
      </ul>
    </>
  );
}

export function MuestrasIndicadores() {
  const dias = ["24 nov", "25 nov", "26 nov", "27 nov", "28 nov", "1 dic", "2 dic", "3 dic", "4 dic", "5 dic"];
  const valores = [2, 0, 5, 3, 1, 0, 7, 4, 2, 6];
  return (
    <>
      <section className="titular" aria-label="Ejemplo de titular">
        <div className="titular-cifra">
          <h3 className="titulo-muestra">Hasta que alguien va</h3>
          <p className="cifra-grande tabular">41 s</p>
          <p className="hint">Mediana de 28 alertas atendidas: la mitad se atendió en este tiempo o menos.</p>
        </div>
        <ReglaPlazo mediana={41} p90={118} plazo={90} />
      </section>
      <div className="graficos">
        <Columnas titulo="Alertas por día" unidad="alertas" barras={dias.map((dia, index) => ({clave: dia, etiqueta: dia, valor: valores[index]}))} />
        <Columnas
          titulo="Tiempo hasta que alguien va"
          unidad="alertas"
          marcas="todas"
          umbral={{indice: 3, texto: "escala a los 90 s"}}
          leyenda={<><span className="clave tono-plazo" />Antes de escalar<span className="clave tono-fuera" />Después del plazo</>}
          barras={[
            {clave: "30", etiqueta: "0–30 s", valor: 9, tono: "plazo"},
            {clave: "60", etiqueta: "30–60 s", valor: 11, tono: "plazo"},
            {clave: "90", etiqueta: "60–90 s", valor: 4, tono: "plazo"},
            {clave: "180", etiqueta: "90 s–3 min", valor: 3, tono: "fuera"},
            {clave: "x", etiqueta: "+3 min", valor: 1, tono: "fuera"},
          ]}
        />
        <Hileras
          titulo="Por urgencia"
          unidad="alertas"
          marcador="nivel"
          filas={[
            {clave: "1", etiqueta: "Apoyo", valor: 14, nota: "mediana 52 s", senal: <Senal tono="apoyo" />},
            {clave: "2", etiqueta: "Urgente", valor: 10, nota: "mediana 38 s", senal: <Senal tono="urgente" />},
            {clave: "3", etiqueta: "Crítico", valor: 6, nota: "mediana 24 s", senal: <Senal tono="critico" />},
          ]}
        />
        <Hileras
          titulo="Salas con más alertas"
          unidad="alertas"
          filas={[
            {clave: "a", etiqueta: "Sala 204", valor: 8, nota: "mediana 35 s"},
            {clave: "b", etiqueta: "Laboratorio de ciencias", valor: 6, nota: "mediana 47 s"},
            {clave: "c", etiqueta: "Biblioteca", valor: 3, nota: "mediana 1 min 02 s"},
          ]}
        />
      </div>
    </>
  );
}

const IND = (mediana: number, pct: number, total: number, escaladas: number, vencidas: number) => ({
  total, escaladas, escalamientoSeg: 90, porEstado: {EXPIRED: vencidas, CANCELLED: 0}, porOrigen: {app: total - 2, dispositivo: 2},
  atencion: {atendidas: total - vencidas, medianaSeg: mediana, pctDentroDelPlazo: pct},
});

const INFORME: Informe = {
  ventanaId: "demo",
  descripcion: "Evacuación por sismo, segundo semestre",
  inicioMillis: Date.UTC(2026, 11, 4, 13, 0),
  terminoMillis: Date.UTC(2026, 11, 4, 13, 45),
  indicadores: IND(41, 82.4, 17, 3, 0),
  anterior: {descripcion: "Simulacro de octubre", indicadores: IND(58, 64.3, 14, 5, 1)},
  encuesta: {respuestas: 23, promedioSupoQueHacer: 4.1, alarma: {si: 18, tarde: 2, no_recibi: 2, no_aplica: 1}},
  plan: {nivelEsperado: "2", alertasDelNivelEsperado: 11, salasParticipantes: 14, salasSinAlerta: ["Sala 102"]},
  automatico: {
    resumen: "En «Evacuación por sismo, segundo semestre» se enviaron 17 alertas (2 desde botones físicos). La mitad se atendió en 41 s o menos, y 82,4 % antes de escalar a los 90 s.",
    hallazgos: [
      {titulo: "Respondieron más rápido que en el simulacro anterior", evidencia: "La mediana pasó de 58 s a 41 s.", tono: "positivo"},
      {titulo: "3 alertas escalaron", evidencia: "Nadie respondió en 90 s en Laboratorio y Gimnasio.", tono: "atencion"},
      {titulo: "Hubo teléfonos que no avisaron bien", evidencia: "2 personas dicen que no recibieron la alarma y 2 que llegó tarde.", tono: "atencion"},
    ],
    recomendaciones: [
      {accion: "Definir quién cubre Laboratorio y Gimnasio durante los simulacros.", porque: "Ahí la alerta escaló o venció sin que alguien fuera."},
      {accion: "Pedir que revisen «Diagnóstico del teléfono» en Perfil quienes no recibieron la alarma.", porque: "Un permiso de notificaciones o de batería desactivado silencia la alarma."},
    ],
  },
  ia: {
    resumen: "La sede respondió más rápido que en octubre: la mitad de las alertas se atendió en 41 segundos, 17 menos que antes. El punto débil sigue en el pabellón B, donde Laboratorio y Gimnasio concentraron las alertas que escalaron.",
    hallazgos: [
      {titulo: "La respuesta mejoró respecto del simulacro anterior", evidencia: "Mediana de 41 s frente a 58 s; 82,4 % atendidas antes de escalar frente a 64,3 %.", tono: "positivo"},
      {titulo: "El pabellón B queda sin cobertura", evidencia: "Las 3 alertas que escalaron venían de Laboratorio y Gimnasio.", tono: "atencion"},
      {titulo: "Algunos teléfonos no sonaron", evidencia: "4 de 23 respuestas dicen que la alarma no llegó o llegó tarde; 3 comentarios mencionan el modo ahorro de batería.", tono: "atencion"},
    ],
    recomendaciones: [
      {accion: "Asignar una persona de inspectoría al pabellón B durante los simulacros.", porque: "Es donde se concentran las alertas que escalan."},
      {accion: "Hacer una revisión guiada del diagnóstico del teléfono en el próximo consejo de profesores.", porque: "Los comentarios apuntan al ahorro de batería, que la app detecta y explica cómo corregir."},
      {accion: "Repetir el simulacro en un recreo.", porque: "Probar el protocolo cuando el personal está fuera de la sala."},
    ],
    temasEncuesta: [{tema: "La alarma se escucha clara", menciones: 9}, {tema: "Ahorro de batería silenció el aviso", menciones: 3}, {tema: "Dudas sobre qué nivel elegir", menciones: 2}],
  },
  iaEstado: "ok",
  generadoAtMillis: Date.UTC(2026, 11, 4, 14, 2),
};

export function MuestraInforme() {
  const montado = useMontado();
  return montado ? <HojaInforme informe={INFORME} /> : <p className="state state-loading" role="status">Cargando ejemplo…</p>;
}
