// The whole simulation: pure TypeScript, deterministic for a given seed and inputs.
import {
  createEvolution,
  protectStation,
  workSpeed,
  stepEvolution,
  boardCargo,
  awardDelivery,
  infraction,
  notice,
  type Evolution,
} from "./evolution";
import { BATERIA_PANEL_TIME, DRONE_HEAVY_FACTOR, TURBO_BELT_MULT } from "../epi";
import { restoreLight } from "../lighting";
import { createLogistics, stepLogistics, type LogisticsState } from "./logistics";
import { stepCleaning } from "./cleaning";
import { ITEM_Y, T } from "./constants";
import { RECIPES, isComponent, isHeavy, isProduct, recipeFor } from "./items";
import {
  maxOrdersFor,
  oilTimingFor,
  orderDeadlineFor,
  orderIntervalFor,
  pressLimitsFor,
  spawnIntervalFor,
} from "./difficulty";
import { mulberry32 } from "./rng";
import { deliveryPoints, penaltiesFor, starsFor } from "./scoring";
import { stepTutorial, type TutorialState } from "./tutorial";
import type {
  ComponentKind,
  Forklift,
  GameEvent,
  Item,
  ItemKind,
  LabelColor,
  LevelDef,
  OilSpill,
  Order,
  Player,
  PlayerInput,
  ProductKind,
  Projectile,
  RawKind,
  Tile,
  TileKind,
} from "./types";

export type Phase = "countdown" | "playing" | "ended";

export interface GameStats {
  delivered: number;
  expired: number;
  wrong: number;
  wasted: number;
  maxCombo: number;
  deliveredByProduct: Record<ProductKind, number>;
}

export interface Game {
  extra: Evolution;
  logistics: LogisticsState;
  level: LevelDef;
  w: number;
  h: number;
  tiles: Tile[];
  players: Player[];
  items: Map<number, Item>;
  projectiles: Projectile[];
  orders: Order[];
  forklift: Forklift;
  oil: OilSpill[];
  door: { open: boolean; t: number; amount: number };
  phase: Phase;
  countdown: number;
  time: number;
  score: number;
  combo: number;
  stats: GameStats;
  itemsVersion: number;
  events: GameEvent[];
  // internal
  nextItemId: number;
  nextOrderId: number;
  orderCount: number;
  nextOrderIn: number;
  nextOilIn: number;
  spawnIn: number;
  spawnIdx: number;
  rng: () => number;
  lastTick: number;
  training?: TutorialState | null;
}

const CHAR_TILE: Record<string, TileKind> = {
  "#": "wall",
  ".": "floor",
  C: "counter",
  ">": "conveyor",
  "<": "conveyor",
  "^": "conveyor",
  v: "conveyor",
  I: "spawner",
  P: "press",
  S: "weld",
  M: "assembly",
  E: "packer",
  A: "labeler",
  L: "labeler",
  B: "dock",
  O: "dock",
  X: "trash",
  D: "door",
  Q: "cabinet",
  R: "panel",
};
const CHAR_DIR: Record<string, { dx: number; dz: number }> = {
  ">": { dx: 1, dz: 0 },
  "<": { dx: -1, dz: 0 },
  "^": { dx: 0, dz: -1 },
  v: { dx: 0, dz: 1 },
};

export function createGame(level: LevelDef, playerCount: number, seed = level.seed): Game {
  const h = level.grid.length;
  const w = level.grid[0]!.length;
  const tiles: Tile[] = [];
  for (let z = 0; z < h; z++) {
    for (let x = 0; x < w; x++) {
      const ch = level.grid[z]![x]!;
      const kind = CHAR_TILE[ch] ?? "floor";
      const t: Tile = {
        x,
        z,
        kind,
        item: null,
        item2: null,
        progress: 0,
        overtime: 0,
        state: "idle",
        slide: 0,
        operated: false,
        pulse: 0,
      };
      const dir = CHAR_DIR[ch];
      if (dir) t.dir = dir;
      if (ch === "A" || ch === "B") t.color = "azul";
      if (ch === "L" || ch === "O") t.color = "laranja";
      tiles.push(t);
    }
  }
  // Spawner feeds its first neighbouring conveyor.
  for (const t of tiles) {
    if (t.kind !== "spawner") continue;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const n = tiles[(t.z + dz) * w + (t.x + dx)];
      if (n && n.kind === "conveyor") t.dir = { dx, dz };
    }
  }
  const players: Player[] = [];
  for (let i = 0; i < Math.max(1, Math.min(4, playerCount)); i++) {
    const s = level.playerSpawns[i % level.playerSpawns.length]!;
    players.push({
      id: i,
      pos: { x: s.x, z: s.z },
      vel: { x: 0, z: 0 },
      facing: { x: 0, z: -1 },
      held: null,
      dashT: 0,
      dashCd: 0,
      stunT: 0,
      onOil: false,
      working: false,
      target: -1,
      moving: false,
    });
  }
  const r0 = level.forkliftRoute[0]!;
  const r1 = level.forkliftRoute[1] ?? r0;
  const g: Game = {
    extra: {} as Evolution,
    logistics: {} as LogisticsState,
    level,
    w,
    h,
    tiles,
    players,
    items: new Map(),
    projectiles: [],
    orders: [],
    forklift: {
      x: r0.x,
      z: r0.z,
      heading: Math.atan2(r1.x - r0.x, r1.z - r0.z),
      wp: 1,
      dirStep: 1,
      pauseT: 2,
    },
    oil: [],
    door: { open: true, t: T.DOOR_OPEN, amount: 1 },
    phase: "countdown",
    countdown: T.COUNTDOWN,
    time: 0,
    score: 0,
    combo: 0,
    stats: {
      delivered: 0,
      expired: 0,
      wrong: 0,
      wasted: 0,
      maxCombo: 0,
      deliveredByProduct: { lanterna: 0, radio: 0, controle: 0 },
    },
    itemsVersion: 0,
    events: [],
    nextItemId: 1,
    nextOrderId: 1,
    orderCount: 0,
    nextOrderIn: orderIntervalFor(
      level.logistics?.orderInterval ?? T.ORDER_INTERVAL,
      players.length,
    ),
    nextOilIn: oilTimingFor(level.logistics?.oilInterval ?? T.OIL_INTERVAL, players.length).first,
    spawnIn: 0.5,
    spawnIdx: 0,
    rng: mulberry32(seed),
    lastTick: 999,
  };
  g.extra = createEvolution(g);
  g.logistics = createLogistics(g);
  if (!g.level.mode || g.level.mode === "production")
    for (let i = 0; i < T.INITIAL_ORDERS; i++) spawnOrder(g);
  updateItemPositions(g);
  return g;
}

