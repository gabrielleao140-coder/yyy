// Pure netcode module: compact wire messages, sequence/ID deduplication,
// 100 ms interpolation buffer, and ?netsim= parser. Zero React/three.js/PeerJS imports.
import type { Modules } from "./epi";
import type { LightState } from "./lighting";
import type { GameStats, Phase } from "./sim/game";
import type { LogisticsCargo, LogisticsWorker } from "./sim/logistics";
import type {
  GameEvent,
  ItemKind,
  LabelColor,
  MachineState,
  ProductKind,
  RawKind,
  TransportModal,
} from "./sim/types";
import type {
  FlashObjective,
  ModalDispatchStats,
  SupplierTruckState,
  WarehouseOrder,
  WarehouseWave,
} from "./sim/warehouse";

export const INTERP_DELAY_S = 0.1;

export interface HostRunConfig {
  names: string[];
  modules: Modules;
  reduced: boolean;
  stockByProduct: Record<ProductKind, number>;
  agvLevel: number;
}

// ---------- compact wire tuples ----------

/** [id, x, z, vx, vz, fx, fz, flags, target, cleaningTuple | 0] */
export type FastPlayerTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  [number, number, number] | 0,
];

/** [itemId, x, z, vx, vz, dist, owner] */
export type FastProjectileTuple = [number, number, number, number, number, number, number];

/** [tileIdx, itemId, slide] */
export type FastConveyorTuple = [number, number, number];

export interface FastLogisticsWire {
  /** [x, z, heading, speed, forkHeight, driver, cargo] */
  f: [number, number, number, number, number, number, number];
  /** [x, z, heading, owner, cargo] */
  j: [number, number, number, number, number][];
  /** [yaw, pitch, vehicleCode(0=none,1=forklift), jack, carrying, staminaPct(0..100), sprinting(0|1)] */
  w: [number, number, number, number, number, number, number][];
  /** [x, z, heading, stopped(0|1), cargoIds] */
  a?: [number, number, number, number, number[]][];
  /** [x, z, heading, stopped(0|1), active(0|1)] for aisle AGVs */
  aa?: [number, number, number, number, number][];
  /** [cargoId, x, y, z] */
  c?: [number, number, number, number][];
}

export interface FastSnapshotMsg {
  t: "f";
  q: number;
  tm: number;
  ack: number;
  p: FastPlayerTuple[];
  fk?: [number, number, number];
  pr?: FastProjectileTuple[];
  cv?: FastConveyorTuple[];
  lg?: FastLogisticsWire;
}

/** [tileIdx, stateCode, itemId, item2Id, progress, overtime, pulse] */
export type WireTileTuple = [number, number, number, number, number, number, number];

/** [id, product, color, timeLeft, total, vip(0|1)] */
export type WireOrderTuple = [number, ProductKind, LabelColor, number, number, number];

/** [id, kind, onFloor(0|1), x, y, z, product | "", label | "", owner] */
export type WireItemTuple = [
  number,
  ItemKind,
  number,
  number,
  number,
  number,
  ProductKind | "",
  LabelColor | "",
  number,
];

/** [x, z, t, cleaner, cleanProgress] */
export type WireOilTuple = [number, number, number, number, number];

export interface WireEventEntry {
  id: number;
  e: GameEvent;
}

export interface WireEvolutionDelta {
  co?: number;
  inf?: number;
  ea?: number;
  mi?: number;
  sh?: number;
  lo?: number;
  bo?: number;
  pr?: number;
  ps?: number;
  /** [idx, delivered, infractions, eqL, eqM, eqB, slowUntil] */
  wk?: [number, number, number, number, number, number, number][];
  /** [idx, strikes, stateCode, repair] */
  zn?: [number, number, number, number][];
  /** [idx, phaseCode, left, active(0|1), cargoItemIds[]] */
  dk?: [number, number, number, number, number[]][];
  nt?: { id: number; text: string; x: number; z: number; good: boolean }[];
  /** [wip, paused(0|1), starving(0|1), neededRaw | ""] */
  kb?: [number, number, number, RawKind | ""];
}

