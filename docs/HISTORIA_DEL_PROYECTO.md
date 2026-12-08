# Historia del proyecto

El código fechado en agosto de 2026 (commits hasta `42cb541`) es el **prototipo
exploratorio** de CENTINELA, anterior a la formulación del proyecto de título. Sirvió
para estudiar la factibilidad técnica de Firebase, FCM y la alerta a pantalla completa,
y no corresponde a los Sprints de los Informes 1 y 2.

Con los informes cambió el diseño: botón físico fijo y enchufado, tres niveles por
urgencia, escalamiento a 90 s, vencimiento a 5 min y emisión solo en ventanas de
simulacro. El diagnóstico de esa diferencia se documentó en un informe interno.

El prototipo se reutiliza como base técnica: identidad con claims, creación idempotente,
ACK first-wins y aislamiento por sede. El historial de Git no se reescribe y sus fechas
quedan tal como ocurrieron. Desde el diagnóstico del 04/11/2026, cada commit corresponde
al Sprint real en que se hizo y se integra a `develop` desde ramas `feature/`.
