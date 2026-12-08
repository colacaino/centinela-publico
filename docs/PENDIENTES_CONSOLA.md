# Pendientes de consola

Acciones que no se pueden hacer desde el repositorio. Todas son sobre `centinela-staging`,
y **ninguna se aplica a `centinela-96d6f`**.

## Estado de staging al 06/11/2026 (bloquea el despliegue del Sprint 3)

Al desplegar las funciones, Google rechazó activar Cloud Tasks porque **la cuenta de
facturación de `centinela-staging` no está abierta** («Billing account for project
616593930263 is not open»). Sin facturación no se despliegan funciones v2, Cloud Tasks ni
Cloud Scheduler. Lo que sí se hizo:

| Paso | Estado |
|---|---|
| Índices (`firestore.indexes.json`) | Desplegados: los 15 quedaron `READY` el 06/11/2026. |
| Borrar los 16 incidentes de agosto y la colección `alertas` | Hecho con `scripts/limpiar_staging_agosto.js` (dry run primero). |
| Seed nuevo (`seed_staging.js`) | Cargado: 9 cuentas, 2 sedes y 4 salas ficticias; se retiraron los botones con secreto común. |
| Funciones | **No desplegadas**: facturación cerrada. |
| Reglas | **No desplegadas** a propósito: no deben quedar descalzadas de las funciones antiguas. |
| Panel en Hosting | **No desplegado**: depende de las funciones y reglas nuevas. Ya compila con la app web «Default Web App». |
| Prueba de integración | Actualizada, **no ejecutada**. |

Para retomar, en este orden:

1. **Reabrir la facturación** del proyecto (Facturación → vincular una cuenta activa) y
   confirmar el plan Blaze con la alerta de presupuesto de USD 5.
2. **Cloud Tasks** (era el paso 1 del Bloque C y no quedó aplicado): habilitar la API y dar a la
   cuenta de servicio de las funciones `roles/cloudtasks.enqueuer` y
   `roles/iam.serviceAccountUser`.
3. **Función antigua** (era el paso 2 y sigue desplegada):
   `firebase functions:delete expirarIncidentesV2 --region southamerica-east1 --project centinela-staging`.
4. `npm run deploy:staging`, las reglas
   (`--only firestore:rules`), el panel (`--only hosting`) y `npm run test:staging`.

## Sprint 3: botón, barrido y panel

1. **Secret Manager para las funciones.** La cuenta de servicio de las funciones debe poder
   crear secretos, agregar y destruir versiones, y leerlas. Lo más acotado es un rol
   personalizado con `secretmanager.secrets.create`, `secretmanager.versions.add`,
   `secretmanager.versions.access`, `secretmanager.versions.list` y
   `secretmanager.versions.destroy`; si no, `roles/secretmanager.admin`. Sin esto,
   `provisionarDispositivo` falla y el botón responde 403.
2. **Cloud Scheduler.** `barridoRespaldo` (ADR-022) necesita la API de Cloud Scheduler. El
   despliegue intenta habilitarla; si no tiene permiso, habilitarla a mano.
3. **TTL.** Política TTL sobre `expiresAt` para el grupo `nonces`, y sobre
   `retentionDeleteAt` para el grupo `eventos` (sirve a los de incidentes y a los de botones).
4. **Sonda de salud (KPI-09).** Verificación de tiempo de actividad de Cloud Monitoring cada
   5 minutos contra `https://southamerica-east1-centinela-staging.cloudfunctions.net/salud`,
   con alerta al equipo.
5. **App web del panel.** Registrar una app web en `centinela-staging` si no existe, y copiar su
   configuración a `web-admin/.env.local` (ver `web-admin/README.md`).

## Otros servicios

- **TTL de retención.** Crear políticas TTL sobre `retentionDeleteAt` para los grupos
  `incidentes`, `eventos`, `intentosNoEntregados`, `auditoriaAdmin` y `ventanasSimulacro`
  (los eventos de los botones van en el mismo grupo `eventos`).
  El TTL no borra subcolecciones; por eso `eventos` lleva su propio campo. HU-29, en el
  Sprint 4, debe completar la constancia agregada.
- **Claves de API.** Restringir por app, API y huella la clave de `centinela-staging`, y
  también la de producción, que sigue en el historial de Git (commit `5d921c2`).
- **App Check.** Registrar Play Integrity y los tokens de depuración. Se fuerza con
  `ENFORCE_APP_CHECK=true`, después de la primera prueba física.
- **Presupuesto.** Alerta en USD 5 y revisión en USD 10 (KPI-10, HU-27).
- **Respaldos.** Plan diario y semanal de Firestore, y prueba de restauración (CP-25).
- **Repositorio.** Proteger las ramas `develop` y `master`. El flujo de CI corre al subir los
  cambios a GitHub, y aún no se ha ejecutado allí.

## Cambiar el applicationId a `cl.centinela.app` antes del piloto

1. En Firebase Console, registrar una nueva app Android con el paquete `cl.centinela.app`.
2. Registrar las huellas SHA-256 de depuración y de release.
3. Descargar el nuevo `google-services.json` y reemplazar `android/app/google-services.json`.
4. Ejecutar `flutterfire configure --project=centinela-staging` para regenerar
   `lib/firebase_options.dart`.
5. En `android/app/build.gradle.kts`, cambiar `applicationId` y `namespace`.
6. Mover `MainActivity.kt` a `android/app/src/main/kotlin/cl/centinela/app/` y ajustar
   su `package`.
7. Cambiar `PACKAGE_NAME` en `functions/src/notifications.js`.
8. Registrar la app nueva en App Check (Play Integrity).
9. Desinstalar la app anterior de los teléfonos de prueba y volver a registrar las
   instalaciones. Cambiar el paquete invalida los tokens FCM.
