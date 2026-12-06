import { describe, expect, it } from "vitest";
import { T } from "./constants";
import { createGame, makeItem, place, step, tileAt } from "./game";
import {
  FEFO_WARN_SECONDS,
  ORDER_WINDOW_WARN_SECONDS,
  eventTargets,
  nextHints,
  wantedComponent,
} from "./hints";
import { LEVEL_1 } from "./level1";
import { LEVEL_2 } from "./level2";
import { EMPTY_INPUT } from "./types";
import { TERMINAL_POINT } from "./warehouseWorld";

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
const shared = (g: ReturnType<typeof createGame>) => nextHints(g).find((h) => h.player === null);
const forPlayer = (g: ReturnType<typeof createGame>, id: number) =>
  nextHints(g).find((h) => h.player === id);

describe("dicas de jogo", () => {
  it("no pré-jogo só a dica de leitura de pedido aparece", () => {
    const g = createGame(LEVEL_1, 2);
    const hints = nextHints(g);
    expect(hints).toHaveLength(1);
    expect(hints[0]!.player).toBeNull();
    expect(hints[0]!.text).toContain("pedido");
  });

  it("prensa travada vira aviso da equipe: sucata na lixeira", () => {
    const g = playing();
    const press = tileAt(g, 1, 3)!;
    place(g, press, makeItem(g, "chapa"));
    run(g, T.PRESS_TIME + T.PRESS_OVERTIME + 0.1);
    const s = shared(g);
    expect(s?.text).toContain("lixeira");
    expect(s?.tone).toBe("warn");
  });

  it("quem segura chapa é mandado à prensa, e sucata à lixeira", () => {
    const g = playing();
    g.players[0]!.held = makeItem(g, "chapa");
    expect(forPlayer(g, 0)?.text).toContain("prensa");
    g.players[0]!.held = makeItem(g, "sucata");
    expect(forPlayer(g, 0)?.text).toContain("lixeira");
  });

  it("caixa sem etiqueta vai à etiquetadora; etiquetada, à doca da cor", () => {
    const g = playing();
    g.players[1]!.held = makeItem(g, "caixa", { product: "radio", label: null });
    expect(forPlayer(g, 1)?.text.toLowerCase()).toContain("etiquet");
    g.players[1]!.held = makeItem(g, "caixa", { product: "radio", label: "laranja" });
    expect(forPlayer(g, 1)?.text).toContain("doca laranja");
  });

  it("montagem com carcaça pede a peça que o primeiro pedido quer", () => {
    const g = playing();
    expect(g.orders[0]!.product).toBe("lanterna");
    expect(wantedComponent(g, "carcaca")).toBe("bateria");
    place(g, tileAt(g, 8, 1)!, makeItem(g, "carcaca"));
    expect(forPlayer(g, 0)?.text).toContain("bateria");
  });

  it("mãos vazias com a esteira cheia mandam buscar matéria-prima", () => {
    const g = playing();
    run(g, 8);
    expect(forPlayer(g, 0)?.text).toContain("esteira");
  });
});

