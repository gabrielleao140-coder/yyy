import { T } from "./constants";

export type PlayerCount = 1 | 2 | 3 | 4;

export type DifficultyBadge = "Solo · Assistido" | "Dupla" | "Grupo · Desafio";

export interface DifficultyProfile {
  playerCount: PlayerCount;
  badge: DifficultyBadge;
  /** Multiplier for raw-material spawner intervals. */
  spawnInterval: number;
  /** Multiplier for normal order deadlines. */
  orderTime: number;
  /** Multiplier for VIP order deadlines. */
  vipTime: number;
  /** Multiplier relative to the 2-player reference order interval. */
  orderInterval: number;
  /** Multiplier for maximum simultaneous orders (relative to 4). */
  maxOrders: number;
  /** Multiplier for press warn/overtime windows before burning. */
  pressOvertime: number;
  /** Multiplier for score penalties. */
  penaltyScale: number;
  /** Multiplier for oil timing and infractions between blackouts. */
  hazardInterval: number;
  /** Multiplier for star thresholds and main contract targets. */
  starScale: number;
}

const PROFILES: Record<PlayerCount, DifficultyProfile> = {
  1: {
    playerCount: 1,
    badge: "Solo · Assistido",
    spawnInterval: 1.35,
    orderTime: 1.3,
    vipTime: 1.3,
    orderInterval: 1.5,
    maxOrders: 0.75,
    pressOvertime: 1.5,
    penaltyScale: 0.7,
    hazardInterval: 1.5,
    starScale: 0.5,
  },
  2: {
    playerCount: 2,
    badge: "Dupla",
    spawnInterval: 1,
    orderTime: 1,
    vipTime: 1,
    orderInterval: 1,
    maxOrders: 1,
    pressOvertime: 1,
    penaltyScale: 1,
    hazardInterval: 1,
    starScale: 1,
  },
  3: {
    playerCount: 3,
    badge: "Grupo · Desafio",
    spawnInterval: 0.8,
    orderTime: 0.9,
    vipTime: 0.9,
    orderInterval: 0.8,
    maxOrders: 1.25,
    pressOvertime: 0.85,
    penaltyScale: 1.2,
    hazardInterval: 0.8,
    starScale: 1.3,
  },
  4: {
    playerCount: 4,
    badge: "Grupo · Desafio",
    spawnInterval: 0.65,
    orderTime: 0.8,
    vipTime: 0.8,
    orderInterval: 0.65,
    maxOrders: 1.5,
    pressOvertime: 0.75,
    penaltyScale: 1.4,
    hazardInterval: 0.6,
    starScale: 1.6,
  },
};

/** 2-player reference divisor used in stepEvents so 2p preserves exact current pace. */
const REF_ORDER_DIVISOR = 1.5;

export function clampPlayerCount(playerCount: number): PlayerCount {
  const n = Math.round(playerCount);
  if (n <= 1) return 1;
  if (n === 2) return 2;
  if (n === 3) return 3;
  return 4;
}

export function difficultyFor(playerCount: number): DifficultyProfile {
  return PROFILES[clampPlayerCount(playerCount)];
}

export function spawnIntervalFor(baseInterval: number, playerCount: number): number {
  return baseInterval * difficultyFor(playerCount).spawnInterval;
}

export function orderDeadlineFor(vip: boolean, playerCount: number): number {
  const d = difficultyFor(playerCount);
  return Math.round(vip ? T.VIP_TIME * d.vipTime : T.ORDER_TIME * d.orderTime);
}

export function orderIntervalFor(baseOrderInterval: number, playerCount: number): number {
  return (baseOrderInterval / REF_ORDER_DIVISOR) * difficultyFor(playerCount).orderInterval;
}

export function maxOrdersFor(playerCount: number): number {
  return Math.max(1, Math.round(T.MAX_ORDERS * difficultyFor(playerCount).maxOrders));
}

export function pressLimitsFor(playerCount: number): { warn: number; overtime: number } {
  const s = difficultyFor(playerCount).pressOvertime;
  return {
    warn: Number((T.PRESS_WARN * s).toFixed(2)),
    overtime: Number((T.PRESS_OVERTIME * s).toFixed(2)),
  };
}

export function oilTimingFor(
  baseOilInterval: number,
  playerCount: number,
): { first: number; interval: number } {
  const h = difficultyFor(playerCount).hazardInterval;
  return {
    first: Number((T.OIL_FIRST * h).toFixed(2)),
    interval: Number((baseOilInterval * h).toFixed(2)),
  };
}

export function blackoutEveryFor(playerCount: number): number {
  return Math.max(2, Math.round(4 * difficultyFor(playerCount).hazardInterval));
}

export function epiPenaltyFor(playerCount: number): number {
  return Math.max(1, Math.round(2 * difficultyFor(playerCount).penaltyScale));
}

export function difficultySummary(playerCount: number): {
  badge: DifficultyBadge;
  playerCount: PlayerCount;
  starScaleText: string;
  maxOrders: number;
  pressOvertime: number;
  orderTime: number;
  penaltyText: string;
  blackoutEvery: number;
} {
  const d = difficultyFor(playerCount);
  const press = pressLimitsFor(d.playerCount);
  return {
    badge: d.badge,
    playerCount: d.playerCount,
    starScaleText: `${d.starScale.toFixed(d.starScale % 1 === 0 ? 1 : 2).replace(/\.0$/, "")}×`,
    maxOrders: maxOrdersFor(d.playerCount),
    pressOvertime: press.overtime,
    orderTime: orderDeadlineFor(false, d.playerCount),
    penaltyText: `${Math.round(d.penaltyScale * 100)}%`,
    blackoutEvery: blackoutEveryFor(d.playerCount),
  };
}
