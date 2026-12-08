#pragma once

// Copia este archivo como include/config.h (ignorado por Git) y reemplaza los valores.
// En el repositorio nunca hay secretos: el de cada botón lo entrega el panel UNA sola vez
// al provisionarlo (Botones → Provisionar).

// ---------------------------------------------------------------- Red
#define WIFI_SSID "REEMPLAZAR"
#define WIFI_PASSWORD "REEMPLAZAR"

// ---------------------------------------------------------------- Servidor
// Base de las funciones de centinela-inacap. Los tres endpoints cuelgan de aquí.
#define API_BASE "https://southamerica-east1-centinela-inacap.cloudfunctions.net"

// ---------------------------------------------------------------- Identidad del botón
// Ambos valores los muestra el panel al provisionar el botón.
#define DEVICE_ID "REEMPLAZAR_POR_ID_DEL_PANEL"
#define DEVICE_SECRET "REEMPLAZAR_POR_SECRETO_DEL_PANEL"

// ---------------------------------------------------------------- Pines
// Verifica estos GPIO contra tu placa y tu cableado (ver README.md) antes de cargar.
#define BUTTON_PIN 27      // pulsador a GND; se usa el pull-up interno
#define LED_RED_PIN 25     // LED RGB de cátodo común, o tres LED, con resistencia
#define LED_GREEN_PIN 26
#define LED_BLUE_PIN 33
#define LED_COMMON_ANODE 0 // 1 si el LED RGB es de ánodo común

// ---------------------------------------------------------------- Hora
#define NTP_SERVER_1 "time.google.com"
#define NTP_SERVER_2 "pool.ntp.org"

// ---------------------------------------------------------------- TLS
// PEM de la CA raíz que firma el certificado de *.cloudfunctions.net. Nunca uses
// setInsecure(). Obtén la cadena vigente y pega aquí su raíz (ver README.md).
static const char TLS_ROOT_CA[] = R"EOF(
-----BEGIN CERTIFICATE-----
REEMPLAZAR_POR_CA_RAIZ_VIGENTE
-----END CERTIFICATE-----
)EOF";
