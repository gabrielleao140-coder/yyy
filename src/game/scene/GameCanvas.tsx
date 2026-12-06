import { broadcastGame, getGuestLook, networkFrame } from "../network";
import { evolutionSummary } from "../sim/evolution";
import { EvolutionScene } from "./EvolutionScene";
import { LogisticsScene } from "./LogisticsScene";
import { Environment, Lightformer, PerformanceMonitor, Sparkles } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { playEvents } from "../audio";
import { clearPressed, readInputs } from "../input";
import { WAVE_NAMES, isNearTerminal } from "../sim/warehouse";
import {
  getWarehouseStockSummary,
  targetAlignmentInfo,
  type WarehouseStockSummary,
} from "../sim/logistics";
import { tileAt } from "../sim/game";
import { comboMultiplier, scaleThresholds } from "../sim/scoring";
import {
  EVENT_COLORS,
  eventTargets,
  kanbanBoardState,
  nextHints,
  type EventTarget,
  type KanbanBoardState,
} from "../sim/hints";
import { PRODUCT_LABEL, PRODUCTS } from "../sim/items";
import { type Game, drainEvents, starsOf, step, timeLeft } from "../sim/game";
import { tutorialSummary, type TutorialHudState } from "../sim/tutorial";
import type { GameEvent } from "../sim/types";
import { useUI, type SplitPlayerHud, type WarehouseMinimap } from "../store";
import { computeSplitLayout, isSplitScreenActive } from "./splitLayout";
import {
  CABIN_BASE_PITCH,
  CABIN_FOV,
  JACK_CAM_HEADING_RATE,
  JACK_CAM_POS_RATE,
  WAREHOUSE_FOV,
  clampCabinEye,
  clampThirdPersonCamera,
  computeForkliftOrbitPose,
  computeJackCameraPose,
  createCabinLook,
  createForkliftOrbit,
  forkliftCabinEye,
  forkliftTiltPitch,
  isWarehouseFirstPerson,
  smoothAngle,
  stepCabinLook,
  stepForkliftOrbit,
  viewYawToWorldHeading,
} from "./cameraMath";
import { projectEdgeIndicator } from "./edgeProjection";
import { EventArrowView } from "./EventArrowView";
import { ForkliftView } from "./ForkliftView";
import { Fx } from "./Fx";
import { ItemsView, itemKeysOf } from "./ItemsView";
import { LevelStatic, StationModels } from "./Level";
import { PerfProbe } from "./PerfOverlay";
import { PlayersView } from "./PlayersView";
import { PostFx } from "./PostFx";
import type { GraphicsProfile } from "../progress";
import {
  GRAPHICS_SPECS,
  clearEdgeArrows,
  computeShadowFrustum,
  createGraphicsAutoState,
  isPerfEnabled,
  resolveProfileDpr,
  runtime,
  stepGraphicsAutoState,
} from "./runtime";

const PITCH = (58 * Math.PI) / 180;
/** Camera feel: slow handheld drift + a short dolly-in when the shift opens. */
const SWAY_X = 0.05;
const SWAY_Y = 0.03;
const INTRO_PULLBACK = 0.12;
const INTRO_SECONDS = 2.2;
const ZERO_LOOK = { x: 0, y: 0 };
const _camUniqueTargets: EventTarget[] = [];

function findJackOwner(jacks: Game["logistics"]["jacks"]): number {
  for (let i = 0; i < jacks.length; i++) {
    if (jacks[i]!.owner >= 0) return jacks[i]!.owner;
  }
  return -1;
}

interface PlayerCamState {
  base: THREE.Vector3;
  target: THREE.Vector3;
  cabinLook: ReturnType<typeof createCabinLook>;
  cabinHeading: number | null;
  tiltSmooth: number;
  wasCabin: boolean;
  orbit: ReturnType<typeof createForkliftOrbit>;
  wasExternalForklift: boolean;
  jackHeading: number | null;
  wasJack: boolean;
  init: boolean;
}

function makePlayerCamState(): PlayerCamState {
  return {
    base: new THREE.Vector3(),
    target: new THREE.Vector3(),
    cabinLook: createCabinLook(),
    cabinHeading: null,
    tiltSmooth: 0,
    wasCabin: false,
    orbit: createForkliftOrbit(),
    wasExternalForklift: false,
    jackHeading: null,
    wasJack: false,
    init: false,
  };
}

function updateEdgeArrowSlot(slotIdx: number, target: EventTarget | null, cam: THREE.Camera) {
  const slot = runtime.edgeArrows[slotIdx];
  if (!slot) return;
  if (!target) {
    slot.active = false;
    slot.offScreen = false;
    return;
  }
  const proj = projectEdgeIndicator({ x: target.x, y: 1.5, z: target.z }, cam);
  slot.active = true;
  slot.offScreen = proj.offScreen;
  slot.kind = target.kind;
  slot.label = target.label;
  slot.color = EVENT_COLORS[target.kind];
  slot.leftPct = proj.leftPct;
  slot.topPct = proj.topPct;
  slot.angleDeg = proj.angleDeg;
}

