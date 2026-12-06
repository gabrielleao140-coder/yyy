import { Sparkles } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { requiredEpi } from "../epi";
import type { LightZone } from "../lighting";
import { T } from "../sim/constants";
import { manualTime, type Game } from "../sim/game";
import type { DockCycle } from "../sim/evolution";
import { stationMissingItem } from "../sim/hints";
import type { ItemKind, Tile } from "../sim/types";
import { MODELS, useFitted } from "./models";
import {
  freezeStaticTransform,
  freezeSubtree,
  mergeColoredBoxes,
  mergeGeometryParts,
} from "./geometryMerge";
import { kanbanMissingTexture, signTexture } from "./textures";
import { runtime } from "./runtime";
import { useUI } from "../store";
import { hasPowerPanelIssue, panelIndicatorState, panelLeverAngle } from "./characterAction";

// Shared scene palette; no DOM style colours are introduced here.
const PALETTE = {
  metal: "#879da4",
  dark: "#263035",
  cyan: "#39dacf",
  red: "#ff463d",
  white: "#effbff",
  yellow: "#f5c518",
  shade: "#05070a",
};

const BAR_BG = new THREE.PlaneGeometry(0.58, 0.11);
const BAR_FG = new THREE.PlaneGeometry(0.52, 0.065);
const BAR_BG_MAT = new THREE.MeshBasicMaterial({ color: "#15181b", depthTest: false });
const BAR_FG_MATS = new Map<string, THREE.MeshBasicMaterial>();
function barFgMat(color: string) {
  let m = BAR_FG_MATS.get(color);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, depthTest: false });
    BAR_FG_MATS.set(color, m);
  }
  return m;
}

const BOX_PART_GEO_CACHE = new Map<string, THREE.BoxGeometry>();
function getBoxGeo(w: number, h: number, d: number): THREE.BoxGeometry {
  const key = `${w}x${h}x${d}`;
  let g = BOX_PART_GEO_CACHE.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    BOX_PART_GEO_CACHE.set(key, g);
  }
  return g;
}
const BOX_PART_MAT_CACHE = new Map<string, THREE.MeshStandardMaterial>();
function getBoxMat(color: string): THREE.MeshStandardMaterial {
  let m = BOX_PART_MAT_CACHE.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.4 });
    BOX_PART_MAT_CACHE.set(color, m);
  }
  return m;
}
const SPRITE_MAT_CACHE = new Map<string, THREE.SpriteMaterial>();
function getSpriteMat(tex: THREE.Texture, depthTest = true): THREE.SpriteMaterial {
  const key = `${tex.uuid}:${depthTest ? 1 : 0}`;
  let m = SPRITE_MAT_CACHE.get(key);
  if (!m) {
    m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest });
    SPRITE_MAT_CACHE.set(key, m);
  }
  return m;
}
const WARN_MAT_CACHE = new Map<THREE.Texture, THREE.MeshBasicMaterial>();
function getWarnMat(tex: THREE.Texture): THREE.MeshBasicMaterial {
  let m = WARN_MAT_CACHE.get(tex);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false });
    WARN_MAT_CACHE.set(tex, m);
  }
  return m;
}

