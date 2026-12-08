# Protocolo de pruebas físicas

La app se probó en teléfonos reales **Xiaomi, Samsung y Honor**. Las pruebas automáticas corren en
emuladores y no reemplazan esta verificación, porque cada fabricante limita de forma distinta las
notificaciones, el segundo plano y la pantalla completa. Para cada caso conviene registrar la fecha,
el modelo, la versión de Android, la red y el resultado.

Usar siempre `centinela-staging`, con datos ficticios y una ventana de simulacro autorizada.

## Preparación

- [ ] Al menos 2 teléfonos con Android 10 o superior y servicios de Google Play.
- [ ] Una cuenta por rol: docente, inspector, convivencia, dirección y admin.
- [ ] Salas de la sede cargadas y `contraparteUids` configurado.
- [ ] Función y reglas desplegadas, con autorización.

## Recepción (mayor riesgo técnico)

- [ ] CP-11: alerta con pantalla bloqueada y ahorro de batería: pantalla completa, o notificación y advertencia.
- [ ] App abierta, en segundo plano y cerrada.
- [ ] Sonido, vibración y restauración del volumen al cerrar la alerta.
- [ ] CP-18: permiso de pantalla completa revocado (Android 14+): el diagnóstico lo muestra en rojo y abre el ajuste.
- [ ] HU-22: optimización de batería activa: aparece en rojo y abre el ajuste; al volver se revisa de nuevo.
- [ ] HU-22: el resultado queda guardado en `instalaciones.diagnostico`.
- [ ] KPI-01: medir creación → presentación, ≥ 30 veces por teléfono, en Wi-Fi y en red móvil.
- [ ] KPI-04: el evento `PRESENTADA` llega con la app en segundo plano y sin ACK.
- [ ] Con App Check forzado: confirmar que `registrarPresentacion` funciona en segundo plano.

## Emisión sin conexión

- [ ] CP-20: modo avión al confirmar: aviso inmediato y ningún envío simulado.
- [ ] CP-37: recuperar la red antes de 60 s: una sola alerta, marcada con su retraso.
- [ ] CP-30: sin red durante 60 s: «NO ENVIADA – use el canal habitual» e intento guardado.
- [ ] CP-31: al reconectar se informa el intento, sin alerta activa, y la contraparte recibe el aviso.
- [ ] Wi-Fi conectado sin Internet: mismo resultado que sin red.
- [ ] Comprobar qué código entrega `cloud_functions` sin red en un teléfono real (se asume `internal` o `unavailable`).

## Flujo de alerta

- [ ] CP-36: fuera de ventana: «Use el canal habitual» y no permite emitir.
- [ ] CP-06: el nivel 1 solo llega a inspectoría; el nivel 2 agrega convivencia; el nivel 3 agrega dirección.
- [ ] J3: el admin no recibe ninguna alerta.
- [ ] CP-19: el emisor ve «Atiende: Nombre (rol)» en menos de 2 s.
- [ ] CP-09: sin ACK a los 90 s, escala y avisa al emisor; a los 5 min, vencida.
- [ ] CP-34: en nivel 3 sin ACK, la alarma se repite en todos los teléfonos.
- [ ] HU-24: cancelar con la app del receptor cerrada: la alarma se reemplaza por el aviso.
- [ ] CP-10: cerrar sesión en un teléfono: solo ese deja de recibir.
- [ ] R-2: desactivar un usuario: su teléfono deja de recibir.
- [ ] Tres alertas seguidas: la cola prioriza el nivel 3 y no repite ninguna.
- [ ] Rotación del token FCM, reinstalación, reinicio del teléfono y cambio entre Wi-Fi y datos.

## Accesibilidad y usabilidad

- [ ] TalkBack y fuente grande en emisión y alerta.
- [ ] Los estados se distinguen sin depender del color.
- [ ] KPI-08: tareas críticas con ≥ 8 funcionarios (Sprint 4).

## Botón físico (Sprint 3)

Firmware de `firmware/esp32_button/` cargado con un secreto provisionado desde el panel. El
botón se conecta a un cargador USB-C de 5 V / 2 A certificado y no lleva batería. Anotar para
cada prueba el LED observado, el código HTTP del monitor serie y lo que muestra el panel.

### Provisión

- [ ] HU-17: provisionar desde el panel; el secreto se muestra una sola vez y no vuelve a aparecer.
- [ ] Cargar `config.h`, compilar y cargar; el monitor serie no muestra el secreto.
- [ ] CP-12: revocar desde el panel: la siguiente pulsación queda en rojo fijo y el servidor responde 403.

### Pulsación

- [ ] Pulsación corta (menos de 2 s): no envía nada y el LED no cambia.
- [ ] CP-27: mantener 2 s con ventana abierta: azul con parpadeo rápido y luego verde fijo; la alerta aparece en el panel como «Nivel 2 · Urgente» con la sala del botón.
- [ ] CP-28 y KPI-14: pulsaciones repetidas con la alerta activa: una sola alerta y eventos `PULSACION_REPETIDA` en el panel (Botones → Eventos).
- [ ] CP-29: mantener más de 30 s: un solo evento `BOTON_MANTENIDO` («posible trabado»).
- [ ] CP-33: más de 3 alertas en 10 minutos (cancelando entre una y otra): el botón queda «En revisión», la alerta no se bloquea y la contraparte recibe el aviso.
- [ ] Rebote real del pulsador: ninguna activación doble.

### Red, hora y ventana

- [ ] CP-30: sin Wi-Fi al pulsar: azul durante 60 s, luego rojo fijo («no enviada»); el intento queda guardado.
- [ ] CP-31: al recuperar el Wi-Fi, el intento aparece en «Intentos y revisión» con origen «Botón físico», sin crear una alerta, y la contraparte recibe el aviso.
- [ ] CP-38: forzar más de 50 intentos sin red: se informa el desborde con su cantidad.
- [ ] Wi-Fi sin Internet: mismo resultado que sin red.
- [ ] CP-32 y CP-36: fuera de ventana: LED ámbar; al pulsar, rojo fijo y el panel muestra el evento `FUERA_VENTANA`.
- [ ] Sin NTP (bloquear UDP 123): LED morado de error y ninguna solicitud firmada.
- [ ] CA incorrecta en `config.h`: no conecta; nunca se envía sin validar TLS.

### Señal de vida y energía

- [ ] HU-28: el panel muestra el último contacto y la versión del firmware, actualizados cada minuto.
- [ ] HU-34 y KPI-13: desenchufar el botón dentro de una ventana: en 3 a 8 minutos queda «Desconectado» y la contraparte recibe el aviso.
- [ ] Volver a enchufarlo: vuelve a «Activo» con el evento «Volvió la señal».
- [ ] Corte de luz durante el envío: al volver la energía el botón reinicia, se reconecta y no envía nada solo.
- [ ] Watchdog: el botón se recupera solo si el Wi-Fi cae a mitad de una solicitud.
