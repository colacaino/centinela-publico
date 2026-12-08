# Panel web de CENTINELA

Next.js (App Router) con TypeScript, exportado como sitio estático a Firebase Hosting. Usa el
SDK web de Firebase: Auth, Firestore **en solo lectura según las reglas**, y los callables del
backend para todo cambio. El panel no decide permisos: si una pantalla se muestra por error,
las reglas y los callables rechazan igual.

## Quién lo usa

| Rol | Pantallas |
|---|---|
| Administración (`admin`) | Todas: Inicio, Incidentes, Simulacros, Botones, Intentos y revisión, Usuarios, Sede y salas, Auditoría |
| Dirección (`direccion`) | Inicio, Incidentes, Simulacros e Intentos (si es contraparte) |
| Equipo del proyecto (`teamAdmin`) | Lo que permita su rol; si no es admin ni dirección, Inicio e Incidentes |
| Docente, inspectoría, convivencia | Sin acceso: usan la app móvil |

Una cuenta con clave temporal debe cambiarla antes de entrar (HU-21). El admin resuelve y
cancela alertas con motivo, pero no emite, no recibe ni reconoce (ADR-016).

## Desarrollo local con emuladores

Requiere Node 22 y Java 21 (para los emuladores).

```bash
npm ci                         # en web-admin/
npm ci --prefix ../functions   # el emulador de funciones las necesita
npm run test:e2e:emuladores    # levanta los emuladores y corre la prueba de punta a punta
```

Para usarlo a mano: en la raíz, `npx firebase-tools emulators:start --project demo-centinela
--only auth,firestore,functions,tasks`, y en otra terminal `npm run dev:emuladores`. Las
cuentas se crean en la interfaz del emulador (puerto 4000) con los claims `role`, `sedeId`,
`active` y `mustChangePassword`. El proyecto `demo-centinela` nunca toca servicios reales.

## Configuración para staging

1. Registrar una app web en `centinela-staging` (Firebase Console → Configuración del proyecto).
2. Copiar `.env.example` como `.env.local` y completar `NEXT_PUBLIC_FIREBASE_*`. Ese archivo
   está ignorado por Git. La configuración no es secreta, pero la clave de API debe quedar
   restringida por dominio en la consola.
3. `npm run build` genera `out/`. Hosting sirve esa carpeta (`firebase.json`).
4. Desplegar solo con autorización y solo a staging:
   `npx firebase-tools deploy --project centinela-staging --only hosting`.

El panel se niega a iniciar con el proyecto `centinela-96d6f` (producción).

## Pruebas

| Comando | Qué prueba |
|---|---|
| `npm run lint` y `npm run typecheck` | Estilo y tipos |
| `npm test` | Vitest: permisos por rol, formatos de Chile, validaciones iguales al backend, insignias, estados de carga y error, y el diálogo de motivo |
| `npm run test:e2e:emuladores` | Playwright contra el export estático real: login, abrir ventana, ver llegar una alerta emitida por un docente, ver el ACK de inspectoría y resolverla con motivo. Revisa accesibilidad con axe (WCAG 2.2 AA) en todas las pantallas y falla si la CSP de Hosting bloquea algo. |

## Diseño y accesibilidad

- Paleta: negro `#121418`, blanco `#F5F4F0` y rojo de marca `#C8102E`. El nivel siempre se
  muestra con texto («Nivel 2 · Urgente»), además del color.
- Foco visible, enlace para saltar al contenido, etiquetas en todos los campos, diálogos con
  foco atrapado y cierre con Escape, y avisos con `role="status"` o `role="alert"`.
- Cada pantalla muestra carga, vacío y error.
- Fechas en hora de Santiago y textos en español de Chile.
- La revisión automática no reemplaza una revisión manual con teclado y lector de pantalla,
  pendiente antes del piloto.

## Limitación conocida

El export estático de Next.js inyecta scripts en línea, por lo que la CSP necesita
`script-src 'unsafe-inline'`. Se compensa con `frame-ancestors 'none'`, `object-src 'none'`,
`base-uri 'none'` y `connect-src` limitado a los dominios de Google (ADR-029).
