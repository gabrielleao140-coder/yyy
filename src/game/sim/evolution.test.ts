import { describe, expect, it } from "vitest";
import { createGame, makeItem, movePlayer, step, stepPowerPanel, tileAt } from "./game";
import { LEVEL_1 } from "./level1";
import { LEVEL_2 } from "./level2";
import {
  boardCargo,
  configureRun,
  evolutionSummary,
  infraction,
  protectStation,
  stepEvolution,
  workSpeed,
} from "./evolution";
import { normalizeNames, purchase, defaultProgress } from "../progress";
import { contractTarget, getMissions } from "../missions";
import { stepCleaning } from "./cleaning";
import {
  configureWarehouseStock,
  getWarehouseStockSummary,
  nearestTargetPosition,
  stepLogistics,
} from "./logistics";
import {
  buildMagneticPath,
  configureFleet,
  dispatchFromTerminal,
  setAgvRoute,
  stepModalShipments,
  stepWarehouseRun,
  warehouseWorker,
} from "./warehouse";
import { EMPTY_INPUT } from "./types";
import {
  AGV_CONTROL,
  AGV_ROUTE_OPTIONS,
  AGV_ROUTES,
  HALL,
  HALL_WALL,
  MODAL_STATIONS,
  TERMINAL_POINT,
  TERMINAL_STAGING,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  YARD,
  ZONE_LIST,
  ZONES,
  warehouseGrid,
} from "./warehouseWorld";

