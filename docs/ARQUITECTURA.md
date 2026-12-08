# Arquitectura de CENTINELA

## Arquitectura inicial

```mermaid
flowchart LR
    APP[Flutter Android] --> AUTH[Firebase Auth]
    APP --> ALERTAS[(Firestore alertas)]
    ESP[ESP32] --> HTTP[Function HTTP legado]
    HTTP --> ALERTAS
    ALERTAS --> TRIGGER[Function notificarAlerta]
    TRIGGER --> FCM[Firebase Cloud Messaging]
    FCM --> REC[Android receptor]
    REC --> ALARM[Notificación y alarma full-screen]
```

Limitaciones estructurales iniciales:

- autorización basada principalmente en interfaz;
- Rules remotas permisivas;
- campos `sede` de texto sin aislamiento;
- creación privilegiada desde clientes;
- incidentes sin ciclo de vida;
- token único;
- clave global ESP32;
- Functions y Firestore en regiones distintas.

## Arquitectura actual

```mermaid
flowchart TB
    APP[Flutter Android + App Check] --> CALL[Callable Functions v2]
    ESP[Botón ESP32 fijo + HMAC individual] --> IOT[Endpoint del dispositivo]
    CALL --> VAL{Ventana, rol, sede, sala y frecuencia}
    IOT --> VAL
    VAL --> INC[(incidentes)]
    CONF[(configuracion/sedeId)] --> VAL
    VENT[(ventanasSimulacro)] --> VAL
    INC --> TRG[Trigger notificarIncidenteV2]
    TRG --> TASK[Cloud Tasks: 90 s y 5 min]
    TRG --> FCM[FCM con TTL de 5 min]
    TASK --> ESC[escalarIncidente / vencerIncidente]
    ESC --> FCM
    FCM --> INST[Instalaciones Android]
    INST --> ACK[ACK / resolución / cancelación / presentación]
    ACK --> CALL
    INC --> AUD[(eventos de auditoría)]
    APP -. sin conexión .-> COLA[Cola local de 50 intentos]
    COLA -. al reconectar .-> INT[(intentosNoEntregados)]
```

Principios:

1. Los privilegios provienen de Custom Claims y se validan en backend y reglas.
2. `sedeId` es un identificador normalizado y obligatorio para autorización.
3. El cliente solicita operaciones; el backend completa los campos y escribe.
4. La matriz, los plazos y la retención viven solo en `configuracion/{sedeId}`.
5. Fuera de una ventana de simulacro abierta no se emite, por ninguna vía.
6. Cada instalación mantiene su token sin sobrescribir otros dispositivos.
7. Duplicación y reintentos se tratan de manera idempotente.
8. Una alerta solo se muestra como enviada si el servidor la aceptó.
9. El botón no decide su sede ni su sala, y usa una credencial individual fuera de Git.
10. Android es la única plataforma declarada funcional.
