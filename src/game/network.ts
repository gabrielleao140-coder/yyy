import type { DataConnection, Peer, PeerJSOption } from "peerjs";
import {
  DOCK_PHASES,
  INPUT_BIT_CONTEXT_PRESSED,
  INPUT_BIT_DASH,
  INPUT_BIT_FORK_DOWN,
  INPUT_BIT_FORK_UP,
  INPUT_BIT_INTERACT,
  INPUT_BIT_INTERACT_PRESSED,
  INPUT_BIT_LOOK_RESET,
  INPUT_BIT_PICK,
  INPUT_BIT_SPRINT,
  INTERP_DELAY_S,
  IdDeduper,
  InterpolationBuffer,
  LIGHT_STATE_LIST,
  MACHINE_STATES,
  PLAYER_FLAG_DASHING,
  PLAYER_FLAG_MOVING,
  PLAYER_FLAG_ON_OIL,
  PLAYER_FLAG_STUNNED,
  PLAYER_FLAG_WORKING,
  clamp,
  decodeMessage,
  decodeModalCode,
  decodeVehicle,
  encodeModalCode,
  encodePacket,
  encodeVehicle,
  isNewerSeq,
  lerp,
  lerpAngle,
  parseNetSim,
  r2,
  r3,
  type FastConveyorTuple,
  type FastLogisticsWire,
  type FastPlayerTuple,
  type FastProjectileTuple,
  type FastSnapshotMsg,
  type InputMsg,
  type NetMessage,
  type SlowSnapshotMsg,
  type WireCargoDiff,
  type WireEventEntry,
  type WireItemTuple,
  type WireOilTuple,
  type WireOrderTuple,
  type WireTileTuple,
} from "./netcode";
import { movePlayer, tileAt, updateItemPositions, type Game, type Phase } from "./sim/game";
import { moveLogisticsPlayer, type LogisticsCargo } from "./sim/logistics";
import { clampAgvRoute } from "./sim/warehouseWorld";
import {
  EMPTY_INPUT,
  type Item,
  type Player,
  type PlayerInput,
  type ProductKind,
  type TerminalDispatchRequest,
  type TransportModal,
} from "./sim/types";
import { useUI } from "./store";

const CODE_PREFIX = "turno-caotico-";
const FAST_INTERVAL_S = 0.05; // 20 Hz
const INPUT_INTERVAL_S = 1 / 30; // 30 Hz
const PING_INTERVAL_MS = 2000;
const UNSTABLE_RTT_MS = 250;
const RECONCILE_SNAP_DIST = 0.75;

const PEER_OPTIONS: PeerJSOption = {
  config: {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" },
    ],
  },
};

const perfFlag =
  typeof window !== "undefined" && new URLSearchParams(window.location.search).get("perf") === "1";
const netSim =
  typeof window !== "undefined"
    ? parseNetSim(window.location.search)
    : { enabled: false, latencyMs: 0, lossPct: 0 };
const textEncoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

let peer: Peer | undefined;
let ctrlConn: DataConnection | undefined;
let fastConn: DataConnection | undefined;
let role: "host" | "guest" | undefined;
let generation = 0;

// Perf & ping telemetry
let txWindowBytes = 0;
let rxWindowBytes = 0;
let txBps = 0;
let rxBps = 0;
let rateWindowStart = 0;
let pingTimer: ReturnType<typeof setInterval> | undefined;
let pingSeq = 0;
let lastPingSentAt = 0;
let lastPongAt = 0;
let rttMs: number | null = null;
let unstableLink = false;

// Host input state from guest
let remoteInput: PlayerInput = { ...EMPTY_INPUT };
let remoteInputAt = 0;
let lastGuestInputSeq = 0;
let remoteTerminalClose = false;
let remoteTerminalDispatches: TerminalDispatchRequest[] = [];

// Shared active game tracker (reset on new run / restart)
let trackedGame: Game | undefined;

// Host broadcast state
let fastSendAccum = 0;
let fastSeq = 0;
let slowSeq = 0;
let nextEventId = 1;
let pendingEvents: WireEventEntry[] = [];
let hostStartMs = 0;

interface HostSlowCache {
  phase: Phase | undefined;
  countdownQ: number;
  score: number;
  combo: number;
  statsSig: string;
  doorSig: string;
  heldSig: string;
  tileSigs: string[];
  ordersSig: string;
  itemsSig: Map<number, string>;
  oilSig: string;
  coins: number;
  infractions: number;
  early: number;
  missed: number;
  shipped: number;
  lightsOff: number;
  blackoutQ: number;
  panelRepairQ: number;
  pressShakeQ: number;
  workerSigs: string[];
  zoneSigs: string[];
  dockSigs: string[];
  seenNoticeIds: Set<number>;
  logisticsSig: string;
  slotSigs: string[];
  cargoSigs: Map<number, string>;
  agvLevel: number;
  agvRoute: number;
  waveSig: string;
  stTruckSig: string;
  woSig: string;
  flSig: string;
  selectedModal: TransportModal | "";
  shipmentsSig: string;
  modalStatsSig: string;
  terminalUsersSig: string;
  kanbanSig: string;
}
let slowCache: HostSlowCache | undefined;

// Guest state
interface FastFrame {
  p: FastPlayerTuple[];
  fk?: [number, number, number];
  pr?: FastProjectileTuple[];
  cv?: FastConveyorTuple[];
  lg?: FastLogisticsWire;
}
interface PredictionEntry {
  seq: number;
  dt: number;
  input: PlayerInput;
}

const interpBuffer = new InterpolationBuffer<FastFrame>(INTERP_DELAY_S);
const eventDeduper = new IdDeduper(1024);
const noticeDeduper = new IdDeduper(256);
let pendingSlow: SlowSnapshotMsg[] = [];
let lastFastSeq = 0;
let lastReconciledFastSeq = 0;
let lastSlowSeq = 0;
let latestFastFrame: FastSnapshotMsg | undefined;
let hostClockOffsetS: number | null = null;

let guestInputSeq = 0;
let inputSendAccum = 0;
let latchedPick = false;
let latchedDash = false;
let latchedInteractPressed = false;
let latchedContextPressed = false;
let latchedLookReset = false;
let latchedModalSelect: TransportModal | undefined;
let guestYaw = 0;
let guestPitch = 0;
let prevGuestVehicle: string | null = null;
let prevGuestSprint = false;
let predictionHistory: PredictionEntry[] = [];
let smoothErrX = 0;
let smoothErrZ = 0;

function rollPerfWindow(now: number) {
  if (!rateWindowStart) {
    rateWindowStart = now;
    return;
  }
  const elapsed = (now - rateWindowStart) / 1000;
  if (elapsed >= 1) {
    txBps = Math.round(txWindowBytes / elapsed);
    rxBps = Math.round(rxWindowBytes / elapsed);
    txWindowBytes = 0;
    rxWindowBytes = 0;
    rateWindowStart = now;
  }
}

function measureBytes(payload: unknown): number {
  try {
    const text = JSON.stringify(payload);
    return textEncoder ? textEncoder.encode(text).length : text.length;
  } catch {
    return 0;
  }
}

function updateLinkHealth(nextRtt: number | null, unstable: boolean) {
  rttMs = nextRtt;
  unstableLink = unstable;
  const s = useUI.getState();
  if (s.onlineRtt !== nextRtt || s.onlineUnstable !== unstable) {
    useUI.setState({ onlineRtt: nextRtt, onlineUnstable: unstable });
  }
}

function stopPing() {
  if (pingTimer !== undefined) {
    clearInterval(pingTimer);
    pingTimer = undefined;
  }
  lastPingSentAt = 0;
  lastPongAt = 0;
  updateLinkHealth(null, false);
}

function startPing() {
  stopPing();
  lastPongAt = performance.now();
  const sendPing = () => {
    if (!ctrlConn?.open) return;
    const now = performance.now();
    if (lastPingSentAt > 0 && now - lastPongAt > 5000) {
      updateLinkHealth(rttMs, true);
    }
    lastPingSentAt = now;
    sendRaw(ctrlConn, encodePacket({ t: "ping", id: ++pingSeq, ts: now }), true);
  };
  sendPing();
  pingTimer = setInterval(sendPing, PING_INTERVAL_MS);
}

function sendRaw(conn: DataConnection | undefined, msg: NetMessage, reliable: boolean) {
  if (!conn?.open) return;
  if (perfFlag) {
    rollPerfWindow(performance.now());
    txWindowBytes += measureBytes(msg);
  }
  if (!netSim.enabled) {
    conn.send(msg);
    return;
  }
  const dropped = Math.random() * 100 < netSim.lossPct;
  if (!reliable && dropped) return;
  const jitter = netSim.latencyMs * 0.15 * (Math.random() * 2 - 1);
  const delay = Math.max(
    0,
    netSim.latencyMs + jitter + (reliable && dropped ? netSim.latencyMs * 2 : 0),
  );
  const ticket = generation;
  setTimeout(() => {
    if (ticket === generation && conn.open) conn.send(msg);
  }, delay);
}

function resetHostSync(game?: Game) {
  trackedGame = game;
  fastSendAccum = 0;
  fastSeq = 0;
  slowSeq = 0;
  nextEventId = 1;
  pendingEvents = [];
  remoteTerminalClose = false;
  remoteTerminalDispatches = [];
  hostStartMs = performance.now();
  slowCache = undefined;
}

