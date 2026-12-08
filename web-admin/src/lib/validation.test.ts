import {matrixErrors, passwordErrors, periodErrors, reasonErrors, retentionErrors, temporaryPassword} from "./validation";

describe("validaciones iguales a las del backend", () => {
  it("la matriz exige al menos un receptor válido por nivel", () => {
    expect(matrixErrors({"1": ["inspector"], "2": ["inspector", "convivencia"], "3": ["direccion"]})).toEqual([]);
    expect(matrixErrors({"1": [], "2": ["inspector"], "3": ["direccion"]})).toHaveLength(1);
    expect(matrixErrors({"1": ["docente"], "2": ["inspector"], "3": ["admin"]})).toHaveLength(2);
  });

  it("los plazos respetan los rangos y el vencimiento va después del escalamiento", () => {
    expect(periodErrors(90, 300)).toEqual([]);
    expect(periodErrors(20, 300)).toHaveLength(1);
    expect(periodErrors(300, 300)).toHaveLength(1);
    expect(periodErrors(90, 5000)).toHaveLength(1);
    expect(retentionErrors(90)).toEqual([]);
    expect(retentionErrors(0)).toHaveLength(1);
  });

  it("la clave temporal generada cumple la política", () => {
    for (let index = 0; index < 50; index += 1) expect(passwordErrors(temporaryPassword())).toEqual([]);
    expect(passwordErrors("corta")).toHaveLength(1);
    expect(passwordErrors("sinmayusculas123")).toHaveLength(1);
  });

  it("el motivo es obligatorio y acotado", () => {
    expect(reasonErrors("  ")).toHaveLength(1);
    expect(reasonErrors("ok")).toHaveLength(1);
    expect(reasonErrors("Falsa alarma del simulacro")).toEqual([]);
    expect(reasonErrors("x".repeat(241))).toHaveLength(1);
  });
});