// ---------- helpers ----------

export const tileAt = (g: Game, x: number, z: number): Tile | undefined =>
  x < 0 || z < 0 || x >= g.w || z >= g.h ? undefined : g.tiles[z * g.w + x];

export const tileIndex = (g: Game, t: Tile) => t.z * g.w + t.x;

function isSolid(g: Game, x: number, z: number): boolean {
  const t = tileAt(g, x, z);
  if (!t) return true;
  if (t.kind === "floor") return false;
  if (t.kind === "door") return !g.door.open;
  return true;
}

export function makeItem(g: Game, kind: ItemKind, extra: Partial<Item> = {}): Item {
  const it: Item = {
    id: g.nextItemId++,
    kind,
    pos: { x: 0, y: 0, z: 0 },
    onFloor: false,
    ...extra,
  };
  g.items.set(it.id, it);
  g.itemsVersion++;
  return it;
}

function destroyItem(g: Game, it: Item) {
  g.items.delete(it.id);
  g.itemsVersion++;
}

const emit = (g: Game, e: GameEvent) => g.events.push(e);

export function drainEvents(g: Game): GameEvent[] {
  const e = g.events;
  g.events = [];
  return e;
}

// ---------- orders ----------

function spawnOrder(g: Game) {
  g.orderCount++;
  const vip = g.orderCount % T.VIP_EVERY === 0;
  const products = g.level.products;
  // Onboarding: the very first order is always the simplest product.
  const product: ProductKind =
    (g.orderCount === 1 ? products[0] : products[Math.floor(g.rng() * products.length)]) ??
    "lanterna";
  const color: LabelColor = g.rng() < 0.5 ? "azul" : "laranja";
  const total = orderDeadlineFor(vip, g.players.length);
  g.orders.push({ id: g.nextOrderId++, product, color, timeLeft: total, total, vip });
  emit(g, { type: "order", vip });
}

/** Deliver a labelled box at a dock. Returns true when it was a correct delivery. */
export function deliver(g: Game, box: Item, dockColor: LabelColor): boolean {
  destroyItem(g, box);
  const penalties = penaltiesFor(g.players.length);
  if (box.label !== dockColor) {
    g.score = Math.max(0, g.score - penalties.wrong);
    g.combo = 0;
    g.stats.wrong++;
    emit(g, { type: "wrong", reason: "Etiqueta não bate com a doca!" });
    return false;
  }
  const candidates = g.orders
    .filter((o) => o.product === box.product && o.color === dockColor)
    .sort((a, b) => a.timeLeft - b.timeLeft);
  const order = candidates[0];
  if (!order) {
    g.score = Math.max(0, g.score - penalties.wrong);
    g.combo = 0;
    g.stats.wrong++;
    emit(g, { type: "wrong", reason: "Ninguém pediu esse produto aqui!" });
    return false;
  }
  g.orders = g.orders.filter((o) => o !== order);
  g.combo++;
  g.stats.maxCombo = Math.max(g.stats.maxCombo, g.combo);
  g.stats.delivered++;
  g.stats.deliveredByProduct[order.product] = (g.stats.deliveredByProduct[order.product] ?? 0) + 1;
  const points = deliveryPoints({
    product: order.product,
    timeLeft: order.timeLeft,
    total: order.total,
    vip: order.vip,
    streak: g.combo,
  });
  g.score += points;
  awardDelivery(g, box);
  emit(g, { type: "deliver", points, combo: g.combo, product: order.product, vip: order.vip });
  if (g.orders.length === 0) g.nextOrderIn = Math.min(g.nextOrderIn, 2);
  return true;
}

// ---------- placing / taking ----------

export function canPlace(t: Tile, it: Item): boolean {
  switch (t.kind) {
    case "counter":
    case "conveyor":
      return !t.item;
    case "press":
      return !t.item && it.kind === "chapa";
    case "weld":
      return !t.item && it.kind === "placa";
    case "assembly":
      if (!t.item) return isComponent(it.kind);
      if (!t.item2 && isComponent(t.item.kind)) return recipeFor(t.item.kind, it.kind) !== null;
      return false;
    case "packer":
      return !t.item && isProduct(it.kind);
    case "labeler":
      return !t.item && it.kind === "caixa" && !it.label;
    case "dock":
      return it.kind === "caixa" && !!it.label;
    case "trash":
      return true;
    default:
      return false;
  }
}

