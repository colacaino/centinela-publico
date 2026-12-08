# Revisión de dependencias

Última revisión: 04/11/2026, con `npm audit` en `functions/`.

- **Producción (`npm run audit:prod`):** 0 vulnerabilidades, después de `npm audit fix`
  sin cambios mayores.
- **Desarrollo:** 5 de severidad alta, no se despliegan a producción.

| Paquete | Severidad | Corrección que ofrece npm | Decisión |
|---|---|---|---|
| `firebase` (directo) | Alta | Bajar a 9.14.0, cambio mayor | Requiere revisión: es un retroceso de versión |
| `@firebase/rules-unit-testing` (directo) | Alta | Bajar a 2.0.7, cambio mayor | Requiere revisión: es un retroceso de versión |
| `@firebase/firestore`, `@firebase/firestore-compat`, `@grpc/grpc-js` | Alta | A través de `firebase` | Igual que `firebase` |

Solo se usan en pruebas con emuladores. No aplicar `npm audit fix --force`: volver a
revisar cuando Firebase publique versiones corregidas. CI revisa producción en cada
ejecución.
