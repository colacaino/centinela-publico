# Decisiones arquitectónicas

## ADR-001 — Android como plataforma objetivo

**Estado:** aceptada.  
**Decisión:** mantener Flutter, pero declarar funcionalmente solo Android durante esta etapa.  
**Motivo:** Firebase y la integración de alarma nativa solo existen para Android; extender plataformas distraería de seguridad y confiabilidad.

## ADR-002 — Autorización con Custom Claims y perfil visible

**Estado:** aceptada para v2.  
**Decisión:** `role`, `sedeId` y `active` se asignan exclusivamente con Admin SDK como Custom Claims. Firestore mantiene un perfil visible sincronizado.  
**Motivo:** el cliente no puede modificar claims; Rules y Functions comparten una fuente confiable de autorización. El perfil permite UI/consultas, pero no otorga privilegios por sí solo.

## ADR-003 — Administración mediante callable Functions

**Estado:** aceptada para v2.  
**Decisión:** retirar `createUserWithEmailAndPassword` del cliente administrador y usar operaciones Admin SDK autorizadas.  
**Motivo:** permite validar rol/sede, sincronizar claims, deshabilitar cuentas y compensar fallos que generarían huérfanos.

## ADR-004 — Colección `incidentes`

**Estado:** aceptada. Actualizada el 05/11/2026.
**Decisión:** incidentes versionados con estados, expiración y trazabilidad. La colección `alertas` del prototipo se retiró de las reglas y de los scripts; queda en el historial de Git.
**Motivo:** decisión J9 y Tabla 47 del Informe 2.

## ADR-005 — Ubicación desde el catálogo de salas

**Estado:** aceptada. Actualizada el 05/11/2026.
**Decisión:** `sedeId` y `salaId` son identificadores estables. La sala es obligatoria al emitir desde la app, y el backend rechaza si falta. El botón físico es fijo y toma la sala de su documento `dispositivos/{deviceId}`.
**Motivo:** decisión J5 y KPI-07. No hay ubicación automática: las balizas y el botón portátil están excluidos del MVP (Informe 1, sección 5.1.4).

## ADR-006 — Functions v2 nuevas en `southamerica-east1`

**Estado:** preparada, despliegue pendiente.  
**Decisión:** crear endpoints/trigger con nombres v2 en la región de Firestore. No mover ni borrar ciegamente las Functions legadas.  
**Motivo:** reducir latencia y permitir despliegue paralelo/rollback. La migración se realiza después de idempotencia y pruebas.

## ADR-007 — FCM no es garantía de entrega

**Estado:** aceptada.  
**Decisión:** usar prioridad alta, TTL alineado con `vencimientoSeg` (5 min), validación local de vigencia, ACK y observabilidad.  
**Motivo:** Android, red y FCM pueden retrasar o impedir mensajes; el producto debe medir y degradar con honestidad.

## ADR-008 — Instalaciones multidispositivo

**Estado:** aceptada para v2.  
**Decisión:** `usuarios/{uid}/instalaciones/{installationId}` con token y metadatos operacionales mínimos.  
**Motivo:** evita “último dispositivo gana” y permite desactivar una sesión concreta al logout.

## ADR-009 — ESP32 con HMAC por dispositivo

**Estado:** aceptada para backend/plantilla; validación física pendiente.  
**Decisión:** HMAC-SHA256 sobre contenido canónico con timestamp, nonce e idempotency key. El secreto individual se resuelve desde Secret Manager.  
**Motivo:** elimina la clave global y permite revocación/anti-replay. No se fija GPIO porque no se encontró firmware verificable.

## ADR-010 — Minimizar permisos Android

**Estado:** aceptada para v2.  
**Decisión:** usar notificación full-screen oficial como ruta principal, eliminar overlay/inicio directo desde background y no solicitar ajustes especiales automáticamente.  
**Motivo:** reducir privilegios y cumplir restricciones modernas; el diagnóstico explica estado y fallback.

## ADR-011 — Decisiones del Sprint 1 y 2 sobre el informe

**Estado:** aceptada el 05/11/2026.
**Contexto:** el Anexo A y las decisiones J1 a J13 difieren en algunos nombres. Cuando el equipo decidió explícitamente, esa decisión prevalece sobre el Anexo A.

