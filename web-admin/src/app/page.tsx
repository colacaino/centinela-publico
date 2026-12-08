import type {Metadata} from "next";
import Link from "next/link";
import {Senal} from "@/components/Badges";

export const metadata: Metadata = {
  title: {absolute: "Centinela: pide apoyo sin salir de la sala"},
  description: "Alertas internas para los simulacros de emergencia escolar: la app y el botón físico avisan a inspectoría con el nombre de la sala.",
  robots: {index: true, follow: true},
};

// Página pública (Parte 5). Es estática: no lee Firebase ni sesión, así carga al instante.
const HITOS = [
  {desfase: "+0 s", tono: "urgente" as const, titulo: "Ana pide apoyo desde la Sala 204", detalle: "Elige la sala y la urgencia en la app, o mantiene apretado 2 segundos el botón de la sala."},
  {desfase: "+2 s", tono: "urgente" as const, patron: "hueca" as const, titulo: "Suena en los teléfonos de inspectoría", detalle: "Alarma a pantalla completa con el nombre de la sala, aunque el teléfono esté bloqueado."},
  {desfase: "+41 s", tono: "salida" as const, titulo: "Pedro toca «Voy yo»", detalle: "Todos ven quién va en camino y la alarma deja de sonar en los demás teléfonos."},
  {desfase: "+90 s", tono: "critico" as const, titulo: "Si nadie responde, escala", detalle: "La alerta sube de nivel y avisa a más personas. A los 5 minutos vence y queda registrada."},
];

const NIVELES = [
  {clave: "1", nombre: "Apoyo", recibe: "Inspectoría", ejemplo: "Un estudiante necesita salir acompañado."},
  {clave: "2", nombre: "Urgente", recibe: "Inspectoría y convivencia", ejemplo: "Una situación que no se puede manejar dentro de la sala."},
  {clave: "3", nombre: "Crítico", recibe: "Inspectoría, convivencia y dirección", ejemplo: "Una emergencia que requiere a todo el equipo."},
];

