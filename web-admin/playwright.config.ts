import {defineConfig, devices} from "@playwright/test";

// Puerto propio: nunca debe reutilizar un `npm run dev` en el 3000, que apunta al proyecto real.
const PORT = Number(process.env.E2E_PORT || 3100);

// La prueba corre solo contra los emuladores (proyecto demo-centinela). Se lanza con
// `npm run test:e2e:emuladores`, que levanta Auth, Firestore, Functions y Cloud Tasks.
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: {timeout: 20_000},
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", {open: "never"}]] : "list",
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: "es-CL",
    timezoneId: "America/Santiago",
    trace: "retain-on-failure",
  },
  projects: [{name: "chromium", use: {...devices["Desktop Chrome"]}}],
  webServer: {
    // Export estático real compilado para emuladores, como el que se despliega en Hosting.
    command: `npm run build:emuladores && cross-env PORT=${PORT} npm run serve:out`,
    url: `http://127.0.0.1:${PORT}/login/`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
