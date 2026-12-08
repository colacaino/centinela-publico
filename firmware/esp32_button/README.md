# Firmware del botón físico (ESP32)

Proyecto PlatformIO con framework Arduino. Implementa el Bloque E del Sprint 3 y habla con los
endpoints firmados del backend (protocolo `centinela-v3`, ADR-023). El botón es **fijo** en su
sala y siempre emite nivel 2 «Urgente»: el servidor fija el nivel y la sala.

> **Alimentación:** el botón va **enchufado** a un cargador USB-C de 5 V / 2 A **certificado**.
> No lleva batería ni tiene autonomía eléctrica: si se corta la luz, el botón se apaga y se usa
> el canal habitual. Así está en la Tabla 62 del Informe 2 («fuente certificada»).

## Comportamiento

| Acción | Resultado |
|---|---|
| Pulsación corta (menos de 2 s) | No envía nada; se cuenta y se informa en la siguiente señal de vida (evento `PULSACION_DESCARTADA`, CP-27). |
| Mantener 2 s | Envía la alerta. Una pulsación sostenida es una sola activación. |
| Seguir presionando más de 30 s | Informa «mantenido» una sola vez (evento `BOTON_MANTENIDO`, posible trabado). |
| Pulsar con una alerta activa | El servidor solo registra `PULSACION_REPETIDA`; no crea otra alerta. |
| Sin red al enviar | Reintenta 60 s con la **misma** clave de idempotencia. Si falla, muestra «no enviada» y guarda el intento. |
| Al reconectar | Informa los intentos guardados (máx. 50 en NVS; si se llena, descarta el más antiguo y lo cuenta como desborde). Nunca se envían como alerta. |
| Cada 60 s | Señal de vida firmada. Su respuesta dice si hay ventana de simulacro abierta. |

## LED (color y patrón)

| Estado | LED |
|---|---|
| Enviando | Azul, parpadeo rápido |
| Enviada (solo con respuesta 2xx) | Verde fijo, 5 s |
| No enviada | Rojo fijo, 15 s: use el canal habitual |
| Sin conexión | Rojo, parpadeo lento |
| Inactivo (fuera de ventana) | Ámbar tenue fijo |
| Error de hora o de configuración | Morado, doble destello. Sin hora NTP válida no firma nada. |
| En reposo dentro de ventana | Apagado, para no llamar la atención |

## Cableado (verificar contra la placa real)

Pines por defecto de `include/config.example.h`, para una ESP32 DevKit V1:

| Componente | Conexión |
|---|---|
| Pulsador de 22 mm con tapa | Un borne a **GPIO 27** y el otro a **GND**. Usa el pull-up interno; no lleva resistencia. |
| LED RGB de cátodo común | Rojo a **GPIO 25**, verde a **GPIO 26** y azul a **GPIO 33**, cada uno con una resistencia de 220 Ω; el cátodo a **GND**. Con ánodo común, el ánodo va a 3,3 V y `LED_COMMON_ANODE` se pone en 1. |
| Tres LED sueltos | Igual que el RGB: uno por pin, cada uno con su resistencia de 220 Ω. |
| Alimentación | Cable USB-C (o micro USB, según la placa) al cargador certificado de 5 V / 2 A. |

No uses GPIO 34 a 39 para el LED (solo son entradas) ni los pines de arranque (0, 2, 12 y 15)
para el pulsador. Si cambias los pines, cámbialos en `include/config.h`.

## Cargar el secreto

1. En el panel web, **Botones → Provisionar**: elige la sala y el nombre. El panel muestra el
   `DEVICE_ID` y el **secreto una sola vez**. El sistema no lo guarda en ninguna parte legible:
   si se pierde, se revoca el botón y se provisiona otro.
2. Copia `include/config.example.h` como `include/config.h`. Este archivo está en `.gitignore`.
3. Completa en `config.h` el Wi-Fi (red de 2,4 GHz), `DEVICE_ID` y `DEVICE_SECRET`.
4. Pega la CA raíz vigente en `TLS_ROOT_CA`. Para obtenerla:
   `openssl s_client -connect southamerica-east1-centinela-staging.cloudfunctions.net:443 -showcerts`
   y copia el último certificado de la cadena (hoy es una raíz de Google Trust Services).
   Nunca uses `setInsecure()`.
5. Conecta la placa por USB y carga: `pio run -t upload`. Revisa con `pio device monitor`.
   El monitor nunca muestra el secreto.
6. Cierra la pantalla del panel y no guardes el secreto en notas, chats ni fotos.

Para revocar un botón (pérdida, robo o cambio): **Botones → Revocar** en el panel. El servidor
lo rechaza desde ese momento y destruye su secreto.

## Compilar

```bash
pip install platformio
cp include/config.example.h include/config.h   # solo para compilar; reemplaza los valores antes de cargar
pio run
```

El CI compila con `config.example.h`. Con los valores de ejemplo el firmware arranca, detecta
la configuración incompleta y queda en estado de error, sin intentar enviar nada.

## Validación física

Las pruebas obligatorias en hardware están en
[docs/PRUEBAS_FISICAS.md](../../docs/PRUEBAS_FISICAS.md): pulsación corta, 2 s, repetidas,
30 s, sin Wi-Fi, fuera de ventana y corte de luz.