function resetGuestSync(game?: Game) {
  trackedGame = game;
  interpBuffer.clear();
  eventDeduper.reset();
  noticeDeduper.reset();
  pendingSlow = [];
  lastFastSeq = 0;
  lastReconciledFastSeq = 0;
  lastSlowSeq = 0;
  latestFastFrame = undefined;
  hostClockOffsetS = null;
  guestInputSeq = 0;
  inputSendAccum = 0;
  latchedPick = false;
  latchedDash = false;
  latchedInteractPressed = false;
  latchedContextPressed = false;
  latchedLookReset = false;
  latchedModalSelect = undefined;
  guestYaw = 0;
  guestPitch = 0;
  prevGuestVehicle = null;
  prevGuestSprint = false;
  predictionHistory = [];
  smoothErrX = 0;
  smoothErrZ = 0;
}

export function getNetworkPerf() {
  if (perfFlag) rollPerfWindow(performance.now());
  return {
    active: Boolean(role || ctrlConn?.open),
    connected: Boolean(ctrlConn?.open),
    txBps,
    rxBps,
    rttMs,
    unstable: unstableLink,
  };
}

export function getGuestLook() {
  return { yaw: guestYaw, pitch: guestPitch };
}

const setStatus = (status: string, connected = false) =>
  useUI.setState({ onlineStatus: status, onlineConnected: connected });

export function disconnectRoom() {
  generation++;
  stopPing();
  ctrlConn?.close();
  fastConn?.close();
  peer?.destroy();
  peer = undefined;
  ctrlConn = undefined;
  fastConn = undefined;
  role = undefined;
  remoteInput = { ...EMPTY_INPUT };
  remoteInputAt = 0;
  lastGuestInputSeq = 0;
  remoteTerminalClose = false;
  remoteTerminalDispatches = [];
  resetHostSync(undefined);
  resetGuestSync(undefined);
  txWindowBytes = 0;
  rxWindowBytes = 0;
  txBps = 0;
  rxBps = 0;
  rateWindowStart = 0;
  useUI.setState({
    onlineRole: null,
    onlineCode: "",
    onlineConnected: false,
    onlineStatus: "",
    onlineRtt: null,
    onlineUnstable: false,
    onlineDisconnected: false,
    onlineRun: null,
    viewPlayer: 0,
  });
}

function handleMessage(msg: NetMessage, side: "host" | "guest") {
  switch (msg.t) {
    case "ping": {
      sendRaw(ctrlConn, encodePacket({ t: "pong", id: msg.id, ts: msg.ts }), true);
      break;
    }
    case "pong": {
      const now = performance.now();
      lastPongAt = now;
      const sample = Math.max(0, Math.round(now - msg.ts));
      const next = rttMs === null ? sample : Math.round(rttMs * 0.6 + sample * 0.4);
      updateLinkHealth(next, next > UNSTABLE_RTT_MS);
      break;
    }
    case "in": {
      if (side !== "host") break;
      if (lastGuestInputSeq > 0 && !isNewerSeq(msg.q, lastGuestInputSeq)) break;
      lastGuestInputSeq = msg.q;
      const fl = msg.fl;
      const decodedModal = decodeModalCode(msg.md);
      remoteInput = {
        moveX: clamp(msg.mx, -1, 1),
        moveZ: clamp(msg.mz, -1, 1),
        pick: remoteInput.pick || (fl & INPUT_BIT_PICK) !== 0,
        interact: (fl & INPUT_BIT_INTERACT) !== 0,
        interactPressed: remoteInput.interactPressed || (fl & INPUT_BIT_INTERACT_PRESSED) !== 0,
        dash: remoteInput.dash || (fl & INPUT_BIT_DASH) !== 0,
        sprint: (fl & INPUT_BIT_SPRINT) !== 0,
        lookX: clamp(msg.lx, -120, 120),
        lookY: clamp(msg.ly, -120, 120),
        lookReset: remoteInput.lookReset || (fl & INPUT_BIT_LOOK_RESET) !== 0,
        ...(typeof msg.y === "number" && Number.isFinite(msg.y) ? { yaw: msg.y } : {}),
        ...(typeof msg.pt === "number" && Number.isFinite(msg.pt)
          ? { pitch: clamp(msg.pt, -1.15, 1.15) }
          : {}),
        forkUp: (fl & INPUT_BIT_FORK_UP) !== 0,
        forkDown: (fl & INPUT_BIT_FORK_DOWN) !== 0,
        contextPressed: remoteInput.contextPressed || (fl & INPUT_BIT_CONTEXT_PRESSED) !== 0,
        ...(decodedModal || remoteInput.modalSelect
          ? { modalSelect: decodedModal ?? remoteInput.modalSelect }
          : {}),
      };
      remoteInputAt = performance.now();
      break;
    }
    case "f": {
      if (side !== "guest") break;
      if (lastFastSeq > 0 && !isNewerSeq(msg.q, lastFastSeq)) break;
      lastFastSeq = msg.q;
      latestFastFrame = msg;
      const localNowS = performance.now() / 1000;
      const measuredOffset = localNowS - msg.tm;
      if (hostClockOffsetS === null || Math.abs(measuredOffset - hostClockOffsetS) > 0.5) {
        hostClockOffsetS = measuredOffset;
      } else {
        hostClockOffsetS = lerp(hostClockOffsetS, measuredOffset, 0.15);
      }
      interpBuffer.push(msg.q, msg.tm, {
        p: msg.p,
        ...(msg.fk ? { fk: msg.fk } : {}),
        ...(msg.pr ? { pr: msg.pr } : {}),
        ...(msg.cv ? { cv: msg.cv } : {}),
        ...(msg.lg ? { lg: msg.lg } : {}),
      });
      break;
    }
    case "s": {
      if (side !== "guest") break;
      if (lastSlowSeq > 0 && !isNewerSeq(msg.q, lastSlowSeq)) break;
      lastSlowSeq = msg.q;
      pendingSlow.push(msg);
      break;
    }
    case "name":
    case "name-update": {
      useUI.getState().setPlayerName(side === "host" ? 1 : 0, msg.name);
      break;
    }
    case "start": {
      if (side !== "guest") break;
      resetGuestSync(undefined);
      useUI.getState().startFromHost(msg);
      break;
    }
    case "pause": {
      useUI.setState({ paused: msg.paused });
      break;
    }
    case "restart": {
      if (side === "host") useUI.getState().start();
      break;
    }
    case "menu": {
      resetHostSync(undefined);
      resetGuestSync(undefined);
      useUI.setState({
        screen: "menu",
        paused: false,
        tutorial: false,
        viewPlayer: 0,
        onlineDisconnected: false,
        onlineRun: null,
      });
      break;
    }
    case "term-close": {
      if (side !== "host") break;
      remoteTerminalClose = true;
      break;
    }
    case "term-dispatch": {
      if (side !== "host") break;
      remoteTerminalDispatches.push({
        product: msg.product,
        quantity: msg.quantity,
        modal: msg.modal,
      });
      break;
    }
  }
}

function onIncomingData(raw: unknown, side: "host" | "guest") {
  if (perfFlag) {
    rollPerfWindow(performance.now());
    rxWindowBytes += measureBytes(raw);
  }
  const msg = decodeMessage(raw);
  if (!msg) return;
  if (netSim.enabled) {
    const ticket = generation;
    const jitter = netSim.latencyMs * 0.1 * (Math.random() * 2 - 1);
    const delay = Math.max(0, netSim.latencyMs * 0.5 + jitter);
    if (delay > 0) {
      setTimeout(() => {
        if (ticket === generation) handleMessage(msg, side);
      }, delay);
      return;
    }
  }
  handleMessage(msg, side);
}

function bindCtrl(c: DataConnection, side: "host" | "guest") {
  const ticket = generation;
  ctrlConn = c;
  role = side;
  const timer = setTimeout(() => {
    if (ticket === generation && !c.open) {
      c.close();
      setStatus("Não foi possível conectar. Confira o código e tente novamente.");
    }
  }, 15000);

  c.on("open", () => {
    if (ticket !== generation) return;
    clearTimeout(timer);
    setStatus("Lumi e Beni conectados", true);
    sendRaw(
      c,
      encodePacket({
        t: "name",
        name: useUI.getState().progress.names[side === "host" ? 0 : 1] ?? "Jogador",
      }),
      true,
    );
    useUI.getState().setPlayers(2);
    startPing();
  });

  c.on("data", (raw) => {
    if (ticket === generation) onIncomingData(raw, side);
  });

  c.on("close", () => {
    if (ticket !== generation) return;
    clearTimeout(timer);
    stopPing();
    remoteInput = { ...EMPTY_INPUT };
    const inMatch = useUI.getState().screen !== "menu";
    useUI.setState({
      onlineConnected: false,
      onlineUnstable: false,
      onlineRtt: null,
      onlineDisconnected: inMatch,
      onlineStatus: "Conexão encerrada. Volte ao menu para jogar localmente.",
    });
  });

  c.on("error", () => {
    if (ticket === generation) setStatus("Falha na conexão da sala.");
  });
}

function bindFast(c: DataConnection, side: "host" | "guest") {
  const ticket = generation;
  fastConn = c;
  c.on("data", (raw) => {
    if (ticket === generation) onIncomingData(raw, side);
  });
  c.on("close", () => {
    if (ticket === generation && fastConn === c) fastConn = undefined;
  });
}

