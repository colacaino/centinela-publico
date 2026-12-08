describe("destino Firebase del panel", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each(["centinela-inacap", "centinela-staging", "centinela-96d6f", "otro"])(
    "solo permite el proyecto autorizado: %s", async (project) => {
      vi.resetModules();
      vi.stubEnv("NEXT_PUBLIC_USE_EMULATORS", "false");
      vi.stubEnv("NEXT_PUBLIC_FIREBASE_API_KEY", "test-key");
      vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", project);
      vi.stubEnv("NEXT_PUBLIC_FIREBASE_APP_ID", "test-app");
      const {firebaseConfigured} = await import("./firebase");
      expect(firebaseConfigured()).toBe(project === "centinela-inacap");
    },
  );
});
