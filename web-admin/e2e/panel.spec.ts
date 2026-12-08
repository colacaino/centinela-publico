import AxeBuilder from "@axe-core/playwright";
import {expect, test, type Page} from "@playwright/test";
import {deleteApp, initializeApp, type FirebaseApp} from "firebase/app";
import {connectAuthEmulator, getAuth, signInWithEmailAndPassword} from "firebase/auth";
import {connectFunctionsEmulator, getFunctions, httpsCallable} from "firebase/functions";
import {PASSWORD, PROJECT_ID, ROOM, USERS} from "./fixtures";

// Cliente de un teléfono simulado: emite o atiende con los mismos callables que la app.
async function asUser(name: string, email: string) {
  const app: FirebaseApp = initializeApp({apiKey: "demo-api-key", projectId: PROJECT_ID, appId: `e2e-${name}`}, `e2e-${name}-${Date.now()}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", {disableWarnings: true});
  const functions = getFunctions(app, "southamerica-east1");
  connectFunctionsEmulator(functions, "127.0.0.1", 5001);
  await signInWithEmailAndPassword(auth, email, PASSWORD);
  return {
    call: async <T>(fn: string, data: Record<string, unknown>) => (await httpsCallable(functions, fn)(data)).data as T,
    close: () => deleteApp(app),
  };
}

// Con E2E_CAPTURAS=1 guarda capturas del panel para el informe (docs/capturas/panel).
async function capture(page: Page, name: string) {
  if (!process.env.E2E_CAPTURAS) return;
  await page.waitForTimeout(400);
  await page.screenshot({path: `../docs/capturas/panel/${name}.png`, fullPage: true});
}

// WCAG 2.2 AA: revisión automática con axe. No reemplaza la revisión manual con teclado
// y lector de pantalla, pero detecta contraste, etiquetas y roles faltantes.
async function expectAccessible(page: Page, label: string) {
  const result = await new AxeBuilder({page}).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const serious = result.violations.filter((item) => ["serious", "critical"].includes(item.impact || ""));
  expect(serious.map((item) => `${label}: ${item.id} (${item.nodes.length})`)).toEqual([]);
}

test("HU-11: login, abrir ventana, ver una alerta llegar y resolverla", async ({page}) => {
  // Cualquier bloqueo de la CSP de Hosting haría fallar la prueba.
  const cspViolations: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /Content Security Policy/i.test(message.text())) cspViolations.push(message.text());
  });
  await page.goto("/login/");
  await expect(page.getByRole("button", {name: "Ingresar"})).toBeVisible();
  await expectAccessible(page, "login");
  await page.getByLabel("Correo institucional").fill(USERS.admin.email);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", {name: "Ingresar"}).click();
  await expect(page.getByRole("heading", {level: 1, name: "Inicio"})).toBeVisible();
  await expect(page.getByText(/No hay simulacro abierto/)).toBeVisible();
  await expectAccessible(page, "inicio");

  // SP2.4: la dirección o el admin abren la ventana desde el panel.
  await page.getByRole("link", {name: "Simulacros"}).first().click();
  await page.getByLabel("Descripción").first().fill("Simulacro E2E");
  await page.getByRole("button", {name: "Abrir ventana"}).click();
  await expect(page.getByText("Ventana abierta. Ya se puede emitir en modo simulacro.")).toBeVisible();

  await page.getByRole("link", {name: "Inicio"}).first().click();
  await expect(page.getByRole("status").filter({hasText: /Simulacro autorizado hasta las/}).filter({hasText: "Simulacro E2E"})).toBeVisible();
  await expect(page.getByText("No hay alertas activas.")).toBeVisible();

  // Un docente emite desde su teléfono: la alerta aparece sola en el panel.
  const docente = await asUser("docente", USERS.docente.email);
  const created = await docente.call<{incidentId: string}>("crearIncidenteV2", {
    nivel: "2", salaId: ROOM.id, idempotencyKey: `e2e-panel-${Date.now()}`,
  });
  const card = page.getByRole("listitem").filter({hasText: ROOM.nombre});
  await expect(card).toBeVisible();
  await expect(card.getByText(/Urgente \(nivel 2\)/)).toBeVisible();
  await expect(card.getByText("Nadie aún")).toBeVisible();
  await expectAccessible(page, "inicio con alerta");
  await capture(page, "inicio-alerta");

  // Inspectoría la atiende desde su teléfono.
  const inspector = await asUser("inspector", USERS.inspector.email);
  await inspector.call("reconocerIncidenteV2", {incidentId: created.incidentId});
  await expect(card.getByText(/Inspector E2E/)).toBeVisible();
  await expect(card.getByText("Atendida")).toBeVisible();

  // ADR-016: el admin la resuelve con motivo desde el panel.
  await card.getByRole("button", {name: "Resolver"}).click();
  const dialog = page.getByRole("dialog", {name: "Resolver alerta"});
  await dialog.getByLabel(/Motivo/).fill("Atendida en sala durante el simulacro");
  await dialog.getByRole("button", {name: "Resolver"}).click();
  await expect(page.getByText("Alerta resuelta.")).toBeVisible();
  await expect(page.getByText("No hay alertas activas.")).toBeVisible();

  // La línea de tiempo del incidente conserva toda la secuencia (base de HU-08).
  await page.goto(`/incidentes/?id=${created.incidentId}`);
  await expect(page.getByText("Alerta creada")).toBeVisible();
  await expect(page.getByText(/^Atendida$/).first()).toBeVisible();
  await expect(page.getByRole("listitem").filter({hasText: "Resuelta"}).getByText(/«Atendida en sala durante el simulacro»/)).toBeVisible();
  await expect(page.getByText(/Motivo de resolución/)).toBeVisible();
  // ADR-036: el trigger clasifica la alerta con el texto de cierre; sin clave, por reglas.
  await expect(page.getByText(/Clasificada por palabras clave/)).toBeVisible({timeout: 20_000});
  await expectAccessible(page, "detalle");
  await capture(page, "detalle");

  // HU-15: al cerrar el simulacro queda su informe (sin clave de IA, el automático).
  await page.getByRole("link", {name: "Simulacros"}).first().click();
  await page.getByRole("button", {name: "Cerrar ventana ahora"}).click();
  await expect(page.getByText("Ventana cerrada. La emisión quedó bloqueada.")).toBeVisible();
  await page.getByRole("link", {name: /Ver informe/}).first().click();
  await expect(page.getByRole("heading", {level: 1, name: "Informe del simulacro"})).toBeVisible();
  await expect(page.getByText(/Informe automático: reglas fijas/)).toBeVisible();
  await expect(page.getByText(/se enviaron 1 alerta/)).toBeVisible();
  await expectAccessible(page, "informe");
  await capture(page, "informe");

  // ADR-036: con los simulacros anteriores se propone el siguiente y se rellena el plan.
  await page.getByRole("link", {name: "Simulacros"}).first().click();
  await page.getByRole("button", {name: "Proponer el próximo simulacro"}).click();
  await expect(page.getByText(/Propuesta automática por reglas/)).toBeVisible({timeout: 20_000});
  await expect(page.getByLabel("Escenario")).not.toHaveValue("");
  await expectAccessible(page, "propuesta");
  await capture(page, "propuesta");

  // Las demás pantallas cargan sin errores de accesibilidad graves.
  for (const [link, heading] of [
    ["Indicadores", "Indicadores"], ["Simulacros", "Simulacros"], ["Botones", "Botones físicos"], ["Intentos y revisión", "Intentos y revisión"],
    ["Usuarios", "Usuarios"], ["Sede y salas", "Sede y salas"], ["Auditoría", "Auditoría administrativa"],
  ]) {
    await page.getByRole("link", {name: link}).first().click();
    await expect(page.getByRole("heading", {level: 1, name: heading})).toBeVisible();
    await expect(page.getByRole("status").filter({hasText: /Cargando|Calculando/})).toHaveCount(0);
    await expectAccessible(page, heading);
    await capture(page, link.toLowerCase().replace(/[^a-z]+/g, "-"));
  }

  expect(cspViolations).toEqual([]);
  await docente.close();
  await inspector.close();
});

test("HU-11: un rol sin acceso al panel recibe un aviso y puede cerrar sesión", async ({page}) => {
  await page.goto("/login/");
  await page.getByLabel("Correo institucional").fill(USERS.docente.email);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", {name: "Ingresar"}).click();
  // El docente no tiene acceso al panel: se le indica usar la app.
  await expect(page.getByRole("heading", {name: "Sin acceso al panel"})).toBeVisible();
  await page.getByRole("button", {name: "Cerrar sesión"}).click();
  await expect(page.getByRole("button", {name: "Ingresar"})).toBeVisible();
});

test("Parte 5: la portada y el aviso de privacidad son públicos y accesibles", async ({page}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", {level: 1, name: "Pide apoyo sin salir de la sala."})).toBeVisible();
  await expect(page.getByRole("link", {name: "Descargar para Android"})).toHaveAttribute("href", "/descargas/centinela.apk");
  await expectAccessible(page, "portada");
  await capture(page, "portada");
  await page.getByRole("link", {name: "Privacidad"}).first().click();
  await expect(page.getByRole("heading", {level: 1, name: "Aviso de privacidad"})).toBeVisible();
  await expect(page.getByRole("heading", {name: "Tus derechos"})).toBeVisible();
  await expectAccessible(page, "privacidad");
  await capture(page, "privacidad");
  await page.getByRole("link", {name: "Ingresar al panel"}).click();
  await expect(page.getByRole("button", {name: "Ingresar"})).toBeVisible();
});