export async function openRoom(joinCode?: string) {
  disconnectRoom();
  const ticket = generation;
  setStatus(joinCode ? "Entrando na sala…" : "Criando sala…");
  try {
    const { default: PeerClass } = await import("peerjs");
    if (ticket !== generation) return;
    role = joinCode ? "guest" : "host";
    const code = joinCode
      ? joinCode.trim().toUpperCase()
      : Array.from(
          crypto.getRandomValues(new Uint8Array(5)),
          (n) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[n % 32],
        ).join("");
    if (!/^[A-Z2-9]{5}$/.test(code)) {
      setStatus("Digite um código de 5 caracteres.");
      return;
    }
    peer = joinCode ? new PeerClass(PEER_OPTIONS) : new PeerClass(CODE_PREFIX + code, PEER_OPTIONS);
    useUI.setState({ onlineRole: role, onlineCode: code, onlineDisconnected: false });
    peer.on("open", () => {
      if (ticket !== generation || !peer) return;
      if (joinCode) {
        bindCtrl(
          peer.connect(CODE_PREFIX + code, {
            reliable: true,
            serialization: "json",
            metadata: { ch: "ctrl" },
          }),
          "guest",
        );
        bindFast(
          peer.connect(CODE_PREFIX + code, {
            reliable: false,
            serialization: "json",
            metadata: { ch: "fast" },
          }),
          "guest",
        );
      } else {
        setStatus("Aguardando Beni entrar…");
      }
    });
    peer.on("connection", (c) => {
      if (ticket !== generation) {
        c.close();
        return;
      }
      const ch = (c.metadata as { ch?: string } | undefined)?.ch;
      if (ch === "fast") {
        if (fastConn || (ctrlConn && ctrlConn.peer !== c.peer)) {
          c.close();
          return;
        }
        bindFast(c, "host");
        return;
      }
      if (ctrlConn || (fastConn && fastConn.peer !== c.peer)) {
        c.close();
        return;
      }
      bindCtrl(c, "host");
    });
    peer.on("error", () => {
      if (ticket === generation)
        setStatus("Sala indisponível. Confira sua conexão e tente novamente.");
    });
  } catch {
    if (ticket === generation)
      setStatus("Não foi possível abrir a sala online. O modo local continua disponível.");
  }
}

export function sendRoom(type: string, data: Record<string, unknown> = {}) {
  if (!ctrlConn?.open) return;
  const payload = { t: type, ...data } as NetMessage;
  sendRaw(ctrlConn, payload, true);
}

export function sendTerminalClose(): boolean {
  if (role !== "guest" || !ctrlConn?.open) return false;
  sendRaw(ctrlConn, encodePacket({ t: "term-close" }), true);
  return true;
}

export function sendTerminalDispatch(
  product: ProductKind,
  quantity: number,
  modal: TransportModal,
): boolean {
  if (role !== "guest" || !ctrlConn?.open) return false;
  sendRaw(ctrlConn, encodePacket({ t: "term-dispatch", product, quantity, modal }), true);
  return true;
}

// ---------- host slow-snapshot diffing ----------

function initSlowCache(game: Game): HostSlowCache {
  return {
    phase: undefined,
    countdownQ: -1,
    score: -1,
    combo: -1,
    statsSig: "",
    doorSig: "",
    heldSig: "",
    tileSigs: game.tiles.map(() => "0:0:0:0:0:0"),
    ordersSig: "",
    itemsSig: new Map(),
    oilSig: "",
    coins: -1,
    infractions: -1,
    early: -1,
    missed: -1,
    shipped: -1,
    lightsOff: -1,
    blackoutQ: -1,
    panelRepairQ: -1,
    pressShakeQ: -1,
    workerSigs: game.extra.workers.map(() => ""),
    zoneSigs: game.extra.zones.map(() => "0:0:0"),
    dockSigs: game.extra.docks.map(() => "0:0:1:"),
    seenNoticeIds: new Set(),
    logisticsSig: "",
    slotSigs: game.logistics.slots.map(() => "-1"),
    cargoSigs: new Map(),
    agvLevel: game.logistics.delivery.agvLevel,
    agvRoute: -1,
    waveSig: "",
    stTruckSig: "",
    woSig: "",
    flSig: "",
    selectedModal: "",
    shipmentsSig: "",
    modalStatsSig: "",
    terminalUsersSig: "",
    kanbanSig: "",
  };
}