/** Put an item onto a tile. Caller already checked canPlace. */
export function place(g: Game, t: Tile, it: Item) {
  if (t.kind === "press" && it.owner !== undefined) protectStation(g, it.owner, t);
  it.onFloor = false;
  switch (t.kind) {
    case "dock":
      boardCargo(g, t, it, it.owner ?? 0);
      t.pulse = 1;
      return;
    case "trash":
      destroyItem(g, it);
      g.score = Math.max(0, g.score - penaltiesFor(g.players.length).waste);
      g.stats.wasted++;
      emit(g, { type: "trash", kind: it.kind });
      return;
    case "assembly":
      if (!t.item) t.item = it;
      else t.item2 = it;
      t.progress = 0;
      break;
    case "conveyor":
      t.item = it;
      t.slide = 0.5;
      break;
    default:
      t.item = it;
      t.progress = 0;
      t.overtime = 0;
      t.state = t.kind === "press" || t.kind === "labeler" ? "working" : "idle";
  }
  emit(g, { type: "place" });
}

function take(g: Game, t: Tile): Item | null {
  if (t.kind === "assembly") {
    const it = t.item2 ?? t.item;
    if (!it) return null;
    if (t.item2) t.item2 = null;
    else t.item = null;
    t.progress = 0;
    return it;
  }
  const it = t.item;
  if (!it) return null;
  t.item = null;
  t.progress = 0;
  t.overtime = 0;
  t.state = "idle";
  return it;
}

// ---------- players ----------

/** The tile a player would interact with: in front, falling back to the dominant axis. */
export function targetTile(g: Game, p: Player): Tile | undefined {
  const cands: [number, number][] = [
    [Math.round(p.pos.x + p.facing.x * 0.7), Math.round(p.pos.z + p.facing.z * 0.7)],
  ];
  if (Math.abs(p.facing.x) > Math.abs(p.facing.z))
    cands.push([Math.round(p.pos.x + Math.sign(p.facing.x)), Math.round(p.pos.z)]);
  else cands.push([Math.round(p.pos.x), Math.round(p.pos.z + Math.sign(p.facing.z))]);
  for (const [x, z] of cands) {
    const t = tileAt(g, x, z);
    if (t && t.kind !== "floor" && t.kind !== "wall" && t.kind !== "door" && t.kind !== "spawner")
      return t;
  }
  return undefined;
}

function dropToFloor(g: Game, it: Item, x: number, z: number) {
  // Keep floor items inside walkable space.
  const q = { x, z };
  resolveCircle(g, q, 0.22);
  it.onFloor = true;
  it.pos.x = q.x;
  it.pos.z = q.z;
  it.pos.y = 0.1;
  emit(g, { type: "drop" });
}

function nearestFloorItem(g: Game, x: number, z: number, r: number): Item | null {
  let best: Item | null = null;
  let bd = r * r;
  for (const it of g.items.values()) {
    if (!it.onFloor) continue;
    const d = (it.pos.x - x) ** 2 + (it.pos.z - z) ** 2;
    if (d < bd) {
      bd = d;
      best = it;
    }
  }
  return best;
}

function handlePick(g: Game, p: Player) {
  const t = targetTile(g, p);
  if (p.held) {
    if (t) {
      if (canPlace(t, p.held)) {
        const it = p.held;
        it.owner = p.id;
        if (t.kind === "dock") {
          if (boardCargo(g, t, it, p.id)) p.held = null;
        } else {
          p.held = null;
          place(g, t, it);
        }
      } else if (t.kind === "dock") {
        emit(g, { type: "reject", reason: "Só caixas etiquetadas saem pela doca" });
      } else {
        emit(g, { type: "reject", reason: "Não cabe aqui" });
      }
      return;
    }
    const it = p.held;
    p.held = null;
    it.owner = p.id;
    infraction(g, p.id, p.pos.x, p.pos.z, "peça derrubada no chão");
    dropToFloor(g, it, p.pos.x + p.facing.x * 0.55, p.pos.z + p.facing.z * 0.55);
    return;
  }
  const fl = nearestFloorItem(g, p.pos.x + p.facing.x * 0.45, p.pos.z + p.facing.z * 0.45, 0.85);
  if (fl) {
    fl.onFloor = false;
    p.held = fl;
    emit(g, { type: "pickup" });
    return;
  }
  if (t) {
    const it = take(g, t);
    if (it) {
      p.held = it;
      emit(g, { type: "pickup" });
    }
  }
}

function handleDash(g: Game, p: Player) {
  if (p.held) {
    if (isHeavy(p.held.kind)) {
      emit(g, { type: "reject", reason: "Pesado demais para arremessar" });
      return;
    }
    const it = p.held;
    it.owner = p.id;
    p.held = null;
    g.projectiles.push({
      item: it,
      x: p.pos.x + p.facing.x * 0.4,
      z: p.pos.z + p.facing.z * 0.4,
      vx: p.facing.x * T.THROW_SPEED,
      vz: p.facing.z * T.THROW_SPEED,
      dist: 0,
      owner: p.id,
    });
    emit(g, { type: "throw" });
    return;
  }
  if (p.dashCd > 0) return;
  p.dashT = T.DASH_TIME;
  p.dashCd = T.DASH_COOLDOWN;
  emit(g, { type: "dash" });
}

function resolveCircle(g: Game, pos: { x: number; z: number }, r: number) {
  for (let iter = 0; iter < 2; iter++) {
    const cx0 = Math.round(pos.x);
    const cz0 = Math.round(pos.z);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = cx0 + dx;
        const tz = cz0 + dz;
        if (!isSolid(g, tx, tz)) continue;
        const qx = Math.max(tx - 0.5, Math.min(pos.x, tx + 0.5));
        const qz = Math.max(tz - 0.5, Math.min(pos.z, tz + 0.5));
        const ddx = pos.x - qx;
        const ddz = pos.z - qz;
        const d2 = ddx * ddx + ddz * ddz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-9) {
          const d = Math.sqrt(d2);
          const push = (r - d) / d;
          pos.x += ddx * push;
          pos.z += ddz * push;
        } else {
          // Centre inside the tile: push out along the shallowest axis.
          const ox = pos.x - tx;
          const oz = pos.z - tz;
          if (Math.abs(ox) > Math.abs(oz)) pos.x = tx + Math.sign(ox || 1) * (0.5 + r);
          else pos.z = tz + Math.sign(oz || 1) * (0.5 + r);
        }
      }
    }
  }
}