function updateWarehouseCamera(
  cam: THREE.PerspectiveCamera,
  st: PlayerCamState,
  game: Game,
  playerIdx: number,
  lookX: number,
  lookY: number,
  lookReset: boolean,
  forkliftCabinPref: boolean,
  guestLook: { yaw: number; pitch: number } | null,
  dt: number,
  perPlayerMode: boolean,
  projDirty = false,
) {
  const s = game.logistics;
  const focusPlayer = game.players[playerIdx] ?? game.players[0];
  const focusWorker = focusPlayer ? s.workers[focusPlayer.id] : undefined;
  const vehicle = perPlayerMode
    ? focusWorker?.vehicle === "empilhadeira"
      ? s.forklift
      : null
    : s.forklift.driver >= 0
      ? s.forklift
      : null;
  const isBlocked = (tx: number, tz: number) => {
    const t = tileAt(game, tx, tz);
    return (
      !t || t.kind === "wall" || t.kind === "counter" || t.kind === "cabinet" || t.kind === "panel"
    );
  };
  const inCabin = vehicle === s.forklift && forkliftCabinPref;
  if (inCabin && vehicle) {
    st.wasJack = false;
    st.jackHeading = null;
    st.wasExternalForklift = false;
    if (!st.wasCabin) {
      st.cabinHeading = vehicle.heading;
      st.cabinLook = createCabinLook();
      st.tiltSmooth = 0;
      st.wasCabin = true;
    }
    st.cabinHeading = game.extra.reduced
      ? vehicle.heading
      : smoothAngle(st.cabinHeading ?? vehicle.heading, vehicle.heading, 11, dt);
    st.cabinLook = stepCabinLook(st.cabinLook, lookX, lookY, dt, lookReset);
    const targetTilt = forkliftTiltPitch(vehicle.forkHeight, game.extra.reduced);
    st.tiltSmooth = game.extra.reduced
      ? 0
      : st.tiltSmooth + (targetTilt - st.tiltSmooth) * (1 - Math.exp(-8 * dt));

    const rawEye = forkliftCabinEye(vehicle.x, vehicle.z, st.cabinHeading);
    const safeEye = clampCabinEye(vehicle.x, vehicle.z, rawEye.x, rawEye.z, isBlocked);
    cam.position.set(safeEye.x, rawEye.y, safeEye.z);
    st.init = true;

    const viewYaw = st.cabinHeading + st.cabinLook.yaw;
    const viewPitch = Math.max(
      -1.1,
      Math.min(1.1, CABIN_BASE_PITCH + st.cabinLook.pitch + st.tiltSmooth),
    );
    st.target.set(
      safeEye.x + Math.sin(viewYaw) * Math.cos(viewPitch) * 5,
      rawEye.y + Math.sin(viewPitch) * 5,
      safeEye.z + Math.cos(viewYaw) * Math.cos(viewPitch) * 5,
    );
    cam.lookAt(st.target);
    if (projDirty || cam.fov !== CABIN_FOV || cam.near !== 0.05 || cam.far !== 400) {
      cam.fov = CABIN_FOV;
      cam.near = 0.05;
      cam.far = 400;
      cam.updateProjectionMatrix();
    }
    return;
  }

  st.wasCabin = false;
  st.cabinHeading = null;
  st.tiltSmooth = 0;

  if (vehicle === s.forklift && vehicle) {
    st.wasJack = false;
    st.jackHeading = null;
    if (!st.wasExternalForklift) {
      st.orbit = createForkliftOrbit();
      st.wasExternalForklift = true;
    }
    st.orbit = stepForkliftOrbit(st.orbit, lookX, lookY, lookReset);
    const pose = computeForkliftOrbitPose({
      fx: vehicle.x,
      fz: vehicle.z,
      heading: vehicle.heading,
      orbit: st.orbit,
      isBlockedTile: isBlocked,
    });
    st.base.set(pose.position.x, pose.position.y, pose.position.z);
    if (!st.init || game.extra.reduced) {
      cam.position.copy(st.base);
      st.init = true;
    } else {
      cam.position.lerp(st.base, 1 - Math.exp(-12 * dt));
      const safePos = clampThirdPersonCamera(
        vehicle.x,
        vehicle.z,
        cam.position.x,
        cam.position.z,
        isBlocked,
      );
      cam.position.x = safePos.x;
      cam.position.z = safePos.z;
    }
    st.target.set(pose.target.x, pose.target.y, pose.target.z);
    cam.lookAt(st.target);
    if (projDirty || cam.fov !== WAREHOUSE_FOV || cam.near !== 0.08 || cam.far !== 400) {
      cam.fov = WAREHOUSE_FOV;
      cam.near = 0.08;
      cam.far = 400;
      cam.updateProjectionMatrix();
    }
    return;
  }

  st.wasExternalForklift = false;

  const activeJack = !vehicle
    ? perPlayerMode
      ? focusWorker && focusWorker.jack >= 0
        ? s.jacks[focusWorker.jack]
        : undefined
      : s.jacks.find((j) => j.owner >= 0)
    : undefined;
  if (activeJack) {
    const focus = perPlayerMode ? focusPlayer : (game.players[activeJack.owner] ?? focusPlayer);
    const w = focus ? s.workers[focus.id] : undefined;
    const yaw = guestLook?.yaw ?? w?.yaw ?? 0;
    const pitch = guestLook?.pitch ?? w?.pitch ?? 0;
    const targetHeading = viewYawToWorldHeading(yaw);

    if (!st.wasJack) {
      st.jackHeading = targetHeading;
      st.wasJack = true;
    }
    st.jackHeading = game.extra.reduced
      ? targetHeading
      : smoothAngle(st.jackHeading ?? targetHeading, targetHeading, JACK_CAM_HEADING_RATE, dt);

    const px = focus?.pos.x ?? activeJack.x;
    const pz = focus?.pos.z ?? activeJack.z;

    const pose = computeJackCameraPose({
      px,
      pz,
      jx: activeJack.x,
      jz: activeJack.z,
      heading: st.jackHeading,
      pitch,
      isBlockedTile: isBlocked,
    });
    st.base.set(pose.position.x, pose.position.y, pose.position.z);
    if (!st.init || game.extra.reduced) {
      cam.position.copy(st.base);
      st.init = true;
    } else {
      cam.position.lerp(st.base, 1 - Math.exp(-JACK_CAM_POS_RATE * dt));
      const safePos = clampThirdPersonCamera(px, pz, cam.position.x, cam.position.z, isBlocked);
      cam.position.x = safePos.x;
      cam.position.z = safePos.z;
    }
    st.target.set(pose.target.x, pose.target.y, pose.target.z);
    cam.lookAt(st.target);
    if (projDirty || cam.fov !== WAREHOUSE_FOV || cam.near !== 0.08 || cam.far !== 400) {
      cam.fov = WAREHOUSE_FOV;
      cam.near = 0.08;
      cam.far = 400;
      cam.updateProjectionMatrix();
    }
    return;
  }

  st.wasJack = false;
  st.jackHeading = null;
  const focus = perPlayerMode ? focusPlayer : game.players[0];
  const w = focus ? s.workers[focus.id] : undefined;
  const yaw = guestLook?.yaw ?? w?.yaw ?? 0;
  const pitch = guestLook?.pitch ?? w?.pitch ?? 0;
  const px = focus?.pos.x ?? 0;
  const pz = focus?.pos.z ?? 0;
  const fx = Math.sin(yaw);
  const fz = -Math.cos(yaw);
  let distance = focus?.cleaning ? 2 : 0;
  if (distance > 0) {
    for (let d = 0.35; d < distance; d += 0.15) {
      if (isBlocked(Math.round(px - fx * d), Math.round(pz - fz * d))) {
        distance = Math.max(0.3, d - 0.2);
        break;
      }
    }
  }
  st.base.set(px - fx * distance, focus?.cleaning ? 2.2 : 1.42, pz - fz * distance);
  if (!st.init) {
    cam.position.copy(st.base);
    st.init = true;
  } else {
    cam.position.lerp(st.base, 1 - Math.exp(-12 * dt));
  }
  st.target.set(
    px + fx * Math.cos(pitch) * 5,
    1.42 + Math.sin(pitch) * 5,
    pz + fz * Math.cos(pitch) * 5,
  );
  cam.lookAt(st.target);
  if (projDirty || cam.fov !== WAREHOUSE_FOV || cam.near !== 0.08 || cam.far !== 400) {
    cam.fov = WAREHOUSE_FOV;
    cam.near = 0.08;
    cam.far = 400;
    cam.updateProjectionMatrix();
  }
}

