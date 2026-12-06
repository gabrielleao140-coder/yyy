import { describe, expect, it } from "vitest";
import { T } from "../sim/constants";
import { infraction } from "../sim/evolution";
import { createGame, makeItem, step, tileAt } from "../sim/game";
import { LEVEL_1 } from "../sim/level1";
import { LEVEL_2 } from "../sim/level2";
import { EMPTY_INPUT } from "../sim/types";
import {
  CHARACTER_APPEARANCE,
  characterVariant,
  computePanelPose,
  computeWeldingPose,
  panelIndicatorState,
  panelLeverAngle,
  resolveCharacterAction,
  shouldShowWeldingMask,
  weldingMaskAngle,
} from "./characterAction";

describe("characterAction", () => {
  it("diferencia a aparência de Lumi (pares) e Beni (ímpares) incluindo diamante e máquina de solda", () => {
    expect(characterVariant(0)).toBe("lumi");
    expect(characterVariant(1)).toBe("beni");
    expect(characterVariant(2)).toBe("lumi");
    expect(characterVariant(3)).toBe("beni");

    expect(CHARACTER_APPEARANCE.lumi.overallsOrPants).toBe("#7232e0");
    expect(CHARACTER_APPEARANCE.lumi.shirt).toBe("#f3df8a");
    expect(CHARACTER_APPEARANCE.lumi.diamond).toBe("#3d8bfd");
    expect(CHARACTER_APPEARANCE.lumi.welderBody).toBe("#7232e0");

    expect(CHARACTER_APPEARANCE.beni.shirt).toBe("#3a7de8");
    expect(CHARACTER_APPEARANCE.beni.beltOrTrim).toBe("#e8871a");
    expect(CHARACTER_APPEARANCE.beni.boots).toBe("#e8d3a0");
    expect(CHARACTER_APPEARANCE.beni.diamond).toBe("#f5c518");
    expect(CHARACTER_APPEARANCE.beni.welderBody).toBe("#3a7de8");
  });

  it("detecta soldagem em progresso na estação weld a partir do estado da simulação", () => {
    const g = createGame(LEVEL_1, 2);
    g.phase = "playing";
    const weld = tileAt(g, 2, 8)!;
    weld.item = makeItem(g, "placa", { owner: 0 });
    const lumi = g.players[0]!;
    lumi.pos = { x: 2, z: 7 };
    lumi.facing = { x: 0, z: 1 };
    lumi.target = weld.z * g.w + weld.x;

    step(g, 1.2, [{ ...EMPTY_INPUT, interact: true }, EMPTY_INPUT]);
    const act = resolveCharacterAction(g, 0);
    expect(act.kind).toBe("weld");
    expect(act.faceTarget).toEqual({ x: weld.x, z: weld.z });
    expect(act.progress).toBeGreaterThan(0);
    expect(act.progress).toBeLessThan(1);
    expect(weldingMaskAngle(true)).toBeGreaterThan(0);
    expect(weldingMaskAngle(false)).toBeLessThan(-1);
  });

  it("detecta reparo do quadro elétrico e sincroniza ângulo da alavanca e LEDs", () => {
    const g = createGame(LEVEL_1, 2);
    g.phase = "playing";
    const panel = g.tiles.find((t) => t.kind === "panel")!;
    infraction(g, 1, 1, 3, "teste");

    const beni = g.players[1]!;
    beni.pos = { x: panel.x, z: panel.z + 1 };
    beni.facing = { x: 0, z: -1 };
    beni.target = panel.z * g.w + panel.x;

    expect(panelIndicatorState(true)).toBe("red");
    const angleStart = panelLeverAngle(true, 0, T.PANEL_REPAIR_TIME);

    step(g, 1, [EMPTY_INPUT, { ...EMPTY_INPUT, interact: true, interactPressed: true }]);
    const act = resolveCharacterAction(g, 1);
    expect(act.kind).toBe("panel");
    expect(act.faceTarget).toEqual({ x: panel.x, z: panel.z });
    expect(act.progress).toBeCloseTo(0.5);

    const angleMid = panelLeverAngle(true, g.extra.panelRepair, T.PANEL_REPAIR_TIME);
    expect(angleMid).toBeGreaterThan(angleStart);

    step(g, T.PANEL_REPAIR_TIME - 1, [EMPTY_INPUT, { ...EMPTY_INPUT, interact: true }]);
    expect(g.extra.panelRepair).toBe(0);
    expect(resolveCharacterAction(g, 1).hasLightIssue).toBe(false);
    expect(panelIndicatorState(false)).toBe("green");
    expect(panelLeverAngle(false, 0, T.PANEL_REPAIR_TIME)).toBeCloseTo(0.75);
  });

  it("calcula poses procedurais respeitando modo reduzido e progresso da alavanca", () => {
    const weldA = computeWeldingPose(0.25, false);
    const weldB = computeWeldingPose(0.45, false);
    expect(weldA.torsoX).toBeGreaterThan(0);
    expect(weldA.armRightY).toBeGreaterThan(1);
    expect(weldA.armRightY).not.toBe(weldB.armRightY);

    const reducedA = computeWeldingPose(0.25, true);
    const reducedB = computeWeldingPose(0.45, true);
    expect(reducedA).toEqual(reducedB);

    const panelStart = computePanelPose(0);
    const panelEnd = computePanelPose(1);
    expect(panelEnd.armLeftX).toBeGreaterThan(panelStart.armLeftX);
    expect(panelEnd.armRightX).toBeGreaterThan(panelStart.armRightX);
  });

  it("exibe máscara de solda apenas na fase 1 e fora da cabine", () => {
    const g1 = createGame(LEVEL_1, 4);
    expect(shouldShowWeldingMask(g1, false)).toBe(true);
    expect(shouldShowWeldingMask(g1, true)).toBe(false);

    const g2 = createGame(LEVEL_2, 4);
    expect(shouldShowWeldingMask(g2, false)).toBe(false);
  });
});
