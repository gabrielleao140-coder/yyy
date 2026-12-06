import type { GraphicsProfile } from "../progress";
import type { Game } from "../sim/game";
import type { EventTargetKind } from "../sim/hints";

export interface GraphicsSpec {
  label: string;
  description: string;
  maxDpr: number;
  shadowMapSize: 512 | 1024;
  bloomScale: number;
  lowFx: boolean;
}

export const GRAPHICS_ORDER: readonly GraphicsProfile[] = ["alta", "media", "baixa"];

export const GRAPHICS_SPECS: Record<GraphicsProfile, GraphicsSpec> = {
  alta: {
    label: "Alta",
    description: "Resolução até 1,25× · sombra 1024 · Bloom completo",
    maxDpr: 1.25,
    shadowMapSize: 1024,
    bloomScale: 0.5,
    lowFx: false,
  },
  media: {
    label: "Média",
    description: "Resolução até 1,0× · sombra 1024 · Bloom reduzido (0,35)",
    maxDpr: 1.0,
    shadowMapSize: 1024,
    bloomScale: 0.35,
    lowFx: false,
  },
  baixa: {
    label: "Baixa",
    description: "Resolução 0,85× · sombra 512 · sem pós-processamento",
    maxDpr: 0.85,
    shadowMapSize: 512,
    bloomScale: 0,
    lowFx: true,
  },
};

export const GRAPHICS_AUTO_COOLDOWN_MS = 3000;
export const GRAPHICS_INCLINE_STREAK = 3;

export interface GraphicsAutoState {
  profile: GraphicsProfile;
  ceiling: GraphicsProfile;
  inclineStreak: number;
  cooldownUntilMs: number;
}

export function createGraphicsAutoState(ceiling: GraphicsProfile): GraphicsAutoState {
  return {
    profile: ceiling,
    ceiling,
    inclineStreak: 0,
    cooldownUntilMs: 0,
  };
}

/**
 * Ajusta qualidade passo a passo (Alta → Média → Baixa e volta com histerese)
 * sem nunca ultrapassar o teto configurado pelo jogador.
 */
export function stepGraphicsAutoState(
  state: GraphicsAutoState,
  direction: "decline" | "incline",
  nowMs: number,
): GraphicsAutoState {
  const curIdx = GRAPHICS_ORDER.indexOf(state.profile);
  const ceilIdx = GRAPHICS_ORDER.indexOf(state.ceiling);

  if (direction === "decline") {
    if (curIdx >= GRAPHICS_ORDER.length - 1) {
      return state.inclineStreak === 0 ? state : { ...state, inclineStreak: 0 };
    }
    if (nowMs < state.cooldownUntilMs) {
      return state.inclineStreak === 0 ? state : { ...state, inclineStreak: 0 };
    }
    return {
      ...state,
      profile: GRAPHICS_ORDER[curIdx + 1]!,
      inclineStreak: 0,
      cooldownUntilMs: nowMs + GRAPHICS_AUTO_COOLDOWN_MS,
    };
  }

  // incline: só sobe após GRAPHICS_INCLINE_STREAK janelas boas seguidas fora do cooldown
  if (curIdx <= ceilIdx) {
    return state.inclineStreak === 0 ? state : { ...state, inclineStreak: 0 };
  }
  if (nowMs < state.cooldownUntilMs) {
    return state;
  }
  const nextStreak = state.inclineStreak + 1;
  if (nextStreak < GRAPHICS_INCLINE_STREAK) {
    return { ...state, inclineStreak: nextStreak };
  }
  return {
    ...state,
    profile: GRAPHICS_ORDER[Math.max(ceilIdx, curIdx - 1)]!,
    inclineStreak: 0,
    cooldownUntilMs: nowMs + GRAPHICS_AUTO_COOLDOWN_MS,
  };
}

export function resolveProfileDpr(
  profile: GraphicsProfile,
  deviceDpr = 1,
  splitActive = false,
): number {
  const maxDpr = GRAPHICS_SPECS[profile].maxDpr;
  const base =
    profile === "baixa"
      ? maxDpr
      : Math.min(Math.max(1, Number.isFinite(deviceDpr) ? deviceDpr : 1), maxDpr);
  return splitActive ? Math.min(base, 1) : base;
}

export interface ShadowFrustum {
  target: [number, number, number];
  position: [number, number, number];
  left: number;
  right: number;
  top: number;
  bottom: number;
  near: number;
  far: number;
  span: number;
}

/**
 * Calcula o frustum ortográfico exato da luz direcional no espaço da luz
 * para cobrir apenas a área útil de cada fase.
 */
