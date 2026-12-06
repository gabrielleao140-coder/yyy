import { describe, expect, it } from "vitest";
import { T } from "./constants";
import { canPlace, createGame, deliver, makeItem, movePlayer, place, step, tileAt } from "./game";
import { LEVEL_1 } from "./level1";
import { configureWarehouseStock } from "./logistics";
import { EMPTY_INPUT } from "./types";

const idle = [EMPTY_INPUT, EMPTY_INPUT];
function run(g: ReturnType<typeof createGame>, seconds: number) {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) step(g, dt, idle);
}
function playing() {
  const g = createGame(LEVEL_1, 2);
  run(g, T.COUNTDOWN + 0.05);
  return g;
}

describe("fábrica de eletrônicos", () => {
  it("prensa transforma chapa em carcaça e trava em sucata se passar do tempo", () => {
    const g = playing();
    const press = tileAt(g, 1, 3)!;
    expect(press.kind).toBe("press");
    place(g, press, makeItem(g, "chapa"));
    run(g, T.PRESS_TIME + 0.1);
    expect(press.item?.kind).toBe("carcaca");
    run(g, T.PRESS_OVERTIME);
    expect(press.item?.kind).toBe("sucata");
    expect(press.state).toBe("jammed");
  });

  it("montagem só aceita pares que formam um produto", () => {
    const g = playing();
    const bench = tileAt(g, 8, 1)!;
    place(g, bench, makeItem(g, "carcaca"));
    expect(canPlace(bench, makeItem(g, "carcaca"))).toBe(false);
    expect(canPlace(bench, makeItem(g, "bateria"))).toBe(true);
  });

  it("entrega certa pontua e remove o pedido; cor errada penaliza e zera o combo", () => {
    const g = playing();
    g.orders = [{ id: 99, product: "radio", color: "azul", timeLeft: 80, total: 80, vip: false }];
    g.score = 20;
    g.combo = 2;
    expect(deliver(g, makeItem(g, "caixa", { product: "radio", label: "azul" }), "azul")).toBe(
      true,
    );
    expect(g.orders.length).toBe(0);
    expect(g.combo).toBe(3);
    expect(g.score).toBe(20 + Math.round((30 + 10) * 1.5));
    expect(g.stats.deliveredByProduct).toEqual({ lanterna: 0, radio: 1, controle: 0 });

    const before = g.score;
    expect(deliver(g, makeItem(g, "caixa", { product: "radio", label: "laranja" }), "azul")).toBe(
      false,
    );
    expect(g.score).toBe(before - 5);
    expect(g.combo).toBe(0);
  });

  it("pedido que expira tira 10 pontos", () => {
    const g = playing();
    g.orders = [
      { id: 1, product: "lanterna", color: "laranja", timeLeft: 0.5, total: 80, vip: false },
    ];
    g.score = 30;
    g.nextOrderIn = 999;
    run(g, 1);
    expect(g.stats.expired).toBe(1);
    expect(g.score).toBe(20);
  });

  it("jogar item na lixeira conta como desperdício (-5)", () => {
    const g = playing();
    g.score = 12;
    place(g, tileAt(g, 1, 7)!, makeItem(g, "sucata"));
    expect(g.score).toBe(7);
    expect(g.stats.wasted).toBe(1);
  });

  it("a esteira traz matéria-prima da doca de entrada", () => {
    const g = playing();
    run(g, 8);
    const onBelt = g.tiles.filter((t) => t.kind === "conveyor" && t.item).length;
    expect(onBelt).toBeGreaterThan(0);
  });

  it("a fase termina no fim do tempo", () => {
    const g = playing();
    run(g, LEVEL_1.duration + 1);
    expect(g.phase).toBe("ended");
  });

  it("4 jogadores apertando botões aleatórios por um turno inteiro não quebram a simulação", () => {
    const g = createGame(LEVEL_1, 4, 7);
    let seed = 3;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const dt = 1 / 30;
    for (let t = 0; t < LEVEL_1.duration + T.COUNTDOWN + 1; t += dt) {
      const inputs = g.players.map(() => ({
        moveX: rnd() * 2 - 1,
        moveZ: rnd() * 2 - 1,
        pick: rnd() < 0.08,
        interact: rnd() < 0.5,
        interactPressed: false,
        dash: rnd() < 0.04,
      }));
      step(g, dt, inputs);
      for (const p of g.players) {
        expect(p.pos.x).toBeGreaterThan(0);
        expect(p.pos.x).toBeLessThan(g.w - 1);
        expect(p.pos.z).toBeGreaterThan(0);
        expect(p.pos.z).toBeLessThan(g.h - 1);
      }
    }
    expect(g.phase).toBe("ended");
    expect(g.score).toBeGreaterThanOrEqual(0);
    expect(g.items.size).toBeLessThan(60);
  });

  it("movePlayer movimenta o jogador com colisão de parede sem avançar o relógio da partida", () => {
    const g = playing();
    const p = g.players[1]!;
    const startX = p.pos.x;
    const beforeTime = g.time;
    for (let i = 0; i < 15; i++) {
      movePlayer(g, p, { ...EMPTY_INPUT, moveX: 1, moveZ: 0 }, 1 / 60, true);
    }
    expect(p.pos.x).toBeGreaterThan(startX);
    expect(p.moving).toBe(true);
    expect(g.time).toBe(beforeTime);
  });

  it("fase de produção não cria cargas, slots, paleteiras nem pedidos de logística", () => {
    const g = createGame(LEVEL_1, 2);
    configureWarehouseStock(g, { lanterna: 6, radio: 5, controle: 5 });
    expect(g.logistics.cargo).toHaveLength(0);
    expect(g.logistics.slots).toHaveLength(0);
    expect(g.logistics.jacks).toHaveLength(0);
    expect(g.logistics.zones).toHaveLength(0);
    expect(g.logistics.delivery.warehouseOrders).toHaveLength(0);
    expect(g.logistics.delivery.activeShipments).toHaveLength(0);
    expect(g.logistics.delivery.agvs).toHaveLength(0);
    expect(g.logistics.workers).toHaveLength(2);
  });
});
