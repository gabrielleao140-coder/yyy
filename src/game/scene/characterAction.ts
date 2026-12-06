import { T } from "../sim/constants";
import type { Game } from "../sim/game";
import type { Tile } from "../sim/types";

export type CharacterVariant = "lumi" | "beni";
export type CharacterActionKind = "weld" | "panel" | "clean" | "none";

export interface CharacterOutfit {
  variant: CharacterVariant;
  skin: string;
  shirt: string;
  overallsOrPants: string;
  beltOrTrim: string;
  reflective: string;
  gloves: string;
  boots: string;
  hair: string;
  diamond: string;
  welderBody: string;
  welderPanel: string;
}

export const CHARACTER_APPEARANCE: Record<CharacterVariant, CharacterOutfit> = {
  lumi: {
    variant: "lumi",
    skin: "#f3d0b0",
    shirt: "#f3df8a",
    overallsOrPants: "#7232e0",
    beltOrTrim: "#7232e0",
    reflective: "#f3df8a",
    gloves: "#d49b27",
    boots: "#3c2d2e",
    hair: "#b86330",
    diamond: "#3d8bfd",
    welderBody: "#7232e0",
    welderPanel: "#f5c518",
  },
  beni: {
    variant: "beni",
    skin: "#5a3826",
    shirt: "#3a7de8",
    overallsOrPants: "#3752d8",
    beltOrTrim: "#e8871a",
    reflective: "#f5d158",
    gloves: "#d49b27",
    boots: "#e8d3a0",
    hair: "#382520",
    diamond: "#f5c518",
    welderBody: "#3a7de8",
    welderPanel: "#f5c518",
  },
};

export interface CharacterActionState {
  kind: CharacterActionKind;
  targetTile: Tile | null;
  targetIndex: number;
  progress: number;
  faceTarget: { x: number; z: number } | null;
  hasLightIssue: boolean;
}

export interface ProceduralBonePose {
  torsoX: number;
  headX: number;
  armRightX: number;
  armRightY: number;
  armRightZ: number;
  armLeftX: number;
  armLeftY: number;
  armLeftZ: number;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function characterVariant(idx: number): CharacterVariant {
  return Math.abs(Math.trunc(idx)) % 2 === 0 ? "lumi" : "beni";
}

export function hasPowerPanelIssue(game: Game): boolean {
  return game.extra.blackout > 0 || game.extra.zones.some((z) => z.strikes > 0);
}

export function shouldShowWeldingMask(game: Game, seated: boolean): boolean {
  if (seated) return false;
  return !game.level.mode || game.level.mode === "production";
}

export function resolveCharacterAction(game: Game, playerIdx: number): CharacterActionState {
  const p = game.players[playerIdx];
  const hasLightIssue = hasPowerPanelIssue(game);
  if (!p) {
    return {
      kind: "none",
      targetTile: null,
      targetIndex: -1,
      progress: 0,
      faceTarget: null,
      hasLightIssue,
    };
  }

  if (p.cleaning) {
    return {
      kind: "clean",
      targetTile: null,
      targetIndex: -1,
      progress: clamp01(p.cleaning.progress),
      faceTarget: { x: p.cleaning.x, z: p.cleaning.z },
      hasLightIssue,
    };
  }

  if (p.working) {
    const targeted = p.target >= 0 ? game.tiles[p.target] : undefined;
    if (targeted?.kind === "weld") {
      return {
        kind: "weld",
        targetTile: targeted,
        targetIndex: p.target,
        progress: clamp01(targeted.progress / T.WELD_TIME),
        faceTarget: { x: targeted.x, z: targeted.z },
        hasLightIssue,
      };
    }

    let panelTile: Tile | undefined = targeted?.kind === "panel" ? targeted : undefined;
    let panelIndex = panelTile ? p.target : -1;
    if (!panelTile && (hasLightIssue || game.extra.panelRepair > 0)) {
      for (let i = 0; i < game.tiles.length; i++) {
        const t = game.tiles[i]!;
        if (t.kind === "panel" && Math.hypot(t.x - p.pos.x, t.z - p.pos.z) <= 1.35) {
          panelTile = t;
          panelIndex = i;
          break;
        }
      }
    }

    if (panelTile) {
      return {
        kind: "panel",
        targetTile: panelTile,
        targetIndex: panelIndex,
        progress: clamp01(game.extra.panelRepair / T.PANEL_REPAIR_TIME),
        faceTarget: { x: panelTile.x, z: panelTile.z },
        hasLightIssue,
      };
    }
  }

  return {
    kind: "none",
    targetTile: null,
    targetIndex: -1,
    progress: 0,
    faceTarget: null,
    hasLightIssue,
  };
}

export function weldingMaskAngle(welding: boolean): number {
  return welding ? 0.05 : -1.18;
}

export function panelLeverAngle(
  hasIssue: boolean,
  panelRepair: number,
  repairTime = T.PANEL_REPAIR_TIME,
): number {
  if (!hasIssue) return 0.75;
  const f = clamp01(repairTime > 0 ? panelRepair / repairTime : 0);
  return -0.85 + f * 1.6;
}

export function panelIndicatorState(hasIssue: boolean): "red" | "green" {
  return hasIssue ? "red" : "green";
}

export function computeWeldingPose(time: number, reduced = false): ProceduralBonePose {
  const weave = reduced ? 0 : Math.sin(time * 9) * 0.12;
  const nod = reduced ? 0 : Math.cos(time * 7) * 0.05;
  return {
    torsoX: 0.22,
    headX: 0.2,
    armRightX: 0.22 + nod,
    armRightY: 1.28 + weave,
    armRightZ: 0.04,
    armLeftX: 0.06,
    armLeftY: -0.22,
    armLeftZ: -0.72,
  };
}

export function computePanelPose(progress: number): ProceduralBonePose {
  const f = clamp01(progress);
  const armTilt = -0.45 + f * 0.85;
  return {
    torsoX: 0.15,
    headX: -0.08,
    armRightX: armTilt,
    armRightY: 1.34,
    armRightZ: 0.02,
    armLeftX: armTilt,
    armLeftY: -1.34,
    armLeftZ: -0.02,
  };
}