function buildSlowSnapshot(game: Game): SlowSnapshotMsg | null {
  if (!slowCache) slowCache = initSlowCache(game);
  const c = slowCache;
  const msg: SlowSnapshotMsg = { t: "s", q: slowSeq + 1 };
  let dirty = false;

  if (game.phase !== c.phase) {
    c.phase = game.phase;
    msg.ph = game.phase;
    dirty = true;
  }
  const cdQ = Math.ceil(game.countdown * 10) / 10;
  if (game.phase === "countdown" && cdQ !== c.countdownQ) {
    c.countdownQ = cdQ;
    msg.cd = cdQ;
    dirty = true;
  }
  if (game.score !== c.score) {
    c.score = game.score;
    msg.sc = game.score;
    dirty = true;
  }
  if (game.combo !== c.combo) {
    c.combo = game.combo;
    msg.cb = game.combo;
    dirty = true;
  }
  const dbp = game.stats.deliveredByProduct;
  const statsSig = `${game.stats.delivered}:${game.stats.expired}:${game.stats.wrong}:${game.stats.wasted}:${game.stats.maxCombo}:${dbp.lanterna}:${dbp.radio}:${dbp.controle}`;
  if (statsSig !== c.statsSig) {
    c.statsSig = statsSig;
    msg.st = { ...game.stats, deliveredByProduct: { ...dbp } };
    dirty = true;
  }
  const doorSig = `${game.door.open ? 1 : 0}:${Math.round(game.door.t * 4)}`;
  if (doorSig !== c.doorSig) {
    c.doorSig = doorSig;
    msg.dr = [game.door.open, r2(game.door.t)];
    dirty = true;
  }

  const heldIds = game.players.map((p) => p.held?.id ?? -1);
  const heldSig = heldIds.join(",");
  if (heldSig !== c.heldSig) {
    c.heldSig = heldSig;
    msg.hd = heldIds;
    dirty = true;
  }

  // Items diff (never send positions for held/tile/projectile items; floor items carry x,y,z)
  const changedItems: WireItemTuple[] = [];
  const removedItems: number[] = [];
  for (const [id, it] of game.items) {
    const fx = it.onFloor ? r3(it.pos.x) : 0;
    const fy = it.onFloor ? r3(it.pos.y) : 0;
    const fz = it.onFloor ? r3(it.pos.z) : 0;
    const sig = `${it.kind}:${it.onFloor ? 1 : 0}:${fx}:${fy}:${fz}:${it.product ?? ""}:${it.label ?? ""}:${it.owner ?? -1}`;
    if (c.itemsSig.get(id) !== sig) {
      c.itemsSig.set(id, sig);
      changedItems.push([
        id,
        it.kind,
        it.onFloor ? 1 : 0,
        fx,
        fy,
        fz,
        it.product ?? "",
        it.label ?? "",
        it.owner ?? -1,
      ]);
    }
  }
  for (const id of c.itemsSig.keys()) {
    if (!game.items.has(id)) {
      c.itemsSig.delete(id);
      removedItems.push(id);
    }
  }
  if (changedItems.length > 0) {
    msg.it = changedItems;
    dirty = true;
  }
  if (removedItems.length > 0) {
    msg.rmIt = removedItems;
    dirty = true;
  }

  // Changed tiles (never send static grid/kind/dir/color or conveyor slide here)
  const changedTiles: WireTileTuple[] = [];
  for (let i = 0; i < game.tiles.length; i++) {
    const t = game.tiles[i]!;
    const stateCode = Math.max(0, MACHINE_STATES.indexOf(t.state));
    const itemId = t.item?.id ?? 0;
    const item2Id = t.item2?.id ?? 0;
    const pQ = Math.round(t.progress * 10);
    const oQ = Math.round(t.overtime * 4);
    const uQ = Math.round(t.pulse * 10);
    const sig = `${stateCode}:${itemId}:${item2Id}:${pQ}:${oQ}:${uQ}`;
    if (c.tileSigs[i] !== sig) {
      c.tileSigs[i] = sig;
      changedTiles.push([
        i,
        stateCode,
        itemId,
        item2Id,
        r2(t.progress),
        r2(t.overtime),
        r2(t.pulse),
      ]);
    }
  }
  if (changedTiles.length > 0) {
    msg.ti = changedTiles;
    dirty = true;
  }

  // Orders diff
  const ordersSig = game.orders
    .map((o) => `${o.id}:${o.product}:${o.color}:${Math.round(o.timeLeft * 5)}:${o.vip ? 1 : 0}`)
    .join("|");
  if (ordersSig !== c.ordersSig) {
    c.ordersSig = ordersSig;
    msg.or = game.orders.map((o) => [
      o.id,
      o.product,
      o.color,
      r2(o.timeLeft),
      o.total,
      o.vip ? 1 : 0,
    ]);
    dirty = true;
  }

  // Oil spills diff
  const oilSig = game.oil
    .map(
      (o) =>
        `${o.x},${o.z},${Math.round(o.t * 2)},${o.cleaner ?? -1},${Math.round((o.cleanProgress ?? 0) * 20)}`,
    )
    .join("|");
  if (oilSig !== c.oilSig) {
    c.oilSig = oilSig;
    msg.oi = game.oil.map((o) => [o.x, o.z, r2(o.t), o.cleaner ?? -1, r2(o.cleanProgress ?? 0)]);
    dirty = true;
  }

  // Evolution slow diff
  const ex: NonNullable<SlowSnapshotMsg["ex"]> = {};
  let exDirty = false;
  const e = game.extra;
  if (e.coins !== c.coins) {
    c.coins = e.coins;
    ex.co = e.coins;
    exDirty = true;
  }
  if (e.infractions !== c.infractions) {
    c.infractions = e.infractions;
    ex.inf = e.infractions;
    exDirty = true;
  }
  if (e.early !== c.early) {
    c.early = e.early;
    ex.ea = e.early;
    exDirty = true;
  }
  if (e.missed !== c.missed) {
    c.missed = e.missed;
    ex.mi = e.missed;
    exDirty = true;
  }
  if (e.shipped !== c.shipped) {
    c.shipped = e.shipped;
    ex.sh = e.shipped;
    exDirty = true;
  }
  if (e.lightsOff !== c.lightsOff) {
    c.lightsOff = e.lightsOff;
    ex.lo = e.lightsOff;
    exDirty = true;
  }
  const boQ = Math.round(e.blackout * 5);
  if (boQ !== c.blackoutQ) {
    c.blackoutQ = boQ;
    ex.bo = r2(e.blackout);
    exDirty = true;
  }
  const prQ = Math.round(e.panelRepair * 10);
  if (prQ !== c.panelRepairQ) {
    c.panelRepairQ = prQ;
    ex.pr = r2(e.panelRepair);
    exDirty = true;
  }
  const psQ = Math.round(e.pressShake * 10);
  if (psQ !== c.pressShakeQ) {
    c.pressShakeQ = psQ;
    ex.ps = r2(e.pressShake);
    exDirty = true;
  }

  const wkDiff: NonNullable<typeof ex.wk> = [];
  for (let i = 0; i < e.workers.length; i++) {
    const w = e.workers[i]!;
    const slowFlag = w.slowUntil > game.time ? 1 : 0;
    const sig = `${w.delivered}:${w.infractions}:${w.equipment.luvas}:${w.equipment.mascara}:${w.equipment.botas}:${slowFlag}`;
    if (c.workerSigs[i] !== sig) {
      c.workerSigs[i] = sig;
      wkDiff.push([
        i,
        w.delivered,
        w.infractions,
        w.equipment.luvas,
        w.equipment.mascara,
        w.equipment.botas,
        slowFlag ? r2(w.slowUntil) : 0,
      ]);
    }
  }
  if (wkDiff.length > 0) {
    ex.wk = wkDiff;
    exDirty = true;
  }

  const znDiff: NonNullable<typeof ex.zn> = [];
  for (let i = 0; i < e.zones.length; i++) {
    const z = e.zones[i]!;
    const stCode = Math.max(0, LIGHT_STATE_LIST.indexOf(z.state));
    const repQ = Math.round(z.repair * 10);
    const sig = `${z.strikes}:${stCode}:${repQ}`;
    if (c.zoneSigs[i] !== sig) {
      c.zoneSigs[i] = sig;
      znDiff.push([i, z.strikes, stCode, r2(z.repair)]);
    }
  }
  if (znDiff.length > 0) {
    ex.zn = znDiff;
    exDirty = true;
  }

  const dkDiff: NonNullable<typeof ex.dk> = [];
  for (let i = 0; i < e.docks.length; i++) {
    const d = e.docks[i]!;
    const phCode = Math.max(0, DOCK_PHASES.indexOf(d.phase));
    const leftQ = Math.round(d.left * 10);
    const cargoIds = d.cargo.map((dc) => dc.item.id);
    const sig = `${phCode}:${leftQ}:${d.active ? 1 : 0}:${cargoIds.join(",")}`;
    if (c.dockSigs[i] !== sig) {
      c.dockSigs[i] = sig;
      dkDiff.push([i, phCode, r2(d.left), d.active ? 1 : 0, cargoIds]);
    }
  }
  if (dkDiff.length > 0) {
    ex.dk = dkDiff;
    exDirty = true;
  }

  const newNotices: NonNullable<typeof ex.nt> = [];
  for (const n of e.notices) {
    if (!c.seenNoticeIds.has(n.id)) {
      c.seenNoticeIds.add(n.id);
      newNotices.push({ id: n.id, text: n.text, x: r2(n.x), z: r2(n.z), good: n.good });
    }
  }
  if (newNotices.length > 0) {
    ex.nt = newNotices;
    exDirty = true;
  }
  const kb = e.kanban;
  const kbSig = `${kb.wip}:${kb.paused ? 1 : 0}:${kb.starving ? 1 : 0}:${kb.needed ?? ""}`;
  if (kbSig !== c.kanbanSig) {
    c.kanbanSig = kbSig;
    ex.kb = [kb.wip, kb.paused ? 1 : 0, kb.starving ? 1 : 0, kb.needed ?? ""];
    exDirty = true;
  }
  if (exDirty) {
    msg.ex = ex;
    dirty = true;
  }

  // Logistics slow diff (only in logistics modes)
  if (game.level.mode && game.level.mode !== "production") {
    const s = game.logistics;
    const lg: NonNullable<SlowSnapshotMsg["lg"]> = {};
    let lgDirty = false;
    const lSig = `${s.stored}:${s.expedited}:${s.distributed}:${s.delivered ? 1 : 0}`;
    if (lSig !== c.logisticsSig) {
      c.logisticsSig = lSig;
      lg.sd = s.stored;
      lg.ex = s.expedited;
      lg.ds = s.distributed;
      lg.dl = s.delivered;
      lgDirty = true;
    }
    const slDiff: [number, number][] = [];
    for (let i = 0; i < s.slots.length; i++) {
      const slotCargo = s.slots[i]!.cargo;
      const sig = String(slotCargo);
      if (c.slotSigs[i] !== sig) {
        c.slotSigs[i] = sig;
        slDiff.push([i, slotCargo]);
      }
    }
    if (slDiff.length > 0) {
      lg.sl = slDiff;
      lgDirty = true;
    }

    const activeCargoIds = new Set<number>();
    const cgDiff: WireCargoDiff[] = [];
    for (const cg of s.cargo) {
      activeCargoIds.add(cg.id);
      const hSig = cg.holder ? `${cg.holder.type}:${cg.holder.id}` : "null";
      const posStatic =
        cg.holder || cg.status === "em_transito" ? "" : `${r2(cg.x)},${r2(cg.y)},${r2(cg.z)}`;
      const sig = `${cg.modal}:${cg.product}:${cg.size}:${cg.status}:${hSig}:${cg.slot}:${cg.stagingSlot ?? -1}:${cg.storedOnce ? 1 : 0}:${posStatic}`;
      if (c.cargoSigs.get(cg.id) !== sig) {
        c.cargoSigs.set(cg.id, sig);
        cgDiff.push({
          id: cg.id,
          modal: cg.modal,
          product: cg.product,
          size: cg.size,
          status: cg.status,
          holder: cg.holder ? { ...cg.holder } : null,
          slot: cg.slot,
          ...(cg.stagingSlot !== undefined ? { stagingSlot: cg.stagingSlot } : {}),
          storedOnce: cg.storedOnce,
          x: r3(cg.x),
          y: r3(cg.y),
          z: r3(cg.z),
          deadline: r2(cg.deadline),
        });
      }
    }
    const rmCargo: number[] = [];
    for (const id of c.cargoSigs.keys()) {
      if (!activeCargoIds.has(id)) {
        c.cargoSigs.delete(id);
        rmCargo.push(id);
      }
    }
    if (cgDiff.length > 0) {
      lg.cg = cgDiff;
      lgDirty = true;
    }
    if (rmCargo.length > 0) {
      lg.rmCg = rmCargo;
      lgDirty = true;
    }

    const d = s.delivery;
    if (d.agvLevel !== c.agvLevel) {
      c.agvLevel = d.agvLevel;
      lg.ag = d.agvLevel;
      lgDirty = true;
    }
    if (d.agvRoute !== c.agvRoute) {
      c.agvRoute = d.agvRoute;
      lg.ar = d.agvRoute;
      lgDirty = true;
    }

    const waveSig = `${d.wave}:${d.waveBannerT > 0 ? 1 : 0}:${d.expeditionCombo}:${d.maxExpeditionCombo}:${d.coopCount}:${d.coopActive ? 1 : 0}`;
    if (waveSig !== c.waveSig) {
      c.waveSig = waveSig;
      lg.wv = d.wave;
      lg.wb = r2(d.waveBannerT);
      lg.ec = d.expeditionCombo;
      lg.mc = d.maxExpeditionCombo;
      lg.cc = d.coopCount;
      lg.ca = d.coopActive;
      lgDirty = true;
    }

    const st = d.supplierTruck;
    const stTruckSig = `${st.id}:${st.active ? 1 : 0}:${st.wave}:${Math.round(st.timeLeft)}:${st.unloaded}:${Math.round(st.nextArriveIn)}`;
    if (stTruckSig !== c.stTruckSig) {
      c.stTruckSig = stTruckSig;
      lg.stTruck = { ...st, cargoIds: [...st.cargoIds] };
      lgDirty = true;
    }

    const woSig = d.warehouseOrders
      .map((o) => `${o.id}:${o.fulfilled}:${Math.round(o.timeLeft * 2)}:${o.vip ? 1 : 0}`)
      .join("|");
    if (woSig !== c.woSig) {
      c.woSig = woSig;
      lg.wo = d.warehouseOrders.map((o) => ({ ...o, timeLeft: r2(o.timeLeft) }));
      lgDirty = true;
    }

    const fl = d.flashObjective;
    const flSig = fl ? `${fl.id}:${fl.current}:${Math.round(fl.timeLeft * 2)}` : "null";
    if (flSig !== c.flSig) {
      c.flSig = flSig;
      lg.fl = fl ? { ...fl, timeLeft: r2(fl.timeLeft) } : null;
      lgDirty = true;
    }

    if (d.selectedModal !== c.selectedModal) {
      c.selectedModal = d.selectedModal;
      lg.sm = d.selectedModal;
      lgDirty = true;
    }

    const shipmentsSig = d.activeShipments
      .map(
        (sh) =>
          `${sh.id}:${sh.modal}:${sh.product}:${sh.quantity}:${Math.round(sh.timeLeft * 2)}:${sh.delayed ? 1 : 0}`,
      )
      .join("|");
    if (shipmentsSig !== c.shipmentsSig) {
      c.shipmentsSig = shipmentsSig;
      lg.sh = d.activeShipments.map((sh) => ({
        id: sh.id,
        modal: sh.modal,
        product: sh.product,
        quantity: sh.quantity,
        owner: sh.owner,
        totalValue: sh.totalValue,
        tripCost: sh.tripCost,
        stagedBonusCoins: sh.stagedBonusCoins,
        timeLeft: r2(sh.timeLeft),
        totalTime: r2(sh.totalTime),
        delayed: sh.delayed,
        delayExtra: sh.delayExtra,
        minDeadline: r2(
          sh.units.reduce((min, u) => Math.min(min, u.deadlineLeft), Number.POSITIVE_INFINITY),
        ),
        fromX: r2(sh.fromX),
        fromZ: r2(sh.fromZ),
        toX: r2(sh.toX),
        toZ: r2(sh.toZ),
      }));
      lgDirty = true;
    }

    const mst = d.modalStats;
    const modalStatsSig = `${mst.onTime}:${mst.delayed}:${mst.netCoins}:${mst.penalties}`;
    if (modalStatsSig !== c.modalStatsSig) {
      c.modalStatsSig = modalStatsSig;
      lg.mst = { ...mst };
      lgDirty = true;
    }

    const tuSig = d.terminalUsers.map((v) => (v ? "1" : "0")).join(",");
    if (tuSig !== c.terminalUsersSig) {
      c.terminalUsersSig = tuSig;
      lg.tu = [...d.terminalUsers];
      lgDirty = true;
    }

    if (lgDirty) {
      msg.lg = lg;
      dirty = true;
    }
  }

  if (pendingEvents.length > 0) {
    msg.ev = pendingEvents;
    pendingEvents = [];
    dirty = true;
  }

  if (!dirty) return null;
  slowSeq++;
  msg.q = slowSeq;
  return msg;
}