function SplitCameraRig({ game }: { game: Game }) {
  const { gl, scene, size } = useThree();
  const cameras = useMemo(
    () => Array.from({ length: 4 }, () => new THREE.PerspectiveCamera(WAREHOUSE_FOV, 1, 0.08, 400)),
    [],
  );
  const states = useMemo(() => Array.from({ length: 4 }, makePlayerCamState), []);

  useEffect(() => {
    return () => {
      clearEdgeArrows();
      gl.setScissorTest(false);
      gl.setViewport(0, 0, size.width, size.height);
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl, size.width, size.height]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const layout = computeSplitLayout(game.players.length, size.width, size.height);
    const ui = useUI.getState();
    const elapsed = state.clock.elapsedTime;
    const prevAutoShadow = gl.shadowMap.autoUpdate;
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    gl.setScissorTest(false);
    gl.clear();
    gl.setScissorTest(true);

    for (const vp of layout.viewports) {
      const cam = cameras[vp.player];
      const st = states[vp.player];
      if (!cam || !st) continue;
      let projDirty = false;
      if (Math.abs(cam.aspect - vp.aspect) > 0.0001) {
        cam.aspect = vp.aspect;
        projDirty = true;
      }
      const look = runtime.playerLooks[vp.player] ?? ZERO_LOOK;
      const lookReset = runtime.playerLookResets[vp.player] ?? false;
      const cabinPref = ui.forkliftCabins[vp.player] ?? true;
      updateWarehouseCamera(
        cam,
        st,
        game,
        vp.player,
        look.x,
        look.y,
        lookReset,
        cabinPref,
        null,
        dt,
        true,
        projDirty,
      );
      cam.updateMatrixWorld();
      updateEdgeArrowSlot(vp.player, eventTargets(game, vp.player), cam);
      for (const hook of runtime.viewportHooks) hook(vp.player, elapsed);
      gl.setViewport(vp.x, vp.glY, vp.w, vp.h);
      gl.setScissor(vp.x, vp.glY, vp.w, vp.h);
      gl.render(scene, cam);
    }

    for (let i = layout.viewports.length; i < 4; i++) {
      const slot = runtime.edgeArrows[i];
      if (slot) {
        slot.active = false;
        slot.offScreen = false;
      }
    }

    gl.setScissorTest(false);
    gl.shadowMap.autoUpdate = prevAutoShadow;
  }, 1);

  return null;
}

function CameraRig({ game }: { game: Game }) {
  const { camera, size } = useThree();
  const base = useRef(new THREE.Vector3());
  const target = useRef(new THREE.Vector3());
  const t0 = useRef<number | null>(null);
  const warehouseCam = useRef(makePlayerCamState());
  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const cx = (game.w + 3) / 2;
    const cz = (game.h - 1) / 2 + 0.3;
    const vfov = (cam.fov * Math.PI) / 180;
    const aspect = size.width / Math.max(1, size.height);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    const needW = (game.w + 7) / 2 + 1.2;
    const needH = game.h / 2 + 0.6;
    const dist = Math.max(
      needW / Math.tan(hfov / 2),
      (needH / Math.tan(vfov / 2) / Math.sin(PITCH)) * 0.95,
    );
    base.current.set(cx, Math.sin(PITCH) * dist, cz + Math.cos(PITCH) * dist);
    target.current.set(cx, 0, cz);
    cam.position.copy(base.current);
    cam.lookAt(target.current);
    cam.updateProjectionMatrix();
  }, [camera, size, game]);
  useFrame((state, delta) => {
    const cam = camera as THREE.PerspectiveCamera;
    const dt = Math.min(delta, 0.05);
    if (game.level.mode === "warehouse") {
      const ui = useUI.getState();
      const online = ui.onlineRole !== null;
      const focusIdx = online ? ui.viewPlayer : 0;
      const focusWorker = game.logistics.workers[focusIdx];
      const guestLook =
        ui.onlineRole === "guest" && focusIdx === 1 && !focusWorker?.vehicle
          ? getGuestLook()
          : null;
      const driverIdx =
        !online && game.logistics.forklift.driver >= 0 ? game.logistics.forklift.driver : focusIdx;
      const drvLook = runtime.playerLooks[driverIdx];
      const lookX =
        driverIdx === focusIdx || driverIdx === 0 ? runtime.lookX : drvLook?.x || runtime.lookX;
      const lookY =
        driverIdx === focusIdx || driverIdx === 0 ? runtime.lookY : drvLook?.y || runtime.lookY;
      const lookReset =
        driverIdx === focusIdx || driverIdx === 0
          ? runtime.lookReset
          : Boolean(runtime.playerLookResets[driverIdx] || runtime.lookReset);
      updateWarehouseCamera(
        cam,
        warehouseCam.current,
        game,
        focusIdx,
        lookX,
        lookY,
        lookReset,
        ui.forkliftCabin,
        guestLook,
        dt,
        online,
      );
      cam.updateMatrixWorld();
      const jackOwner = findJackOwner(game.logistics.jacks);
      const viewFocus = online
        ? ui.viewPlayer
        : game.logistics.forklift.driver >= 0
          ? game.logistics.forklift.driver
          : jackOwner >= 0
            ? jackOwner
            : 0;
      updateEdgeArrowSlot(0, eventTargets(game, viewFocus), cam);
      for (let i = 1; i < 4; i++) updateEdgeArrowSlot(i, null, cam);
      return;
    }
    if (cam.fov !== 34 || cam.far !== 350) {
      cam.fov = 34;
      cam.near = 0.5;
      cam.far = 350;
      cam.updateProjectionMatrix();
    }
    const t = state.clock.elapsedTime;
    if (t0.current === null) t0.current = t;
    const k = Math.min(1, (t - t0.current) / INTRO_SECONDS);
    const ease = 1 - Math.pow(1 - k, 3);
    const pull = 1 + INTRO_PULLBACK * (1 - ease);
    const b = base.current;
    const tg = target.current;
    camera.position.set(
      tg.x +
        (b.x - tg.x) * pull +
        (game.extra.reduced
          ? 0
          : Math.sin(t * 0.23) * SWAY_X + Math.sin(t * 80) * game.extra.pressShake * 0.15),
      tg.y + (b.y - tg.y) * pull + (game.extra.reduced ? 0 : Math.sin(t * 0.31 + 1.3) * SWAY_Y),
      tg.z + (b.z - tg.z) * pull,
    );
    camera.lookAt(tg);
    cam.updateMatrixWorld();
    const ui = useUI.getState();
    if (ui.onlineRole !== null) {
      updateEdgeArrowSlot(0, eventTargets(game, ui.viewPlayer), cam);
      for (let i = 1; i < 4; i++) updateEdgeArrowSlot(i, null, cam);
    } else {
      _camUniqueTargets.length = 0;
      for (let i = 0; i < game.players.length; i++) {
        const et = eventTargets(game, game.players[i]!.id);
        if (!et) continue;
        const rx = Math.round(et.x * 10);
        const rz = Math.round(et.z * 10);
        let dup = false;
        for (let j = 0; j < _camUniqueTargets.length; j++) {
          const u = _camUniqueTargets[j]!;
          if (u.kind === et.kind && Math.round(u.x * 10) === rx && Math.round(u.z * 10) === rz) {
            dup = true;
            break;
          }
        }
        if (!dup) _camUniqueTargets.push(et);
      }
      for (let i = 0; i < 4; i++) updateEdgeArrowSlot(i, _camUniqueTargets[i] ?? null, cam);
    }
  });
  return null;
}

