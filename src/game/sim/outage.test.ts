import { describe, expect, it } from "vitest";
import { stepCleaning } from "./cleaning";
import { T } from "./constants";
import { awardDelivery, infraction, workSpeed } from "./evolution";
import { createGame, makeItem, step, stepOil, stepPowerPanel, tileAt } from "./game";
import { nextHints } from "./hints";
import { LEVEL_1 } from "./level1";
import { LEVEL_2 } from "./level2";
import { EMPTY_INPUT } from "./types";

function placeAtPanel(g: ReturnType<typeof createGame>) {
  const panel = g.tiles.find((t) => t.kind === "panel");
  if (!panel) throw Error("quadro elétrico R não encontrado");
  const p = g.players[0]!;
  // Try an adjacent floor tile facing the panel
  const adj = [
    { x: panel.x - 1, z: panel.z, fx: 1, fz: 0 },
    { x: panel.x + 1, z: panel.z, fx: -1, fz: 0 },
    { x: panel.x, z: panel.z + 1, fx: 0, fz: -1 },
    { x: panel.x, z: panel.z - 1, fx: 0, fz: 1 },
  ].find((c) => tileAt(g, c.x, c.z)?.kind === "floor");
  if (!adj) throw Error("sem piso adjacente ao quadro");
  p.pos = { x: adj.x, z: adj.z };
  p.facing = { x: adj.fx, z: adj.fz };
  p.target = panel.z * g.w + panel.x;
  return panel;
}

