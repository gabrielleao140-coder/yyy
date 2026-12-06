import { describe, expect, it } from "vitest";
import { PENALTY, comboMultiplier, deliveryPoints, starsFor } from "./scoring";

describe("pontuação", () => {
  it("combo sobe 0.25x por entrega seguida e trava em 2x", () => {
    expect(comboMultiplier(1)).toBe(1);
    expect(comboMultiplier(2)).toBe(1.25);
    expect(comboMultiplier(5)).toBe(2);
    expect(comboMultiplier(9)).toBe(2);
  });

  it("entrega = (valor do produto + gorjeta por tempo restante) × combo", () => {
    // Rádio vale 30, metade do tempo restante → gorjeta 5, sem combo.
    expect(
      deliveryPoints({ product: "radio", timeLeft: 40, total: 80, vip: false, streak: 1 }),
    ).toBe(35);
    // Lanterna 20 + gorjeta 10 com combo 3 (1.5x) = 45.
    expect(
      deliveryPoints({ product: "lanterna", timeLeft: 80, total: 80, vip: false, streak: 3 }),
    ).toBe(45);
  });

  it("pedido VIP vale 1.5x o valor base", () => {
    expect(
      deliveryPoints({ product: "controle", timeLeft: 0, total: 42, vip: true, streak: 1 }),
    ).toBe(30);
  });

  it("penalidades: atraso 10, entrega errada 5, desperdício 5", () => {
    expect(PENALTY).toEqual({ expired: 10, wrong: 5, waste: 5 });
  });

  it("estrelas de 0 a 3 pelos limites da fase", () => {
    const th: [number, number, number] = [60, 160, 280];
    expect(starsFor(59, th)).toBe(0);
    expect(starsFor(60, th)).toBe(1);
    expect(starsFor(200, th)).toBe(2);
    expect(starsFor(280, th)).toBe(3);
  });
});
