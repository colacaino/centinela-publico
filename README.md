# CENTINELA

**Sistema de alerta silenciosa para establecimientos educacionales.** Un docente que enfrenta una emergencia en su sala avisa con un toque desde la app o con un botón físico, y la alerta llega en segundos a los responsables que corresponden según la urgencia, con escalamiento automático si nadie responde.

Proyecto de Título de **Ingeniería en Informática (INACAP, 2026)**, que obtuvo el **2.º lugar a nivel sede**. Integra una app Android en **Flutter**, un backend serverless en **Firebase**, un **panel web en Next.js** y un **botón físico con ESP32**.

![Flutter](https://img.shields.io/badge/Flutter-02569B?logo=flutter&logoColor=white)
![Kotlin](https://img.shields.io/badge/Kotlin_(MethodChannel)-7F52FF?logo=kotlin&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-Auth_·_Firestore_·_Functions_·_FCM-FFCA28?logo=firebase&logoColor=black)
![Next.js](https://img.shields.io/badge/Next.js-000000?logo=nextdotjs)
![ESP32](https://img.shields.io/badge/ESP32-PlatformIO-E7352C?logo=espressif&logoColor=white)
![CI](https://img.shields.io/badge/CI-GitHub_Actions-2088FF?logo=githubactions&logoColor=white)

<p align="center">
  <img src="test/diseno/goldens/emision_inicio.png" width="200" alt="Emitir una alerta: sala y nivel de urgencia">
  <img src="test/diseno/goldens/alarma_urgente.png" width="200" alt="Alarma a pantalla completa con cuenta regresiva para escalar">
  <img src="test/diseno/goldens/alertas_lista.png" width="200" alt="Lista de alertas">
  <img src="test/diseno/goldens/encuesta.png" width="200" alt="Encuesta anónima posterior al simulacro">
</p>

![Panel web: indicadores de tiempo de respuesta](docs/capturas/panel/indicadores.png)

| Alerta en curso en el panel | Planificación de simulacros |
|---|---|
| ![Inicio con alerta](docs/capturas/panel/inicio-alerta.png) | ![Simulacros](docs/capturas/panel/simulacros.png) |

> Todas las capturas usan datos ficticios de emuladores.

## Cómo funciona

| Nivel | Recibe | Si nadie responde en 90 s |
|---|---|---|
| 1 «Apoyo» | Inspectoría | Se suma convivencia |
| 2 «Urgente» | Inspectoría y convivencia | Se suma dirección |
| 3 «Crítico» | Inspectoría, convivencia y dirección | Se repite el aviso a todos |

- La alerta llega como **notificación de alta prioridad a pantalla completa**, con sonido y vibración aunque el teléfono esté bloqueado (código nativo Android en Kotlin vía MethodChannel).
- El primero que toca **«Voy yo»** se hace responsable y el resto lo ve al instante. A los 5 minutos sin atención la alerta vence.
- El **botón físico ESP32** de cada sala firma sus peticiones con un secreto propio, envía señal de vida y reintenta si no hay red.
- Durante el piloto solo se emite dentro de **ventanas de simulacro** validadas por el servidor.
- Después del simulacro, una **encuesta anónima** y un **informe generado con IA** (API de Claude) resumen qué funcionó y qué mejorar.

## Arquitectura

```mermaid
flowchart LR
  APP[App Android · Flutter + Kotlin] -- callables --> CF[Cloud Functions v2 · Node.js]
  BTN[Botón ESP32] -- HTTP firmado --> CF
  PANEL[Panel web · Next.js estático] -- callables --> CF
  CF --> FS[(Firestore)]
  CF -- push alta prioridad --> FCM[Firebase Cloud Messaging]
  FCM --> APP
  CF -- escalamiento 90 s / vencimiento 5 min --> CT[Cloud Tasks]
  SCH[Cloud Scheduler · barrido cada 5 min] --> CF
  CF --> IA[Informe con IA]
```

- **Seguridad:** Firebase Auth con custom claims y 4 roles, reglas de Firestore probadas en emulador, App Check, aislamiento por sede, alta por invitación con correo verificado y auditoría de acciones administrativas.
- **Confiabilidad:** creación idempotente de alertas, ACK *first-wins*, registro de intentos no entregados y barrido de respaldo por si falla una tarea programada.

## Calidad

La integración continua (`.github/workflows/ci.yml`) ejecuta en cada push:

- `flutter analyze` y `flutter test`, incluidas pruebas *golden* de las pantallas.
- Lint y pruebas de Cloud Functions, **reglas y backend en Firebase Emulator Suite**, y escalamiento y vencimiento de punta a punta con Cloud Tasks.
- Lint, tipos, pruebas y export estático del panel, más pruebas end-to-end con **Playwright** y auditoría de accesibilidad axe.
- Compilación del firmware ESP32 con PlatformIO y revisión de dependencias con `npm audit`.

Además de las pruebas automáticas, la app se probó en **teléfonos reales Xiaomi, Samsung y Honor**, donde la alerta a pantalla completa se comporta distinto según la capa de cada fabricante. El protocolo está en [Pruebas físicas](docs/PRUEBAS_FISICAS.md).

## Estructura

```text
lib/            App Flutter (pantallas, servicios, sistema de diseño «Señal y pizarra»)
android/        Proyecto Android con integración nativa en Kotlin
functions/      Cloud Functions v2: alertas, escalamiento, dispositivos, indicadores e informes
web-admin/      Panel de administración en Next.js
firmware/       Botón físico ESP32 (PlatformIO)
firestore.rules Reglas de seguridad
docs/           Arquitectura, modelo de datos, decisiones (ADR) y despliegue
```

## Ejecutar localmente

Requisitos: Flutter 3.44+, Node.js 22, Java 21 (Emulator Suite) y Firebase CLI.

```bash
cp .firebaserc.example .firebaserc
dart pub global activate flutterfire_cli
flutterfire configure --project=TU_PROYECTO_FIREBASE --platforms=android
flutter pub get
flutter test

cd functions && npm ci && npm test && npm run test:emulator
```

Este repositorio no incluye la configuración Firebase real: `lib/firebase_options.dart` trae valores ficticios y debes generar el tuyo (también `android/app/google-services.json`). Las pruebas de reglas y backend corren contra el proyecto de emulador `demo-centinela`.

## Documentación

- [Arquitectura](docs/ARQUITECTURA.md) · [Modelo de datos](docs/MODELO_DE_DATOS_V2.md) · [Decisiones arquitectónicas](docs/DECISIONES_ARQUITECTONICAS.md)
- [Despliegue y rollback](docs/DESPLIEGUE_Y_ROLLBACK.md) · [Checklist go/no-go](docs/CHECKLIST_GO_NO_GO.md) · [Pruebas físicas](docs/PRUEBAS_FISICAS.md)
- [Historia del proyecto](docs/HISTORIA_DEL_PROYECTO.md) · [Firmware del botón](firmware/esp32_button/README.md) · [Panel web](web-admin/README.md)

## Limitaciones

CENTINELA es un apoyo al protocolo del establecimiento: no lo reemplaza. FCM, Internet y Android no garantizan la entrega, y la alerta a pantalla completa depende de los permisos y la versión del sistema. iOS, web y escritorio tienen el andamiaje de Flutter, pero no están configurados ni se declaran como soportados.

---

Desarrollado por **Carlos González Uribe** · [github.com/colacaino](https://github.com/colacaino)