function buildFastSnapshot(game: Game): FastSnapshotMsg {
  const players: FastPlayerTuple[] = game.players.map((p) => {
    const flags =
      (p.moving ? PLAYER_FLAG_MOVING : 0) |
      (p.working ? PLAYER_FLAG_WORKING : 0) |
      (p.onOil ? PLAYER_FLAG_ON_OIL : 0) |
      (p.dashT > 0 ? PLAYER_FLAG_DASHING : 0) |
      (p.stunT > 0 ? PLAYER_FLAG_STUNNED : 0);
    return [
      p.id,
      r3(p.pos.x),
      r3(p.pos.z),
      r3(p.vel.x),
      r3(p.vel.z),
      r3(p.facing.x),
      r3(p.facing.z),
      flags,
      p.target,
      p.cleaning ? [r3(p.cleaning.x), r3(p.cleaning.z), r3(p.cleaning.progress)] : 0,
    ];
  });

  const msg: FastSnapshotMsg = {
    t: "f",
    q: ++fastSeq,
    tm: r3((performance.now() - hostStartMs) / 1000),
    ack: lastGuestInputSeq,
    p: players,
  };

  if (!game.level.mode || game.level.mode === "production") {
    msg.fk = [r3(game.forklift.x), r3(game.forklift.z), r3(game.forklift.heading)];
    if (game.projectiles.length > 0) {
      msg.pr = game.projectiles.map((pr) => [
        pr.item.id,
        r3(pr.x),
        r3(pr.z),
        r3(pr.vx),
        r3(pr.vz),
        r3(pr.dist),
        pr.owner,
      ]);
    }
    const cv: FastConveyorTuple[] = [];
    for (let i = 0; i < game.tiles.length; i++) {
      const t = game.tiles[i]!;
      if (t.kind === "conveyor" && t.item) {
        cv.push([i, t.item.id, r3(t.slide)]);
      }
    }
    if (cv.length > 0) msg.cv = cv;
  } else {
    const s = game.logistics;
    const f = s.forklift;
    const movingCargo: [number, number, number, number][] = [];
    for (const cg of s.cargo) {
      if (cg.holder || cg.status === "em_transito") {
        movingCargo.push([cg.id, r3(cg.x), r3(cg.y), r3(cg.z)]);
      }
    }
    msg.lg = {
      f: [r3(f.x), r3(f.z), r3(f.heading), r3(f.speed), r3(f.forkHeight), f.driver, f.cargo],
      j: s.jacks.map((j) => [r3(j.x), r3(j.z), r3(j.heading), j.owner, j.cargo]),
      w: s.workers.map((w) => [
        r3(w.yaw),
        r3(w.pitch),
        encodeVehicle(w.vehicle),
        w.jack,
        w.carrying,
        Math.round(clamp(w.stamina, 0, 1) * 100),
        w.sprinting ? 1 : 0,
      ]),
      ...(s.delivery.agvLevel > 0
        ? {
            a: s.delivery.agvs.map((a) => [
              r3(a.x),
              r3(a.z),
              r3(a.heading),
              a.stopped ? 1 : 0,
              [...a.cargo],
            ]),
          }
        : {}),
      ...(game.level.mode === "warehouse"
        ? {
            aa: s.delivery.aisleAgvs.map((a) => [
              r3(a.x),
              r3(a.z),
              r3(a.heading),
              a.stopped ? 1 : 0,
              a.active ? 1 : 0,
            ]),
          }
        : {}),
      ...(movingCargo.length > 0 ? { c: movingCargo } : {}),
    };
  }
  return msg;
}

// ---------- guest apply slow & fast ----------

function ensureItem(game: Game, tuple: WireItemTuple): Item {
  const [id, kind, onFloorInt, x, y, z, product, label, owner] = tuple;
  const existing = game.items.get(id);
  if (existing) {
    existing.kind = kind;
    existing.onFloor = onFloorInt === 1;
    if (existing.onFloor) {
      existing.pos.x = x;
      existing.pos.y = y;
      existing.pos.z = z;
    }
    if (product) existing.product = product;
    else delete existing.product;
    if (label) existing.label = label;
    else if (kind === "caixa") existing.label = null;
    else delete existing.label;
    if (owner >= 0) existing.owner = owner;
    else delete existing.owner;
    return existing;
  }
  const created: Item = {
    id,
    kind,
    pos: { x, y, z },
    onFloor: onFloorInt === 1,
    ...(product ? { product } : {}),
    ...(label ? { label } : kind === "caixa" ? { label: null } : {}),
    ...(owner >= 0 ? { owner } : {}),
  };
  game.items.set(id, created);
  return created;
}

