import {
  BATERIA_WORK_MULT,
  DRONE_TRANSFER_REDUCTION,
  emptyEquipment,
  EPI_SPEED,
  fullEquipment,
  requiredEpi,
  type Equipment,
  type Modules,
} from "../epi";
import { damageLight, nearestZone, type LightZone } from "../lighting";
import { contractTarget, finalGrade, getMissions } from "../missions";
import { blackoutEveryFor, epiPenaltyFor } from "./difficulty";
import { deliver, type Game } from "./game";
import { penaltiesFor } from "./scoring";
import { configureFleet } from "./warehouse";
import { MODAL_STATIONS, WORLD_HEIGHT, WORLD_WIDTH, ZONE_LIST, zoneCenter } from "./warehouseWorld";
import type { Item, PlayerInput, RawKind, Tile } from "./types";

export interface Cargo {
  item: Item;
  player: number;
  remaining: number;
  orderId: number;
}
export interface DockCycle {
  tile: number;
  name: string;
  active: boolean;
  phase: "ready" | "boarding" | "departing" | "arriving";
  left: number;
  window: number;
  cargo: Cargo[];
}
export interface WorkerState {
  name: string;
  equipment: Equipment;
  delivered: number;
  infractions: number;
  unsafeUntil: number;
  slowUntil: number;
  oil: boolean;
  lastUnsafe: number;
  oilAt?: number;
  earnedCoins?: number;
}
export interface KanbanState {
  wip: number;
  paused: boolean;
  starving: boolean;
  needed: RawKind | null;
}
export interface Evolution {
  coins: number;
  infractions: number;
  early: number;
  missed: number;
  shipped: number;
  lightsOff: number;
  blackout: number;
  panelRepair: number;
  workers: WorkerState[];
  zones: LightZone[];
  docks: DockCycle[];
  modules: Modules;
  reduced: boolean;
  notices: { id: number; text: string; x: number; z: number; t: number; good: boolean }[];
  nextNotice: number;
  pressShake: number;
  kanban: KanbanState;
}
export interface RunConfig {
  names: string[];
  modules: Modules;
  reduced: boolean;
  agv?: number;
}
export function createEvolution(g: Game): Evolution {
  const zones = g.tiles
    .filter((t) =>
      ["press", "weld", "assembly", "packer", "labeler", "cabinet", "dock"].includes(t.kind),
    )
    .map((t, id): LightZone => ({
      id,
      name: t.kind === "dock" ? "Doca" : t.kind === "cabinet" ? "Armário" : "Estação",
      x: t.x,
      z: t.z,
      strikes: 0,
      state: "acesa",
      repair: 0,
    }));
  if (g.level.mode === "warehouse") {
    for (const zone of ZONE_LIST) {
      const center = zoneCenter(zone);
      zones.push({
        id: zones.length,
        name: zone.name,
        x: Math.round(center.x),
        z: Math.round(center.z),
        strikes: 0,
        state: "acesa",
        repair: 0,
      });
    }
  }
  zones.push({
    id: zones.length,
    name: "Pátio externo",
    x:
      g.level.mode === "warehouse"
        ? Math.min(WORLD_WIDTH - 2, MODAL_STATIONS.rodoviario.x)
        : g.w + 2,
    z:
      g.level.mode === "warehouse"
        ? Math.min(WORLD_HEIGHT - 2, MODAL_STATIONS.rodoviario.z)
        : g.h / 2,
    strikes: 0,
    state: "acesa",
    repair: 0,
  });
  let dockId = 0;
  const docks = g.tiles.flatMap((t, tile) =>
    t.kind === "dock"
      ? [
          {
            tile,
            name: `Doca ${String.fromCharCode(65 + dockId++)}`,
            active: true,
            phase: "ready" as const,
            left: 0,
            window: g.level.logistics?.window ?? 8,
            cargo: [],
          },
        ]
      : [],
  );
  // Both label colours remain available solo; co-op activates every extra dock.
  const enabledColors = new Set<string>();
  docks.forEach((d) => {
    const color = g.tiles[d.tile]?.color ?? "";
    d.active = g.players.length > 1 || !enabledColors.has(color);
    enabledColors.add(color);
  });
  return {
    coins: 0,
    infractions: 0,
    early: 0,
    missed: 0,
    shipped: 0,
    lightsOff: 0,
    blackout: 0,
    panelRepair: 0,
    workers: g.players.map((p) => ({
      name: ["Lumi", "Beni", "Lumi 2", "Beni 2"][p.id] ?? `Jogador ${p.id + 1}`,
      equipment: emptyEquipment(),
      delivered: 0,
      infractions: 0,
      unsafeUntil: 0,
      slowUntil: 0,
      oil: false,
      lastUnsafe: -1,
    })),
    zones,
    docks,
    modules: { turbo: 0, bateria: 0, drone: 0, kanban: 0 },
    reduced: false,
    notices: [],
    nextNotice: 1,
    pressShake: 0,
    kanban: { wip: 0, paused: false, starving: false, needed: null },
  };
}
export function configureRun(g: Game, config: RunConfig) {
  g.extra.modules = {
    turbo: config.modules.turbo ?? 0,
    bateria: config.modules.bateria ?? 0,
    drone: config.modules.drone ?? 0,
    kanban: config.modules.kanban ?? 0,
  };
  g.extra.reduced = config.reduced;
  g.extra.workers.forEach(
    (w, i) =>
      (w.name = config.names[i] ?? ["Lumi", "Beni", "Lumi 2", "Beni 2"][i] ?? `Jogador ${i + 1}`),
  );
  if (config.agv !== undefined) configureFleet(g, config.agv);
}
export function notice(g: Game, text: string, x: number, z: number, good = false) {
  const e = g.extra;
  if (e.notices.some((n) => n.text === text)) return;
  e.notices.push({ id: e.nextNotice++, text, x, z, t: 2, good });
  if (e.notices.length > 3) e.notices.shift();
}
export function infraction(
  g: Game,
  player: number,
  x: number,
  z: number,
  reason: string,
  external = false,
) {
  const e = g.extra;
  const w = e.workers[player];
  if (!w) return;
  e.infractions++;
  w.infractions++;
  w.slowUntil = g.time + 1.2;
  const zone = nearestZone(e.zones, x, z);
  if (zone) {
    const wasOff = zone.state === "apagada";
    damageLight(zone);
    if (!wasOff && zone.state === "apagada") e.lightsOff++;
  }
  if (external) {
    const yard = e.zones[e.zones.length - 1];
    if (yard) {
      const wasOff = yard.state === "apagada";
      damageLight(yard);
      if (!wasOff && yard.state === "apagada") e.lightsOff++;
    }
  }
  const blackoutEvery = blackoutEveryFor(g.players.length);
  if (e.infractions >= blackoutEvery && e.infractions % blackoutEvery === 0)
    e.blackout = Math.max(2, 6 - e.modules.bateria);
  notice(g, `${w.name}: ${reason}`, x, z);
}
export function protectStation(g: Game, player: number, tile: Tile) {
  const w = g.extra.workers[player];
  const slot = requiredEpi(tile.kind);
  if (!w || !slot || w.equipment[slot] > 0) return;
  const index = tile.z * g.w + tile.x;
  if (w.lastUnsafe === index && g.time < w.unsafeUntil) return;
  w.lastUnsafe = index;
  w.unsafeUntil = g.time + 5;
  infraction(g, player, tile.x, tile.z, `sem ${slot === "mascara" ? "máscara de solda" : slot}`);
  g.score = Math.max(0, g.score - epiPenaltyFor(g.players.length));
}
export function workSpeed(g: Game, tile: Tile) {
  const p = g.players.find((p) => p.working && p.target === tile.z * g.w + tile.x);
  const w = g.extra.workers[p?.id ?? tile.item?.owner ?? -1];
  const slot = requiredEpi(tile.kind);
  const equipment = w && slot ? (EPI_SPEED[w.equipment[slot] > 0 ? 1 : 0] ?? 1) : 1;
  const batteryLevel = Math.max(0, Math.min(3, g.extra.modules.bateria));
  const batteryBoost = BATERIA_WORK_MULT[batteryLevel] ?? 1;
  const zone = nearestZone(g.extra.zones, tile.x, tile.z);
  return (
    equipment *
    batteryBoost *
    (zone?.state === "apagada" || g.extra.blackout > 0 ? 0.85 : 1) *
    (w && w.slowUntil > g.time ? 0.8 : 1)
  );
}
export function boardCargo(g: Game, tile: Tile, item: Item, player: number): boolean {
  const d = g.extra.docks.find((d) => d.tile === tile.z * g.w + tile.x);
  if (!d?.active || d.phase === "departing" || d.phase === "arriving") {
    notice(g, "Transporte chegando — aguarde", tile.x, tile.z);
    return false;
  }
  if (item.label !== tile.color) {
    notice(g, "Etiqueta não bate com a doca", tile.x, tile.z);
    g.stats.wrong++;
    g.combo = 0;
    g.score = Math.max(0, g.score - penaltiesFor(g.players.length).wrong);
    return false;
  }
  const reserved = new Set(g.extra.docks.flatMap((d) => d.cargo.map((c) => c.orderId)));
  const order = g.orders.find(
    (o) => o.product === item.product && o.color === tile.color && !reserved.has(o.id),
  );
  if (!order) {
    notice(g, "Nenhum pedido disponível para esta caixa", tile.x, tile.z);
    return false;
  }
  if (d.phase === "ready") {
    d.phase = "boarding";
    d.left = d.window;
  }
  item.owner = player;
  item.onFloor = false;
  const droneLevel = Math.max(0, Math.min(3, g.extra.modules.drone));
  const transferReduction = DRONE_TRANSFER_REDUCTION[droneLevel] ?? 0;
  d.cargo.push({
    item,
    player,
    orderId: order.id,
    remaining: Math.max(1, (g.level.logistics?.transfer ?? 4) - transferReduction),
  });
  notice(g, `${g.extra.workers[player]?.name}: scanner IoT ✓`, tile.x, tile.z, true);
  return true;
}
export function awardDelivery(g: Game, item: Item) {
  const e = g.extra;
  const player = item.owner ?? 0;
  const w = e.workers[player];
  const coins = Math.round(
    (12 + Math.min(5, Math.max(0, g.combo - 1)) * 3) * (g.level.logistics?.coinMultiplier ?? 1),
  );
  e.coins += coins;
  e.shipped++;
  if (w) w.delivered++;
  const dock = e.docks.find((d) => d.cargo.some((c) => c.item.id === item.id));
  const t = dock ? g.tiles[dock.tile] : undefined;
  notice(g, `${w?.name ?? "Equipe"} +${coins} coins`, t?.x ?? g.w - 1, t?.z ?? 3, true);
}
export function stepEvolution(g: Game, dt: number, _inputs: PlayerInput[]) {
  const e = g.extra;
  e.pressShake = Math.max(0, e.pressShake - dt);
  for (const n of e.notices) n.t -= dt;
  e.notices = e.notices.filter((n) => n.t > 0);
  for (const p of g.players) {
    const w = e.workers[p.id];
    if (!w) continue;
    const input = _inputs[p.id];
    const t = g.tiles[p.target];
    if (p.cleaning) continue;
    if (g.level.mode && g.level.mode !== "production")
      p.onOil = g.oil.some((o) => Math.hypot(o.x - p.pos.x, o.z - p.pos.z) < 0.65);
    if (p.onOil && !w.oil && g.time - (w.oilAt ?? -99) >= 3) {
      w.oilAt = g.time;
      infraction(g, p.id, p.pos.x, p.pos.z, "pisou no óleo");
    }
    w.oil = p.onOil;
    if (input?.interactPressed && t?.kind === "cabinet") {
      w.equipment = fullEquipment();
      notice(g, `${w.name}: EPIs equipados`, t.x, t.z, true);
    }
  }
  for (const d of e.docks) {
    if (d.phase === "departing" || d.phase === "arriving") {
      d.left -= dt;
      if (d.left <= 0) {
        d.phase = d.phase === "departing" ? "arriving" : "ready";
        d.left = d.phase === "arriving" ? 2 : 0;
      }
      continue;
    }
    if (d.phase !== "boarding") continue;
    d.left -= dt;
    const tile = g.tiles[d.tile];
    if (!tile?.color) continue;
    for (let i = d.cargo.length - 1; i >= 0; i--) {
      const c = d.cargo[i];
      if (!c) continue;
      c.remaining -= dt;
      const droneLevel = Math.max(0, Math.min(3, e.modules.drone));
      const totalTransfer = Math.max(
        1,
        (g.level.logistics?.transfer ?? 4) - (DRONE_TRANSFER_REDUCTION[droneLevel] ?? 0),
      );
      const fraction = Math.max(0, Math.min(1, 1 - c.remaining / totalTransfer));
      c.item.pos.x = tile.x + 0.3 + fraction * 2;
      c.item.pos.z = tile.z;
      c.item.pos.y = 0.6;
      if (c.remaining <= 0 && d.left >= -dt * 0.5 && g.orders.some((o) => o.id === c.orderId)) {
        if (d.left >= 2) e.early++;
        deliver(g, c.item, tile.color);
        tile.pulse = 1;
        d.cargo.splice(i, 1);
      }
    }
    if (d.left <= 0 || d.cargo.length === 0) {
      for (const c of d.cargo) {
        e.missed++;
        g.combo = 0;
        infraction(g, c.player, tile.x, tile.z, "carga perdeu o transporte", true);
        if (!tile.item) tile.item = c.item;
        else {
          c.item.onFloor = true;
          c.item.pos.x = tile.x - 1;
          c.item.pos.z = tile.z;
          c.item.pos.y = 0.1;
        }
      }
      d.cargo = [];
      d.phase = "departing";
      d.left = 2;
      g.events.push({ type: "transport", modal: g.level.logistics?.modal ?? "rodoviario" });
    }
  }
}
export function evolutionSummary(g: Game) {
  const e = g.extra;
  const level = Number(g.level.id.split("-")[1]) || 1;
  const allLightsOn = e.zones.every((z) => z.state === "acesa") && e.blackout <= 0;
  const stats = {
    delivered: g.stats.delivered,
    maxCombo: g.stats.maxCombo,
    infractions: e.infractions,
    early: e.early,
    lightsOff: e.lightsOff,
    allLightsOn,
  };
  const missions = getMissions(stats, level, g.players.length);
  const rewards =
    missions.filter((m) => m.complete).reduce((n, m) => n + m.reward, 0) +
    (allLightsOn ? 30 * level : 0);
  return {
    notices: e.notices.map((n) => ({ id: n.id, text: n.text, good: n.good })),
    coins: e.coins,
    rewards,
    missions,
    grade: finalGrade(stats, contractTarget(level, g.players.length)),
    workers: e.workers.map((w) => ({
      name: w.name,
      delivered: w.delivered,
      infractions: w.infractions,
      equipment: { ...w.equipment },
    })),
    infractions: e.infractions,
    shipped: e.shipped,
    missed: e.missed,
    lightsOff: e.lightsOff,
    allLightsOn,
    level,
    stored: g.logistics.stored,
    expedited: g.logistics.expedited,
    distributed: g.logistics.distributed,
    deliveryCompleted: g.logistics.delivered,
    completed: g.stats.delivered >= contractTarget(level, g.players.length),
    kanban: { ...e.kanban },
  };
}
