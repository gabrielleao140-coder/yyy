import { describe, expect, it } from "vitest";
import { modalFromKeys } from "../input";
import { LEVELS, MODAL_NAMES } from "../levels";
import { createGame } from "./game";
import { LEVEL_2 } from "./level2";
import {
  MODAL_LABEL,
  MODAL_ORDER,
  MODAL_SPECS,
  getWarehouseStockSummary,
  stepLogistics,
} from "./logistics";
import { EMPTY_INPUT, type ProductKind, type TransportModal } from "./types";
import {
  dispatchFromTerminal,
  estimateTerminalDispatch,
  stepModalShipments,
  warehouseWorker,
  type WarehouseOrder,
} from "./warehouse";
import { MODAL_STATIONS, TERMINAL_POINT, TERMINAL_STAGING } from "./warehouseWorld";

function makeOrder(overrides: Partial<WarehouseOrder> = {}): WarehouseOrder {
  return {
    id: 1,
    product: "radio",
    quantity: 1,
    fulfilled: 0,
    timeLeft: 45,
    total: 62,
    vip: false,
    wave: 1,
    value: 28,
    ...overrides,
  };
}

/** Garante ao menos `count` paletes realmente armazenados em vagas do produto pedido. */
function seedStoredPallets(
  g: ReturnType<typeof createGame>,
  product: ProductKind,
  count: number,
  staged = false,
) {
  const s = g.logistics;
  const availableSlots = s.slots.filter(
    (q) => q.product === product && q.level === 0 && q.cargo < 0,
  );
  let placed = s.cargo.filter(
    (c) =>
      c.product === product &&
      !c.holder &&
      (staged ? c.status === "embarque" : c.status === "armazenado" && c.slot >= 0),
  ).length;

  for (let i = 0; placed < count && i < 12; i++) {
    let cargo = s.cargo.find(
      (c) =>
        c.product === product &&
        !c.holder &&
        c.status !== "em_transito" &&
        c.status !== "expedido" &&
        (staged ? c.status !== "embarque" : c.status !== "armazenado"),
    );
    if (!cargo) {
      const created = {
        id: s.nextCargo++,
        product,
        modal: "rodoviario" as TransportModal,
        size: "palete" as const,
        x: 6,
        y: 0.22,
        z: 10,
        status: "recebimento" as const,
        slot: -1,
        holder: null,
        cooldown: 0,
        storedOnce: false,
        deadline: 30 + i * 5,
      };
      s.cargo.push(created);
      cargo = created;
    }

    if (staged) {
      const stagingIdx = placed % TERMINAL_STAGING.slots.length;
      const pt = TERMINAL_STAGING.slots[stagingIdx]!;
      if (cargo.slot >= 0) {
        const old = s.slots[cargo.slot];
        if (old && old.cargo === cargo.id) old.cargo = -1;
        cargo.slot = -1;
      }
      cargo.storedOnce = true;
      cargo.status = "embarque";
      cargo.stagingSlot = stagingIdx;
      cargo.x = pt.x;
      cargo.z = pt.z;
      placed++;
    } else {
      const slot = availableSlots.shift();
      if (!slot) break;
      const slotIdx = s.slots.indexOf(slot);
      slot.cargo = cargo.id;
      cargo.slot = slotIdx;
      cargo.storedOnce = true;
      cargo.status = "armazenado";
      cargo.x = slot.x;
      cargo.z = slot.z;
      placed++;
    }
  }
}

function advance(g: ReturnType<typeof createGame>, seconds: number) {
  const dt = 0.25;
  const steps = Math.ceil(seconds / dt);
  for (let i = 0; i < steps; i++) {
    stepModalShipments(g, dt);
  }
}