/** Floating dust in the hall light — kept dim so it never reaches the bloom threshold. */
function Dust({ game, lowFx }: { game: Game; lowFx: boolean }) {
  return (
    <Sparkles
      count={lowFx || game.extra.reduced ? 8 : 20}
      position={[(game.w - 1) / 2, 1.3, (game.h - 1) / 2]}
      scale={[game.w, 2.2, game.h]}
      size={2.2}
      speed={0.18}
      opacity={0.35}
      noise={0.6}
      color="#ffe3b8"
    />
  );
}

function toast(
  e: GameEvent,
  push: (t: string, tone: "good" | "bad" | "warn" | "info" | "vip") => void,
  state: { lastReject: number },
) {
  switch (e.type) {
    case "deliver": {
      const m = comboMultiplier(e.combo);
      push(
        `+${e.points} ${PRODUCT_LABEL[e.product]}${m > 1 ? ` · combo ×${m}` : ""}`,
        e.vip ? "vip" : "good",
      );
      break;
    }
    case "expire":
      push(`Pedido de ${PRODUCT_LABEL[e.product]} perdido · −10`, "bad");
      break;
    case "wrong":
      push(`${e.reason} · −5`, "bad");
      break;
    case "jam":
      push("Prensa travou! Leve a sucata à lixeira", "warn");
      break;
    case "warn":
      push("Carcaça pronta — tire da prensa!", "warn");
      break;
    case "oil":
      push("Vazamento de óleo! Piso escorregadio", "warn");
      break;
    case "order":
      if (e.vip) push("Pedido VIP! Prazo curtíssimo", "vip");
      break;
    case "trash":
      push("Desperdício na lixeira · −5", "bad");
      break;
    case "hit": {
      const s = useUI.getState();
      const hitName = s.onlineRun?.config.names[e.player] ?? s.progress.names[e.player];
      push(`${hitName} atropelado pela empilhadeira!`, "warn");
      break;
    }
    case "reject": {
      const now = performance.now();
      if (now - state.lastReject > 1500) {
        state.lastReject = now;
        push(e.reason, "info");
      }
      break;
    }
    case "start":
      push("Turno iniciado!", "info");
      break;
  }
}

