import { T } from "./constants";
import { describe, expect, it } from "vitest";
import { contractTarget } from "../missions";
import { createGame, step } from "./game";
import { LEVEL_2 } from "./level2";
import {
  FORK_LEVEL2_MIN,
  fefoHighlightCargo,
  oldestFefoCargo,
  stepLogistics,
  targetAlignmentInfo,
} from "./logistics";
import { EMPTY_INPUT } from "./types";
import {
  WAVE_NAMES,
  dispatchFromTerminal,
  expeditionComboMultiplier,
  stepModalShipments,
  waveForTime,
} from "./warehouse";
import { HALL, ZONES } from "./warehouseWorld";

function startPlaying(players = 1) {
  const g = createGame(LEVEL_2, players);
  const dt = 1 / 30;
  const idle = Array.from({ length: players }, () => ({ ...EMPTY_INPUT, yaw: 0, pitch: 0 }));
  for (let i = 0; i < 110; i++) step(g, dt, idle);
  return { g, dt, idle };
}

describe("Fase 2 dinâmica, ondas, coop e acessibilidade", () => {
  it("mantém turno de 300s, rebalanceia estrelas/meta e divide em 3 ondas", () => {
    expect(LEVEL_2.duration).toBe(300);
    expect(LEVEL_2.stars).toEqual([280, 620, 1020]);
    expect(contractTarget(2, 1)).toBe(8);
    expect(contractTarget(2, 2)).toBe(16);

    expect(waveForTime(0)).toBe(1);
    expect(waveForTime(99.9)).toBe(1);
    expect(waveForTime(100)).toBe(2);
    expect(waveForTime(199.9)).toBe(2);
    expect(waveForTime(200)).toBe(3);
    expect(WAVE_NAMES[1]).toBe("Aquecimento");
    expect(WAVE_NAMES[2]).toBe("Pico");
    expect(WAVE_NAMES[3]).toBe("Black Friday");

    const { g, dt, idle } = startPlaying(1);
    const d = g.logistics.delivery;
    expect(d.wave).toBe(1);
    expect(d.waveBannerT).toBeGreaterThan(0);

    // Avança para Onda 2 (após 100s)
    g.time = 100.5;
    stepLogistics(g, dt, idle);
    expect(d.wave).toBe(2);
    expect(d.waveBannerT).toBeGreaterThan(2.5);

    // Avança para Onda 3 (após 200s)
    g.time = 200.5;
    stepLogistics(g, dt, idle);
    expect(d.wave).toBe(3);
    expect(d.waveBannerT).toBeGreaterThan(2.5);
  });

  it("caminhão de fornecedor traz paletes mistos ao recebimento e parte se o tempo acabar", () => {
    const { g, dt, idle } = startPlaying(1);
    const s = g.logistics;
    const d = s.delivery;
    d.supplierTruck.active = false;
    d.supplierTruck.nextArriveIn = 0.02;

    stepLogistics(g, dt, idle);
    expect(d.supplierTruck.active).toBe(true);
    expect(d.supplierTruck.totalPallets).toBeGreaterThanOrEqual(2);
    expect(d.supplierTruck.cargoIds.length).toBe(d.supplierTruck.totalPallets);

    const spawned = s.cargo.filter((c) => d.supplierTruck.cargoIds.includes(c.id));
    expect(spawned.length).toBe(d.supplierTruck.totalPallets);
    for (const c of spawned) {
      expect(c.x).toBeGreaterThanOrEqual(ZONES.recebimento.x0);
      expect(c.x).toBeLessThanOrEqual(ZONES.recebimento.x1 + 1);
      expect(c.status).toBe("recebimento");
    }

    // Expira a janela do caminhão e remove os paletes ainda não descarregados
    const firstId = spawned[0]!.id;
    d.supplierTruck.timeLeft = 0.01;
    stepLogistics(g, dt, idle);
    expect(d.supplierTruck.active).toBe(false);
    expect(s.cargo.some((c) => c.id === firstId)).toBe(false);
  });

  it("pedidos com VIP e combo de expedição multiplicam moedas e resetam ao expirar", () => {
    expect(expeditionComboMultiplier(1)).toBe(1);
    expect(expeditionComboMultiplier(2)).toBe(1.25);
    expect(expeditionComboMultiplier(3)).toBe(1.5);

    const { g, dt, idle } = startPlaying(1);
    g.rng = () => 0.99;
    const s = g.logistics;
    const d = s.delivery;

    const placeStored = (product: "radio" | "lanterna") => {
      const slot = s.slots.find((q) => q.product === product && q.level === 0 && q.cargo < 0)!;
      const slotIdx = s.slots.indexOf(slot);
      const c = s.cargo.find((x) => x.status === "recebimento" && !x.holder)!;
      c.product = product;
      c.storedOnce = true;
      c.status = "armazenado";
      c.slot = slotIdx;
      c.x = slot.x;
      c.z = slot.z;
      slot.cargo = c.id;
      return c;
    };

    const c = placeStored("radio");
    d.warehouseOrders = [
      {
        id: 90,
        product: "radio",
        quantity: 1,
        fulfilled: 0,
        timeLeft: 40,
        total: 40,
        vip: true,
        wave: 2,
      },
    ];

    const coinsBefore = g.extra.coins;
    const res1 = dispatchFromTerminal(g, 0, "radio", 1, "rodoviario");
    expect(res1.ok).toBe(true);
    for (let i = 0; i < 80; i++) stepModalShipments(g, 0.25);

    expect(c.status).toBe("expedido");
    expect(d.warehouseOrders.length).toBe(0);
    expect(d.expeditionCombo).toBe(1);
    expect(g.extra.coins).toBeGreaterThan(coinsBefore + 20);

    // Segundo pedido na sequência aumenta combo para 2
    placeStored("lanterna");
    d.warehouseOrders = [
      {
        id: 91,
        product: "lanterna",
        quantity: 1,
        fulfilled: 0,
        timeLeft: 30,
        total: 30,
        vip: false,
        wave: 2,
      },
    ];
    expect(dispatchFromTerminal(g, 0, "lanterna", 1, "rodoviario").ok).toBe(true);
    for (let i = 0; i < 80; i++) stepModalShipments(g, 0.25);
    expect(d.expeditionCombo).toBe(2);

    // Pedido expirado zera o combo de expedição
    d.warehouseOrders = [
      {
        id: 92,
        product: "controle",
        quantity: 1,
        fulfilled: 0,
        timeLeft: 0.01,
        total: 30,
        vip: false,
        wave: 2,
      },
    ];
    stepLogistics(g, dt, idle);
    expect(d.expeditionCombo).toBe(0);
  });

  it("mini-objetivo relâmpago soma progresso e concede bônus ao concluir", () => {
    const { g } = startPlaying(1);
    g.rng = () => 0.99;
    const s = g.logistics;
    const d = s.delivery;
    d.flashObjective = {
      id: 7,
      kind: "ship_product",
      title: "Expedir 1 Rádio (◆)",
      product: "radio",
      current: 0,
      target: 1,
      timeLeft: 45,
      total: 45,
      bonusScore: 95,
      bonusCoins: 18,
    };

    const slot = s.slots.find((q) => q.product === "radio" && q.level === 0 && q.cargo < 0)!;
    const c = s.cargo.find((x) => x.status === "recebimento" && !x.holder)!;
    c.product = "radio";
    c.storedOnce = true;
    c.status = "armazenado";
    c.slot = s.slots.indexOf(slot);
    c.x = slot.x;
    c.z = slot.z;
    slot.cargo = c.id;

    const scoreBefore = g.score;
    const coinsBefore = g.extra.coins;
    expect(dispatchFromTerminal(g, 0, "radio", 1, "aeroviario").ok).toBe(true);

    expect(d.flashObjective).toBeNull();
    expect(g.score).toBeGreaterThanOrEqual(scoreBefore + 95);
    expect(g.extra.coins).toBeGreaterThanOrEqual(coinsBefore + 18);
  });

  it("cooperação no nível 2 detecta dupla paleteira + empilhadeira e dá bônus coop", () => {
    const { g, dt } = startPlaying(2);
    const s = g.logistics;
    const d = s.delivery;

    const lvl2Slot = s.slots.find(
      (q) => q.kind === "portaPaletes" && q.level === 1 && q.cargo < 0,
    )!;
    const pallet = s.cargo.find((c) => c.status === "recebimento")!;
    pallet.product = lvl2Slot.product;
    pallet.holder = { type: "forklift", id: 0 };
    pallet.x = lvl2Slot.x;
    pallet.z = lvl2Slot.z;

    // J1 na empilhadeira com garfo acima do nível 2
    s.forklift.driver = 0;
    s.forklift.cargo = pallet.id;
    s.forklift.forkHeight = FORK_LEVEL2_MIN + 0.3;
    s.forklift.x = lvl2Slot.x;
    s.forklift.z = lvl2Slot.z + 1.05;
    s.forklift.heading = Math.PI;
    s.forklift.speed = 0;
    s.workers[0]!.vehicle = "empilhadeira";
    g.players[0]!.pos = { x: s.forklift.x, z: s.forklift.z };

    // J2 com paleteira abastecendo perto do corredor
    s.workers[1]!.jack = 0;
    s.jacks[0]!.owner = 1;
    s.jacks[0]!.x = lvl2Slot.x - 3.0;
    s.jacks[0]!.z = lvl2Slot.z + 1.5;
    g.players[1]!.pos = { x: s.jacks[0]!.x, z: s.jacks[0]!.z };

    const coinsBefore = g.extra.coins;
    const scoreBefore = g.score;
    stepLogistics(g, dt, [
      { ...EMPTY_INPUT, yaw: Math.PI, pitch: 0, pick: true },
      { ...EMPTY_INPUT, yaw: 0, pitch: 0 },
    ]);

    expect(d.coopActive).toBe(true);
    expect(d.coopCount).toBe(1);
    expect(g.extra.coins).toBeGreaterThanOrEqual(coinsBefore + 10);
    expect(g.score).toBeGreaterThanOrEqual(scoreBefore + 30);
  });

  it("AGVs patrulham os corredores e poças de óleo surgem no piso sem expirar", () => {
    const { g, dt, idle } = startPlaying(1);
    const agvs = g.logistics.delivery.aisleAgvs;
    expect(agvs.length).toBe(3);

    const startX = agvs[0]!.x;
    const startZ = agvs[0]!.z;
    for (let i = 0; i < 15; i++) step(g, dt, idle);
    expect(Math.hypot(agvs[0]!.x - startX, agvs[0]!.z - startZ)).toBeGreaterThan(0.1);

    // Óleo surge dentro do galpão e não expira com o tempo
    g.nextOilIn = 0.01;
    step(g, dt, idle);
    expect(g.oil.length).toBeGreaterThanOrEqual(1);
    const spill = g.oil[0]!;
    expect(spill.x).toBeGreaterThanOrEqual(HALL.x0);
    expect(spill.x).toBeLessThanOrEqual(HALL.x1);
    expect(spill.z).toBeGreaterThanOrEqual(HALL.z0);
    expect(spill.z).toBeLessThanOrEqual(HALL.z1);

    for (let i = 0; i < 300; i++) step(g, dt, idle);
    expect(g.oil.length).toBeGreaterThanOrEqual(1);
  });

  it("destaque FEFO e alvo de guia apontam para o palete mais antigo e vaga certa", () => {
    const { g } = startPlaying(1);
    const s = g.logistics;
    const p1 = s.cargo[0]!;
    const p2 = s.cargo[1]!;
    p1.product = "radio";
    p1.storedOnce = true;
    p1.status = "armazenado";
    p1.deadline = 15;
    p2.product = "radio";
    p2.storedOnce = true;
    p2.status = "armazenado";
    p2.deadline = 40;

    const oldest = oldestFefoCargo(s, true);
    expect(oldest?.id).toBe(p1.id);
    const hl = fefoHighlightCargo(g);
    expect(hl?.cargoId).toBe(p1.id);
    expect(hl?.storedOnce).toBe(true);

    // Quando jogador 0 carrega um palete de rádio via paleteira perto do Bloco B, targetAlignmentInfo guia a vaga LIFO livre
    const slot = s.slots
      .filter((q) => q.kind === "bloco" && q.product === "radio" && q.level === 0 && q.cargo < 0)
      .sort((a, b) => b.depth - a.depth)[0]!;
    const jackIdx = s.jacks.findIndex((j) => j.product === "radio");
    const jack = s.jacks[jackIdx]!;
    p1.holder = { type: "jack", id: jackIdx };
    jack.owner = 0;
    jack.cargo = p1.id;
    jack.heading = Math.PI / 2;
    s.workers[0]!.jack = jackIdx;
    g.players[0]!.pos = { x: slot.x - 1.0, z: slot.z };

    const info = targetAlignmentInfo(g, 0);
    expect(info?.label).toBe(slot.label);
    expect(info?.product).toBe("radio");

    // Não há caminhão dirigível nem estágio legado; empilhadeira e paleteiras permanecem ativos.
    expect("truck" in s).toBe(false);
    expect("stage" in s).toBe(false);
    expect(s.jacks.length).toBe(3);
    expect(s.forklift.driver).toBe(-1);
  });

  it("correr na Fase 2 multiplica a velocidade em 1,5x e respeita fôlego (3 s / 4 s / 25%)", () => {
    const { g: walkGame, dt } = startPlaying(1);
    const { g: sprintGame } = startPlaying(1);
    walkGame.players[0]!.pos = { x: 12, z: 16 };
    sprintGame.players[0]!.pos = { x: 12, z: 16 };
    walkGame.logistics.workers[0]!.yaw = 0;
    sprintGame.logistics.workers[0]!.yaw = 0;
    for (const a of walkGame.logistics.delivery.aisleAgvs) a.pauseT = 99;
    for (const a of sprintGame.logistics.delivery.aisleAgvs) a.pauseT = 99;

    // 1 segundo andando vs 1 segundo correndo em linha reta (+X)
    const walkSteps = 30;
    for (let i = 0; i < walkSteps; i++) {
      stepLogistics(walkGame, dt, [{ ...EMPTY_INPUT, moveX: 1, moveZ: 0, yaw: 0, pitch: 0 }]);
      stepLogistics(sprintGame, dt, [
        { ...EMPTY_INPUT, moveX: 1, moveZ: 0, sprint: true, yaw: 0, pitch: 0 },
      ]);
    }
    const walkDist = walkGame.players[0]!.pos.x - 12;
    const sprintDist = sprintGame.players[0]!.pos.x - 12;
    expect(sprintDist / walkDist).toBeCloseTo(T.SPRINT_MULT, 1);
    expect(sprintGame.logistics.workers[0]!.sprinting).toBe(true);
    expect(sprintGame.logistics.workers[0]!.stamina).toBeCloseTo(1 - 1 / T.SPRINT_DURATION, 2);

    // Continua segurando sprint pelos 2 s restantes (total 3 s): fôlego zera e para de correr
    for (let i = 0; i < 60; i++) {
      sprintGame.players[0]!.pos = { x: 12, z: 16 };
      stepLogistics(sprintGame, dt, [
        { ...EMPTY_INPUT, moveX: 1, moveZ: 0, sprint: true, yaw: 0, pitch: 0 },
      ]);
    }
    const w = sprintGame.logistics.workers[0]!;
    expect(w.stamina).toBeCloseTo(0, 4);
    expect(w.sprinting).toBe(false);

    // Tenta correr com fôlego < 25% (~0,8 s de recarga = 20%): ainda bloqueado
    for (let i = 0; i < 24; i++) {
      sprintGame.players[0]!.pos = { x: 12, z: 16 };
      stepLogistics(sprintGame, dt, [{ ...EMPTY_INPUT, moveX: 0, moveZ: 0, yaw: 0, pitch: 0 }]);
    }
    expect(w.stamina).toBeLessThan(T.SPRINT_RECOVER);
    stepLogistics(sprintGame, dt, [
      { ...EMPTY_INPUT, moveX: 1, moveZ: 0, sprint: true, yaw: 0, pitch: 0 },
    ]);
    expect(w.sprinting).toBe(false);

    // Recarrega até >= 25% (1 s total desde 0 = 25%): volta a correr normalmente
    for (let i = 0; i < 8; i++) {
      stepLogistics(sprintGame, dt, [{ ...EMPTY_INPUT, moveX: 0, moveZ: 0, yaw: 0, pitch: 0 }]);
    }
    expect(w.stamina).toBeGreaterThanOrEqual(T.SPRINT_RECOVER);
    stepLogistics(sprintGame, dt, [
      { ...EMPTY_INPUT, moveX: 1, moveZ: 0, sprint: true, yaw: 0, pitch: 0 },
    ]);
    expect(w.sprinting).toBe(true);

    // Parado por 4 s recarrega de 0 até 100%
    w.stamina = 0;
    w.sprinting = false;
    for (let i = 0; i < 120; i++) {
      stepLogistics(sprintGame, dt, [{ ...EMPTY_INPUT, moveX: 0, moveZ: 0, yaw: 0, pitch: 0 }]);
    }
    expect(w.stamina).toBeCloseTo(1, 3);
  });

  it("bloqueia corrida com paleteira ou empilhadeira e aumenta risco de colisão com AGV no corredor", () => {
    const { g, dt } = startPlaying(1);
    const s = g.logistics;
    const w = s.workers[0]!;
    g.players[0]!.pos = { x: 14, z: 16 };

    // Com paleteira engatada, não corre mesmo segurando sprint
    w.jack = 0;
    s.jacks[0]!.owner = 0;
    s.jacks[0]!.x = 14;
    s.jacks[0]!.z = 16;
    w.stamina = 0.8;
    stepLogistics(g, dt, [{ ...EMPTY_INPUT, moveX: 1, moveZ: 0, sprint: true, yaw: 0, pitch: 0 }]);
    expect(w.sprinting).toBe(false);
    expect(w.stamina).toBeGreaterThan(0.8);

    // Dirigindo empilhadeira, também não corre e recarrega fôlego
    w.jack = -1;
    s.jacks[0]!.owner = -1;
    w.vehicle = "empilhadeira";
    s.forklift.driver = 0;
    w.stamina = 0.5;
    stepLogistics(g, dt, [{ ...EMPTY_INPUT, moveX: 0, moveZ: -1, sprint: true, yaw: 0, pitch: 0 }]);
    expect(w.sprinting).toBe(false);
    expect(w.stamina).toBeGreaterThan(0.5);

    // A pé perto de um AGV de corredor: caminhando a 0,95 m não colide; correndo sofre infração
    w.vehicle = null;
    s.forklift.driver = -1;
    w.stamina = 1;
    const agv = s.delivery.aisleAgvs[0]!;
    agv.active = true;
    agv.pauseT = 0;
    agv.lastHit = {};
    const distBetweenRadii = (T.AISLE_AGV_HIT_RADIUS + T.SPRINT_AGV_HIT_RADIUS) / 2;
    g.players[0]!.pos = { x: agv.x + distBetweenRadii, z: agv.z };

    const infBefore = g.extra.infractions;
    stepLogistics(g, dt, [{ ...EMPTY_INPUT, moveX: 0, moveZ: 1, yaw: 0, pitch: 0 }]);
    expect(g.extra.infractions).toBe(infBefore);

    // Reposiciona no mesmo afastamento e corre: AGV acerta e registra infração
    agv.pauseT = 0;
    g.players[0]!.pos = { x: agv.x + distBetweenRadii, z: agv.z };
    stepLogistics(g, dt, [{ ...EMPTY_INPUT, moveX: 0, moveZ: 1, sprint: true, yaw: 0, pitch: 0 }]);
    expect(g.extra.infractions).toBe(infBefore + 1);
    expect(w.sprinting).toBe(false);
  });

  it("permite olhar livremente dirigindo a empilhadeira e recentraliza com lookReset", () => {
    const { g, dt } = startPlaying(1);
    const s = g.logistics;
    const w = s.workers[0]!;
    w.vehicle = "empilhadeira";
    s.forklift.driver = 0;
    w.yaw = 0;
    w.pitch = 0;

    // Move a empilhadeira e olha simultaneamente
    stepLogistics(g, dt, [{ ...EMPTY_INPUT, moveZ: -1, lookX: -120, lookY: -60 }]);
    expect(w.yaw).toBeGreaterThan(0);
    expect(w.pitch).toBeGreaterThan(0);

    // Sem entrada de olhar, preserva os ângulos (sem retorno automático)
    const heldYaw = w.yaw;
    const heldPitch = w.pitch;
    stepLogistics(g, dt, [{ ...EMPTY_INPUT, moveZ: -1 }]);
    expect(w.yaw).toBeCloseTo(heldYaw, 6);
    expect(w.pitch).toBeCloseTo(heldPitch, 6);

    // Acionando lookReset volta ao centro (0, 0)
    stepLogistics(g, dt, [{ ...EMPTY_INPUT, moveZ: -1, lookReset: true }]);
    expect(w.yaw).toBe(0);
    expect(w.pitch).toBe(0);
  });
});
