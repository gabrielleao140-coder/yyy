import { describe, expect, it } from "vitest";
import { LEVEL_1 } from "./level1";
import { LEVEL_2 } from "./level2";
import { createGame, step, type Game } from "./game";
import { eventTargets } from "./hints";
import { TERMINAL_POINT } from "./warehouseWorld";
import {
  enableTraining,
  skipTutorial,
  trainingStepDefinitions,
  tutorialSummary,
  tutorialTarget,
} from "./tutorial";

function emptyInput() {
  return {
    moveX: 0,
    moveZ: 0,
    pick: false,
    interact: false,
    interactPressed: false,
    dash: false,
  };
}

function advance(g: Game, seconds: number, inp0 = emptyInput()) {
  const dt = 1 / 30;
  const n = Math.max(1, Math.round(seconds / dt));
  const list = g.players.map((_, idx) => (idx === 0 ? inp0 : emptyInput()));
  for (let i = 0; i < n; i++) step(g, dt, list);
}

function currentStepId(g: Game) {
  const st = g.training!;
  return trainingStepDefinitions(st.levelIndex)[st.stepIndex]?.id ?? null;
}

describe("Treinos jogáveis (Fases 1, 2 e 3)", () => {
  it("Treino 1 (Fábrica) só avança quando o jogador cumpre cada condição, sem timer/pontos/moedas", () => {
    const g = createGame(LEVEL_1, 2, 1);
    const st = enableTraining(g, 0);

    expect(g.phase).toBe("playing");
    expect(currentStepId(g)).toBe("move_pick");

    // Tempo passando e movimentos aleatórios não avançam o passo 1 nem encerram o treino.
    advance(g, 400);
    expect(g.phase).toBe("playing");
    expect(currentStepId(g)).toBe("move_pick");
    expect(g.score).toBe(0);
    expect(g.extra.coins).toBe(0);
    expect(g.oil.length).toBe(0);

    // Seta aponta para a chapa do passo 1.
    const tgt1 = tutorialTarget(g);
    expect(tgt1?.kind).toBe("tutorial");
    expect(eventTargets(g, 0)?.x).toBe(tgt1?.x);

    // Jogador 2 pegar chapa NÃO avança porque os passos seguem o Jogador 1.
    g.players[1]!.held = {
      id: g.nextItemId++,
      kind: "chapa",
      pos: { x: 0, y: 0, z: 0 },
      onFloor: false,
    };
    advance(g, 0.2);
    expect(currentStepId(g)).toBe("move_pick");

    // 1. Pegar chapa (Jogador 1) -> avança para press_carcaca.
    g.players[0]!.held = {
      id: g.nextItemId++,
      kind: "chapa",
      pos: { x: 0, y: 0, z: 0 },
      onFloor: false,
    };
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("press_carcaca");

    // 2. Prensa vira carcaça.
    g.players[0]!.held = {
      id: g.nextItemId++,
      kind: "carcaca",
      pos: { x: 0, y: 0, z: 0 },
      onFloor: false,
    };
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("weld_placa");

    // 3. Soldar placa.
    g.players[0]!.held = {
      id: g.nextItemId++,
      kind: "placa_soldada",
      pos: { x: 0, y: 0, z: 0 },
      onFloor: false,
    };
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("assemble_product");

    // 4. Montar produto.
    g.players[0]!.held = {
      id: g.nextItemId++,
      kind: "radio",
      pos: { x: 0, y: 0, z: 0 },
      onFloor: false,
    };
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("pack_product");

    // 5. Embalar produto.
    g.players[0]!.held = {
      id: g.nextItemId++,
      kind: "caixa",
      product: "radio",
      label: null,
      pos: { x: 0, y: 0, z: 0 },
      onFloor: false,
    };
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("label_box");

    // Não avança antes da caixa ganhar etiqueta.
    advance(g, 0.5);
    expect(currentStepId(g)).toBe("label_box");

    // 6. Etiquetar caixa.
    g.players[0]!.held!.label = "azul";
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("deliver_dock");

    // 7. Despachar na doca.
    g.stats.delivered += 1;
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("equip_epi");

    // 8. Vestir EPI no armário.
    g.extra.workers[0]!.equipment = { luvas: 1, mascara: 1, botas: 1 };
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("infraction_power");

    // 9. Infração apaga a luz e depois quadro restaura.
    g.extra.infractions += 1;
    g.extra.lightsOff += 1;
    g.extra.zones.forEach((z) => {
      z.state = "apagada";
      z.strikes = 3;
    });
    advance(g, 0.1);
    expect(st.subPhase).toBe(1);
    expect(tutorialTarget(g)?.kind).toBe("panel");
    expect(currentStepId(g)).toBe("infraction_power");

    g.extra.blackout = 0;
    g.extra.zones.forEach((z) => {
      z.state = "acesa";
      z.strikes = 0;
    });
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("clean_oil");
    expect(g.oil.length).toBeGreaterThan(0);

    // 10. Limpar óleo.
    g.oil = [];
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("unjam_press");

    // 11. Destravar prensa jogando sucata na lixeira.
    for (const t of g.tiles) {
      if (t.kind === "press" && t.item?.kind === "sucata") {
        t.item = null;
        t.state = "idle";
      }
    }
    g.stats.wasted += 1;
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("door_forklift");

    // 12. Passar pela porta automática e desviar da empilhadeira.
    g.players[0]!.pos.x = 13.5;
    g.players[0]!.pos.z = 6.5;
    g.players[0]!.stunT = 0;
    advance(g, 0.1);

    expect(st.done).toBe(true);
    expect(st.skipped).toBe(false);
    expect(g.score).toBe(0);
    expect(g.extra.coins).toBe(0);
    expect(g.phase).toBe("playing");
  });

  it("Treino 2 (Armazém) cobre recebimento, bloco, nível 2 na empilhadeira, FEFO e Terminal de Distribuição", () => {
    const g = createGame(LEVEL_2, 1, 2);
    const st = enableTraining(g, 1);

    expect(currentStepId(g)).toBe("wh_receive");
    expect(g.logistics.cargo.length).toBe(2);
    expect(g.logistics.delivery.supplierTruck.active).toBe(false);

    // Não avança sem pegar carga nem dispara ondas/fornecedor aleatório.
    advance(g, 10);
    expect(currentStepId(g)).toBe("wh_receive");
    expect(g.logistics.delivery.supplierTruck.active).toBe(false);
    expect(g.score).toBe(0);

    // 1. Pegar palete na paleteira.
    const s = g.logistics;
    s.workers[0]!.jack = 0;
    s.jacks[0]!.owner = 0;
    s.jacks[0]!.cargo = 1;
    s.cargo[0]!.holder = { type: "jack", id: 0 };
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("wh_store_bloco");

    // 2. Guardar no bloco com paleteira.
    const blocoSlot = s.slots.findIndex((q) => q.kind === "bloco" && q.level === 0);
    s.jacks[0]!.cargo = -1;
    s.cargo[0]!.holder = null;
    s.cargo[0]!.slot = blocoSlot;
    s.cargo[0]!.storedOnce = true;
    s.cargo[0]!.stagedBy = 0;
    s.slots[blocoSlot]!.cargo = 1;
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("wh_forklift_l2");

    // 3. Guardar no nível 2 com empilhadeira.
    const l2Idx = s.slots.findIndex((q) => q.level === 1);
    s.slots[l2Idx]!.cargo = 2;
    s.cargo[1]!.slot = l2Idx;
    s.cargo[1]!.storedOnce = true;
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("wh_fefo");

    // 4. Retirar palete FEFO (seta usa kind "fefo").
    expect(tutorialTarget(g)?.kind).toBe("fefo");
    const targetFefo = s.cargo.find((c) => c.id === st.targetFefoId)!;
    s.workers[0]!.vehicle = "empilhadeira";
    s.forklift.driver = 0;
    s.forklift.cargo = targetFefo.id;
    targetFefo.holder = { type: "forklift", id: 0 };
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("wh_open_terminal");

    // 5. Abrir o Terminal de Distribuição na zona Expedição.
    expect(s.delivery.warehouseOrders.length).toBe(1);
    const openSummary = tutorialSummary(g);
    expect(openSummary?.steps[openSummary.stepIndex]?.title).toContain("Terminal");
    expect(tutorialTarget(g)?.x).toBe(TERMINAL_POINT.x);
    expect(tutorialTarget(g)?.z).toBe(TERMINAL_POINT.z);
    s.delivery.terminalUsers[0] = true;
    advance(g, 0.1);
    expect(currentStepId(g)).toBe("wh_dispatch_modal");

    // 6. Expedir via modal no Terminal de Distribuição.
    const dispatchSummary = tutorialSummary(g);
    expect(dispatchSummary?.steps[dispatchSummary.stepIndex]?.title).toContain("Terminal");
    expect(tutorialTarget(g)?.x).toBe(TERMINAL_POINT.x);
    s.delivery.delivered += 1;
    advance(g, 0.1);
    expect(st.done).toBe(true);
    expect(g.score).toBe(0);
    expect(g.extra.coins).toBe(0);
  });

  it("permite pular o treino e zera o alvo da seta ao pular", () => {
    const g = createGame(LEVEL_1, 1, 1);
    enableTraining(g, 0);
    skipTutorial(g);
    expect(g.training?.done).toBe(true);
    expect(g.training?.skipped).toBe(true);
    expect(tutorialTarget(g)).toBeNull();
    expect(eventTargets(g, 0)).toBeNull();
  });
});
