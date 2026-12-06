import { AGV_CAPACITIES, AGV_COUNT, AGV_SPEEDS } from "../fleet";
import { notice } from "./evolution";
import type { Game } from "./game";
import { PRODUCT_LABEL, PRODUCTS } from "./items";
import {
  MODAL_LABEL,
  MODAL_ORDER,
  MODAL_SPECS,
  canStoreInSlot,
  canWithdrawFromSlot,
  type LogisticsCargo,
  type LogisticsState,
  type StorageSlot,
} from "./logistics";
import type { Player, PlayerInput, ProductKind, TransportModal } from "./types";
import {
  AGV_CONTROL,
  AGV_ROUTE_OPTIONS,
  AISLE_AGV_ROUTES,
  MODAL_STATIONS,
  TERMINAL_POINT,
  TERMINAL_STAGING,
  ZONES,
  clampAgvRoute,
  interactionKey,
  type AgvPoint,
  type AgvRouteId,
  type AgvRouteOption,
  type ZoneId,
} from "./warehouseWorld";

export type WarehouseWave = 1 | 2 | 3;
export const WAVE_NAMES: Record<WarehouseWave, string> = {
  1: "Aquecimento",
  2: "Pico",
  3: "Black Friday",
};
export function waveForTime(time: number): WarehouseWave {
  if (time < 100) return 1;
  if (time < 200) return 2;
  return 3;
}
export function expeditionComboMultiplier(streak: number): number {
  if (streak <= 1) return 1;
  return Math.min(1 + 0.25 * (streak - 1), 2.5);
}

export interface SupplierTruckState {
  id: number;
  active: boolean;
  wave: WarehouseWave;
  timeLeft: number;
  totalTime: number;
  totalPallets: number;
  unloaded: number;
  cargoIds: number[];
  nextArriveIn: number;
}

export interface WarehouseOrder {
  id: number;
  product: ProductKind;
  quantity: number;
  fulfilled: number;
  timeLeft: number;
  total: number;
  vip: boolean;
  wave: WarehouseWave;
  value?: number;
  modal?: TransportModal;
}

export interface ShipmentUnit {
  orderId: number;
  cargoId: number;
  product: ProductKind;
  vip: boolean;
  value: number;
  basePoints: number;
  deadlineLeft: number;
}

export interface ModalShipment {
  id: number;
  modal: TransportModal;
  product: ProductKind;
  quantity: number;
  owner: number;
  units: ShipmentUnit[];
  cargoIds: number[];
  totalValue: number;
  tripCost: number;
  stagedBonusCoins: number;
  timeLeft: number;
  totalTime: number;
  delayed: boolean;
  delayExtra: number;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
}

export interface ModalDispatchStats {
  onTime: number;
  delayed: number;
  netCoins: number;
  penalties: number;
}

export interface TerminalDispatchEstimate {
  modal: TransportModal;
  trips: number;
  tripCost: number;
  totalCost: number;
  transitTime: number;
  worstCaseEta: number;
  delayRisk: number;
  delayExtra: number;
  capacity: number;
  stagedBonusTime: number;
  stagedBonusCoins: number;
  estimatedGrossCoins: number;
  estimatedNetCoins: number;
  status: "ok" | "risk" | "late";
}

export interface FlashObjective {
  id: number;
  kind: "ship_product" | "store_level2" | "unload_truck";
  title: string;
  product?: ProductKind;
  current: number;
  target: number;
  timeLeft: number;
  total: number;
  bonusScore: number;
  bonusCoins: number;
}

export interface AisleAgv {
  x: number;
  z: number;
  heading: number;
  waypoint: number;
  pauseT: number;
  stopped: boolean;
  active: boolean;
  lastHit: number[];
}

export interface AgvCargoTarget {
  cargoId: number;
  slotIdx: number;
  stagingSlotIdx?: number;
  dropPoint: AgvPoint;
}

export interface AGV {
  x: number;
  z: number;
  heading: number;
  waypoint: number;
  waiting: number;
  stopped: boolean;
  cargo: number[];
  owner: number;
  completed: number;
  mode: "idle" | "to_pickup" | "to_drop" | "returning";
  role: "store" | "stage";
  pickupCargoId: number;
  pickupPoint: AgvPoint | null;
  path: AgvPoint[];
  targets: AgvCargoTarget[];
}

export interface WarehouseRun {
  delivered: number;
  agvLevel: number;
  agvRoute: AgvRouteId;
  agvs: AGV[];
  agvSoundIn: number;
  wave: WarehouseWave;
  waveBannerT: number;
  expeditionCombo: number;
  maxExpeditionCombo: number;
  coopCount: number;
  coopActive: boolean;
  supplierTruck: SupplierTruckState;
  warehouseOrders: WarehouseOrder[];
  nextWarehouseOrderId: number;
  nextWarehouseOrderIn: number;
  flashObjective: FlashObjective | null;
  nextFlashId: number;
  nextFlashIn: number;
  aisleAgvs: AisleAgv[];
  selectedModal: TransportModal;
  activeShipments: ModalShipment[];
  nextShipmentId: number;
  modalStats: ModalDispatchStats;
  terminalUsers: boolean[];
}

const near = (ax: number, az: number, bx: number, bz: number, r: number) =>
  Math.hypot(ax - bx, az - bz) <= r;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function createAgvUnit(index: number, route: AgvRouteOption): AGV {
  const offsetX = index === 0 ? 0 : -1.6;
  return {
    x: route.pickup.x + offsetX,
    z: route.pickup.z,
    heading: Math.PI / 2,
    waypoint: 0,
    waiting: index === 0 ? 0.25 : 0.65,
    stopped: true,
    cargo: [],
    owner: 0,
    completed: 0,
    mode: "idle",
    role: index === 1 ? "stage" : "store",
    pickupCargoId: -1,
    pickupPoint: null,
    path: [],
    targets: [],
  };
}

export function orderCargoValue(order: Pick<WarehouseOrder, "vip" | "quantity" | "value">): number {
  if (typeof order.value === "number" && Number.isFinite(order.value)) return order.value;
  return order.vip ? 42 : order.quantity >= 2 ? 52 : 28;
}

export function createWarehouseRun(g: Game): WarehouseRun {
  const defaultRoute = AGV_ROUTE_OPTIONS[0];
  return {
    delivered: 0,
    agvLevel: 0,
    agvRoute: 0,
    agvs: [createAgvUnit(0, defaultRoute), createAgvUnit(1, defaultRoute)],
    agvSoundIn: 0,
    wave: 1,
    waveBannerT: 4.5,
    expeditionCombo: 0,
    maxExpeditionCombo: 0,
    coopCount: 0,
    coopActive: false,
    supplierTruck: {
      id: 0,
      active: false,
      wave: 1,
      timeLeft: 0,
      totalTime: 55,
      totalPallets: 0,
      unloaded: 0,
      cargoIds: [],
      nextArriveIn: 6,
    },
    warehouseOrders: [],
    nextWarehouseOrderId: 1,
    nextWarehouseOrderIn: 2.5,
    flashObjective: null,
    nextFlashId: 1,
    nextFlashIn: 11,
    aisleAgvs: AISLE_AGV_ROUTES.map((route, i) => ({
      x: route[0]?.x ?? 11,
      z: route[0]?.z ?? 16.5,
      heading: i === 0 ? Math.PI / 2 : 0,
      waypoint: 1,
      pauseT: 0,
      stopped: i > 0,
      active: i === 0,
      lastHit: g.players.map(() => -99),
    })),
    selectedModal: "rodoviario",
    activeShipments: [],
    nextShipmentId: 1,
    modalStats: { onTime: 0, delayed: 0, netCoins: 0, penalties: 0 },
    terminalUsers: g.players.map(() => false),
  };
}

