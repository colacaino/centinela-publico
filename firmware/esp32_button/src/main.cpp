// Firmware del botón físico de CENTINELA (Bloque E, Sprint 3).
//
// Comportamiento (Informe 2, HU-16, HU-28, HU-31, HU-32, HU-33 y HU-34):
// - La alerta se envía solo al mantener el botón 2 s. Siempre es nivel 2: lo fija el servidor.
// - Si sigue presionado más de 30 s, se informa «mantenido» una sola vez (posible trabado).
// - Sin red reintenta 60 s con la MISMA clave de idempotencia; si no lo logra, muestra
//   «no enviada» y guarda el intento en NVS (máx. 50) para informarlo al reconectar.
// - «Enviada» (verde) solo con una respuesta 2xx del servidor.
// - Señal de vida cada 60 s; su respuesta dice si hay ventana de simulacro (LED ámbar).
// - Sin hora NTP válida no firma nada y muestra un estado de error.
// - TLS con la CA configurada, watchdog y reconexión Wi-Fi con espera creciente.

#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <esp_sntp.h>
#include <esp_system.h>
#include <esp_task_wdt.h>
#include <mbedtls/md.h>
#include <time.h>

#include "config.h"

static const char *FIRMWARE_VERSION = "3.0.0";
static const char *PROTOCOL = "centinela-v3";

constexpr uint32_t DEBOUNCE_MS = 50;
constexpr uint32_t HOLD_TO_SEND_MS = 2000;
constexpr uint32_t HELD_TOO_LONG_MS = 30000;
constexpr uint32_t RETRY_WINDOW_MS = 60000;
constexpr uint32_t RETRY_INTERVAL_MS = 4000;
constexpr uint32_t HEARTBEAT_MS = 60000;
constexpr uint32_t SENT_SHOW_MS = 5000;
constexpr uint32_t NOT_SENT_SHOW_MS = 15000;
constexpr uint32_t HTTP_TIMEOUT_MS = 8000;
constexpr uint32_t CONNECT_TIMEOUT_MS = 5000;
constexpr uint32_t WIFI_BACKOFF_MAX_MS = 60000;
constexpr uint32_t NTP_RESYNC_MS = 15UL * 60UL * 1000UL;
constexpr uint32_t WDT_TIMEOUT_S = 30;
constexpr uint8_t MAX_STORED = 50;
constexpr time_t VALID_TIME = 1700000000;  // noviembre de 2023: antes de eso, la hora no es real

// ---------------------------------------------------------------------------------- LED
// Cinco estados del Bloque E, más uno de error. Color y patrón, para no depender solo del color.
enum class Led : uint8_t { Off, Sending, Sent, NotSent, NoConnection, Inactive, Error };

static volatile Led ledState = Led::Off;
static const uint8_t LEDC_RED = 0, LEDC_GREEN = 1, LEDC_BLUE = 2;

static void writeColor(uint8_t red, uint8_t green, uint8_t blue) {
#if LED_COMMON_ANODE
  red = 255 - red;
  green = 255 - green;
  blue = 255 - blue;
#endif
  ledcWrite(LEDC_RED, red);
  ledcWrite(LEDC_GREEN, green);
  ledcWrite(LEDC_BLUE, blue);
}

// Tarea propia: el patrón sigue aunque el envío HTTP bloquee el loop principal.
static void ledTask(void *) {
  for (;;) {
    const uint32_t t = millis();
    switch (ledState) {
      case Led::Sending:  // azul, parpadeo rápido
        (t / 120) % 2 ? writeColor(0, 0, 255) : writeColor(0, 0, 0);
        break;
      case Led::Sent:  // verde fijo
        writeColor(0, 255, 0);
        break;
      case Led::NotSent:  // rojo fijo
        writeColor(255, 0, 0);
        break;
      case Led::NoConnection:  // rojo, parpadeo lento
        (t / 1000) % 2 ? writeColor(255, 0, 0) : writeColor(0, 0, 0);
        break;
      case Led::Inactive:  // ámbar fijo y tenue: fuera de ventana
        writeColor(120, 45, 0);
        break;
      case Led::Error:  // morado, doble destello: hora o configuración inválida
        ((t % 1200) < 150 || ((t % 1200) > 300 && (t % 1200) < 450)) ? writeColor(160, 0, 255) : writeColor(0, 0, 0);
        break;
      default:
        writeColor(0, 0, 0);
    }
    vTaskDelay(pdMS_TO_TICKS(30));
  }
}

