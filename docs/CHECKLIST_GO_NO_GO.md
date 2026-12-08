# Checklist go/no-go del piloto (G-piloto)

Criterios de la sección 8.6 del Informe 1, revisados al cierre del Sprint 3 (fin de S16,
06/12/2026). Estado al **06/11/2026**. Se completa con evidencia, no con intención.

✅ cumplido con evidencia · 🟡 parcial: falta una parte, indicada · ❌ pendiente

## Condiciones mínimas para autorizar el piloto

| # | Criterio | Estado | Evidencia o lo que falta |
|---|---|---|---|
| 1 | Autorización institucional y responsable designado | ❌ | Riesgo R-01: sin autorización escrita del liceo. La señal de alerta vence el 08/11/2026; si no llega, se activa el plan B (Informe 2, Tabla 78). |
| 2 | Problema, flujo y requisitos validados | 🟡 | G2 aprobada con el Informe 2; G1 condicionada a validarse con la contraparte durante F1. |
| 3 | Datos ficticios y ambiente separado | 🟡 | Todo corre en `centinela-staging` con datos ficticios (`seed_staging.js`); producción no se usa. Falta confirmar el despliegue en staging. |
| 4 | Matriz de roles, sedes y niveles aprobada | 🟡 | La matriz es configurable en el panel y validada por el backend. Falta la aprobación de la contraparte. |
| 5 | Pruebas críticas sin defectos abiertos | 🟡 | Automatizadas en verde: 239 en emuladores, 13 unitarias del backend, 19 del panel, 2 de punta a punta y la de Cloud Tasks. Faltan todas las pruebas físicas ([PRUEBAS_FISICAS.md](PRUEBAS_FISICAS.md)). |
| 6 | Al menos dos teléfonos de la matriz disponibles | ❌ | Por confirmar con el equipo. |
| 7 | Canal alternativo operativo | ❌ | Lo define el liceo (protocolo vigente). La app y el botón lo indican al fallar. |
| 8 | Capacitación y protocolo de detención | ❌ | Fase F2 (S16). Falta la guía rápida y la sesión. |
| 9 | Presupuesto, responsables y soporte definidos | 🟡 | KPI-10 en USD 10; falta crear la alerta de presupuesto en la consola. SLA-03 define el soporte. |
| 10 | Revisión de privacidad y simulacro explícitamente comunicado | 🟡 | Todas las alertas llevan `simulacro: true`, «SIMULACRO» en el aviso y se emiten solo en ventana. Falta el consentimiento firmado y la comunicación del liceo. |

## Condiciones de no avance

Basta una para no avanzar.

| Condición | Estado | Evidencia |
|---|---|---|
| Intento de usar producción o datos personales sin autorización | ✅ | `assert_staging_project.ps1` bloquea otro proyecto; el panel se niega a iniciar con `centinela-96d6f`; el seed solo crea datos ficticios. |
| Acceso entre sedes o roles no autorizados | ✅ | KPI-05: casos negativos de reglas y backend en verde (`rules.test.js`, `backend*.test.js`). |
| Doble primer reconocimiento | ✅ | KPI-06: 200 ACK concurrentes con tres responsables, un solo ganador. |
| Cuenta inactiva capaz de operar | ✅ | Pruebas de cuentas inactivas y de clave temporal (CP-17) en reglas y callables. |
| Alertas no presentadas sin mitigación en los teléfonos objetivo | ❌ | Requiere la prueba física CP-11 y KPI-04 en los teléfonos del piloto. |
| Secretos expuestos | 🟡 | Un secreto por botón, mostrado una vez y destruible (HU-17); `config.h` y `.env.local` ignorados. Falta restringir en la consola la clave de API que quedó en el historial de Git. |
| Participantes confundidos respecto del simulacro | 🟡 | Marca de simulacro en la app, el aviso y el panel. Falta la comunicación del liceo y la capacitación. |
| Ausencia de canal alternativo o responsable institucional | ❌ | Depende de la autorización (criterio 1). |
| Una sola pulsación genera más de una alerta | 🟡 | KPI-14: 50 casos en emuladores con reintentos, pulsaciones y replay, siempre una alerta. Falta la prueba física con el botón. |
| El sistema muestra como enviada una alerta no aceptada | 🟡 | KPI-12: 35 casos de falla del botón sin respuesta 2xx; el firmware solo muestra verde con 2xx; la app ya lo cumplía. Falta la prueba física. |
| Un intento fallido no queda registrado | 🟡 | HU-33 en la app y en el botón (NVS, máx. 50, con desborde) probado en emuladores. Falta la prueba física sin Wi-Fi. |

## Decisión

**No go** a la fecha: faltan la autorización institucional, las pruebas físicas y la
capacitación. Se revisa de nuevo al cierre de S16.
