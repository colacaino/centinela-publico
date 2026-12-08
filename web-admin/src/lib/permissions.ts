// Qué ve cada rol en el panel (Bloque F). Es solo presentación: la autorización real la
// deciden las reglas de Firestore y los callables.
export type Claims = {
  role?: string;
  sedeId?: string;
  active?: boolean;
  mustChangePassword?: boolean;
  emailVerified?: boolean;
  teamAdmin?: boolean;
  name?: string;
  email?: string;
};

export type ScreenId = "inicio" | "indicadores" | "incidentes" | "usuarios" | "sedes" | "botones" | "simulacros" | "intentos" | "auditoria" | "proveedor";

export const SCREENS: ReadonlyArray<{id: ScreenId; label: string; href: string}> = [
  {id: "inicio", label: "Inicio", href: "/inicio/"},
  {id: "indicadores", label: "Indicadores", href: "/indicadores/"},
  {id: "incidentes", label: "Incidentes", href: "/incidentes/"},
  {id: "simulacros", label: "Simulacros", href: "/simulacros/"},
  {id: "botones", label: "Botones", href: "/botones/"},
  {id: "intentos", label: "Intentos y revisión", href: "/intentos/"},
  {id: "usuarios", label: "Usuarios", href: "/usuarios/"},
  {id: "sedes", label: "Sede y salas", href: "/sedes/"},
  {id: "auditoria", label: "Auditoría", href: "/auditoria/"},
  {id: "proveedor", label: "Sedes del sistema", href: "/proveedor/"},
];

const BY_ROLE: Record<string, ScreenId[]> = {
  admin: ["inicio", "indicadores", "incidentes", "simulacros", "botones", "intentos", "usuarios", "sedes", "auditoria"],
  direccion: ["inicio", "indicadores", "incidentes", "simulacros", "intentos"],
};
// Un administrador del equipo con otro rol solo consulta lo que su rol le permite leer.
const TEAM_ADMIN_SCREENS: ScreenId[] = ["inicio", "indicadores", "incidentes"];

export type Access = {allowed: true} | {allowed: false; reason: string};

export function panelAccess(claims: Claims | null): Access {
  if (!claims || !claims.role || !claims.sedeId) {
    return {allowed: false, reason: "Tu cuenta no tiene un rol ni una sede asignados."};
  }
  if (claims.active !== true) return {allowed: false, reason: "Tu cuenta está desactivada."};
  if (claims.role === "admin" || claims.role === "direccion" || claims.teamAdmin === true) return {allowed: true};
  return {allowed: false, reason: "El panel es solo para administración, dirección y el equipo del proyecto. Usa la aplicación móvil."};
}

// La sede del proveedor no es un establecimiento: su cuenta solo administra el sistema.
export const PROVIDER_SITE = "proveedor";

export function isSystemAdmin(claims: Claims | null): boolean {
  return claims?.teamAdmin === true && claims.sedeId === PROVIDER_SITE;
}

// Pantalla de entrada después de iniciar sesión.
export function homeFor(claims: Claims | null): string {
  return isSystemAdmin(claims) ? "/proveedor/" : "/inicio/";
}

export function screensFor(claims: Claims | null): ScreenId[] {
  if (!claims || panelAccess(claims).allowed !== true) return [];
  if (isSystemAdmin(claims)) return ["proveedor"];
  const own = BY_ROLE[claims.role || ""];
  // El super admin del proveedor (teamAdmin) además registra sedes y sus administradores.
  if (own) return claims.teamAdmin ? [...own, "proveedor"] : own;
  return claims.teamAdmin ? [...TEAM_ADMIN_SCREENS, "proveedor"] : [];
}

export function canSee(claims: Claims | null, screen: ScreenId): boolean {
  return screensFor(claims).includes(screen);
}

// ADR-016: el admin resuelve y cancela con motivo; no emite, no recibe ni reconoce.
export function canCloseIncidents(claims: Claims | null): boolean {
  return claims?.role === "admin" && claims.active === true;
}

export function isAdmin(claims: Claims | null): boolean {
  return claims?.role === "admin" && claims.active === true;
}

// Ventanas: admin y dirección (CU-17).
export function canManageWindows(claims: Claims | null): boolean {
  return (claims?.role === "admin" || claims?.role === "direccion") && claims.active === true;
}