describe("energia persistente, quadro elétrico e óleo persistente", () => {
  it("luminária danificada não se recupera com o tempo nem com entregas", () => {
    const g = createGame(LEVEL_1, 1);
    g.phase = "playing";
    const press = tileAt(g, 1, 3)!;
    infraction(g, 0, press.x, press.z, "sem luvas");
    const zone = g.extra.zones.find((z) => z.x === press.x && z.z === press.z)!;
    expect(zone.strikes).toBe(1);
    expect(zone.state).toBe("piscando");

    // Passa tempo de simulação sem consertar no quadro
    for (let i = 0; i < 600; i++) step(g, 0.05, [EMPTY_INPUT]);
    expect(zone.strikes).toBe(1);
    expect(zone.state).toBe("piscando");

    // Entregas limpas não restauram luminárias
    g.extra.workers[0]!.slowUntil = 0;
    awardDelivery(g, makeItem(g, "caixa", { product: "lanterna", label: "azul", owner: 0 }));
    expect(zone.strikes).toBe(1);
    expect(zone.state).toBe("piscando");
  });

  it("apagão geral da 4ª infração (2J) não expira sozinho e mantém lentidão nas estações", () => {
    const g = createGame(LEVEL_1, 2);
    g.phase = "playing";
    const weld = tileAt(g, 2, 8)!;
    for (let i = 0; i < 4; i++) infraction(g, 0, 1, 3, "teste");
    expect(g.extra.blackout).toBeGreaterThan(0);

    for (let i = 0; i < 600; i++) step(g, 0.05, [EMPTY_INPUT, EMPTY_INPUT]);
    expect(g.extra.blackout).toBeGreaterThan(0);
    g.extra.workers[0]!.slowUntil = 0;
    expect(workSpeed(g, weld)).toBeCloseTo(0.85);
    expect(nextHints(g).find((h) => h.player === null)?.text).toContain("quadro");
  });

  it("no modo solo assistido, apagão só ocorre na 6ª infração", () => {
    const g = createGame(LEVEL_1, 1);
    g.phase = "playing";
    for (let i = 0; i < 4; i++) infraction(g, 0, 1, 3, "teste");
    expect(g.extra.blackout).toBe(0);
    for (let i = 0; i < 2; i++) infraction(g, 0, 1, 3, "teste");
    expect(g.extra.blackout).toBeGreaterThan(0);
  });

  it("somente segurar interagir no quadro (R) por 2 s restaura todas as luminárias e encerra apagão", () => {
    const g = createGame(LEVEL_1, 2);
    g.phase = "playing";
    placeAtPanel(g);

    infraction(g, 0, 1, 3, "inf1");
    infraction(g, 0, 10, 1, "inf2");
    infraction(g, 0, 1, 3, "inf3");
    infraction(g, 0, 10, 1, "inf4");
    expect(g.extra.blackout).toBeGreaterThan(0);
    expect(g.extra.zones.filter((z) => z.strikes > 0).length).toBeGreaterThanOrEqual(2);

    // Segurar por 1 s e soltar zera o progresso sem restaurar
    stepPowerPanel(g, 1, [{ ...EMPTY_INPUT, interact: true, interactPressed: true }, EMPTY_INPUT]);
    expect(g.extra.panelRepair).toBeCloseTo(1);
    stepPowerPanel(g, 0.05, [EMPTY_INPUT, EMPTY_INPUT]);
    expect(g.extra.panelRepair).toBe(0);
    expect(g.extra.blackout).toBeGreaterThan(0);

    // Segurar por T.PANEL_REPAIR_TIME (2 s) restaura todas as luminárias e zera blackout
    stepPowerPanel(g, 1, [{ ...EMPTY_INPUT, interact: true, interactPressed: true }, EMPTY_INPUT]);
    stepPowerPanel(g, T.PANEL_REPAIR_TIME - 1, [{ ...EMPTY_INPUT, interact: true }, EMPTY_INPUT]);
    expect(g.extra.blackout).toBe(0);
    expect(g.extra.panelRepair).toBe(0);
    expect(g.extra.zones.every((z) => z.strikes === 0 && z.state === "acesa")).toBe(true);
    expect(g.extra.notices.some((n) => n.text.includes("energia restaurada"))).toBe(true);
  });

  it("interagir no quadro com energia normal exibe aviso 'Energia normal' e não faz nada", () => {
    const g = createGame(LEVEL_1, 1);
    g.phase = "playing";
    placeAtPanel(g);

    stepPowerPanel(g, 0.05, [{ ...EMPTY_INPUT, interact: true, interactPressed: true }]);
    expect(g.extra.blackout).toBe(0);
    expect(g.extra.panelRepair).toBe(0);
    expect(g.extra.notices.some((n) => n.text === "Energia normal")).toBe(true);
  });

  it("quadro elétrico (R) também restaura apagão na fase 2", () => {
    const g = createGame(LEVEL_2, 2);
    g.phase = "playing";
    placeAtPanel(g);
    for (let i = 0; i < 4; i++) infraction(g, 0, g.players[0]!.pos.x, g.players[0]!.pos.z, "x");
    expect(g.extra.blackout).toBeGreaterThan(0);
    step(g, T.PANEL_REPAIR_TIME / 2, [
      { ...EMPTY_INPUT, interact: true, interactPressed: true },
      EMPTY_INPUT,
    ]);
    step(g, T.PANEL_REPAIR_TIME / 2, [{ ...EMPTY_INPUT, interact: true }, EMPTY_INPUT]);
    expect(g.extra.blackout).toBe(0);
    expect(g.extra.zones.every((z) => z.state === "acesa")).toBe(true);
  });

  it("óleo no piso persiste indefinidamente até ser limpo e respeita T.OIL_MAX", () => {
    const g = createGame(LEVEL_1, 1);
    g.phase = "playing";
    g.nextOilIn = 0;
    stepOil(g, 0.05);
    expect(g.oil).toHaveLength(1);

    // Simula vários minutos sem limpar: as poças não somem por tempo e param em T.OIL_MAX
    for (let i = 0; i < 120; i++) stepOil(g, 1);
    expect(g.oil).toHaveLength(T.OIL_MAX);

    // Somente stepCleaning remove a poça
    const oil = g.oil[0]!;
    const p = g.players[0]!;
    p.pos = { x: oil.x, z: oil.z };
    stepCleaning(g, p, { ...EMPTY_INPUT, interactPressed: true }, 0.8);
    stepCleaning(g, p, EMPTY_INPUT, 0.8);
    expect(g.oil).toHaveLength(T.OIL_MAX - 1);
  });
});