static void setupLed() {
  ledcSetup(LEDC_RED, 5000, 8);
  ledcSetup(LEDC_GREEN, 5000, 8);
  ledcSetup(LEDC_BLUE, 5000, 8);
  ledcAttachPin(LED_RED_PIN, LEDC_RED);
  ledcAttachPin(LED_GREEN_PIN, LEDC_GREEN);
  ledcAttachPin(LED_BLUE_PIN, LEDC_BLUE);
  writeColor(0, 0, 0);
  xTaskCreatePinnedToCore(ledTask, "led", 2048, nullptr, 1, nullptr, 1);
}

// ---------------------------------------------------------------------------------- Estado
static bool configOk = true;
static bool windowOpen = false;
static bool windowKnown = false;
static Led transientLed = Led::Off;
static uint32_t transientUntil = 0;
static bool sendingWithoutTime = false;

static bool timeValid() { return time(nullptr) > VALID_TIME; }

static void showFor(Led led, uint32_t milliseconds) {
  transientLed = led;
  transientUntil = millis() + milliseconds;
}

// Prioridad: envío en curso o su resultado > error > sin conexión > fuera de ventana > apagado.
static void refreshLed(bool alertActive) {
  const uint32_t now = millis();
  if (alertActive) {
    ledState = sendingWithoutTime ? Led::Error : Led::Sending;
  } else if (transientLed != Led::Off && static_cast<int32_t>(transientUntil - now) > 0) {
    ledState = transientLed;
  } else if (!configOk || (WiFi.status() == WL_CONNECTED && !timeValid())) {
    ledState = Led::Error;
  } else if (WiFi.status() != WL_CONNECTED) {
    ledState = Led::NoConnection;
  } else if (windowKnown && !windowOpen) {
    ledState = Led::Inactive;
  } else {
    ledState = Led::Off;  // dentro de ventana, en reposo: discreto
  }
}

// ---------------------------------------------------------------------------------- Firma
static String randomHex(size_t bytes) {
  static const char *hex = "0123456789abcdef";
  String value;
  value.reserve(bytes * 2);
  for (size_t i = 0; i < bytes; ++i) {
    const uint8_t current = static_cast<uint8_t>(esp_random());
    value += hex[current >> 4];
    value += hex[current & 0x0F];
  }
  return value;
}

static String hmacSha256(const String &message) {
  uint8_t digest[32];
  mbedtls_md_context_t context;
  mbedtls_md_init(&context);
  mbedtls_md_setup(&context, mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), 1);
  mbedtls_md_hmac_starts(&context, reinterpret_cast<const unsigned char *>(DEVICE_SECRET), strlen(DEVICE_SECRET));
  mbedtls_md_hmac_update(&context, reinterpret_cast<const unsigned char *>(message.c_str()), message.length());
  mbedtls_md_hmac_finish(&context, digest);
  mbedtls_md_free(&context);
  String result;
  result.reserve(64);
  static const char *hex = "0123456789abcdef";
  for (uint8_t value : digest) {
    result += hex[value >> 4];
    result += hex[value & 0x0F];
  }
  return result;
}

