import { describe, expect, it } from "vitest";
import { contractTarget } from "../missions";
import { T } from "./constants";
import {
  blackoutEveryFor,
  difficultyFor,
  difficultySummary,
  epiPenaltyFor,
  maxOrdersFor,
  oilTimingFor,
  orderDeadlineFor,
  orderIntervalFor,
  pressLimitsFor,
  spawnIntervalFor,
} from "./difficulty";
import { evolutionSummary, infraction } from "./evolution";
import { createGame, makeItem, place, starsOf, step, tileAt } from "./game";
import { LEVEL_1, level1StarsFor } from "./level1";
import { LEVEL_2 } from "./level2";
import { PENALTY, deliveryPoints, penaltiesFor, scaleThresholds } from "./scoring";
import { EMPTY_INPUT } from "./types";

function runSeconds(g: ReturnType<typeof createGame>, seconds: number) {
  const inputs = g.players.map(() => EMPTY_INPUT);
  const dt = 1 / 20;
  for (let elapsed = 0; elapsed < seconds; elapsed += dt) {
    step(g, dt, inputs);
  }
}

describe("dificuldade por número de jogadores", () => {
  it("usa 2 jogadores como referência 1.00× exata do jogo atual", () => {
    const d2 = difficultyFor(2);
    expect(d2).toEqual({
      playerCount: 2,
      badge: "Dupla",
      spawnInterval: 1,
      orderTime: 1,
      vipTime: 1,
      orderInterval: 1,
      maxOrders: 1,
      pressOvertime: 1,
      penaltyScale: 1,
      hazardInterval: 1,
      starScale: 1,
    });
    expect(spawnIntervalFor(T.SPAWN_INTERVAL, 2)).toBe(T.SPAWN_INTERVAL);
    expect(orderDeadlineFor(false, 2)).toBe(T.ORDER_TIME);
    expect(orderDeadlineFor(true, 2)).toBe(T.VIP_TIME);
    expect(orderIntervalFor(LEVEL_1.logistics!.orderInterval, 2)).toBeCloseTo(22 / 1.5, 6);
    expect(maxOrdersFor(2)).toBe(T.MAX_ORDERS);
    expect(pressLimitsFor(2)).toEqual({ warn: T.PRESS_WARN, overtime: T.PRESS_OVERTIME });
    expect(penaltiesFor(2)).toEqual(PENALTY);
    expect(oilTimingFor(LEVEL_1.logistics!.oilInterval, 2)).toEqual({
      first: T.OIL_FIRST,
      interval: LEVEL_1.logistics!.oilInterval,
    });
    expect(blackoutEveryFor(2)).toBe(4);
    expect(epiPenaltyFor(2)).toBe(2);
    expect(level1StarsFor(2)).toEqual(LEVEL_1.stars);
    expect(scaleThresholds(LEVEL_2.stars, 2)).toEqual(LEVEL_2.stars);
    expect(contractTarget(1, 2)).toBe(8);
    expect(contractTarget(2, 2)).toBe(16);
  });

  it("é pura, determinística e monotônica de 1 até 4 jogadores", () => {
    const profiles = [1, 2, 3, 4].map((n) => difficultyFor(n));
    expect(profiles.map((p) => p.badge)).toEqual([
      "Solo · Assistido",
      "Dupla",
      "Grupo · Desafio",
      "Grupo · Desafio",
    ]);

    for (let i = 0; i < 3; i++) {
      const curr = profiles[i]!;
      const next = profiles[i + 1]!;
      expect(curr.spawnInterval).toBeGreaterThan(next.spawnInterval);
      expect(curr.orderTime).toBeGreaterThan(next.orderTime);
      expect(curr.vipTime).toBeGreaterThan(next.vipTime);
      expect(curr.orderInterval).toBeGreaterThan(next.orderInterval);
      expect(curr.pressOvertime).toBeGreaterThan(next.pressOvertime);
      expect(curr.hazardInterval).toBeGreaterThan(next.hazardInterval);

      expect(curr.maxOrders).toBeLessThan(next.maxOrders);
      expect(curr.penaltyScale).toBeLessThan(next.penaltyScale);
      expect(curr.starScale).toBeLessThan(next.starScale);
    }
  });

  it("com a mesma semente, pedidos expirados e pressão de demanda crescem monotonicamente de 1 a 4 jogadores", () => {
    const expiredByCount: number[] = [];
    const totalOrdersByCount: number[] = [];
    const maxActiveOrders: number[] = [];

    for (const count of [1, 2, 3, 4]) {
      const g = createGame(LEVEL_1, count, 1337);
      let peakOrders = g.orders.length;
      const inputs = g.players.map(() => EMPTY_INPUT);
      const dt = 1 / 20;
      for (let t = 0; t < T.COUNTDOWN + 190; t += dt) {
        step(g, dt, inputs);
        if (g.orders.length > peakOrders) peakOrders = g.orders.length;
      }
      expiredByCount.push(g.stats.expired);
      totalOrdersByCount.push(g.orderCount);
      maxActiveOrders.push(peakOrders);
    }

    // Corrige o bug do "=== 2": 3 e 4 jogadores geram mais pedidos que 2, não voltam para 1.
    for (let i = 0; i < 3; i++) {
      expect(totalOrdersByCount[i]!).toBeLessThan(totalOrdersByCount[i + 1]!);
      expect(expiredByCount[i]!).toBeLessThanOrEqual(expiredByCount[i + 1]!);
      expect(maxActiveOrders[i]!).toBeLessThanOrEqual(maxActiveOrders[i + 1]!);
    }
    expect(expiredByCount[0]!).toBeLessThan(expiredByCount[3]!);
    expect(maxActiveOrders).toEqual([3, 4, 5, 6]);
  });

  it("prensa e perigos (óleo/apagão) escalam monotonicamente com a mesma semente", () => {
    const jammedAt61s: boolean[] = [];
    const oilCountAt120s: number[] = [];
    const blackoutThreshold: number[] = [];

    for (const count of [1, 2, 3, 4]) {
      const gPress = createGame(LEVEL_1, count, 4242);
      runSeconds(gPress, T.COUNTDOWN + 0.05);
      const press = tileAt(gPress, 1, 3)!;
      place(gPress, press, makeItem(gPress, "chapa"));
      runSeconds(gPress, T.PRESS_TIME + 6.1);
      jammedAt61s.push(press.state === "jammed");

      const gOil = createGame(LEVEL_1, count, 4242);
      runSeconds(gOil, T.COUNTDOWN + 115);
      oilCountAt120s.push(gOil.oil.length);

      const gBlackout = createGame(LEVEL_1, count, 4242);
      gBlackout.phase = "playing";
      let needed = 0;
      for (let i = 1; i <= 10; i++) {
        infraction(gBlackout, 0, 1, 3, "sem luvas");
        if (gBlackout.extra.blackout > 0) {
          needed = i;
          break;
        }
      }
      blackoutThreshold.push(needed);
    }

    expect(jammedAt61s).toEqual([false, true, true, true]);
    expect(oilCountAt120s[0]!).toBeLessThanOrEqual(oilCountAt120s[1]!);
    expect(oilCountAt120s[1]!).toBeLessThanOrEqual(oilCountAt120s[3]!);
    expect(blackoutThreshold).toEqual([6, 4, 3, 2]);
  });

  it("metas de estrela, contrato e grade permanecem coerentes e 3★ solo é alcançável para destravar AGV", () => {
    const l1Targets = [1, 2, 3, 4].map((n) => level1StarsFor(n));
    const l1Contracts = [1, 2, 3, 4].map((n) => contractTarget(1, n));
    const l2Contracts = [1, 2, 3, 4].map((n) => contractTarget(2, n));

    expect(l1Targets).toEqual([
      [51, 135, 240],
      [102, 270, 480],
      [133, 351, 624],
      [163, 432, 768],
    ]);
    expect(l1Contracts).toEqual([4, 8, 10, 13]);
    expect(l2Contracts).toEqual([8, 16, 21, 26]);

    // Bom jogador solo: 7 entregas rápidas em sequência alcançam 3 estrelas (240 pts) e completam o contrato (4).
    const solo = createGame(LEVEL_1, 1, 1337);
    let score = 0;
    for (let streak = 1; streak <= 7; streak++) {
      score += deliveryPoints({
        product: streak % 2 === 0 ? "radio" : "lanterna",
        timeLeft: orderDeadlineFor(false, 1) * 0.75,
        total: orderDeadlineFor(false, 1),
        vip: streak === 4,
        streak,
      });
    }
    solo.score = score;
    solo.stats.delivered = 7;
    solo.stats.maxCombo = 7;
    expect(starsOf(solo)).toBe(3);

    const sum1 = evolutionSummary(solo);
    expect(sum1.completed).toBe(true);
    expect(sum1.missions[0]?.target).toBe(4);
    expect(sum1.grade).toBe("S");

    // Mesmas 7 entregas com 4 jogadores não atingem 3★ nem o contrato (13).
    const squad = createGame(LEVEL_1, 4, 1337);
    squad.score = score;
    squad.stats.delivered = 7;
    squad.stats.maxCombo = 7;
    expect(starsOf(squad)).toBeLessThan(3);
    const sum4 = evolutionSummary(squad);
    expect(sum4.completed).toBe(false);
    expect(sum4.missions[0]?.target).toBe(13);
    expect(["A", "B", "C"]).toContain(sum4.grade);

    expect(difficultySummary(1).badge).toBe("Solo · Assistido");
    expect(difficultySummary(2).badge).toBe("Dupla");
    expect(difficultySummary(3).badge).toBe("Grupo · Desafio");
    expect(difficultySummary(4).badge).toBe("Grupo · Desafio");
  });
});