| Tema | Anexo A | Implementado |
|---|---|---|
| Plazos | `avisoSegundos`, `venceSegundos` | `escalamientoSeg`, `vencimientoSeg` |
| Ventanas | Arreglo en `configuracion` | Colección `ventanasSimulacro` |
| Estados del incidente | Sin `ESCALATED` | `ESCALATED` es estado y evento |
| Auditoría administrativa | No aparece | Colección `auditoriaAdmin` (R-12) |

## ADR-012 — Matriz en un solo lugar, leída por las reglas

**Estado:** aceptada.
**Decisión:** la matriz vive en `configuracion/{sedeId}.matriz`. Las reglas la leen con `get()`, comparando contra `nivelEfectivo`. El documento se crea con los valores por defecto la primera vez que se necesita, dentro de la transacción que lo requiere.
**Motivo:** un cambio de matriz se aplica sin desplegar código. Cada evaluación consume una lectura de Firestore; el costo está dentro de lo estimado en la Tabla 7 y debe confirmarse en el piloto.
**Límite:** la consulta `nivelEfectivo in [...]` pasó en el emulador. Debe confirmarse en staging, porque los índices y el análisis de consultas no son idénticos.

## ADR-013 — La configuración la leen todos los usuarios activos de la sede

**Estado:** aceptada.
**Contradicción:** la Tabla 47 la limita a administrador y dirección; las decisiones piden que la app lea la misma fuente para saber qué niveles consultar.
**Decisión:** lectura para usuarios activos de la sede, sin clave temporal. Solo el backend escribe.
**Riesgo aceptado:** quedan visibles los UID de contraparte y PISE dentro de la misma sede. No contienen datos sensibles.

## ADR-014 — Quien emite no puede atender su propia alerta

**Estado:** aceptada.
**Contexto:** el informe no lo trata, y ahora inspectoría, convivencia y dirección también emiten.
**Decisión:** el backend rechaza el ACK del propio emisor, y este no recibe su alarma.
**Motivo:** opción más segura. Un autorreconocimiento apagaría la alarma de los demás sin que nadie acuda.

## ADR-015 — Resolver exige motivo

**Estado:** aceptada.
**Contradicción:** CU-06 no pide motivo; HU-07 y la decisión del Bloque C sí.
**Decisión:** motivo obligatorio, en `resolutionReason`.

## ADR-016 — Alcance del administrador

**Estado:** aceptada y **confirmada por el equipo el 06/11/2026**.
**Contradicción:** J3 dice que el admin «solo consulta»; CU-06 y CP-08 le permiten resolver, y las alertas del botón no tienen un emisor que pueda cancelarlas.
**Decisión:** el admin no emite, no recibe y no reconoce. La app le muestra las alertas solo para consultar. Puede resolver y cancelar con motivo, y el panel web del Sprint 3 lo ofrece.

## ADR-017 — Las tareas se programan en el trigger

**Estado:** aceptada.
**Decisión:** las dos tareas de Cloud Tasks se encolan en `notificarIncidenteV2`, no en el callable, con identificador fijo y plazo calculado desde `createdAt`.
**Motivo:** el trigger se reintenta. Si el callable fallara tras crear el incidente, nadie programaría el vencimiento. También cubre las alertas del botón.
**Límite:** si Cloud Tasks falla de forma persistente, la tarea no ocurre. Lo cubre el barrido de respaldo del ADR-022.

## ADR-018 — Un intento cuya alerta sí se creó no se informa

**Estado:** aceptada.
**Contexto:** el último reintento puede llegar al servidor sin que el teléfono reciba la respuesta. La app muestra «NO ENVIADA», pero la alerta existe.
**Decisión:** al informar, si existe un incidente con esa clave, no se registra como intento fallido. El emisor la ve en «Tu última alerta».
**Límite:** durante esos segundos el emisor cree que no se envió, y usa el canal habitual. Es el error más seguro.

## ADR-019 — Control de ventana en la app, sin planificación

**Estado:** aceptada.
**Decisión:** admin y dirección pueden abrir y cerrar la ventana desde la app, porque sin panel no habría forma de probarla en un teléfono. Planificar queda solo como callable, para el panel del Sprint 3.

## ADR-020 — Configuración cliente de Firebase versionada

