import type {Metadata, Viewport} from "next";
import type {ReactNode} from "react";
import {SessionProvider} from "@/lib/session";
import "./globals.css";

export const metadata: Metadata = {
  title: {default: "Centinela", template: "%s | Centinela"},
  description: "Panel de administración de CENTINELA: alertas silenciosas para establecimientos educacionales.",
  robots: {index: false, follow: false},
};

export const viewport: Viewport = {width: "device-width", initialScale: 1, themeColor: "#1e2a3a"};

export default function RootLayout({children}: {children: ReactNode}) {
  return (
    <html lang="es-CL">
      <body>
        <SessionProvider>{children}</SessionProvider>
      </body>
    </html>
  );
}