describe("eventTargets (seta de eventos)", () => {
  it("retorna null no pré-jogo e quando não há evento ativo", () => {
    const pre = createGame(LEVEL_1, 2);
    expect(eventTargets(pre, 0)).toBeNull();
    const g = playing();
    expect(eventTargets(g, 0)).toBeNull();
    expect(eventTargets(g, 1)).toBeNull();
  });

  it("prioriza luminária apagada/apagão no quadro elétrico e some ao resolver", () => {
    const g = playing();
    const panel = g.tiles.find((t) => t.kind === "panel")!;
    const press = tileAt(g, 1, 3)!;
    place(g, press, makeItem(g, "chapa"));
    run(g, T.PRESS_TIME + T.PRESS_OVERTIME + 0.1);
    g.oil.push({ x: 4, z: 4, t: 1 });
    g.extra.zones[0]!.state = "apagada";
    g.extra.zones[0]!.strikes = 3;

    const target = eventTargets(g, 0);
    expect(target).toEqual({
      kind: "panel",
      x: panel.x,
      z: panel.z,
      label: "Ligar o quadro",
    });

    // Resolve energia -> cai para óleo (prioridade 2)
    g.extra.zones[0]!.state = "acesa";
    g.extra.zones[0]!.strikes = 0;
    g.extra.blackout = 0;
    expect(eventTargets(g, 0)?.kind).toBe("oil");

    // Resolve óleo -> cai para prensa travada (prioridade 3)
    g.oil = [];
    expect(eventTargets(g, 0)?.kind).toBe("press_sucata");
  });

  it("aponta cada jogador para a poça de óleo mais próxima e some após limpar", () => {
    const g = playing();
    g.players[0]!.pos = { x: 3, z: 3 };
    g.players[1]!.pos = { x: 12, z: 6 };
    g.oil.push({ x: 3.5, z: 3, t: 1 }, { x: 11.5, z: 6, t: 1 });

    expect(eventTargets(g, 0)).toEqual({
      kind: "oil",
      x: 3.5,
      z: 3,
      label: "Limpar óleo",
    });
    expect(eventTargets(g, 1)).toEqual({
      kind: "oil",
      x: 11.5,
      z: 6,
      label: "Limpar óleo",
    });

    g.oil = [];
    expect(eventTargets(g, 0)).toBeNull();
    expect(eventTargets(g, 1)).toBeNull();
  });

  it("prensa: avisa carcaça virando sucata e guia sucata da prensa até a lixeira", () => {
    const g = playing();
    const press = tileAt(g, 1, 3)!;
    const trash = g.tiles.find((t) => t.kind === "trash")!;
    place(g, press, makeItem(g, "chapa"));

    // Aquece até carcaça passar do aviso
    run(g, T.PRESS_TIME + T.PRESS_WARN + 0.1);
    expect(eventTargets(g, 0)).toEqual({
      kind: "press_carcaca",
      x: press.x,
      z: press.z,
      label: "Tirar carcaça",
    });

    // Queima virando sucata
    run(g, T.PRESS_OVERTIME - T.PRESS_WARN + 0.1);
    expect(eventTargets(g, 0)).toEqual({
      kind: "press_sucata",
      x: press.x,
      z: press.z,
      label: "Tirar sucata",
    });

    // Jogador 0 pega sucata -> aponta para lixeira
    g.players[0]!.held = press.item;
    press.item = null;
    press.state = "idle";
    expect(eventTargets(g, 0)).toEqual({
      kind: "press_trash",
      x: trash.x,
      z: trash.z,
      label: "Levar à lixeira",
    });

    // Jogador descarta sucata -> evento resolvido
    g.players[0]!.held = null;
    expect(eventTargets(g, 0)).toBeNull();
  });

  it("fase 2: aponta palete FEFO vencendo (palete livre e destino ao carregar)", () => {
    const g = createGame(LEVEL_2, 2);
    run(g, T.COUNTDOWN + 0.05);

    const cargo0 = g.logistics.cargo.find((c) => c.status === "recebimento")!;
    cargo0.deadline = g.time + FEFO_WARN_SECONDS - 5;

    // Sem carga: aponta para o palete FEFO
    const onFloor = eventTargets(g, 0);
    expect(onFloor).toEqual({
      kind: "fefo",
      x: cargo0.x,
      z: cargo0.z,
      label: "Palete FEFO",
    });

    // Com carga na empilhadeira: usa destino calculado (vaga de armazenagem)
    const f = g.logistics.forklift;
    f.driver = 0;
    f.cargo = cargo0.id;
    cargo0.holder = { type: "forklift", id: 0 };
    g.logistics.workers[0]!.vehicle = "empilhadeira";
    const carriedTarget = eventTargets(g, 0);
    expect(carriedTarget?.kind).toBe("fefo");
    expect(carriedTarget?.label).toBe("Palete FEFO");

    // Expedido e sem outros urgentes -> some
    cargo0.status = "expedido";
    f.cargo = -1;
    cargo0.holder = null;
    expect(eventTargets(g, 0)).toBeNull();
  });

  it("fase 2: aponta pedido urgente para o Terminal de Distribuição", () => {
    const g = createGame(LEVEL_2, 2);
    run(g, T.COUNTDOWN + 0.05);

    g.logistics.delivery.warehouseOrders = [
      {
        id: 1,
        product: "lanterna",
        quantity: 1,
        fulfilled: 0,
        timeLeft: ORDER_WINDOW_WARN_SECONDS - 10,
        total: 60,
        vip: false,
        wave: 1,
        value: 30,
      },
    ];

    const target = eventTargets(g, 0);
    expect(target).toEqual({
      kind: "order_window",
      x: TERMINAL_POINT.x,
      z: TERMINAL_POINT.z,
      label: "Expedir no Terminal",
    });

    g.logistics.delivery.warehouseOrders = [];
    expect(eventTargets(g, 0)).toBeNull();
  });
});