function applySlowSnapshot(game: Game, msg: SlowSnapshotMsg) {
  if (msg.ph !== undefined) game.phase = msg.ph;
  if (msg.cd !== undefined) game.countdown = msg.cd;
  if (msg.sc !== undefined) game.score = msg.sc;
  if (msg.cb !== undefined) game.combo = msg.cb;
  if (msg.st)
    game.stats = {
      ...msg.st,
      deliveredByProduct: {
        ...(msg.st.deliveredByProduct ?? { lanterna: 0, radio: 0, controle: 0 }),
      },
    };
  if (msg.dr) {
    game.door.open = msg.dr[0];
    game.door.t = msg.dr[1];
  }

  let itemsChanged = false;
  if (msg.it) {
    for (const tuple of msg.it) ensureItem(game, tuple);
    itemsChanged = true;
  }
  if (msg.rmIt) {
    for (const id of msg.rmIt) game.items.delete(id);
    itemsChanged = true;
  }

  if (msg.hd) {
    for (let i = 0; i < game.players.length; i++) {
      const p = game.players[i]!;
      const id = msg.hd[i] ?? -1;
      p.held = id > 0 ? (game.items.get(id) ?? null) : null;
    }
  }

  if (msg.ti) {
    for (const [idx, stateCode, itemId, item2Id, progress, overtime, pulse] of msg.ti) {
      const t = game.tiles[idx];
      if (!t) continue;
      t.state = MACHINE_STATES[stateCode] ?? "idle";
      t.item = itemId > 0 ? (game.items.get(itemId) ?? null) : null;
      t.item2 = item2Id > 0 ? (game.items.get(item2Id) ?? null) : null;
      t.progress = progress;
      t.overtime = overtime;
      t.pulse = pulse;
    }
  }

  if (msg.or) {
    game.orders = msg.or.map(([id, product, color, timeLeft, total, vip]) => ({
      id,
      product,
      color,
      timeLeft,
      total,
      vip: vip === 1,
    }));
  }

  if (msg.oi) {
    game.oil = msg.oi.map(([x, z, t, cleaner, cleanProgress]) => ({
      x,
      z,
      t,
      ...(cleaner >= 0 ? { cleaner, cleanProgress } : {}),
    }));
  }

  if (msg.ex) {
    const ex = msg.ex;
    const e = game.extra;
    if (ex.co !== undefined) e.coins = ex.co;
    if (ex.inf !== undefined) e.infractions = ex.inf;
    if (ex.ea !== undefined) e.early = ex.ea;
    if (ex.mi !== undefined) e.missed = ex.mi;
    if (ex.sh !== undefined) e.shipped = ex.sh;
    if (ex.lo !== undefined) e.lightsOff = ex.lo;
    if (ex.bo !== undefined) e.blackout = ex.bo;
    if (ex.pr !== undefined) e.panelRepair = ex.pr;
    if (ex.ps !== undefined) e.pressShake = ex.ps;
    if (ex.wk) {
      for (const [idx, delivered, infractions, luvas, mascara, botas, slowUntil] of ex.wk) {
        const w = e.workers[idx];
        if (!w) continue;
        w.delivered = delivered;
        w.infractions = infractions;
        w.equipment.luvas = luvas;
        w.equipment.mascara = mascara;
        w.equipment.botas = botas;
        w.slowUntil = slowUntil > 0 ? slowUntil : 0;
      }
    }
    if (ex.zn) {
      for (const [idx, strikes, stCode, repair] of ex.zn) {
        const z = e.zones[idx];
        if (!z) continue;
        z.strikes = strikes;
        z.state = LIGHT_STATE_LIST[stCode] ?? "acesa";
        z.repair = repair;
      }
    }
    if (ex.dk) {
      for (const [idx, phCode, left, active, cargoIds] of ex.dk) {
        const d = e.docks[idx];
        if (!d) continue;
        d.phase = DOCK_PHASES[phCode] ?? "ready";
        d.left = left;
        d.active = active === 1;
        d.cargo = cargoIds
          .map((itemId) => {
            const it = game.items.get(itemId);
            return it ? { item: it, player: it.owner ?? 0, remaining: left, orderId: 0 } : null;
          })
          .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
      }
    }
    if (ex.nt) {
      for (const n of ex.nt) {
        if (!noticeDeduper.accept(n.id)) continue;
        e.notices.push({ id: n.id, text: n.text, x: n.x, z: n.z, t: 2, good: n.good });
        if (e.notices.length > 3) e.notices.shift();
      }
    }
    if (ex.kb) {
      e.kanban = {
        wip: ex.kb[0],
        paused: ex.kb[1] === 1,
        starving: ex.kb[2] === 1,
        needed: ex.kb[3] || null,
      };
    }
  }

  if (msg.lg) {
    const l = msg.lg;
    const s = game.logistics;
    if (l.sd !== undefined) s.stored = l.sd;
    if (l.ex !== undefined) s.expedited = l.ex;
    if (l.ds !== undefined) s.distributed = l.ds;
    if (l.dl !== undefined) s.delivered = l.dl;
    if (l.sl) {
      for (const [idx, cargoId] of l.sl) {
        const slot = s.slots[idx];
        if (slot) slot.cargo = cargoId;
      }
    }
    if (l.cg) {
      for (const cg of l.cg) {
        let existing = s.cargo.find((x) => x.id === cg.id);
        if (!existing) {
          existing = {
            id: cg.id,
            x: cg.x,
            y: cg.y,
            z: cg.z,
            modal: cg.modal,
            product: cg.product ?? "lanterna",
            size: cg.size,
            status: cg.status,
            holder: cg.holder,
            slot: cg.slot,
            stagingSlot: cg.stagingSlot ?? -1,
            storedOnce: cg.storedOnce,
            cooldown: 0,
            deadline: cg.deadline,
          };
          s.cargo.push(existing);
          s.totalSpawned = Math.max(s.totalSpawned, s.cargo.length);
        } else {
          existing.modal = cg.modal;
          if (cg.product) existing.product = cg.product;
          existing.size = cg.size;
          existing.status = cg.status;
          existing.holder = cg.holder;
          existing.slot = cg.slot;
          if (cg.stagingSlot !== undefined) existing.stagingSlot = cg.stagingSlot;
          existing.storedOnce = cg.storedOnce;
          existing.deadline = cg.deadline;
          if (!cg.holder && cg.status !== "em_transito") {
            existing.x = cg.x;
            existing.y = cg.y;
            existing.z = cg.z;
          }
        }
      }
    }
    if (l.rmCg && l.rmCg.length > 0) {
      const rmSet = new Set(l.rmCg);
      s.cargo = s.cargo.filter((c) => !rmSet.has(c.id));
    }
    if (l.ag !== undefined) s.delivery.agvLevel = l.ag;
    if (l.ar !== undefined) s.delivery.agvRoute = clampAgvRoute(l.ar);
    if (l.wv !== undefined) s.delivery.wave = l.wv;
    if (l.wb !== undefined) s.delivery.waveBannerT = l.wb;
    if (l.ec !== undefined) s.delivery.expeditionCombo = l.ec;
    if (l.mc !== undefined) s.delivery.maxExpeditionCombo = l.mc;
    if (l.cc !== undefined) s.delivery.coopCount = l.cc;
    if (l.ca !== undefined) s.delivery.coopActive = l.ca;
    if (l.stTruck !== undefined) s.delivery.supplierTruck = l.stTruck;
    if (l.wo !== undefined) s.delivery.warehouseOrders = l.wo;
    if (l.fl !== undefined) s.delivery.flashObjective = l.fl;
    if (l.sm !== undefined) s.delivery.selectedModal = l.sm;
    if (l.sh !== undefined) {
      s.delivery.activeShipments = l.sh.map((sh) => ({
        id: sh.id,
        modal: sh.modal,
        product: sh.product,
        quantity: sh.quantity,
        owner: sh.owner,
        units: Array.from({ length: Math.max(1, sh.quantity) }, (_, idx) => ({
          orderId: idx,
          cargoId: -1,
          product: sh.product,
          vip: false,
          value: Math.round(sh.totalValue / Math.max(1, sh.quantity)),
          basePoints: 30,
          deadlineLeft: sh.minDeadline,
        })),
        cargoIds: [],
        totalValue: sh.totalValue,
        tripCost: sh.tripCost,
        stagedBonusCoins: sh.stagedBonusCoins,
        timeLeft: sh.timeLeft,
        totalTime: sh.totalTime,
        delayed: sh.delayed,
        delayExtra: sh.delayExtra,
        fromX: sh.fromX,
        fromZ: sh.fromZ,
        toX: sh.toX,
        toZ: sh.toZ,
      }));
    }
    if (l.mst !== undefined) s.delivery.modalStats = { ...l.mst };
    if (l.tu !== undefined) s.delivery.terminalUsers = [...l.tu];
  }

  if (msg.ev) {
    for (const entry of msg.ev) {
      if (eventDeduper.accept(entry.id)) {
        game.events.push(entry.e);
      }
    }
  }

  if (itemsChanged) game.itemsVersion++;
}

function interpolateFast(a: FastFrame, b: FastFrame, alpha: number): FastFrame {
  const players: FastPlayerTuple[] = b.p.map((bp, i) => {
    const ap = a.p[i] ?? bp;
    const fx = lerp(ap[5], bp[5], alpha);
    const fz = lerp(ap[6], bp[6], alpha);
    const fl = Math.hypot(fx, fz) || 1;
    return [
      bp[0],
      lerp(ap[1], bp[1], alpha),
      lerp(ap[2], bp[2], alpha),
      lerp(ap[3], bp[3], alpha),
      lerp(ap[4], bp[4], alpha),
      fx / fl,
      fz / fl,
      bp[7],
      bp[8],
      bp[9] && ap[9] ? [bp[9][0], bp[9][1], lerp(ap[9][2], bp[9][2], alpha)] : bp[9],
    ];
  });

  const out: FastFrame = { p: players };

  if (b.fk) {
    const af = a.fk ?? b.fk;
    out.fk = [
      lerp(af[0], b.fk[0], alpha),
      lerp(af[1], b.fk[1], alpha),
      lerpAngle(af[2], b.fk[2], alpha),
    ];
  }

  if (b.pr) {
    out.pr = b.pr.map((bp) => {
      const ap = a.pr?.find((p) => p[0] === bp[0]);
      if (!ap) return bp;
      return [
        bp[0],
        lerp(ap[1], bp[1], alpha),
        lerp(ap[2], bp[2], alpha),
        bp[3],
        bp[4],
        lerp(ap[5], bp[5], alpha),
        bp[6],
      ];
    });
  }

  if (b.cv) {
    out.cv = b.cv.map((bc) => {
      const ac = a.cv?.find((c) => c[0] === bc[0] && c[1] === bc[1]);
      if (!ac || bc[2] < ac[2]) return bc;
      return [bc[0], bc[1], lerp(ac[2], bc[2], alpha)];
    });
  }

  if (b.lg) {
    const bl = b.lg;
    const al = a.lg ?? bl;
    const outLg: FastLogisticsWire = {
      f: [
        lerp(al.f[0], bl.f[0], alpha),
        lerp(al.f[1], bl.f[1], alpha),
        lerpAngle(al.f[2], bl.f[2], alpha),
        lerp(al.f[3], bl.f[3], alpha),
        lerp(al.f[4], bl.f[4], alpha),
        bl.f[5],
        bl.f[6],
      ],
      j: bl.j.map((bj, i) => {
        const aj = al.j[i] ?? bj;
        return [
          lerp(aj[0], bj[0], alpha),
          lerp(aj[1], bj[1], alpha),
          lerpAngle(aj[2], bj[2], alpha),
          bj[3],
          bj[4],
        ];
      }),
      w: bl.w.map((bw, i) => {
        const aw = al.w[i] ?? bw;
        return [
          lerpAngle(aw[0], bw[0], alpha),
          lerp(aw[1], bw[1], alpha),
          bw[2],
          bw[3],
          bw[4],
          lerp(aw[5] ?? 100, bw[5] ?? 100, alpha),
          bw[6] ?? 0,
        ];
      }),
    };
    if (bl.a) {
      outLg.a = bl.a.map((ba, i) => {
        const aa = al.a?.[i] ?? ba;
        return [
          lerp(aa[0], ba[0], alpha),
          lerp(aa[1], ba[1], alpha),
          lerpAngle(aa[2], ba[2], alpha),
          ba[3],
          ba[4],
        ];
      });
    }
    if (bl.aa) {
      outLg.aa = bl.aa.map((ba, i) => {
        const aa = al.aa?.[i] ?? ba;
        return [
          lerp(aa[0], ba[0], alpha),
          lerp(aa[1], ba[1], alpha),
          lerpAngle(aa[2], ba[2], alpha),
          ba[3],
          ba[4],
        ];
      });
    }
    if (bl.c) {
      outLg.c = bl.c.map((bc) => {
        const ac = al.c?.find((c) => c[0] === bc[0]);
        return ac
          ? [bc[0], lerp(ac[1], bc[1], alpha), lerp(ac[2], bc[2], alpha), lerp(ac[3], bc[3], alpha)]
          : bc;
      });
    }
    out.lg = outLg;
  }

  return out;
}