// Envía una solicitud firmada (protocolo centinela-v3, ADR-023). Devuelve el código HTTP, o:
// -1 sin Wi-Fi, -2 sin hora válida, -3 sin conexión TLS/HTTP.
static int postSigned(const char *path, const char *kind, const String &payload, JsonDocument &body, JsonDocument &response) {
  if (WiFi.status() != WL_CONNECTED) return -1;
  if (!timeValid()) return -2;
  const long long timestamp = static_cast<long long>(time(nullptr));
  const String nonce = randomHex(16);
  const String canonical = String(PROTOCOL) + "\n" + kind + "\n" + DEVICE_ID + "\n" +
      String(timestamp) + "\n" + nonce + "\n" + payload;
  body["deviceId"] = DEVICE_ID;
  body["timestamp"] = timestamp;
  body["nonce"] = nonce;
  body["signature"] = hmacSha256(canonical);
  String raw;
  serializeJson(body, raw);

  esp_task_wdt_reset();
  WiFiClientSecure client;
  client.setCACert(TLS_ROOT_CA);
  client.setTimeout(HTTP_TIMEOUT_MS / 1000);
  HTTPClient http;
  http.setConnectTimeout(CONNECT_TIMEOUT_MS);
  http.setTimeout(HTTP_TIMEOUT_MS);
  if (!http.begin(client, String(API_BASE) + path)) return -3;
  http.addHeader("Content-Type", "application/json");
  const int status = http.POST(raw);
  if (status > 0) deserializeJson(response, http.getString());
  http.end();
  esp_task_wdt_reset();
  Serial.printf("[%s] HTTP %d %s\n", kind, status, response["code"] | "");
  return status;
}

// ---------------------------------------------------------------------------------- Hora
static void startNtp() {
  sntp_set_sync_interval(NTP_RESYNC_MS);
  configTime(0, 0, NTP_SERVER_1, NTP_SERVER_2);
}

// ---------------------------------------------------------------------------------- NVS
// Cola circular de intentos no entregados (HU-33). Si se llena, se descarta el más antiguo
// y se cuenta como desborde, que también se informa.
static Preferences store;

static String slotKey(uint8_t index) { return String("i") + index; }

static void storeAttempt(const String &key, time_t occurredAt) {
  uint8_t count = store.getUChar("n", 0);
  uint8_t head = store.getUChar("h", 0);
  if (count >= MAX_STORED) {
    head = (head + 1) % MAX_STORED;
    count -= 1;
    store.putUInt("o", store.getUInt("o", 0) + 1);
  }
  const uint8_t slot = (head + count) % MAX_STORED;
  store.putString(slotKey(slot).c_str(), key + "," + String(static_cast<long long>(occurredAt)));
  store.putUChar("h", head);
  store.putUChar("n", count + 1);
  Serial.printf("[intentos] guardado; pendientes=%u\n", count + 1);
}

static void flushAttempts() {
  const uint8_t count = store.getUChar("n", 0);
  const uint32_t overflow = store.getUInt("o", 0);
  if (!count && !overflow) return;
  const uint8_t head = store.getUChar("h", 0);
  JsonDocument body;
  JsonArray list = body["intentos"].to<JsonArray>();
  String payload = String(overflow);
  for (uint8_t i = 0; i < count; ++i) {
    const String entry = store.getString(slotKey((head + i) % MAX_STORED).c_str(), "");
    const int comma = entry.indexOf(',');
    if (comma <= 0) continue;
    const String key = entry.substring(0, comma);
    const long long occurredAt = atoll(entry.substring(comma + 1).c_str());
    JsonObject item = list.add<JsonObject>();
    item["idempotencyKey"] = key;
    item["ocurridoAt"] = occurredAt;
    payload += ";" + key + "," + String(occurredAt);
  }
  body["desbordados"] = overflow;
  JsonDocument response;
  const int status = postSigned("/reportarIntentosDispositivo", "intentos", payload, body, response);
  // 2xx: quedaron registrados. 400 o 403: el servidor nunca los aceptará; se descartan
  // para no reintentar para siempre, y el problema queda en el registro serie.
  if ((status >= 200 && status < 300) || status == 400 || status == 403) {
    for (uint8_t i = 0; i < MAX_STORED; ++i) store.remove(slotKey(i).c_str());
    store.putUChar("n", 0);
    store.putUChar("h", 0);
    store.putUInt("o", 0);
  }
}

