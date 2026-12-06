import { notice } from "./evolution";
import type { Game } from "./game";
import type { OilSpill, Player, PlayerInput } from "./types";
import { interactionKey } from "./warehouseWorld";

export const CLEANING_DURATION = 1.5;
export const CLEANING_COINS = 5;
export const CLEANING_RADIUS = 1.4;
export function nearbyOil(g: Game, p: Player): OilSpill | undefined {
  let best: OilSpill | undefined;
  let bestDist = Infinity;
  for (const o of g.oil) {
    if (o.t <= 0 || (o.cleaner !== undefined && o.cleaner !== p.id)) continue;
    const d = Math.hypot(o.x - p.pos.x, o.z - p.pos.z);
    if (d <= CLEANING_RADIUS && d < bestDist) {
      best = o;
      bestDist = d;
    }
  }
  return best;
}
export function cleaningHint(g: Game, p: Player, localControls = false): string | null {
  if (g.phase !== "playing") return null;
  if (p.cleaning)
    return `Limpando óleo · ${Math.min(100, Math.round((p.cleaning.progress / CLEANING_DURATION) * 100))}%`;
  const w = g.logistics.workers[p.id];
  if (p.held || w?.vehicle || (w?.carrying ?? -1) >= 0 || (w?.jack ?? -1) >= 0) return null;
  return nearbyOil(g, p) ? `[${interactionKey(localControls ? 0 : p.id)}] Limpar óleo` : null;
}
// Returns true while the interaction owns the player; the caller skips movement.
export function stepCleaning(g: Game, p: Player, input: PlayerInput, dt: number): boolean {
  let active = p.cleaning;
  let started = false;
  if (!active) {
    const w = g.logistics.workers[p.id];
    if (
      !(input.interactPressed || input.contextPressed) ||
      p.held ||
      p.stunT > 0 ||
      w?.vehicle ||
      (w?.carrying ?? -1) >= 0 ||
      (w?.jack ?? -1) >= 0
    )
      return false;
    const oil = nearbyOil(g, p);
    if (!oil) return false;
    active = { x: oil.x, z: oil.z, startX: p.pos.x, startZ: p.pos.z, progress: 0 };
    p.cleaning = active;
    oil.cleaner = p.id;
    started = true;
    const dx = oil.x - p.pos.x;
    const dz = oil.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.01) {
      p.facing.x = dx / d;
      p.facing.z = dz / d;
    }
  }
  const oil = g.oil.find((o) => o.x === active.x && o.z === active.z && o.t > 0);
  if (
    !oil ||
    p.stunT > 0 ||
    (!started && (input.dash || input.pick)) ||
    Math.hypot(input.moveX, input.moveZ) > 0.15 ||
    Math.hypot(p.pos.x - active.startX, p.pos.z - active.startZ) > 0.2
  ) {
    if (oil) {
      delete oil.cleaner;
      oil.cleanProgress = 0;
    }
    p.cleaning = null;
    p.working = false;
    return false;
  }
  p.vel.x = 0;
  p.vel.z = 0;
  p.dashT = 0;
  p.moving = false;
  p.working = true;
  const before = active.progress;
  active.progress += dt;
  oil.cleanProgress = active.progress / CLEANING_DURATION;
  if (Math.floor(before * 3) !== Math.floor(active.progress * 3)) g.events.push({ type: "clean" });
  if (active.progress >= CLEANING_DURATION - 1e-6) {
    g.oil.splice(g.oil.indexOf(oil), 1);
    g.extra.coins += CLEANING_COINS;
    g.score += CLEANING_COINS;
    notice(
      g,
      `${g.extra.workers[p.id]?.name ?? "Equipe"}: óleo limpo · +${CLEANING_COINS} coins`,
      active.x,
      active.z,
      true,
    );
    g.events.push({ type: "logistics", good: true });
    p.cleaning = null;
    p.onOil = false;
    p.working = false;
  }
  return true;
}
