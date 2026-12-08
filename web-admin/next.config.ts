import type {NextConfig} from "next";

// Export estático para Firebase Hosting: no hay servidor Node en producción. Toda la
// autorización la deciden las reglas de Firestore y los callables, nunca el panel.
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  reactStrictMode: true,
  poweredByHeader: false,
  images: {unoptimized: true},
  // Solo para `next dev` con los emuladores en 127.0.0.1.
  allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