export interface WireCargoDiff {
  id: number;
  modal: TransportModal;
  product: ProductKind;
  size: LogisticsCargo["size"];
  status: LogisticsCargo["status"];
  holder: LogisticsCargo["holder"];
  slot: number;
  stagingSlot?: number;
  storedOnce: boolean;
  x: number;
  y: number;
  z: number;
  deadline: number;
}

export interface WireModalShipment {
  id: number;
  modal: TransportModal;
  product: ProductKind;
  quantity: number;
  owner: number;
  totalValue: number;
  tripCost: number;
  stagedBonusCoins: number;
  timeLeft: number;
  totalTime: number;
  delayed: boolean;
  delayExtra: number;
  minDeadline: number;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
}

export interface WireSlowLogistics {
  sd?: number;
  ex?: number;
  ds?: number;
  dl?: boolean;
  sl?: [number, number][];
  cg?: WireCargoDiff[];
  rmCg?: number[];
  ag?: number;
  ar?: number;
  wv?: WarehouseWave;
  wb?: number;
  ec?: number;
  mc?: number;
  cc?: number;
  ca?: boolean;
  stTruck?: SupplierTruckState;
  wo?: WarehouseOrder[];
  fl?: FlashObjective | null;
  sm?: TransportModal;
  sh?: WireModalShipment[];
  mst?: ModalDispatchStats;
  tu?: boolean[];
}

export interface SlowSnapshotMsg {
  t: "s";
  q: number;
  ph?: Phase;
  cd?: number;
  sc?: number;
  cb?: number;
  st?: GameStats;
  dr?: [boolean, number];
  /** player held item ids indexed by player id when changed */
  hd?: number[];
  ti?: WireTileTuple[];
  or?: WireOrderTuple[];
  it?: WireItemTuple[];
  rmIt?: number[];
  oi?: WireOilTuple[];
  ev?: WireEventEntry[];
  ex?: WireEvolutionDelta;
  lg?: WireSlowLogistics;
}

export interface InputMsg {
  t: "in";
  q: number;
  mx: number;
  mz: number;
  fl: number;
  lx: number;
  ly: number;
  y?: number;
  pt?: number;
  md?: number;
}

export interface StartMsg {
  t: "start";
  level: number;
  seed: number;
  players: number;
  runId: number;
  config: HostRunConfig;
}

export type NetMessage =
  | StartMsg
  | InputMsg
  | FastSnapshotMsg
  | SlowSnapshotMsg
  | { t: "ping"; id: number; ts: number }
  | { t: "pong"; id: number; ts: number }
  | { t: "name"; name: string }
  | { t: "name-update"; name: string }
  | { t: "pause"; paused: boolean }
  | { t: "restart" }
  | { t: "menu" }
  | { t: "term-close" }
  | { t: "term-dispatch"; product: ProductKind; quantity: number; modal: TransportModal };

// ---------- helpers / code maps ----------

export const MACHINE_STATES: MachineState[] = ["idle", "working", "done", "jammed"];
export const LIGHT_STATE_LIST: LightState[] = ["acesa", "piscando", "fraca", "apagada"];
export const DOCK_PHASES = ["ready", "boarding", "departing", "arriving"] as const;

export const VEHICLE_NONE = 0;
export const VEHICLE_FORKLIFT = 1;

export function encodeVehicle(v: LogisticsWorker["vehicle"]): number {
  if (v === "empilhadeira") return VEHICLE_FORKLIFT;
  return VEHICLE_NONE;
}

export function decodeVehicle(code: number): LogisticsWorker["vehicle"] {
  if (code === VEHICLE_FORKLIFT) return "empilhadeira";
  return null;
}

const MODAL_CODE_LIST: TransportModal[] = ["rodoviario", "ferroviario", "aeroviario", "maritimo"];

export function encodeModalCode(modal?: TransportModal): number {
  if (!modal) return 0;
  const idx = MODAL_CODE_LIST.indexOf(modal);
  return idx >= 0 ? idx + 1 : 0;
}

export function decodeModalCode(code?: number): TransportModal | undefined {
  if (!code || code < 1 || code > MODAL_CODE_LIST.length) return undefined;
  return MODAL_CODE_LIST[code - 1];
}