describe("Turno Caótico", () => {
  it("limita a quatro jogadores locais", () =>
    expect(createGame(LEVEL_1, 5).players).toHaveLength(4));
  it("nomes têm 12 caracteres, trim, padrões e sufixo de duplicação", () => {
    expect(normalizeNames([" ", ""])).toEqual(["Lumi", "Beni", "Lumi 2", "Beni 2"]);
    expect(normalizeNames([" Ana ", "Ana"])).toEqual(["Ana", "Ana (2)", "Lumi 2", "Beni 2"]);
    expect(normalizeNames(["abcdefghijklmnop", "Beni"])[0]).toBe("abcdefghijkl");
  });
  it("cada jogador tem três slots vazios até pegar EPIs", () =>
    expect(createGame(LEVEL_1, 1).extra.workers[0]?.equipment).toEqual({
      luvas: 0,
      mascara: 0,
      botas: 0,
    }));
  it("sem proteção conta infração sem bloquear movimento ou operação", () => {
    const g = createGame(LEVEL_1, 1);
    const t = g.tiles.find((t) => t.kind === "press");
    if (!t) throw Error("prensa");
    protectStation(g, 0, t);
    expect(g.extra.infractions).toBe(1);
    expect(g.players[0]?.stunT).toBe(0);
  });
  it("três infrações apagam a zona e quatro provocam apagão breve", () => {
    const g = createGame(LEVEL_1, 2);
    for (let i = 0; i < 3; i++) infraction(g, 0, 1, 3, "teste");
    expect(g.extra.zones.find((z) => z.x === 1 && z.z === 3)?.state).toBe("apagada");
    infraction(g, 0, 1, 3, "teste");
    expect(g.extra.blackout).toBe(6);
  });
  it("bateria reserva reduz duração de apagão", () => {
    const g = createGame(LEVEL_1, 2);
    g.extra.modules.bateria = 2;
    for (let i = 0; i < 4; i++) infraction(g, 0, 1, 3, "teste");
    expect(g.extra.blackout).toBe(4);
  });
  it("scanner abre janela de 8s e entrega só após transferência de 4s", () => {
    const g = createGame(LEVEL_1, 1);
    g.phase = "playing";
    const dock = g.tiles.find((t) => t.kind === "dock" && t.color === "azul");
    if (!dock) throw Error("doca");
    g.orders = [
      { id: 99, product: "lanterna", color: "azul", timeLeft: 80, total: 80, vip: false },
    ];
    expect(
      boardCargo(g, dock, makeItem(g, "caixa", { product: "lanterna", label: "azul" }), 0),
    ).toBe(true);
    expect(g.extra.docks[0]?.left).toBe(8);
    expect(g.stats.delivered).toBe(0);
    for (let i = 0; i < 81; i++) step(g, 0.05, []);
    expect(g.stats.delivered).toBe(1);
    expect(g.extra.coins).toBe(12);
    expect(g.extra.workers[0]?.delivered).toBe(1);
  });
  it("carga atrasada retorna e conta infração atribuída", () => {
    const g = createGame(LEVEL_1, 1);
    g.phase = "playing";
    const dock = g.tiles.find((t) => t.kind === "dock");
    if (!dock?.color) throw Error("doca");
    g.orders = [
      { id: 99, product: "lanterna", color: dock.color, timeLeft: 80, total: 80, vip: false },
    ];
    const item = makeItem(g, "caixa", { product: "lanterna", label: dock.color });
    boardCargo(g, dock, item, 0);
    const cargo = g.extra.docks[0]?.cargo[0];
    if (!cargo) throw Error("carga");
    cargo.remaining = 20;
    for (let i = 0; i < 161; i++) step(g, 0.05, []);
    expect(g.extra.missed).toBe(1);
    expect(dock.item?.id).toBe(item.id);
    expect(g.extra.workers[0]?.infractions).toBeGreaterThanOrEqual(1);
  });
  it("fases têm modalidades e multiplicadores crescentes", () => {
    expect([LEVEL_1, LEVEL_2].map((l) => l.mode)).toEqual(["production", "warehouse"]);
    expect([LEVEL_1, LEVEL_2].map((l) => l.logistics?.coinMultiplier)).toEqual([1, 1.25]);
  });
  it("dois jogadores dobram a meta e cada turno tem três missões", () => {
    expect(contractTarget(1, 1)).toBe(4);
    expect(contractTarget(1, 2)).toBe(8);
    expect(
      getMissions(
        { delivered: 0, maxCombo: 0, infractions: 1, early: 0, lightsOff: 0, allLightsOn: true },
        1,
        1,
      ),
    ).toHaveLength(3);
  });
  it("compra de módulo só desconta saldo suficiente e preserva teto de três níveis", () => {
    const p = defaultProgress();
    expect(purchase(p, "turbo")).toEqual(p);
    p.coins = 150;
    expect(purchase(p, "turbo").coins).toBe(30);
    expect(purchase(p, "turbo").modules.turbo).toBe(1);
  });
  it("EPIs só ficam ativos após equipar no armário com bônus fixo de ×1,3", () => {
    const g = createGame(LEVEL_1, 1);
    configureRun(g, {
      names: ["Teste"],
      modules: { turbo: 0, bateria: 0, drone: 0, kanban: 0 },
      reduced: true,
    });
    const p = g.players[0]!;
    const press = g.tiles.find((t) => t.kind === "press")!;
    const weld = g.tiles.find((t) => t.kind === "weld")!;
    const assembly = g.tiles.find((t) => t.kind === "assembly")!;
    const cabinet = g.tiles.find((t) => t.kind === "cabinet")!;

    expect(g.extra.workers[0]?.name).toBe("Teste");
    expect(g.extra.workers[0]?.equipment).toEqual({ luvas: 0, mascara: 0, botas: 0 });

    // Sem EPI: velocidade ×1,0 e infração registrada
    p.working = true;
    p.target = weld.z * g.w + weld.x;
    expect(workSpeed(g, weld)).toBeCloseTo(1);
    protectStation(g, 0, weld);
    expect(g.extra.infractions).toBe(1);
    g.extra.workers[0]!.slowUntil = 0;

    // Equipa os três EPIs no armário (tile "cabinet")
    p.working = false;
    p.target = cabinet.z * g.w + cabinet.x;
    stepEvolution(g, 0.05, [{ ...EMPTY_INPUT, interactPressed: true }]);
    expect(g.extra.workers[0]?.equipment).toEqual({ luvas: 1, mascara: 1, botas: 1 });

    // Com EPI: sem infração e velocidade ×1,3 em press, weld e assembly
    for (const station of [press, weld, assembly]) {
      p.working = true;
      p.target = station.z * g.w + station.x;
      protectStation(g, 0, station);
      expect(workSpeed(g, station)).toBeCloseTo(1.3);
    }
    expect(g.extra.infractions).toBe(1);
  });
  it("limpeza demora 1,5 s e dá 5 coins ao concluir", () => {
    const g = createGame(LEVEL_1, 1);
    const p = g.players[0];
    if (!p) throw Error("jogador");
    g.oil.push({ x: p.pos.x, z: p.pos.z, t: 30 });
    stepCleaning(g, p, { ...EMPTY_INPUT, contextPressed: true }, 0.5);
    stepCleaning(g, p, EMPTY_INPUT, 0.5);
    expect(g.oil).toHaveLength(1);
    expect(g.extra.coins).toBe(0);
    stepCleaning(g, p, EMPTY_INPUT, 0.5);
    expect(g.oil).toHaveLength(0);
    expect(g.extra.coins).toBe(5);
  });
  it("movimento cancela limpeza sem retirar óleo nem dar bônus", () => {
    const g = createGame(LEVEL_1, 1);
    const p = g.players[0];
    if (!p) throw Error("jogador");
    g.oil.push({ x: p.pos.x, z: p.pos.z, t: 30 });
    stepCleaning(g, p, { ...EMPTY_INPUT, interactPressed: true }, 0.5);
    stepCleaning(g, p, { ...EMPTY_INPUT, moveX: 1 }, 0.05);
    expect(p.cleaning).toBeNull();
    expect(g.oil).toHaveLength(1);
    expect(g.oil[0]?.cleanProgress).toBe(0);
    expect(g.extra.coins).toBe(0);
  });
  it("cada poça admite um único jogador limpando", () => {
    const g = createGame(LEVEL_1, 2);
    const a = g.players[0];
    const b = g.players[1];
    if (!a || !b) throw Error("jogadores");
    b.pos = { ...a.pos };
    g.oil.push({ x: a.pos.x, z: a.pos.z, t: 30 });
    stepCleaning(g, a, { ...EMPTY_INPUT, contextPressed: true }, 0.1);
    expect(stepCleaning(g, b, { ...EMPTY_INPUT, contextPressed: true }, 0.1)).toBe(false);
    expect(g.oil[0]?.cleaner).toBe(0);
  });
  it("corredores têm pelo menos 3 tiles e os 4 modais ficam na área externa (YARD)", () => {
    expect(ZONES.bloco.x0 - ZONES.recebimento.x1 - 1).toBeGreaterThanOrEqual(3);
    expect(ZONES.portaPaletes.x0 - ZONES.bloco.x1 - 1).toBeGreaterThanOrEqual(3);
    expect(ZONES.expedicao.z0 - ZONES.bloco.z1 - 1).toBeGreaterThanOrEqual(3);
    expect(ZONES.expedicao.z0 - ZONES.portaPaletes.z1 - 1).toBeGreaterThanOrEqual(3);
    for (const st of Object.values(MODAL_STATIONS)) {
      expect(st.x).toBeGreaterThan(HALL_WALL.east);
      expect(st.x).toBeGreaterThanOrEqual(YARD.x0);
      expect(st.x).toBeLessThanOrEqual(YARD.x1);
      expect(st.z).toBeGreaterThanOrEqual(YARD.z0);
      expect(st.z).toBeLessThanOrEqual(YARD.z1);
    }
  });
  it("terminal de distribuição abre na zona Expedição, lê estoque real e fecha no Esc", () => {
    const g = createGame(LEVEL_2, 2);
    g.phase = "playing";
    configureWarehouseStock(g, { lanterna: 3, radio: 2, controle: 1 });
    const summary = getWarehouseStockSummary(g);
    expect(summary.lanterna.total + summary.radio.total + summary.controle.total).toBeGreaterThan(
      0,
    );

    const a = g.players[0]!;
    const b = g.players[1]!;
    a.pos = { x: TERMINAL_POINT.x - 0.8, z: TERMINAL_POINT.z };
    b.pos = { x: 10, z: 12 };

    // J1 perto do terminal abre o painel; J2 longe não abre
    expect(warehouseWorker(g, a, { ...EMPTY_INPUT, interactPressed: true }, 0.05)).toBe(true);
    expect(warehouseWorker(g, b, { ...EMPTY_INPUT, interactPressed: true }, 0.05)).toBe(false);
    expect(g.logistics.delivery.terminalUsers[0]).toBe(true);
    expect(g.logistics.delivery.terminalUsers[1]).toBe(false);

    // Fechamento via Esc (terminalClose) libera o jogador
    expect(warehouseWorker(g, a, { ...EMPTY_INPUT, terminalClose: true }, 0.05)).toBe(true);
    expect(g.logistics.delivery.terminalUsers[0]).toBe(false);
  });
  it("AGV ausente no nível 0, não desbloqueia na partida e alterna rotas no painel quando ativo", () => {
    const g = createGame(LEVEL_2, 1);
    g.stats.delivered = 3;
    stepWarehouseRun(g, 0.05);
    expect(g.logistics.delivery.agvLevel).toBe(0);
    const p = g.players[0];
    const c = g.logistics.cargo[0];
    if (!p || !c) throw Error("jogador");
    p.pos = { x: AGV_CONTROL.x + 1, z: AGV_CONTROL.z - 1 };
    g.extra.coins = 500;
    warehouseWorker(g, p, { ...EMPTY_INPUT, contextPressed: true }, 0.05);
    expect(g.logistics.delivery.agvLevel).toBe(0);
    expect(g.logistics.delivery.agvRoute).toBe(0);
    expect(g.extra.coins).toBe(500);
    // Sem AGV adquirido, nenhuma carga é coletada automaticamente
    for (let i = 0; i < 40; i++) stepWarehouseRun(g, 0.05);
    expect(c.holder).toBeNull();
    configureRun(g, {
      names: ["Lumi"],
      modules: { turbo: 0, bateria: 0, drone: 0, kanban: 0 },
      reduced: false,
      agv: 1,
    });
    expect(g.logistics.delivery.agvLevel).toBe(1);
    // No painel AGV_CONTROL, o jogador alterna entre as 3 rotas sem gastar coins nem mudar nível
    warehouseWorker(g, p, { ...EMPTY_INPUT, interactPressed: true }, 0.05);
    expect(g.logistics.delivery.agvRoute).toBe(1);
    warehouseWorker(g, p, { ...EMPTY_INPUT, interactPressed: true }, 0.05);
    expect(g.logistics.delivery.agvRoute).toBe(2);
    warehouseWorker(g, p, { ...EMPTY_INPUT, interactPressed: true }, 0.05);
    expect(g.logistics.delivery.agvRoute).toBe(0);
    expect(g.logistics.delivery.agvLevel).toBe(1);
    expect(g.extra.coins).toBe(500);
    const g1 = createGame(LEVEL_1, 1);
    configureFleet(g1, 2);
    expect(g1.logistics.delivery.agvLevel).toBe(0);
  });
  it("AGV para diante de personagem e AGV de corredor sem empurrar e retoma após desobstrução", () => {
    const g = createGame(LEVEL_2, 1);
    configureFleet(g, 1);
    const a = g.logistics.delivery.agvs[0];
    const p = g.players[0];
    const aisle = g.logistics.delivery.aisleAgvs[0];
    if (!a || !p || !aisle) throw Error("AGV");
    a.mode = "to_drop";
    a.waiting = 0;
    a.x = 7.5;
    a.z = 11.5;
    a.path = [{ x: 15.0, z: 11.5 }];
    a.waypoint = 0;
    // Bloqueio por personagem: para sem empurrar
    p.pos = { x: 8.2, z: 11.5 };
    stepWarehouseRun(g, 0.05);
    expect(a.x).toBe(7.5);
    expect(a.stopped).toBe(true);
    expect(p.pos.x).toBe(8.2);
    // Personagem sai, AGV de corredor entra na frente: também dá passagem
    p.pos = { x: ZONES.expedicao.x0, z: ZONES.expedicao.z0 };
    aisle.active = true;
    aisle.x = 8.4;
    aisle.z = 11.5;
    stepWarehouseRun(g, 0.05);
    expect(a.x).toBe(7.5);
    expect(a.stopped).toBe(true);
    // Pista livre: retoma o avanço
    aisle.x = 40;
    aisle.z = 16.5;
    stepWarehouseRun(g, 0.05);
    expect(a.x).toBeGreaterThan(7.5);
    expect(a.stopped).toBe(false);
  });
  it("olhar para a direita aumenta yaw e olhar para baixo reduz pitch para qualquer jogador", () => {
    const g = createGame(LEVEL_2, 4);
    g.phase = "playing";
    step(g, 0.05, [
      { ...EMPTY_INPUT, lookX: 100, lookY: 100 },
      { ...EMPTY_INPUT, lookX: -40, lookY: 50 },
      { ...EMPTY_INPUT, lookX: 80, lookY: 0 },
      { ...EMPTY_INPUT, lookX: 0, lookY: -50 },
    ]);
    expect(g.logistics.workers[0]?.yaw).toBeCloseTo(0.25);
    expect(g.logistics.workers[0]?.pitch).toBeCloseTo(-0.2);
    expect(g.logistics.workers[1]?.yaw).toBeCloseTo(-0.1);
    expect(g.logistics.workers[1]?.pitch).toBeCloseTo(-0.1);
    expect(g.logistics.workers[2]?.yaw).toBeCloseTo(0.2);
    expect(g.logistics.workers[3]?.pitch).toBeCloseTo(0.1);
  });
  it("AGV coleta sozinho no Recebimento e armazena cada produto no setor correto pela regra da Fase 2", () => {
    const g = createGame(LEVEL_2, 1, 77);
    configureFleet(g, 1);
    // Afasta jogador e equipamentos para fora do caminho
    const p = g.players[0];
    if (p) p.pos = { x: 4, z: 26 };
    // Rota 0 (Via Bloco): armazena no Bloco respeitando produto (A/B/C) e LIFO
    const initialStored = g.logistics.cargo.filter((c) => c.storedOnce && c.slot >= 0).length;
    for (let i = 0; i < 500; i++) stepWarehouseRun(g, 0.05);
    const storedCargos = g.logistics.cargo.filter((c) => c.storedOnce && c.slot >= 0);
    expect(g.logistics.stored).toBeGreaterThanOrEqual(2);
    expect(g.logistics.stored).toBe(storedCargos.length - initialStored);
    for (const c of storedCargos) {
      const slot = g.logistics.slots[c.slot];
      expect(slot).toBeDefined();
      expect(slot?.product).toBe(c.product);
      expect(slot?.kind).toBe("bloco");
      expect(slot?.level).toBe(0);
      expect(slot?.cargo).toBe(c.id);
    }
    expect(g.extra.coins).toBeGreaterThan(0);

    // Rota 1 (Via Corredor 1): armazena no Porta-paletes no corredor da cor do produto
    const gRack = createGame(LEVEL_2, 1, 77);
    const initialRackIds = new Set(
      gRack.logistics.cargo.filter((c) => c.storedOnce && c.slot >= 0).map((c) => c.id),
    );
    configureFleet(gRack, 1);
    setAgvRoute(gRack, 1);
    if (gRack.players[0]) gRack.players[0].pos = { x: 4, z: 26 };
    for (let i = 0; i < 600; i++) stepWarehouseRun(gRack, 0.05);
    const rackStored = gRack.logistics.cargo.filter(
      (c) => c.storedOnce && c.slot >= 0 && !initialRackIds.has(c.id),
    );
    expect(rackStored.length).toBeGreaterThanOrEqual(2);
    for (const c of rackStored) {
      const slot = gRack.logistics.slots[c.slot];
      expect(slot?.kind).toBe("portaPaletes");
      expect(slot?.product).toBe(c.product);
    }
  });
  it("rotas magnéticas permanecem nas áreas demarcadas (ZONES) e evoluem eficiência nos níveis 1, 2 e 3", () => {
    expect(AGV_ROUTE_OPTIONS).toHaveLength(3);
    expect(AGV_ROUTES).toHaveLength(3);
    const inAnyZoneOrCorridor = (x: number, z: number) => {
      const inZone = ZONE_LIST.some(
        (zr) => x >= zr.x0 - 0.5 && x <= zr.x1 + 0.5 && z >= zr.z0 - 0.5 && z <= zr.z1 + 0.5,
      );
      if (inZone) return true;
      // Permite apenas cruzamentos nos 3 corredores que separam as zonas
      const vertical1 = x > ZONES.recebimento.x1 && x < ZONES.bloco.x0 && z >= 3 && z <= 15;
      const vertical2 = x > ZONES.bloco.x1 && x < ZONES.portaPaletes.x0 && z >= 3 && z <= 15;
      const central =
        z > ZONES.portaPaletes.z1 &&
        z < ZONES.expedicao.z0 &&
        x >= ZONES.portaPaletes.x0 &&
        x <= ZONES.portaPaletes.x1;
      return vertical1 || vertical2 || central;
    };
    for (const route of AGV_ROUTE_OPTIONS) {
      const pathToRack = buildMagneticPath(route.pickup, { x: 34, z: 9 }, route);
      const pathToStage = buildMagneticPath({ x: 34, z: 9 }, TERMINAL_STAGING.slots[0]!, route);
      for (const pt of [...route.floorPath, ...pathToRack, ...pathToStage]) {
        expect(inAnyZoneOrCorridor(pt.x, pt.z)).toBe(true);
      }
    }

    const runLevel = (agvLevel: number) => {
      const g = createGame(LEVEL_2, 1, 515);
      configureFleet(g, agvLevel);
      if (g.players[0]) g.players[0].pos = { x: 4, z: 24 };
      g.logistics.forklift.x = 15;
      g.logistics.forklift.z = 22;
      for (let i = 0; i < 800; i++) stepWarehouseRun(g, 0.05); // 40 s
      const staged = g.logistics.cargo.filter((c) => c.status === "embarque");
      return {
        g,
        stored: g.logistics.stored,
        stagedCount: staged.length,
        firstStagedProduct: staged[0]?.product,
      };
    };
    const lv1 = runLevel(1);
    const lv2 = runLevel(2);
    const lv3 = runLevel(3);
    expect(lv1.stored).toBeGreaterThanOrEqual(3);
    expect(lv2.stored).toBeGreaterThan(lv1.stored);
    // Nível 3: AGV 2 prepara paletes no embarque do Terminal (TERMINAL_STAGING)
    expect(lv3.stagedCount).toBeGreaterThan(0);
    expect(lv3.firstStagedProduct).toBeDefined();
    // Expedir palete preparado pelo AGV 2 concede bônus em coins e velocidade
    const res = dispatchFromTerminal(lv3.g, 0, lv3.firstStagedProduct!, 1, "rodoviario");
    expect(res.ok).toBe(true);
    expect(lv3.g.logistics.delivery.activeShipments[0]?.stagedBonusCoins).toBeGreaterThan(0);
  });
  it("todo ponto de ZONES está dentro de HALL e nenhuma zona se sobrepõe", () => {
    expect(WORLD_WIDTH).toBe(62);
    expect(WORLD_HEIGHT).toBe(34);
    expect(LEVEL_2.grid).toHaveLength(WORLD_HEIGHT);
    expect(LEVEL_2.grid[0]).toHaveLength(WORLD_WIDTH);
    for (const z of ZONE_LIST) {
      for (let x = z.x0; x <= z.x1; x++) {
        for (let zz = z.z0; zz <= z.z1; zz++) {
          expect(x).toBeGreaterThanOrEqual(HALL.x0);
          expect(x).toBeLessThanOrEqual(HALL.x1);
          expect(zz).toBeGreaterThanOrEqual(HALL.z0);
          expect(zz).toBeLessThanOrEqual(HALL.z1);
        }
      }
    }
    for (let i = 0; i < ZONE_LIST.length; i++) {
      for (let j = i + 1; j < ZONE_LIST.length; j++) {
        const a = ZONE_LIST[i]!;
        const b = ZONE_LIST[j]!;
        const separated = a.x1 < b.x0 || b.x1 < a.x0 || a.z1 < b.z0 || b.z1 < a.z0;
        expect(separated).toBe(true);
      }
    }
  });
  it("caminhos livres na grade entre todas as zonas e parede leste bloqueia saída para o pátio", () => {
    const grid = warehouseGrid();
    const bfs = (sx: number, sz: number) => {
      const seen = new Set<string>([`${sx},${sz}`]);
      const queue: [number, number][] = [[sx, sz]];
      while (queue.length) {
        const [x, z] = queue.shift()!;
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const nx = x + dx;
          const nz = z + dz;
          const key = `${nx},${nz}`;
          if (seen.has(key)) continue;
          if (grid[nz]?.[nx] !== ".") continue;
          seen.add(key);
          queue.push([nx, nz]);
        }
      }
      return seen;
    };
    const start = { x: ZONES.recebimento.x0 + 1, z: ZONES.recebimento.z0 + 1 };
    const reachable = bfs(start.x, start.z);
    for (const target of [
      { x: ZONES.bloco.x0 + 1, z: ZONES.bloco.z0 + 1 },
      { x: ZONES.portaPaletes.x0 + 1, z: ZONES.portaPaletes.z0 + 1 },
      { x: ZONES.expedicao.x0 + 1, z: ZONES.expedicao.z0 + 1 },
      { x: Math.round(TERMINAL_POINT.x), z: Math.round(TERMINAL_POINT.z) },
    ]) {
      expect(reachable.has(`${target.x},${target.z}`)).toBe(true);
    }
    // Parede leste inteira fechada na colisão (ninguém sai do galpão para a Área de Modais)
    for (let z = HALL.z0; z <= HALL.z1; z++) {
      expect(grid[z]?.[HALL_WALL.east]).toBe("#");
    }
    for (const st of Object.values(MODAL_STATIONS)) {
      expect(reachable.has(`${Math.round(st.x)},${Math.round(st.z)}`)).toBe(false);
    }
  });
  it("fase 2 inicia válida com 1 a 4 jogadores nos pontos de partida", () => {
    for (const count of [1, 2, 3, 4]) {
      const g = createGame(LEVEL_2, count);
      expect(g.players).toHaveLength(count);
      const keys = new Set<string>();
      for (const p of g.players) {
        expect(p.pos.x).toBeGreaterThanOrEqual(HALL.x0);
        expect(p.pos.x).toBeLessThanOrEqual(HALL.x1);
        expect(p.pos.z).toBeGreaterThanOrEqual(HALL.z0);
        expect(p.pos.z).toBeLessThanOrEqual(HALL.z1);
        const t = g.tiles[Math.round(p.pos.z) * g.w + Math.round(p.pos.x)];
        expect(t?.kind).toBe("floor");
        keys.add(`${p.pos.x},${p.pos.z}`);
      }
      expect(keys.size).toBe(count);
      step(g, 0.05, []);
    }
  });

  it("configureWarehouseStock distribui por produto, preserva estoque da Fase 1 e garante paletes no recebimento", () => {
    const g = createGame(LEVEL_2, 1);
    configureWarehouseStock(g, { lanterna: 1, radio: 0, controle: 0 });
    expect(g.logistics.cargo.length).toBeGreaterThanOrEqual(8);
    expect(getWarehouseStockSummary(g).lanterna.total).toBe(1);
    expect(
      g.logistics.cargo.filter((c) => c.status === "recebimento").length,
    ).toBeGreaterThanOrEqual(6);

    configureWarehouseStock(g, { lanterna: 4, radio: 3, controle: 2 });
    const summary = getWarehouseStockSummary(g);
    expect(summary.lanterna.total).toBe(4);
    expect(summary.radio.total).toBe(3);
    expect(summary.controle.total).toBe(2);
    expect(
      g.logistics.cargo.filter((c) => c.status === "recebimento").length,
    ).toBeGreaterThanOrEqual(6);
  });

  it("paleteira só pega o próprio produto e empilhadeira aceita qualquer produto", () => {
    const g = createGame(LEVEL_2, 1);
    g.phase = "playing";
    const s = g.logistics;
    const lanternaJackIdx = s.jacks.findIndex((j) => j.product === "lanterna");
    const jack = s.jacks[lanternaJackIdx];
    const p = g.players[0];
    if (lanternaJackIdx < 0 || !jack || !p) throw Error("paleteira");

    const radioCargo = s.cargo.find((c) => c.product === "radio" && c.status === "recebimento");
    if (!radioCargo) throw Error("radio");
    radioCargo.x = 6;
    radioCargo.z = 20;
    s.workers[0]!.jack = lanternaJackIdx;
    jack.owner = 0;
    p.pos = { x: 5.0, z: 20 };
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: Math.PI / 2, pitch: 0, pick: true }]);
    expect(jack.cargo).toBe(-1);
    expect(g.extra.notices.some((n) => n.text.includes("Esta paleteira é do produto"))).toBe(true);

    // Empilhadeira pega qualquer produto ao apertar pick alinhada e parada
    s.workers[0]!.jack = -1;
    jack.owner = -1;
    s.workers[0]!.vehicle = "empilhadeira";
    s.forklift.driver = 0;
    s.forklift.forkHeight = 0.2;
    s.forklift.x = 5;
    s.forklift.z = 20;
    s.forklift.heading = Math.PI / 2;
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(s.forklift.cargo).toBe(radioCargo.id);
  });

  it("bloco aplica LIFO, bloqueia produto errado e exige garfo > 0,9 no nível 2", () => {
    const g = createGame(LEVEL_2, 1);
    g.phase = "playing";
    const s = g.logistics;
    const p = g.players[0]!;
    configureWarehouseStock(g, { lanterna: 5, radio: 3, controle: 2 });
    // Limpa estoque inicial pré-alocado para testar as regras LIFO da coluna 1 do Bloco A do zero
    for (const q of s.slots) q.cargo = -1;
    for (const c of s.cargo) {
      c.slot = -1;
      c.status = "recebimento";
      c.storedOnce = false;
    }
    const lanterns = s.cargo.filter((c) => c.product === "lanterna" && c.status === "recebimento");
    const radio = s.cargo.find((c) => c.product === "radio" && c.status === "recebimento")!;
    const backSlot = s.slots.find(
      (q) =>
        q.kind === "bloco" &&
        q.product === "lanterna" &&
        q.col === 1 &&
        q.depth === 3 &&
        q.level === 0,
    )!;
    const midSlot = s.slots.find(
      (q) =>
        q.kind === "bloco" &&
        q.product === "lanterna" &&
        q.col === 1 &&
        q.depth === 2 &&
        q.level === 0,
    )!;
    const backTopSlot = s.slots.find(
      (q) =>
        q.kind === "bloco" &&
        q.product === "lanterna" &&
        q.col === 1 &&
        q.depth === 3 &&
        q.level === 1,
    )!;

    // Produto errado no Bloco A dá penalidade ao tentar guardar
    s.workers[0]!.vehicle = "empilhadeira";
    s.forklift.driver = 0;
    s.forklift.forkHeight = 0.2;
    s.forklift.cargo = radio.id;
    radio.holder = { type: "forklift", id: 0 };
    s.forklift.x = backSlot.x - 1;
    s.forklift.z = backSlot.z;
    s.forklift.heading = Math.PI / 2;
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(g.extra.infractions).toBe(1);
    expect(backSlot.cargo).toBe(-1);

    // Guarda lanterna no fundo 3 (nível 1) com empilhadeira (garfo baixo) ao apertar pick
    s.forklift.cargo = lanterns[0]!.id;
    radio.holder = null;
    lanterns[0]!.holder = { type: "forklift", id: 0 };
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(backSlot.cargo).toBe(lanterns[0]!.id);

    // Tentativa de colocar no nível 2 sem levantar garfo (> 0,9) bloqueia e emite aviso
    lanterns[1]!.holder = { type: "forklift", id: 0 };
    s.forklift.cargo = lanterns[1]!.id;
    s.forklift.forkHeight = 0.85;
    s.forklift.x = backTopSlot.x - 1;
    s.forklift.z = backTopSlot.z;
    // Simula ocupação do nível 1 no porta-paletes para isolar o nível 2
    const rackL2 = s.slots.find(
      (q) => q.kind === "portaPaletes" && q.product === "lanterna" && q.bay === 1 && q.level === 1,
    )!;
    const rackL1 = s.slots.find(
      (q) => q.kind === "portaPaletes" && q.product === "lanterna" && q.bay === 1 && q.level === 0,
    )!;
    rackL1.cargo = 999;
    s.forklift.x = rackL2.x;
    s.forklift.z = rackL2.z + 1.9;
    s.forklift.heading = Math.PI;
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(rackL2.cargo).toBe(-1);

    // Com garfo > 0,9 armazena no nível 2 do porta-paletes
    s.forklift.forkHeight = 1.05;
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(rackL2.cargo).toBe(lanterns[1]!.id);

    // LIFO no bloco: preenche fundo 2 (na frente do fundo 3) e tenta retirar o fundo 3 antes -> bloqueado
    s.forklift.forkHeight = 0.2;
    s.forklift.cargo = lanterns[2]!.id;
    lanterns[2]!.holder = { type: "forklift", id: 0 };
    s.forklift.x = midSlot.x - 1;
    s.forklift.z = midSlot.z;
    s.forklift.heading = Math.PI / 2;
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(midSlot.cargo).toBe(lanterns[2]!.id);

    // Tenta retirar fundo 3 enquanto fundo 2 está na frente com paleteira de lanterna
    const lanternaJackIdx = s.jacks.findIndex((j) => j.product === "lanterna");
    const j = s.jacks[lanternaJackIdx]!;
    s.workers[0]!.vehicle = null;
    s.forklift.driver = -1;
    s.workers[0]!.jack = lanternaJackIdx;
    j.owner = 0;
    p.pos = { x: backSlot.x - 1.1, z: backSlot.z };
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: Math.PI / 2, pitch: 0, pick: true }]);
    expect(j.cargo).toBe(-1);
    expect(g.extra.notices.some((n) => n.text.includes("LIFO"))).toBe(true);

    // Retira fundo 2 primeiro, depois consegue retirar fundo 3
    p.pos = { x: midSlot.x - 1.1, z: midSlot.z };
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: Math.PI / 2, pitch: 0, pick: true }]);
    expect(j.cargo).toBe(lanterns[2]!.id);

    j.cargo = -1;
    lanterns[2]!.holder = null;
    p.pos = { x: backSlot.x - 1.1, z: backSlot.z };
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: Math.PI / 2, pitch: 0, pick: true }]);
    expect(j.cargo).toBe(lanterns[0]!.id);
  });

  it("expedição pelo terminal exige estoque realmente armazenado e desloca até a estação do modal", () => {
    const g = createGame(LEVEL_2, 1);
    g.phase = "playing";
    g.rng = () => 0.99;
    const s = g.logistics;
    // Deixa todos os paletes apenas no recebimento (sem armazenar)
    for (const q of s.slots) q.cargo = -1;
    for (const c of s.cargo) {
      c.slot = -1;
      c.status = "recebimento";
      c.storedOnce = false;
    }

    // Sem estoque armazenado, o terminal recusa a expedição
    const fail = dispatchFromTerminal(g, 0, "lanterna", 1, "rodoviario");
    expect(fail.ok).toBe(false);
    expect(s.expedited).toBe(0);

    // Após armazenar um palete numa vaga real, o terminal expede e leva até MODAL_STATIONS
    const c = s.cargo.find((item) => item.product === "lanterna")!;
    const slot = s.slots.find(
      (q) => q.kind === "bloco" && q.product === "lanterna" && q.level === 0 && q.cargo < 0,
    )!;
    const slotIdx = s.slots.indexOf(slot);
    slot.cargo = c.id;
    c.slot = slotIdx;
    c.status = "armazenado";
    c.storedOnce = true;

    const ok = dispatchFromTerminal(g, 0, "lanterna", 1, "aeroviario");
    expect(ok.ok).toBe(true);
    expect(c.status).toBe("em_transito");
    expect(slot.cargo).toBe(-1);

    for (let i = 0; i < 40; i++) stepModalShipments(g, 0.25);
    expect(s.expedited).toBe(1);
    expect(g.stats.delivered).toBe(1);
    expect(c.status).toBe("expedido");
    expect(c.x).toBeCloseTo(MODAL_STATIONS.aeroviario.x, 1);
    expect(c.z).toBeCloseTo(MODAL_STATIONS.aeroviario.z, 1);

    // nearestTargetPosition para paleteira carregada aponta para vaga de armazenagem do produto
    const c2 = s.cargo.find((item) => item.status === "recebimento")!;
    const jackIdx = s.jacks.findIndex((j) => j.product === c2.product);
    const j = s.jacks[jackIdx]!;
    s.workers[0]!.jack = jackIdx;
    j.owner = 0;
    j.cargo = c2.id;
    c2.holder = { type: "jack", id: jackIdx };
    const target = nearestTargetPosition(g, 0);
    expect(target?.label).toBeTruthy();
  });

  it("partida simulada completa da fase 2 armazena e expede pelo terminal cumprindo a meta do contrato", () => {
    const g = createGame(LEVEL_2, 1);
    g.rng = () => 0.99;
    configureWarehouseStock(g, { lanterna: 3, radio: 3, controle: 2 });
    const s = g.logistics;
    const p = g.players[0]!;
    const dt = 1 / 30;
    const stepZero = () => step(g, dt, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0 }]);
    for (let i = 0; i < 110; i++) stepZero();
    expect(g.phase).toBe("playing");

    const walkTo = (tx: number, tz: number, stopDist = 0.45, maxSteps = 600) => {
      for (let i = 0; i < maxSteps; i++) {
        const dx = tx - p.pos.x;
        const dz = tz - p.pos.z;
        const d = Math.hypot(dx, dz);
        if (d <= stopDist) break;
        step(g, dt, [
          {
            ...EMPTY_INPUT,
            yaw: 0,
            pitch: 0,
            moveX: dx / d,
            moveZ: dz / d,
          },
        ]);
      }
    };

    const pickFace = (tx: number, tz: number) => {
      const yaw = Math.atan2(tx - p.pos.x, -(tz - p.pos.z));
      for (let i = 0; i < 6 && Math.hypot(p.vel.x, p.vel.z) >= 0.9; i++) {
        step(g, dt, [{ ...EMPTY_INPUT, yaw, pitch: 0 }]);
      }
      step(g, dt, [{ ...EMPTY_INPUT, yaw, pitch: 0, pick: true }]);
    };

    const meta = contractTarget(2, 1);
    let safety = 0;
    while (g.stats.delivered < meta && safety++ < 12) {
      // Se já houver estoque armazenado suficiente, expede pelo terminal via Aéreo
      const stock = getWarehouseStockSummary(g);
      const totalStock = stock.lanterna.total + stock.radio.total + stock.controle.total;
      if (totalStock > 0) {
        for (const prod of ["lanterna", "radio", "controle"] as const) {
          const avail = stock[prod].total;
          if (avail > 0) {
            dispatchFromTerminal(g, 0, prod, avail, "aeroviario");
          }
        }
        for (let i = 0; i < 210; i++) stepZero(); // ~7s para conclusão do modal aéreo
        if (g.stats.delivered >= meta) break;
      }

      const pallet = s.cargo.find((c) => c.status === "recebimento" && !c.holder);
      if (!pallet) break;
      const jackIdx = s.jacks.findIndex((j) => j.product === pallet.product);
      const jack = s.jacks[jackIdx]!;

      // Solta paleteira anterior se for de outro produto, sem empilhar em cima de outra já estacionada
      const curJack = s.workers[0]!.jack;
      if (curJack >= 0 && curJack !== jackIdx) {
        const crowded = (x: number, z: number) =>
          s.jacks.some((other, oi) => oi !== curJack && Math.hypot(x - other.x, z - other.z) < 2.2);
        if (crowded(p.pos.x, p.pos.z)) {
          const offsets = [
            [-2.4, 0],
            [-2.4, 2.4],
            [-2.4, -2.4],
            [0, 2.4],
            [0, -2.4],
          ] as const;
          const free = offsets.find(([ox, oz]) => !crowded(p.pos.x + ox, p.pos.z + oz)) ?? [
            -2.4, 0,
          ];
          walkTo(p.pos.x + free[0], p.pos.z + free[1], 0.35);
        }
        step(g, dt, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, interactPressed: true }]);
      }
      if (s.workers[0]!.jack !== jackIdx) {
        walkTo(jack.x, jack.z, 0.35);
        step(g, dt, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, interactPressed: true }]);
      }
      expect(s.workers[0]!.jack).toBe(jackIdx);

      // Aproxima e aperta o botão de pegar apontado para o palete
      walkTo(pallet.x, pallet.z + 1.0, 0.35);
      pickFace(pallet.x, pallet.z);
      expect(jack.cargo).toBeGreaterThan(0);
      const picked = s.cargo.find((c) => c.id === jack.cargo)!;
      expect(picked.product).toBe(pallet.product);

      // Armazena no bloco (sempre livre no corredor sul até o bloco) apertando o botão
      const slot = s.slots.find(
        (q) =>
          q.kind === "bloco" &&
          q.product === picked.product &&
          q.level === 0 &&
          q.cargo < 0 &&
          !s.slots.some(
            (b) =>
              b.kind === "bloco" &&
              b.product === q.product &&
              b.col === q.col &&
              b.depth > q.depth &&
              b.level === 0 &&
              b.cargo < 0,
          ),
      )!;
      walkTo(slot.x, slot.z + 0.9, 0.45);
      pickFace(slot.x, slot.z);
      expect(picked.storedOnce).toBe(true);
    }

    // Expira qualquer estoque armazenado remanescente e aguarda chegada
    const finalStock = getWarehouseStockSummary(g);
    for (const prod of ["lanterna", "radio", "controle"] as const) {
      if (finalStock[prod].total > 0) {
        dispatchFromTerminal(g, 0, prod, finalStock[prod].total, "aeroviario");
      }
    }
    for (let i = 0; i < 210; i++) stepZero();

    expect(g.stats.delivered).toBeGreaterThanOrEqual(meta);
    expect(s.expedited).toBeGreaterThanOrEqual(meta);
    expect(evolutionSummary(g).completed).toBe(true);
    expect(g.score).toBeGreaterThanOrEqual(LEVEL_2.stars[0]);
  });

  it("melhorias Kaizen aplicam bônus numéricos reais em estações, quadro, carga pesada e doca", () => {
    const g = createGame(LEVEL_1, 1, 2026);
    g.phase = "playing";
    const weld = tileAt(g, 2, 8)!;
    const p = g.players[0]!;
    p.working = true;
    p.target = weld.z * g.w + weld.x;

    // Bateria Reserva: workSpeed +15% / +30% / +45% (e acumula com EPI ×1,3)
    expect(workSpeed(g, weld)).toBeCloseTo(1);
    g.extra.modules.bateria = 1;
    expect(workSpeed(g, weld)).toBeCloseTo(1.15);
    g.extra.modules.bateria = 2;
    expect(workSpeed(g, weld)).toBeCloseTo(1.3);
    g.extra.modules.bateria = 3;
    expect(workSpeed(g, weld)).toBeCloseTo(1.45);
    g.extra.workers[0]!.equipment.mascara = 1;
    expect(workSpeed(g, weld)).toBeCloseTo(1.3 * 1.45);

    // Bateria Reserva Nv 3: quadro elétrico repara em 0,8 s
    const panel = g.tiles.find((t) => t.kind === "panel")!;
    for (let i = 0; i < 6; i++) infraction(g, 0, 1, 3, "teste");
    expect(g.extra.blackout).toBeGreaterThan(0);
    p.pos = { x: panel.x - 1, z: panel.z };
    p.facing = { x: 1, z: 0 };
    p.target = panel.z * g.w + panel.x;
    stepPowerPanel(g, 0.85, [{ ...EMPTY_INPUT, interact: true, interactPressed: true }]);
    expect(g.extra.blackout).toBe(0);

    // Drone de Transferência: velocidade carregando caixa pesada 0,62 → 0,75 / 0,88 / 1,00
    const heavySpeedAt = (droneLevel: number) => {
      const sim = createGame(LEVEL_1, 1, 2026);
      sim.phase = "playing";
      sim.extra.modules.drone = droneLevel;
      const worker = sim.players[0]!;
      worker.pos = { x: 3, z: 3 };
      worker.held = makeItem(sim, "caixa", { product: "radio", label: "azul" });
      for (let i = 0; i < 30; i++) movePlayer(sim, worker, { ...EMPTY_INPUT, moveX: 1 }, 0.05);
      return worker.vel.x;
    };
    expect(heavySpeedAt(1)).toBeGreaterThan(heavySpeedAt(0));
    expect(heavySpeedAt(2)).toBeGreaterThan(heavySpeedAt(1));
    expect(heavySpeedAt(3)).toBeGreaterThan(heavySpeedAt(2));
    expect(heavySpeedAt(3)).toBeCloseTo(4.4, 1);

    // Drone de Transferência: tempo de transferência na doca 4s → 3s / 2s / 1s
    for (const [lvl, expectedRemaining] of [
      [0, 4],
      [1, 3],
      [2, 2],
      [3, 1],
    ] as const) {
      const sim = createGame(LEVEL_1, 1, 2026);
      sim.phase = "playing";
      sim.extra.modules.drone = lvl;
      const dock = sim.tiles.find((t) => t.kind === "dock" && t.color === "azul")!;
      sim.orders = [
        { id: 1, product: "lanterna", color: "azul", timeLeft: 80, total: 80, vip: false },
      ];
      boardCargo(sim, dock, makeItem(sim, "caixa", { product: "lanterna", label: "azul" }), 0);
      expect(sim.extra.docks[0]?.cargo[0]?.remaining).toBeCloseTo(expectedRemaining);
    }
  });

  it("mesma semente na Fase 1: cada melhoria Kaizen (turbo, bateria, drone) entrega mais produtos", () => {
    const runProductionShift = (modules: {
      turbo: number;
      bateria: number;
      drone: number;
      kanban: number;
    }) => {
      const g = createGame(LEVEL_1, 2, 2026);
      configureRun(g, { names: ["Lumi", "Beni"], modules, reduced: false });
      g.phase = "playing";
      g.countdown = 0;
      g.extra.workers[0]!.equipment = { luvas: 1, mascara: 1, botas: 1 };
      g.extra.workers[1]!.equipment = { luvas: 1, mascara: 1, botas: 1 };
      g.oil = [];
      g.nextOilIn = 9999;

      const dt = 0.05;
      const duration = 180;
      const p1 = g.players[0]!;
      const p2 = g.players[1]!;
      const beltEnd = tileAt(g, 5, 1)!;
      const press1 = tileAt(g, 1, 3)!;
      const press2 = tileAt(g, 1, 5)!;
      const weld1 = tileAt(g, 2, 8)!;
      const assembly1 = tileAt(g, 8, 1)!;
      const assembly2 = tileAt(g, 10, 1)!;
      const packer1 = tileAt(g, 12, 1)!;
      const labelBlue = tileAt(g, 9, 8)!;
      const dockBlue = tileAt(g, 15, 3)!;
      const dockState = g.extra.docks.find((d) => d.tile === dockBlue.z * g.w + dockBlue.x)!;

      // Buffer cooperativo entre setor de peças (P1) e setor de montagem/expedição (P2)
      const readyBuffer: NonNullable<(typeof g.players)[0]["held"]>[] = [];
      let p2Phase: "idle" | "assemble" | "pack" | "walk_dock" | "board" = "idle";
      let activeAssembly = assembly1;

      const ensureOrder = () => {
        for (const prod of ["lanterna", "radio", "controle"] as const) {
          if (!g.orders.some((o) => o.product === prod && o.color === "azul")) {
            g.orders.push({
              id: g.nextOrderId++,
              product: prod,
              color: "azul",
              timeLeft: 80,
              total: 80,
              vip: false,
            });
          }
        }
      };

      const stepCount = Math.round(duration / dt);
      for (let s = 0; s < stepCount; s++) {
        ensureOrder();
        g.forklift.pauseT = 5;

        let inp1 = { ...EMPTY_INPUT };
        let inp2 = { ...EMPTY_INPUT };

        // --- Jogador 1: puxa peças do fim da esteira (5,1), abastece prensas/solda e opera solda ---
        if (beltEnd.item) {
          const it = beltEnd.item;
          if (it.kind === "chapa" && !press1.item) {
            beltEnd.item = null;
            press1.item = it;
            press1.progress = 0;
            press1.overtime = 0;
            it.owner = 0;
          } else if (it.kind === "chapa" && !press2.item) {
            beltEnd.item = null;
            press2.item = it;
            press2.progress = 0;
            press2.overtime = 0;
            it.owner = 0;
          } else if (it.kind === "placa" && !weld1.item) {
            beltEnd.item = null;
            weld1.item = it;
            weld1.progress = 0;
            it.owner = 0;
          } else if (it.kind === "bateria") {
            beltEnd.item = null;
            readyBuffer.push(it);
          }
        }

        // Retira peças prontas das prensas/solda para o buffer sem deixar a prensa travar
        for (const pr of [press1, press2]) {
          if (pr.item?.kind === "carcaca") {
            readyBuffer.push(pr.item);
            pr.item = null;
            pr.progress = 0;
            pr.overtime = 0;
          }
        }
        if (weld1.item?.kind === "placa_soldada") {
          readyBuffer.push(weld1.item);
          weld1.item = null;
          weld1.progress = 0;
        }
        if (weld1.item?.kind === "placa") {
          p1.pos = { x: weld1.x, z: weld1.z - 1 };
          p1.facing = { x: 0, z: 1 };
          p1.target = weld1.z * g.w + weld1.x;
          inp1 = { ...EMPTY_INPUT, interact: true };
        }

        // Alimenta bancadas de montagem com qualquer par válido
        const feedAssembly = (bench: typeof assembly1) => {
          if (bench.item || bench.item2) return;
          const pairs: [string, string][] = [
            ["carcaca", "bateria"],
            ["placa_soldada", "bateria"],
            ["carcaca", "placa_soldada"],
          ];
          for (const [a, b] of pairs) {
            const ia = readyBuffer.findIndex((x) => x.kind === a);
            const ib = readyBuffer.findIndex((x, idx) => idx !== ia && x.kind === b);
            if (ia >= 0 && ib >= 0) {
              const first = readyBuffer[ia]!;
              const second = readyBuffer[ib]!;
              readyBuffer.splice(Math.max(ia, ib), 1);
              readyBuffer.splice(Math.min(ia, ib), 1);
              bench.item = first;
              bench.item2 = second;
              bench.progress = 0;
              return;
            }
          }
        };
        feedAssembly(assembly1);
        feedAssembly(assembly2);

        // Transfere caixa pronta da embaladora para etiquetadora assim que estiver livre
        if (packer1.item?.kind === "caixa" && !labelBlue.item) {
          labelBlue.item = packer1.item;
          packer1.item = null;
          labelBlue.progress = 0;
        }

        // --- Jogador 2: monta, embala, etiqueta, carrega caixa pesada até a doca e embarca ---
        if (p2Phase === "idle") {
          if (labelBlue.item?.label) {
            p2.held = labelBlue.item;
            labelBlue.item = null;
            p2.pos = { x: 8.5, z: 4 };
            p2.vel = { x: 0, z: 0 };
            p2Phase = "walk_dock";
          } else if (packer1.item && packer1.item.kind !== "caixa") {
            p2Phase = "pack";
          } else if (
            !packer1.item &&
            assembly1.item &&
            !assembly1.item2 &&
            (assembly1.item.kind === "lanterna" ||
              assembly1.item.kind === "radio" ||
              assembly1.item.kind === "controle")
          ) {
            packer1.item = assembly1.item;
            assembly1.item = null;
            packer1.progress = 0;
            p2Phase = "pack";
          } else if (
            !packer1.item &&
            assembly2.item &&
            !assembly2.item2 &&
            (assembly2.item.kind === "lanterna" ||
              assembly2.item.kind === "radio" ||
              assembly2.item.kind === "controle")
          ) {
            packer1.item = assembly2.item;
            assembly2.item = null;
            packer1.progress = 0;
            p2Phase = "pack";
          } else if (assembly1.item && assembly1.item2) {
            activeAssembly = assembly1;
            p2Phase = "assemble";
          } else if (assembly2.item && assembly2.item2) {
            activeAssembly = assembly2;
            p2Phase = "assemble";
          }
        }

        if (p2Phase === "assemble") {
          if (activeAssembly.item && activeAssembly.item2) {
            p2.pos = { x: activeAssembly.x, z: activeAssembly.z + 1 };
            p2.facing = { x: 0, z: -1 };
            p2.target = activeAssembly.z * g.w + activeAssembly.x;
            inp2 = { ...EMPTY_INPUT, interact: true };
          } else {
            p2Phase = "idle";
          }
        } else if (p2Phase === "pack") {
          if (packer1.item && packer1.item.kind !== "caixa") {
            p2.pos = { x: packer1.x, z: packer1.z + 1 };
            p2.facing = { x: 0, z: -1 };
            p2.target = packer1.z * g.w + packer1.x;
            inp2 = { ...EMPTY_INPUT, interact: true };
          } else {
            p2Phase = "idle";
          }
        } else if (p2Phase === "walk_dock") {
          const dx = 14.2 - p2.pos.x;
          const dz = 3 - p2.pos.z;
          const d = Math.hypot(dx, dz);
          if (d <= 0.35) {
            p2Phase = "board";
          } else {
            inp2 = { ...EMPTY_INPUT, moveX: dx / d, moveZ: dz / d };
          }
        } else if (p2Phase === "board") {
          if (
            p2.held &&
            dockState.phase !== "departing" &&
            dockState.phase !== "arriving" &&
            boardCargo(g, dockBlue, p2.held, 1)
          ) {
            p2.held = null;
            p2Phase = "idle";
          }
        }

        step(g, dt, [inp1, inp2]);
      }

      return g.stats.delivered;
    };

    const base = runProductionShift({ turbo: 0, bateria: 0, drone: 0, kanban: 0 });
    const withTurbo = runProductionShift({ turbo: 3, bateria: 0, drone: 0, kanban: 0 });
    const withBateria = runProductionShift({ turbo: 0, bateria: 3, drone: 0, kanban: 0 });
    const withDrone = runProductionShift({ turbo: 0, bateria: 0, drone: 3, kanban: 0 });
    const withAll = runProductionShift({ turbo: 3, bateria: 3, drone: 3, kanban: 0 });

    expect(base).toBeGreaterThan(0);
    expect(withTurbo).toBeGreaterThan(base);
    expect(withBateria).toBeGreaterThan(base);
    expect(withDrone).toBeGreaterThan(base);
    expect(withAll).toBeGreaterThan(Math.max(withTurbo, withBateria, withDrone));
  });
});