export default function Portada() {
  return (
    <div className="portada">
      <a className="skip-link" href="#contenido">Saltar al contenido</a>
      <header className="portada-barra">
        <Link href="/" className="marca marca-cromo"><span className="senal" aria-hidden="true" />Centinela</Link>
        <nav aria-label="Principal">
          <Link href="/privacidad/">Privacidad</Link>
          <Link href="/login/" className="portada-ingresar">Ingresar al panel</Link>
        </nav>
      </header>

      <main id="contenido">
        <section className="heroe" aria-labelledby="titulo-portada">
          <div className="heroe-texto">
            <h1 id="titulo-portada">Pide apoyo sin salir de la sala.</h1>
            <p className="heroe-bajada">
              Un toque en la app o dos segundos en el botón de la sala, y el equipo de inspectoría recibe una alarma con el nombre de la sala.
              Si nadie responde en 90 segundos, la alerta escala.
            </p>
            <div className="heroe-acciones">
              <a className="button apoyo" href="/descargas/centinela.apk" download>Descargar para Android</a>
              <Link className="button ghost" href="/login/">Ingresar al panel</Link>
            </div>
            <p className="heroe-nota">App para Android 10 o superior. Tu cuenta la crea la administración de tu establecimiento.</p>
          </div>

          <div className="heroe-escena" aria-hidden="true">
            <div className="telefono">
              <div className="telefono-pantalla">
                <div className="alarma-franja"><span>Simulacro</span></div>
                <p className="alarma-nivel">Urgente</p>
                <p className="alarma-sala">Sala 204</p>
                <p className="alarma-quien">Ana Rojas pide apoyo</p>
                <div className="alarma-anillo">
                  <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" /><circle cx="60" cy="60" r="52" className="avance" /></svg>
                  <span>63</span><small>s para escalar</small>
                </div>
                <p className="alarma-boton">Voy yo</p>
              </div>
            </div>
            <div className="boton-fisico">
              <span className="boton-fisico-tapa"><span className="senal senal-urgente lenta" /></span>
              <span className="boton-fisico-placa">Sala 204</span>
            </div>
          </div>
        </section>

        <div className="franja-simulacro portada-franja">
          <p><Senal tono="apoyo" patron="lenta" /><span>Pensado para simulacros: solo recibe alertas mientras la dirección tiene un simulacro abierto. Fuera de ese horario, se usa el canal habitual.</span></p>
        </div>

        <section className="portada-seccion" aria-labelledby="titulo-pasa">
          <h2 id="titulo-pasa">Qué pasa cuando alguien pide apoyo</h2>
          <p className="portada-intro">Cada paso queda registrado con su hora. Así la escuela puede medir cuánto tarda en responder y mejorar su protocolo.</p>
          <ol className="linea-tiempo portada-linea">
            {HITOS.map((hito) => (
              <li key={hito.desfase} className="hito">
                <span className="hito-desfase tabular">{hito.desfase}</span>
                <Senal tono={hito.tono} patron={hito.patron} />
                <div className="hito-cuerpo">
                  <strong>{hito.titulo}</strong>
                  <span className="hito-detalle">{hito.detalle}</span>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="portada-seccion" aria-labelledby="titulo-niveles">
          <h2 id="titulo-niveles">Tres niveles, según la urgencia</h2>
          <p className="portada-intro">El nivel dice qué tan rápido se necesita ayuda, no qué pasó. Cada establecimiento decide quién recibe cada nivel.</p>
          <ul className="portada-niveles">
            {NIVELES.map((nivel) => (
              <li key={nivel.clave} className={`portada-nivel nivel-${nivel.clave}`}>
                <span className="portada-nivel-nombre">{nivel.nombre}</span>
                <span className="portada-nivel-recibe">Recibe: {nivel.recibe}</span>
                <span className="portada-nivel-ejemplo">{nivel.ejemplo}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="portada-seccion portada-dos" aria-labelledby="titulo-formas">
          <h2 id="titulo-formas">Dos formas de pedir apoyo</h2>
          <div className="portada-columnas">
            <div>
              <h3>Con la app</h3>
              <p>El docente elige la sala, la urgencia y confirma. Si no hay señal, la app lo avisa de inmediato para que use el canal habitual y no espere una respuesta que no llegará.</p>
            </div>
            <div>
              <h3>Con el botón de la sala</h3>
              <p>Se mantiene apretado 2 segundos, para evitar toques accidentales. Su luz cuenta lo que pasa:</p>
              <ul className="portada-luces">
                <li><Senal tono="urgente" patron="lenta" />Parpadeo lento: alerta enviada, esperando respuesta.</li>
                <li><Senal tono="salida" />Verde fija: alguien va en camino.</li>
                <li><Senal tono="critico" patron="rapida" />Parpadeo rápido: no se pudo enviar. Usa el canal habitual.</li>
              </ul>
            </div>
          </div>
        </section>

        <section className="portada-seccion" aria-labelledby="titulo-datos">
          <h2 id="titulo-datos">Cuidamos los datos</h2>
          <ul className="portada-datos">
            <li><strong>Sin datos de estudiantes.</strong> Solo el nombre, correo y rol del personal, y las alertas con su sala y horas.</li>
            <li><strong>Cada sede ve lo suyo.</strong> Las personas solo ven las alertas que su rol recibe.</li>
            <li><strong>Se borran solos.</strong> Los registros se eliminan al cumplir el plazo de la sede, 90 días por defecto.</li>
            <li><strong>Botones firmados.</strong> Cada botón tiene su propia clave; el servidor rechaza mensajes copiados o alterados.</li>
          </ul>
          <p><Link href="/privacidad/">Lee el aviso de privacidad completo</Link></p>
        </section>
      </main>

      <footer className="portada-pie">
        <p className="marca"><span className="senal" aria-hidden="true" />Centinela</p>
        <p>Proyecto de título, INACAP, 2026. CENTINELA complementa los protocolos de emergencia del establecimiento; no los reemplaza.</p>
        <p><Link href="/privacidad/">Privacidad</Link> <Link href="/login/">Panel</Link> <Link href="/guia/">Guía de diseño</Link></p>
      </footer>
    </div>
  );
}
