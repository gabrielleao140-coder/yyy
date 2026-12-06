import { describe, expect, it } from "vitest";
import {
  CLEANING_COINS,
  CLEANING_DURATION,
  cleaningHint,
  nearbyOil,
  stepCleaning,
} from "./cleaning";
import { createGame } from "./game";
import { LEVEL_1 } from "./level1";
import { EMPTY_INPUT, type OilSpill } from "./types";

describe("limpeza de óleo", () => {
  it("limpa poça ao lado do jogador em 1,5 s, remove a poça e concede +5 coins", () => {
    const g = createGame(LEVEL_1, 1);
    g.phase = "playing";
    const p = g.players[0]!;
    g.oil.push({ x: p.pos.x + 0.6, z: p.pos.z, t: 30 });

    expect(stepCleaning(g, p, { ...EMPTY_INPUT, interactPressed: true }, 0.5)).toBe(true);
    expect(p.cleaning).not.toBeNull();
    expect(g.oil[0]?.cleaner).toBe(p.id);
    expect(g.oil[0]?.cleanProgress).toBeCloseTo(0.5 / CLEANING_DURATION);

    expect(stepCleaning(g, p, EMPTY_INPUT, 0.5)).toBe(true);
    expect(g.oil).toHaveLength(1);
    expect(g.extra.coins).toBe(0);

    expect(stepCleaning(g, p, EMPTY_INPUT, 0.5)).toBe(true);
    expect(g.oil).toHaveLength(0);
    expect(p.cleaning).toBeNull();
    expect(g.extra.coins).toBe(CLEANING_COINS);
    expect(g.score).toBe(CLEANING_COINS);
  });

  it("mover cancela a limpeza, libera a poça e zera cleanProgress", () => {
    const g = createGame(LEVEL_1, 1);
    g.phase = "playing";
    const p = g.players[0]!;
    g.oil.push({ x: p.pos.x, z: p.pos.z, t: 30 });

    stepCleaning(g, p, { ...EMPTY_INPUT, interactPressed: true }, 0.5);
    expect(g.oil[0]?.cleanProgress).toBeGreaterThan(0);

    expect(stepCleaning(g, p, { ...EMPTY_INPUT, moveX: 1 }, 0.05)).toBe(false);
    expect(p.cleaning).toBeNull();
    expect(g.oil).toHaveLength(1);
    expect(g.oil[0]?.cleaner).toBeUndefined();
    expect(g.oil[0]?.cleanProgress).toBe(0);
    expect(g.extra.coins).toBe(0);
  });

  it("dois jogadores não limpam a mesma poça ao mesmo tempo", () => {
    const g = createGame(LEVEL_1, 2);
    g.phase = "playing";
    const a = g.players[0]!;
    const b = g.players[1]!;
    b.pos = { ...a.pos };
    g.oil.push({ x: a.pos.x, z: a.pos.z, t: 30 });

    expect(stepCleaning(g, a, { ...EMPTY_INPUT, contextPressed: true }, 0.2)).toBe(true);
    expect(stepCleaning(g, b, { ...EMPTY_INPUT, contextPressed: true }, 0.2)).toBe(false);
    expect(g.oil[0]?.cleaner).toBe(a.id);
    expect(b.cleaning).toBeUndefined();
  });

  it("não cancela na frame inicial quando contextPressed vem com pick (Enter) ou interactPressed (Y)", () => {
    const g = createGame(LEVEL_1, 2);
    g.phase = "playing";
    const p2 = g.players[1]!;
    g.oil.push({ x: p2.pos.x, z: p2.pos.z, t: 30 });

    // Caso do Enter (Jogador 2 / solo): contextPressed e pick=true na mesma frame
    expect(stepCleaning(g, p2, { ...EMPTY_INPUT, contextPressed: true, pick: true }, 0.5)).toBe(
      true,
    );
    expect(p2.cleaning).not.toBeNull();
    expect(g.oil[0]?.cleaner).toBe(p2.id);

    // Continua e conclui nos frames seguintes
    stepCleaning(g, p2, EMPTY_INPUT, 0.5);
    stepCleaning(g, p2, EMPTY_INPUT, 0.5);
    expect(g.oil).toHaveLength(0);
    expect(g.extra.coins).toBe(CLEANING_COINS);

    // Caso do Y no controle: interactPressed na mesma frame, e pick no frame seguinte cancela
    const p1 = g.players[0]!;
    g.oil.push({ x: p1.pos.x, z: p1.pos.z, t: 30 });
    expect(stepCleaning(g, p1, { ...EMPTY_INPUT, interactPressed: true }, 0.4)).toBe(true);
    expect(p1.cleaning).not.toBeNull();
    expect(stepCleaning(g, p1, { ...EMPTY_INPUT, pick: true }, 0.05)).toBe(false);
    expect(p1.cleaning).toBeNull();
  });

  it("escolhe a poça mais próxima quando há mais de uma no raio", () => {
    const g = createGame(LEVEL_1, 1);
    g.phase = "playing";
    const p = g.players[0]!;
    const far: OilSpill = { x: p.pos.x + 1.2, z: p.pos.z, t: 30 };
    const near: OilSpill = { x: p.pos.x + 0.3, z: p.pos.z, t: 30 };
    g.oil.push(far, near);

    expect(nearbyOil(g, p)).toBe(near);
    stepCleaning(g, p, { ...EMPTY_INPUT, contextPressed: true }, 0.1);
    expect(p.cleaning?.x).toBe(near.x);
    expect(near.cleaner).toBe(p.id);
    expect(far.cleaner).toBeUndefined();
  });

  it("exibe a dica '[tecla] Limpar óleo' somente durante phase === 'playing'", () => {
    const g = createGame(LEVEL_1, 2);
    const p1 = g.players[0]!;
    const p2 = g.players[1]!;
    g.oil.push({ x: p1.pos.x, z: p1.pos.z, t: 30 }, { x: p2.pos.x, z: p2.pos.z, t: 30 });

    g.phase = "countdown";
    expect(cleaningHint(g, p1)).toBeNull();
    expect(cleaningHint(g, p2)).toBeNull();

    g.phase = "playing";
    expect(cleaningHint(g, p1)).toBe("[E] Limpar óleo");
    expect(cleaningHint(g, p2)).toBe("[ENTER] Limpar óleo");

    g.phase = "ended";
    expect(cleaningHint(g, p1)).toBeNull();
  });
});