function reconcileGuestPlayer(game: Game, guestPlayer: Player, auth: FastPlayerTuple, ack: number) {
  predictionHistory = predictionHistory.filter((entry) => entry.seq > ack);

  // Scratch copy starting from host authoritative state
  const scratch: Player = {
    id: guestPlayer.id,
    pos: { x: auth[1], z: auth[2] },
    vel: { x: auth[3], z: auth[4] },
    facing: { x: auth[5], z: auth[6] },
    held: guestPlayer.held,
    dashT: (auth[7] & PLAYER_FLAG_DASHING) !== 0 ? 0.1 : 0,
    dashCd: 0,
    stunT: (auth[7] & PLAYER_FLAG_STUNNED) !== 0 ? 0.1 : 0,
    onOil: (auth[7] & PLAYER_FLAG_ON_OIL) !== 0,
    working: (auth[7] & PLAYER_FLAG_WORKING) !== 0,
    target: auth[8],
    moving: (auth[7] & PLAYER_FLAG_MOVING) !== 0,
    cleaning: guestPlayer.cleaning ?? null,
  };

  const worker = game.logistics.workers[1];
  const scratchWorker = worker ? { ...worker } : undefined;
  const production = !game.level.mode || game.level.mode === "production";

  for (const entry of predictionHistory) {
    if (production) {
      movePlayer(game, scratch, entry.input, entry.dt, game.phase === "playing");
    } else if (scratchWorker) {
      moveLogisticsPlayer(game, scratch, scratchWorker, entry.input, entry.dt);
    }
  }

  const errX = scratch.pos.x - guestPlayer.pos.x;
  const errZ = scratch.pos.z - guestPlayer.pos.z;
  const errDist = Math.hypot(errX, errZ);
  if (errDist > RECONCILE_SNAP_DIST) {
    guestPlayer.pos.x = scratch.pos.x;
    guestPlayer.pos.z = scratch.pos.z;
    guestPlayer.vel.x = scratch.vel.x;
    guestPlayer.vel.z = scratch.vel.z;
    smoothErrX = 0;
    smoothErrZ = 0;
  } else if (errDist > 0.004) {
    smoothErrX = errX;
    smoothErrZ = errZ;
  }
}

