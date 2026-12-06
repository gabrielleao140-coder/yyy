// Regras puras das fases de armazenagem e distribuição. Não importa React nem three.js.
import { infraction, notice } from "./evolution";
import { contractTarget } from "../missions";
import { stepCleaning, cleaningHint } from "./cleaning";
import {
  PRODUCT_BLOCK_LETTER,
  PRODUCT_COLOR_NAME,
  PRODUCT_COLORS,
  PRODUCT_LABEL,
  PRODUCT_SYMBOL,
  PRODUCTS,
} from "./items";
import {
  WAVE_NAMES,
  createWarehouseRun,
  selectWarehouseModal,
  stepWarehouseRun,
  warehouseHint,
  warehouseWorker,
  waveForTime,
  type WarehouseOrder,
  type WarehouseRun,
  type WarehouseWave,
} from "./warehouse";
import {
  AISLE_AGV_ROUTES,
  SUPPLIER_DOCK,
  TERMINAL_POINT,
  WAREHOUSE_SLOT_DEFS,
  ZONES,
  interactionKey,
  pickKey,
  type WarehouseSlotDef,
} from "./warehouseWorld";
import { T } from "./constants";
import { targetTile, tileAt, tileIndex, type Game } from "./game";
import type { Player, PlayerInput, ProductKind, TransportModal } from "./types";

export const MODAL_ORDER: TransportModal[] = [
  "rodoviario",
  "ferroviario",
  "aeroviario",
  "maritimo",
];
export const MODAL_LABEL: Record<TransportModal, string> = {
  rodoviario: "Rodoviário",
  ferroviario: "Ferroviário",
  aeroviario: "Aéreo",
  maritimo: "Marítimo",
};
export const MODAL_COLORS: Record<TransportModal, string> = {
  rodoviario: "#f2c230",
  ferroviario: "#3d8bfd",
  aeroviario: "#3ecf8e",
  maritimo: "#39dacf",
};

export interface ModalSpec {
  modal: TransportModal;
  shortcut: "1" | "2" | "3" | "4";
  cost: number;
  transitTime: number;
  capacity: number;
  delayRisk: number;
  delayExtra: number;
}

export const MODAL_SPECS: Record<TransportModal, ModalSpec> = {
  rodoviario: {
    modal: "rodoviario",
    shortcut: "1",
    cost: 10,
    transitTime: 14,
    capacity: 2,
    delayRisk: 0.15,
    delayExtra: 6,
  },
  ferroviario: {
    modal: "ferroviario",
    shortcut: "2",
    cost: 14,
    transitTime: 22,
    capacity: 4,
    delayRisk: 0.1,
    delayExtra: 8,
  },
  aeroviario: {
    modal: "aeroviario",
    shortcut: "3",
    cost: 26,
    transitTime: 6,
    capacity: 1,
    delayRisk: 0.05,
    delayExtra: 4,
  },
  maritimo: {
    modal: "maritimo",
    shortcut: "4",
    cost: 8,
    transitTime: 34,
    capacity: 6,
    delayRisk: 0.25,
    delayExtra: 12,
  },
};

export interface ProductStockSummary {
  product: ProductKind;
  bloco: number;
  portaPaletes: number;
  embarque: number;
  total: number;
}
export type WarehouseStockSummary = Record<ProductKind, ProductStockSummary>;

type Holder = { type: "player" | "jack" | "forklift" | "agv"; id: number } | null;
export interface LogisticsCargo {
  id: number;
  x: number;
  y: number;
  z: number;
  modal: TransportModal;
  product: ProductKind;
  size: "caixa" | "palete";
  status: "recebimento" | "carregado" | "armazenado" | "embarque" | "em_transito" | "expedido";
  holder: Holder;
  slot: number;
  stagingSlot?: number;
  storedOnce: boolean;
  cooldown: number;
  deadline: number;
  agvCounted?: number;
  stagedBy?: number;
  truckId?: number;
  coopAwarded?: boolean;
}
export interface StorageSlot extends WarehouseSlotDef {
  cargo: number;
  stagedBy?: number;
}
export interface RecentDrop {
  cargoId: number;
  x: number;
  z: number;
}
export interface PalletJack {
  x: number;
  z: number;
  heading: number;
  owner: number;
  cargo: number;
  product?: ProductKind;
  recentDrop?: RecentDrop | null;
}
export interface DrivenVehicle {
  x: number;
  z: number;
  heading: number;
  speed: number;
  forkHeight: number;
  driver: number;
  cargo: number;
  recentDrop?: RecentDrop | null;
}
export interface LogisticsWorker {
  vehicle: "empilhadeira" | null;
  jack: number;
  carrying: number;
  yaw: number;
  pitch: number;
  lastInfraction: number;
  stamina: number;
  sprinting: boolean;
}
export interface ModalZone {
  modal: TransportModal;
  x: number;
  z: number;
}
export interface LogisticsState {
  mode: "warehouse";
  delivery: WarehouseRun;
  cargo: LogisticsCargo[];
  slots: StorageSlot[];
  jacks: PalletJack[];
  forklift: DrivenVehicle;
  workers: LogisticsWorker[];
  zones: ModalZone[];
  stored: number;
  expedited: number;
  distributed: number;
  delivered: boolean;
  nextCargo: number;
  spawnIn: number;
  totalSpawned: number;
}

const FORKLIFT_ACCEL = 5;
const FORKLIFT_MAX = 5.2;
const INFRACTION_COOLDOWN = 3;
export const FORK_LEVEL2_MIN = 0.9;
export const FLOOR_FORK_MAX = 0.55;
export const LEVEL1_FORK_MAX = 0.65;
export const PICK_MAX_SPEED = 1.0;
export const PICK_ANGLE_COS = Math.cos((35 * Math.PI) / 180);
export const REPICK_CLEAR_DISTANCE = 1.5;
export const BLOCO_STORE_RADIUS = 1.15;
export const RACK_STORE_RADIUS = 1.25;
export const EXPEDITION_RADIUS = 2.15;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const distance = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

function emptyVehicle(x: number, z: number): DrivenVehicle {
  return { x, z, heading: 0, speed: 0, forkHeight: 0.18, driver: -1, cargo: -1, recentDrop: null };
}

function newCargo(
  s: LogisticsState,
  g: Game,
  modal: TransportModal,
  size: "caixa" | "palete",
  index: number,
  product: ProductKind = PRODUCTS[index % PRODUCTS.length] ?? "lanterna",
): LogisticsCargo {
  return {
    id: s.nextCargo++,
    x: ZONES.recebimento.x0 + 1 + (index % 3) * 1.6,
    y: size === "palete" ? 0.22 : 0.3,
    z: ZONES.recebimento.z0 + 2 + Math.floor(index / 3) * 2.5,
    modal,
    product,
    size,
    status: "recebimento",
    holder: null,
    slot: -1,
    stagingSlot: -1,
    storedOnce: false,
    cooldown: 0,
    deadline: g.time + 82,
  };
}

/** Aloca um palete inicial em uma vaga real (Bloco do fundo para a frente, depois Porta-paletes). */
function placeInitialStoredPallet(s: LogisticsState, cargo: LogisticsCargo): boolean {
  // 1) Bloco nível 0 (profundidade 3 -> 2 -> 1 para respeitar LIFO)
  for (let depth = 3; depth >= 1; depth--) {
    for (let i = 0; i < s.slots.length; i++) {
      const slot = s.slots[i];
      if (
        !slot ||
        slot.kind !== "bloco" ||
        slot.product !== cargo.product ||
        slot.level !== 0 ||
        slot.depth !== depth ||
        slot.cargo >= 0
      )
        continue;
      slot.cargo = cargo.id;
      cargo.slot = i;
      cargo.status = "armazenado";
      cargo.storedOnce = true;
      cargo.x = slot.x;
      cargo.z = slot.z;
      cargo.y = 0.22;
      return true;
    }
  }
  // 2) Porta-paletes nível 0 e nível 1
  for (const level of [0, 1] as const) {
    for (let i = 0; i < s.slots.length; i++) {
      const slot = s.slots[i];
      if (
        !slot ||
        slot.kind !== "portaPaletes" ||
        slot.product !== cargo.product ||
        slot.level !== level ||
        slot.cargo >= 0
      )
        continue;
      slot.cargo = cargo.id;
      cargo.slot = i;
      cargo.status = "armazenado";
      cargo.storedOnce = true;
      cargo.x = slot.x;
      cargo.z = slot.z;
      cargo.y = level === 0 ? 0.48 : 1.34;
      return true;
    }
  }
  return false;
}

/** Resumo em tempo real do estoque armazenado (Bloco, Porta-paletes e Embarque AGV). */
export function getWarehouseStockSummary(g: Game): WarehouseStockSummary {
  const summary: WarehouseStockSummary = {
    lanterna: { product: "lanterna", bloco: 0, portaPaletes: 0, embarque: 0, total: 0 },
    radio: { product: "radio", bloco: 0, portaPaletes: 0, embarque: 0, total: 0 },
    controle: { product: "controle", bloco: 0, portaPaletes: 0, embarque: 0, total: 0 },
  };
  if (g.level.mode !== "warehouse") return summary;
  const s = g.logistics;
  for (const c of s.cargo) {
    if (c.size !== "palete" || c.holder) continue;
    const entry = summary[c.product];
    if (!entry) continue;
    if (c.status === "embarque") {
      entry.embarque++;
      entry.total++;
    } else if (c.status === "armazenado" && c.slot >= 0) {
      const slot = s.slots[c.slot];
      if (slot?.kind === "bloco") {
        entry.bloco++;
        entry.total++;
      } else if (slot?.kind === "portaPaletes") {
        entry.portaPaletes++;
        entry.total++;
      }
    }
  }
  return summary;
}