export function computeShadowFrustum(warehouse: boolean, w: number, h: number): ShadowFrustum {
  const tx = warehouse ? (w - 1) / 2 : 7.5;
  const tz = warehouse ? (h - 1) / 2 : 4.5;
  const ly = warehouse ? 32 : 16;
  const lx = tx + 4;
  const lz = tz + 10;

  // Área útil (em tiles): hall + docas/caminhões externos na Fase 1; hall + pátio modal na Fase 2
  const minX = warehouse ? -3.5 : -1.0;
  const maxX = warehouse ? Math.max(w - 1, 61) : w + 4.5;
  const minY = 0;
  const maxY = warehouse ? 5.5 : 3.2;
  const minZ = warehouse ? -0.5 : -0.8;
  const maxZ = warehouse ? Math.max(h - 1, 33) : h - 0.2;

  const fx = tx - lx;
  const fy = 0 - ly;
  const fz = tz - lz;
  const fLen = Math.hypot(fx, fy, fz) || 1;
  const fnx = fx / fLen;
  const fny = fy / fLen;
  const fnz = fz / fLen;

  // xAxis = normalize(f × worldUp(0,1,0)) = normalize(-fnz, 0, fnx)
  const rxRaw = -fnz;
  const rzRaw = fnx;
  const rLen = Math.hypot(rxRaw, rzRaw) || 1;
  const rx = rxRaw / rLen;
  const rz = rzRaw / rLen;

  // yAxis = xAxis × f (orthogonal light-space up)
  const ux = -rz * fny;
  const uy = rz * fnx - rx * fnz;
  const uz = rx * fny;

  let left = Infinity;
  let right = -Infinity;
  let bottom = Infinity;
  let top = -Infinity;
  let near = Infinity;
  let far = -Infinity;

  for (const x of [minX, maxX]) {
    for (const y of [minY, maxY]) {
      for (const z of [minZ, maxZ]) {
        const dx = x - lx;
        const dy = y - ly;
        const dz = z - lz;
        const px = dx * rx + dz * rz;
        const py = dx * ux + dy * uy + dz * uz;
        const pz = dx * fnx + dy * fny + dz * fnz;
        if (px < left) left = px;
        if (px > right) right = px;
        if (py < bottom) bottom = py;
        if (py > top) top = py;
        if (pz < near) near = pz;
        if (pz > far) far = pz;
      }
    }
  }

  const rLeft = Math.floor((left - 0.5) * 2) / 2;
  const rRight = Math.ceil((right + 0.5) * 2) / 2;
  const rBottom = Math.floor((bottom - 0.5) * 2) / 2;
  const rTop = Math.ceil((top + 0.5) * 2) / 2;
  const rNear = Math.max(1, Math.floor(near - 1));
  const rFar = Math.ceil(far + 2);
  const span = Math.max(Math.abs(rLeft), Math.abs(rRight), Math.abs(rBottom), Math.abs(rTop));

  return {
    target: [tx, 0, tz],
    position: [lx, ly, lz],
    left: rLeft,
    right: rRight,
    top: rTop,
    bottom: rBottom,
    near: rNear,
    far: rFar,
    span,
  };
}

export interface EdgeArrowSlot {
  active: boolean;
  offScreen: boolean;
  player: number;
  kind: EventTargetKind;
  label: string;
  color: string;
  leftPct: number;
  topPct: number;
  angleDeg: number;
}

function makeEdgeSlot(player: number): EdgeArrowSlot {
  return {
    active: false,
    offScreen: false,
    player,
    kind: "panel",
    label: "",
    color: "#fbbf24",
    leftPct: 50,
    topPct: 50,
    angleDeg: 0,
  };
}

/** The live game for the current run. Scene components read it inside useFrame. */
export const runtime: {
  game: Game | null;
  lookX: number;
  lookY: number;
  lookReset: boolean;
  playerLooks: { x: number; y: number }[];
  playerLookResets: boolean[];
  splitActive: boolean;
  sceneActive: boolean;
  graphicsProfile: GraphicsProfile;
  viewportHooks: Set<(viewerIdx: number, elapsedTime: number) => void>;
  edgeArrows: EdgeArrowSlot[];
} = {
  game: null,
  lookX: 0,
  lookY: 0,
  lookReset: false,
  playerLooks: [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ],
  playerLookResets: [false, false, false, false],
  splitActive: false,
  sceneActive: true,
  graphicsProfile: "alta",
  viewportHooks: new Set(),
  edgeArrows: [makeEdgeSlot(0), makeEdgeSlot(1), makeEdgeSlot(2), makeEdgeSlot(3)],
};

export function clearEdgeArrows() {
  for (const slot of runtime.edgeArrows) {
    slot.active = false;
    slot.offScreen = false;
  }
}

export { DOCK_COLORS, PLAYER_COLORS } from "../colors";

let cachedPerfFlag: boolean | null = null;

export function isPerfEnabled(): boolean {
  if (cachedPerfFlag !== null) return cachedPerfFlag;
  if (typeof window === "undefined") return false;
  cachedPerfFlag = new URLSearchParams(window.location.search).get("perf") === "1";
  return cachedPerfFlag;
}
