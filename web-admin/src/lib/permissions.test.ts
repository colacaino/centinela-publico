import {canCloseIncidents, canManageWindows, canSee, homeFor, panelAccess, screensFor} from "./permissions";

const base = {sedeId: "sede_a", active: true};

describe("acceso al panel por rol", () => {
  it("permite admin, dirección y el equipo del proyecto", () => {
    expect(panelAccess({...base, role: "admin"}).allowed).toBe(true);
    expect(panelAccess({...base, role: "direccion"}).allowed).toBe(true);
    expect(panelAccess({...base, role: "docente", teamAdmin: true}).allowed).toBe(true);
  });

  it("rechaza a docentes, inspectoría, cuentas inactivas y sin sede", () => {
    expect(panelAccess({...base, role: "docente"}).allowed).toBe(false);
    expect(panelAccess({...base, role: "inspector"}).allowed).toBe(false);
    expect(panelAccess({...base, role: "admin", active: false}).allowed).toBe(false);
    expect(panelAccess({role: "admin", active: true}).allowed).toBe(false);
    expect(panelAccess(null).allowed).toBe(false);
  });

  it("muestra a cada rol solo sus pantallas", () => {
    expect(screensFor({...base, role: "admin"})).toHaveLength(9);
    expect(screensFor({...base, role: "direccion"})).toEqual(["inicio", "indicadores", "incidentes", "simulacros", "intentos"]);
    expect(screensFor({...base, role: "convivencia", teamAdmin: true})).toEqual(["inicio", "indicadores", "incidentes", "proveedor"]);
    expect(screensFor({...base, role: "admin", teamAdmin: true})).toContain("proveedor");
    expect(screensFor({...base, role: "admin"})).not.toContain("proveedor");
    expect(screensFor({...base, role: "admin", sedeId: "proveedor", teamAdmin: true})).toEqual(["proveedor"]);
    expect(homeFor({...base, role: "admin", sedeId: "proveedor", teamAdmin: true})).toBe("/proveedor/");
    expect(homeFor({...base, role: "admin"})).toBe("/inicio/");
    expect(canSee({...base, role: "direccion"}, "usuarios")).toBe(false);
    expect(canSee({...base, role: "admin"}, "auditoria")).toBe(true);
  });

  it("ADR-016: solo el admin resuelve y cancela; admin y dirección manejan ventanas", () => {
    expect(canCloseIncidents({...base, role: "admin"})).toBe(true);
    expect(canCloseIncidents({...base, role: "direccion"})).toBe(false);
    expect(canManageWindows({...base, role: "direccion"})).toBe(true);
    expect(canManageWindows({...base, role: "inspector"})).toBe(false);
  });
});
