import { describe, expect, it } from "vitest";
import { createGame } from "./game";
import { LEVEL_2 } from "./level2";
import {
  configureWarehouseStock,
  stepLogistics,
  targetAlignmentInfo,
  warehouseVehiclePrompt,
} from "./logistics";
import { EMPTY_INPUT } from "./types";

function setupWarehouse() {
  const g = createGame(LEVEL_2, 1);
  g.phase = "playing";
  configureWarehouseStock(g, { lanterna: 4, radio: 2, controle: 2 });
  // Isola os testes de pegar/guardar deixando as vagas livres e todos os paletes no recebimento
  for (const q of g.logistics.slots) q.cargo = -1;
  g.logistics.cargo.forEach((c, i) => {
    c.slot = -1;
    c.status = "recebimento";
    c.storedOnce = false;
    c.x = 4 + (i % 3) * 1.4;
    c.z = 5 + Math.floor(i / 3) * 1.4;
  });
  return g;
}

describe("PEDIDO 4 — pegar, guardar, expedir e soltar explícitos na fase 2", () => {
  it("não pega automaticamente ao passar sobre ou encostar no palete sem apertar pick", () => {
    const g = setupWarehouse();
    const s = g.logistics;
    const pallet = s.cargo.find((c) => c.status === "recebimento")!;
    pallet.x = 6;
    pallet.z = 20;

    // Com empilhadeira alinhada e parada, sem pick não pega
    s.workers[0]!.vehicle = "empilhadeira";
    s.forklift.driver = 0;
    s.forklift.x = 5;
    s.forklift.z = 20;
    s.forklift.heading = Math.PI / 2;
    s.forklift.forkHeight = 0.2;
    for (let i = 0; i < 10; i++) {
      stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0 }]);
    }
    expect(s.forklift.cargo).toBe(-1);
    expect(warehouseVehiclePrompt(g, 0)?.text).toContain("Pegar palete");

    // Com paleteira do produto certo, também não pega sem pick
    const jackIdx = s.jacks.findIndex((j) => j.product === pallet.product);
    const jack = s.jacks[jackIdx]!;
    s.workers[0]!.vehicle = null;
    s.forklift.driver = -1;
    s.workers[0]!.jack = jackIdx;
    jack.owner = 0;
    g.players[0]!.pos = { x: 5.0, z: 20 };
    for (let i = 0; i < 10; i++) {
      stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: Math.PI / 2, pitch: 0 }]);
    }
    expect(jack.cargo).toBe(-1);
    expect(warehouseVehiclePrompt(g, 0)?.text).toContain("Pegar palete");
  });

  it("exige direção (~35°), velocidade baixa (< 1,0) e altura compatível do garfo com avisos claros", () => {
    const g = setupWarehouse();
    const s = g.logistics;
    const pallet = s.cargo.find((c) => c.status === "recebimento")!;
    pallet.x = 6;
    pallet.z = 20;

    s.workers[0]!.vehicle = "empilhadeira";
    s.forklift.driver = 0;
    s.forklift.x = 5;
    s.forklift.z = 20;

    // 1) Desalinhado (~50° fora da frente) -> avisa e não pega
    s.forklift.heading = Math.PI / 2 + 0.9;
    s.forklift.forkHeight = 0.2;
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(s.forklift.cargo).toBe(-1);
    expect(g.extra.notices.at(-1)?.text).toContain("Alinhe com o palete");

    // 2) Velocidade >= 1,0 -> avisa e não pega
    s.forklift.heading = Math.PI / 2;
    s.forklift.speed = 1.6;
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(s.forklift.cargo).toBe(-1);
    expect(g.extra.notices.at(-1)?.text).toContain("Pare o veículo");

    // 3) Garfo alto no piso (>= 0,55) -> avisa e não pega
    s.forklift.speed = 0;
    s.forklift.forkHeight = 0.7;
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(s.forklift.cargo).toBe(-1);
    expect(g.extra.notices.at(-1)?.text).toContain("Desça o garfo");

    // 4) Alinhado, parado e garfo baixo + pick -> pega
    s.forklift.forkHeight = 0.2;
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(s.forklift.cargo).toBe(pallet.id);
  });

  it("não guarda nem expede automaticamente e não solta quando desalinhado perto da vaga", () => {
    const g = setupWarehouse();
    const s = g.logistics;
    const pallet = s.cargo.find((c) => c.product === "lanterna" && c.status === "recebimento")!;
    const backSlot = s.slots.find(
      (q) =>
        q.kind === "bloco" &&
        q.product === "lanterna" &&
        q.col === 1 &&
        q.depth === 3 &&
        q.level === 0,
    )!;

    s.workers[0]!.vehicle = "empilhadeira";
    s.forklift.driver = 0;
    s.forklift.cargo = pallet.id;
    pallet.holder = { type: "forklift", id: 0 };
    s.forklift.forkHeight = 0.2;
    s.forklift.x = backSlot.x - 1;
    s.forklift.z = backSlot.z;
    s.forklift.heading = Math.PI / 2;

    // Alinhado à vaga livre, mas sem apertar pick -> não guarda sozinho
    for (let i = 0; i < 10; i++) {
      stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0 }]);
    }
    expect(backSlot.cargo).toBe(-1);
    expect(s.forklift.cargo).toBe(pallet.id);
    const alignOk = targetAlignmentInfo(g, 0);
    expect(alignOk?.valid).toBe(true);
    expect(alignOk?.aligned).toBe(true);
    expect(warehouseVehiclePrompt(g, 0)?.text).toContain(`Guardar em ${backSlot.label}`);

    // Desalinhado (passando de lado pelo corredor do porta-paletes): destaca em vermelho, avisa e NÃO solta nem guarda
    const rackBay1 = s.slots.find(
      (q) => q.kind === "portaPaletes" && q.product === "lanterna" && q.bay === 1 && q.level === 0,
    )!;
    s.forklift.x = rackBay1.x - 1.0;
    s.forklift.z = rackBay1.z + 0.9;
    s.forklift.heading = Math.PI / 2; // paralelo ao corredor (não apontado para a baia)
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0 }]);
    const alignBad = targetAlignmentInfo(g, 0);
    expect(alignBad?.valid).toBe(false);
    expect(alignBad?.aligned).toBe(false);
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(backSlot.cargo).toBe(-1);
    expect(rackBay1.cargo).toBe(-1);
    expect(s.forklift.cargo).toBe(pallet.id);
    expect(pallet.holder).toEqual({ type: "forklift", id: 0 });
    expect(g.extra.infractions).toBe(0);
    expect(g.extra.notices.at(-1)?.text).toContain("Alinhe à vaga");

    // Alinhado à vaga + pick -> guarda com sucesso
    s.forklift.x = backSlot.x - 1;
    s.forklift.z = backSlot.z;
    s.forklift.heading = Math.PI / 2;
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(backSlot.cargo).toBe(pallet.id);
    expect(s.forklift.cargo).toBe(-1);
  });

  it("após guardar ou soltar no piso, bloqueia repegar o mesmo palete até afastar > 1,5 tile", () => {
    const g = setupWarehouse();
    const s = g.logistics;
    const pallet = s.cargo.find((c) => c.product === "lanterna" && c.status === "recebimento")!;
    const backSlot = s.slots.find(
      (q) =>
        q.kind === "bloco" &&
        q.product === "lanterna" &&
        q.col === 1 &&
        q.depth === 3 &&
        q.level === 0,
    )!;

    s.workers[0]!.vehicle = "empilhadeira";
    s.forklift.driver = 0;
    s.forklift.cargo = pallet.id;
    pallet.holder = { type: "forklift", id: 0 };
    s.forklift.forkHeight = 0.2;
    s.forklift.x = backSlot.x - 1;
    s.forklift.z = backSlot.z;
    s.forklift.heading = Math.PI / 2;

    // Guarda o palete
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(backSlot.cargo).toBe(pallet.id);
    expect(s.forklift.cargo).toBe(-1);

    // Apertar pick no mesmo lugar ou a 1,0 tile não repega
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(s.forklift.cargo).toBe(-1);
    s.forklift.x = backSlot.x - 2.0; // 1,0 tile de distância do ponto onde soltou
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(s.forklift.cargo).toBe(-1);

    // Afasta > 1,5 tile e depois volta -> consegue repegar ao apertar pick
    s.forklift.x = backSlot.x - 2.7; // 1,7 tile do ponto onde soltou
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0 }]);
    s.forklift.x = backSlot.x - 1.0;
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(s.forklift.cargo).toBe(pallet.id);

    // Agora solta no piso livre (longe de vagas) sem multa e também exige > 1,5 tile para repegar
    s.forklift.x = 5;
    s.forklift.z = 22;
    s.forklift.heading = Math.PI / 2;
    const scoreBefore = g.score;
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(s.forklift.cargo).toBe(-1);
    expect(pallet.holder).toBeNull();
    expect(pallet.slot).toBe(-1);
    expect(pallet.storedOnce).toBe(true);
    expect(g.extra.infractions).toBe(0);
    expect(g.score).toBe(scoreBefore);

    // Tentar repegar sem se afastar falha
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(s.forklift.cargo).toBe(-1);

    // Afasta > 1,5 tile, volta e repega
    s.forklift.x = 3.2; // 1,8 tile atrás
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0 }]);
    s.forklift.x = 5;
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: 0, pitch: 0, pick: true }]);
    expect(s.forklift.cargo).toBe(pallet.id);
  });

  it("soltar no piso com a paleteira não gera infração (dash ainda derruba com multa)", () => {
    const g = setupWarehouse();
    const s = g.logistics;
    const pallet = s.cargo.find((c) => c.product === "radio" && c.status === "recebimento")!;
    const jackIdx = s.jacks.findIndex((j) => j.product === "radio");
    const jack = s.jacks[jackIdx]!;

    s.workers[0]!.jack = jackIdx;
    jack.owner = 0;
    jack.cargo = pallet.id;
    pallet.holder = { type: "jack", id: jackIdx };
    g.players[0]!.pos = { x: 6, z: 22 };
    const scoreBefore = g.score;

    expect(warehouseVehiclePrompt(g, 0)?.text).toContain("Soltar no piso");
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: Math.PI / 2, pitch: 0, pick: true }]);
    expect(jack.cargo).toBe(-1);
    expect(pallet.holder).toBeNull();
    expect(g.extra.infractions).toBe(0);
    expect(g.score).toBe(scoreBefore);

    // Reafasta > 1,5, volta, repega, e dash continua gerando queda de carga
    g.players[0]!.pos = { x: 4.0, z: 22 };
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: Math.PI / 2, pitch: 0 }]);
    g.players[0]!.pos = { x: 6.0, z: 22 };
    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: Math.PI / 2, pitch: 0, pick: true }]);
    expect(jack.cargo).toBe(pallet.id);

    stepLogistics(g, 0.05, [{ ...EMPTY_INPUT, yaw: Math.PI / 2, pitch: 0, dash: true }]);
    expect(jack.cargo).toBe(-1);
    expect(g.extra.infractions).toBe(1);
  });
});
