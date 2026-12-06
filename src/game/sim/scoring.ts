import { difficultyFor } from "./difficulty";
import type { ProductKind } from "./types";

export const PRODUCT_VALUE: Record<ProductKind, number> = {
  lanterna: 20,
  controle: 20,
  radio: 30,
};

export const VIP_MULTIPLIER = 1.5;
export const MAX_TIP = 10;
export const PENALTY = { expired: 10, wrong: 5, waste: 5 } as const;

export function penaltiesFor(playerCount = 2): {
  expired: number;
  wrong: number;
  waste: number;
} {
  const s = difficultyFor(playerCount).penaltyScale;
  return {
    expired: Math.round(PENALTY.expired * s),
    wrong: Math.round(PENALTY.wrong * s),
    waste: Math.round(PENALTY.waste * s),
  };
}

export function scaleThresholds(
  thresholds: readonly [number, number, number],
  playerCount = 2,
): [number, number, number] {
  const s = difficultyFor(playerCount).starScale;
  return [
    Math.round(thresholds[0] * s),
    Math.round(thresholds[1] * s),
    Math.round(thresholds[2] * s),
  ];
}

/** Streak of on-time deliveries (including this one) → multiplier: 1x, 1.25x, 1.5x, 1.75x, capped at 2x. */
export function comboMultiplier(streak: number): number {
  if (streak <= 1) return 1;
  return Math.min(1 + 0.25 * (streak - 1), 2);
}

export function deliveryPoints(o: {
  product: ProductKind;
  timeLeft: number;
  total: number;
  vip: boolean;
  streak: number;
}): number {
  const base = PRODUCT_VALUE[o.product] * (o.vip ? VIP_MULTIPLIER : 1);
  const tip = Math.round(MAX_TIP * Math.max(0, Math.min(1, o.timeLeft / o.total)));
  return Math.round((base + tip) * comboMultiplier(o.streak));
}

export function starsFor(
  score: number,
  thresholds: [number, number, number],
  playerCount?: number,
): number {
  const scaled = playerCount !== undefined ? scaleThresholds(thresholds, playerCount) : thresholds;
  let s = 0;
  for (const t of scaled) if (score >= t) s++;
  return s;
}
