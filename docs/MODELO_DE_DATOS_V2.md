# Modelo de datos CENTINELA v2

Este documento describe el contrato implementado en el código. Los campos los escribe
solo el backend con Admin SDK; las aplicaciones cliente leen lo autorizado e invocan
funciones. Se basa en el Anexo A del Informe 2, y las diferencias con él están en
[DECISIONES_ARQUITECTONICAS.md](DECISIONES_ARQUITECTONICAS.md).

## Claims de Firebase Auth

| Claim | Tipo | Uso |
|---|---:|---|
| `role` | string | `docente`, `inspector`, `convivencia`, `direccion` o `admin` |
| `sedeId` | string | frontera obligatoria de aislamiento |
| `active` | boolean | habilitación efectiva de la cuenta |
| `mustChangePassword` | boolean | bloquea operaciones y lecturas hasta cambiar la clave temporal |
| `teamAdmin` | boolean, opcional | administrador del equipo del proyecto; no es un rol |

El perfil de Firestore refleja estos valores para la interfaz, pero no otorga
privilegios. Los claims solo se asignan con Admin SDK.

## `configuracion/{sedeId}`

Es la **única fuente** de la matriz y los plazos. La leen el backend, las reglas y la app.
Los valores por defecto del código son solo un respaldo: el documento se crea con ellos
la primera vez que se necesita.

| Campo | Por defecto | Uso |
|---|---:|---|
| `matriz` | `1: inspector`; `2: inspector, convivencia`; `3: inspector, convivencia, direccion` | quién recibe cada nivel |
| `escalamientoSeg` | 90 | plazo sin ACK para escalar |
| `vencimientoSeg` | 300 | plazo sin ACK para vencer |
| `retencionDias` | 90 | fija `retentionDeleteAt` al crear cada registro |
| `contraparteUids` | `[]` | reciben por FCM los avisos a la contraparte |
| `piseUids` | `[]` | responsables del PISE de la sede |

Se edita con el callable `actualizarConfiguracion`, solo para el admin de la sede.

## `usuarios/{uid}`

Campos: `schemaVersion`, `email`, `nombre`, `role`, `sedeId`, `active`,
`mustChangePassword`, `createdAt`, `createdBy`, `updatedAt` y `passwordChangedAt`.
Un usuario lee su perfil, incluso con clave temporal; el admin consulta los de su sede.
El admin reenvía una clave temporal con `restablecerClaveTemporal`, que vuelve a dejar
`mustChangePassword: true` y revoca las sesiones (ADR-031).

### `usuarios/{uid}/instalaciones/{installationId}`

Campos: `uid`, `sedeId`, `role`, `platform`, `fcmToken`, `appVersion`, `deviceModel`,
`active`, `appCheckPresent`, `createdAt`, `updatedAt`, `lastSeenAt` y `diagnostico`
(`notificaciones`, `pantallaCompleta`, `bateriaExenta`, `sonido`, `at`).

- Desactivar a un usuario desactiva todas sus instalaciones y borra sus tokens.
- Cambiar el rol de un usuario actualiza `role` en todas sus instalaciones.
- El fan-out exige además que el usuario siga activo y con ese rol.
- Un token repetido en otra instalación se invalida allí.
- Las respuestas de FCM con token inválido desactivan la instalación.

## `sedes/{sedeId}` y `sedes/{sedeId}/salas/{salaId}`

Identificadores estables. La sede tiene `nombre` y `direccion`, que el admin edita con
`guardarSede`. Las salas tienen `nombre`, `piso`, `edificio` y `active`; se crean y editan
con `guardarSala`, y nunca se eliminan, solo se desactivan.

## `ventanasSimulacro/{ventanaId}`

| Campo | Uso |
|---|---|
| `sedeId`, `descripcion` | sede y propósito |
| `inicio`, `fin` | horario autorizado |
| `estado` | `PLANIFICADA`, `ABIERTA` o `CERRADA` |
| `creadaPor`, `abiertaPor`, `abiertaAt`, `cerradaPor`, `cerradaAt` | trazabilidad |
| `retentionDeleteAt` | fecha de eliminación |

Una ventana permite emitir solo si está `ABIERTA` y la hora está entre `inicio` y `fin`.
Hay como máximo una abierta por sede. Callables `planificarVentana`, `abrirVentana` y
`cerrarVentana`, solo para admin o dirección de la sede.

## `incidentes/{incidentId}`

