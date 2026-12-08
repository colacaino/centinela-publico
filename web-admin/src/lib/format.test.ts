import {formatDateTime, formatElapsed, LEVEL_LABELS, STATE_LABELS, toMillis} from "./format";

describe("formatos en español de Chile", () => {
  it("los niveles expresan urgencia, igual que el backend", () => {
    expect(LEVEL_LABELS).toEqual({"1": "Apoyo", "2": "Urgente", "3": "Crítico"});
    expect(STATE_LABELS.ACKNOWLEDGED).toBe("Atendida");
    expect(STATE_LABELS.EXPIRED).toBe("Vencida");
  });

  it("muestra el tiempo transcurrido de forma legible", () => {
    expect(formatElapsed(0, 45_000)).toBe("45 s");
    expect(formatElapsed(0, 125_000)).toBe("2 min 05 s");
    expect(formatElapsed(0, 3_780_000)).toBe("1 h 03 min");
    expect(formatElapsed(null, 1000)).toBe("—");
    expect(formatElapsed(5000, 1000)).toBe("0 s");
  });

  it("formatea fechas en la hora de Santiago", () => {
    // 15/11/2026 15:00 UTC = 12:00 en Chile (horario de verano, UTC-3).
    expect(formatDateTime(Date.UTC(2026, 10, 15, 15, 0, 0))).toContain("12:00:00");
    expect(formatDateTime(null)).toBe("—");
    expect(toMillis({toMillis: () => 42})).toBe(42);
  });
});