**Estado:** aceptada.
**Decisión:** `.firebaserc` se versiona (J2, Tabla 70). `google-services.json` y `firebase_options.dart` también, porque CI los necesita para compilar y solo identifican a staging. `/parte2/` queda fuera de Git, como el resto del material académico.
**Riesgo:** la clave de API debe restringirse en la consola.

## ADR-021 — Botón físico solo adaptado al modelo

**Estado:** reemplazada por el ADR-023 en el Sprint 3.
**Decisión:** el endpoint del botón ya exige ventana abierta y usa el modelo nuevo, para que ninguna vía de emisión evite J6. Aún acepta el nivel enviado por el dispositivo; `ALERT_LEVEL` en la plantilla del firmware pasó a `2`. Las demás reglas del botón se implementan en el Sprint 3.

> Las ADR-013, 014, 015, 017, 018, 019, 020 y 021 fueron aprobadas por el equipo el
> 06/11/2026, junto con el cambio de colores.

## ADR-022 — Barrido de respaldo cada 5 minutos

**Estado:** aceptada (pedida por el equipo el 06/11/2026).
**Contexto:** el ADR-017 deja todo el escalamiento y el vencimiento a Cloud Tasks. Si las
tareas fallan, un incidente quedaría pendiente para siempre.
**Decisión:** la función `barridoRespaldo` corre con Cloud Scheduler cada 5 minutos. Vence o
escala los incidentes cuyo plazo se pasó por **más de 2 minutos** sin que la tarea lo hiciera.
Usa las mismas transiciones de `maintenance.js`, en transacción, y el evento queda con
`origen: "barrido"`. El mismo barrido revisa la señal de vida de los botones (HU-34).
**Motivo:** respaldo sin duplicar lógica. Los 2 minutos de gracia evitan competir con una
tarea que solo viene atrasada; si compiten, la transacción deja una sola transición.
**Límite:** con un ciclo de 5 minutos, un botón sin señal se detecta entre 3 y 8 minutos
después de su última señal. KPI-13 lo admite («3 min más un ciclo de revisión»), pero la
Tabla 42 del Informe 2 habla de una revisión cada minuto. Si se necesita menos, basta con
bajar el horario del scheduler; Cloud Scheduler incluye 3 tareas sin costo.

## ADR-023 — Protocolo firmado del botón (versión 3)

**Estado:** aceptada.
**Decisión:**
- Lo firmado es `centinela-v3`, el tipo de solicitud (`alerta`, `senal` o `intentos`), el
  `deviceId`, el timestamp, el nonce y el contenido propio de cada tipo. Así una firma de
  señal de vida no sirve para emitir.
- El nivel **no** va firmado ni se usa: el servidor fija el nivel 2.
- Orden de validación: forma, dispositivo vigente, firma, hora (±60 s), nonce y recién
  después la regla del endpoint (duplicado, alerta activa, ventana).
- La firma va antes que la hora y el nonce, para que solo queden eventos auténticos. Una
  solicitud repetida se rechaza con 409 y deja `REPLAY_RECHAZADO`.
- Los eventos de rechazo usan un identificador derivado del nonce. Así, repetir mil veces la
  misma solicitud deja un solo evento y no multiplica escrituras.
- Los nonces llevan `expiresAt` a 10 minutos, para una política TTL.
- Una solicitud rechazada por estar fuera de ventana también consume su nonce.

## ADR-024 — Estado y conexión del botón por separado

**Estado:** aceptada.
**Contexto:** el Bloque D define `estado` como `activo | revisar | desconectado | revocado`,
pero un botón en «revisar» también puede perder la señal.
**Decisión:** `estado` muestra lo más grave y `conectado` (`true`, `false` o `null` si aún no
envía señal) se guarda aparte. La precedencia es `revocado` > `revisar` > `desconectado` >
`activo`. Al volver la señal, un botón `desconectado` pasa a `activo`; uno en `revisar` sigue
así hasta que el admin lo marca como revisado (`marcarDispositivoRevisado`).
**Consecuencia:** un botón provisionado que nunca envía señal también se marca desconectado
si hay una ventana abierta hace 3 minutos o más, porque es justo lo que hay que detectar.

## ADR-025 — «Mantenido» viaja en la señal de vida

**Estado:** aceptada.
**Decisión:** el firmware informa que el botón sigue presionado más de 30 s con una señal de
vida inmediata y `mantenido: true`, que deja el evento `BOTON_MANTENIDO`. Del mismo modo, las
pulsaciones de menos de 2 s se cuentan y viajan firmadas en la siguiente señal de vida como
`descartadas`, que deja el evento `PULSACION_DESCARTADA` (CP-27). No se agregó un cuarto
endpoint.