const LAMP_GEO = new THREE.BoxGeometry(0.6, 0.05, 0.16);
const SHADE_GEO = new THREE.CircleGeometry(1.25, 16);
const RING_GEO = new THREE.RingGeometry(0.42, 0.46, 20);
const WARN_GEO = new THREE.PlaneGeometry(0.65, 0.24);
const MISSING_GEO = new THREE.PlaneGeometry(0.92, 0.4);
const SCANNER_BEAM_GEO = new THREE.BoxGeometry(0.025, 1.3, 0.8);
const PANEL_LED_GEO = new THREE.SphereGeometry(0.036, 10, 8);
const VEHICLE_BEACON_GEO = new THREE.SphereGeometry(0.055, 8, 8);
const VEHICLE_BEACON_MAT = new THREE.MeshStandardMaterial({
  color: PALETTE.yellow,
  emissive: PALETTE.yellow,
  emissiveIntensity: 2,
});
const PLANE_FUSELAGE_GEO = new THREE.CapsuleGeometry(0.42, 2.7, 5, 16);
const PLANE_FUSELAGE_MAT = new THREE.MeshStandardMaterial({
  color: PALETTE.white,
  roughness: 0.35,
});
const PLANE_FLOATS_GEO = (() => {
  const c = new THREE.CylinderGeometry(0.15, 0.15, 0.7, 12);
  const g = mergeGeometryParts([
    { geometry: c, x: 0.7, y: 0.65, z: -1.1, rz: Math.PI / 2 },
    { geometry: c, x: 0.7, y: 0.65, z: 1.1, rz: Math.PI / 2 },
  ]);
  c.dispose();
  return g;
})();
const RAIL_WHEELS_GEO = (() => {
  const w = new THREE.CylinderGeometry(0.25, 0.25, 0.12, 12);
  const g = mergeGeometryParts([
    { geometry: w, x: -1, y: 0.3, z: -0.5, rx: Math.PI / 2 },
    { geometry: w, x: -1, y: 0.3, z: 0.5, rx: Math.PI / 2 },
    { geometry: w, x: 1.4, y: 0.3, z: -0.5, rx: Math.PI / 2 },
    { geometry: w, x: 1.4, y: 0.3, z: 0.5, rx: Math.PI / 2 },
  ]);
  w.dispose();
  return g;
})();
const DARK_SIMPLE_MAT = new THREE.MeshStandardMaterial({ color: PALETTE.dark });
const RAIL_TRACK_GEO = mergeColoredBoxes([
  { x: 3.4, y: 0.025, z: -0.5, w: 7, h: 0.05, d: 0.08, color: PALETTE.dark },
  { x: 3.4, y: 0.025, z: 0.5, w: 7, h: 0.05, d: 0.08, color: PALETTE.dark },
  ...Array.from({ length: 12 }, (_, i) => ({
    x: 0.2 + i * 0.6,
    y: 0.01,
    z: 0,
    w: 0.13,
    h: 0.03,
    d: 1.4,
    color: PALETTE.metal,
  })),
]);
const VERTEX_BOX_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.45,
  metalness: 0.4,
});

// Compute exact world offset of the hinged open door (group at [-0.36, 0.94, 0.16], rotY = -2.05, child at [0.29, 0, 0])
const PANEL_STATIC_GEO = (() => {
  const doorAngle = -2.05;
  const dx = Math.cos(doorAngle) * 0.29;
  const dz = -Math.sin(doorAngle) * 0.29;
  return mergeColoredBoxes([
    { x: 0, y: 0.22, z: -0.04, w: 0.32, h: 0.44, d: 0.24, color: "#4e585f" },
    { x: 0, y: 0.94, z: -0.06, w: 0.72, h: 1.0, d: 0.2, color: "#95a0a8" },
    { x: 0, y: 0.94, z: 0.05, w: 0.58, h: 0.86, d: 0.04, color: "#5f6a72" },
    { x: -0.33, y: 0.94, z: 0.09, w: 0.06, h: 1.0, d: 0.14, color: "#a7b1b8" },
    { x: 0.33, y: 0.94, z: 0.09, w: 0.06, h: 1.0, d: 0.14, color: "#a7b1b8" },
    { x: 0, y: 1.41, z: 0.09, w: 0.72, h: 0.06, d: 0.14, color: "#a7b1b8" },
    { x: 0, y: 0.47, z: 0.09, w: 0.72, h: 0.06, d: 0.14, color: "#a7b1b8" },
    {
      x: -0.36 + dx,
      y: 0.94,
      z: 0.16 + dz,
      w: 0.58,
      h: 0.94,
      d: 0.035,
      color: "#8d98a1",
      ry: doorAngle,
    },
    { x: -0.17, y: 1.24, z: 0.1, w: 0.11, h: 0.09, d: 0.07, color: "#889199" },
    { x: 0, y: 1.24, z: 0.1, w: 0.11, h: 0.09, d: 0.07, color: "#6f7880" },
    { x: 0.17, y: 1.24, z: 0.1, w: 0.11, h: 0.09, d: 0.07, color: PALETTE.yellow },
    { x: -0.17, y: 1.09, z: 0.1, w: 0.11, h: 0.09, d: 0.07, color: "#7d868e" },
    { x: 0, y: 1.09, z: 0.1, w: 0.11, h: 0.09, d: 0.07, color: PALETTE.red },
    { x: 0.17, y: 1.09, z: 0.1, w: 0.11, h: 0.09, d: 0.07, color: PALETTE.yellow },
    { x: -0.05, y: 0.74, z: 0.09, w: 0.04, h: 0.44, d: 0.04, color: PALETTE.red },
    { x: 0.05, y: 0.74, z: 0.09, w: 0.04, h: 0.44, d: 0.04, color: PALETTE.yellow },
    { x: 0, y: 0.74, z: 0.13, w: 0.22, h: 0.26, d: 0.12, color: "#bcc4cb" },
  ]);
})();