export function movePlayer(g: Game, p: Player, inp: PlayerInput, dt: number, canAct = true) {
  const stunned = p.stunT > 0;
  let mx = canAct && !stunned ? inp.moveX : 0;
  let mz = canAct && !stunned ? inp.moveZ : 0;
  const len = Math.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  if (len > 0.2) {
    const l = Math.hypot(mx, mz);
    p.facing.x = mx / l;
    p.facing.z = mz / l;
  }
  p.moving = len > 0.2;

  const tile = tileAt(g, Math.round(p.pos.x), Math.round(p.pos.z));
  p.onOil = !!tile && g.oil.some((o) => o.x === tile.x && o.z === tile.z);

  if (p.dashT > 0) {
    p.dashT -= dt;
    p.vel.x = p.facing.x * T.DASH_SPEED;
    p.vel.z = p.facing.z * T.DASH_SPEED;
  } else {
    const droneLevel = Math.max(0, Math.min(3, g.extra.modules.drone));
    const heavyFactor = DRONE_HEAVY_FACTOR[droneLevel] ?? T.HEAVY_FACTOR;
    const speed = T.PLAYER_SPEED * (p.held && isHeavy(p.held.kind) ? heavyFactor : 1);
    const k = p.onOil ? T.OIL_ACCEL : stunned ? 6 : T.ACCEL;
    const a = 1 - Math.exp(-k * dt);
    p.vel.x += (mx * speed - p.vel.x) * a;
    p.vel.z += (mz * speed - p.vel.z) * a;
  }
  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;
  resolveCircle(g, p.pos, T.PLAYER_RADIUS);

  const tt = targetTile(g, p);
  p.target = tt ? tileIndex(g, tt) : -1;
}

function stepPlayers(g: Game, dt: number, inputs: PlayerInput[], canAct: boolean) {
  for (const p of g.players) {
    const inp = inputs[p.id] ?? {
      moveX: 0,
      moveZ: 0,
      pick: false,
      interact: false,
      interactPressed: false,
      dash: false,
    };
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.stunT = Math.max(0, p.stunT - dt);
    if (canAct && stepCleaning(g, p, inp, dt)) continue;
    movePlayer(g, p, inp, dt, canAct);

    p.working = false;
    if (!canAct || p.stunT > 0) continue;
    if (inp.pick) handlePick(g, p);
    if (inp.dash) handleDash(g, p);
    const tt = p.target >= 0 ? g.tiles[p.target] : undefined;
    if (inp.interact && !p.held && tt && isManual(tt) && manualReady(tt)) {
      protectStation(g, p.id, tt);
      tt.operated = true;
      p.working = true;
    }
  }
  // Player-player separation.
  for (let i = 0; i < g.players.length; i++) {
    for (let j = i + 1; j < g.players.length; j++) {
      const a = g.players[i]!.pos;
      const b = g.players[j]!.pos;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      const min = T.PLAYER_RADIUS * 2;
      if (d < min && d > 1e-6) {
        const push = (min - d) / 2;
        a.x -= (dx / d) * push;
        a.z -= (dz / d) * push;
        b.x += (dx / d) * push;
        b.z += (dz / d) * push;
        resolveCircle(g, a, T.PLAYER_RADIUS);
        resolveCircle(g, b, T.PLAYER_RADIUS);
      }
    }
  }
}

const isManual = (t: Tile) => t.kind === "weld" || t.kind === "assembly" || t.kind === "packer";

function manualReady(t: Tile): boolean {
  if (t.kind === "weld") return t.item?.kind === "placa";
  if (t.kind === "packer") return !!t.item && isProduct(t.item.kind);
  if (t.kind === "assembly") return !!t.item && !!t.item2;
  return false;
}

export function manualTime(t: Tile): number {
  if (t.kind === "weld") return T.WELD_TIME;
  if (t.kind === "assembly") return T.ASSEMBLY_TIME;
  if (t.kind === "packer") return T.PACK_TIME;
  if (t.kind === "press") return T.PRESS_TIME;
  if (t.kind === "labeler") return T.LABEL_TIME;
  return 1;
}

// ---------- machines ----------

