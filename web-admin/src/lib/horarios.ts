// Horarios de simulacro (colección horariosSimulacro). Días ISO: 1 = lunes … 7 = domingo.
export type Horario = {
  sedeId: string;
  descripcion: string;
  dias: number[];
  desde: string;
  hasta: string;
  vigenteDesde: string;
  vigenteHasta: string | null;
  estado: "ACTIVO" | "PAUSADO";
};

export const DIAS = [
  {n: 1, corto: "L", nombre: "Lunes"},
  {n: 2, corto: "M", nombre: "Martes"},
  {n: 3, corto: "X", nombre: "Miércoles"},
  {n: 4, corto: "J", nombre: "Jueves"},
  {n: 5, corto: "V", nombre: "Viernes"},
  {n: 6, corto: "S", nombre: "Sábado"},
  {n: 7, corto: "D", nombre: "Domingo"},
];

// «Lunes a viernes», «Todos los días», «Lunes, miércoles y viernes».
export function describirDias(dias: number[]): string {
  const ordenados = [...new Set(dias)].sort((a, b) => a - b);
  if (ordenados.length === 7) return "Todos los días";
  if (ordenados.join() === "1,2,3,4,5") return "Lunes a viernes";
  if (ordenados.join() === "6,7") return "Fines de semana";
  const nombres = ordenados.map((d) => DIAS[d - 1]?.nombre.toLowerCase() || String(d));
  const texto = nombres.length > 1 ? `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}` : nombres[0] || "";
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}