// ---------------------------------------------------------------------------------- Wi-Fi
static uint32_t wifiNextAttempt = 0;
static uint32_t wifiBackoff = 1000;
static bool wifiWasConnected = false;

static void maintainWifi(uint32_t now) {
  if (WiFi.status() == WL_CONNECTED) {
    if (!wifiWasConnected) {
      wifiWasConnected = true;
      wifiBackoff = 1000;
      startNtp();
      Serial.println("[wifi] conectado");
    }
    return;
  }
  wifiWasConnected = false;
  if (static_cast<int32_t>(now - wifiNextAttempt) < 0) return;
  WiFi.disconnect();
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  wifiNextAttempt = now + wifiBackoff;
  wifiBackoff = min(wifiBackoff * 2, WIFI_BACKOFF_MAX_MS);
}

// ---------------------------------------------------------------------------------- Señal de vida
static uint32_t nextHeartbeat = 0;
static bool heldPending = false;
static uint16_t discardedPresses = 0;  // CP-27: pulsaciones cortas desde la última señal

static bool sendHeartbeat(bool held) {
  const uint16_t discarded = discardedPresses;
  JsonDocument body;
  body["firmwareVersion"] = FIRMWARE_VERSION;
  body["mantenido"] = held;
  body["descartadas"] = discarded;
  JsonDocument response;
  const String payload = String(FIRMWARE_VERSION) + "\n" + (held ? "1" : "0") + "\n" + String(discarded);
  const int status = postSigned("/heartbeatDispositivo", "senal", payload, body, response);
  if (status == 401) startNtp();  // hora fuera de la ventana de ±60 s
  if (status < 200 || status >= 300) return false;
  discardedPresses -= discarded;  // las que llegaron durante el envío quedan para la próxima
  windowKnown = true;
  windowOpen = response["ventanaAbierta"] | false;
  const long long serverSeconds = (response["serverTime"] | 0LL) / 1000;
  if (serverSeconds && llabs(serverSeconds - static_cast<long long>(time(nullptr))) > 30) startNtp();
  return true;
}

// ---------------------------------------------------------------------------------- Alerta
enum class Outcome : uint8_t { Sent, Retry, Rejected };

struct PendingAlert {
  bool active = false;
  String key;
  uint32_t startedAt = 0;
  uint32_t nextTry = 0;
  time_t occurredAt = 0;
};
static PendingAlert alert;

static Outcome trySendAlert() {
  sendingWithoutTime = !timeValid();
  JsonDocument body;
  body["idempotencyKey"] = alert.key;
  JsonDocument response;
  const int status = postSigned("/alertaDesdeDispositivoV2", "alerta", alert.key, body, response);
  if (status >= 200 && status < 300 && (response["ok"] | false)) return Outcome::Sent;
  const String code = response["code"] | "";
  if (status == 401) {
    startNtp();
    return Outcome::Retry;
  }
  if (status == 409 && code == "replayed_nonce") return Outcome::Retry;
  if (status == 409 && code == "fuera_de_ventana") {
    windowKnown = true;
    windowOpen = false;
    return Outcome::Rejected;
  }
  if (status == 400 || status == 403 || status == 405 || status == 409 || status == 413) return Outcome::Rejected;
  return Outcome::Retry;  // sin red, sin hora, 429 o 5xx
}

static void startAlert() {
  if (alert.active) return;
  alert.active = true;
  alert.key = String("b") + randomHex(16);  // misma clave en todos los reintentos
  alert.startedAt = millis();
  alert.nextTry = alert.startedAt;
  alert.occurredAt = timeValid() ? time(nullptr) : 0;
  Serial.println("[alerta] iniciada");
}