const PANEL_LEVER_GEO = (() => {
  const arm = new THREE.BoxGeometry(0.032, 0.036, 0.19);
  const bar = new THREE.BoxGeometry(0.22, 0.048, 0.055);
  const g = mergeGeometryParts([
    { geometry: arm, x: -0.08, y: 0, z: 0.09 },
    { geometry: arm, x: 0.08, y: 0, z: 0.09 },
    { geometry: bar, x: 0, y: 0, z: 0.19 },
  ]);
  arm.dispose();
  bar.dispose();
  return g;
})();
const PANEL_LEVER_MAT = new THREE.MeshStandardMaterial({ color: "#e53935", roughness: 0.35 });

function CircularProgress({
  fraction,
  position,
  color = PALETTE.cyan,
}: {
  fraction: () => number;
  position: [number, number, number];
  color?: string;
}) {
  const root = useRef<THREE.Group>(null);
  const fill = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => barFgMat(color), [color]);
  const didSync = useRef(false);
  useFrame(({ camera }) => {
    if (!root.current || !fill.current) return;
    if (didSync.current && !runtime.sceneActive) return;
    const f = Math.min(1, fraction());
    const vis = f > 0;
    if (!vis && !root.current.visible && didSync.current) return;
    didSync.current = true;
    if (root.current.visible !== vis) root.current.visible = vis;
    if (vis) {
      root.current.quaternion.copy(camera.quaternion);
      const clamped = Math.max(0.01, f);
      fill.current.scale.x = clamped;
      fill.current.position.x = -0.26 * (1 - clamped);
    }
  });
  return (
    <group ref={root} position={position} visible={false}>
      <mesh ref={freezeStaticTransform} geometry={BAR_BG} material={BAR_BG_MAT} />
      <mesh ref={fill} geometry={BAR_FG} material={mat} position={[0, 0, 0.001]} />
    </group>
  );
}
function Luminaire({ zone, lowFx }: { zone: LightZone; lowFx: boolean }) {
  const lamp = useRef<THREE.MeshStandardMaterial>(null);
  const shade = useRef<THREE.MeshBasicMaterial>(null);
  const lastValue = useRef(-1);
  const lastBlackout = useRef<boolean | null>(null);
  const blinkingRef = useRef(false);
  const [blinking, setBlinking] = useState(false);
  const didSync = useRef(false);
  useFrame(({ clock }, dt) => {
    const g = runtime.game;
    if (!g) return;
    if (didSync.current && !runtime.sceneActive) return;
    const current = g.extra.zones[zone.id];
    if (!current) return;
    const blackout = g.extra.blackout > 0;
    const isBlinking = current.state === "piscando";
    const value = blackout
      ? 0.12
      : current.state === "acesa"
        ? 1
        : current.state === "apagada"
          ? 0.08
          : current.state === "fraca"
            ? 0.35
            : g.extra.reduced
              ? 0.6
              : 0.55 + Math.sin(clock.elapsedTime * 8) * 0.25;
    const nextBlink = !lowFx && !g.extra.reduced && isBlinking;
    const targetOpacity = (1 - value) * 0.55;
    if (
      didSync.current &&
      !isBlinking &&
      value === lastValue.current &&
      blackout === lastBlackout.current &&
      nextBlink === blinkingRef.current &&
      (!shade.current || shade.current.opacity === targetOpacity)
    ) {
      return;
    }
    didSync.current = true;
    if (lamp.current) {
      if (value !== lastValue.current) {
        lastValue.current = value;
        lamp.current.emissiveIntensity = value * 2;
      }
      if (blackout !== lastBlackout.current) {
        lastBlackout.current = blackout;
        lamp.current.color.set(blackout ? PALETTE.red : PALETTE.white);
        lamp.current.emissive.set(blackout ? PALETTE.red : PALETTE.white);
      }
    }
    if (shade.current) {
      if (Math.abs(targetOpacity - shade.current.opacity) > 0.002) {
        shade.current.opacity += (targetOpacity - shade.current.opacity) * Math.min(1, dt * 4);
      } else if (shade.current.opacity !== targetOpacity) {
        shade.current.opacity = targetOpacity;
      }
    }
    if (nextBlink !== blinkingRef.current) {
      blinkingRef.current = nextBlink;
      setBlinking(nextBlink);
    }
  });
  return (
    <group ref={freezeStaticTransform} position={[zone.x, 0, zone.z]}>
      <mesh ref={freezeStaticTransform} geometry={LAMP_GEO} position={[0, 2.65, 0]}>
        <meshStandardMaterial
          ref={lamp}
          color={PALETTE.white}
          emissive={PALETTE.white}
          emissiveIntensity={2}
        />
      </mesh>
      <mesh
        ref={freezeStaticTransform}
        geometry={SHADE_GEO}
        position={[0, 2.1, 0]}
        rotation-x={-Math.PI / 2}
        renderOrder={12}
      >
        <meshBasicMaterial
          ref={shade}
          color={PALETTE.shade}
          transparent
          opacity={0}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      {blinking && (
        <group ref={freezeStaticTransform} position={[0, 2.7, 0]}>
          <Sparkles count={4} scale={0.5} speed={1.5} size={3} color={PALETTE.yellow} />
        </group>
      )}
    </group>
  );
}
function StationJuice({ tile, lowFx }: { tile: Tile; lowFx: boolean }) {
  const warning = useRef<THREE.Group>(null);
  const missingGroup = useRef<THREE.Group>(null);
  const missingMat = useRef<THREE.MeshBasicMaterial>(null);
  const lastMissing = useRef<ItemKind | null>(null);
  const glow = useRef<THREE.MeshStandardMaterial>(null);
  const lastGlow = useRef(-1);
  const workingRef = useRef(false);
  const [working, setWorking] = useState(false);
  const slot = requiredEpi(tile.kind);
  const warnMat = useMemo(
    () =>
      slot
        ? getWarnMat(
            signTexture(
              slot === "luvas" ? "LUVAS" : slot === "mascara" ? "MÁSCARA" : "BOTAS",
              PALETTE.dark,
              PALETTE.yellow,
            ),
          )
        : null,
    [slot],
  );
  const didSync = useRef(false);
  const cachedMissing = useRef<ItemKind | null>(null);
  const lastMissingItemsVer = useRef(-1);
  const lastMissingOrdersLen = useRef(-1);
  const lastMissingHeadOrder = useRef(-1);
  const lastMissingDockCargo = useRef(-1);
  const lastMissingKanbanLv = useRef(-1);
  const lastMissingNeeded = useRef<string | null | undefined>(undefined);
  const lastMissingTileState = useRef("");
  const lastMissingItem1 = useRef(-1);
  const lastMissingItem2 = useRef(-1);
  const lastMissingPhase = useRef("");
  const lastMissingCheckT = useRef(-1);
  useFrame(({ camera, clock }) => {
    const g = runtime.game;
    if (!g) return;
    if (didSync.current && !runtime.sceneActive) return;
    didSync.current = true;
    const isWorking = tile.state === "working";
    if (isWorking !== workingRef.current) {
      workingRef.current = isWorking;
      setWorking(isWorking);
    }
    if (warning.current) {
      let showWarn = false;
      if (slot) {
        for (let i = 0; i < g.players.length; i++) {
          const p = g.players[i]!;
          const dx = p.pos.x - tile.x;
          const dz = p.pos.z - tile.z;
          if (dx * dx + dz * dz < 2.25 && !g.extra.workers[p.id]?.equipment[slot]) {
            showWarn = true;
            break;
          }
        }
      }
      if (warning.current.visible !== showWarn) warning.current.visible = showWarn;
      if (showWarn) warning.current.quaternion.copy(camera.quaternion);
    }
    if (missingGroup.current) {
      let missing: ItemKind | null = null;
      if (
        g.phase === "playing" &&
        (!g.level.mode || g.level.mode === "production") &&
        g.extra.modules.kanban >= 3 &&
        tile.state !== "jammed"
      ) {
        let dockCargoCount = 0;
        const docks = g.extra.docks;
        for (let i = 0; i < docks.length; i++) dockCargoCount += docks[i]!.cargo.length;
        const headOrder = g.orders[0]?.id ?? -1;
        const item1 = tile.item?.id ?? -1;
        const item2 = tile.item2?.id ?? -1;
        const now = clock.elapsedTime;
        const dirty =
          lastMissingPhase.current !== g.phase ||
          lastMissingItemsVer.current !== g.itemsVersion ||
          lastMissingOrdersLen.current !== g.orders.length ||
          lastMissingHeadOrder.current !== headOrder ||
          lastMissingDockCargo.current !== dockCargoCount ||
          lastMissingKanbanLv.current !== g.extra.modules.kanban ||
          lastMissingNeeded.current !== g.extra.kanban.needed ||
          lastMissingTileState.current !== tile.state ||
          lastMissingItem1.current !== item1 ||
          lastMissingItem2.current !== item2 ||
          now - lastMissingCheckT.current >= 0.25;
        if (dirty) {
          lastMissingPhase.current = g.phase;
          lastMissingItemsVer.current = g.itemsVersion;
          lastMissingOrdersLen.current = g.orders.length;
          lastMissingHeadOrder.current = headOrder;
          lastMissingDockCargo.current = dockCargoCount;
          lastMissingKanbanLv.current = g.extra.modules.kanban;
          lastMissingNeeded.current = g.extra.kanban.needed;
          lastMissingTileState.current = tile.state;
          lastMissingItem1.current = item1;
          lastMissingItem2.current = item2;
          lastMissingCheckT.current = now;
          cachedMissing.current = stationMissingItem(g, tile);
        }
        missing = cachedMissing.current;
      } else {
        cachedMissing.current = null;
      }
      const showMissing = Boolean(missing);
      if (missingGroup.current.visible !== showMissing) missingGroup.current.visible = showMissing;
      if (missing) {
        if (missing !== lastMissing.current) {
          lastMissing.current = missing;
          if (missingMat.current) {
            missingMat.current.map = kanbanMissingTexture(missing);
            missingMat.current.needsUpdate = true;
          }
        }
        missingGroup.current.quaternion.copy(camera.quaternion);
        missingGroup.current.position.y =
          2.6 + (g.extra.reduced ? 0 : Math.sin(clock.elapsedTime * 5) * 0.04);
        if (missingMat.current) {
          missingMat.current.opacity = g.extra.reduced
            ? 0.94
            : 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 7));
        }
      }
    }
    if (glow.current) {
      const nextGlow = isWorking
        ? g.extra.reduced
          ? 0.6
          : 1.4 + Math.sin(clock.elapsedTime * 4) * 0.3
        : 0.1;
      if (nextGlow !== lastGlow.current) {
        lastGlow.current = nextGlow;
        glow.current.emissiveIntensity = nextGlow;
      }
    }
  });
  return (
    <group ref={freezeStaticTransform} position={[tile.x, 0, tile.z]}>
      <CircularProgress
        position={[0.4, 1.9, 0]}
        fraction={() => (tile.state === "working" ? tile.progress / manualTime(tile) : 0)}
      />
      <mesh
        ref={freezeStaticTransform}
        geometry={RING_GEO}
        position={[0, 0.93, 0]}
        rotation-x={-Math.PI / 2}
      >
        <meshStandardMaterial
          ref={glow}
          color={PALETTE.cyan}
          emissive={PALETTE.cyan}
          emissiveIntensity={0.1}
        />
      </mesh>
      {slot && warnMat && (
        <group ref={warning} position={[0, 2.3, 0]} visible={false}>
          <mesh ref={freezeStaticTransform} geometry={WARN_GEO} material={warnMat} />
        </group>
      )}
      {(tile.kind === "press" || tile.kind === "weld" || tile.kind === "assembly") && (
        <group ref={missingGroup} position={[0, 2.6, 0]} visible={false}>
          <mesh ref={freezeStaticTransform} geometry={MISSING_GEO} renderOrder={15}>
            <meshBasicMaterial ref={missingMat} transparent depthTest={false} />
          </mesh>
        </group>
      )}
      {!lowFx && working && tile.kind === "press" && (
        <group position={[0, 1.4, 0]}>
          <Sparkles
            count={runtime.game?.extra.reduced ? 4 : 8}
            scale={[0.6, 0.9, 0.6]}
            speed={0.4}
            size={5}
            opacity={0.3}
            color={PALETTE.white}
          />
        </group>
      )}
    </group>
  );
}
function BoxPart({
  position,
  size,
  color = PALETTE.metal,
  castShadow = true,
}: {
  position: [number, number, number];
  size: [number, number, number];
  color?: string;
  castShadow?: boolean;
}) {
  const geo = useMemo(() => getBoxGeo(size[0], size[1], size[2]), [size]);
  const mat = useMemo(() => getBoxMat(color), [color]);
  return (
    <mesh
      ref={freezeStaticTransform}
      position={position}
      castShadow={castShadow}
      geometry={geo}
      material={mat}
    />
  );
}
function Vehicle({
  game,
  dock,
  index,
  lowFx,
}: {
  game: Game;
  dock: DockCycle;
  index: number;
  lowFx: boolean;
}) {
  const fitted = useFitted(MODELS.truck, { footprint: 2.6 });
  const truck = useMemo(() => fitted.object.clone(true), [fitted]);
  const root = useRef<THREE.Group>(null);
  const scanner = useRef<THREE.Mesh>(null);
  const confettiRef = useRef(false);
  const [showConfetti, setShowConfetti] = useState(false);
  const tile = game.tiles[dock.tile];
  const modal = game.level.logistics?.modal ?? "rodoviario";
  const signMat = useMemo(
    () => getSpriteMat(signTexture(`${dock.name.toUpperCase()} · IoT`, PALETTE.dark, PALETTE.cyan)),
    [dock.name],
  );
  const didSync = useRef(false);
  useFrame(() => {
    const g = runtime.game;
    const d = g?.extra.docks[index];
    if (!root.current || !d) return;
    if (didSync.current && !runtime.sceneActive) return;
    const vis = d.active;
    if (!vis && !root.current.visible && didSync.current) return;
    didSync.current = true;
    // Yard-only route: reverse in from the outer lane (+x), drive straight out to +x. Never toward the hall.
    const off =
      d.phase === "departing"
        ? Math.max(0, 2 - d.left) * 5
        : d.phase === "arriving"
          ? Math.max(0, d.left) * 5
          : 0;
    root.current.position.x = off;
    const shown = vis && off < 9;
    if (root.current.visible !== shown) root.current.visible = shown;
    if (scanner.current) {
      const scanVis = d.phase === "boarding";
      if (scanner.current.visible !== scanVis) scanner.current.visible = scanVis;
    }
    const nextConfetti = d.phase === "departing" && d.left > 1.2 && !g?.extra.reduced && !lowFx;
    if (nextConfetti !== confettiRef.current) {
      confettiRef.current = nextConfetti;
      setShowConfetti(nextConfetti);
    }
  });
  const scannerMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: PALETTE.cyan,
        transparent: true,
        opacity: game.extra.reduced ? 0.1 : 0.3,
        depthWrite: false,
      }),
    [game.extra.reduced],
  );
  if (!tile) return null;
  return (
    <group ref={freezeStaticTransform} position={[tile.x + 2, 0, tile.z]}>
      <BoxPart position={[-0.5, 0.25, 0]} size={[2.6, 0.4, 0.7]} color={PALETTE.dark} />
      <mesh
        ref={scanner}
        position={[-1.1, 1.2, 0]}
        visible={false}
        geometry={SCANNER_BEAM_GEO}
        material={scannerMat}
      />
      <sprite
        ref={freezeStaticTransform}
        position={[-1.3, 2.6, 0]}
        scale={[1.25, 0.3, 1]}
        material={signMat}
      />
      <CircularProgress
        position={[-1, 2, 0]}
        color={PALETTE.yellow}
        fraction={() => {
          const d = runtime.game?.extra.docks[index];
          return d?.phase === "boarding" ? d.left / d.window : 0;
        }}
      />
      {showConfetti && (
        <group position={[-0.7, 1.7, 0]}>
          <Sparkles count={14} scale={[2, 1.5, 1]} speed={1.5} size={5} color={PALETTE.cyan} />
        </group>
      )}
      {modal === "ferroviario" && (
        <mesh ref={freezeStaticTransform} geometry={RAIL_TRACK_GEO} material={VERTEX_BOX_MAT} />
      )}
      <group ref={root}>
        {modal === "rodoviario" ? (
          <primitive ref={freezeSubtree} object={truck} rotation-y={Math.PI / 2} />
        ) : modal === "ferroviario" ? (
          <>
            <BoxPart
              position={[0.3, 1, 0]}
              size={[3.5, 1.5, 1.1]}
              color={index % 2 ? PALETTE.cyan : PALETTE.yellow}
            />
            <mesh
              ref={freezeStaticTransform}
              geometry={RAIL_WHEELS_GEO}
              material={DARK_SIMPLE_MAT}
            />
            <BoxPart position={[0.3, 1.85, 0]} size={[3.6, 0.15, 1.2]} color={PALETTE.dark} />
          </>
        ) : (
          <>
            <mesh
              ref={freezeStaticTransform}
              position={[0.7, 1, 0]}
              rotation-z={Math.PI / 2}
              geometry={PLANE_FUSELAGE_GEO}
              material={PLANE_FUSELAGE_MAT}
            />
            <BoxPart position={[0.5, 0.9, 0]} size={[1, 0.08, 3.5]} color={PALETTE.metal} />
            <BoxPart position={[-0.8, 1.45, 0]} size={[0.7, 0.8, 0.1]} color={PALETTE.cyan} />
            <BoxPart position={[-0.8, 1, 0]} size={[0.7, 0.08, 1.5]} color={PALETTE.cyan} />
            <mesh
              ref={freezeStaticTransform}
              geometry={PLANE_FLOATS_GEO}
              material={DARK_SIMPLE_MAT}
            />
            <BoxPart
              position={[1.75, 1.15, 0]}
              size={[0.2, 0.18, 0.5]}
              color={PALETTE.dark}
              castShadow={false}
            />
          </>
        )}
        <mesh
          ref={freezeStaticTransform}
          position={[1.4, 0.7, 0.48]}
          geometry={VEHICLE_BEACON_GEO}
          material={VEHICLE_BEACON_MAT}
        />
      </group>
    </group>
  );
}
function ElectricalPanel({
  tile,
  showLabel,
  sign,
  lowFx,
}: {
  tile: Tile;
  showLabel: boolean;
  sign: THREE.Texture;
  lowFx: boolean;
}) {
  const leverRef = useRef<THREE.Group>(null);
  const redLedRef = useRef<THREE.MeshStandardMaterial>(null);
  const greenLedRef = useRef<THREE.MeshStandardMaterial>(null);
  const flashRef = useRef<THREE.PointLight>(null);
  const wasIssueRef = useRef(false);
  const burstLeftRef = useRef(0);
  const burstVisibleRef = useRef(false);
  const lastIndicatorRef = useRef<"red" | "green" | "">("");
  const [showBurst, setShowBurst] = useState(false);
  const didSync = useRef(false);

  useFrame((state, delta) => {
    const g = runtime.game;
    if (!g) return;
    if (didSync.current && !runtime.sceneActive) return;
    const dt = Math.min(delta, 0.05);
    let hasIssue = g.extra.blackout > 0;
    if (!hasIssue) {
      const zones = g.extra.zones;
      for (let i = 0; i < zones.length; i++) {
        if (zones[i]!.strikes > 0) {
          hasIssue = true;
          break;
        }
      }
    }
    if (
      didSync.current &&
      !hasIssue &&
      !wasIssueRef.current &&
      burstLeftRef.current === 0 &&
      lastIndicatorRef.current === "green"
    ) {
      return;
    }
    didSync.current = true;
    const reduced = g.extra.reduced;

    if (wasIssueRef.current && !hasIssue) {
      burstLeftRef.current = 0.45;
    }
    wasIssueRef.current = hasIssue;

    if (burstLeftRef.current > 0) {
      burstLeftRef.current = Math.max(0, burstLeftRef.current - dt);
    }
    const burstFrac = burstLeftRef.current / 0.45;
    const nextBurst = !lowFx && burstFrac > 0;
    if (nextBurst !== burstVisibleRef.current) {
      burstVisibleRef.current = nextBurst;
      setShowBurst(nextBurst);
    }
    if (flashRef.current) {
      flashRef.current.intensity = !lowFx && !reduced && burstFrac > 0 ? burstFrac * 4.5 : 0;
    }

    if (leverRef.current) {
      leverRef.current.rotation.x = panelLeverAngle(
        hasIssue,
        g.extra.panelRepair,
        T.PANEL_REPAIR_TIME,
      );
    }

    const indicator = panelIndicatorState(hasIssue);
    const indicatorChanged = indicator !== lastIndicatorRef.current;
    if (indicatorChanged) lastIndicatorRef.current = indicator;
    if (redLedRef.current) {
      const pulse =
        indicator === "red"
          ? reduced
            ? 1.8
            : 1.6 + Math.sin(state.clock.elapsedTime * 7) * 0.7
          : 0.08;
      redLedRef.current.emissiveIntensity = pulse;
      if (indicatorChanged) {
        redLedRef.current.color.set(indicator === "red" ? PALETTE.red : "#552020");
      }
    }
    if (greenLedRef.current && indicatorChanged) {
      greenLedRef.current.emissiveIntensity = indicator === "green" ? 2.2 : 0.08;
      greenLedRef.current.color.set(indicator === "green" ? "#3ecf8e" : "#1c3d2d");
    }
  });

  return (
    <group ref={freezeStaticTransform} position={[tile.x, 0, tile.z]}>
      <mesh
        ref={freezeStaticTransform}
        geometry={PANEL_STATIC_GEO}
        material={VERTEX_BOX_MAT}
        castShadow
      />

      {/* Red & Green status LEDs on top bezel */}
      <mesh ref={freezeStaticTransform} position={[-0.14, 1.41, 0.17]} geometry={PANEL_LED_GEO}>
        <meshStandardMaterial ref={redLedRef} color={PALETTE.red} emissive={PALETTE.red} />
      </mesh>
      <mesh ref={freezeStaticTransform} position={[0.14, 1.41, 0.17]} geometry={PANEL_LED_GEO}>
        <meshStandardMaterial ref={greenLedRef} color="#3ecf8e" emissive="#3ecf8e" />
      </mesh>

      {/* Synchronized Red Lever */}
      <group ref={leverRef} position={[0, 0.74, 0.19]}>
        <mesh ref={freezeStaticTransform} geometry={PANEL_LEVER_GEO} material={PANEL_LEVER_MAT} />
      </group>

      {showBurst && (
        <group position={[0, 0.82, 0.34]}>
          <Sparkles
            count={runtime.game?.extra.reduced ? 4 : 14}
            scale={[0.55, 0.55, 0.4]}
            speed={3.2}
            size={4.5}
            color="#55e6ff"
          />
        </group>
      )}
      <pointLight
        ref={flashRef}
        position={[0, 1.0, 0.52]}
        color="#d8f6ff"
        intensity={0}
        distance={5}
        decay={2}
      />

      <CircularProgress
        position={[0, 2.0, 0]}
        fraction={() => (runtime.game?.extra.panelRepair ?? 0) / T.PANEL_REPAIR_TIME}
      />
      {showLabel && (
        <sprite
          ref={freezeStaticTransform}
          position={[0, 1.72, 0]}
          scale={[1.05, 0.33, 1]}
          renderOrder={10}
          material={getSpriteMat(sign, false)}
        />
      )}
    </group>
  );
}

