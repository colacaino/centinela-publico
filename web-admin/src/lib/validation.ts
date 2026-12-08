// Validaciones del formulario, iguales a las del backend (config.js y users.js). El backend
// vuelve a validar todo: esto solo evita viajes inútiles y explica el error a tiempo.
import {RECEIVER_ROLES} from "./format";

export type Matrix = Record<"1" | "2" | "3", string[]>;

export function matrixErrors(matrix: Matrix): string[] {
  const errors: string[] = [];
  for (const level of ["1", "2", "3"] as const) {
    const roles = matrix[level] || [];
    if (!roles.length) errors.push(`El nivel ${level} debe tener al menos un rol receptor.`);
    if (roles.some((role) => !RECEIVER_ROLES.includes(role))) errors.push(`El nivel ${level} tiene un rol que no recibe alertas.`);
  }
  return errors;
}

export function periodErrors(escalamientoSeg: number, vencimientoSeg: number): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(escalamientoSeg) || escalamientoSeg < 30 || escalamientoSeg > 600) {
    errors.push("El escalamiento debe estar entre 30 y 600 segundos.");
  }
  if (!Number.isInteger(vencimientoSeg) || vencimientoSeg < 60 || vencimientoSeg > 3600) {
    errors.push("El vencimiento debe estar entre 60 y 3.600 segundos.");
  }
  if (vencimientoSeg <= escalamientoSeg) errors.push("El vencimiento debe ser mayor que el escalamiento.");
  return errors;
}

export function retentionErrors(days: number): string[] {
  return Number.isInteger(days) && days >= 1 && days <= 3650 ? [] : ["La retención debe estar entre 1 y 3.650 días."];
}

export function passwordErrors(value: string): string[] {
  if (value.length < 12 || value.length > 128 || !/[a-z]/.test(value) || !/[A-Z]/.test(value) || !/[0-9]/.test(value)) {
    return ["La contraseña debe tener entre 12 y 128 caracteres, con mayúscula, minúscula y número."];
  }
  return [];
}

export function reasonErrors(value: string): string[] {
  const trimmed = value.trim();
  if (trimmed.length < 3) return ["Escribe un motivo de al menos 3 caracteres."];
  if (trimmed.length > 240) return ["El motivo no puede superar los 240 caracteres."];
  return [];
}

// Clave temporal aleatoria y legible para entregar al usuario.
export function temporaryPassword(random: (size: number) => Uint8Array = (size) => crypto.getRandomValues(new Uint8Array(size))): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const all = upper + lower + digits;
  const bytes = random(16);
  const chars = [upper[bytes[0] % upper.length], lower[bytes[1] % lower.length], digits[bytes[2] % digits.length]];
  for (let index = 3; index < 14; index += 1) chars.push(all[bytes[index] % all.length]);
  return chars.join("");
}