export function selectWarehouseModal(g: Game, modal: TransportModal): boolean {
  if (!MODAL_ORDER.includes(modal)) return false;
  const d = g.logistics.delivery;
  if (d.selectedModal === modal) return false;
  d.selectedModal = modal;
  return true;
}

export function estimateTerminalDispatch(
  modal: TransportModal,
  quantity: number,
  deadlineLeft: number | null,
  estimatedGrossCoins: number,
  stagedAvailable = 0,
): TerminalDispatchEstimate {
  const spec = MODAL_SPECS[modal];
  const qty = Math.max(1, Math.floor(quantity));
  const trips = Math.max(1, Math.ceil(qty / spec.capacity));
  const totalCost = trips * spec.cost;
  const stagedUsed = Math.min(qty, Math.max(0, Math.floor(stagedAvailable)));
  const stagedBonusTime = stagedUsed > 0 ? 2 : 0;
  const stagedBonusCoins = stagedUsed * 2;
  const transitTime = Math.max(3, spec.transitTime - stagedBonusTime);
  const worstCaseEta = transitTime + spec.delayExtra;
  const status: TerminalDispatchEstimate["status"] =
    deadlineLeft === null
      ? "ok"
      : transitTime > deadlineLeft
        ? "late"
        : worstCaseEta > deadlineLeft
          ? "risk"
          : "ok";
  return {
    modal,
    trips,
    tripCost: spec.cost,
    totalCost,
    transitTime,
    worstCaseEta,
    delayRisk: spec.delayRisk,
    delayExtra: spec.delayExtra,
    capacity: spec.capacity,
    stagedBonusTime,
    stagedBonusCoins,
    estimatedGrossCoins,
    estimatedNetCoins: estimatedGrossCoins + stagedBonusCoins - totalCost,
    status,
  };
}