function applyInterpolatedFast(game: Game, frame: FastFrame, latest: FastSnapshotMsg | undefined) {
  const production = !game.level.mode || game.level.mode === "production";
  for (let i = 0; i < frame.p.length; i++) {
    const tp = frame.p[i]!;
    const latestTp = latest?.p[i] ?? tp;
    const p = game.players[tp[0]];
    if (!p) continue;
    const isPredictedGuest =
      i === 1 && !game.logistics.workers[1]?.vehicle && !(latestTp[9] || p.cleaning);

    if (!isPredictedGuest) {
      p.pos.x = tp[1];
      p.pos.z = tp[2];
      p.vel.x = tp[3];
      p.vel.z = tp[4];
      p.facing.x = tp[5];
      p.facing.z = tp[6];
    }

    const flags = latestTp[7];
    p.moving = isPredictedGuest ? p.moving : (flags & PLAYER_FLAG_MOVING) !== 0;
    p.working = (flags & PLAYER_FLAG_WORKING) !== 0;
    p.onOil = (flags & PLAYER_FLAG_ON_OIL) !== 0;
    p.dashT = (flags & PLAYER_FLAG_DASHING) !== 0 ? 0.1 : 0;
    p.stunT = (flags & PLAYER_FLAG_STUNNED) !== 0 ? 0.1 : 0;
    if (!isPredictedGuest) p.target = latestTp[8];

    const cl = latestTp[9];
    p.cleaning = cl ? { x: cl[0], z: cl[1], startX: cl[0], startZ: cl[1], progress: cl[2] } : null;
  }

  if (production && frame.fk) {
    game.forklift.x = frame.fk[0];
    game.forklift.z = frame.fk[1];
    game.forklift.heading = frame.fk[2];
  }

  if (production) {
    const projTuples = frame.pr ?? [];
    game.projectiles = projTuples
      .map((pr) => {
        const it = game.items.get(pr[0]);
        if (!it) return null;
        return {
          item: it,
          x: pr[1],
          z: pr[2],
          vx: pr[3],
          vz: pr[4],
          dist: pr[5],
          owner: pr[6],
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (frame.cv) {
      for (const [tileIdx, itemId, slide] of frame.cv) {
        const t = game.tiles[tileIdx];
        if (t && t.item?.id === itemId) t.slide = slide;
      }
    }
  } else if (frame.lg) {
    const s = game.logistics;
    const fl = frame.lg;
    const latestLg = latest?.lg ?? fl;
    s.forklift.x = fl.f[0];
    s.forklift.z = fl.f[1];
    s.forklift.heading = fl.f[2];
    s.forklift.speed = fl.f[3];
    s.forklift.forkHeight = fl.f[4];
    s.forklift.driver = latestLg.f[5];
    s.forklift.cargo = latestLg.f[6];

    for (let i = 0; i < fl.j.length; i++) {
      const bj = fl.j[i]!;
      const lj = latestLg.j[i] ?? bj;
      const j = s.jacks[i];
      if (!j) continue;
      j.x = bj[0];
      j.z = bj[1];
      j.heading = bj[2];
      j.owner = lj[3];
      j.cargo = lj[4];
    }

    for (let i = 0; i < fl.w.length; i++) {
      const bw = fl.w[i]!;
      const lw = latestLg.w[i] ?? bw;
      const w = s.workers[i];
      if (!w) continue;
      const guestPredictedOnFoot =
        i === 1 && decodeVehicle(lw[2]) === null && !s.delivery.terminalUsers[1];
      if (!(i === 1 && !s.delivery.terminalUsers[1])) {
        w.yaw = bw[0];
        w.pitch = bw[1];
      }
      w.vehicle = decodeVehicle(lw[2]);
      w.jack = lw[3];
      w.carrying = lw[4];
      const authStamina = clamp((lw[5] ?? 100) / 100, 0, 1);
      const interpStamina = clamp((bw[5] ?? 100) / 100, 0, 1);
      const authSprinting = (lw[6] ?? 0) === 1;
      if (!guestPredictedOnFoot) {
        w.stamina = interpStamina;
        w.sprinting = authSprinting;
      } else if ((game.players[1]?.stunT ?? 0) > 0 || Math.abs(w.stamina - authStamina) > 0.08) {
        w.stamina = authStamina;
        w.sprinting = authSprinting;
      }
    }

    if (fl.a) {
      for (let i = 0; i < fl.a.length; i++) {
        const ba = fl.a[i]!;
        const la = latestLg.a?.[i] ?? ba;
        const agv = s.delivery.agvs[i];
        if (!agv) continue;
        agv.x = ba[0];
        agv.z = ba[1];
        agv.heading = ba[2];
        agv.stopped = la[3] === 1;
        agv.cargo = la[4];
      }
    }

    if (fl.aa) {
      for (let i = 0; i < fl.aa.length; i++) {
        const ba = fl.aa[i]!;
        const la = latestLg.aa?.[i] ?? ba;
        const agv = s.delivery.aisleAgvs[i];
        if (!agv) continue;
        agv.x = ba[0];
        agv.z = ba[1];
        agv.heading = ba[2];
        agv.stopped = la[3] === 1;
        agv.active = la[4] === 1;
      }
    }

    if (fl.c) {
      const byId = new Map<number, LogisticsCargo>();
      for (const c of s.cargo) byId.set(c.id, c);
      for (const [id, x, y, z] of fl.c) {
        const c = byId.get(id);
        if (c) {
          c.x = x;
          c.y = y;
          c.z = z;
        }
      }
    }
  }
}

function stepGuestFrame(game: Game, inputs: PlayerInput[], dt: number) {
  if (trackedGame !== game) resetGuestSync(game);

  // 1. Apply reliable slow snapshots
  if (pendingSlow.length > 0) {
    const queue = pendingSlow;
    pendingSlow = [];
    for (const sm of queue) applySlowSnapshot(game, sm);
  }

  // Keep local timers (door ease, notice TTL, clock visual) smooth on guest
  if (game.phase === "playing") {
    game.time += dt;
    game.logistics.delivery.waveBannerT = Math.max(0, game.logistics.delivery.waveBannerT - dt);
    for (const sh of game.logistics.delivery.activeShipments) {
      sh.timeLeft = Math.max(0, sh.timeLeft - dt);
    }
  }
  const doorTarget = game.door.open ? 1 : 0;
  game.door.amount += (doorTarget - game.door.amount) * (1 - Math.exp(-10 * dt));
  for (const n of game.extra.notices) n.t -= dt;
  game.extra.notices = game.extra.notices.filter((n) => n.t > 0);
  if (game.extra.pressShake > 0) game.extra.pressShake = Math.max(0, game.extra.pressShake - dt);

  // 2. Read local input + integrate local warehouse look immediately
  const localInp = inputs[0] ?? EMPTY_INPUT;
  if (localInp.terminalClose) sendTerminalClose();
  if (localInp.terminalDispatch) {
    sendTerminalDispatch(
      localInp.terminalDispatch.product,
      localInp.terminalDispatch.quantity,
      localInp.terminalDispatch.modal,
    );
  }
  const guestPlayer = game.players[1];
  const guestWorker = game.logistics.workers[1];
  const guestInTerminal = Boolean(game.logistics.delivery.terminalUsers[1]);
  const curVehicle = guestWorker?.vehicle ?? null;
  if (prevGuestVehicle !== null && curVehicle === null && guestWorker) {
    guestYaw = guestWorker.yaw;
    guestPitch = guestWorker.pitch;
  } else if (prevGuestVehicle === null && curVehicle !== null) {
    guestYaw = 0;
    guestPitch = 0;
  }
  prevGuestVehicle = curVehicle;

  const isWarehouseOnFoot =
    game.level.mode === "warehouse" && curVehicle === null && !guestInTerminal;
  const isWarehouseForklift =
    game.level.mode === "warehouse" && curVehicle === "empilhadeira" && !guestInTerminal;
  if (isWarehouseOnFoot) {
    guestYaw += (localInp.lookX ?? 0) * 0.0025;
    guestPitch = clamp(guestPitch - (localInp.lookY ?? 0) * 0.002, -1.15, 1.15);
    if (guestWorker) {
      guestWorker.yaw = guestYaw;
      guestWorker.pitch = guestPitch;
    }
  } else if (isWarehouseForklift) {
    if (localInp.lookReset) {
      guestYaw = 0;
      guestPitch = 0;
    } else {
      guestYaw -= (localInp.lookX ?? 0) * 0.003;
      while (guestYaw > Math.PI) guestYaw -= Math.PI * 2;
      while (guestYaw < -Math.PI) guestYaw += Math.PI * 2;
      guestPitch = clamp(guestPitch - (localInp.lookY ?? 0) * 0.0025, -1.15, 1.15);
    }
    if (guestWorker) {
      guestWorker.yaw = guestYaw;
      guestWorker.pitch = guestPitch;
    }
  }

  // 3. Latch edge triggers & send input at 30 Hz (or immediately on edge trigger)
  if (localInp.pick) latchedPick = true;
  if (localInp.dash) latchedDash = true;
  if (localInp.interactPressed) latchedInteractPressed = true;
  if (localInp.contextPressed) latchedContextPressed = true;
  if (localInp.lookReset) latchedLookReset = true;
  if (localInp.modalSelect) latchedModalSelect = localInp.modalSelect;

  const guestWantsSprint = Boolean(localInp.sprint);
  const sprintChanged = guestWantsSprint !== prevGuestSprint;
  const hasEdge =
    latchedPick ||
    latchedDash ||
    latchedInteractPressed ||
    latchedContextPressed ||
    latchedLookReset ||
    sprintChanged ||
    Boolean(latchedModalSelect);
  inputSendAccum += dt;
  const nextSeq = guestInputSeq + 1;

  if (inputSendAccum >= INPUT_INTERVAL_S || hasEdge) {
    inputSendAccum =
      inputSendAccum >= INPUT_INTERVAL_S ? inputSendAccum - INPUT_INTERVAL_S : inputSendAccum;
    guestInputSeq = nextSeq;
    const fl =
      (latchedPick ? INPUT_BIT_PICK : 0) |
      (localInp.interact ? INPUT_BIT_INTERACT : 0) |
      (latchedInteractPressed ? INPUT_BIT_INTERACT_PRESSED : 0) |
      (latchedDash ? INPUT_BIT_DASH : 0) |
      (localInp.forkUp ? INPUT_BIT_FORK_UP : 0) |
      (localInp.forkDown ? INPUT_BIT_FORK_DOWN : 0) |
      (latchedContextPressed ? INPUT_BIT_CONTEXT_PRESSED : 0) |
      (guestWantsSprint ? INPUT_BIT_SPRINT : 0) |
      (latchedLookReset ? INPUT_BIT_LOOK_RESET : 0);
    const md = encodeModalCode(latchedModalSelect);
    prevGuestSprint = guestWantsSprint;
    latchedPick = false;
    latchedDash = false;
    latchedInteractPressed = false;
    latchedContextPressed = false;
    latchedLookReset = false;
    latchedModalSelect = undefined;

    const inMsg: InputMsg = {
      t: "in",
      q: guestInputSeq,
      mx: guestInTerminal ? 0 : r3(clamp(localInp.moveX, -1, 1)),
      mz: guestInTerminal ? 0 : r3(clamp(localInp.moveZ, -1, 1)),
      fl,
      lx: guestInTerminal ? 0 : r2(localInp.lookX ?? 0),
      ly: guestInTerminal ? 0 : r2(localInp.lookY ?? 0),
      ...(isWarehouseOnFoot || isWarehouseForklift ? { y: r3(guestYaw), pt: r3(guestPitch) } : {}),
      ...(md > 0 ? { md } : {}),
    };
    const channel = fastConn?.open ? fastConn : ctrlConn;
    sendRaw(channel, encodePacket(inMsg), !fastConn?.open);
  }

  // 4. Local prediction on foot for guest player (players[1])
  if (
    guestPlayer &&
    !curVehicle &&
    !guestInTerminal &&
    !guestPlayer.cleaning &&
    !latestFastFrame?.p[1]?.[9]
  ) {
    const predInp: PlayerInput = isWarehouseOnFoot
      ? { ...localInp, yaw: guestYaw, pitch: guestPitch }
      : localInp;
    const production = !game.level.mode || game.level.mode === "production";
    if (production) {
      movePlayer(game, guestPlayer, predInp, dt, game.phase === "playing");
    } else if (guestWorker) {
      moveLogisticsPlayer(game, guestPlayer, guestWorker, predInp, dt);
    }
    predictionHistory.push({ seq: nextSeq, dt, input: predInp });
    if (predictionHistory.length > 60) predictionHistory.shift();

    // Reconcile when a newer fast snapshot has arrived
    if (latestFastFrame && latestFastFrame.q !== lastReconciledFastSeq) {
      lastReconciledFastSeq = latestFastFrame.q;
      const authGuest = latestFastFrame.p[1];
      if (authGuest) {
        reconcileGuestPlayer(game, guestPlayer, authGuest, latestFastFrame.ack);
      }
    }
    // Smooth reconciliation offset decay
    if (Math.abs(smoothErrX) > 1e-4 || Math.abs(smoothErrZ) > 1e-4) {
      const k = 1 - Math.exp(-15 * dt);
      guestPlayer.pos.x += smoothErrX * k;
      guestPlayer.pos.z += smoothErrZ * k;
      smoothErrX *= 1 - k;
      smoothErrZ *= 1 - k;
      const t = tileAt(game, Math.round(guestPlayer.pos.x), Math.round(guestPlayer.pos.z));
      void t;
    }
  } else {
    predictionHistory = [];
    smoothErrX = 0;
    smoothErrZ = 0;
  }

  // 5. 100 ms interpolation for remote entities (and vehicle/cleaning states)
  if (hostClockOffsetS !== null) {
    const renderHostTime = performance.now() / 1000 - hostClockOffsetS;
    const sampled = interpBuffer.sample(renderHostTime, interpolateFast);
    if (sampled) applyInterpolatedFast(game, sampled, latestFastFrame);
  }

  // 6. Keep carried/station/conveyor/projectile item world positions synced
  updateItemPositions(game);
}

// ---------- public frame hooks ----------

export function networkFrame(game: Game, inputs: PlayerInput[], dt: number): boolean {
  if (!role || !ctrlConn?.open) return false;
  if (role === "guest") {
    stepGuestFrame(game, inputs, dt);
    return true;
  }
  if (trackedGame !== game) resetHostSync(game);
  if (performance.now() - remoteInputAt > 500) remoteInput = { ...EMPTY_INPUT };
  const nextDispatch = remoteTerminalDispatches.shift();
  inputs[1] = {
    ...remoteInput,
    ...(remoteTerminalClose ? { terminalClose: true } : {}),
    ...(nextDispatch ? { terminalDispatch: nextDispatch } : {}),
  };
  remoteTerminalClose = false;
  remoteInput.pick = false;
  remoteInput.dash = false;
  remoteInput.interactPressed = false;
  remoteInput.contextPressed = false;
  remoteInput.lookReset = false;
  delete remoteInput.modalSelect;
  fastSendAccum += dt;
  return false;
}

export function broadcastGame(game: Game) {
  if (role !== "host" || !ctrlConn?.open) return;
  if (trackedGame !== game) resetHostSync(game);

  for (const e of game.events) {
    pendingEvents.push({ id: nextEventId++, e });
  }

  const slowMsg = buildSlowSnapshot(game);
  if (slowMsg) sendRaw(ctrlConn, encodePacket(slowMsg), true);

  if (fastSendAccum >= FAST_INTERVAL_S) {
    fastSendAccum = fastSendAccum >= FAST_INTERVAL_S * 2 ? 0 : fastSendAccum - FAST_INTERVAL_S;
    const fastMsg = buildFastSnapshot(game);
    const channel = fastConn?.open ? fastConn : ctrlConn;
    sendRaw(channel, encodePacket(fastMsg), !fastConn?.open);
  }
}