function Stepper({ game }: { game: Game }) {
  const hudT = useRef(0);
  const ver = useRef(-1);
  const cargoVer = useRef(-1);
  const st = useRef({ lastReject: 0 });
  const finished = useRef(false);
  useFrame((_, delta) => {
    const ui = useUI.getState();
    const active = !(ui.paused || ui.tutorial || ui.screen !== "game" || ui.onlineDisconnected);
    runtime.sceneActive = active;
    if (!active) {
      if (document.pointerLockElement) document.exitPointerLock();
      clearPressed();
      return;
    }
    const dt = Math.min(delta, 0.05);
    const inputs = readInputs(game.players.length);
    runtime.lookX = inputs[0]?.lookX ?? 0;
    runtime.lookY = inputs[0]?.lookY ?? 0;
    runtime.lookReset = Boolean(inputs[0]?.lookReset);
    for (let i = 0; i < inputs.length; i++) {
      const slot = runtime.playerLooks[i];
      const inp = inputs[i];
      if (slot && inp) {
        slot.x = inp.lookX ?? 0;
        slot.y = inp.lookY ?? 0;
      }
      runtime.playerLookResets[i] = Boolean(inp?.lookReset);
    }
    const onlineRole = ui.onlineRole;
    const splitActive = isSplitScreenActive(
      game.level.mode,
      game.players.length,
      onlineRole,
      ui.splitScreen,
    );
    runtime.splitActive = splitActive;
    if (splitActive) {
      for (let i = 0; i < game.players.length; i++) {
        if (game.logistics.workers[i]?.vehicle === "empilhadeira" && inputs[i]?.cameraToggle) {
          ui.toggleForkliftCabin(i);
        }
      }
    } else {
      const localToggle =
        onlineRole !== null
          ? Boolean(inputs[0]?.cameraToggle)
          : inputs.some((inp) => inp.cameraToggle);
      const viewingForklift =
        game.level.mode === "warehouse" &&
        (onlineRole !== null
          ? game.logistics.workers[ui.viewPlayer]?.vehicle === "empilhadeira"
          : game.logistics.forklift.driver >= 0);
      if (viewingForklift && localToggle) ui.toggleForkliftCabin();
    }
    if (!networkFrame(game, inputs, dt)) step(game, dt, inputs);
    broadcastGame(game);
    const localTerminalOpen =
      game.level.mode === "warehouse" &&
      (onlineRole !== null
        ? Boolean(game.logistics.delivery.terminalUsers[ui.viewPlayer])
        : game.logistics.delivery.terminalUsers.some(Boolean));
    if (localTerminalOpen && document.pointerLockElement) {
      document.exitPointerLock();
    }
    const events = drainEvents(game);
    if (events.length) {
      playEvents(events);
      for (const e of events) toast(e, ui.pushToast, st.current);
    }
    if (game.itemsVersion !== ver.current || game.logistics.cargo.length !== cargoVer.current) {
      ver.current = game.itemsVersion;
      cargoVer.current = game.logistics.cargo.length;
      useUI.setState({ itemKeys: productionItemKeys(game) });
    }
    hudT.current -= dt;
    if (hudT.current <= 0 || game.phase === "ended") {
      hudT.current = 0.1;
      if (
        !game.training &&
        game.level.mode !== "warehouse" &&
        ui.bankedCoins !== game.extra.coins
      ) {
        ui.bankCoins(game.extra.coins);
      }
      const prev = ui.hud;
      const nextTimeLeft = Math.floor(timeLeft(game));
      const nextCountdown = Math.max(1, Math.ceil(game.countdown));
      const nextEvo = evolutionSummary(game);
      const evolution = sameEvolution(prev.evolution, nextEvo) ? prev.evolution : nextEvo;
      const nextDocks = game.extra.docks.map((d) => ({
        name: d.name,
        phase: d.phase,
        left: Math.max(0, d.left),
        active: d.active,
      }));
      const docks = sameDocks(prev.docks, nextDocks) ? prev.docks : nextDocks;
      const online = ui.onlineRole !== null;
      const latestCabins = useUI.getState().forkliftCabins;
      const jackOwner = game.logistics.jacks.find((j) => j.owner >= 0)?.owner;
      const focusId = online
        ? ui.viewPlayer
        : game.logistics.forklift.driver >= 0
          ? game.logistics.forklift.driver
          : (jackOwner ?? 0);
      const buildPlayerHud = (pid: number, cabinPref: boolean): SplitPlayerHud => {
        const w = game.logistics.workers[pid];
        const j = w && w.jack >= 0 ? game.logistics.jacks[w.jack] : undefined;
        const cid =
          w?.vehicle === "empilhadeira" ? game.logistics.forklift.cargo : j ? j.cargo : -1;
        const cc = cid >= 0 ? game.logistics.cargo.find((c) => c.id === cid) : undefined;
        const ai = game.level.mode === "warehouse" ? targetAlignmentInfo(game, pid) : null;
        return {
          id: pid,
          firstPerson: isWarehouseFirstPerson(game.level.mode, w?.vehicle, w?.jack, cabinPref),
          forkHeight: w?.vehicle === "empilhadeira" ? game.logistics.forklift.forkHeight : null,
          vehicleSpeed:
            w?.vehicle === "empilhadeira" ? Math.abs(game.logistics.forklift.speed) : null,
          inForklift: w?.vehicle === "empilhadeira",
          forkliftCabin: w?.vehicle === "empilhadeira" ? cabinPref : false,
          carriedProduct: cc?.product ?? null,
          jackProduct: j?.product ?? null,
          aligned: ai?.aligned ?? false,
          nearTerminal:
            game.level.mode === "warehouse" &&
            Boolean(game.players[pid] && isNearTerminal(game.players[pid]!)),
          terminalOpen:
            game.level.mode === "warehouse" && Boolean(game.logistics.delivery.terminalUsers[pid]),
          stamina: w?.stamina ?? 1,
          sprinting: Boolean(w?.sprinting),
        };
      };
      const focusHud = buildPlayerHud(focusId, useUI.getState().forkliftCabin);
      const playerHuds: SplitPlayerHud[] = splitActive
        ? game.players.map((p) => buildPlayerHud(p.id, latestCabins[p.id] ?? true))
        : [];
      const minimap: WarehouseMinimap | null =
        splitActive && game.players.length === 3
          ? {
              players: game.players.map((p) => ({ id: p.id, x: p.pos.x, z: p.pos.z })),
              forklift: {
                x: game.logistics.forklift.x,
                z: game.logistics.forklift.z,
                driver: game.logistics.forklift.driver,
              },
              cargo: game.logistics.cargo
                .filter((c) => c.status !== "expedido")
                .map((c) => ({
                  x: c.x,
                  z: c.z,
                  product: c.product,
                  held: Boolean(c.holder),
                })),
            }
          : null;
      const rawLogistics =
        game.level.mode && game.level.mode !== "production"
          ? {
              mode: game.logistics.mode,
              stored: game.logistics.stored,
              expedited: game.logistics.expedited,
              distributed: game.logistics.distributed,
              firstPerson: focusHud.firstPerson,
              forkHeight: focusHud.forkHeight,
              vehicleSpeed: focusHud.vehicleSpeed,
              carriedProduct: focusHud.carriedProduct,
              jackProduct: focusHud.jackProduct,
              aligned: focusHud.aligned,
              nearTerminal: focusHud.nearTerminal,
              stamina: focusHud.stamina,
              sprinting: focusHud.sprinting,
              terminalUsers: [...game.logistics.delivery.terminalUsers],
              stockSummary: getWarehouseStockSummary(game),
              pointerLocked: Boolean(document.pointerLockElement),
              splitActive,
              playerHuds,
              minimap,
              wave: game.logistics.delivery.wave,
              waveName: WAVE_NAMES[game.logistics.delivery.wave],
              waveBannerT: game.logistics.delivery.waveBannerT,
              expeditionCombo: game.logistics.delivery.expeditionCombo,
              coopActive: game.logistics.delivery.coopActive,
              coopCount: game.logistics.delivery.coopCount,
              supplierTruck: {
                active: game.logistics.delivery.supplierTruck.active,
                wave: game.logistics.delivery.supplierTruck.wave,
                timeLeft: game.logistics.delivery.supplierTruck.timeLeft,
                totalTime: game.logistics.delivery.supplierTruck.totalTime,
                totalPallets: game.logistics.delivery.supplierTruck.totalPallets,
                unloaded: game.logistics.delivery.supplierTruck.unloaded,
                nextArriveIn: game.logistics.delivery.supplierTruck.nextArriveIn,
              },
              warehouseOrders: game.logistics.delivery.warehouseOrders.map((o) => ({ ...o })),
              flashObjective: game.logistics.delivery.flashObjective
                ? { ...game.logistics.delivery.flashObjective }
                : null,
              selectedModal: game.logistics.delivery.selectedModal,
              activeShipments: game.logistics.delivery.activeShipments.map((sh) => ({
                id: sh.id,
                modal: sh.modal,
                product: sh.product,
                quantity: sh.quantity,
                totalValue: sh.totalValue,
                tripCost: sh.tripCost,
                stagedBonusCoins: sh.stagedBonusCoins,
                timeLeft: sh.timeLeft,
                totalTime: sh.totalTime,
                delayed: sh.delayed,
                delayExtra: sh.delayExtra,
                minDeadline: sh.units.reduce(
                  (min, u) => Math.min(min, u.deadlineLeft),
                  Number.POSITIVE_INFINITY,
                ),
              })),
              modalStats: { ...game.logistics.delivery.modalStats },
            }
          : undefined;
      const logistics = sameLogistics(prev.logistics, rawLogistics) ? prev.logistics : rawLogistics;
      const orders = sameOrders(prev.orders, game.orders)
        ? prev.orders
        : game.orders.map((o) => ({ ...o }));
      const rawHints = nextHints(game, online ? ui.viewPlayer : undefined, online || splitActive);
      const hints = sameHints(prev.hints, rawHints) ? prev.hints : rawHints;
      const rawTutorial = tutorialSummary(game);
      const tutorial = sameTutorial(prev.tutorial, rawTutorial) ? prev.tutorial : rawTutorial;
      const rawKanbanBoard = kanbanBoardState(game);
      const kanbanBoard = sameKanbanBoard(prev.kanbanBoard, rawKanbanBoard)
        ? prev.kanbanBoard
        : rawKanbanBoard;

      if (
        evolution !== prev.evolution ||
        kanbanBoard !== prev.kanbanBoard ||
        docks !== prev.docks ||
        logistics !== prev.logistics ||
        tutorial !== prev.tutorial ||
        nextTimeLeft !== prev.timeLeft ||
        game.score !== prev.score ||
        game.combo !== prev.combo ||
        game.phase !== prev.phase ||
        nextCountdown !== prev.countdown ||
        orders !== prev.orders ||
        game.door.open !== prev.doorOpen ||
        hints !== prev.hints
      ) {
        useUI.setState({
          hud: {
            evolution,
            kanbanBoard,
            docks,
            logistics,
            tutorial,
            timeLeft: nextTimeLeft,
            score: game.score,
            combo: game.combo,
            phase: game.phase,
            countdown: nextCountdown,
            orders,
            doorOpen: game.door.open,
            hints,
          },
        });
      }
    }
    if (!game.training && game.phase === "ended" && !finished.current) {
      finished.current = true;
      setTimeout(
        () =>
          ui.finish({
            evolution: evolutionSummary(game),
            score: game.score,
            stars: starsOf(game),
            thresholds: scaleThresholds(game.level.stars, game.players.length),
            stats: {
              ...game.stats,
              deliveredByProduct: { ...game.stats.deliveredByProduct },
            },
            levelName: `${game.level.id} · ${game.level.name}`,
          }),
        900,
      );
    }
  }, -1);
  return null;
}