| Grupo | Campos |
|---|---|
| Identidad | `schemaVersion: 2`, `nivel`, `nivelEfectivo`, `etiqueta`, `sedeId`, `salaId` |
| Snapshot | `salaNombreSnapshot`, `nombreEmisorSnapshot` |
| Origen | `origen` (`app` o `dispositivo`), `emisorUid`, `dispositivoId` |
| Simulacro | `simulacro` (siempre `true` en el piloto, lo fija el servidor), `ventanaId` |
| Ciclo de vida | `estado`, `createdAt`, `expiresAt`, `updatedAt`, `escaladoAt`, `escalationNotifiedAt` |
| ACK | `acknowledgedAt`, `acknowledgedBy`, `acknowledgedByName`, `acknowledgedByRole` |
| Cierre | `resolvedAt`, `resolvedBy`, `resolutionReason`, `cancelledAt`, `cancelledBy`, `cancellationReason` |
| Fan-out | `fanoutStatus`, `fanoutAttempts`, `deliveredCount`, `failedCount`, `notifiedAt` |
| Medición | `presentationCount`, `retrasoEnvioSeg` (informado por el teléfono: dato no confiable) |
| Control | `requestFingerprint`, `retentionDeleteAt` (se fija al crear) |

El ID se deriva de `SHA-256(scope:idempotencyKey)` y evita crear dos incidentes ante un
reintento legítimo. Si una misma clave llega con otros datos, se rechaza.

`nivelEfectivo` nace igual a `nivel` y sube al escalar. Las reglas y el fan-out usan
`nivelEfectivo`, y la etiqueta sigue mostrando la urgencia original.

```mermaid
stateDiagram-v2
    [*] --> CREATED
    CREATED --> NOTIFIED: fan-out completado
    CREATED --> ESCALATED: 90 s sin ACK
    NOTIFIED --> ESCALATED: 90 s sin ACK
    CREATED --> ACKNOWLEDGED: ACK
    NOTIFIED --> ACKNOWLEDGED: ACK first-wins
    ESCALATED --> ACKNOWLEDGED: ACK first-wins
    CREATED --> CANCELLED: emisor
    NOTIFIED --> CANCELLED: emisor
    ESCALATED --> CANCELLED: emisor
    CREATED --> EXPIRED: 5 min sin ACK
    NOTIFIED --> EXPIRED: 5 min sin ACK
    ESCALATED --> EXPIRED: 5 min sin ACK
    ACKNOWLEDGED --> RESOLVED: responsable con motivo
    RESOLVED --> [*]
    CANCELLED --> [*]
    EXPIRED --> [*]
```

Al crearse un incidente, el trigger encola dos tareas en Cloud Tasks (`escalarIncidente` y
`vencerIncidente`) con identificador fijo. Son idempotentes y no hacen nada si el
incidente ya no está pendiente.

### `incidentes/{incidentId}/eventos/{eventId}`

Auditoría inmutable creada por el backend. Campos: `tipo`, `origen` (`app`, `dispositivo`
o `sistema`), `at`, `actorUid`, `actorRole` y `retentionDeleteAt`.

Tipos: `CREATED`, `NOTIFIED`, `ESCALATED`, `PRESENTADA`, `ACKNOWLEDGED`, `RESOLVED`,
`CANCELLED` y `EXPIRED`. Si el barrido de respaldo (ADR-022) hizo la transición en lugar de
Cloud Tasks, el evento queda con `origen: "barrido"`. `PRESENTADA` se registra una vez por instalación con el callable
`registrarPresentacion`, independiente del ACK (KPI-01 y KPI-04).

## `intentosNoEntregados/{intentoId}`

Intentos que no alcanzaron a enviarse en 60 s. La app los informa al reconectar con
`reportarIntentosNoEntregados`, y el botón con el endpoint firmado
`reportarIntentosDispositivo` (`origen: "dispositivo"`, `dispositivoId`, `emisorUid: null`).
**Nunca se crean como alerta nueva**. Los ven la contraparte
(`contraparteUids`) y el admin de la sede.

Campos: `tipo` (`INTENTO_NO_ENTREGADO` o `DESBORDE_INTENTOS`), `intentoId`, `sedeId`,
`salaId`, `salaNombreSnapshot`, `nivel`, `origen`, `emisorUid`, `nombreEmisorSnapshot`,
`ocurridoAt` (hora aproximada del teléfono), `informadoAt`, `cantidad` (solo en el
desborde), `horaConfiable` (en los del botón, `false` si la hora no era válida) y
`retentionDeleteAt`.

