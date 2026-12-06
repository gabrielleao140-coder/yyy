import { describe, expect, it } from "vitest";
import { LEVEL_1 } from "./level1";

describe("Fase 1-1 · turno de 5 minutos", () => {
  it("o turno dura 5 minutos", () => {
    expect(LEVEL_1.duration).toBe(300);
  });

  it("não tem quedas de energia programadas por tempo", () => {
    expect(LEVEL_1.outages).toHaveLength(0);
  });

  it("metas de estrelas sobem em ordem", () => {
    const [a, b, c] = LEVEL_1.stars;
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
  });
});