function DebugScene() {
  const { scene } = useThree();
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __scene: THREE.Scene }).__scene = scene;
  }, [scene]);
  return null;
}

function ReadySignal({ wrapper }: { wrapper: React.RefObject<HTMLDivElement | null> }) {
  const done = useRef(false);
  useFrame(() => {
    if (done.current || !wrapper.current) return;
    done.current = true;
    requestAnimationFrame(() => wrapper.current && (wrapper.current.dataset["sceneReady"] = "1"));
  });
  return null;
}

function SunLight({ game, shadowMapSize }: { game: Game; shadowMapSize: 512 | 1024 }) {
  const light = useRef<THREE.DirectionalLight>(null);
  const target = useRef<THREE.Object3D>(null);
  const warehouse = game.level.mode === "warehouse";
  const frustum = useMemo(
    () => computeShadowFrustum(warehouse, game.w, game.h),
    [warehouse, game.w, game.h],
  );
  useLayoutEffect(() => {
    if (light.current && target.current) light.current.target = target.current;
  }, []);
  useEffect(() => {
    const dl = light.current;
    if (!dl) return;
    if (dl.shadow.map) {
      dl.shadow.map.dispose();
      dl.shadow.map = null;
    }
    dl.shadow.camera.updateProjectionMatrix();
    dl.shadow.needsUpdate = true;
  }, [shadowMapSize, frustum]);
  return (
    <>
      <object3D ref={target} position={frustum.target} />
      <directionalLight
        ref={light}
        position={frustum.position}
        intensity={1.7}
        color="#ffe9c9"
        castShadow
        shadow-mapSize={[shadowMapSize, shadowMapSize]}
        shadow-camera-left={frustum.left}
        shadow-camera-right={frustum.right}
        shadow-camera-top={frustum.top}
        shadow-camera-bottom={frustum.bottom}
        shadow-camera-near={frustum.near}
        shadow-camera-far={frustum.far}
        shadow-bias={-0.0005}
        shadow-normalBias={0.02}
      />
    </>
  );
}

function sameEvolution(
  a: ReturnType<typeof useUI.getState>["hud"]["evolution"],
  b: ReturnType<typeof evolutionSummary>,
): a is ReturnType<typeof evolutionSummary> {
  if (!a) return false;
  if (
    a.coins !== b.coins ||
    a.rewards !== b.rewards ||
    a.infractions !== b.infractions ||
    a.shipped !== b.shipped ||
    a.missed !== b.missed ||
    a.lightsOff !== b.lightsOff ||
    a.allLightsOn !== b.allLightsOn ||
    a.stored !== b.stored ||
    a.expedited !== b.expedited ||
    a.distributed !== b.distributed ||
    a.deliveryCompleted !== b.deliveryCompleted ||
    a.completed !== b.completed ||
    a.grade !== b.grade ||
    a.notices.length !== b.notices.length ||
    a.missions.length !== b.missions.length ||
    a.workers.length !== b.workers.length
  )
    return false;
  for (let i = 0; i < a.notices.length; i++) {
    const an = a.notices[i]!;
    const bn = b.notices[i]!;
    if (an.id !== bn.id || an.text !== bn.text || an.good !== bn.good) return false;
  }
  for (let i = 0; i < a.missions.length; i++) {
    const am = a.missions[i]!;
    const bm = b.missions[i]!;
    if (
      am.id !== bm.id ||
      am.current !== bm.current ||
      am.target !== bm.target ||
      am.complete !== bm.complete ||
      am.failed !== bm.failed
    )
      return false;
  }
  for (let i = 0; i < a.workers.length; i++) {
    const aw = a.workers[i]!;
    const bw = b.workers[i]!;
    if (
      aw.name !== bw.name ||
      aw.delivered !== bw.delivered ||
      aw.infractions !== bw.infractions ||
      aw.equipment.luvas !== bw.equipment.luvas ||
      aw.equipment.mascara !== bw.equipment.mascara ||
      aw.equipment.botas !== bw.equipment.botas
    )
      return false;
  }
  return true;
}

function sameKanbanBoard(
  a: KanbanBoardState | undefined,
  b: KanbanBoardState | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (
    a.level !== b.level ||
    a.wip !== b.wip ||
    a.wipLimit !== b.wipLimit ||
    a.paused !== b.paused ||
    a.starving !== b.starving ||
    a.needed !== b.needed ||
    a.deliveredTotal !== b.deliveredTotal ||
    a.deliveredByProduct.lanterna !== b.deliveredByProduct.lanterna ||
    a.deliveredByProduct.radio !== b.deliveredByProduct.radio ||
    a.deliveredByProduct.controle !== b.deliveredByProduct.controle ||
    a.cards.length !== b.cards.length
  ) {
    return false;
  }
  for (let i = 0; i < a.cards.length; i++) {
    const ac = a.cards[i]!;
    const bc = b.cards[i]!;
    if (
      ac.id !== bc.id ||
      ac.product !== bc.product ||
      ac.color !== bc.color ||
      ac.vip !== bc.vip ||
      ac.column !== bc.column ||
      Math.floor(ac.timeLeft) !== Math.floor(bc.timeLeft)
    ) {
      return false;
    }
  }
  return true;
}

function sameDocks(
  a: ReturnType<typeof useUI.getState>["hud"]["docks"],
  b: NonNullable<ReturnType<typeof useUI.getState>["hud"]["docks"]>,
): a is NonNullable<ReturnType<typeof useUI.getState>["hud"]["docks"]> {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ad = a[i]!;
    const bd = b[i]!;
    if (
      ad.name !== bd.name ||
      ad.phase !== bd.phase ||
      ad.active !== bd.active ||
      Math.round(ad.left * 10) !== Math.round(bd.left * 10)
    )
      return false;
  }
  return true;
}

function sameStockSummary(a: WarehouseStockSummary, b: WarehouseStockSummary): boolean {
  for (const p of PRODUCTS) {
    const as = a[p];
    const bs = b[p];
    if (
      as.bloco !== bs.bloco ||
      as.portaPaletes !== bs.portaPaletes ||
      as.embarque !== bs.embarque ||
      as.total !== bs.total
    )
      return false;
  }
  return true;
}

