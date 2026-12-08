# Despliegue seguro y rollback de CENTINELA

## Reglas principales

- Todo se prueba primero en emuladores, con el proyecto `demo-centinela`.
- El único proyecto de trabajo es `centinela-staging`, y **se pide autorización antes de
  cada despliegue**.
- Nada del trabajo actual usa `centinela-96d6f`. Producción queda fuera de alcance hasta
  una decisión go/no-go.
- Las acciones de consola están en [PENDIENTES_CONSOLA.md](PENDIENTES_CONSOLA.md).

## Revisión antes de desplegar

```powershell
flutter analyze
flutter test
cd functions
npm ci
npm run lint
npm test
npm run test:emulator
npm run test:e2e
```

Requiere Java 21 y Node 22. La misma revisión corre en `.github/workflows/ci.yml`.

## Secuencia en staging

1. Crear los respaldos programados de Firestore y verificar uno.
2. Desplegar **solo índices** y esperar a que queden `READY`:
   `firebase deploy --project centinela-staging --only firestore:indexes`.
3. Desplegar las funciones con `npm run deploy:staging`. El script verifica antes que el
   proyecto sea `centinela-staging`.
4. Desplegar `firestore.rules`.
5. Otorgar los permisos de Cloud Tasks y eliminar la función antigua
   `expirarIncidentesV2` (ver PENDIENTES_CONSOLA).
6. Cargar datos ficticios con `functions/scripts/seed_staging.js`, y preparar administradores
   con `functions/scripts/bootstrap_admin.js`. Agregar `--team-admin` para el equipo.
7. Distribuir el APK a los teléfonos de prueba y ejecutar [PRUEBAS_FISICAS.md](PRUEBAS_FISICAS.md).
8. Después de la primera prueba física, activar `ENFORCE_APP_CHECK=true`.

## Rollback por etapa

| Falla | Respuesta segura |
|---|---|
| Índice no listo | detener el despliegue; no cambiar las reglas |
| Claims incorrectos | corregirlos y revocar tokens; no abrir las reglas |
| Función defectuosa | volver a desplegar la versión de la etiqueta anterior y hacer prueba de humo |
| App defectuosa | detener la distribución y volver a la última versión firmada |
| Reglas bloquean a usuarios válidos | corregir claims o desplegar una revisión segura; nunca `allow read, write: if auth != null` |
| Fan-out falla | conservar incidentes y auditoría, y corregir índice, IAM o FCM; no falsificar `deliveredCount` |
| Tareas no se ejecutan | revisar IAM de Cloud Tasks; el barrido de respaldo (ADR-022) vence o escala hasta 7 minutos después |
| App Check rechaza clientes | volver `ENFORCE_APP_CHECK` a `false` mientras se corrigen registros |

No hay un script de borrado masivo como rollback: la recuperación de datos autorizada es el
respaldo administrado.

## Botón físico: un secreto por botón (Sprint 3)

Ya no hay que crear secretos a mano. El admin provisiona cada botón desde el panel
(**Botones → Provisionar**): `provisionarDispositivo` crea el secreto en Secret Manager y lo
muestra una sola vez. Revocar destruye sus versiones. La cuenta de servicio de las funciones
necesita los permisos de Secret Manager indicados en
[PENDIENTES_CONSOLA.md](PENDIENTES_CONSOLA.md). La carga en el hardware está en
[firmware/esp32_button/README.md](../firmware/esp32_button/README.md).

## Panel web

`npm run build` en `web-admin/` (con `.env.local` de staging) genera `web-admin/out`, que
publica Hosting: `npx firebase-tools deploy --project centinela-staging --only hosting`. Solo
con autorización. Si el panel falla, se vuelve a la versión anterior desde la consola de
Hosting («Versiones» → revertir), sin tocar funciones ni reglas.

## Respaldo y restauración (CP-25)

1. Crear en la consola un bucket en `southamerica-east1` solo para respaldos, y dar a la cuenta
   que ejecuta el script `roles/datastore.importExportAdmin` y escritura en el bucket.
2. Verificación acotada, que nunca toca datos reales:
   `node scripts/respaldo_staging.js --project=centinela-staging --confirm=centinela-staging --bucket=gs://BUCKET --modo=verificar`.
   Escribe un testigo en `pruebaRespaldo`, exporta solo esa colección, lo borra, lo restaura
   y compara. Informa el tiempo de respaldo y de restauración para contrastarlo con el RTO.
3. Respaldo completo antes de cada despliegue: `--modo=exportar`.
4. Una restauración completa sobre datos reales **no** está automatizada a propósito: se
   decide caso a caso con el respaldo administrado de Firestore.

## Rollback de un despliegue defectuoso (CP-26)

1. Etiquetar cada despliegue (`git tag staging-AAAAMMDD-HHMM`).
2. Si falla la prueba de humo, volver a la etiqueta anterior y desplegar solo lo afectado:
   funciones (`npm run deploy:staging`), reglas o índices.
3. Prueba de humo: `GET /salud` responde `ok: true`, iniciar sesión en el panel, abrir y
   cerrar una ventana, y emitir una alerta de prueba.

## Carga (SLA-01)

`scripts/k6/sla01_alertas_simultaneas.js` emite 5 alertas simultáneas en una sede desde 5
cuentas emisoras distintas (k6 debe estar instalado). Requiere una ventana abierta y pasar
por variables de entorno la clave de API de staging, la contraseña de las cuentas ficticias,
los correos y la sala. Las alertas quedan como simulacros en staging.

## Sonda de salud (KPI-09)

`GET https://southamerica-east1-centinela-staging.cloudfunctions.net/salud` responde
`{ok: true, firestoreMs}` tras leer Firestore. La verificación de tiempo de actividad cada
5 minutos se configura en Cloud Monitoring (PENDIENTES_CONSOLA).

## Criterio go/no-go

Criterios de la sección 8.6 del Informe 1. No pasar al piloto si falta cualquiera de estos
puntos: respaldo verificado, reglas probadas, cuentas con claims, salas configuradas, canal
alternativo operativo, autorización institucional, y pruebas físicas Android y de botón.
FCM no es un canal de entrega garantizada.