static void finishAlert(Outcome outcome) {
  alert.active = false;
  sendingWithoutTime = false;
  if (outcome == Outcome::Sent) {
    showFor(Led::Sent, SENT_SHOW_MS);
    Serial.println("[alerta] enviada");
    return;
  }
  showFor(Led::NotSent, NOT_SENT_SHOW_MS);
  Serial.println("[alerta] NO ENVIADA: use el canal habitual");
}

static void processAlert(uint32_t now) {
  if (!alert.active || static_cast<int32_t>(now - alert.nextTry) < 0) return;
  const Outcome outcome = trySendAlert();
  if (outcome == Outcome::Sent || outcome == Outcome::Rejected) {
    finishAlert(outcome);
    return;
  }
  if (millis() - alert.startedAt >= RETRY_WINDOW_MS) {
    // Agotó los 60 s: se guarda para informarlo al reconectar, nunca como alerta (HU-33).
    storeAttempt(alert.key, alert.occurredAt);
    finishAlert(Outcome::Retry);
    return;
  }
  alert.nextTry = millis() + RETRY_INTERVAL_MS;
}

// ---------------------------------------------------------------------------------- Botón
static bool lastRaw = false;
static bool pressed = false;
static uint32_t lastChange = 0;
static uint32_t pressStart = 0;
static bool sentThisPress = false;
static bool heldReported = false;

static void readButton(uint32_t now) {
  const bool raw = digitalRead(BUTTON_PIN) == LOW;
  if (raw != lastRaw) {
    lastRaw = raw;
    lastChange = now;
  }
  if (now - lastChange >= DEBOUNCE_MS && raw != pressed) {
    pressed = raw;
    if (pressed) {
      pressStart = now;
      sentThisPress = false;
      heldReported = false;
    } else if (!sentThisPress && discardedPresses < 1000) {
      discardedPresses += 1;  // soltado antes de 2 s: no envía, solo se informa (CP-27)
    }
  }
  if (!pressed) return;
  const uint32_t held = now - pressStart;
  if (held >= HOLD_TO_SEND_MS && !sentThisPress) {
    sentThisPress = true;  // una pulsación sostenida = una activación
    startAlert();
  }
  if (held >= HELD_TOO_LONG_MS && !heldReported) {
    heldReported = true;  // se informa una sola vez por pulsación
    heldPending = true;
  }
}

// ---------------------------------------------------------------------------------- Arduino
void setup() {
  Serial.begin(115200);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  setupLed();
  esp_task_wdt_init(WDT_TIMEOUT_S, true);
  esp_task_wdt_add(nullptr);
  store.begin("centinela", false);
  configOk = strncmp(DEVICE_ID, "REEMPLAZAR", 10) != 0 && strlen(DEVICE_SECRET) >= 32 &&
      strncmp(DEVICE_SECRET, "REEMPLAZAR", 10) != 0;
  if (!configOk) Serial.println("[config] falta DEVICE_ID o DEVICE_SECRET en include/config.h");
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(false);  // la reconexión la maneja maintainWifi con espera creciente
  Serial.printf("CENTINELA botón %s, firmware %s\n", DEVICE_ID, FIRMWARE_VERSION);
}

void loop() {
  esp_task_wdt_reset();
  const uint32_t now = millis();
  maintainWifi(now);
  readButton(now);
  if (configOk) {
    processAlert(now);
    const bool online = WiFi.status() == WL_CONNECTED && timeValid();
    if (online && !alert.active && heldPending) {
      if (sendHeartbeat(true)) heldPending = false;
    }
    if (online && !alert.active && static_cast<int32_t>(now - nextHeartbeat) >= 0) {
      nextHeartbeat = now + HEARTBEAT_MS;
      if (sendHeartbeat(false)) flushAttempts();
    }
  }
  refreshLed(alert.active);
  delay(10);
}
