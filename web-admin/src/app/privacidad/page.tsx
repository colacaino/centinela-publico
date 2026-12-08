import type {Metadata} from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Aviso de privacidad",
  description: "Qué datos usa Centinela, para qué, quién los ve, cuánto tiempo se guardan y cómo ejercer tus derechos.",
  robots: {index: true, follow: true},
};

// Aviso de privacidad del piloto (Ley 19.628 y Ley 21.719). Debe revisarlo la institución antes
// de usarse fuera del piloto; los textos de la app (PrivacidadPantalla) lo resumen.
const SECCIONES: {id: string; titulo: string; cuerpo: React.ReactNode}[] = [
  {
    id: "responsable",
    titulo: "Quién es responsable",
    cuerpo: <p>El responsable de los datos es el establecimiento educacional que usa Centinela. El equipo de CENTINELA opera la plataforma por encargo del establecimiento y solo con los fines de este aviso.</p>,
  },
  {
    id: "datos",
    titulo: "Qué datos usamos",
    cuerpo: (
      <ul>
        <li><strong>Cuenta del personal:</strong> nombre, correo institucional, rol (docente, inspectoría, convivencia, dirección o administración) y sede.</li>
        <li><strong>Alertas:</strong> sala, nivel de urgencia, horas de envío, entrega, atención y cierre, quién la envió y quién la atendió, y el motivo de cierre si lo hay.</li>
        <li><strong>Teléfono:</strong> el identificador de notificaciones y el resultado del diagnóstico de permisos, para que la alarma llegue y suene.</li>
        <li><strong>Botones físicos:</strong> su sala, la hora de su última señal de vida y su versión de software.</li>
        <li><strong>Encuesta del simulacro:</strong> tu rol y tus respuestas, sin tu nombre ni tu identificador. Solo se usan en conjunto.</li>
      </ul>
    ),
  },
  {
    id: "no-usamos",
    titulo: "Qué no usamos",
    cuerpo: <p>No usamos datos de estudiantes, ubicación GPS, contactos, cámara ni micrófono. Las alertas no describen qué pasó: solo dicen dónde y con qué urgencia se necesita apoyo.</p>,
  },
  {
    id: "finalidad",
    titulo: "Para qué",
    cuerpo: <p>Para coordinar las alertas internas durante los simulacros de emergencia y medir los tiempos de respuesta del protocolo de la sede. Los indicadores se calculan sin nombres. Los datos no se usan para evaluar, calificar ni sancionar a las personas.</p>,
  },
  {
    id: "base",
    titulo: "Con qué fundamento",
    cuerpo: <p>El tratamiento se basa en el plan de seguridad del establecimiento y en el consentimiento informado del personal que usa CENTINELA. Puedes retirar tu consentimiento pidiendo a la administración de tu sede que desactive tu cuenta.</p>,
  },
  {
    id: "acceso",
    titulo: "Quién los ve",
    cuerpo: <p>Cada sede ve solo sus datos. Quien recibe un nivel ve esas alertas; la administración de la sede ve los registros y la auditoría; dirección ve los indicadores agregados. El equipo del proyecto accede solo para soporte técnico.</p>,
  },
  {
    id: "donde",
    titulo: "Dónde se guardan",
    cuerpo: <p>En Google Firebase, en la región de São Paulo, Brasil (southamerica-east1), con cifrado en tránsito y en reposo. Google actúa como proveedor de infraestructura y no usa estos datos para fines propios. Las notificaciones viajan por Firebase Cloud Messaging.</p>,
  },
  {
    id: "ia",
    titulo: "Uso de IA",
    cuerpo: (
      <>
        <p>Centinela usa Claude Haiku, de Anthropic (Estados Unidos), para tres tareas. Ninguna interviene en el envío de una alerta, que nunca depende de la IA.</p>
        <ul>
          <li><strong>Tipo de situación de cada alerta.</strong> Cuando alguien resuelve o cancela una alerta, se envía solo el texto que escribió y el nivel, para saber si fue un tema de salud, de conducta, de seguridad, de infraestructura o una falsa alarma. No se envían nombres de usuarios ni identificadores. Por eso pedimos no escribir nombres de estudiantes en ese texto.</li>
          <li><strong>Informe del simulacro.</strong> Cifras agregadas y los comentarios anónimos de la encuesta.</li>
          <li><strong>Propuesta del próximo simulacro.</strong> Cifras agregadas de los simulacros anteriores y los nombres de las salas.</li>
        </ul>
        <p>Anthropic no usa estos datos para entrenar sus modelos. Si la IA no está disponible, el sistema usa reglas fijas: el informe, la clasificación y la propuesta existen igual.</p>
      </>
    ),
  },
  {
    id: "plazo",
    titulo: "Por cuánto tiempo",
    cuerpo: <p>Los registros de alertas, intentos, encuestas, informes y auditoría se eliminan automáticamente al cumplir el plazo de retención de la sede: 90 días por defecto. Las cuentas se conservan mientras la persona trabaje en el establecimiento y se eliminan cuando la administración las borra. Los respaldos se guardan 14 días.</p>,
  },
  {
    id: "seguridad",
    titulo: "Cómo los protegemos",
    cuerpo: <p>Acceso con correo verificado y permisos por rol y sede, revisados en el servidor. Cada botón físico firma sus mensajes con una clave propia y el servidor rechaza mensajes repetidos o alterados. Las acciones administrativas quedan en una auditoría.</p>,
  },
  {
    id: "derechos",
    titulo: "Tus derechos",
    cuerpo: <p>Puedes pedir acceso a tus datos, su rectificación, su supresión, oponerte a su tratamiento o pedir su portabilidad. Escríbele a la administración de tu sede; si no recibes respuesta en 30 días, puedes recurrir a la autoridad de protección de datos personales.</p>,
  },
];

export default function PrivacidadPage() {
  return (
    <div className="portada portada-clara">
      <header className="portada-barra">
        <Link href="/" className="marca marca-cromo"><span className="senal" aria-hidden="true" />Centinela</Link>
        <nav aria-label="Principal">
          <Link href="/login/" className="portada-ingresar">Ingresar al panel</Link>
        </nav>
      </header>
      <main id="contenido" className="aviso">
        <h1>Aviso de privacidad</h1>
        <p className="portada-intro">Qué datos usa Centinela, para qué y cómo ejercer tus derechos, según la Ley 19.628 y la Ley 21.719 de protección de datos personales. Versión del 22 de noviembre de 2026, con encuesta y uso de IA.</p>
        <nav className="aviso-indice" aria-label="Secciones del aviso">
          <ul>{SECCIONES.map((seccion) => <li key={seccion.id}><a href={`#${seccion.id}`}>{seccion.titulo}</a></li>)}</ul>
        </nav>
        {SECCIONES.map((seccion) => (
          <section key={seccion.id} id={seccion.id} aria-labelledby={`t-${seccion.id}`}>
            <h2 id={`t-${seccion.id}`}>{seccion.titulo}</h2>
            {seccion.cuerpo}
          </section>
        ))}
      </main>
      <footer className="portada-pie">
        <p>Proyecto de título, INACAP, 2026. <Link href="/">Volver al inicio</Link></p>
      </footer>
    </div>
  );
}