function stepMachines(g: Game, dt: number) {
  for (const t of g.tiles) {
    t.pulse = Math.max(0, t.pulse - dt * 1.5);
    switch (t.kind) {
      case "press": {
        if (!t.item) break;
        if (t.item.kind === "chapa") {
          t.state = "working";
          const before = t.progress;
          t.progress += dt * workSpeed(g, t);
          if (Math.floor(before) !== Math.floor(t.progress)) {
            emit(g, { type: "press" });
            g.extra.pressShake = 0.2;
          }
          if (t.progress >= T.PRESS_TIME) {
            t.item.kind = "carcaca";
            t.state = "done";
            t.overtime = 0;
            g.itemsVersion++;
            emit(g, { type: "ready", x: t.x, z: t.z });
          }
        } else if (t.item.kind === "carcaca") {
          if (g.training && !g.training.allowPressJam) {
            t.overtime = 0;
            break;
          }
          const { warn: pressWarn, overtime: pressOvertime } = pressLimitsFor(g.players.length);
          const before = t.overtime;
          t.overtime += dt;
          if (before < pressWarn && t.overtime >= pressWarn)
            emit(g, { type: "warn", x: t.x, z: t.z });
          if (t.overtime >= pressOvertime) {
            t.item.kind = "sucata";
            t.state = "jammed";
            t.pulse = 1;
            g.itemsVersion++;
            emit(g, { type: "jam", x: t.x, z: t.z });
          }
        }
        break;
      }
      case "labeler": {
        if (!t.item || t.item.label) break;
        t.state = "working";
        t.progress += dt * workSpeed(g, t);
        if (t.progress >= T.LABEL_TIME) {
          t.item.label = t.color!;
          t.state = "done";
          g.itemsVersion++;
          emit(g, { type: "ready", x: t.x, z: t.z });
        }
        break;
      }
      case "weld":
      case "assembly":
      case "packer": {
        if (!t.operated) {
          t.state = t.progress > 0 ? "idle" : t.state === "done" ? "done" : "idle";
          break;
        }
        t.operated = false;
        t.state = "working";
        const before = t.progress;
        t.progress += dt * workSpeed(g, t);
        if (t.kind === "weld" && Math.floor(before * 4) !== Math.floor(t.progress * 4))
          emit(g, { type: "weld" });
        if (t.progress >= manualTime(t)) {
          t.progress = 0;
          t.state = "done";
          if (t.kind === "weld" && t.item) {
            t.item.kind = "placa_soldada";
          } else if (t.kind === "assembly" && t.item && t.item2) {
            const product = recipeFor(t.item.kind, t.item2.kind)!;
            destroyItem(g, t.item2);
            t.item2 = null;
            t.item.kind = product;
          } else if (t.kind === "packer" && t.item && isProduct(t.item.kind)) {
            const product = t.item.kind;
            t.item.kind = "caixa";
            t.item.product = product;
            t.item.label = null;
          }
          g.itemsVersion++;
          emit(g, { type: "ready", x: t.x, z: t.z });
        }
        break;
      }
    }
  }
}

const RAW_KINDS: readonly RawKind[] = ["chapa", "placa", "bateria"];
const COMPONENT_TO_RAW: Record<ComponentKind, RawKind> = {
  carcaca: "chapa",
  placa_soldada: "placa",
  bateria: "bateria",
};

interface KanbanEval {
  wip: number;
  paused: boolean;
  starving: boolean;
  candidates: RawKind[];
  needed: RawKind | null;
}

export function evaluateKanban(g: Game, kanbanLevel = g.extra.modules.kanban): KanbanEval {
  const level = Math.max(0, Math.min(3, kanbanLevel));
  const dockItemIds = new Set<number>();
  const dockOrderIds = new Set<number>();
  for (const d of g.extra.docks) {
    for (const c of d.cargo) {
      dockItemIds.add(c.item.id);
      if (c.orderId > 0) dockOrderIds.add(c.orderId);
    }
  }

  let wip = 0;
  const readyBoxes: Item[] = [];
  const rawStock: Record<RawKind, number> = { chapa: 0, placa: 0, bateria: 0 };

  for (const it of g.items.values()) {
    if (it.kind === "sucata" || dockItemIds.has(it.id)) continue;
    wip++;
    if (it.kind === "caixa" || isProduct(it.kind)) {
      readyBoxes.push(it);
    } else if (it.kind === "chapa" || it.kind === "carcaca") {
      rawStock.chapa++;
    } else if (it.kind === "placa" || it.kind === "placa_soldada") {
      rawStock.placa++;
    } else if (it.kind === "bateria") {
      rawStock.bateria++;
    }
  }

  if (level === 0) {
    return { wip, paused: false, starving: false, candidates: [], needed: null };
  }

  // Pedidos ativos ainda sem entrega iniciada na doca, ordenados por VIP e menor tempo.
  const remainingOrders = g.orders
    .filter((o) => !dockOrderIds.has(o.id))
    .sort((a, b) => (a.vip !== b.vip ? (a.vip ? -1 : 1) : a.timeLeft - b.timeLeft));

  // Abate caixas etiquetadas correspondentes primeiro e depois produtos/caixas sem etiqueta.
  readyBoxes.sort((a, b) => (b.label ? 1 : 0) - (a.label ? 1 : 0));
  for (const box of readyBoxes) {
    const product = box.kind === "caixa" ? box.product : (box.kind as ProductKind);
    if (!product) continue;
    const matchIdx = remainingOrders.findIndex(
      (o) => o.product === product && (!box.label || o.color === box.label),
    );
    if (matchIdx >= 0) remainingOrders.splice(matchIdx, 1);
  }

  const vipNeed: Record<RawKind, number> = { chapa: 0, placa: 0, bateria: 0 };
  const totalNeed: Record<RawKind, number> = { chapa: 0, placa: 0, bateria: 0 };
  for (const o of remainingOrders) {
    for (const comp of RECIPES[o.product]) {
      const raw = COMPONENT_TO_RAW[comp];
      totalNeed[raw]++;
      if (o.vip) vipNeed[raw]++;
    }
  }

  const vipDeficit: Record<RawKind, number> = {
    chapa: Math.max(0, vipNeed.chapa - rawStock.chapa),
    placa: Math.max(0, vipNeed.placa - rawStock.placa),
    bateria: Math.max(0, vipNeed.bateria - rawStock.bateria),
  };
  const totalDeficit: Record<RawKind, number> = {
    chapa: Math.max(0, totalNeed.chapa - rawStock.chapa),
    placa: Math.max(0, totalNeed.placa - rawStock.placa),
    bateria: Math.max(0, totalNeed.bateria - rawStock.bateria),
  };

  let candidates: RawKind[] = [];
  const maxVip = Math.max(vipDeficit.chapa, vipDeficit.placa, vipDeficit.bateria);
  if (maxVip > 0) {
    candidates = RAW_KINDS.filter((r) => vipDeficit[r] === maxVip);
  } else {
    const maxTotal = Math.max(totalDeficit.chapa, totalDeficit.placa, totalDeficit.bateria);
    if (maxTotal > 0) {
      candidates = RAW_KINDS.filter((r) => totalDeficit[r] === maxTotal);
    }
  }

  const needed = candidates[0] ?? null;
  const paused = level >= 2 && wip >= T.KANBAN_WIP_LIMIT;

  let starving = false;
  if (level >= 3 && needed !== null) {
    for (const t of g.tiles) {
      if (t.kind === "press" && !t.item && totalDeficit.chapa > 0) {
        starving = true;
        break;
      }
      if (t.kind === "weld" && !t.item && totalDeficit.placa > 0) {
        starving = true;
        break;
      }
      if (t.kind === "assembly" && (!t.item || !t.item2)) {
        const present = t.item ?? t.item2;
        if (!present) {
          starving = true;
          break;
        }
        const partnerNeeded = remainingOrders.some((o) => {
          const [a, b] = RECIPES[o.product];
          if (present.kind !== a && present.kind !== b) return false;
          const other = present.kind === a ? b : a;
          return totalDeficit[COMPONENT_TO_RAW[other]] > 0;
        });
        if (partnerNeeded) {
          starving = true;
          break;
        }
      }
    }
  }

  return { wip, paused, starving, candidates, needed };
}