describe("Terminal de Distribuição e escolha de modal na Fase 2", () => {
  it("mantém a tabela aprovada dos 4 modais no jogo de 2 fases", () => {
    expect(MODAL_ORDER).toEqual(["rodoviario", "ferroviario", "aeroviario", "maritimo"]);
    expect(MODAL_NAMES.aeroviario).toBe("Aeroviário");
    expect(MODAL_LABEL.aeroviario).toBe("Aéreo");
    expect(LEVELS).toHaveLength(2);

    expect(MODAL_SPECS.rodoviario).toMatchObject({
      cost: 10,
      transitTime: 14,
      capacity: 2,
      delayRisk: 0.15,
      delayExtra: 6,
    });
    expect(MODAL_SPECS.ferroviario).toMatchObject({
      cost: 14,
      transitTime: 22,
      capacity: 4,
      delayRisk: 0.1,
      delayExtra: 8,
    });
    expect(MODAL_SPECS.aeroviario).toMatchObject({
      cost: 26,
      transitTime: 6,
      capacity: 1,
      delayRisk: 0.05,
      delayExtra: 4,
    });
    expect(MODAL_SPECS.maritimo).toMatchObject({
      cost: 8,
      transitTime: 34,
      capacity: 6,
      delayRisk: 0.25,
      delayExtra: 12,
    });
  });

  it("remove do estoque real, desloca até MODAL_STATIONS e reduz lucro com modal caro demais", () => {
    const runWithModal = (modal: TransportModal) => {
      const g = createGame(LEVEL_2, 1);
      g.phase = "playing";
      g.rng = () => 0.99; // sem atraso aleatório para isolar o custo do modal
      seedStoredPallets(g, "radio", 2);
      const beforeSummary = getWarehouseStockSummary(g);
      const order = makeOrder({ id: 10, product: "radio", value: 28, timeLeft: 55, total: 62 });
      g.logistics.delivery.warehouseOrders = [order];

      const res = dispatchFromTerminal(g, 0, "radio", 1, modal);
      expect(res.ok).toBe(true);
      expect(res.dispatched).toBe(1);

      const afterDispatch = getWarehouseStockSummary(g);
      expect(afterDispatch.radio.total).toBe(beforeSummary.radio.total - 1);

      const inTransit = g.logistics.cargo.find((c) => c.status === "em_transito");
      expect(inTransit).toBeDefined();

      advance(g, 45);
      expect(inTransit?.status).toBe("expedido");
      expect(inTransit?.x).toBeCloseTo(MODAL_STATIONS[modal].x, 1);
      expect(inTransit?.z).toBeCloseTo(MODAL_STATIONS[modal].z, 1);

      return {
        coins: g.extra.coins,
        netCoins: g.logistics.delivery.modalStats.netCoins,
        onTime: g.logistics.delivery.modalStats.onTime,
      };
    };

    const aero = runWithModal("aeroviario");
    const rodo = runWithModal("rodoviario");
    const mari = runWithModal("maritimo");

    expect(aero.onTime).toBe(1);
    expect(rodo.onTime).toBe(1);
    expect(mari.onTime).toBe(1);
    expect(aero.netCoins).toBeLessThan(rodo.netCoins);
    expect(rodo.netCoins).toBeLessThan(mari.netCoins);
    expect(aero.coins).toBeLessThan(rodo.coins);
  });

  it("modal que não cumpre o prazo gera atraso, penalidade (-40% pts, -12c VIP) e quebra combo", () => {
    // Pedido VIP com 12s restantes: Aéreo (6s) cumpre; Marítimo (34s) atrasa e penaliza
    const gFast = createGame(LEVEL_2, 1);
    gFast.phase = "playing";
    gFast.score = 100;
    gFast.rng = () => 0.99;
    seedStoredPallets(gFast, "radio", 1);
    gFast.logistics.delivery.warehouseOrders = [
      makeOrder({ id: 20, product: "radio", vip: true, value: 42, timeLeft: 12, total: 44 }),
    ];
    dispatchFromTerminal(gFast, 0, "radio", 1, "aeroviario");
    advance(gFast, 8);

    expect(gFast.logistics.delivery.modalStats.onTime).toBe(1);
    expect(gFast.logistics.delivery.modalStats.delayed).toBe(0);
    expect(gFast.logistics.delivery.expeditionCombo).toBe(1);
    expect(gFast.score).toBe(145);

    const gSlow = createGame(LEVEL_2, 1);
    gSlow.phase = "playing";
    gSlow.score = 100;
    gSlow.logistics.delivery.expeditionCombo = 3;
    gSlow.rng = () => 0.99;
    seedStoredPallets(gSlow, "radio", 1);
    gSlow.logistics.delivery.warehouseOrders = [
      makeOrder({ id: 21, product: "radio", vip: true, value: 42, timeLeft: 12, total: 44 }),
    ];
    dispatchFromTerminal(gSlow, 0, "radio", 1, "maritimo");
    advance(gSlow, 40);

    expect(gSlow.logistics.delivery.modalStats.onTime).toBe(0);
    expect(gSlow.logistics.delivery.modalStats.delayed).toBe(1);
    expect(gSlow.logistics.delivery.modalStats.penalties).toBe(1);
    expect(gSlow.logistics.delivery.expeditionCombo).toBe(0);
    expect(gSlow.extra.missed).toBeGreaterThanOrEqual(1);
    // basePoints VIP = 45 -> atraso -40% = 27 pontos (100 + 27 = 127)
    expect(gSlow.score).toBe(127);
    expect(gSlow.score).toBeLessThan(gFast.score);
  });

  it("divide viagens conforme capacidade do modal e aplica bônus de embarque do AGV 2", () => {
    const gRodo = createGame(LEVEL_2, 1);
    gRodo.phase = "playing";
    gRodo.rng = () => 0.99;
    seedStoredPallets(gRodo, "lanterna", 3);
    const resRodo = dispatchFromTerminal(gRodo, 0, "lanterna", 3, "rodoviario");
    // 3 paletes no Rodoviário (cap 2) = 2 viagens = 20c
    expect(resRodo).toMatchObject({ ok: true, dispatched: 3, trips: 2, totalCost: 20 });
    expect(gRodo.logistics.delivery.activeShipments).toHaveLength(2);

    const gFerro = createGame(LEVEL_2, 1);
    gFerro.phase = "playing";
    gFerro.rng = () => 0.99;
    seedStoredPallets(gFerro, "lanterna", 3);
    const resFerro = dispatchFromTerminal(gFerro, 0, "lanterna", 3, "ferroviario");
    // 3 paletes no Ferroviário (cap 4) = 1 viagem = 14c
    expect(resFerro).toMatchObject({ ok: true, dispatched: 3, trips: 1, totalCost: 14 });
    expect(gFerro.logistics.delivery.activeShipments).toHaveLength(1);

    // Paletes preparados pelo AGV 2 no embarque concedem -2s de trânsito e +2c/palete
    const gStaged = createGame(LEVEL_2, 1);
    gStaged.phase = "playing";
    gStaged.rng = () => 0.99;
    seedStoredPallets(gStaged, "controle", 2, true);
    const est = estimateTerminalDispatch("rodoviario", 2, 20, 56, 2);
    expect(est.stagedBonusTime).toBe(2);
    expect(est.stagedBonusCoins).toBe(4);
    expect(est.transitTime).toBe(12);
    expect(est.estimatedNetCoins).toBe(56 + 4 - 10);

    dispatchFromTerminal(gStaged, 0, "controle", 2, "rodoviario");
    const sh = gStaged.logistics.delivery.activeShipments[0]!;
    expect(sh.stagedBonusCoins).toBe(4);
    expect(sh.totalTime).toBe(12);
  });

  it("abre terminal no ponto da Expedição, mantém simulação ativa com jogador parado e fecha no Esc", () => {
    const g = createGame(LEVEL_2, 1);
    g.phase = "playing";
    g.rng = () => 0.99;
    seedStoredPallets(g, "radio", 2);
    g.logistics.delivery.warehouseOrders = [
      makeOrder({ id: 50, product: "radio", quantity: 1, timeLeft: 40, total: 50 }),
    ];

    const p = g.players[0]!;
    p.pos = { x: TERMINAL_POINT.x - 0.8, z: TERMINAL_POINT.z };
    const startX = p.pos.x;

    // Abre terminal com o botão de interação existente
    expect(warehouseWorker(g, p, { ...EMPTY_INPUT, interactPressed: true }, 0.05)).toBe(true);
    expect(g.logistics.delivery.terminalUsers[0]).toBe(true);

    // Simulação continua rodando (prazo do pedido avança) enquanto o jogador fica parado mesmo tentando andar
    const timeBefore = g.logistics.delivery.warehouseOrders[0]!.timeLeft;
    stepLogistics(g, 0.5, [{ ...EMPTY_INPUT, moveX: 1, moveZ: 1 }]);
    expect(p.pos.x).toBe(startX);
    expect(g.logistics.delivery.warehouseOrders[0]!.timeLeft).toBeLessThan(timeBefore);

    // Envia expedição pelo comando de entrada (usado também no netcode) e fecha com terminalClose (Esc)
    stepLogistics(g, 0.05, [
      {
        ...EMPTY_INPUT,
        terminalDispatch: { product: "radio", quantity: 1, modal: "aeroviario" },
      },
    ]);
    expect(g.logistics.delivery.activeShipments).toHaveLength(1);
    expect(g.logistics.delivery.terminalUsers[0]).toBe(true);

    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, terminalClose: true }]);
    expect(g.logistics.delivery.terminalUsers[0]).toBe(false);
  });

  it("é determinístico com a mesma semente, aceita atalhos 1-4 e classifica estimativa ok/risk/late", () => {
    expect(modalFromKeys(new Set(["Digit1"]))).toBe("rodoviario");
    expect(modalFromKeys(new Set(["Digit2"]))).toBe("ferroviario");
    expect(modalFromKeys(new Set(["Digit3"]))).toBe("aeroviario");
    expect(modalFromKeys(new Set(["Digit4"]))).toBe("maritimo");

    const simulate = () => {
      const g = createGame(LEVEL_2, 1, 909);
      g.phase = "playing";
      seedStoredPallets(g, "radio", 4);
      g.logistics.delivery.warehouseOrders = [
        makeOrder({ id: 101, product: "radio", quantity: 2, value: 52, timeLeft: 40 }),
        makeOrder({ id: 102, product: "radio", quantity: 2, value: 52, timeLeft: 45 }),
      ];
      dispatchFromTerminal(g, 0, "radio", 2, "rodoviario");
      advance(g, 25);
      dispatchFromTerminal(g, 0, "radio", 2, "maritimo");
      advance(g, 55);
      return {
        score: g.score,
        coins: g.extra.coins,
        stats: { ...g.logistics.delivery.modalStats },
      };
    };

    expect(simulate()).toEqual(simulate());

    const estOk = estimateTerminalDispatch("aeroviario", 1, 12, 42);
    const estRisk = estimateTerminalDispatch("rodoviario", 1, 16, 28); // 14s <= 16s < 20s worst-case
    const estLate = estimateTerminalDispatch("maritimo", 1, 12, 42);
    expect(estOk.status).toBe("ok");
    expect(estOk.estimatedNetCoins).toBe(16);
    expect(estRisk.status).toBe("risk");
    expect(estLate.status).toBe("late");
  });
});