export const INPUT_BIT_PICK = 1 << 0;
export const INPUT_BIT_INTERACT = 1 << 1;
export const INPUT_BIT_INTERACT_PRESSED = 1 << 2;
export const INPUT_BIT_DASH = 1 << 3;
export const INPUT_BIT_FORK_UP = 1 << 4;
export const INPUT_BIT_FORK_DOWN = 1 << 5;
export const INPUT_BIT_CONTEXT_PRESSED = 1 << 6;
export const INPUT_BIT_SPRINT = 1 << 7;
export const INPUT_BIT_LOOK_RESET = 1 << 8;

export const PLAYER_FLAG_MOVING = 1 << 0;
export const PLAYER_FLAG_WORKING = 1 << 1;
export const PLAYER_FLAG_ON_OIL = 1 << 2;
export const PLAYER_FLAG_DASHING = 1 << 3;
export const PLAYER_FLAG_STUNNED = 1 << 4;

export function r3(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0;
}

export function r2(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export function clamp(v: number, min: number, max: number): number {
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min;
}

export function lerp(a: number, b: number, alpha: number): number {
  return a + (b - a) * alpha;
}

export function lerpAngle(a: number, b: number, alpha: number): number {
  let diff = (b - a) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * alpha;
}

export function encodePacket<T extends NetMessage>(msg: T): T {
  return msg;
}

export function encodeMessage(msg: NetMessage): string {
  return JSON.stringify(msg);
}

const VALID_TYPES = new Set<NetMessage["t"]>([
  "start",
  "in",
  "f",
  "s",
  "ping",
  "pong",
  "name",
  "name-update",
  "pause",
  "restart",
  "menu",
  "term-close",
  "term-dispatch",
]);
const VALID_PRODUCTS = new Set<ProductKind>(["lanterna", "radio", "controle"]);

export function decodeMessage(raw: unknown): NetMessage | null {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object") return null;
  const rec = obj as Record<string, unknown>;
  const t = rec["t"];
  if (typeof t !== "string" || !VALID_TYPES.has(t as NetMessage["t"])) return null;

  switch (t) {
    case "start": {
      if (
        typeof rec["level"] !== "number" ||
        typeof rec["seed"] !== "number" ||
        typeof rec["players"] !== "number" ||
        typeof rec["runId"] !== "number" ||
        !rec["config"] ||
        typeof rec["config"] !== "object"
      )
        return null;
      return obj as StartMsg;
    }
    case "in": {
      if (
        typeof rec["q"] !== "number" ||
        typeof rec["mx"] !== "number" ||
        typeof rec["mz"] !== "number" ||
        typeof rec["fl"] !== "number"
      )
        return null;
      return obj as InputMsg;
    }
    case "f": {
      if (
        typeof rec["q"] !== "number" ||
        typeof rec["tm"] !== "number" ||
        typeof rec["ack"] !== "number" ||
        !Array.isArray(rec["p"])
      )
        return null;
      return obj as FastSnapshotMsg;
    }
    case "s": {
      if (typeof rec["q"] !== "number") return null;
      return obj as SlowSnapshotMsg;
    }
    case "ping":
    case "pong": {
      if (typeof rec["id"] !== "number" || typeof rec["ts"] !== "number") return null;
      return obj as NetMessage;
    }
    case "name":
    case "name-update": {
      if (typeof rec["name"] !== "string") return null;
      return obj as NetMessage;
    }
    case "pause": {
      if (typeof rec["paused"] !== "boolean") return null;
      return obj as NetMessage;
    }
    case "restart":
    case "menu":
    case "term-close":
      return obj as NetMessage;
    case "term-dispatch": {
      if (
        typeof rec["product"] !== "string" ||
        !VALID_PRODUCTS.has(rec["product"] as ProductKind) ||
        typeof rec["quantity"] !== "number" ||
        !Number.isFinite(rec["quantity"]) ||
        rec["quantity"] < 1 ||
        typeof rec["modal"] !== "string" ||
        !MODAL_CODE_LIST.includes(rec["modal"] as TransportModal)
      )
        return null;
      return obj as NetMessage;
    }
  }
  return null;
}

// ---------- sequence & deduplication ----------

/** Unsigned 32-bit wrap-safe comparison: returns true if seq > lastSeq. */
export function isNewerSeq(seq: number, lastSeq: number): boolean {
  return ((seq - lastSeq) | 0) > 0 && seq !== lastSeq;
}

export class IdDeduper {
  private lastId = 0;
  private readonly seen = new Set<number>();
  private readonly maxSeen: number;

  constructor(maxSeen = 512) {
    this.maxSeen = maxSeen;
  }

  accept(id: number): boolean {
    if (!Number.isFinite(id) || id <= 0) return false;
    if (this.seen.has(id) || id <= this.lastId - this.maxSeen) return false;
    this.seen.add(id);
    if (id > this.lastId) this.lastId = id;
    if (this.seen.size > this.maxSeen) {
      const cutoff = this.lastId - Math.floor(this.maxSeen / 2);
      for (const s of this.seen) {
        if (s < cutoff) this.seen.delete(s);
      }
    }
    return true;
  }

  reset() {
    this.lastId = 0;
    this.seen.clear();
  }
}

// ---------- 100 ms interpolation buffer ----------

export interface TimedSample<T> {
  seq: number;
  tm: number;
  value: T;
}

export class InterpolationBuffer<T> {
  private samples: TimedSample<T>[] = [];
  private lastSeq = -1;
  private readonly delayS: number;
  private readonly maxSamples: number;

  constructor(delayS = INTERP_DELAY_S, maxSamples = 24) {
    this.delayS = delayS;
    this.maxSamples = maxSamples;
  }

  push(seq: number, tm: number, value: T): boolean {
    if (!Number.isFinite(seq) || !Number.isFinite(tm)) return false;
    if (this.lastSeq >= 0 && !isNewerSeq(seq, this.lastSeq)) return false;
    this.lastSeq = seq;
    // Keep ordered by tm (discard out-of-order regressions if clock jumped).
    if (this.samples.length > 0 && tm < this.samples[this.samples.length - 1]!.tm) {
      return false;
    }
    this.samples.push({ seq, tm, value });
    if (this.samples.length > this.maxSamples) {
      this.samples.splice(0, this.samples.length - this.maxSamples);
    }
    return true;
  }

  latest(): TimedSample<T> | undefined {
    return this.samples[this.samples.length - 1];
  }

  sample(renderHostTime: number, interpolate: (a: T, b: T, alpha: number) => T): T | undefined {
    if (this.samples.length === 0) return undefined;
    const targetTime = renderHostTime - this.delayS;
    const first = this.samples[0]!;
    if (this.samples.length === 1 || targetTime <= first.tm) return first.value;
    const last = this.samples[this.samples.length - 1]!;
    if (targetTime >= last.tm) return last.value;

    for (let i = 0; i < this.samples.length - 1; i++) {
      const a = this.samples[i]!;
      const b = this.samples[i + 1]!;
      if (targetTime >= a.tm && targetTime <= b.tm) {
        const span = b.tm - a.tm;
        const alpha = span > 1e-6 ? clamp((targetTime - a.tm) / span, 0, 1) : 1;
        // Trim samples strictly older than a to avoid unbounded scan
        if (i > 2) this.samples.splice(0, i - 1);
        return interpolate(a.value, b.value, alpha);
      }
    }
    return last.value;
  }

  clear() {
    this.samples = [];
    this.lastSeq = -1;
  }
}

// ---------- ?netsim= parser ----------

export interface NetSimConfig {
  enabled: boolean;
  latencyMs: number;
  lossPct: number;
}

export function parseNetSim(search: string): NetSimConfig {
  const raw = new URLSearchParams(search).get("netsim");
  if (!raw) return { enabled: false, latencyMs: 0, lossPct: 0 };
  let latencyMs = 0;
  let lossPct = 0;
  for (const part of raw.split(",")) {
    const [k, v] = part.split(":");
    const n = Number(v);
    if (!Number.isFinite(n)) continue;
    if (k === "lat") latencyMs = clamp(n, 0, 5000);
    if (k === "loss") lossPct = clamp(n, 0, 100);
  }
  return { enabled: latencyMs > 0 || lossPct > 0, latencyMs, lossPct };
}