function stepConveyors(g: Game, dt: number) {
  const turboLevel = Math.max(0, Math.min(3, g.extra.modules.turbo));
  const turboMult = TURBO_BELT_MULT[turboLevel] ?? 1;
  // Move from the downstream end first so a full belt advances as a queue.
  const belts = g.tiles.filter((t) => t.kind === "conveyor" && t.item);
  belts.sort((a, b) => {
    const da = a.x * (a.dir?.dx ?? 0) + a.z * (a.dir?.dz ?? 0);
    const db = b.x * (b.dir?.dx ?? 0) + b.z * (b.dir?.dz ?? 0);
    return db - da;
  });
  for (const t of belts) {
    if (!t.item || !t.dir) continue;
    const next = tileAt(g, t.x + t.dir.dx, t.z + t.dir.dz);
    const nextFree = !!next && next.kind === "conveyor" && !next.item;
    const cap = nextFree ? 1 : 0.5;
    t.slide = Math.min(cap, t.slide + dt * T.CONVEYOR_SPEED * turboMult);
    if (nextFree && t.slide >= 1 && next) {
      next.item = t.item;
      next.slide = 0;
      t.item = null;
      t.slide = 0;
    }
  }
  const playerCount = g.players.length;
  const kanbanLevel = Math.max(0, Math.min(3, g.extra.modules.kanban));
  let kanbanStatus = evaluateKanban(g, kanbanLevel);
  if (kanbanLevel >= 3 && kanbanStatus.starving && !kanbanStatus.paused && g.spawnIn > 0) {
    g.spawnIn = Math.min(
      g.spawnIn,
      spawnIntervalFor(T.KANBAN_STARVE_INTERVAL, playerCount) / turboMult,
    );
  }
  for (const t of g.tiles) {
    if (t.kind !== "spawner" || !t.dir) continue;
    g.spawnIn -= dt;
    if (g.spawnIn > 0) continue;
    kanbanStatus = evaluateKanban(g, kanbanLevel);
    const first = tileAt(g, t.x + t.dir.dx, t.z + t.dir.dz);
    if (!(first && first.kind === "conveyor" && !first.item)) {
      g.spawnIn = 0.3;
      continue;
    }
    if (kanbanLevel === 0) {
      const seq = g.level.spawnSequence;
      first.item = makeItem(g, seq[g.spawnIdx % seq.length] ?? "chapa");
      first.slide = 0;
      g.spawnIdx++;
      g.spawnIn = spawnIntervalFor(T.SPAWN_INTERVAL, playerCount) / turboMult;
    } else if (kanbanStatus.paused || kanbanStatus.candidates.length === 0) {
      g.spawnIn = 0.3;
    } else {
      const idx =
        kanbanStatus.candidates.length === 1
          ? 0
          : Math.floor(g.rng() * kanbanStatus.candidates.length);
      const raw = kanbanStatus.candidates[idx] ?? kanbanStatus.candidates[0]!;
      first.item = makeItem(g, raw);
      first.slide = 0;
      kanbanStatus = evaluateKanban(g, kanbanLevel);
      const baseInterval = spawnIntervalFor(
        kanbanLevel >= 3 && kanbanStatus.starving ? T.KANBAN_STARVE_INTERVAL : T.SPAWN_INTERVAL,
        playerCount,
      );
      g.spawnIn = baseInterval / turboMult;
    }
  }
  g.extra.kanban = {
    wip: kanbanStatus.wip,
    paused: kanbanStatus.paused,
    starving: kanbanStatus.starving,
    needed: kanbanStatus.needed,
  };
}

function stepProjectiles(g: Game, dt: number) {
  const keep: Projectile[] = [];
  for (const pr of g.projectiles) {
    const px = pr.x;
    const pz = pr.z;
    pr.x += pr.vx * dt;
    pr.z += pr.vz * dt;
    pr.dist += Math.hypot(pr.vx, pr.vz) * dt;
    // Catch by an empty-handed teammate.
    const catcher = g.players.find(
      (p) =>
        p.id !== pr.owner &&
        !p.held &&
        p.stunT <= 0 &&
        Math.hypot(p.pos.x - pr.x, p.pos.z - pr.z) < T.CATCH_RADIUS,
    );
    if (catcher) {
      catcher.held = pr.item;
      emit(g, { type: "pickup" });
      continue;
    }
    const t = tileAt(g, Math.round(pr.x), Math.round(pr.z));
    if (!t || isSolid(g, t.x, t.z)) {
      if (
        t &&
        t.kind !== "wall" &&
        t.kind !== "door" &&
        t.kind !== "spawner" &&
        canPlace(t, pr.item)
      ) {
        place(g, t, pr.item);
      } else {
        dropToFloor(g, pr.item, px, pz);
      }
      continue;
    }
    if (pr.dist >= T.THROW_RANGE) {
      dropToFloor(g, pr.item, pr.x, pr.z);
      continue;
    }
    keep.push(pr);
  }
  g.projectiles = keep;
}

