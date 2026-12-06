import { describe, expect, it } from "vitest";
import { T } from "./constants";
import { configureRun, evolutionSummary } from "./evolution";
import { createGame, makeItem, step, tileAt } from "./game";
import { kanbanBoardState, stationMissingItem } from "./hints";
import { LEVEL_1 } from "./level1";
import { LEVEL_2 } from "./level2";
import { EMPTY_INPUT, type Item, type RawKind } from "./types";

function startProductionGame(kanbanLevel: number, seed = 2026, players = 2) {
  const g = createGame(LEVEL_1, players, seed);
  configureRun(g, {
    names: ["Lumi", "Beni"],
    modules: { turbo: 0, bateria: 0, drone: 0, kanban: kanbanLevel },
    reduced: false,
  });
  g.phase = "playing";
  g.countdown = 0;
  g.oil = [];
  g.nextOilIn = 9999;
  return g;
}

describe("Kanban (produção puxada)", () => {
  it("nível 0 preserva exatamente a sequência fixa de entrada sem olhar pedidos", () => {
    const g = startProductionGame(0, 77, 1);
    g.orders = [{ id: 1, product: "controle", color: "azul", timeLeft: 80, total: 80, vip: false }];
    g.nextOrderIn = 999;
    g.forklift.pauseT = 999;
    const spawned: string[] = [];
    const beltFirst = tileAt(g, 1, 1)!;

    for (let i = 0; i < 400; i++) {
      step(g, 0.05, [{ ...EMPTY_INPUT }]);
      if (beltFirst.item) {
        spawned.push(beltFirst.item.kind);
        g.items.delete(beltFirst.item.id);
        beltFirst.item = null;
      }
      if (spawned.length >= 6) break;
    }

    expect(spawned.slice(0, 6)).toEqual(LEVEL_1.spawnSequence.slice(0, 6));
    expect(g.extra.kanban.paused).toBe(false);
    expect(g.extra.kanban.starving).toBe(false);
    expect(g.extra.kanban.needed).toBeNull();
  });

  it("nível 1 escolhe matéria-prima por RECIPES, desconta linha, ignora sucata, prioriza VIP e desempata via g.rng", () => {
    const spawnBatch = (
      setup: (g: ReturnType<typeof startProductionGame>) => void,
      seed = 4242,
    ) => {
      const g = startProductionGame(1, seed, 2);
      g.nextOrderIn = 999;
      g.forklift.pauseT = 999;
      setup(g);
      const beltFirst = tileAt(g, 1, 1)!;
      const out: RawKind[] = [];
      for (let i = 0; i < 600; i++) {
        step(g, 0.05, [{ ...EMPTY_INPUT }, { ...EMPTY_INPUT }]);
        if (beltFirst.item) {
          out.push(beltFirst.item.kind as RawKind);
          // Move da primeira esteira para bancadas livres para simular estoque na linha sem entregar
          const counter = g.tiles.find((t) => t.kind === "counter" && !t.item);
          if (counter) {
            counter.item = beltFirst.item;
          }
          beltFirst.item = null;
        }
        if (out.length >= 4) break;
      }
      return out;
    };

    // Pedido VIP = controle (placa + bateria) e normal = radio (chapa + placa): VIP deve sair primeiro!
    const vipFirst = spawnBatch((g) => {
      g.orders = [
        { id: 1, product: "radio", color: "azul", timeLeft: 80, total: 80, vip: false },
        { id: 2, product: "controle", color: "laranja", timeLeft: 42, total: 42, vip: true },
      ];
    });
    expect(vipFirst.slice(0, 2).sort()).toEqual(["bateria", "placa"]);
    expect(vipFirst).toHaveLength(4);
    expect(vipFirst.filter((k) => k === "placa")).toHaveLength(2);
    expect(vipFirst.filter((k) => k === "bateria")).toHaveLength(1);
    expect(vipFirst.filter((k) => k === "chapa")).toHaveLength(1);

    // Determinismo absoluto no desempate com a mesma semente
    const vipSecond = spawnBatch((g) => {
      g.orders = [
        { id: 1, product: "radio", color: "azul", timeLeft: 80, total: 80, vip: false },
        { id: 2, product: "controle", color: "laranja", timeLeft: 42, total: 42, vip: true },
      ];
    });
    expect(vipSecond).toEqual(vipFirst);

    // Desconta o que já está em prensa/mão/bancada e NÃO desconta sucata
    const gDeduct = startProductionGame(1, 55, 1);
    gDeduct.nextOrderIn = 999;
    gDeduct.forklift.pauseT = 999;
    gDeduct.orders = [
      { id: 10, product: "lanterna", color: "azul", timeLeft: 80, total: 80, vip: false }, // carcaca + bateria
    ];
    const press = tileAt(gDeduct, 1, 3)!;
    press.item = makeItem(gDeduct, "sucata"); // sucata não conta como carcaça disponível
    gDeduct.players[0]!.held = makeItem(gDeduct, "bateria"); // bateria já na mão desconta

    const firstBelt = tileAt(gDeduct, 1, 1)!;
    for (let i = 0; i < 20; i++) step(gDeduct, 0.05, [{ ...EMPTY_INPUT }]);
    expect(firstBelt.item?.kind).toBe("chapa");
  });

  it("nível 2 pausa o gerador ao atingir o limite de WIP 6 e retoma ao liberar linha", () => {
    expect(T.KANBAN_WIP_LIMIT).toBe(6);
    const g = startProductionGame(2, 101, 1);
    g.nextOrderIn = 999;
    g.forklift.pauseT = 999;
    g.orders = [
      { id: 1, product: "radio", color: "azul", timeLeft: 80, total: 80, vip: false },
      { id: 2, product: "radio", color: "azul", timeLeft: 80, total: 80, vip: false },
      { id: 3, product: "lanterna", color: "laranja", timeLeft: 80, total: 80, vip: false },
      { id: 4, product: "controle", color: "azul", timeLeft: 80, total: 80, vip: false },
    ];

    // Ocupa 6 bancadas com chapas/baterias já em processamento (demanda ainda alta: 8 necessários)
    const counters = g.tiles.filter((t) => t.kind === "counter").slice(0, 6);
    for (let i = 0; i < 6; i++) {
      counters[i]!.item = makeItem(g, i % 2 === 0 ? "chapa" : "bateria");
    }
    const beltFirst = tileAt(g, 1, 1)!;
    for (let i = 0; i < 120; i++) {
      step(g, 0.05, [{ ...EMPTY_INPUT }]);
    }
    expect(beltFirst.item).toBeNull();
    expect(g.extra.kanban.wip).toBe(6);
    expect(g.extra.kanban.paused).toBe(true);

    // Consome 2 itens da bancada (WIP cai para 4) -> gerador volta a soltar sem pausar
    for (const idx of [0, 1]) {
      const consumed = counters[idx]!.item!;
      counters[idx]!.item = null;
      g.items.delete(consumed.id);
    }
    for (let i = 0; i < 20; i++) {
      step(g, 0.05, [{ ...EMPTY_INPUT }]);
    }
    expect(beltFirst.item).not.toBeNull();
    expect(g.extra.kanban.paused).toBe(false);
    expect(g.extra.kanban.wip).toBe(5);
  });

  it("nível 3 reduz intervalo de 2,6 s para 1,8 s quando estação está parada com falta e expõe sinal ao HUD", () => {
    expect(T.KANBAN_STARVE_INTERVAL).toBe(1.8);

    // Com estação vazia e demanda -> starving=true e próximo disparo em 1,8 s (ref. 2J)
    const gStarve = startProductionGame(3, 303);
    gStarve.nextOrderIn = 999;
    gStarve.forklift.pauseT = 999;
    gStarve.orders = [
      { id: 1, product: "radio", color: "azul", timeLeft: 80, total: 80, vip: false },
      { id: 2, product: "radio", color: "laranja", timeLeft: 80, total: 80, vip: false },
    ];
    // Deixa prensa vazia (falta) e mede tempo até 1º e 2º spawn
    const beltFirst = tileAt(gStarve, 1, 1)!;
    const spawnTimes: number[] = [];
    for (let i = 0; i < 120; i++) {
      step(gStarve, 0.05, [{ ...EMPTY_INPUT }, { ...EMPTY_INPUT }]);
      if (beltFirst.item) {
        spawnTimes.push(Number(gStarve.time.toFixed(2)));
        // Retira da primeira esteira e joga fora da estação para manter falta na estação
        beltFirst.item = null;
        if (spawnTimes.length >= 2) break;
      }
    }
    expect(spawnTimes).toHaveLength(2);
    expect(spawnTimes[1]! - spawnTimes[0]!).toBeCloseTo(T.KANBAN_STARVE_INTERVAL, 1);
    expect(gStarve.extra.kanban.starving).toBe(true);
    expect(evolutionSummary(gStarve).kanban.starving).toBe(true);

    // Com todas as estações ocupadas por peças em curso -> starving=false e intervalo mantém 2,6 s
    const gNoStarveLevel1 = startProductionGame(3, 303);
    gNoStarveLevel1.nextOrderIn = 999;
    gNoStarveLevel1.forklift.pauseT = 999;
    // Mapa de teste com 1 prensa, 1 solda e 1 montagem para medir intervalo quando todas estão ocupadas (WIP = 4 < 6)
    let keptPress = false;
    let keptWeld = false;
    let keptAsm = false;
    gNoStarveLevel1.tiles = gNoStarveLevel1.tiles.map((t) => {
      if (t.kind === "press") {
        if (!keptPress) {
          keptPress = true;
          return t;
        }
        return { ...t, kind: "counter" };
      }
      if (t.kind === "weld") {
        if (!keptWeld) {
          keptWeld = true;
          return t;
        }
        return { ...t, kind: "counter" };
      }
      if (t.kind === "assembly") {
        if (!keptAsm) {
          keptAsm = true;
          return t;
        }
        return { ...t, kind: "counter" };
      }
      return t;
    });
    gNoStarveLevel1.orders = [
      { id: 1, product: "radio", color: "azul", timeLeft: 80, total: 80, vip: false },
      { id: 2, product: "radio", color: "laranja", timeLeft: 80, total: 80, vip: false },
      { id: 3, product: "radio", color: "azul", timeLeft: 80, total: 80, vip: false },
    ];
    const p1 = gNoStarveLevel1.tiles.find((t) => t.kind === "press")!;
    const w1 = gNoStarveLevel1.tiles.find((t) => t.kind === "weld")!;
    const a1 = gNoStarveLevel1.tiles.find((t) => t.kind === "assembly")!;
    p1.item = makeItem(gNoStarveLevel1, "chapa");
    w1.item = makeItem(gNoStarveLevel1, "placa");
    a1.item = makeItem(gNoStarveLevel1, "carcaca");
    a1.item2 = makeItem(gNoStarveLevel1, "placa_soldada");
    step(gNoStarveLevel1, 0.05, [{ ...EMPTY_INPUT }, { ...EMPTY_INPUT }]);
    expect(gNoStarveLevel1.extra.kanban.wip).toBe(4);
    expect(gNoStarveLevel1.extra.kanban.paused).toBe(false);
    expect(gNoStarveLevel1.extra.kanban.starving).toBe(false);
    expect(gNoStarveLevel1.extra.kanban.needed).not.toBeNull();
    // Como não está em falta, o intervalo base após spawn permanece 2,6 s
    const firstBeltNoStarve = tileAt(gNoStarveLevel1, 1, 1)!;
    const noStarveTimes: number[] = [];
    for (let i = 0; i < 150; i++) {
      // Mantém itens nas estações sem deixar prensar/queimar durante medição
      p1.progress = 0;
      p1.overtime = 0;
      step(gNoStarveLevel1, 0.05, [{ ...EMPTY_INPUT }, { ...EMPTY_INPUT }]);
      if (firstBeltNoStarve.item) {
        noStarveTimes.push(Number(gNoStarveLevel1.time.toFixed(2)));
        gNoStarveLevel1.items.delete(firstBeltNoStarve.item.id);
        firstBeltNoStarve.item = null;
        if (noStarveTimes.length >= 2) break;
      }
    }
    expect(noStarveTimes).toHaveLength(2);
    expect(Math.abs(noStarveTimes[1]! - noStarveTimes[0]! - T.SPAWN_INTERVAL)).toBeLessThanOrEqual(
      0.06,
    );
  });

  it("mesma semente na Fase 1: nível 1 reduz sucata e itens ociosos sem reduzir entregas (determinístico nos níveis 0..3)", () => {
    const runKanbanShift = (kanbanLevel: number, seed = 2026) => {
      const g = startProductionGame(kanbanLevel, seed, 2);
      g.extra.workers[0]!.equipment = { luvas: 1, mascara: 1, botas: 1 };
      g.extra.workers[1]!.equipment = { luvas: 1, mascara: 1, botas: 1 };

      const dt = 0.05;
      const stepsTotal = Math.round(150 / dt);
      const p1 = g.players[0]!;
      const p2 = g.players[1]!;
      const beltEnd = tileAt(g, 5, 1)!;
      const press1 = tileAt(g, 1, 3)!;
      const press2 = tileAt(g, 1, 5)!;
      const weld1 = tileAt(g, 2, 8)!;
      const assembly1 = tileAt(g, 8, 1)!;
      const packer1 = tileAt(g, 12, 1)!;
      const labelBlue = tileAt(g, 9, 8)!;
      const labelOrange = tileAt(g, 11, 8)!;
      const dockBlue = tileAt(g, 15, 3)!;
      const dockOrange = tileAt(g, 15, 6)!;
      const trash = tileAt(g, 1, 7)!;

      // Bancadas de buffer para simular ociosidade na fábrica quando chegam peças em excesso
      const idleStock: Item[] = [];
      let idleSamplesSum = 0;
      let idleSamplesCount = 0;
      let scrapCreated = 0;
      const seenScrapIds = new Set<number>();

      // Pedidos controlados e variados onde pedidos nem sempre pedem carcaça/chapa
      g.orders = [
        { id: 1, product: "controle", color: "azul", timeLeft: 80, total: 80, vip: false },
        { id: 2, product: "controle", color: "laranja", timeLeft: 80, total: 80, vip: true },
      ];
      g.nextOrderIn = 999;

      const desiredCycle = ["controle", "controle", "lanterna", "radio"] as const;
      let issued = 2;

      for (let s = 0; s < stepsTotal; s++) {
        g.forklift.pauseT = 5;
        while (g.orders.length < 2) {
          const prod = desiredCycle[issued % desiredCycle.length]!;
          const color = issued % 2 === 0 ? "azul" : "laranja";
          g.orders.push({
            id: g.nextOrderId++,
            product: prod,
            color,
            timeLeft: 80,
            total: 80,
            vip: issued % 4 === 0,
          });
          issued++;
        }

        let inp1 = { ...EMPTY_INPUT };
        let inp2 = { ...EMPTY_INPUT };

        // P1 recolhe sucata das prensas (contabiliza sucata gerada e libera prensa)
        for (const pr of [press1, press2]) {
          if (pr.item?.kind === "sucata") {
            if (!seenScrapIds.has(pr.item.id)) {
              seenScrapIds.add(pr.item.id);
              scrapCreated++;
            }
            trash.item = null;
            g.items.delete(pr.item.id);
            pr.item = null;
            pr.progress = 0;
            pr.overtime = 0;
            pr.state = "idle";
          }
        }

        // P1 coleta do fim da esteira: chapas vão às prensas (se sobrar, esperam até queimar!); demais peças vão ao buffer
        if (beltEnd.item) {
          const it = beltEnd.item;
          if (it.kind === "chapa") {
            if (!press1.item) {
              beltEnd.item = null;
              press1.item = it;
              press1.progress = 0;
              press1.overtime = 0;
              it.owner = 0;
            } else if (!press2.item) {
              beltEnd.item = null;
              press2.item = it;
              press2.progress = 0;
              press2.overtime = 0;
              it.owner = 0;
            }
          } else if (it.kind === "placa" && !weld1.item) {
            beltEnd.item = null;
            weld1.item = it;
            weld1.progress = 0;
            it.owner = 0;
          } else {
            beltEnd.item = null;
            idleStock.push(it);
          }
        }

        if (weld1.item?.kind === "placa_soldada") {
          idleStock.push(weld1.item);
          weld1.item = null;
          weld1.progress = 0;
        }
        if (!weld1.item) {
          const placaIdx = idleStock.findIndex((x) => x.kind === "placa");
          if (placaIdx >= 0) {
            weld1.item = idleStock.splice(placaIdx, 1)[0]!;
            weld1.progress = 0;
          }
        }

        // Só retira carcaça pronta da prensa quando existe pedido ativo que precisa de carcaça
        const needsCarcass = g.orders.some(
          (o) => o.product === "lanterna" || o.product === "radio",
        );
        if (needsCarcass) {
          for (const pr of [press1, press2]) {
            if (pr.item?.kind === "carcaca") {
              idleStock.push(pr.item);
              pr.item = null;
              pr.progress = 0;
              pr.overtime = 0;
            }
          }
        }

        // Monta apenas o produto do pedido mais antigo que já tenha os 2 componentes disponíveis
        if (!assembly1.item && !assembly1.item2) {
          for (const o of g.orders) {
            const pair: [string, string] =
              o.product === "radio"
                ? ["carcaca", "placa_soldada"]
                : o.product === "lanterna"
                  ? ["carcaca", "bateria"]
                  : ["placa_soldada", "bateria"];
            const ia = idleStock.findIndex((x) => x.kind === pair[0]);
            const ib = idleStock.findIndex((x, idx) => idx !== ia && x.kind === pair[1]);
            if (ia >= 0 && ib >= 0) {
              const a = idleStock[ia]!;
              const b = idleStock[ib]!;
              idleStock.splice(Math.max(ia, ib), 1);
              idleStock.splice(Math.min(ia, ib), 1);
              assembly1.item = a;
              assembly1.item2 = b;
              assembly1.progress = 0;
              break;
            }
          }
        }

        // Opera solda quando há placa, senão opera montagem/embalagem
        if (weld1.item?.kind === "placa") {
          p1.pos = { x: weld1.x, z: weld1.z - 1 };
          p1.facing = { x: 0, z: 1 };
          p1.target = weld1.z * g.w + weld1.x;
          inp1 = { ...EMPTY_INPUT, interact: true };
        }

        if (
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
        }

        if (packer1.item?.kind === "caixa") {
          const orderColor =
            g.orders.find((o) => o.product === packer1.item!.product)?.color ?? "azul";
          const lbl = orderColor === "azul" ? labelBlue : labelOrange;
          if (!lbl.item) {
            lbl.item = packer1.item;
            packer1.item = null;
            lbl.progress = 0;
          }
        }

        if (labelBlue.item?.label && !dockBlue.item) {
          const dState = g.extra.docks.find((d) => d.tile === dockBlue.z * g.w + dockBlue.x);
          const match = g.orders.find(
            (o) => o.product === labelBlue.item!.product && o.color === "azul",
          );
          if (match && dState && dState.phase !== "departing" && dState.phase !== "arriving") {
            const box = labelBlue.item;
            labelBlue.item = null;
            dState.cargo.push({ item: box, player: 1, remaining: 1, orderId: match.id });
            dState.phase = "boarding";
            dState.left = 8;
          }
        }
        if (labelOrange.item?.label && !dockOrange.item) {
          const dState = g.extra.docks.find((d) => d.tile === dockOrange.z * g.w + dockOrange.x);
          const match = g.orders.find(
            (o) => o.product === labelOrange.item!.product && o.color === "laranja",
          );
          if (match && dState && dState.phase !== "departing" && dState.phase !== "arriving") {
            const box = labelOrange.item;
            labelOrange.item = null;
            dState.cargo.push({ item: box, player: 1, remaining: 1, orderId: match.id });
            dState.phase = "boarding";
            dState.left = 8;
          }
        }

        if (assembly1.item && assembly1.item2) {
          p2.pos = { x: assembly1.x, z: assembly1.z + 1 };
          p2.facing = { x: 0, z: -1 };
          p2.target = assembly1.z * g.w + assembly1.x;
          inp2 = { ...EMPTY_INPUT, interact: true };
        } else if (packer1.item && packer1.item.kind !== "caixa") {
          p2.pos = { x: packer1.x, z: packer1.z + 1 };
          p2.facing = { x: 0, z: -1 };
          p2.target = packer1.z * g.w + packer1.x;
          inp2 = { ...EMPTY_INPUT, interact: true };
        }

        step(g, dt, [inp1, inp2]);

        const beltItems = g.tiles.filter((t) => t.kind === "conveyor" && t.item).length;
        idleSamplesSum += beltItems + idleStock.length;
        idleSamplesCount++;
      }

      const scrapInLine = [...g.items.values()].filter((it) => it.kind === "sucata").length;
      return {
        delivered: g.stats.delivered,
        scrap: scrapCreated + scrapInLine,
        avgIdle: idleSamplesSum / Math.max(1, idleSamplesCount),
        finalWip: g.extra.kanban.wip,
      };
    };

    const lv0 = runKanbanShift(0);
    const lv1 = runKanbanShift(1);
    const lv2 = runKanbanShift(2);
    const lv3 = runKanbanShift(3);

    // Determinismo exato
    expect(runKanbanShift(1)).toEqual(lv1);
    expect(runKanbanShift(3)).toEqual(lv3);

    // Nível 1 reduz sucata e itens ociosos sem reduzir entregas
    expect(lv1.scrap).toBeLessThan(lv0.scrap);
    expect(lv1.avgIdle).toBeLessThan(lv0.avgIdle);
    expect(lv1.delivered).toBeGreaterThanOrEqual(lv0.delivered);

    // Nível 2 e 3 mantêm WIP e desperdício baixos com entregas preservadas ou superiores
    expect(lv2.scrap).toBeLessThanOrEqual(lv0.scrap);
    expect(lv2.avgIdle).toBeLessThan(lv0.avgIdle);
    expect(lv2.delivered).toBeGreaterThanOrEqual(lv0.delivered);
    expect(lv3.delivered).toBeGreaterThanOrEqual(lv2.delivered);
  });

  it("kanbanBoardState lê estado real da linha (colunas, VIP, WIP 5/6 e 6/6, doca no guest) e oculta no nível 0 ou armazém", () => {
    const g0 = startProductionGame(0, 12, 1);
    expect(kanbanBoardState(g0)).toBeUndefined();

    const gWh = createGame(LEVEL_2, 1, 12);
    configureRun(gWh, {
      names: ["Lumi"],
      modules: { turbo: 0, bateria: 0, drone: 0, kanban: 3 },
      reduced: false,
    });
    expect(kanbanBoardState(gWh)).toBeUndefined();

    const g = startProductionGame(2, 88, 2);
    g.nextOrderIn = 999;
    g.forklift.pauseT = 999;
    g.orders = [
      { id: 1, product: "radio", color: "azul", timeLeft: 60, total: 80, vip: false },
      { id: 2, product: "lanterna", color: "laranja", timeLeft: 30, total: 42, vip: true },
      { id: 3, product: "controle", color: "azul", timeLeft: 70, total: 80, vip: false },
    ];
    // Item parado na esteira não move cartão para Em produção
    tileAt(g, 2, 1)!.item = makeItem(g, "chapa");
    step(g, 0.05, [{ ...EMPTY_INPUT }, { ...EMPTY_INPUT }]);
    let board = kanbanBoardState(g)!;
    expect(board.level).toBe(2);
    expect(board.wipLimit).toBe(6);
    expect(board.cards.map((c) => [c.id, c.column])).toEqual([
      [2, "a_fazer"],
      [1, "a_fazer"],
      [3, "a_fazer"],
    ]);

    // Jogador pega chapa para lanterna VIP -> pedido VIP vai para em_producao
    g.players[0]!.held = tileAt(g, 2, 1)!.item;
    tileAt(g, 2, 1)!.item = null;
    // Caixa etiquetada azul de radio -> pedido radio vai para embalado
    const cnt = tileAt(g, 10, 3)!;
    cnt.item = makeItem(g, "caixa", { product: "radio", label: "azul" });
    step(g, 0.05, [{ ...EMPTY_INPUT }, { ...EMPTY_INPUT }]);
    board = kanbanBoardState(g)!;
    expect(board.cards.find((c) => c.id === 2)?.column).toBe("em_producao");
    expect(board.cards.find((c) => c.id === 1)?.column).toBe("embalado");
    expect(board.cards.find((c) => c.id === 3)?.column).toBe("a_fazer");

    // Caixa na doca sem orderId (caso do cliente convidado online) mantém Embalado por produto+cor
    const dock = g.extra.docks[1]!;
    const orangeBox = makeItem(g, "caixa", { product: "lanterna", label: "laranja" });
    dock.cargo.push({ item: orangeBox, player: 0, remaining: 4, orderId: 0 });
    step(g, 0.05, [{ ...EMPTY_INPUT }, { ...EMPTY_INPUT }]);
    board = kanbanBoardState(g)!;
    expect(board.cards.find((c) => c.id === 2)?.column).toBe("embalado");

    // Preenche 5 itens ativos -> WIP 5/6 com paused=false; depois 6º item -> WIP 6/6 com paused=true
    const freeCounters = g.tiles.filter((t) => t.kind === "counter" && !t.item).slice(0, 4);
    freeCounters[0]!.item = makeItem(g, "placa");
    freeCounters[1]!.item = makeItem(g, "bateria");
    freeCounters[2]!.item = makeItem(g, "carcaca");
    step(g, 0.05, [{ ...EMPTY_INPUT }, { ...EMPTY_INPUT }]);
    board = kanbanBoardState(g)!;
    expect(board.wip).toBe(5);
    expect(board.paused).toBe(false);

    freeCounters[3]!.item = makeItem(g, "chapa");
    step(g, 0.05, [{ ...EMPTY_INPUT }, { ...EMPTY_INPUT }]);
    board = kanbanBoardState(g)!;
    expect(board.wip).toBe(6);
    expect(board.paused).toBe(true);
    expect(board.deliveredTotal).toBe(g.stats.delivered);
  });

  it("stationMissingItem indica falta por estação somente no nível 3 durante jogo ativo", () => {
    const pressTile = (g: ReturnType<typeof startProductionGame>) =>
      g.tiles.find((t) => t.kind === "press")!;
    const weldTile = (g: ReturnType<typeof startProductionGame>) =>
      g.tiles.find((t) => t.kind === "weld")!;
    const asmTile = (g: ReturnType<typeof startProductionGame>) =>
      g.tiles.find((t) => t.kind === "assembly")!;

    const g2 = startProductionGame(2, 41, 1);
    g2.orders = [{ id: 1, product: "radio", color: "azul", timeLeft: 70, total: 80, vip: false }];
    expect(stationMissingItem(g2, pressTile(g2))).toBeNull();

    const g3 = startProductionGame(3, 41, 1);
    g3.orders = [{ id: 1, product: "radio", color: "azul", timeLeft: 70, total: 80, vip: false }];
    const press = pressTile(g3);
    const weld = weldTile(g3);
    const asm = asmTile(g3);

    expect(stationMissingItem(g3, press)).toBe("chapa");
    expect(stationMissingItem(g3, weld)).toBe("placa");
    expect(stationMissingItem(g3, asm)).toBeTruthy();

    // Se a montagem já tem carcaça, indica falta da placa soldada
    asm.item = makeItem(g3, "carcaca");
    expect(stationMissingItem(g3, asm)).toBe("placa_soldada");

    // Quando a prensa recebe chapa, não indica mais falta nela
    press.item = makeItem(g3, "chapa");
    expect(stationMissingItem(g3, press)).toBeNull();
  });
});