function sameMinimap(a: WarehouseMinimap | null, b: WarehouseMinimap | null): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (
    a.players.length !== b.players.length ||
    a.cargo.length !== b.cargo.length ||
    Math.round(a.forklift.x * 2) !== Math.round(b.forklift.x * 2) ||
    Math.round(a.forklift.z * 2) !== Math.round(b.forklift.z * 2) ||
    a.forklift.driver !== b.forklift.driver
  )
    return false;
  for (let i = 0; i < a.players.length; i++) {
    const ap = a.players[i]!;
    const bp = b.players[i]!;
    if (
      Math.round(ap.x * 2) !== Math.round(bp.x * 2) ||
      Math.round(ap.z * 2) !== Math.round(bp.z * 2)
    )
      return false;
  }
  for (let i = 0; i < a.cargo.length; i++) {
    const ac = a.cargo[i]!;
    const bc = b.cargo[i]!;
    if (
      ac.held !== bc.held ||
      ac.product !== bc.product ||
      Math.round(ac.x) !== Math.round(bc.x) ||
      Math.round(ac.z) !== Math.round(bc.z)
    )
      return false;
  }
  return true;
}

function sameLogistics(
  a: ReturnType<typeof useUI.getState>["hud"]["logistics"],
  b: ReturnType<typeof useUI.getState>["hud"]["logistics"],
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (
    a.mode !== b.mode ||
    a.stored !== b.stored ||
    a.expedited !== b.expedited ||
    a.distributed !== b.distributed ||
    a.firstPerson !== b.firstPerson ||
    a.pointerLocked !== b.pointerLocked ||
    a.carriedProduct !== b.carriedProduct ||
    a.jackProduct !== b.jackProduct ||
    a.aligned !== b.aligned ||
    a.nearTerminal !== b.nearTerminal ||
    a.sprinting !== b.sprinting ||
    Math.round(a.stamina * 100) !== Math.round(b.stamina * 100) ||
    a.terminalUsers.length !== b.terminalUsers.length ||
    a.splitActive !== b.splitActive ||
    a.playerHuds.length !== b.playerHuds.length ||
    a.wave !== b.wave ||
    a.waveBannerT > 0 !== b.waveBannerT > 0 ||
    a.expeditionCombo !== b.expeditionCombo ||
    a.coopActive !== b.coopActive ||
    a.coopCount !== b.coopCount ||
    Boolean(a.supplierTruck?.active) !== Boolean(b.supplierTruck?.active) ||
    (a.supplierTruck?.unloaded ?? -1) !== (b.supplierTruck?.unloaded ?? -1) ||
    Math.round(a.supplierTruck?.timeLeft ?? 0) !== Math.round(b.supplierTruck?.timeLeft ?? 0) ||
    Math.round(a.supplierTruck?.nextArriveIn ?? 0) !==
      Math.round(b.supplierTruck?.nextArriveIn ?? 0) ||
    a.warehouseOrders.length !== b.warehouseOrders.length ||
    (a.flashObjective?.id ?? -1) !== (b.flashObjective?.id ?? -1) ||
    (a.flashObjective?.current ?? -1) !== (b.flashObjective?.current ?? -1) ||
    Math.round(a.flashObjective?.timeLeft ?? 0) !== Math.round(b.flashObjective?.timeLeft ?? 0) ||
    (a.forkHeight === null ? null : Math.round(a.forkHeight * 10)) !==
      (b.forkHeight === null ? null : Math.round(b.forkHeight * 10)) ||
    (a.vehicleSpeed === null ? null : Math.round(a.vehicleSpeed * 10)) !==
      (b.vehicleSpeed === null ? null : Math.round(b.vehicleSpeed * 10)) ||
    !sameStockSummary(a.stockSummary, b.stockSummary) ||
    !sameMinimap(a.minimap, b.minimap)
  )
    return false;
  for (let i = 0; i < a.terminalUsers.length; i++) {
    if (a.terminalUsers[i] !== b.terminalUsers[i]) return false;
  }
  for (let i = 0; i < a.warehouseOrders.length; i++) {
    const ao = a.warehouseOrders[i]!;
    const bo = b.warehouseOrders[i]!;
    if (
      ao.id !== bo.id ||
      ao.fulfilled !== bo.fulfilled ||
      ao.vip !== bo.vip ||
      Math.round(ao.timeLeft) !== Math.round(bo.timeLeft)
    )
      return false;
  }
  if (
    a.selectedModal !== b.selectedModal ||
    (a.activeShipments?.length ?? 0) !== (b.activeShipments?.length ?? 0) ||
    (a.modalStats?.onTime ?? 0) !== (b.modalStats?.onTime ?? 0) ||
    (a.modalStats?.delayed ?? 0) !== (b.modalStats?.delayed ?? 0) ||
    (a.modalStats?.netCoins ?? 0) !== (b.modalStats?.netCoins ?? 0)
  )
    return false;
  const aShip = a.activeShipments ?? [];
  const bShip = b.activeShipments ?? [];
  for (let i = 0; i < aShip.length; i++) {
    const as = aShip[i]!;
    const bs = bShip[i]!;
    if (
      as.id !== bs.id ||
      as.quantity !== bs.quantity ||
      as.delayed !== bs.delayed ||
      Math.round(as.timeLeft) !== Math.round(bs.timeLeft)
    )
      return false;
  }
  for (let i = 0; i < a.playerHuds.length; i++) {
    const ap = a.playerHuds[i]!;
    const bp = b.playerHuds[i]!;
    if (
      ap.firstPerson !== bp.firstPerson ||
      ap.inForklift !== bp.inForklift ||
      ap.forkliftCabin !== bp.forkliftCabin ||
      ap.carriedProduct !== bp.carriedProduct ||
      ap.jackProduct !== bp.jackProduct ||
      ap.aligned !== bp.aligned ||
      ap.nearTerminal !== bp.nearTerminal ||
      ap.terminalOpen !== bp.terminalOpen ||
      ap.sprinting !== bp.sprinting ||
      Math.round(ap.stamina * 100) !== Math.round(bp.stamina * 100) ||
      (ap.forkHeight === null ? null : Math.round(ap.forkHeight * 10)) !==
        (bp.forkHeight === null ? null : Math.round(bp.forkHeight * 10)) ||
      (ap.vehicleSpeed === null ? null : Math.round(ap.vehicleSpeed * 10)) !==
        (bp.vehicleSpeed === null ? null : Math.round(bp.vehicleSpeed * 10))
    )
      return false;
  }
  return true;
}