function stepForklift(g: Game, dt: number) {
  const f = g.forklift;
  const route = g.level.forkliftRoute;
  if (f.pauseT > 0) {
    f.pauseT -= dt;
  } else {
    const wp = route[f.wp]!;
    const dx = wp.x - f.x;
    const dz = wp.z - f.z;
    const d = Math.hypot(dx, dz);
    const step = T.FORKLIFT_SPEED * dt;
    if (d <= step) {
      f.x = wp.x;
      f.z = wp.z;
      f.pauseT = T.FORKLIFT_PAUSE;
      if (f.wp + f.dirStep >= route.length || f.wp + f.dirStep < 0)
        f.dirStep = (f.dirStep * -1) as 1 | -1;
      f.wp += f.dirStep;
    } else {
      f.x += (dx / d) * step;
      f.z += (dz / d) * step;
      f.heading = Math.atan2(dx, dz);
    }
  }
  const hx = Math.sin(f.heading);
  const hz = Math.cos(f.heading);
  for (const p of g.players) {
    const dx = p.pos.x - f.x;
    const dz = p.pos.z - f.z;
    const d = Math.hypot(dx, dz);
    if (d < T.FORKLIFT_HIT_RADIUS) {
      if (p.stunT <= 0 && f.pauseT <= 0) {
        p.stunT = T.STUN_TIME;
        const nx = d > 1e-4 ? dx / d : -hz;
        const nz = d > 1e-4 ? dz / d : hx;
        p.vel.x = (nx * 0.7 + hx * 0.5) * T.KNOCKBACK;
        p.vel.z = (nz * 0.7 + hz * 0.5) * T.KNOCKBACK;
        p.dashT = 0;
        if (p.held) {
          const it = p.held;
          p.held = null;
          dropToFloor(g, it, p.pos.x, p.pos.z);
        }
        emit(g, { type: "hit", player: p.id });
      }
      // Always push out of the forklift body.
      if (d > 1e-4) {
        p.pos.x = f.x + (dx / d) * T.FORKLIFT_HIT_RADIUS;
        p.pos.z = f.z + (dz / d) * T.FORKLIFT_HIT_RADIUS;
      }
      resolveCircle(g, p.pos, T.PLAYER_RADIUS);
    }
  }
}

function stepDoor(g: Game, dt: number) {
  const d = g.door;
  d.t -= dt;
  if (d.t <= 0) {
    if (d.open) {
      // Never close on a player standing in the doorway.
      const doorTiles = g.tiles.filter((t) => t.kind === "door");
      const blocked = g.players.some((p) =>
        doorTiles.some(
          (t) =>
            Math.abs(p.pos.x - t.x) < 0.5 + T.PLAYER_RADIUS &&
            Math.abs(p.pos.z - t.z) < 0.5 + T.PLAYER_RADIUS,
        ),
      );
      if (blocked) d.t = 0.2;
      else {
        d.open = false;
        d.t = T.DOOR_CLOSED;
        emit(g, { type: "door", open: false });
      }
    } else {
      d.open = true;
      d.t = T.DOOR_OPEN;
      emit(g, { type: "door", open: true });
    }
  }
  const target = d.open ? 1 : 0;
  d.amount += (target - d.amount) * (1 - Math.exp(-10 * dt));
}

function stepEvents(g: Game, dt: number) {
  const playerCount = g.players.length;
  // Orders
  g.nextOrderIn -= dt;
  if (g.nextOrderIn <= 0) {
    if (g.orders.length < maxOrdersFor(playerCount)) spawnOrder(g);
    g.nextOrderIn = orderIntervalFor(
      g.level.logistics?.orderInterval ?? T.ORDER_INTERVAL,
      playerCount,
    );
  }
  for (const o of g.orders) o.timeLeft -= dt;
  const expired = g.orders.filter((o) => o.timeLeft <= 0);
  if (expired.length) {
    const expiredPenalty = penaltiesFor(playerCount).expired;
    g.orders = g.orders.filter((o) => o.timeLeft > 0);
    for (const o of expired) {
      g.score = Math.max(0, g.score - expiredPenalty);
      g.combo = 0;
      g.stats.expired++;
      emit(g, { type: "expire", product: o.product });
    }
    if (g.orders.length === 0) g.nextOrderIn = Math.min(g.nextOrderIn, 1.5);
  }
  stepOil(g, dt);
}

export function stepPowerPanel(g: Game, dt: number, inputs: PlayerInput[]) {
  const e = g.extra;
  const hasIssue = e.blackout > 0 || e.zones.some((z) => z.strikes > 0);
  let panelTile: Tile | undefined;
  let operator: Player | undefined;
  let pressedNormal = false;

  for (const p of g.players) {
    const w = g.logistics.workers[p.id];
    if (w?.vehicle || p.stunT > 0) continue;
    const inp = inputs[p.id];
    if (!inp || (!inp.interact && !inp.interactPressed)) continue;
    const targeted = (p.target >= 0 ? g.tiles[p.target] : undefined) ?? targetTile(g, p);
    const tt =
      targeted?.kind === "panel"
        ? targeted
        : !targeted
          ? g.tiles.find(
              (t) => t.kind === "panel" && Math.hypot(t.x - p.pos.x, t.z - p.pos.z) <= 1.25,
            )
          : undefined;
    if (tt?.kind !== "panel") continue;
    panelTile = tt;
    if (hasIssue) {
      if (inp.interact) {
        operator = p;
        break;
      }
    } else if (
      inp.interactPressed ||
      (inp.interact && !e.notices.some((n) => n.text.includes("Energia restaurada")))
    ) {
      pressedNormal = true;
    }
  }

  if (!hasIssue) {
    e.panelRepair = 0;
    if (pressedNormal && panelTile) notice(g, "Energia normal", panelTile.x, panelTile.z, true);
    return;
  }

  if (!operator || !panelTile) {
    e.panelRepair = 0;
    return;
  }

  operator.working = true;
  e.panelRepair += dt;
  const batteryLevel = Math.max(0, Math.min(3, e.modules.bateria));
  const repairTime = BATERIA_PANEL_TIME[batteryLevel] ?? T.PANEL_REPAIR_TIME;
  if (e.panelRepair >= repairTime) {
    for (const z of e.zones) restoreLight(z, true);
    e.blackout = 0;
    e.panelRepair = 0;
    notice(
      g,
      `${e.workers[operator.id]?.name ?? "Equipe"}: energia restaurada`,
      panelTile.x,
      panelTile.z,
      true,
    );
    emit(g, { type: "ready", x: panelTile.x, z: panelTile.z });
  }
}