## ADR-026 — Secretos de botón en emuladores

**Estado:** aceptada.
**Decisión:** con un proyecto `demo-*` y el emulador de Firestore, los secretos se guardan en
la colección interna `_secretosEmulador`, cerrada por las reglas. Con cualquier otro proyecto
se usa Secret Manager. Permite probar la provisión y el panel sin servicios reales.

## ADR-027 — Quién ve los botones

**Estado:** aceptada.
**Decisión:** `dispositivos` y su subcolección `eventos` los leen el admin de la sede y los
usuarios de `contraparteUids`, igual que los intentos no entregados. Los nonces no los lee
ningún cliente. Solo el admin provisiona, revoca, edita y marca como revisado.

## ADR-028 — Panel web estático con permisos solo de presentación

**Estado:** aceptada.
**Decisión:** el panel (`web-admin/`) es un export estático de Next.js servido por Firebase
Hosting, sin servidor propio. Lee Firestore en tiempo real con las mismas reglas que la app y
hace todo cambio con callables. Qué pantallas ve cada rol es solo presentación
(`permissions.ts`): admin todas; dirección Inicio, Incidentes, Simulacros e Intentos (si es
contraparte); `teamAdmin` con otro rol, Inicio e Incidentes.
**Consecuencias:**
- El detalle de un incidente usa `/incidentes/?id=`, porque el export estático no admite
  rutas dinámicas.
- Los filtros de nivel, estado y origen se aplican en el navegador sobre una consulta por sede
  y fechas (máx. 300). Evita un índice por combinación; basta para el volumen del piloto.
- Para dirección, las consultas de incidentes incluyen `nivelEfectivo in [...]`, porque las
  reglas solo aceptan consultas acotadas a los niveles que su rol recibe.

## ADR-029 — CSP del panel con `'unsafe-inline'` en scripts

**Estado:** aceptada, con riesgo.
**Contexto:** el export estático de Next.js inyecta scripts en línea para hidratar la página.
**Decisión:** `script-src 'self' 'unsafe-inline'`, compensado con `frame-ancestors 'none'`,
`object-src 'none'`, `base-uri 'none'`, `form-action 'self'` y `connect-src` limitado a
`*.googleapis.com`, `*.cloudfunctions.net` y `*.run.app`. La prueba de punta a punta sirve el
export con los mismos encabezados y falla si la CSP bloquea algo.
**Riesgo:** si apareciera una inyección de HTML, la CSP no bloquearía scripts en línea. React
escapa todo el contenido y el panel no usa `dangerouslySetInnerHTML`.

## ADR-030 — Hosting sirve el panel

**Estado:** aceptada.
**Decisión:** `firebase.json` publica `web-admin/out`. La página de privacidad pasa a
`/privacidad/` dentro del panel y se retira la página informativa de `hosting/`.

## ADR-031 — Reenvío de clave temporal y edición de la sede

**Estado:** aceptada.
**Decisión:** el callable nuevo `restablecerClaveTemporal` (solo admin, nunca sobre sí mismo)
asigna una clave temporal, vuelve a exigir el cambio y revoca las sesiones. El panel genera la
clave al azar y la muestra una sola vez para entregarla. El callable nuevo `guardarSede` solo
edita el nombre y la dirección de la propia sede: crear sedes queda fuera del piloto y se hace
con el seed.

## ADR-032 — Alta por invitación y correo verificado obligatorio (HU-21)

**Estado:** aceptada (21/11/2026). Reemplaza el uso de ADR-031 en el panel y en la app.
**Contexto:** la clave temporal obligaba al admin a conocer y entregar una contraseña ajena, y
no probaba que el correo fuera de la persona.
**Decisión:**
- `crearUsuarioV2` sin `temporaryPassword` crea una **invitación**: una clave aleatoria que nadie
  conoce, `mustChangePassword: false` e `invitacion: true` en el perfil. Luego el panel o la app
  envían el correo de Firebase para definir la contraseña (`sendPasswordResetEmail`), que vuelve
  a `/login/`. Con `temporaryPassword` se mantiene el flujo anterior, por compatibilidad.