El ID se deriva del intento, así que un reenvío no lo duplica. Si la alerta sí alcanzó a
crearse con esa clave, no se registra como intento fallido.

## `auditoriaAdmin/{entradaId}`

Cambios administrativos: usuarios, salas, configuración y ventanas. Los lee solo el admin
de la sede. Campos: `sedeId`, `actorUid`, `accion`, `objetivoTipo`, `objetivoId`,
`detalle`, `at` y `retentionDeleteAt`.

## `dispositivos/{deviceId}` (botón físico)

Lo crea `provisionarDispositivo` y lo leen el admin y la contraparte de la sede (ADR-027).

| Campo | Uso |
|---|---|
| `deviceId`, `nombre`, `sedeId`, `salaId` | identidad y sala fija del botón |
| `secretId` | nombre del secreto en Secret Manager; **nunca el valor** |
| `estado` | `activo`, `revisar`, `desconectado` o `revocado` (precedencia en ADR-024) |
| `conectado` | `true`, `false` o `null` mientras no haya enviado señal |
| `active` | `false` al revocar |
| `lastSeenAt`, `firmwareVersion` | última señal de vida y versión informada |
| `alertaActivaId` | alerta en curso; mientras no sea terminal, las pulsaciones solo se registran |
| `alertasRecientes`, `ultimaAlertaAt`, `revisarDesde` | regla de más de 3 alertas en 10 min |
| `desconectadoAt`, `revocadoAt`, `revocadoPor`, `motivoRevocacion`, `secretoDestruidoAt` | trazabilidad |
| `createdAt`, `createdBy`, `updatedAt`, `simulacro`, `schemaVersion: 3` | control |

Callables, solo para el admin de la sede: `provisionarDispositivo` (muestra el secreto una
sola vez), `revocarDispositivo` (destruye las versiones del secreto), `actualizarDispositivo`
(nombre o sala) y `marcarDispositivoRevisado`.

Endpoints HTTPS firmados con HMAC (ADR-023): `alertaDesdeDispositivoV2`,
`heartbeatDispositivo` (cada 60 s; responde `ventanaAbierta` y `serverTime`) y
`reportarIntentosDispositivo`.

### `dispositivos/{deviceId}/eventos/{eventId}`

Campos: `tipo`, `sedeId`, `salaId`, `origen` (`dispositivo`, `barrido` o `panel`), `at`,
`retentionDeleteAt` (desde su creación) y, según el tipo, `actorUid`, `incidentId`, `motivo`,
`detalle` o contadores.

Tipos: `PROVISIONADO`, `ACTUALIZADO`, `REVOCADO`, `PULSACION_REPETIDA`, `PULSACION_DESCARTADA`, `BOTON_MANTENIDO`,
`REVISAR`, `REVISADO`, `DESCONECTADO`, `CONECTADO`, `FUERA_VENTANA`, `REPLAY_RECHAZADO`,
`TIMESTAMP_VENCIDO` e `INTENTOS_INFORMADOS`.

### `dispositivos/{deviceId}/nonces/{hash}`

Defensa anti-replay (CP-13). Campos `solicitud`, `usedAt` y `expiresAt` (10 minutos, para
TTL). Ningún cliente los lee.

## Datos internos, solo backend

- `limites/{scope}`: ventanas de frecuencia por usuario. El botón ya no usa un límite de
  frecuencia: lo controla la regla de una alerta activa.
- `despachosNotificacion/{incidentId}`: lease, intentos y resultado del fan-out.
- `_secretosEmulador/{secretId}`: solo existe en emuladores con un proyecto `demo-*` (ADR-026).
- `salud/sonda`: documento que lee la sonda de salud; no necesita existir.

## Matriz de lectura y acción

Con la configuración por defecto:

| Rol | Emite | Lee | Atiende (ACK) | Resuelve | Administra |
|---|---:|---|---:|---:|---:|
| docente | sí | solo sus alertas | no | no | no |
| inspector | sí | niveles 1, 2 y 3 | sí | si atendió | no |
| convivencia | sí | niveles 2 y 3 | sí | si atendió | no |
| dirección | sí | nivel 3 | sí | si atendió | ventanas |
| admin | no | toda su sede | no | sí, con motivo; también cancela (ADR-016) | su sede y sus botones |

Los niveles se comparan contra `nivelEfectivo`. Todas las celdas están además condicionadas
por `active == true`, clave temporal ya cambiada y coincidencia exacta de `sedeId`.