const STATION_KINDS = new Set(["press", "weld", "assembly", "packer", "labeler"]);

export function EvolutionScene({ game, lowFx = false }: { game: Game; lowFx?: boolean }) {
  const showLabels = useUI((s) => !s.paused && s.screen === "game");
  const signs = useMemo(
    () => ({
      cabinet: signTexture("EPIs", "#15181b", PALETTE.cyan),
      panel: signTexture("Quadro elétrico", "#15181b", PALETTE.cyan),
    }),
    [],
  );
  const { stationTiles, panelAndCabinetTiles } = useMemo(
    () => ({
      stationTiles: game.tiles.filter((t) => STATION_KINDS.has(t.kind)),
      panelAndCabinetTiles: game.tiles.filter((t) => t.kind === "cabinet" || t.kind === "panel"),
    }),
    [game.tiles],
  );
  const isProd = !game.level.mode || game.level.mode === "production";
  return (
    <group>
      {game.extra.zones.map((zone) => (
        <Luminaire key={zone.id} zone={zone} lowFx={lowFx} />
      ))}
      {isProd &&
        stationTiles.map((t) => <StationJuice key={`${t.x},${t.z}`} tile={t} lowFx={lowFx} />)}
      {isProd &&
        game.extra.docks.map((d, i) => (
          <Vehicle key={d.tile} game={game} dock={d} index={i} lowFx={lowFx} />
        ))}
      {panelAndCabinetTiles.map((t) =>
        t.kind === "panel" ? (
          <ElectricalPanel
            key={`${t.x},${t.z}`}
            tile={t}
            showLabel={showLabels}
            sign={signs.panel}
            lowFx={lowFx}
          />
        ) : (
          <group key={`${t.x},${t.z}`} ref={freezeStaticTransform} position={[t.x, 0, t.z]}>
            <BoxPart position={[0, 0.7, 0]} size={[0.7, 1.4, 0.5]} color={PALETTE.cyan} />
            {showLabels && (
              <sprite
                ref={freezeStaticTransform}
                position={[0, 1.65, 0]}
                scale={[0.8, 0.25, 1]}
                renderOrder={10}
                material={getSpriteMat(signs.cabinet, false)}
              />
            )}
          </group>
        ),
      )}
    </group>
  );
}