- Se exige el **correo verificado** en tres capas: `principal()` en las Functions
  (`CORREO_NO_VERIFICADO`), `active()` en las reglas (`email_verified == true`) y las pantallas
  «Verifica tu correo» de la app y del panel. Sin verificar solo se lee el perfil propio.
- «¿Olvidaste tu contraseña?» usa el mismo enlace y no revela si el correo existe. La
  protección contra la enumeración de correos de Firebase Auth está activa.
- El idioma por defecto de los correos de Auth es `es`. El texto personalizado de las plantillas
  solo se edita en la consola: la API responde `EMAIL_TEMPLATE_UPDATE_NOT_ALLOWED`.
**Consecuencias:** las cuentas que existían deben verificar su correo una vez. El callable
`restablecerClaveTemporal` queda sin uso en las interfaces, y se mantiene por compatibilidad.

## ADR-033 — Sistema de diseño «Señal y pizarra»

**Estado:** aceptada (22/11/2026).
**Contexto:** la app (rojo `#990011`, Roboto, `ColorScheme.fromSeed`) y el panel (rojo `#C8102E`,
Segoe UI) parecían dos productos distintos, y el color se usaba también para decorar.
**Decisión:** un sistema común, tomado del mundo del producto:
- **Color con significado, como la señalética de seguridad:** Apoyo amarillo `#F2B33D` (con texto
  pizarra), Urgente naranja `#C4470F`, Crítico rojo `#C8102E`, verde `#1F7A4D` para «alguien
  atiende», y pizarra `#1E2A3A` y tiza `#F2F4F6` como neutros. Todos los pares cumplen WCAG AA.
- **La señal** es el elemento propio: un punto con halo que se comporta como el LED del botón
  físico (fija, lenta, rápida, hueca). Distingue los estados por patrón, no solo por color, y
  respeta la preferencia de reducir el movimiento.
- **Tipografía:** Archivo condensada para el nombre de la sala (la información más urgente, como
  el letrero de una puerta) y Atkinson Hyperlegible Next, del Braille Institute, para la
  interfaz. Fuentes OFL incluidas en la app y servidas desde Hosting (`font-src 'self'`).
- **Franja de simulacro:** diagonales ámbar y pizarra donde se puede emitir (HU-13 y HU-36).
- **Tablero de salas** en el panel, como el panel de zonas de una central de alarmas.
- Modo claro y oscuro. Tokens en `lib/diseno/tokens.dart` y `web-admin/src/app/globals.css`.
  Guía visual: `test/diseno/goldens/` (app) y `/guia/` (panel).
**Consecuencias:** las pantallas se rediseñan sobre estos tokens en las Partes 3 y 4 del plan;
mientras tanto, `Colores` actúa como puente y la app queda solo en modo claro.

## ADR-034: Indicadores del protocolo calculados en el servidor (HU-14)

**Estado:** aceptada (22/11/2026).
**Contexto:** la defensa debe mostrar cuánto tarda la sede en responder. Con las reglas, dirección
solo lee los niveles que recibe (por defecto, Crítico), así que un cálculo en el navegador daría
cifras parciales. Además, la Ley 21.719 pide minimizar datos: el indicador no debe servir para
evaluar a personas.
**Decisión:** un callable `indicadoresSede` (admin, dirección y equipo del proyecto, con correo
verificado) lee las alertas de su sede en el periodo (hasta 366 días y 5.000 alertas, con
`select` de solo ocho campos) y devuelve agregados: mediana y percentil 90 del tiempo hasta que
alguien atiende, porcentaje atendido antes del plazo de escalamiento (sin contar canceladas),
histograma por tramos, conteos por nivel, estado, origen, sala y día (hora de Chile), escaladas,
vencidas y simulacros. Nunca devuelve nombres ni identificadores de personas (lo verifica una
prueba). El panel lo muestra en «Indicadores» con gráficos HTML propios y su tabla equivalente.
**Consecuencias:** 34 Functions; capacidad máxima 72 instancias (12,02 vCPU de 20). El cálculo es
bajo demanda, sin documentos agregados que mantener.

## ADR-035: Encuesta anónima e informe del simulacro con IA acotada (HU-26 y HU-15)