function completeFlashObjectiveLocal(g: Game) {
  const d = g.logistics.delivery;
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

export interface DispatchResult {
  ok: boolean;
  reason?: string;
  dispatched: number;
  trips: number;
  totalCost: number;
}

/** Expede cargas reais armazenadas a partir do Terminal de Distribuição. */
export function dispatchFromTerminal(
  g: Game,
  playerId: number,
  product: ProductKind,
  requestedQuantity: number,
  modal: TransportModal,
): DispatchResult {
  if (g.level.mode !== "warehouse") {
    return { ok: false, reason: "Terminal indisponível", dispatched: 0, trips: 0, totalCost: 0 };
  }
  if (!MODAL_ORDER.includes(modal)) {
    return { ok: false, reason: "Modal inválido", dispatched: 0, trips: 0, totalCost: 0 };
  }

  const s = g.logistics;
  const d = s.delivery;
  const spec = MODAL_SPECS[modal];
  const station = MODAL_STATIONS[modal];
  d.selectedModal = modal;

  // Prioriza paletes já preparados no embarque (AGV 2) e depois FEFO em Bloco/Porta-paletes.
  const stagedCandidates = s.cargo
    .filter(
      (c) => !c.holder && c.size === "palete" && c.product === product && c.status === "embarque",
    )
    .sort((a, b) => a.deadline - b.deadline || a.id - b.id);

  const storedCandidates = s.cargo
    .filter(
      (c) =>
        !c.holder &&
        c.size === "palete" &&
        c.product === product &&
        c.status === "armazenado" &&
        c.slot >= 0,
    )
    .sort((a, b) => a.deadline - b.deadline || a.id - b.id);

  const pool = [...stagedCandidates, ...storedCandidates];
  const qty = Math.min(Math.max(1, Math.floor(requestedQuantity)), pool.length);
  if (qty <= 0) {
    notice(
      g,
      `Sem estoque armazenado de ${PRODUCT_LABEL[product]}`,
      TERMINAL_POINT.x,
      TERMINAL_POINT.z,
      false,
    );
    return {
      ok: false,
      reason: `Sem estoque armazenado de ${PRODUCT_LABEL[product]}`,
      dispatched: 0,
      trips: 0,
      totalCost: 0,
    };
  }

  const chosen = pool.slice(0, qty);
  let stagedCount = 0;

  // Libera os paletes das vagas reais e posiciona na saída do terminal em trânsito.
  const chosenMeta: { cargo: LogisticsCargo; wasStaged: boolean }[] = [];
  for (const c of chosen) {
    const wasStaged = c.status === "embarque";
    if (wasStaged) stagedCount++;
    if (c.slot >= 0) {
      const slot = s.slots[c.slot];
      if (slot && slot.cargo === c.id) slot.cargo = -1;
      c.slot = -1;
    }
    c.holder = null;
    c.stagingSlot = -1;
    c.modal = modal;
    c.status = "em_transito";
    c.cooldown = 0;
    c.x = TERMINAL_STAGING.x;
    c.z = TERMINAL_STAGING.z;
    c.y = 0.35;
    chosenMeta.push({ cargo: c, wasStaged });
  }

  // Vincula cada unidade expedida aos pedidos ativos (VIP primeiro, menor prazo primeiro).
  const allUnits: { unit: ShipmentUnit; wasStaged: boolean }[] = [];
  for (const { cargo, wasStaged } of chosenMeta) {
    const matchingOrder = d.warehouseOrders
      .filter((o) => o.product === product && o.fulfilled < o.quantity)
      .sort((a, b) => (b.vip ? 1 : 0) - (a.vip ? 1 : 0) || a.timeLeft - b.timeLeft)[0];

    if (matchingOrder) {
      matchingOrder.fulfilled++;
      matchingOrder.modal = modal;
      const totalVal = orderCargoValue(matchingOrder);
      const unitVal = Math.max(1, Math.round(totalVal / Math.max(1, matchingOrder.quantity)));
      allUnits.push({
        wasStaged,
        unit: {
          orderId: matchingOrder.id,
          cargoId: cargo.id,
          product,
          vip: matchingOrder.vip,
          value: unitVal,
          basePoints: matchingOrder.vip ? 45 : 30,
          deadlineLeft: Math.max(0, matchingOrder.timeLeft),
        },
      });
      if (matchingOrder.fulfilled >= matchingOrder.quantity) {
        const idx = d.warehouseOrders.indexOf(matchingOrder);
        if (idx >= 0) d.warehouseOrders.splice(idx, 1);
      }
    } else {
      allUnits.push({
        wasStaged,
        unit: {
          orderId: -1,
          cargoId: cargo.id,
          product,
          vip: false,
          value: 22,
          basePoints: 20,
          deadlineLeft: 60,
        },
      });
    }
  }

  // Divide automaticamente em viagens de acordo com a capacidade do modal.
  const trips = Math.ceil(allUnits.length / spec.capacity);
  let delayedTrips = 0;
  for (let t = 0; t < trips; t++) {
    const slice = allUnits.slice(t * spec.capacity, (t + 1) * spec.capacity);
    const units = slice.map((e) => e.unit);
    const cargoIds = units.map((u) => u.cargoId);
    const stagedInTrip = slice.filter((e) => e.wasStaged).length;
    const stagedBonusTime = stagedInTrip > 0 ? 2 : 0;
    const stagedBonusCoins = stagedInTrip * 2;
    const delayed = g.rng() < spec.delayRisk;
    if (delayed) delayedTrips++;
    const delayExtra = delayed ? spec.delayExtra : 0;
    const totalTime = Math.max(3, spec.transitTime - stagedBonusTime) + delayExtra;
    const totalValue = units.reduce((sum, u) => sum + u.value, 0);

    d.activeShipments.push({
      id: d.nextShipmentId++,
      modal,
      product,
      quantity: units.length,
      owner: playerId,
      units,
      cargoIds,
      totalValue,
      tripCost: spec.cost,
      stagedBonusCoins,
      timeLeft: totalTime,
      totalTime,
      delayed,
      delayExtra,
      fromX: TERMINAL_STAGING.x,
      fromZ: TERMINAL_STAGING.z,
      toX: station.x,
      toZ: station.z,
    });
  }

  if (
    d.flashObjective &&
    d.flashObjective.kind === "ship_product" &&
    d.flashObjective.product === product
  ) {
    d.flashObjective.current += qty;
    completeFlashObjectiveLocal(g);
  }

  const totalCost = trips * spec.cost;
  const bonusTxt = stagedCount > 0 ? " · bônus AGV" : "";
  if (delayedTrips > 0) {
    notice(
      g,
      `${MODAL_LABEL[modal]}: ${qty}× ${PRODUCT_LABEL[product]} saiu com imprevisto (+${spec.delayExtra}s)${bonusTxt}`,
      TERMINAL_POINT.x,
      TERMINAL_POINT.z,
      false,
    );
  } else {
    notice(
      g,
      `Expedido: ${qty}× ${PRODUCT_LABEL[product]} via ${MODAL_LABEL[modal]} (${trips} viagem · ${totalCost}c)${bonusTxt}`,
      TERMINAL_POINT.x,
      TERMINAL_POINT.z,
      true,
    );
  }

  g.events.push({ type: "transport", modal });
  return { ok: true, dispatched: qty, trips, totalCost };
}

export function stepModalShipments(g: Game, dt: number) {
  const s = g.logistics;
  const d = s.delivery;
  const mult = g.level.logistics?.coinMultiplier ?? 1;

  for (let i = d.activeShipments.length - 1; i >= 0; i--) {
    const sh = d.activeShipments[i]!;
    for (const u of sh.units) u.deadlineLeft -= dt;
    sh.timeLeft -= dt;

    const progress = clamp(1 - Math.max(0, sh.timeLeft) / Math.max(0.01, sh.totalTime), 0, 1);
    const arcY = sh.modal === "aeroviario" ? 0.5 + Math.sin(progress * Math.PI) * 3.4 : 0.42;

    for (let idx = 0; idx < sh.cargoIds.length; idx++) {
      const c = s.cargo.find((x) => x.id === sh.cargoIds[idx]);
      if (!c) continue;
      const spread = (idx - (sh.cargoIds.length - 1) / 2) * 0.55;
      c.x = sh.fromX + (sh.toX - sh.fromX) * progress;
      c.z = sh.fromZ + (sh.toZ - sh.fromZ) * progress + spread;
      c.y = arcY;
    }

    if (sh.timeLeft > 0) continue;

    // Chegou à estação do modal: marca cargas como expedidas e liquida pontuação/coins.
    for (let idx = 0; idx < sh.cargoIds.length; idx++) {
      const c = s.cargo.find((x) => x.id === sh.cargoIds[idx]);
      if (!c) continue;
      const spread = (idx - (sh.cargoIds.length - 1) / 2) * 0.55;
      c.status = "expedido";
      c.x = sh.toX;
      c.z = sh.toZ + spread;
      c.y = 0.4;
    }

    let onTimeCount = 0;
    let delayedCount = 0;
    let totalPoints = 0;
    let totalGross = sh.stagedBonusCoins;

    for (const u of sh.units) {
      const onTime = u.deadlineLeft >= 0;
      s.expedited++;
      d.delivered++;
      g.logistics.delivered = true;
      g.stats.delivered++;
      g.extra.shipped++;

      if (onTime) {
        onTimeCount++;
        d.expeditionCombo++;
        d.maxExpeditionCombo = Math.max(d.maxExpeditionCombo, d.expeditionCombo);
        g.combo = Math.max(g.combo + 1, d.expeditionCombo);
        g.stats.maxCombo = Math.max(g.stats.maxCombo, g.combo);
        const comboMult = expeditionComboMultiplier(d.expeditionCombo);
        const pts = Math.round(u.basePoints * comboMult);
        const gross = Math.round(u.value * comboMult * mult);
        totalPoints += pts;
        totalGross += gross;
        d.modalStats.onTime++;
        if (u.deadlineLeft >= 8) g.extra.early++;
      } else {
        delayedCount++;
        d.expeditionCombo = 0;
        g.combo = 0;
        g.extra.missed++;
        d.modalStats.delayed++;
        d.modalStats.penalties++;
        // Atraso: −40% na pontuação do pedido e penalidade em coins (−8 normal, −12 VIP).
        const pts = Math.round(u.basePoints * 0.6);
        const coinPenalty = u.vip ? 12 : 8;
        const gross = Math.round(u.value * mult) - coinPenalty;
        totalPoints += pts;
        totalGross += gross;
      }
    }

    const netProfit = Math.round(totalGross - sh.tripCost);
    g.score = Math.max(0, g.score + totalPoints);
    g.extra.coins = Math.max(0, g.extra.coins + netProfit);
    d.modalStats.netCoins += netProfit;

    const worker = g.extra.workers[sh.owner];
    if (worker) {
      worker.delivered += sh.units.length;
      worker.earnedCoins = (worker.earnedCoins ?? 0) + Math.max(0, netProfit);
    }

    const station = MODAL_STATIONS[sh.modal];
    if (delayedCount === 0) {
      g.events.push({
        type: "deliver",
        product: sh.product,
        points: totalPoints,
        combo: Math.max(1, d.expeditionCombo),
        vip: sh.units.some((u) => u.vip),
      });
      notice(
        g,
        netProfit <= 4
          ? `${MODAL_LABEL[sh.modal]} caro! Lucro ${netProfit >= 0 ? `+${netProfit}` : netProfit} coins`
          : `Entrega ${MODAL_LABEL[sh.modal]} no prazo! +${netProfit} coins`,
        station.x,
        station.z,
        netProfit > 4,
      );
    } else {
      g.events.push({
        type: "wrong",
        reason: `Atraso no ${MODAL_LABEL[sh.modal]} (${delayedCount}× fora do prazo)`,
      });
      notice(
        g,
        `Atraso ${MODAL_LABEL[sh.modal]}! −40% pts · ${netProfit >= 0 ? `+${netProfit}` : netProfit} coins`,
        station.x,
        station.z,
        false,
      );
    }

    d.activeShipments.splice(i, 1);
  }
}

/** O nível do AGV vem da Oficina Kaizen e fica fixo durante o turno da fase 2. */
export function configureFleet(g: Game, level: number) {
  if (g.level.mode !== "warehouse") return;
  const clamped = Math.max(0, Math.min(3, Math.floor(Number.isFinite(level) ? level : 0)));
  const d = g.logistics.delivery;
  d.agvLevel = clamped;
  const route = AGV_ROUTE_OPTIONS[d.agvRoute] ?? AGV_ROUTE_OPTIONS[0];
  d.agvs = [createAgvUnit(0, route), createAgvUnit(1, route)];
}

export function pointZone(p: AgvPoint): ZoneId {
  if (p.x <= ZONES.recebimento.x1 + 0.8) return "recebimento";
  if (p.x <= ZONES.bloco.x1 + 0.8 && p.z <= ZONES.bloco.z1 + 0.8) return "bloco";
  if (p.z <= ZONES.portaPaletes.z1 + 0.8) return "portaPaletes";
  return "expedicao";
}

function nearestRackCorridorZ(z: number): number {
  if (z < 7) return 5.0;
  if (z < 11) return 9.0;
  return 13.0;
}

function pushPoint(pts: AgvPoint[], p: AgvPoint) {
  const last = pts[pts.length - 1];
  if (last && Math.hypot(last.x - p.x, last.z - p.z) < 0.05) return;
  pts.push({ x: p.x, z: p.z });
}

function appendOrtho(pts: AgvPoint[], from: AgvPoint, to: AgvPoint, horizontalFirst: boolean) {
  const cur = pts[pts.length - 1] ?? from;
  if (Math.abs(cur.x - to.x) > 0.05 && Math.abs(cur.z - to.z) > 0.05) {
    pushPoint(pts, horizontalFirst ? { x: to.x, z: cur.z } : { x: cur.x, z: to.z });
  }
  pushPoint(pts, to);
}

/** Constrói trajeto ortogonal de linha magnética dentro de ZONES seguindo a rota escolhida. */
export function buildMagneticPath(from: AgvPoint, to: AgvPoint, route: AgvRouteOption): AgvPoint[] {
  const pts: AgvPoint[] = [];
  const startZone = pointZone(from);
  const endZone = pointZone(to);
  const cur = () => pts[pts.length - 1] ?? from;

  if (startZone === endZone) {
    if (startZone === "recebimento") {
      appendOrtho(pts, from, to, false);
      return pts;
    }
    if (startZone === "bloco") {
      const safeZ = Math.max(8.6, route.trunkZ);
      if (Math.abs(from.x - to.x) > 0.1 && (from.z < 8.55 || to.z < 8.55)) {
        pushPoint(pts, { x: from.x, z: safeZ });
        pushPoint(pts, { x: to.x, z: safeZ });
      }
      appendOrtho(pts, cur(), to, true);
      return pts;
    }
    if (startZone === "portaPaletes") {
      const fromCorZ = nearestRackCorridorZ(from.z);
      const toCorZ = nearestRackCorridorZ(to.z);
      if (Math.abs(fromCorZ - toCorZ) > 0.5) {
        pushPoint(pts, { x: from.x, z: fromCorZ });
        pushPoint(pts, { x: route.rackSpineX, z: fromCorZ });
        pushPoint(pts, { x: route.rackSpineX, z: toCorZ });
      }
      appendOrtho(pts, cur(), to, false);
      return pts;
    }
    appendOrtho(pts, from, to, true);
    return pts;
  }

  const order: ZoneId[] = ["recebimento", "bloco", "portaPaletes", "expedicao"];
  const startIdx = order.indexOf(startZone);
  const endIdx = order.indexOf(endZone);
  const goingEast = endIdx > startIdx;

  // 1. Sair da zona atual até o tronco magnético da rota.
  const blocoExitX = ZONES.bloco.x1;
  const blocoEntryX = ZONES.bloco.x0 + 0.6;
  const rackEntryX = ZONES.portaPaletes.x0 + 0.5;
  if (startZone === "recebimento") {
    appendOrtho(pts, cur(), { x: route.pickup.x, z: route.trunkZ }, true);
  } else if (startZone === "bloco") {
    pushPoint(pts, { x: from.x, z: route.trunkZ });
    if (goingEast) {
      pushPoint(pts, { x: blocoExitX, z: route.trunkZ });
      pushPoint(pts, { x: blocoExitX, z: route.rackEntryZ });
    } else {
      pushPoint(pts, { x: blocoEntryX, z: route.trunkZ });
    }
  } else if (startZone === "portaPaletes") {
    const fromCorZ = nearestRackCorridorZ(from.z);
    pushPoint(pts, { x: from.x, z: fromCorZ });
    if (goingEast) {
      pushPoint(pts, { x: route.rackSpineX, z: fromCorZ });
      pushPoint(pts, { x: route.rackSpineX, z: route.rackEntryZ });
      pushPoint(pts, { x: route.expeditionDropX, z: route.rackEntryZ });
    } else {
      pushPoint(pts, { x: route.rackSpineX, z: fromCorZ });
      pushPoint(pts, { x: route.rackSpineX, z: route.rackEntryZ });
      pushPoint(pts, { x: rackEntryX, z: route.rackEntryZ });
    }
  } else {
    pushPoint(pts, { x: route.expeditionDropX, z: from.z });
    pushPoint(pts, { x: route.expeditionDropX, z: route.rackEntryZ });
    if (endIdx < 2) {
      pushPoint(pts, { x: rackEntryX, z: route.rackEntryZ });
    }
  }

  // 2. Atravessar zonas intermediárias ao longo da linha magnética.
  if (goingEast) {
    if (startIdx <= 0 && endIdx >= 2) {
      pushPoint(pts, { x: blocoExitX, z: route.trunkZ });
      pushPoint(pts, { x: blocoExitX, z: route.rackEntryZ });
    }
    if (startIdx <= 1 && endIdx >= 2) {
      pushPoint(pts, { x: rackEntryX, z: route.rackEntryZ });
    }
    if (startIdx <= 1 && endIdx >= 3) {
      pushPoint(pts, { x: route.expeditionDropX, z: route.rackEntryZ });
    }
  } else {
    if (startIdx >= 2 && endIdx <= 1) {
      pushPoint(pts, { x: blocoExitX, z: route.rackEntryZ });
      pushPoint(pts, { x: blocoExitX, z: route.trunkZ });
    }
    if (startIdx >= 2 && endIdx === 0) {
      pushPoint(pts, { x: route.pickup.x, z: route.trunkZ });
    }
  }

  // 3. Entrar na zona de destino até o ponto final.
  if (endZone === "recebimento") {
    appendOrtho(pts, cur(), { x: route.pickup.x, z: route.trunkZ }, true);
    appendOrtho(pts, cur(), to, true);
  } else if (endZone === "bloco") {
    pushPoint(pts, { x: to.x, z: route.trunkZ });
    pushPoint(pts, to);
  } else if (endZone === "portaPaletes") {
    const toCorZ = nearestRackCorridorZ(to.z);
    if (Math.abs(cur().z - toCorZ) > 0.4) {
      pushPoint(pts, { x: route.rackSpineX, z: cur().z });
      pushPoint(pts, { x: route.rackSpineX, z: toCorZ });
    }
    appendOrtho(pts, cur(), to, true);
  } else {
    pushPoint(pts, { x: route.expeditionDropX, z: to.z });
    pushPoint(pts, to);
  }

  return pts;
}

export function setAgvRoute(g: Game, routeId: AgvRouteId) {
  const d = g.logistics.delivery;
  const next = clampAgvRoute(routeId);
  d.agvRoute = next;
  const route = AGV_ROUTE_OPTIONS[next];
  const activeCount = AGV_COUNT[d.agvLevel] ?? 0;
  for (let i = 0; i < activeCount; i++) {
    const a = d.agvs[i];
    if (!a) continue;
    const pos = { x: a.x, z: a.z };
    if (a.mode === "to_pickup" && a.pickupPoint) {
      a.path = buildMagneticPath(pos, a.pickupPoint, route);
      a.waypoint = 0;
    } else if (a.mode === "to_drop" && a.targets[0]) {
      a.path = buildMagneticPath(pos, a.targets[0].dropPoint, route);
      a.waypoint = 0;
    } else if (a.mode === "returning" || a.mode === "idle") {
      const home = { x: route.pickup.x + (i === 0 ? 0 : -1.6), z: route.pickup.z };
      if (!near(a.x, a.z, home.x, home.z, 0.25)) {
        a.mode = "returning";
        a.path = buildMagneticPath(pos, home, route);
        a.waypoint = 0;
      }
    }
  }
}

export function cycleAgvRoute(g: Game, player: number): boolean {
  const d = g.logistics.delivery;
  if (d.agvLevel <= 0) {
    notice(g, "AGV bloqueado — adquira na Oficina Kaizen", AGV_CONTROL.x, AGV_CONTROL.z);
    return true;
  }
  const next = ((d.agvRoute + 1) % 3) as AgvRouteId;
  setAgvRoute(g, next);
  const route = AGV_ROUTE_OPTIONS[next];
  const wName = g.extra.workers[player]?.name ?? "Equipe";
  notice(
    g,
    `${wName}: AGV Rota ${next + 1} · ${route.name} (${route.riskLabel})`,
    AGV_CONTROL.x,
    AGV_CONTROL.z,
    true,
  );
  g.events.push({ type: "place" });
  return true;
}

function slotDropPoint(slot: StorageSlot): AgvPoint {
  if (slot.kind === "bloco") {
    return { x: slot.x, z: Math.max(8.6, slot.z + 1.2) };
  }
  return { x: slot.x, z: slot.z + 2.0 };
}

function findStorageSlotForAgv(
  s: LogisticsState,
  cargo: LogisticsCargo,
  preferredSector: "bloco" | "portaPaletes",
  reservedSlots: Set<number>,
): { slotIdx: number; slot: StorageSlot; dropPoint: AgvPoint } | null {
  const sectors: readonly ("bloco" | "portaPaletes")[] =
    preferredSector === "bloco" ? ["bloco", "portaPaletes"] : ["portaPaletes", "bloco"];
  for (const sector of sectors) {
    for (let i = 0; i < s.slots.length; i++) {
      if (reservedSlots.has(i)) continue;
      const slot = s.slots[i];
      if (!slot || slot.kind !== sector) continue;
      if (canStoreInSlot(s, slot, cargo, "jack", 0).ok) {
        return { slotIdx: i, slot, dropPoint: slotDropPoint(slot) };
      }
    }
  }
  return null;
}

function receivingPickupPoint(cargo: LogisticsCargo): AgvPoint {
  return {
    x: clamp(cargo.x, ZONES.recebimento.x0 + 0.5, ZONES.recebimento.x1 - 0.5),
    z: clamp(cargo.z, ZONES.recebimento.z0 + 0.5, ZONES.recebimento.z1 - 0.5),
  };
}

function reservedAgvIds(d: WarehouseRun, selfIdx: number) {
  const cargoIds = new Set<number>();
  const slotIndices = new Set<number>();
  const stagingSlots = new Set<number>();
  const activeCount = AGV_COUNT[d.agvLevel] ?? 0;
  for (let i = 0; i < activeCount; i++) {
    const a = d.agvs[i];
    if (!a) continue;
    for (const id of a.cargo) cargoIds.add(id);
    for (const t of a.targets) {
      cargoIds.add(t.cargoId);
      if (t.slotIdx >= 0) slotIndices.add(t.slotIdx);
      if (t.stagingSlotIdx !== undefined && t.stagingSlotIdx >= 0) {
        stagingSlots.add(t.stagingSlotIdx);
      }
    }
    if (i !== selfIdx && a.pickupCargoId >= 0) cargoIds.add(a.pickupCargoId);
  }
  return { cargoIds, slotIndices, stagingSlots };
}

function freeTerminalStagingSlot(s: LogisticsState, reservedStaging: Set<number>): number {
  const occupied = new Set<number>();
  for (const c of s.cargo) {
    if (c.status === "embarque" && !c.holder) {
      if (typeof c.stagingSlot === "number" && c.stagingSlot >= 0) {
        occupied.add(c.stagingSlot);
      } else {
        const idx = TERMINAL_STAGING.slots.findIndex((sl) => near(c.x, c.z, sl.x, sl.z, 0.6));
        if (idx >= 0) occupied.add(idx);
      }
    }
  }
  for (let i = 0; i < TERMINAL_STAGING.slots.length; i++) {
    if (!occupied.has(i) && !reservedStaging.has(i)) return i;
  }
  return -1;
}

function pickReceivingCargoForAgv(
  g: Game,
  route: AgvRouteOption,
  reservedCargo: Set<number>,
  reservedSlots: Set<number>,
): { cargo: LogisticsCargo; slotIdx: number; dropPoint: AgvPoint } | null {
  const s = g.logistics;
  const candidates = s.cargo
    .filter(
      (c) =>
        !c.holder &&
        !c.storedOnce &&
        c.status === "recebimento" &&
        c.size === "palete" &&
        c.cooldown <= 0 &&
        c.x <= ZONES.recebimento.x1 + 1.5 &&
        !reservedCargo.has(c.id),
    )
    .sort((a, b) => a.deadline - b.deadline || a.id - b.id);

  for (const c of candidates) {
    const found = findStorageSlotForAgv(s, c, route.preferredSector, reservedSlots);
    if (found) return { cargo: c, slotIdx: found.slotIdx, dropPoint: found.dropPoint };
  }
  return null;
}

/**
 * AGV 2 (Nível 3): coleta paletes armazenados (priorizando pedidos ativos e FEFO)
 * e leva ao ponto de embarque do Terminal (TERMINAL_STAGING, buffer de 4 vagas).
 */
function pickStagingCargoForAgv(
  g: Game,
  reservedCargo: Set<number>,
  reservedStaging: Set<number>,
): {
  cargo: LogisticsCargo;
  pickupPoint: AgvPoint;
  stagingSlotIdx: number;
  dropPoint: AgvPoint;
} | null {
  const s = g.logistics;
  const d = s.delivery;
  const stagingSlotIdx = freeTerminalStagingSlot(s, reservedStaging);
  if (stagingSlotIdx < 0) return null;

  // Conta quantos paletes de cada produto já estão no embarque ou a caminho.
  const stagedByProduct: Record<ProductKind, number> = { lanterna: 0, radio: 0, controle: 0 };
  let totalStaged = 0;
  for (const c of s.cargo) {
    if (c.status === "embarque" && !c.holder) {
      stagedByProduct[c.product]++;
      totalStaged++;
    }
  }
  for (const id of reservedCargo) {
    const c = s.cargo.find((x) => x.id === id);
    if (c && c.storedOnce && c.status !== "expedido") {
      stagedByProduct[c.product]++;
      totalStaged++;
    }
  }

  // Demanda pendente por produto nos pedidos ativos.
  const neededByProduct: Record<ProductKind, number> = { lanterna: 0, radio: 0, controle: 0 };
  for (const o of d.warehouseOrders) {
    const rem = Math.max(0, o.quantity - o.fulfilled);
    neededByProduct[o.product] += rem;
  }

  const anyOrderNeedsStaging = PRODUCTS.some(
    (prod) => neededByProduct[prod] > stagedByProduct[prod],
  );
  // Se nenhum pedido precisa de mais embarque e já há pelo menos 2 paletes prontos,
  // deixa o AGV 2 ajudar o AGV 1 a armazenar o recebimento.
  if (!anyOrderNeedsStaging && totalStaged >= 2) return null;

  const candidates: { cargo: LogisticsCargo; slot: StorageSlot; orderPriority: number }[] = [];
  for (const c of s.cargo) {
    if (
      c.holder ||
      !c.storedOnce ||
      c.status !== "armazenado" ||
      c.size !== "palete" ||
      c.slot < 0 ||
      c.cooldown > 0 ||
      reservedCargo.has(c.id)
    )
      continue;
    const slot = s.slots[c.slot];
    if (!slot) continue;
    if (!canWithdrawFromSlot(s, slot, "jack", 0).ok) continue;
    const needsThis = neededByProduct[c.product] > stagedByProduct[c.product];
    candidates.push({ cargo: c, slot, orderPriority: needsThis ? 0 : 1 });
  }

  candidates.sort(
    (a, b) =>
      a.orderPriority - b.orderPriority ||
      a.cargo.deadline - b.cargo.deadline ||
      a.cargo.id - b.cargo.id,
  );

  const chosen = candidates[0];
  if (!chosen) return null;
  if (anyOrderNeedsStaging && chosen.orderPriority > 0 && totalStaged >= 2) return null;

  const slotPos = TERMINAL_STAGING.slots[stagingSlotIdx] ?? TERMINAL_STAGING;
  return {
    cargo: chosen.cargo,
    pickupPoint: slotDropPoint(chosen.slot),
    stagingSlotIdx,
    dropPoint: { x: slotPos.x, z: slotPos.z },
  };
}

/** O carregamento é autônomo; perto do painel AGV_CONTROL o jogador alterna a rota. */
function loadAgv(g: Game, p: Player): boolean {
  if (near(p.pos.x, p.pos.z, AGV_CONTROL.x, AGV_CONTROL.z, 1.9)) {
    return cycleAgvRoute(g, p.id);
  }
  return false;
}

export function isNearTerminal(p: Player): boolean {
  return near(p.pos.x, p.pos.z, TERMINAL_POINT.x, TERMINAL_POINT.z, 2.2);
}

/** Context actions intercept only their objects; all existing controls remain available elsewhere. */
export function warehouseWorker(g: Game, p: Player, input: PlayerInput, _dt: number): boolean {
  const s = g.logistics;
  const d = s.delivery;
  const w = s.workers[p.id];
  if (!w || w.vehicle === "empilhadeira") return false;

  // Garante tamanho do vetor terminalUsers igual ao número de jogadores.
  while (d.terminalUsers.length <= p.id) d.terminalUsers.push(false);

  if (d.terminalUsers[p.id]) {
    p.vel.x = 0;
    p.vel.z = 0;
    p.moving = false;
    if (input.terminalDispatch) {
      dispatchFromTerminal(
        g,
        p.id,
        input.terminalDispatch.product,
        input.terminalDispatch.quantity,
        input.terminalDispatch.modal,
      );
    }
    if (input.terminalClose || input.interactPressed || input.contextPressed) {
      d.terminalUsers[p.id] = false;
    }
    return true;
  }

  // Permite expedição mesmo se o fechamento chegou quase junto ao comando de rede.
  if (input.terminalDispatch && isNearTerminal(p)) {
    dispatchFromTerminal(
      g,
      p.id,
      input.terminalDispatch.product,
      input.terminalDispatch.quantity,
      input.terminalDispatch.modal,
    );
    return true;
  }

  if (!(input.interactPressed || input.contextPressed)) return false;
  if (loadAgv(g, p)) return true;

  if (isNearTerminal(p)) {
    d.terminalUsers[p.id] = true;
    p.vel.x = 0;
    p.vel.z = 0;
    p.moving = false;
    g.events.push({ type: "place" });
    return true;
  }

  return false;
}

function attachCargoToAgv(s: LogisticsState, agvIndex: number, cargo: LogisticsCargo) {
  if (cargo.slot >= 0) {
    const slot = s.slots[cargo.slot];
    if (slot) slot.cargo = -1;
    cargo.slot = -1;
  }
  cargo.holder = { type: "agv", id: agvIndex };
  cargo.status = "carregado";
  cargo.cooldown = 0;
}

function commitAgvStore(
  g: Game,
  agvIndex: number,
  a: AGV,
  cargo: LogisticsCargo,
  slotIdx: number,
  slot: StorageSlot,
) {
  const s = g.logistics;
  cargo.holder = null;
  cargo.slot = slotIdx;
  slot.cargo = cargo.id;
  cargo.x = slot.x;
  cargo.z = slot.z;
  cargo.y = slot.kind === "bloco" ? 0.22 : 0.48;
  cargo.status = "armazenado";
  cargo.cooldown = 0;
  g.events.push({ type: "place" });

  const wasStored = cargo.storedOnce;
  const routeBit = 1 << agvIndex;
  if (!wasStored) {
    cargo.storedOnce = true;
    s.stored++;
  }
  if (!wasStored && ((cargo.agvCounted ?? 0) & routeBit) === 0) {
    cargo.agvCounted = (cargo.agvCounted ?? 0) | routeBit;
    const mult = g.level.logistics?.coinMultiplier ?? 1;
    const coins = Math.max(1, Math.round(8 * mult));
    g.stats.delivered++;
    g.score += 25;
    g.extra.coins += coins;
    const w = g.extra.workers[a.owner];
    if (w) w.delivered++;
    notice(g, `AGV: armazenado (${slot.label}) · +${coins} coins`, cargo.x, cargo.z, true);
    g.events.push({ type: "logistics", good: true });
  }
}

function commitAgvStage(g: Game, _agvIndex: number, cargo: LogisticsCargo, stagingSlotIdx: number) {
  const s = g.logistics;
  const freeIdx =
    stagingSlotIdx >= 0 &&
    stagingSlotIdx < TERMINAL_STAGING.slots.length &&
    !s.cargo.some(
      (c) => c.id !== cargo.id && c.status === "embarque" && c.stagingSlot === stagingSlotIdx,
    )
      ? stagingSlotIdx
      : freeTerminalStagingSlot(s, new Set());
  const chosenIdx = freeIdx >= 0 ? freeIdx : 0;
  const pos = TERMINAL_STAGING.slots[chosenIdx] ?? TERMINAL_STAGING;

  cargo.holder = null;
  cargo.slot = -1;
  cargo.stagingSlot = chosenIdx;
  cargo.status = "embarque";
  cargo.x = pos.x;
  cargo.z = pos.z;
  cargo.y = 0.22;
  cargo.cooldown = 0;
  g.events.push({ type: "place" });
  notice(
    g,
    `AGV 2: ${PRODUCT_LABEL[cargo.product]} pronto no embarque do Terminal`,
    pos.x,
    pos.z,
    true,
  );
}

function assignNextTask(g: Game, agvIndex: number, a: AGV, route: AgvRouteOption): boolean {
  const d = g.logistics.delivery;
  const { cargoIds, slotIndices, stagingSlots } = reservedAgvIds(d, agvIndex);

  if (agvIndex === 1) {
    const stageTask = pickStagingCargoForAgv(g, cargoIds, stagingSlots);
    if (stageTask) {
      a.role = "stage";
      a.mode = "to_pickup";
      a.pickupCargoId = stageTask.cargo.id;
      a.pickupPoint = stageTask.pickupPoint;
      a.path = buildMagneticPath({ x: a.x, z: a.z }, stageTask.pickupPoint, route);
      a.waypoint = 0;
      return true;
    }
  }

  const storeTask = pickReceivingCargoForAgv(g, route, cargoIds, slotIndices);
  if (storeTask) {
    const pt = receivingPickupPoint(storeTask.cargo);
    a.role = "store";
    a.mode = "to_pickup";
    a.pickupCargoId = storeTask.cargo.id;
    a.pickupPoint = pt;
    a.path = buildMagneticPath({ x: a.x, z: a.z }, pt, route);
    a.waypoint = 0;
    return true;
  }

  return false;
}

function stepAgvs(g: Game, dt: number) {
  const s = g.logistics;
  const d = s.delivery;
  const activeCount = AGV_COUNT[d.agvLevel] ?? 0;
  if (activeCount <= 0) return;

  const route = AGV_ROUTE_OPTIONS[d.agvRoute] ?? AGV_ROUTE_OPTIONS[0];
  const capacity = AGV_CAPACITIES[d.agvLevel] ?? 1;
  const speed = (AGV_SPEEDS[d.agvLevel] ?? 3.0) * route.speedMult;
  let moving = false;

  for (let i = 0; i < activeCount; i++) {
    const a = d.agvs[i];
    if (!a) continue;

    if (a.waiting > 0) {
      a.waiting = Math.max(0, a.waiting - dt);
      a.stopped = true;
    } else if (a.mode === "idle") {
      a.stopped = true;
      assignNextTask(g, i, a, route);
    }

    if (a.waiting <= 0 && a.mode !== "idle") {
      if (a.mode === "to_pickup") {
        const wanted = s.cargo.find((c) => c.id === a.pickupCargoId);
        const stillValid =
          wanted &&
          !wanted.holder &&
          wanted.cooldown <= 0 &&
          (a.role === "store"
            ? !wanted.storedOnce && wanted.status === "recebimento"
            : wanted.storedOnce && wanted.status === "armazenado" && wanted.slot >= 0);
        if (!stillValid) {
          a.pickupCargoId = -1;
          a.pickupPoint = null;
          if (a.cargo.length > 0 && a.targets[0]) {
            a.mode = "to_drop";
            a.path = buildMagneticPath({ x: a.x, z: a.z }, a.targets[0].dropPoint, route);
            a.waypoint = 0;
          } else {
            a.mode = "idle";
            a.path = [];
            assignNextTask(g, i, a, route);
          }
        }
      }

      const target = a.path[a.waypoint];
      if (!target) {
        if (a.mode === "to_pickup") {
          const wanted = s.cargo.find((c) => c.id === a.pickupCargoId);
          a.pickupCargoId = -1;
          a.pickupPoint = null;
          if (wanted && !wanted.holder) {
            if (a.role === "store" && !wanted.storedOnce) {
              const { slotIndices } = reservedAgvIds(d, i);
              const found = findStorageSlotForAgv(s, wanted, route.preferredSector, slotIndices);
              if (found) {
                attachCargoToAgv(s, i, wanted);
                a.cargo.push(wanted.id);
                a.targets.push({
                  cargoId: wanted.id,
                  slotIdx: found.slotIdx,
                  dropPoint: found.dropPoint,
                });
                g.events.push({ type: "pickup" });
              }
            } else if (a.role === "stage" && wanted.storedOnce && wanted.slot >= 0) {
              const slot = s.slots[wanted.slot];
              const { stagingSlots } = reservedAgvIds(d, i);
              const stagingSlotIdx = freeTerminalStagingSlot(s, stagingSlots);
              if (slot && stagingSlotIdx >= 0 && canWithdrawFromSlot(s, slot, "jack", 0).ok) {
                const pos = TERMINAL_STAGING.slots[stagingSlotIdx] ?? TERMINAL_STAGING;
                attachCargoToAgv(s, i, wanted);
                a.cargo.push(wanted.id);
                a.targets.push({
                  cargoId: wanted.id,
                  slotIdx: -1,
                  stagingSlotIdx,
                  dropPoint: { x: pos.x, z: pos.z },
                });
                g.events.push({ type: "pickup" });
              }
            }
          }

          let chainedPickup = false;
          if (a.cargo.length > 0 && a.cargo.length < capacity) {
            const { cargoIds, slotIndices, stagingSlots } = reservedAgvIds(d, i);
            if (a.role === "store") {
              const nextStore = pickReceivingCargoForAgv(g, route, cargoIds, slotIndices);
              if (nextStore) {
                const pt = receivingPickupPoint(nextStore.cargo);
                a.pickupCargoId = nextStore.cargo.id;
                a.pickupPoint = pt;
                a.path = buildMagneticPath({ x: a.x, z: a.z }, pt, route);
                a.waypoint = 0;
                a.waiting = 0.2;
                chainedPickup = true;
              }
            } else {
              const nextStage = pickStagingCargoForAgv(g, cargoIds, stagingSlots);
              if (
                nextStage &&
                near(a.x, a.z, nextStage.pickupPoint.x, nextStage.pickupPoint.z, 12)
              ) {
                a.pickupCargoId = nextStage.cargo.id;
                a.pickupPoint = nextStage.pickupPoint;
                a.path = buildMagneticPath({ x: a.x, z: a.z }, nextStage.pickupPoint, route);
                a.waypoint = 0;
                a.waiting = 0.2;
                chainedPickup = true;
              }
            }
          }

          if (!chainedPickup) {
            if (a.targets[0]) {
              a.mode = "to_drop";
              a.path = buildMagneticPath({ x: a.x, z: a.z }, a.targets[0].dropPoint, route);
              a.waypoint = 0;
              a.waiting = 0.3;
            } else {
              a.mode = "idle";
              a.waiting = 0.2;
            }
          }
        } else if (a.mode === "to_drop") {
          const currentTarget = a.targets[0];
          const cargo = currentTarget
            ? s.cargo.find((c) => c.id === currentTarget.cargoId)
            : undefined;
          let rerouted = false;
          if (currentTarget && cargo) {
            if (a.role === "store") {
              const slotIdx = currentTarget.slotIdx;
              let slot = s.slots[slotIdx];
              if (!slot || !canStoreInSlot(s, slot, cargo, "jack", 0).ok) {
                const { slotIndices } = reservedAgvIds(d, i);
                slotIndices.delete(slotIdx);
                const replacement = findStorageSlotForAgv(
                  s,
                  cargo,
                  route.preferredSector,
                  slotIndices,
                );
                if (replacement) {
                  currentTarget.slotIdx = replacement.slotIdx;
                  currentTarget.dropPoint = replacement.dropPoint;
                  a.path = buildMagneticPath({ x: a.x, z: a.z }, replacement.dropPoint, route);
                  a.waypoint = 0;
                  rerouted = true;
                } else {
                  slot = undefined;
                }
              }
              if (!rerouted && slot) {
                commitAgvStore(g, i, a, cargo, slotIdx, slot);
                a.completed++;
              } else if (!rerouted) {
                cargo.holder = null;
                cargo.status = "recebimento";
                cargo.x = a.x;
                cargo.z = a.z;
                cargo.y = 0.22;
                cargo.cooldown = 1;
              }
            } else {
              commitAgvStage(g, i, cargo, currentTarget.stagingSlotIdx ?? 0);
              a.completed++;
            }
          }

          if (!rerouted) {
            if (currentTarget) {
              a.targets.shift();
              a.cargo = a.cargo.filter((id) => id !== currentTarget.cargoId);
            }
            if (a.targets[0]) {
              a.path = buildMagneticPath({ x: a.x, z: a.z }, a.targets[0].dropPoint, route);
              a.waypoint = 0;
              a.waiting = 0.25;
            } else if (!assignNextTask(g, i, a, route)) {
              const home = { x: route.pickup.x + (i === 0 ? 0 : -1.6), z: route.pickup.z };
              a.mode = "returning";
              a.path = buildMagneticPath({ x: a.x, z: a.z }, home, route);
              a.waypoint = 0;
              a.waiting = 0.25;
            } else {
              a.waiting = 0.25;
            }
          }
        } else if (a.mode === "returning") {
          a.mode = "idle";
          a.path = [];
          a.waypoint = 0;
          a.stopped = true;
        }
      } else {
        const dx = target.x - a.x;
        const dz = target.z - a.z;
        const distance = Math.hypot(dx, dz);
        const advance = Math.min(distance, dt * speed);
        const nx = a.x + (dx / Math.max(distance, 0.001)) * advance;
        const nz = a.z + (dz / Math.max(distance, 0.001)) * advance;

        const blockedByPlayer = g.players.some(
          (p) => !s.workers[p.id]?.vehicle && near(nx, nz, p.pos.x, p.pos.z, 1.05),
        );
        const blockedByForklift = near(nx, nz, s.forklift.x, s.forklift.z, 1.25);
        const blockedByJack = s.jacks.some((j) => near(nx, nz, j.x, j.z, 0.95));
        const blockedByAisleAgv = d.aisleAgvs.some(
          (aa) => aa.active && near(nx, nz, aa.x, aa.z, 1.15),
        );
        const blockedByPeer = d.agvs.some(
          (other, j) => j < activeCount && j < i && near(nx, nz, other.x, other.z, 0.95),
        );

        a.stopped =
          blockedByPlayer ||
          blockedByForklift ||
          blockedByJack ||
          blockedByAisleAgv ||
          blockedByPeer;

        if (!a.stopped) {
          a.x = nx;
          a.z = nz;
          if (distance > 0.01) a.heading = Math.atan2(dx, dz);
          moving = true;
          if (distance <= advance + 0.001) {
            a.waypoint++;
          }
        }
      }
    }

    for (let j = 0; j < a.cargo.length; j++) {
      const c = s.cargo.find((c) => c.id === a.cargo[j]);
      if (c) {
        c.x = a.x;
        c.z = a.z;
        c.y = 0.45 + j * 0.65;
      }
    }
  }

  d.agvSoundIn -= dt;
  if (moving && d.agvSoundIn <= 0) {
    d.agvSoundIn = 1.6;
    g.events.push({ type: "agv" });
  }
}

export function stepWarehouseRun(g: Game, dt: number) {
  if (!g.training) {
    stepAgvs(g, dt);
    stepModalShipments(g, dt);
  }
}

export function warehouseHint(g: Game, p: Player, localControls = false): string | null {
  const s = g.logistics;
  const d = s.delivery;
  const keyIdx = localControls ? 0 : p.id;
  const key = interactionKey(keyIdx);
  if (d.terminalUsers[p.id]) {
    return "Terminal de Distribuição aberto · [1–4] modal · [Enter] expedir · [Esc] fechar";
  }
  if (near(p.pos.x, p.pos.z, TERMINAL_POINT.x, TERMINAL_POINT.z, 2.2)) {
    return `[${key}] Abrir Terminal de Distribuição`;
  }
  if (near(p.pos.x, p.pos.z, AGV_CONTROL.x, AGV_CONTROL.z, 2.0)) {
    if (d.agvLevel <= 0) return "Painel AGV · Faça 3★ na Fase 1 e adquira na Oficina Kaizen";
    const route = AGV_ROUTE_OPTIONS[d.agvRoute] ?? AGV_ROUTE_OPTIONS[0];
    return `[${key}] Trocar rota AGV · Atual: ${route.name} (${route.riskLabel})`;
  }
  return null;
}
