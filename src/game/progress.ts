import { type Modules, type ModuleKey, MODULES } from "./epi";
import { AGV_PRICES, type FleetKey } from "./fleet";
import { PRODUCTS } from "./sim/items";
import type { ProductKind } from "./sim/types";
export const PROGRESS_KEY = "turno-caotico:progresso";
export type ProductStock = Record<ProductKind, number>;
export type GraphicsProfile = "alta" | "media" | "baixa";
export interface Progress {
  coins: number;
  modules: Modules;
  agv: number;
  unlocked: number;
  bestStars: [number, number];
  names: string[];
  reduced: boolean;
  graphics: GraphicsProfile;
  stockByProduct: ProductStock;
}
export function splitLegacyStock(totalRaw: number): ProductStock {
  const total = Math.max(0, Math.min(99, Math.floor(Number.isFinite(totalRaw) ? totalRaw : 0)));
  const base = Math.floor(total / PRODUCTS.length);
  let rem = total % PRODUCTS.length;
  const out: ProductStock = { lanterna: base, radio: base, controle: base };
  for (const p of PRODUCTS) {
    if (rem > 0) {
      out[p] += 1;
      rem--;
    }
  }
  return out;
}
export function defaultProgress(): Progress {
  return {
    coins: 0,
    modules: { turbo: 0, bateria: 0, drone: 0, kanban: 0 },
    agv: 0,
    unlocked: 1,
    bestStars: [0, 0],
    names: ["Lumi", "Beni", "Lumi 2", "Beni 2"],
    reduced: false,
    graphics: "alta",
    stockByProduct: { lanterna: 3, radio: 3, controle: 2 },
  };
}
export function normalizeNames(names: string[]) {
  const defaults = ["Lumi", "Beni", "Lumi 2", "Beni 2"];
  const used = new Set<string>();
  return defaults.map((fallback, index) => {
    const base = (names[index] ?? "").trim().slice(0, 12) || fallback;
    let name = base;
    let suffix = 2;
    while (used.has(name.toLocaleLowerCase())) name = `${base.slice(0, 8)} (${suffix++})`;
    used.add(name.toLocaleLowerCase());
    return name;
  });
}
export function readProgress(): Progress {
  const fallback = defaultProgress();
  try {
    const data = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "null");
    if (!data || typeof data !== "object") return fallback;
    const level = (v: unknown, min = 0) =>
      typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(3, Math.floor(v))) : min;
    const count = (v: unknown) =>
      typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(99, Math.floor(v))) : 0;
    for (const key of Object.keys(MODULES) as ModuleKey[])
      fallback.modules[key] = level(data.modules?.[key]);
    fallback.agv = level(data.agv, 0);
    fallback.coins =
      typeof data.coins === "number" && Number.isFinite(data.coins)
        ? Math.max(0, Math.floor(data.coins))
        : 0;
    const unlockedLevel = (v: unknown) =>
      typeof v === "number" && Number.isFinite(v) ? Math.max(1, Math.min(2, Math.floor(v))) : 1;
    fallback.unlocked = unlockedLevel(data.unlocked);
    const star = (v: unknown) =>
      typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 3 ? v : 0;
    if (Array.isArray(data.bestStars)) {
      fallback.bestStars = [star(data.bestStars[0]), star(data.bestStars[1])];
    }
    if (data.graphics === "alta" || data.graphics === "media" || data.graphics === "baixa") {
      fallback.graphics = data.graphics;
      fallback.reduced = data.graphics === "baixa";
    } else {
      fallback.reduced = data.reduced === true;
      fallback.graphics = fallback.reduced ? "baixa" : "alta";
    }
    if (data.stockByProduct && typeof data.stockByProduct === "object") {
      fallback.stockByProduct = {
        lanterna: count(data.stockByProduct.lanterna),
        radio: count(data.stockByProduct.radio),
        controle: count(data.stockByProduct.controle),
      };
    } else if (typeof data.stock === "number" && Number.isFinite(data.stock)) {
      fallback.stockByProduct = splitLegacyStock(data.stock);
    }
    fallback.names = normalizeNames(
      Array.isArray(data.names)
        ? data.names.map((n: unknown) => (typeof n === "string" ? n : ""))
        : fallback.names,
    );
    return fallback;
  } catch {
    return fallback;
  }
}
export function saveProgress(progress: Progress) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    /* Storage may be disabled or full; play remains available. */
  }
}
export function formatStars(stars: number): string {
  const n = Number.isInteger(stars) && stars >= 0 && stars <= 3 ? stars : 0;
  return "★".repeat(n) + "☆".repeat(3 - n);
}
export function recordBestStars(progress: Progress, levelIndex: number, stars: number): Progress {
  if (!Number.isInteger(levelIndex) || levelIndex < 0 || levelIndex > 1) return progress;
  const earned =
    typeof stars === "number" && Number.isFinite(stars)
      ? Math.max(0, Math.min(3, Math.floor(stars)))
      : 0;
  const current = progress.bestStars[levelIndex] ?? 0;
  if (earned <= current) return progress;
  const bestStars: [number, number] = [...progress.bestStars];
  bestStars[levelIndex] = earned;
  return { ...progress, bestStars };
}
export function canPurchaseAgv(progress: Progress): boolean {
  return (progress.bestStars[0] ?? 0) === 3;
}
export function purchase(progress: Progress, key: ModuleKey | FleetKey): Progress {
  if (key === "agv") {
    if (!canPurchaseAgv(progress)) return progress;
    const current = progress.agv;
    if (current >= 3) return progress;
    const price = AGV_PRICES[current + 1] ?? Infinity;
    if (progress.coins < price) return progress;
    return {
      ...progress,
      coins: progress.coins - price,
      agv: current + 1,
    };
  }
  const current = progress.modules[key];
  if (current >= 3) return progress;
  const price = MODULES[key].prices[current + 1] ?? Infinity;
  if (progress.coins < price) return progress;
  return {
    ...progress,
    coins: progress.coins - price,
    modules: { ...progress.modules, [key]: current + 1 },
  };
}