export function createLogistics(g: Game): LogisticsState {
  const mode = "warehouse" as const;
  if (!g.level.mode || g.level.mode === "production") {
    return {
      mode,
      delivery: {
        ...createWarehouseRun(g),
        agvs: [],
        aisleAgvs: [],
        terminalUsers: [],
      },
      cargo: [],
      slots: [],
      jacks: [],
      forklift: emptyVehicle(0, 0),
      workers: g.players.map(() => ({
        vehicle: null,
        jack: -1,
        carrying: -1,
        yaw: 0,
        pitch: 0,
        lastInfraction: -99,
        stamina: 1,
        sprinting: false,
      })),
      zones: [],
      stored: 0,
      expedited: 0,
      distributed: 0,
      delivered: false,
      nextCargo: 1,
      spawnIn: 0,
      totalSpawned: 0,
    };
  }
  const target = contractTarget(Number(g.level.id.split("-")[1]) || 2, g.players.length);
  const s: LogisticsState = {
    mode,
    delivery: createWarehouseRun(g),
    cargo: [],
    slots: WAREHOUSE_SLOT_DEFS.map((def) => ({ ...def, cargo: -1 })),
    jacks: PRODUCTS.map((product, i) => ({
      x: ZONES.bloco.x0 + i * 2,
      z: ZONES.expedicao.z0 + 1,
      heading: 0,
      owner: -1,
      cargo: -1,
      product,
      recentDrop: null,
    })),
    forklift: emptyVehicle(ZONES.bloco.x0 + 7, ZONES.expedicao.z0 + 1),
    workers: g.players.map(() => ({
      vehicle: null,
      jack: -1,
      carrying: -1,
      yaw: 0,
      pitch: 0,
      lastInfraction: -99,
      stamina: 1,
      sprinting: false,
    })),
    zones: [],
    stored: 0,
    expedited: 0,
    distributed: 0,
    delivered: false,
    nextCargo: 1,
    spawnIn: 5,
    totalSpawned: 0,
  };
  // Começa com paletes no recebimento para armazenagem e 3 já estocados (1 por produto) no Bloco.
  const receivingCount = Math.max(6, target);
  for (let i = 0; i < receivingCount; i++) {
    const cargo = newCargo(
      s,
      g,
      MODAL_ORDER[i % 4] ?? "rodoviario",
      "palete",
      i,
      PRODUCTS[i % PRODUCTS.length] ?? "lanterna",
    );
    s.cargo.push(cargo);
    s.totalSpawned++;
  }
  for (let i = 0; i < PRODUCTS.length; i++) {
    const prod = PRODUCTS[i]!;
    const cargo = newCargo(s, g, MODAL_ORDER[i % 4] ?? "rodoviario", "palete", i, prod);
    placeInitialStoredPallet(s, cargo);
    s.cargo.push(cargo);
    s.totalSpawned++;
  }
  return s;
}

/**
 * Estoque produzido na Fase 1 entra diretamente armazenado nos blocos/porta-paletes da Fase 2
 * (aparecendo de imediato no Terminal), enquanto o recebimento mantém paletes frescos para o turno.
 */
export function configureWarehouseStock(g: Game, stockByProduct: Record<ProductKind, number>) {
  if (g.level.mode !== "warehouse") return;
  const s = g.logistics;
  const carryover: Record<ProductKind, number> = {
    lanterna: clamp(Math.floor(stockByProduct.lanterna || 0), 0, 12),
    radio: clamp(Math.floor(stockByProduct.radio || 0), 0, 12),
    controle: clamp(Math.floor(stockByProduct.controle || 0), 0, 12),
  };
  let carryoverTotal = carryover.lanterna + carryover.radio + carryover.controle;
  while (carryoverTotal > 18) {
    const maxProduct = PRODUCTS.reduce(
      (a, b) => (carryover[b] > carryover[a] ? b : a),
      PRODUCTS[0]!,
    );
    if (carryover[maxProduct] <= 0) break;
    carryover[maxProduct]--;
    carryoverTotal--;
  }

  s.cargo = [];
  s.nextCargo = 1;
  s.totalSpawned = 0;
  for (const slot of s.slots) slot.cargo = -1;

  // 1) Estoque vindo da Fase 1 vai direto para vagas reais (Bloco -> Porta-paletes).
  // Se o jogador entrou direto na Fase 2 sem produção prévia, inicia com 1 de cada produto estocado.
  const toStore: Record<ProductKind, number> =
    carryoverTotal > 0 ? { ...carryover } : { lanterna: 1, radio: 1, controle: 1 };
  let storedIdx = 0;
  while (toStore.lanterna + toStore.radio + toStore.controle > 0) {
    let added = false;
    for (const product of PRODUCTS) {
      if (toStore[product] <= 0) continue;
      toStore[product]--;
      const cargo = newCargo(s, g, "rodoviario", "palete", storedIdx, product);
      placeInitialStoredPallet(s, cargo);
      s.cargo.push(cargo);
      s.totalSpawned++;
      storedIdx++;
      added = true;
    }
    if (!added) break;
  }

  // 2) Garante paletes no Recebimento para armazenagem manual e AGVs (mínimo 6, total até 24).
  const receivingTarget = clamp(Math.max(6, 10 - storedIdx), 4, Math.max(4, 24 - s.totalSpawned));
  for (let i = 0; i < receivingTarget; i++) {
    const product = PRODUCTS[i % PRODUCTS.length] ?? "lanterna";
    s.cargo.push(newCargo(s, g, MODAL_ORDER[i % 4] ?? "rodoviario", "palete", i, product));
    s.totalSpawned++;
  }
}

function solid(g: Game, x: number, z: number) {
  const t = tileAt(g, Math.round(x), Math.round(z));
  return !t || (t.kind !== "floor" && t.kind !== "door" && t.kind !== "dock");
}

function resolve(g: Game, pos: { x: number; z: number }, radius: number): boolean {
  const ox = pos.x;
  const oz = pos.z;
  for (let pass = 0; pass < 2; pass++) {
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const tx = Math.round(pos.x) + dx;
        const tz = Math.round(pos.z) + dz;
        if (!solid(g, tx, tz)) continue;
        const qx = clamp(pos.x, tx - 0.5, tx + 0.5);
        const qz = clamp(pos.z, tz - 0.5, tz + 0.5);
        let vx = pos.x - qx;
        let vz = pos.z - qz;
        const d = Math.hypot(vx, vz);
        if (d >= radius) continue;
        if (d < 0.0001) {
          vx = ox - tx || 1;
          vz = oz - tz;
        }
        const l = Math.hypot(vx, vz) || 1;
        pos.x += (vx / l) * (radius - d + 0.001);
        pos.z += (vz / l) * (radius - d + 0.001);
      }
  }
  return distance(ox, oz, pos.x, pos.z) > 0.001;
}

function penalize(g: Game, worker: number, reason: string, x: number, z: number) {
  const w = g.logistics.workers[worker];
  if (!w || g.time - w.lastInfraction < INFRACTION_COOLDOWN) return;
  w.lastInfraction = g.time;
  infraction(g, worker, x, z, reason);
  g.score = Math.max(0, g.score - 6);
  g.combo = 0;
  g.events.push({ type: "logistics", good: false });
}

function reward(
  g: Game,
  worker: number,
  cargo: LogisticsCargo,
  points: number,
  coins: number,
  text: string,
) {
  const mult = g.level.logistics?.coinMultiplier ?? 1;
  const earned = Math.max(1, Math.round(coins * mult));
  g.score += points;
  g.combo++;
  g.stats.maxCombo = Math.max(g.stats.maxCombo, g.combo);
  g.extra.coins += earned;
  const name = g.extra.workers[worker]?.name ?? "Equipe";
  notice(g, `${name}: ${text} · +${earned} coins`, cargo.x, cargo.z, true);
  g.events.push({ type: "logistics", good: true });
}

function detach(s: LogisticsState, cargo: LogisticsCargo) {
  if (cargo.holder?.type === "player") {
    const w = s.workers[cargo.holder.id];
    if (w) w.carrying = -1;
  }
  if (cargo.holder?.type === "jack") {
    const j = s.jacks[cargo.holder.id];
    if (j) j.cargo = -1;
  }
  if (cargo.holder?.type === "forklift") s.forklift.cargo = -1;
  cargo.holder = null;
}

function attach(s: LogisticsState, cargo: LogisticsCargo, holder: Exclude<Holder, null>) {
  if (cargo.slot >= 0) {
    const slot = s.slots[cargo.slot];
    if (slot) slot.cargo = -1;
  }
  cargo.slot = -1;
  cargo.holder = holder;
  cargo.status = "carregado";
  cargo.cooldown = 0.75;
  if (holder.type === "player") {
    const w = s.workers[holder.id];
    if (w) w.carrying = cargo.id;
  }
  if (holder.type === "jack") {
    const j = s.jacks[holder.id];
    if (j) j.cargo = cargo.id;
  }
  if (holder.type === "forklift") s.forklift.cargo = cargo.id;
}