**Estado:** aceptada (22/11/2026).
**Contexto:** medir tiempos no basta para mejorar el protocolo: falta saber cómo lo vivió el
personal y qué hacer distinto. La IA puede ayudar a redactar, pero en una tesis debe ser
explicable, barata, sin datos personales y no puede ser un punto de falla.
**Decisión:**
- **Encuesta** (`encuestaSimulacro`): tres preguntas al terminar cada simulacro (7 días para
  responder). Es anónima: el documento se identifica con un hash del uid solo para impedir
  duplicados y guarda el rol y las respuestas, no el uid ni el nombre.
- **Informe** (`informeSimulacro`, admin, dirección y equipo): cruza los tiempos del simulacro,
  la comparación con el anterior y la encuesta. Siempre genera un **informe automático** con
  reglas fijas. Encima, **Claude Haiku 5.5** (`claude-haiku-5-5`, esfuerzo bajo, salida JSON
  con esquema estricto) lo redacta con hallazgos citando cifras, recomendaciones y temas de
  los comentarios. Recibe solo agregados y comentarios anónimos; las instrucciones le prohíben
  nombrar personas o inventar datos, y la salida se recorta y valida.
- **Límites:** no es un chat (no hay texto libre hacia el modelo salvo los comentarios, que van
  marcados como datos); un informe por simulacro, guardado; 10 llamadas diarias por sede; la
  clave vive en Secret Manager (`ANTHROPIC_API_KEY`). Sin clave, con error o con rechazo, queda
  el automático. Costo estimado: USD 0,001–0,002 por informe.
- No se entrena ningún modelo: con decenas de alertas por simulacro no hay datos suficientes y
  predecir conductas de personas contradice la finalidad declarada.
**Consecuencias:** 36 Functions (76 instancias máx., 12,69 vCPU), ocho lotes de despliegue,
TTL en `encuestasSimulacro`, `informesSimulacro` y `limitesIa`. El aviso de privacidad declara a
Anthropic como encargado con transferencia a Estados Unidos.

## ADR-036: IA con propósito: tipo de situación de cada alerta y propuesta del próximo simulacro

**Estado:** aceptada (22/11/2026).
**Contexto:** con ADR-035 la IA solo redactaba un informe que las reglas ya producían, así que no
aportaba nada nuevo. Lo único que las reglas no pueden hacer es **entender texto libre**, y ese
texto ya existe: quien resuelve o cancela una alerta escribe qué pasó. Al mismo tiempo, el ciclo
del simulacro no se cerraba: el informe decía qué falló, pero nada llevaba esa conclusión al
simulacro siguiente.
**Decisión:**
- **Clasificación** (`clasificarIncidente`, trigger de escritura en `incidentes`). Cuando una
  alerta queda resuelta o cancelada con texto, Claude Haiku la clasifica en salud, conducta,
  seguridad, infraestructura, falsa alarma u otro, y escribe un resumen de 12 palabras como
  máximo, sin nombres. Corre después del cierre: nunca demora ni condiciona el aviso. Solo
  recibe el texto y el nivel. Hay un cupo de 300 llamadas diarias por sede. Sin clave o sin cupo,
  unas reglas por palabras clave dan una clasificación más gruesa, marcada `origen: "reglas"`.
  Es idempotente: no vuelve a clasificar una alerta que ya tiene clasificación.
- **Indicadores e informe.** `porTipo` y las falsas alarmas por sala salen en «Indicadores»
  («Qué pasó en las alertas»), en el detalle de cada alerta y como hallazgo del informe
  automático. Es un dato que antes no existía.
- **Propuesta** (`proponerSimulacro`, admin, dirección y equipo). Con los últimos 3 informes y
  los 90 días de alertas, propone escenario, nivel esperado, salas (solo ids que existen),
  objetivos medibles y un porqué con cifras. Siempre existe la propuesta por reglas: salas que
  no enviaron alertas, salas lentas o sin alertas, el nivel menos usado y el tipo menos ensayado.
  La IA la recibe como base y la mejora. No se guarda nada: rellena el formulario de
  planificación (HU-25) y la dirección decide.
**Consecuencias:** 38 Functions (80 instancias máx., 13,36 vCPU de 20), ocho lotes. El aviso de
privacidad explica las tres tareas de la IA y pide no escribir nombres de estudiantes en el
texto de cierre; la app y el panel lo recuerdan en el mismo diálogo. Costo estimado: menos de
USD 0,0005 por alerta clasificada y unos USD 0,002 por propuesta.