export function stepOil(g: Game, dt: number) {
  // Oil spills persist until cleaned via stepCleaning.
  g.nextOilIn -= dt;
  if (g.nextOilIn <= 0) {
    g.nextOilIn = oilTimingFor(
      g.level.logistics?.oilInterval ?? T.OIL_INTERVAL,
      g.players.length,
    ).interval;
    if (g.oil.length < T.OIL_MAX) {
      const indoorWarehouse = g.level.mode === "warehouse";
      const floors = g.tiles.filter(
        (t) =>
          t.kind === "floor" &&
          (!indoorWarehouse || (t.x >= 3 && t.x <= 49 && t.z >= 2 && t.z <= 29)) &&
          !g.oil.some((o) => o.x === t.x && o.z === t.z),
      );
      const pick = floors[Math.floor(g.rng() * floors.length)];
      if (pick) {
        g.oil.push({ x: pick.x, z: pick.z, t: 1 });
        emit(g, { type: "oil" });
      }
    }
  }
}

// ---------- item positions ----------

export function updateItemPositions(g: Game) {
  for (const t of g.tiles) {
    const y = ITEM_Y[t.kind] ?? 0.9;
    if (t.item) {
      let ox = 0;
      let oz = 0;
      if (t.kind === "conveyor" && t.dir) {
        ox = t.dir.dx * (t.slide - 0.5);
        oz = t.dir.dz * (t.slide - 0.5);
      }
      if (t.kind === "assembly" && t.item2) ox = -0.2;
      t.item.pos.x = t.x + ox;
      t.item.pos.z = t.z + oz;
      t.item.pos.y = y;
    }
    if (t.item2) {
      t.item2.pos.x = t.x + 0.2;
      t.item2.pos.z = t.z;
      t.item2.pos.y = y;
    }
  }
  for (const p of g.players) {
    if (!p.held) continue;
    p.held.pos.x = p.pos.x + p.facing.x * 0.45;
    p.held.pos.z = p.pos.z + p.facing.z * 0.45;
    p.held.pos.y = isHeavy(p.held.kind) ? 0.66 : 0.78;
  }
  for (const pr of g.projectiles) {
    const k = Math.min(1, pr.dist / T.THROW_RANGE);
    pr.item.pos.x = pr.x;
    pr.item.pos.z = pr.z;
    pr.item.pos.y = 0.75 + Math.sin(k * Math.PI) * 0.6;
  }
}

// ---------- main step ----------

export function step(g: Game, dt: number, inputs: PlayerInput[]) {
  if (g.phase === "ended") return;
  if (g.phase === "countdown") {
    const before = Math.ceil(g.countdown);
    g.countdown -= dt;
    if (Math.ceil(g.countdown) !== before && g.countdown > 0) emit(g, { type: "tick" });
    stepPlayers(g, dt, inputs, false);
    updateItemPositions(g);
    if (g.countdown <= 0) {
      g.phase = "playing";
      emit(g, { type: "start" });
    }
    return;
  }
  g.time += dt;
  if (!g.training) {
    const remaining = g.level.duration - g.time;
    const sec = Math.ceil(remaining);
    if (sec <= 10 && sec !== g.lastTick && sec > 0) {
      g.lastTick = sec;
      emit(g, { type: "tick" });
    }
  }
  if (g.level.mode && g.level.mode !== "production") {
    if (!g.training) stepOil(g, dt);
    stepLogistics(g, dt, inputs);
    stepEvolution(g, dt, inputs);
    stepPowerPanel(g, dt, inputs);
    stepTutorial(g);
    updateItemPositions(g);
    if (g.training) {
      g.score = 0;
      g.combo = 0;
      g.extra.coins = 0;
    } else if ((g.phase as string) !== "ended" && g.time >= g.level.duration) {
      g.phase = "ended";
      emit(g, { type: "end" });
    }
    return;
  }
  if (!g.training) stepEvents(g, dt);
  stepDoor(g, dt);
  stepPlayers(g, dt, inputs, true);
  stepMachines(g, dt);
  stepConveyors(g, dt);
  stepProjectiles(g, dt);
  stepForklift(g, dt);
  stepEvolution(g, dt, inputs);
  stepPowerPanel(g, dt, inputs);
  stepTutorial(g);
  updateItemPositions(g);
  if (g.training) {
    g.score = 0;
    g.combo = 0;
    g.extra.coins = 0;
  } else if (g.time >= g.level.duration) {
    g.phase = "ended";
    emit(g, { type: "end" });
  }
}

export function starsOf(g: Game) {
  return starsFor(g.score, g.level.stars, g.players.length);
}

export const timeLeft = (g: Game) => Math.max(0, g.level.duration - g.time);