function cargoById(s: LogisticsState, id: number) {
  return s.cargo.find((c) => c.id === id);
}
function carriedBy(s: LogisticsState, type: "jack" | "forklift", id: number) {
  return s.cargo.find((c) => c.holder?.type === type && c.holder.id === id);
}
function nearestCargo(
  s: LogisticsState,
  x: number,
  z: number,
  radius: number,
  size?: "caixa" | "palete",
) {
  let best: LogisticsCargo | undefined;
  let bd = radius;
  for (const c of s.cargo) {
    if (
      c.holder ||
      c.status === "expedido" ||
      c.status === "em_transito" ||
      c.status === "embarque" ||
      c.cooldown > 0 ||
      (size && c.size !== size)
    )
      continue;
    const d = distance(x, z, c.x, c.z);
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

export function canWithdrawFromSlot(
  s: LogisticsState,
  slot: StorageSlot,
  holderType: "jack" | "forklift",
  forkHeight: number,
): { ok: true } | { ok: false; reason: string } {
  if (slot.level === 1 && (holderType !== "forklift" || forkHeight <= FORK_LEVEL2_MIN)) {
    return { ok: false, reason: "Nível 2 exige empilhadeira com garfo acima de 0,9" };
  }
  if (slot.kind === "bloco") {
    for (const q of s.slots) {
      if (q.kind !== "bloco" || q.product !== slot.product || q.col !== slot.col || q.cargo < 0)
        continue;
      if (q.depth < slot.depth) {
        return { ok: false, reason: "LIFO: retire primeiro o palete da frente" };
      }
      if (q.depth === slot.depth && q.level > slot.level) {
        return { ok: false, reason: "LIFO: retire primeiro o palete de cima" };
      }
    }
  }
  return { ok: true };
}

export function canStoreInSlot(
  s: LogisticsState,
  slot: StorageSlot,
  cargo: LogisticsCargo,
  holderType: "jack" | "forklift",
  forkHeight: number,
): { ok: true } | { ok: false; reason: string; penalty?: boolean } {
  if (slot.cargo >= 0) return { ok: false, reason: "Posição ocupada" };
  if (slot.product !== cargo.product) {
    const reason =
      slot.kind === "bloco"
        ? `Bloco errado: leve ${PRODUCT_LABEL[cargo.product]} ao Bloco ${PRODUCT_BLOCK_LETTER[cargo.product]}`
        : `Corredor errado: leve ${PRODUCT_LABEL[cargo.product]} ao corredor ${PRODUCT_COLOR_NAME[cargo.product]}`;
    return { ok: false, reason, penalty: true };
  }
  if (slot.level === 0 && holderType === "forklift" && forkHeight > LEVEL1_FORK_MAX) {
    return { ok: false, reason: "Desça o garfo para o nível 1" };
  }
  if (slot.level === 1 && (holderType !== "forklift" || forkHeight <= FORK_LEVEL2_MIN)) {
    return {
      ok: false,
      reason:
        holderType === "forklift"
          ? "Suba o garfo (> 0,9) para o nível 2"
          : "Nível 2 exige empilhadeira com garfo acima de 0,9",
    };
  }
  if (slot.kind === "bloco") {
    if (slot.level === 1) {
      const baseOccupied = s.slots.some(
        (q) =>
          q.kind === "bloco" &&
          q.product === slot.product &&
          q.col === slot.col &&
          q.depth === slot.depth &&
          q.level === 0 &&
          q.cargo >= 0,
      );
      if (!baseOccupied) {
        return { ok: false, reason: "Coloque primeiro no nível 1 ou abaixe o garfo" };
      }
      const blockedFront = s.slots.some(
        (q) =>
          q.kind === "bloco" &&
          q.product === slot.product &&
          q.col === slot.col &&
          q.depth < slot.depth &&
          q.cargo >= 0,
      );
      if (blockedFront) {
        return { ok: false, reason: "LIFO: posição atrás de outra pilha" };
      }
    } else {
      const blockedFront = s.slots.some(
        (q) =>
          q.kind === "bloco" &&
          q.product === slot.product &&
          q.col === slot.col &&
          q.depth < slot.depth &&
          q.cargo >= 0,
      );
      if (blockedFront) {
        return { ok: false, reason: "LIFO: há palete na frente nesta coluna" };
      }
      const emptyBehind = s.slots.some(
        (q) =>
          q.kind === "bloco" &&
          q.product === slot.product &&
          q.col === slot.col &&
          q.depth > slot.depth &&
          q.level === 0 &&
          q.cargo < 0,
      );
      if (emptyBehind) {
        return { ok: false, reason: "LIFO: preencha do fundo para a frente" };
      }
    }
  }
  return { ok: true };
}

function directionAligned(
  vx: number,
  vz: number,
  fwdX: number,
  fwdZ: number,
  tx: number,
  tz: number,
  overlapRadius = 0.05,
): boolean {
  const dx = tx - vx;
  const dz = tz - vz;
  const dist = Math.hypot(dx, dz);
  if (dist <= overlapRadius) return true;
  return (dx * fwdX + dz * fwdZ) / dist >= PICK_ANGLE_COS;
}

function isRecentDropBlocked(
  recentDrop: RecentDrop | null | undefined,
  cargoId: number,
  vx: number,
  vz: number,
): boolean {
  if (!recentDrop || recentDrop.cargoId !== cargoId) return false;
  return distance(vx, vz, recentDrop.x, recentDrop.z) <= REPICK_CLEAR_DISTANCE;
}

function refreshRecentDropLock(
  s: LogisticsState,
  holder: { recentDrop?: RecentDrop | null },
  vx: number,
  vz: number,
) {
  const rd = holder.recentDrop;
  if (!rd) return;
  const c = cargoById(s, rd.cargoId);
  if (!c || c.holder || distance(vx, vz, rd.x, rd.z) > REPICK_CLEAR_DISTANCE) {
    holder.recentDrop = null;
  }
}

function forkTipForForklift(f: DrivenVehicle) {
  return { x: f.x + Math.sin(f.heading), z: f.z + Math.cos(f.heading) };
}

function forkTipForJack(j: PalletJack) {
  return { x: j.x + Math.sin(j.heading) * 0.55, z: j.z + Math.cos(j.heading) * 0.55 };
}

export interface PickupEvaluation {
  ok: boolean;
  cargo: LogisticsCargo | null;
  reason: string | null;
}

export function evaluateWarehousePickup(
  g: Game,
  vx: number,
  vz: number,
  fwdX: number,
  fwdZ: number,
  forkX: number,
  forkZ: number,
  radius: number,
  holderType: "jack" | "forklift",
  forkHeight: number,
  speed: number,
  recentDrop: RecentDrop | null | undefined,
  jackProduct?: ProductKind,
): PickupEvaluation {
  const s = g.logistics;
  let bestOk: LogisticsCargo | null = null;
  let bestOkDist = Infinity;
  let alignedBlocked: {
    cargo: LogisticsCargo;
    dist: number;
    reason: string;
    levelMatch: number;
  } | null = null;
  let misaligned: { cargo: LogisticsCargo; dist: number } | null = null;

  for (const c of s.cargo) {
    if (
      c.holder ||
      c.size !== "palete" ||
      c.status === "expedido" ||
      c.status === "em_transito" ||
      c.status === "embarque"
    )
      continue;
    const dFork = distance(forkX, forkZ, c.x, c.z);
    const dCenter = distance(vx, vz, c.x, c.z);
    const aligned = directionAligned(vx, vz, fwdX, fwdZ, c.x, c.z, 0.05);

    if (!aligned) {
      if (dFork <= radius || dCenter <= radius + 0.45) {
        const d = Math.min(dFork, dCenter);
        if (!misaligned || d < misaligned.dist) misaligned = { cargo: c, dist: d };
      }
      continue;
    }

    if (dFork > radius) continue;

    let reason: string | null = null;
    let levelMatch = 0;

    if (isRecentDropBlocked(recentDrop, c.id, vx, vz)) {
      reason = "Afaste-se mais de 1,5 m antes de repegar";
    } else if (speed >= PICK_MAX_SPEED) {
      reason = "Pare o veículo";
    } else if (jackProduct && c.product !== jackProduct) {
      reason = `Esta paleteira é do produto ${PRODUCT_LABEL[jackProduct]}`;
    } else if (c.slot < 0) {
      if (holderType === "forklift" && forkHeight >= FLOOR_FORK_MAX) {
        reason = "Desça o garfo";
        levelMatch = 1;
      }
    } else {
      const slot = s.slots[c.slot];
      if (slot) {
        if (slot.level === 0) {
          if (holderType === "forklift" && forkHeight > LEVEL1_FORK_MAX) {
            reason = "Desça o garfo";
            levelMatch = 1;
          } else {
            const check = canWithdrawFromSlot(s, slot, holderType, forkHeight);
            if (!check.ok) reason = check.reason;
          }
        } else if (holderType !== "forklift") {
          reason = "Nível 2 exige empilhadeira com garfo acima de 0,9";
          levelMatch = 1;
        } else if (forkHeight <= FORK_LEVEL2_MIN) {
          reason = "Suba o garfo (> 0,9)";
          levelMatch = 1;
        } else {
          const check = canWithdrawFromSlot(s, slot, holderType, forkHeight);
          if (!check.ok) reason = check.reason;
        }
      }
    }

    if (!reason) {
      if (dFork < bestOkDist) {
        bestOkDist = dFork;
        bestOk = c;
      }
    } else {
      const cand = { cargo: c, dist: dFork, reason, levelMatch };
      if (
        !alignedBlocked ||
        cand.dist < alignedBlocked.dist - 0.05 ||
        (Math.abs(cand.dist - alignedBlocked.dist) <= 0.05 &&
          cand.levelMatch < alignedBlocked.levelMatch)
      ) {
        alignedBlocked = cand;
      }
    }
  }

  if (bestOk) return { ok: true, cargo: bestOk, reason: null };
  if (alignedBlocked) {
    return { ok: false, cargo: alignedBlocked.cargo, reason: alignedBlocked.reason };
  }
  if (misaligned) {
    return { ok: false, cargo: misaligned.cargo, reason: "Alinhe com o palete" };
  }
  return { ok: false, cargo: null, reason: null };
}

function slotApproachPoint(slot: StorageSlot) {
  return {
    x: slot.x,
    z: slot.kind === "portaPaletes" ? slot.z + 0.9 : slot.z,
  };
}

export type PlacementEvaluation =
  | {
      action: "store";
      slot: StorageSlot;
      slotIdx: number;
      reason: null;
      penalty: false;
    }
  | {
      action: "invalid";
      slot: StorageSlot | null;
      reason: string;
      penalty: boolean;
    }
  | {
      action: "drop";
      slot: null;
      reason: string | null;
      penalty: false;
    };

export function evaluateWarehousePlacement(
  g: Game,
  cargo: LogisticsCargo,
  vx: number,
  vz: number,
  fwdX: number,
  fwdZ: number,
  holderType: "jack" | "forklift",
  forkHeight: number,
  speed: number,
): PlacementEvaluation {
  const s = g.logistics;
  if (s.mode !== "warehouse") {
    return {
      action: "drop",
      slot: null,
      reason: speed >= PICK_MAX_SPEED ? "Pare o veículo" : null,
      penalty: false,
    };
  }

  const targetLevel: 0 | 1 = holderType === "forklift" && forkHeight > FORK_LEVEL2_MIN ? 1 : 0;
  const candidates: { slot: StorageSlot; idx: number; dist: number; alignedDir: boolean }[] = [];
  let occupiedNear: StorageSlot | null = null;
  let occupiedDist = Infinity;

  for (let i = 0; i < s.slots.length; i++) {
    const q = s.slots[i];
    if (!q) continue;
    const ap = slotApproachPoint(q);
    const maxR = q.kind === "bloco" ? BLOCO_STORE_RADIUS : RACK_STORE_RADIUS;
    const d = distance(cargo.x, cargo.z, ap.x, ap.z);
    if (d >= maxR) continue;
    const alignedDir = directionAligned(vx, vz, fwdX, fwdZ, q.x, q.z, 0.45);
    if (q.cargo >= 0) {
      if (d < occupiedDist) {
        occupiedDist = d;
        occupiedNear = q;
      }
      continue;
    }
    candidates.push({ slot: q, idx: i, dist: d, alignedDir });
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => {
      if (a.alignedDir !== b.alignedDir) return a.alignedDir ? -1 : 1;
      const la = a.slot.level === targetLevel ? 0 : 1;
      const lb = b.slot.level === targetLevel ? 0 : 1;
      if (la !== lb) return la - lb;
      const pa = a.slot.product === cargo.product ? 0 : 1;
      const pb = b.slot.product === cargo.product ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return a.dist - b.dist;
    });

    for (const cand of candidates) {
      if (!cand.alignedDir || speed >= PICK_MAX_SPEED) continue;
      const check = canStoreInSlot(s, cand.slot, cargo, holderType, forkHeight);
      if (check.ok) {
        return {
          action: "store",
          slot: cand.slot,
          slotIdx: cand.idx,
          reason: null,
          penalty: false,
        };
      }
    }

    const first = candidates[0]!;
    if (!first.alignedDir) {
      return {
        action: "invalid",
        slot: first.slot,
        reason: "Alinhe à vaga",
        penalty: false,
      };
    }
    if (speed >= PICK_MAX_SPEED) {
      return {
        action: "invalid",
        slot: first.slot,
        reason: "Pare o veículo",
        penalty: false,
      };
    }
    for (const cand of candidates) {
      if (!cand.alignedDir) continue;
      const check = canStoreInSlot(s, cand.slot, cargo, holderType, forkHeight);
      if (!check.ok && check.penalty) {
        return {
          action: "invalid",
          slot: cand.slot,
          reason: check.reason,
          penalty: true,
        };
      }
    }
    const check = canStoreInSlot(s, first.slot, cargo, holderType, forkHeight);
    if (!check.ok) {
      return {
        action: "invalid",
        slot: first.slot,
        reason: check.reason,
        penalty: false,
      };
    }
  }

  if (occupiedNear) {
    return {
      action: "invalid",
      slot: occupiedNear,
      reason: "Posição ocupada",
      penalty: false,
    };
  }

  return {
    action: "drop",
    slot: null,
    reason: speed >= PICK_MAX_SPEED ? "Pare o veículo" : null,
    penalty: false,
  };
}

function completeFlashObjective(g: Game) {
  const s = g.logistics;
  const d = s.delivery;
  const f = d.flashObjective;
  if (!f || f.current < f.target) return;
  const mult = g.level.logistics?.coinMultiplier ?? 1;
  const coins = Math.max(1, Math.round(f.bonusCoins * mult));
  g.score += f.bonusScore;
  g.extra.coins += coins;
  g.extra.early++;
  notice(g, `Objetivo Relâmpago concluído! +${coins} coins`, ZONES.bloco.x0 + 4, 16, true);
  g.events.push({ type: "logistics", good: true });
  d.flashObjective = null;
  d.nextFlashIn = 18;
}

export function oldestFefoCargo(s: LogisticsState, storedOnly = false): LogisticsCargo | null {
  let best: LogisticsCargo | null = null;
  for (const c of s.cargo) {
    if (c.size !== "palete" || c.status === "expedido" || c.status === "em_transito") continue;
    if (storedOnly && !c.storedOnce) continue;
    if (!best || c.deadline < best.deadline || (c.deadline === best.deadline && c.id < best.id)) {
      best = c;
    }
  }
  return best;
}

export interface FefoHighlightInfo {
  cargoId: number;
  x: number;
  y: number;
  z: number;
  product: ProductKind;
  storedOnce: boolean;
}

export function fefoHighlightCargo(g: Game): FefoHighlightInfo | null {
  if (g.level.mode !== "warehouse") return null;
  const s = g.logistics;
  const target = oldestFefoCargo(s, true) ?? oldestFefoCargo(s, false);
  if (!target) return null;
  return {
    cargoId: target.id,
    x: target.x,
    y: target.y,
    z: target.z,
    product: target.product,
    storedOnce: target.storedOnce,
  };
}

function commitStore(
  g: Game,
  cargo: LogisticsCargo,
  slot: StorageSlot,
  slotIdx: number,
  worker: number,
  holderType: "jack" | "forklift",
  vx: number,
  vz: number,
  jackProduct?: ProductKind,
) {
  const s = g.logistics;
  const d = s.delivery;
  const wState = s.workers[worker];
  const cleanJack =
    holderType === "jack" &&
    jackProduct === cargo.product &&
    (!wState || wState.lastInfraction < 0 || g.time - wState.lastInfraction > 10);

  if (holderType === "forklift") {
    s.forklift.recentDrop = { cargoId: cargo.id, x: vx, z: vz };
  } else if (cargo.holder?.type === "jack") {
    const j = s.jacks[cargo.holder.id];
    if (j) j.recentDrop = { cargoId: cargo.id, x: vx, z: vz };
  }

  const prevStager = cargo.stagedBy;
  if (holderType === "jack") cargo.stagedBy = worker;

  detach(s, cargo);
  cargo.slot = slotIdx;
  slot.cargo = cargo.id;
  slot.stagedBy = worker;
  cargo.x = slot.x;
  cargo.z = slot.z;
  cargo.y =
    slot.kind === "bloco" ? (slot.level === 0 ? 0.22 : 1.04) : slot.level === 0 ? 0.48 : 1.34;
  cargo.status = "armazenado";
  cargo.cooldown = 0;
  g.events.push({ type: "place" });

  const wasStored = cargo.storedOnce;
  if (!wasStored) {
    cargo.storedOnce = true;
    s.stored++;
    if (cleanJack) reward(g, worker, cargo, 35, 10, "palete armazenado · bônus paleteira");
    else reward(g, worker, cargo, 25, 8, "palete armazenado");
  }

  // Cooperação Nível 2: paleteira abastece/posiciona e empilhadeira sobe ao nível 2.
  if (slot.level === 1 && holderType === "forklift" && !cargo.coopAwarded) {
    const baseTeammate = s.slots.find(
      (q) =>
        q.kind === slot.kind &&
        q.product === slot.product &&
        q.level === 0 &&
        q.cargo >= 0 &&
        q.stagedBy !== undefined &&
        q.stagedBy !== worker,
    );
    const activePartnerJack =
      g.players.length >= 2 && s.jacks.some((j) => j.owner >= 0 && j.owner !== worker);
    const partnerId =
      prevStager !== undefined && prevStager !== worker
        ? prevStager
        : (baseTeammate?.stagedBy ??
          (activePartnerJack
            ? s.jacks.find((j) => j.owner >= 0 && j.owner !== worker)?.owner
            : undefined));
    if (partnerId !== undefined && partnerId !== worker) {
      cargo.coopAwarded = true;
      d.coopCount++;
      const mult = g.level.logistics?.coinMultiplier ?? 1;
      const coopCoins = Math.max(1, Math.round(10 * mult));
      g.score += 30;
      g.extra.coins += coopCoins;
      const pName = g.extra.workers[partnerId]?.name ?? "Paleteira";
      const fName = g.extra.workers[worker]?.name ?? "Empilhadeira";
      notice(
        g,
        `Cooperação Nível 2 (${pName} + ${fName})! +${coopCoins} coins`,
        cargo.x,
        cargo.z,
        true,
      );
      g.events.push({ type: "logistics", good: true });
    }
  }

  if (slot.level === 1 && d.flashObjective?.kind === "store_level2") {
    d.flashObjective.current++;
    completeFlashObjective(g);
  }
}

function dropWarehousePallet(
  g: Game,
  cargo: LogisticsCargo,
  holderType: "jack" | "forklift",
  vx: number,
  vz: number,
  fx: number,
  fz: number,
  worker: number,
) {
  const s = g.logistics;
  if (holderType === "forklift") {
    s.forklift.recentDrop = { cargoId: cargo.id, x: vx, z: vz };
  } else if (cargo.holder?.type === "jack") {
    const j = s.jacks[cargo.holder.id];
    if (j) j.recentDrop = { cargoId: cargo.id, x: vx, z: vz };
  }
  if (
    holderType === "jack" &&
    fx >= ZONES.bloco.x0 - 2 &&
    fx <= ZONES.portaPaletes.x1 + 1 &&
    fz >= ZONES.bloco.z0 - 1 &&
    fz <= ZONES.portaPaletes.z1 + 4
  ) {
    cargo.stagedBy = worker;
  }
  detach(s, cargo);
  cargo.slot = -1;
  cargo.status = cargo.storedOnce ? "armazenado" : "recebimento";
  cargo.x = fx;
  cargo.z = fz;
  cargo.y = 0.22;
  resolve(g, cargo, 0.3);
  cargo.cooldown = 0;
  g.events.push({ type: "drop" });
}

function handleWarehouseVehiclePick(
  g: Game,
  worker: number,
  holderType: "jack" | "forklift",
  holderId: number,
) {
  const s = g.logistics;
  const p = g.players[worker];
  if (!p) return;

  let vx = 0;
  let vz = 0;
  let fwdX = 0;
  let fwdZ = 1;
  let fx = 0;
  let fz = 0;
  let forkHeight = 0;
  let speed = 0;
  let radius = 1.2;
  let jackProduct: ProductKind | undefined;
  let holderObj: { cargo: number; recentDrop?: RecentDrop | null };

  if (holderType === "forklift") {
    const f = s.forklift;
    vx = f.x;
    vz = f.z;
    fwdX = Math.sin(f.heading);
    fwdZ = Math.cos(f.heading);
    const tip = forkTipForForklift(f);
    fx = tip.x;
    fz = tip.z;
    forkHeight = f.forkHeight;
    speed = Math.abs(f.speed);
    radius = 1.25;
    holderObj = f;
  } else {
    const j = s.jacks[holderId];
    if (!j) return;
    vx = p.pos.x;
    vz = p.pos.z;
    fwdX = Math.sin(j.heading);
    fwdZ = Math.cos(j.heading);
    const tip = forkTipForJack(j);
    fx = tip.x;
    fz = tip.z;
    forkHeight = 0;
    speed = Math.hypot(p.vel.x, p.vel.z);
    radius = 1.2;
    jackProduct = j.product;
    holderObj = j;
  }

  refreshRecentDropLock(s, holderObj, vx, vz);

  if (holderObj.cargo < 0) {
    const ev = evaluateWarehousePickup(
      g,
      vx,
      vz,
      fwdX,
      fwdZ,
      fx,
      fz,
      radius,
      holderType,
      forkHeight,
      speed,
      holderObj.recentDrop,
      jackProduct,
    );
    if (ev.ok && ev.cargo) {
      attach(s, ev.cargo, { type: holderType, id: holderId });
      ev.cargo.cooldown = 0;
      holderObj.recentDrop = null;
      g.events.push({ type: "pickup" });
    } else if (ev.reason) {
      notice(g, ev.reason, ev.cargo?.x ?? fx, ev.cargo?.z ?? fz);
    }
    return;
  }

  const cargo = carriedBy(s, holderType, holderId);
  if (!cargo) return;
  const pl = evaluateWarehousePlacement(
    g,
    cargo,
    vx,
    vz,
    fwdX,
    fwdZ,
    holderType,
    forkHeight,
    speed,
  );
  if (pl.action === "store") {
    commitStore(g, cargo, pl.slot, pl.slotIdx, worker, holderType, vx, vz, jackProduct);
    return;
  }
  if (pl.action === "invalid") {
    if (pl.penalty) {
      penalize(g, worker, pl.reason, pl.slot?.x ?? cargo.x, pl.slot?.z ?? cargo.z);
    } else {
      notice(g, pl.reason, pl.slot?.x ?? cargo.x, pl.slot?.z ?? cargo.z);
    }
    return;
  }
  if (pl.reason) {
    notice(g, pl.reason, vx, vz);
    return;
  }
  dropWarehousePallet(g, cargo, holderType, vx, vz, fx, fz, worker);
}

export function nearestTargetSlot(
  g: Game,
  cargo: LogisticsCargo,
  px: number,
  pz: number,
  holderType: "jack" | "forklift",
  forkHeight: number,
): StorageSlot | null {
  const s = g.logistics;
  let best: StorageSlot | null = null;
  let bestDist = Infinity;
  for (const slot of s.slots) {
    const check = canStoreInSlot(s, slot, cargo, holderType, forkHeight);
    if (!check.ok) continue;
    const ap = slotApproachPoint(slot);
    const d = distance(px, pz, ap.x, ap.z);
    if (d < bestDist) {
      bestDist = d;
      best = slot;
    }
  }
  if (!best && holderType === "forklift") {
    for (const slot of s.slots) {
      const check = canStoreInSlot(s, slot, cargo, "forklift", 1.2);
      if (!check.ok) continue;
      const ap = slotApproachPoint(slot);
      const d = distance(px, pz, ap.x, ap.z);
      if (d < bestDist) {
        bestDist = d;
        best = slot;
      }
    }
  }
  return best;
}

export interface TargetAlignmentInfo {
  x: number;
  z: number;
  slotX: number;
  slotZ: number;
  slotY: number;
  cargoX: number;
  cargoZ: number;
  color: string;
  label: string;
  level: number;
  aligned: boolean;
  valid: boolean;
  invalidReason: string | null;
  product?: ProductKind;
}

function slotDisplayY(slot: StorageSlot) {
  return slot.level === 1 ? (slot.kind === "bloco" ? 0.92 : 1.15) : 0.05;
}

export function targetAlignmentInfo(g: Game, player = 0): TargetAlignmentInfo | null {
  if (g.level.mode !== "warehouse") return null;
  const s = g.logistics;
  const p = g.players[player];
  const w = s.workers[player];
  if (!p || !w) return null;

  let cargo: LogisticsCargo | undefined;
  let holderType: "jack" | "forklift" = "jack";
  let forkHeight = 0;
  let vx = p.pos.x;
  let vz = p.pos.z;
  let fwdX = p.facing.x;
  let fwdZ = p.facing.z;
  let speed = Math.hypot(p.vel.x, p.vel.z);

  if (w.vehicle === "empilhadeira" && s.forklift.driver === player && s.forklift.cargo >= 0) {
    cargo = cargoById(s, s.forklift.cargo);
    holderType = "forklift";
    forkHeight = s.forklift.forkHeight;
    vx = s.forklift.x;
    vz = s.forklift.z;
    fwdX = Math.sin(s.forklift.heading);
    fwdZ = Math.cos(s.forklift.heading);
    speed = Math.abs(s.forklift.speed);
  } else if (w.jack >= 0) {
    const jack = s.jacks[w.jack];
    if (jack && jack.cargo >= 0) {
      cargo = cargoById(s, jack.cargo);
      holderType = "jack";
      fwdX = Math.sin(jack.heading);
      fwdZ = Math.cos(jack.heading);
    }
  }
  if (!cargo) return null;

  const pl = evaluateWarehousePlacement(
    g,
    cargo,
    vx,
    vz,
    fwdX,
    fwdZ,
    holderType,
    forkHeight,
    speed,
  );
  if (pl.action === "store") {
    return {
      x: pl.slot.x,
      z: pl.slot.kind === "portaPaletes" ? pl.slot.z + 1.0 : pl.slot.z,
      slotX: pl.slot.x,
      slotZ: pl.slot.z,
      slotY: slotDisplayY(pl.slot),
      cargoX: cargo.x,
      cargoZ: cargo.z,
      color: PRODUCT_COLORS[pl.slot.product],
      label: pl.slot.label,
      level: pl.slot.level,
      aligned: true,
      valid: true,
      invalidReason: null,
      product: cargo.product,
    };
  }
  if (pl.action === "invalid" && pl.slot) {
    return {
      x: pl.slot.x,
      z: pl.slot.kind === "portaPaletes" ? pl.slot.z + 1.0 : pl.slot.z,
      slotX: pl.slot.x,
      slotZ: pl.slot.z,
      slotY: slotDisplayY(pl.slot),
      cargoX: cargo.x,
      cargoZ: cargo.z,
      color: PRODUCT_COLORS[pl.slot.product],
      label: pl.slot.label,
      level: pl.slot.level,
      aligned: false,
      valid: false,
      invalidReason: pl.reason,
      product: cargo.product,
    };
  }

  const slot = nearestTargetSlot(g, cargo, p.pos.x, p.pos.z, holderType, forkHeight);
  if (slot) {
    return {
      x: slot.x,
      z: slot.kind === "portaPaletes" ? slot.z + 1.0 : slot.z,
      slotX: slot.x,
      slotZ: slot.z,
      slotY: slotDisplayY(slot),
      cargoX: cargo.x,
      cargoZ: cargo.z,
      color: PRODUCT_COLORS[slot.product],
      label: slot.label,
      level: slot.level,
      aligned: false,
      valid: true,
      invalidReason: null,
      product: cargo.product,
    };
  }

  if (holderType === "jack") {
    const l2Slot = nearestTargetSlot(g, cargo, p.pos.x, p.pos.z, "forklift", 1.2);
    if (l2Slot) {
      return {
        x: l2Slot.x,
        z: l2Slot.kind === "portaPaletes" ? l2Slot.z + 1.0 : l2Slot.z,
        slotX: l2Slot.x,
        slotZ: l2Slot.z,
        slotY: slotDisplayY(l2Slot),
        cargoX: cargo.x,
        cargoZ: cargo.z,
        color: PRODUCT_COLORS[l2Slot.product],
        label: l2Slot.label,
        level: l2Slot.level,
        aligned: false,
        valid: false,
        invalidReason: "Nível 2 exige empilhadeira",
        product: cargo.product,
      };
    }
  }

  return null;
}

export interface VehiclePrompt {
  text: string;
  tone: "ready" | "warn" | "info";
}

export function warehouseVehiclePrompt(
  g: Game,
  player = 0,
  localControls = false,
): VehiclePrompt | null {
  if (g.level.mode !== "warehouse") return null;
  const s = g.logistics;
  const p = g.players[player];
  const w = s.workers[player];
  if (!p || !w) return null;

  const keyIdx = localControls ? 0 : player;
  const key = pickKey(keyIdx);

  if (w.vehicle === "empilhadeira" && s.forklift.driver === player) {
    const f = s.forklift;
    const fwdX = Math.sin(f.heading);
    const fwdZ = Math.cos(f.heading);
    const tip = forkTipForForklift(f);
    const speed = Math.abs(f.speed);
    if (f.cargo < 0) {
      const ev = evaluateWarehousePickup(
        g,
        f.x,
        f.z,
        fwdX,
        fwdZ,
        tip.x,
        tip.z,
        1.25,
        "forklift",
        f.forkHeight,
        speed,
        f.recentDrop,
      );
      if (ev.ok) return { text: `[${key}] Pegar palete`, tone: "ready" };
      if (ev.reason) return { text: ev.reason, tone: "warn" };
      return null;
    }
    const cargo = carriedBy(s, "forklift", 0);
    if (!cargo) return null;
    const pl = evaluateWarehousePlacement(
      g,
      cargo,
      f.x,
      f.z,
      fwdX,
      fwdZ,
      "forklift",
      f.forkHeight,
      speed,
    );
    if (pl.action === "store")
      return { text: `[${key}] Guardar em ${pl.slot.label}`, tone: "ready" };
    if (pl.action === "invalid") return { text: pl.reason, tone: "warn" };
    if (pl.reason) return { text: pl.reason, tone: "warn" };
    return { text: `[${key}] Soltar no piso`, tone: "info" };
  }

  if (w.jack >= 0) {
    const j = s.jacks[w.jack];
    if (!j) return null;
    const fwdX = Math.sin(j.heading);
    const fwdZ = Math.cos(j.heading);
    const tip = forkTipForJack(j);
    const speed = Math.hypot(p.vel.x, p.vel.z);
    if (j.cargo < 0) {
      const ev = evaluateWarehousePickup(
        g,
        p.pos.x,
        p.pos.z,
        fwdX,
        fwdZ,
        tip.x,
        tip.z,
        1.2,
        "jack",
        0,
        speed,
        j.recentDrop,
        j.product,
      );
      if (ev.ok) return { text: `[${key}] Pegar palete`, tone: "ready" };
      if (ev.reason) return { text: ev.reason, tone: "warn" };
      return null;
    }
    const cargo = carriedBy(s, "jack", w.jack);
    if (!cargo) return null;
    const pl = evaluateWarehousePlacement(g, cargo, p.pos.x, p.pos.z, fwdX, fwdZ, "jack", 0, speed);
    if (pl.action === "store")
      return { text: `[${key}] Guardar em ${pl.slot.label}`, tone: "ready" };
    if (pl.action === "invalid") return { text: pl.reason, tone: "warn" };
    if (pl.reason) return { text: pl.reason, tone: "warn" };
    return { text: `[${key}] Soltar no piso`, tone: "info" };
  }

  return null;
}

export function nearestTargetPosition(
  g: Game,
  player = 0,
): { x: number; z: number; color: string; label: string; level: number } | null {
  const info = targetAlignmentInfo(g, player);
  if (!info) return null;
  return {
    x: info.x,
    z: info.z,
    color: info.color,
    label: info.label,
    level: info.level,
  };
}

function drive(g: Game, vehicle: DrivenVehicle, input: PlayerInput, dt: number, worker: number) {
  const throttle = clamp(-input.moveZ, -1, 1);
  vehicle.speed += throttle * FORKLIFT_ACCEL * dt;
  if (Math.abs(throttle) < 0.05) vehicle.speed *= Math.exp(-2.2 * dt);
  vehicle.speed = clamp(vehicle.speed, -FORKLIFT_MAX * 0.45, FORKLIFT_MAX);
  const steer = clamp(input.moveX, -1, 1);
  if (Math.abs(vehicle.speed) > 0.08)
    vehicle.heading -=
      steer * clamp(Math.abs(vehicle.speed) / 3, 0.25, 1) * dt * 1.7 * Math.sign(vehicle.speed);
  const old = { x: vehicle.x, z: vehicle.z };
  vehicle.x += Math.sin(vehicle.heading) * vehicle.speed * dt;
  vehicle.z += Math.cos(vehicle.heading) * vehicle.speed * dt;
  const next = { x: vehicle.x, z: vehicle.z };
  let collided = resolve(g, next, 0.55);
  if (
    g.players.some(
      (p) =>
        p.id !== worker &&
        !g.logistics.workers[p.id]?.vehicle &&
        distance(next.x, next.z, p.pos.x, p.pos.z) < 0.95,
    )
  ) {
    next.x = old.x;
    next.z = old.z;
    collided = true;
  }
  vehicle.x = next.x;
  vehicle.z = next.z;
  if (collided) vehicle.speed *= 0.25;
  vehicle.forkHeight = clamp(
    vehicle.forkHeight + ((input.forkUp ? 1 : 0) - (input.forkDown ? 1 : 0)) * dt * 0.85,
    0.12,
    1.35,
  );
  if (collided) penalize(g, worker, "colisão com a empilhadeira", vehicle.x, vehicle.z);
  if (Math.abs(vehicle.speed) > 4.7)
    penalize(g, worker, "excesso de velocidade", vehicle.x, vehicle.z);
}

export function integrateWorkerLook(
  w: Pick<LogisticsWorker, "yaw" | "pitch">,
  input: Pick<PlayerInput, "lookX" | "lookY" | "yaw" | "pitch">,
) {
  const hasAbsoluteLook =
    typeof input.yaw === "number" &&
    Number.isFinite(input.yaw) &&
    typeof input.pitch === "number" &&
    Number.isFinite(input.pitch);
  if (hasAbsoluteLook) {
    w.yaw = input.yaw!;
    w.pitch = clamp(input.pitch!, -1.15, 1.15);
  } else {
    w.yaw += (input.lookX ?? 0) * 0.0025;
    w.pitch = clamp(w.pitch - (input.lookY ?? 0) * 0.002, -1.15, 1.15);
  }
}

function integrateForkliftLook(
  w: Pick<LogisticsWorker, "yaw" | "pitch">,
  input: Pick<PlayerInput, "lookX" | "lookY" | "lookReset" | "yaw" | "pitch">,
) {
  if (input.lookReset) {
    w.yaw = 0;
    w.pitch = 0;
    return;
  }
  const hasAbsoluteLook =
    typeof input.yaw === "number" &&
    Number.isFinite(input.yaw) &&
    typeof input.pitch === "number" &&
    Number.isFinite(input.pitch);
  if (hasAbsoluteLook) {
    w.yaw = input.yaw!;
    w.pitch = clamp(input.pitch!, -1.15, 1.15);
  } else {
    w.yaw -= (input.lookX ?? 0) * 0.003;
    while (w.yaw > Math.PI) w.yaw -= Math.PI * 2;
    while (w.yaw < -Math.PI) w.yaw += Math.PI * 2;
    w.pitch = clamp(w.pitch - (input.lookY ?? 0) * 0.0025, -1.15, 1.15);
  }
}

function rechargeStamina(w: LogisticsWorker, dt: number) {
  w.sprinting = false;
  w.stamina = Math.min(1, w.stamina + dt / T.SPRINT_RECHARGE);
  if (w.stamina >= 1 - 1e-6) w.stamina = 1;
}

export function moveLogisticsPlayer(
  g: Game,
  p: Player,
  w: LogisticsWorker,
  input: PlayerInput,
  dt: number,
) {
  integrateWorkerLook(w, input);
  let mx = clamp(input.moveX, -1, 1);
  let mz = clamp(input.moveZ, -1, 1);
  const x = mx * Math.cos(w.yaw) - mz * Math.sin(w.yaw);
  const z = mx * Math.sin(w.yaw) + mz * Math.cos(w.yaw);
  mx = x;
  mz = z;
  const length = Math.hypot(mx, mz);
  if (length > 1) {
    mx /= length;
    mz /= length;
  }
  const wantsSprint = Boolean(input.sprint || input.dash);
  const canResumeSprint = w.sprinting || w.stamina >= T.SPRINT_RECOVER - 1e-6;
  const canSprint =
    wantsSprint &&
    length > 0.15 &&
    w.vehicle === null &&
    w.jack < 0 &&
    p.stunT <= 0 &&
    w.stamina > 0 &&
    canResumeSprint;
  if (canSprint) {
    w.sprinting = true;
    w.stamina = Math.max(0, w.stamina - dt / T.SPRINT_DURATION);
    if (w.stamina <= 1e-6) {
      w.stamina = 0;
      w.sprinting = false;
    }
  } else {
    rechargeStamina(w, dt);
  }
  const speed = T.PLAYER_SPEED * (w.jack >= 0 ? 0.68 : w.sprinting ? T.SPRINT_MULT : 1);
  p.vel.x += (mx * speed - p.vel.x) * (1 - Math.exp(-14 * dt));
  p.vel.z += (mz * speed - p.vel.z) * (1 - Math.exp(-14 * dt));
  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;
  resolve(g, p.pos, T.PLAYER_RADIUS);
  p.moving = length > 0.15;
  if (length > 0.15) {
    p.facing.x = mx / Math.max(1, length);
    p.facing.z = mz / Math.max(1, length);
  } else if (g.logistics.mode === "warehouse") {
    p.facing.x = Math.sin(w.yaw);
    p.facing.z = -Math.cos(w.yaw);
  }
  const target = targetTile(g, p);
  p.target = target ? tileIndex(g, target) : -1;
}

function moveOnFoot(g: Game, p: Player, w: LogisticsWorker, input: PlayerInput, dt: number) {
  moveLogisticsPlayer(g, p, w, input, dt);
}

function stepWarehouseWorker(g: Game, p: Player, input: PlayerInput, dt: number) {
  const s = g.logistics;
  const w = s.workers[p.id];
  const f = s.forklift;
  p.stunT = Math.max(0, p.stunT - dt);
  if (!w) return;
  if (stepCleaning(g, p, input, dt)) {
    rechargeStamina(w, dt);
    return;
  }
  if (s.mode === "warehouse" && warehouseWorker(g, p, input, dt)) {
    rechargeStamina(w, dt);
    return;
  }
  if (w.vehicle === "empilhadeira") {
    rechargeStamina(w, dt);
    integrateForkliftLook(w, input);
    drive(g, f, input, dt, p.id);
    p.pos.x = f.x;
    p.pos.z = f.z;
    p.facing.x = Math.sin(f.heading);
    p.facing.z = Math.cos(f.heading);
    p.moving = Math.abs(f.speed) > 0.1;
    const carried = f.cargo >= 0 ? carriedBy(s, "forklift", 0) : undefined;
    if (carried) {
      const tip = forkTipForForklift(f);
      carried.x = tip.x;
      carried.z = tip.z;
      carried.y = f.forkHeight + 0.18;
    }
    if (s.mode === "warehouse") {
      refreshRecentDropLock(s, f, f.x, f.z);
      if (input.pick) handleWarehouseVehiclePick(g, p.id, "forklift", 0);
    }
    if ((input.interactPressed || input.contextPressed) && Math.abs(f.speed) < 1.2) {
      w.vehicle = null;
      w.yaw = Math.PI - f.heading;
      w.pitch = 0;
      f.driver = -1;
      p.pos.x = f.x + Math.cos(f.heading);
      p.pos.z = f.z - Math.sin(f.heading);
      resolve(g, p.pos, T.PLAYER_RADIUS);
    }
    return;
  }
  if (
    s.mode === "warehouse" &&
    (input.interactPressed || input.contextPressed) &&
    distance(p.pos.x, p.pos.z, f.x, f.z) < 1.35 &&
    f.driver < 0
  ) {
    w.vehicle = "empilhadeira";
    w.yaw = 0;
    w.pitch = 0;
    f.driver = p.id;
    if (w.jack >= 0) {
      const j = s.jacks[w.jack];
      if (j) j.owner = -1;
      w.jack = -1;
    }
    return;
  }
  if (input.interactPressed || input.contextPressed) {
    if (w.jack >= 0) {
      const j = s.jacks[w.jack];
      if (j) j.owner = -1;
      w.jack = -1;
    } else {
      let index = -1;
      let bestDist = 1.25;
      s.jacks.forEach((j, i) => {
        if (j.owner >= 0) return;
        const d = distance(p.pos.x, p.pos.z, j.x, j.z);
        if (d < bestDist) {
          bestDist = d;
          index = i;
        }
      });
      if (index >= 0) {
        w.jack = index;
        const jack = s.jacks[index];
        if (jack) jack.owner = p.id;
      }
    }
  }
  moveOnFoot(g, p, w, input, dt);
  if (w.jack >= 0) {
    const j = s.jacks[w.jack];
    if (!j) return;
    j.heading = Math.atan2(p.facing.x, p.facing.z);
    j.x = p.pos.x + p.facing.x * 0.62;
    j.z = p.pos.z + p.facing.z * 0.62;
    resolve(g, j, 0.32);
    const tip = forkTipForJack(j);
    const carried = j.cargo >= 0 ? carriedBy(s, "jack", w.jack) : undefined;
    if (carried) {
      carried.x = tip.x;
      carried.z = tip.z;
      carried.y = 0.22;
    }
    if (s.mode === "warehouse") {
      refreshRecentDropLock(s, j, p.pos.x, p.pos.z);
      if (input.pick) handleWarehouseVehiclePick(g, p.id, "jack", w.jack);
    } else if (j.cargo < 0) {
      const c = nearestCargo(s, tip.x, tip.z, 1.05, "palete");
      if (c) attach(s, c, { type: "jack", id: w.jack });
    }
    if (input.dash && j.cargo >= 0) {
      const c = cargoById(s, j.cargo);
      if (c) {
        detach(s, c);
        c.status = c.storedOnce ? "armazenado" : "recebimento";
        c.x = j.x + p.facing.x;
        c.z = j.z + p.facing.z;
        c.y = 0.22;
        c.cooldown = 0.8;
        j.recentDrop = { cargoId: c.id, x: p.pos.x, z: p.pos.z };
        penalize(g, p.id, "queda de carga", c.x, c.z);
      }
    }
  }
  if (w.jack < 0 && input.pick) {
    if (w.carrying >= 0) {
      const c = cargoById(s, w.carrying);
      if (c) {
        detach(s, c);
        c.status = "recebimento";
        c.x = p.pos.x + p.facing.x * 0.65;
        c.z = p.pos.z + p.facing.z * 0.65;
        c.y = 0.25;
      }
    } else {
      const c = nearestCargo(
        s,
        p.pos.x + p.facing.x * 0.5,
        p.pos.z + p.facing.z * 0.5,
        1.05,
        "caixa",
      );
      if (c) attach(s, c, { type: "player", id: p.id });
      else if (nearestCargo(s, p.pos.x, p.pos.z, 1, "palete"))
        notice(g, "Palete exige paleteira ou empilhadeira", p.pos.x, p.pos.z);
    }
  }
  if (w.carrying >= 0) {
    const c = cargoById(s, w.carrying);
    if (c) {
      c.x = p.pos.x + p.facing.x * 0.48;
      c.z = p.pos.z + p.facing.z * 0.48;
      c.y = 0.8;
    }
  }
}

function stepEquipment(g: Game, dt: number) {
  const s = g.logistics;
  for (const c of s.cargo) c.cooldown = Math.max(0, c.cooldown - dt);
  const f = s.forklift;
  const tip = forkTipForForklift(f);
  refreshRecentDropLock(s, f, f.x, f.z);
  if (f.driver >= 0) {
    const carried = carriedBy(s, "forklift", 0);
    if (carried) {
      carried.x = tip.x;
      carried.z = tip.z;
      carried.y = f.forkHeight + 0.18;
    }
  }
  s.jacks.forEach((j, index) => {
    const ownerPlayer = j.owner >= 0 ? g.players[j.owner] : undefined;
    refreshRecentDropLock(
      s,
      j,
      ownerPlayer ? ownerPlayer.pos.x : j.x,
      ownerPlayer ? ownerPlayer.pos.z : j.z,
    );
    if (j.owner < 0) return;
    const c = carriedBy(s, "jack", index);
    if (!c) return;
    const jTip = forkTipForJack(j);
    c.x = jTip.x;
    c.z = jTip.z;
    c.y = 0.22;
    if (
      resolve(g, c, 0.3) &&
      Math.hypot(g.players[j.owner]?.vel.x ?? 0, g.players[j.owner]?.vel.z ?? 0) > 3
    )
      penalize(g, j.owner, "colisão com a carga", c.x, c.z);
  });
}

function spawnSupplierTruck(g: Game, wave: WarehouseWave) {
  const s = g.logistics;
  const st = s.delivery.supplierTruck;
  const want = wave === 1 ? 3 : wave === 2 ? 4 : 5;
  const maxTotal = 36;
  const count = Math.max(0, Math.min(want, maxTotal - s.cargo.length));
  if (count <= 0) {
    st.nextArriveIn = 10;
    return;
  }
  const truckId = st.id + 1;
  const totalTime = wave === 1 ? 55 : wave === 2 ? 48 : 42;
  const createdIds: number[] = [];
  for (let i = 0; i < count; i++) {
    const prod = PRODUCTS[(i + truckId) % PRODUCTS.length] ?? "lanterna";
    const c = newCargo(s, g, MODAL_ORDER[(i + truckId) % 4] ?? "rodoviario", "palete", i, prod);
    c.x = SUPPLIER_DOCK.x + (i % 2) * 1.45;
    c.z = SUPPLIER_DOCK.z - 2.4 + Math.floor(i / 2) * 1.75;
    c.y = 0.22;
    c.deadline = g.time + (wave === 3 ? 68 : 78);
    c.truckId = truckId;
    s.cargo.push(c);
    s.totalSpawned++;
    createdIds.push(c.id);
  }
  st.id = truckId;
  st.active = true;
  st.wave = wave;
  st.timeLeft = totalTime;
  st.totalTime = totalTime;
  st.totalPallets = createdIds.length;
  st.unloaded = 0;
  st.cargoIds = createdIds;
  notice(
    g,
    `Caminhão fornecedor (Onda ${wave}): ${createdIds.length} paletes`,
    SUPPLIER_DOCK.x + 1,
    SUPPLIER_DOCK.z,
    true,
  );
}

function stepSupplierTruck(g: Game, dt: number) {
  const s = g.logistics;
  const d = s.delivery;
  const st = d.supplierTruck;
  if (!st.active) {
    st.nextArriveIn -= dt;
    if (st.nextArriveIn <= 0) {
      spawnSupplierTruck(g, d.wave);
    }
    return;
  }

  let moved = 0;
  for (const id of st.cargoIds) {
    const c = cargoById(s, id);
    if (
      !c ||
      c.holder ||
      c.storedOnce ||
      c.status === "expedido" ||
      c.status === "em_transito" ||
      c.x > ZONES.recebimento.x0 + 3.2
    ) {
      moved++;
    }
  }
  st.unloaded = moved;
  if (d.flashObjective?.kind === "unload_truck") {
    d.flashObjective.current = Math.min(d.flashObjective.target, moved);
    if (st.unloaded >= st.totalPallets) {
      d.flashObjective.current = d.flashObjective.target;
      completeFlashObjective(g);
    }
  }

  if (st.unloaded >= st.totalPallets) {
    st.active = false;
    st.cargoIds = [];
    st.nextArriveIn = d.wave === 1 ? 26 : d.wave === 2 ? 20 : 16;
    const bonusCoins = Math.max(1, Math.round(6 * (g.level.logistics?.coinMultiplier ?? 1)));
    g.score += 20;
    g.extra.coins += bonusCoins;
    g.extra.early++;
    notice(
      g,
      `Fornecedor descarregado no prazo! +${bonusCoins} coins`,
      SUPPLIER_DOCK.x + 1,
      SUPPLIER_DOCK.z,
      true,
    );
    return;
  }

  st.timeLeft -= dt;
  if (st.timeLeft <= 0) {
    const remainingIds = new Set<number>();
    for (const id of st.cargoIds) {
      const c = cargoById(s, id);
      if (
        c &&
        !c.holder &&
        !c.storedOnce &&
        c.status === "recebimento" &&
        c.x <= ZONES.recebimento.x0 + 3.2
      ) {
        remainingIds.add(c.id);
      }
    }
    if (remainingIds.size > 0) {
      s.cargo = s.cargo.filter((c) => !remainingIds.has(c.id));
      g.extra.missed += remainingIds.size;
      g.score = Math.max(0, g.score - remainingIds.size * 4);
      notice(
        g,
        `Fornecedor partiu com ${remainingIds.size} palete(s) sem descarga`,
        SUPPLIER_DOCK.x + 1,
        SUPPLIER_DOCK.z,
      );
    }
    st.active = false;
    st.timeLeft = 0;
    st.cargoIds = [];
    st.nextArriveIn = d.wave === 1 ? 24 : d.wave === 2 ? 18 : 14;
  }
}

function stepWarehouseOrders(g: Game, dt: number) {
  const s = g.logistics;
  const d = s.delivery;
  for (let i = d.warehouseOrders.length - 1; i >= 0; i--) {
    const o = d.warehouseOrders[i]!;
    o.timeLeft -= dt;
    if (o.timeLeft <= 0) {
      d.warehouseOrders.splice(i, 1);
      d.expeditionCombo = 0;
      g.combo = 0;
      g.stats.expired++;
      g.score = Math.max(0, g.score - 8);
      g.events.push({ type: "expire", product: o.product });
    }
  }

  const maxOrders = d.wave === 1 ? 3 : d.wave === 2 ? 4 : 5;
  d.nextWarehouseOrderIn -= dt;
  if (d.nextWarehouseOrderIn <= 0 && d.warehouseOrders.length < maxOrders) {
    d.nextWarehouseOrderIn = d.wave === 1 ? 15 : d.wave === 2 ? 11 : 8.5;
    const pool = s.cargo.filter(
      (c) => c.size === "palete" && c.status !== "expedido" && c.status !== "em_transito",
    );
    const sample = pool.length > 0 ? pool[Math.floor(g.rng() * pool.length)] : undefined;
    const product =
      sample?.product ?? PRODUCTS[d.nextWarehouseOrderId % PRODUCTS.length] ?? "lanterna";
    const vip =
      d.wave === 3
        ? g.rng() < 0.5
        : d.nextWarehouseOrderId % 3 === 0 || (d.wave === 2 && g.rng() < 0.35);
    const quantity = vip
      ? 1
      : d.wave === 3
        ? g.rng() < 0.6
          ? 2
          : 1
        : d.wave === 2 && g.rng() < 0.45
          ? 2
          : 1;
    const total = vip
      ? 44 - (d.wave - 1) * 6
      : quantity >= 2
        ? 78 - (d.wave - 1) * 8
        : 62 - (d.wave - 1) * 7;
    const value = vip ? 42 : quantity >= 2 ? 52 : 28;
    const order: WarehouseOrder = {
      id: d.nextWarehouseOrderId++,
      product,
      quantity,
      fulfilled: 0,
      timeLeft: total,
      total,
      vip,
      wave: d.wave,
      value,
    };
    d.warehouseOrders.push(order);
    g.events.push({ type: "order", vip });
  }
}

function spawnFlashObjective(g: Game) {
  const d = g.logistics.delivery;
  const id = d.nextFlashId++;
  const slot = id % 3;
  if (slot === 1) {
    const product = PRODUCTS[(id + d.wave) % PRODUCTS.length] ?? "radio";
    const target = g.players.length >= 2 ? 3 : 2;
    const plural =
      product === "lanterna" ? "Lanternas" : product === "radio" ? "Rádios" : "Controles";
    d.flashObjective = {
      id,
      kind: "ship_product",
      title: `Expedir ${target} ${plural} (${PRODUCT_SYMBOL[product]}) no Terminal em 60 s`,
      product,
      current: 0,
      target,
      timeLeft: 60,
      total: 60,
      bonusScore: 60,
      bonusCoins: 20,
    };
  } else if (slot === 2) {
    d.flashObjective = {
      id,
      kind: "store_level2",
      title: "Guardar 2 paletes no Nível 2 em 60 s",
      current: 0,
      target: 2,
      timeLeft: 60,
      total: 60,
      bonusScore: 55,
      bonusCoins: 18,
    };
  } else if (d.supplierTruck.active && d.supplierTruck.unloaded < d.supplierTruck.totalPallets) {
    const st = d.supplierTruck;
    d.flashObjective = {
      id,
      kind: "unload_truck",
      title: `Descarregar caminhão (${st.totalPallets} paletes) antes de partir`,
      current: st.unloaded,
      target: st.totalPallets,
      timeLeft: Math.max(12, Math.ceil(st.timeLeft)),
      total: Math.max(12, Math.ceil(st.timeLeft)),
      bonusScore: 50,
      bonusCoins: 16,
    };
  } else {
    const product = PRODUCTS[id % PRODUCTS.length] ?? "lanterna";
    const plural =
      product === "lanterna" ? "Lanternas" : product === "radio" ? "Rádios" : "Controles";
    d.flashObjective = {
      id,
      kind: "ship_product",
      title: `Expedir 2 ${plural} (${PRODUCT_SYMBOL[product]}) no Terminal em 60 s`,
      product,
      current: 0,
      target: 2,
      timeLeft: 60,
      total: 60,
      bonusScore: 55,
      bonusCoins: 18,
    };
  }
  notice(
    g,
    `Objetivo Relâmpago: ${d.flashObjective.title}`,
    TERMINAL_POINT.x,
    TERMINAL_POINT.z,
    true,
  );
}

function stepFlashObjective(g: Game, dt: number) {
  const d = g.logistics.delivery;
  if (d.flashObjective) {
    d.flashObjective.timeLeft -= dt;
    if (d.flashObjective.timeLeft <= 0) {
      d.flashObjective = null;
      d.nextFlashIn = 18;
    }
    return;
  }
  d.nextFlashIn -= dt;
  if (d.nextFlashIn <= 0) {
    spawnFlashObjective(g);
  }
}

function stepAisleAgvs(g: Game, dt: number) {
  const s = g.logistics;
  const d = s.delivery;
  const activeCount = d.wave === 1 ? 1 : d.wave === 2 ? 2 : 3;
  const speed = d.wave === 1 ? 2.1 : d.wave === 2 ? 2.5 : 2.9;

  for (let i = 0; i < d.aisleAgvs.length; i++) {
    const a = d.aisleAgvs[i];
    const route = AISLE_AGV_ROUTES[i];
    if (!a || !route) continue;
    a.active = i < activeCount;
    if (!a.active) {
      a.stopped = true;
      continue;
    }
    if (a.pauseT > 0) {
      a.pauseT = Math.max(0, a.pauseT - dt);
      a.stopped = true;
      continue;
    }
    const target = route[a.waypoint];
    if (!target) continue;
    const dx = target.x - a.x;
    const dz = target.z - a.z;
    const dist = Math.hypot(dx, dz);
    const adv = Math.min(dist, dt * speed);
    const nx = a.x + (dx / Math.max(dist, 0.001)) * adv;
    const nz = a.z + (dz / Math.max(dist, 0.001)) * adv;

    const yieldVehicle =
      distance(nx, nz, s.forklift.x, s.forklift.z) < 1.25 ||
      d.aisleAgvs.some((o, j) => j !== i && o.active && distance(nx, nz, o.x, o.z) < 1.0);
    if (yieldVehicle) {
      a.stopped = true;
      continue;
    }

    a.stopped = false;
    a.x = nx;
    a.z = nz;
    if (dist > 0.01) a.heading = Math.atan2(dx, dz);
    if (dist <= adv + 0.001) {
      a.waypoint = (a.waypoint + 1) % route.length;
    }

    for (const p of g.players) {
      const w = s.workers[p.id];
      if (w?.vehicle) continue;
      const hitRadius = w?.sprinting ? T.SPRINT_AGV_HIT_RADIUS : T.AISLE_AGV_HIT_RADIUS;
      if (distance(a.x, a.z, p.pos.x, p.pos.z) < hitRadius) {
        const last = a.lastHit[p.id] ?? -99;
        if (g.time - last >= 3) {
          a.lastHit[p.id] = g.time;
          p.stunT = Math.max(p.stunT, 0.55);
          if (w) w.sprinting = false;
          const px = p.pos.x - a.x;
          const pz = p.pos.z - a.z;
          const pl = Math.hypot(px, pz) || 1;
          p.pos.x += (px / pl) * 0.45;
          p.pos.z += (pz / pl) * 0.45;
          resolve(g, p.pos, T.PLAYER_RADIUS);
          infraction(g, p.id, a.x, a.z, "colisão com AGV no corredor");
          g.score = Math.max(0, g.score - 5);
          g.events.push({ type: "hit", player: p.id });
        }
        a.pauseT = 1.6;
        a.stopped = true;
        break;
      }
    }
  }
}

export function stepWarehouseDynamics(g: Game, dt: number) {
  const s = g.logistics;
  const d = s.delivery;
  if (s.mode !== "warehouse") return;

  d.waveBannerT = Math.max(0, d.waveBannerT - dt);
  const nextWave = waveForTime(g.time);
  if (nextWave !== d.wave) {
    d.wave = nextWave;
    d.waveBannerT = 4.5;
    if (!d.supplierTruck.active) {
      d.supplierTruck.nextArriveIn = Math.min(d.supplierTruck.nextArriveIn, 2);
    }
    notice(g, `Onda ${nextWave}: ${WAVE_NAMES[nextWave]}!`, ZONES.recebimento.x0 + 3, 14, true);
  }

  d.coopActive =
    g.players.length >= 2 && s.forklift.driver >= 0 && s.jacks.some((j) => j.owner >= 0);

  stepSupplierTruck(g, dt);
  stepWarehouseOrders(g, dt);
  stepFlashObjective(g, dt);
  if (g.time > 0.5) stepAisleAgvs(g, dt);
}

export function stepLogistics(g: Game, dt: number, inputs: PlayerInput[]) {
  const s = g.logistics;

  if (s.mode === "warehouse") {
    for (const inp of inputs) {
      if (inp?.modalSelect) selectWarehouseModal(g, inp.modalSelect);
    }
  }

  for (const p of g.players)
    stepWarehouseWorker(
      g,
      p,
      inputs[p.id] ?? {
        moveX: 0,
        moveZ: 0,
        pick: false,
        interact: false,
        interactPressed: false,
        dash: false,
      },
      dt,
    );
  stepEquipment(g, dt);
  stepWarehouseRun(g, dt);
  if (g.phase === "playing" && !g.training) stepWarehouseDynamics(g, dt);
}

export function logisticsHints(
  g: Game,
  focusPlayer?: number,
  localControls = false,
): { player: number | null; text: string; tone: "info" | "warn" }[] {
  const s = g.logistics;
  const targetPlayers =
    focusPlayer !== undefined ? g.players.filter((p) => p.id === focusPlayer) : g.players;
  return targetPlayers.map((p) => {
    const w = s.workers[p.id];
    const clean = cleaningHint(g, p, localControls);
    if (clean) return { player: p.id, text: clean, tone: "info" as const };
    const context = s.mode === "warehouse" ? warehouseHint(g, p, localControls) : null;
    if (context) return { player: p.id, text: context, tone: "info" as const };
    if (!w) return { player: p.id, text: "", tone: "info" as const };
    const keyIdx = localControls ? 0 : p.id;
    const key = interactionKey(keyIdx);
    const pKey = pickKey(keyIdx);
    const target = s.mode === "warehouse" ? nearestTargetPosition(g, p.id) : null;
    const prompt = s.mode === "warehouse" ? warehouseVehiclePrompt(g, p.id, localControls) : null;
    if (w.vehicle === "empilhadeira") {
      const base =
        keyIdx === 0
          ? `W/S acelera/ré · A/D gira · R/F garfo · ${pKey} pega/solta · E sair`
          : `Setas dirigem · ]/[ garfo · ${pKey} pega/solta · L sair`;
      if (prompt) {
        return {
          player: p.id,
          text: `${prompt.text} · ${base}`,
          tone: prompt.tone === "warn" ? ("warn" as const) : ("info" as const),
        };
      }
      if (target) {
        const levelTip =
          target.level === 1 && s.forklift.forkHeight <= FORK_LEVEL2_MIN ? " (garfo > 0,9)" : "";
        return {
          player: p.id,
          text: `${target.label}${levelTip} · ${base}`,
          tone: "info" as const,
        };
      }
      return { player: p.id, text: base, tone: "info" as const };
    }
    if (w.jack >= 0) {
      const jack = s.jacks[w.jack];
      if (prompt) {
        return {
          player: p.id,
          text: `${prompt.text} · [${key}] Soltar paleteira`,
          tone: prompt.tone === "warn" ? ("warn" as const) : ("info" as const),
        };
      }
      if (target) {
        return {
          player: p.id,
          text: `[${key}] Soltar paleteira · ${target.label}`,
          tone: "info" as const,
        };
      }
      if (jack?.product) {
        return {
          player: p.id,
          text: `[${key}] Soltar paleteira · pegue ${PRODUCT_LABEL[jack.product]} (${PRODUCT_COLOR_NAME[jack.product]}) com ${pKey}`,
          tone: "info" as const,
        };
      }
      return {
        player: p.id,
        text: `[${key}] Soltar paleteira · ${pKey} pega/solta`,
        tone: "info" as const,
      };
    }
    if (w.carrying >= 0) {
      const c = cargoById(s, w.carrying);
      return {
        player: p.id,
        text: c ? `Etiqueta: ${MODAL_LABEL[c.modal]} · Espaço solta` : "Leve a carga ao modal",
        tone: "info" as const,
      };
    }
    if (
      s.mode === "warehouse" &&
      distance(p.pos.x, p.pos.z, s.forklift.x, s.forklift.z) < 1.7 &&
      s.forklift.driver < 0
    )
      return { player: p.id, text: `[${key}] Entrar na empilhadeira`, tone: "info" as const };
    const nearJack = s.jacks.find((j) => j.owner < 0 && distance(p.pos.x, p.pos.z, j.x, j.z) < 1.6);
    if (nearJack) {
      return {
        player: p.id,
        text: nearJack.product
          ? `[${key}] Usar paleteira ${PRODUCT_COLOR_NAME[nearJack.product]} (${PRODUCT_LABEL[nearJack.product]})`
          : `[${key}] Usar paleteira`,
        tone: "info" as const,
      };
    }
    const stock = getWarehouseStockSummary(g);
    const totalStored = stock.lanterna.total + stock.radio.total + stock.controle.total;
    return {
      player: p.id,
      text:
        totalStored > 0 && s.delivery.warehouseOrders.length > 0
          ? `Vá ao Terminal na Expedição (${key}) para escolher o modal e expedir pedidos`
          : `Use paleteira (${key}) ou empilhadeira e ${pKey} para armazenar paletes`,
      tone: "info" as const,
    };
  });
}