function sameOrders(
  a: ReturnType<typeof useUI.getState>["hud"]["orders"],
  b: Game["orders"],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ao = a[i]!;
    const bo = b[i]!;
    if (
      ao.id !== bo.id ||
      ao.product !== bo.product ||
      ao.color !== bo.color ||
      ao.vip !== bo.vip ||
      Math.round(ao.timeLeft * 10) !== Math.round(bo.timeLeft * 10)
    )
      return false;
  }
  return true;
}

function sameHints(
  a: ReturnType<typeof useUI.getState>["hud"]["hints"],
  b: ReturnType<typeof nextHints>,
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ah = a[i]!;
    const bh = b[i]!;
    if (ah.player !== bh.player || ah.text !== bh.text || ah.tone !== bh.tone) return false;
  }
  return true;
}

function sameTutorial(a: TutorialHudState | undefined, b: TutorialHudState | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.levelIndex === b.levelIndex &&
    a.stepIndex === b.stepIndex &&
    a.done === b.done &&
    a.skipped === b.skipped
  );
}

function productionItemKeys(game: Game) {
  return game.level.mode && game.level.mode !== "production"
    ? game.logistics.cargo.map((c) => String(c.id))
    : itemKeysOf();
}

function installDebug(game: Game) {
  if (!import.meta.env.DEV) return;
  (window as unknown as { __game: unknown }).__game = {
    get game() {
      return game;
    },
    get state() {
      return {
        phase: game.phase,
        time: game.time,
        score: game.score,
        combo: game.combo,
        orders: game.orders,
        players: game.players.map((p) => ({ pos: p.pos, held: p.held?.kind ?? null })),
        stats: game.stats,
      };
    },
    sim(seconds: number) {
      const dt = 1 / 60;
      for (let t = 0; t < seconds; t += dt) step(game, dt, []);
    },
  };
}

export function GameCanvas({ game }: { game: Game }) {
  const wrapper = useRef<HTMLDivElement>(null);
  const deviceDpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const configuredProfile = useUI((s) => s.progress.graphics);
  const ceiling: GraphicsProfile = game.extra.reduced ? "baixa" : configuredProfile;
  const [autoGraphics, setAutoGraphics] = useState(() => createGraphicsAutoState(ceiling));
  useEffect(() => {
    setAutoGraphics(createGraphicsAutoState(ceiling));
  }, [ceiling]);
  const activeProfile = autoGraphics.profile;
  const spec = GRAPHICS_SPECS[activeProfile];
  const lowFx = spec.lowFx || game.extra.reduced;
  const shadowMapSize = spec.shadowMapSize;
  const playersCount = useUI((s) => s.players);
  const onlineRole = useUI((s) => s.onlineRole);
  const splitPref = useUI((s) => s.splitScreen);
  const splitActive = isSplitScreenActive(game.level.mode, playersCount, onlineRole, splitPref);
  const effectiveDpr = resolveProfileDpr(activeProfile, deviceDpr, splitActive);
  const production = !game.level.mode || game.level.mode === "production";
  runtime.game = game;
  runtime.splitActive = splitActive;
  runtime.graphicsProfile = activeProfile;
  useEffect(() => {
    runtime.game = game;
    runtime.splitActive = splitActive;
    installDebug(game);
    return () => {
      clearEdgeArrows();
      if (runtime.game === game) runtime.game = null;
    };
  }, [game, splitActive]);
  return (
    <div
      ref={wrapper}
      className="absolute inset-0 isolate z-0"
      onClick={(event) => {
        const ui = useUI.getState();
        const localTerminalOpen =
          ui.onlineRole !== null
            ? Boolean(game.logistics.delivery.terminalUsers[ui.viewPlayer])
            : game.logistics.delivery.terminalUsers.some(Boolean);
        if (
          game.level.mode === "warehouse" &&
          event.target instanceof HTMLCanvasElement &&
          !ui.paused &&
          !localTerminalOpen
        )
          void event.target.requestPointerLock();
      }}
    >
      <Canvas
        shadows="percentage"
        dpr={effectiveDpr}
        camera={{ fov: 34, near: 0.5, far: 400 }}
        gl={{
          antialias: false,
          powerPreference: "high-performance",
          stencil: false,
          toneMapping: THREE.ACESFilmicToneMapping,
        }}
      >
        <PerformanceMonitor
          ms={200}
          iterations={5}
          flipflops={Infinity}
          onDecline={() => {
            const now = performance.now();
            setAutoGraphics((cur) => stepGraphicsAutoState(cur, "decline", now));
          }}
          onIncline={() => {
            const now = performance.now();
            setAutoGraphics((cur) => stepGraphicsAutoState(cur, "incline", now));
          }}
        />
        <color attach="background" args={["#1d2329"]} />
        <fog
          attach="fog"
          args={[
            "#1d2329",
            game.level.mode === "warehouse" ? 68 : 180,
            game.level.mode === "warehouse" ? 175 : 320,
          ]}
        />
        {splitActive ? <SplitCameraRig game={game} /> : <CameraRig game={game} />}
        <hemisphereLight args={["#dfe9f5", "#4a4033", 0.45]} />
        <SunLight game={game} shadowMapSize={shadowMapSize} />
        <Environment resolution={64} frames={1}>
          <Lightformer
            intensity={0.9}
            position={[0, 6, 0]}
            rotation-x={Math.PI / 2}
            scale={[12, 12, 1]}
          />
          {/* overhead fluorescent tubes: long reflections on metal benches and the forklift */}
          {[-3, 0, 3].map((x) => (
            <Lightformer
              key={x}
              form="rect"
              intensity={2.2}
              color="#f4f8ff"
              position={[x, 5, 0]}
              rotation-x={Math.PI / 2}
              scale={[0.5, 10, 1]}
            />
          ))}
          <Lightformer
            intensity={0.7}
            color="#9cc7ff"
            position={[-6, 2, 2]}
            rotation-y={Math.PI / 2}
            scale={[20, 2, 1]}
          />
          <Lightformer
            intensity={0.6}
            color="#ffc78a"
            position={[6, 2, -2]}
            rotation-y={-Math.PI / 2}
            scale={[20, 2, 1]}
          />
        </Environment>
        {production ? (
          <LevelStatic game={game} />
        ) : (
          <Suspense fallback={null}>
            <LogisticsScene game={game} />
          </Suspense>
        )}
        <ForkliftView />
        <Fx game={game} />
        <EventArrowView lowFx={lowFx} splitActive={splitActive} />
        {production && <ItemsView />}
        <Dust game={game} lowFx={lowFx || splitActive} />
        <Suspense fallback={null}>
          {production && <StationModels game={game} />}
          <EvolutionScene game={game} lowFx={lowFx} />
          <PlayersView count={game.players.length} splitActive={splitActive} lowFx={lowFx} />
          <ReadySignal wrapper={wrapper} />
        </Suspense>
        <Stepper game={game} />
        <DebugScene />
        {isPerfEnabled() && <PerfProbe />}
        {!splitActive && <PostFx quality={lowFx ? "baixa" : activeProfile} />}
      </Canvas>
    </div>
  );
}
