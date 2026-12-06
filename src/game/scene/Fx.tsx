import { Billboard } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { T } from "../sim/constants";
import { pressLimitsFor } from "../sim/difficulty";
import { type Game, manualTime } from "../sim/game";
import type { Tile } from "../sim/types";
import { freezeStaticTransform } from "./geometryMerge";
import { runtime } from "./runtime";
import { iconTexture, oilTexture } from "./textures";

const MACHINES = new Set(["press", "weld", "assembly", "packer", "labeler"]);

const FX_BAR_BG_GEO = new THREE.PlaneGeometry(0.72, 0.14);
const FX_BAR_FILL_GEO = new THREE.PlaneGeometry(0.64, 0.08);
const FX_BAR_BG_MAT = new THREE.MeshBasicMaterial({ color: "#15181b" });
const OIL_PLANE_GEO = new THREE.PlaneGeometry(1.25, 1.25);
const OIL_RING_GEO = new THREE.RingGeometry(0.42, 0.54, 28);

function MachineFx({ tile }: { tile: Tile }) {
  const bar = useRef<THREE.Group>(null);
  const fill = useRef<THREE.Mesh>(null);
  const fillMat = useRef<THREE.MeshBasicMaterial>(null);
  const icon = useRef<THREE.Sprite>(null);
  const warnTex = useMemo(() => iconTexture("warn"), []);
  const jamTex = useMemo(() => iconTexture("jam"), []);
  const iconMat = useRef<THREE.SpriteMaterial>(null);
  const lastColor = useRef("");
  const lastTex = useRef<THREE.Texture | null>(null);
  const didSync = useRef(false);
  const wasActive = useRef(true);

  useFrame((state) => {
    const g = runtime.game;
    if (!g || !bar.current || !fill.current || !fillMat.current) return;
    if (didSync.current && !runtime.sceneActive) return;
    if (g.level.mode === "warehouse") {
      if (didSync.current) return;
    }
    const maybeActive =
      tile.progress > 0 ||
      tile.overtime > 0 ||
      tile.state === "jammed" ||
      (tile.kind === "press" && tile.item !== null) ||
      (tile.kind === "labeler" && tile.item !== null);
    if (!maybeActive && !wasActive.current && didSync.current) return;
    didSync.current = true;

    const { warn: pressWarn, overtime: pressOvertime } = pressLimitsFor(g.players.length);
    const t = state.clock.elapsedTime;
    let frac = -1;
    let color = "#f2c230";
    if (tile.kind === "press" && tile.item?.kind === "chapa") frac = tile.progress / T.PRESS_TIME;
    else if (tile.kind === "press" && tile.item?.kind === "carcaca") {
      frac = 1 - tile.overtime / pressOvertime;
      color =
        tile.overtime > pressWarn
          ? g.extra.reduced || Math.sin(t * 16) > 0
            ? "#e5483b"
            : "#ff9c8f"
          : "#3ecf8e";
    } else if (tile.kind === "labeler" && tile.item && !tile.item.label)
      frac = tile.progress / T.LABEL_TIME;
    else if (tile.kind !== "press" && tile.kind !== "labeler" && tile.progress > 0)
      frac = tile.progress / manualTime(tile);
    const showBar = frac >= 0 && frac <= 1.001;
    if (bar.current.visible !== showBar) bar.current.visible = showBar;
    if (showBar) {
      const f = Math.max(0.001, Math.min(1, frac));
      fill.current.scale.x = f;
      fill.current.position.x = -0.32 * (1 - f);
      if (color !== lastColor.current) {
        lastColor.current = color;
        fillMat.current.color.set(color);
      }
    }
    let showIcon = false;
    if (icon.current && iconMat.current) {
      const warn =
        tile.kind === "press" && tile.item?.kind === "carcaca" && tile.overtime > pressWarn;
      const jam = tile.state === "jammed" && tile.item?.kind === "sucata";
      showIcon = warn || jam;
      if (icon.current.visible !== showIcon) icon.current.visible = showIcon;
      if (showIcon) {
        const nextTex = jam ? jamTex : warnTex;
        if (nextTex !== lastTex.current) {
          lastTex.current = nextTex;
          iconMat.current.map = nextTex;
        }
        icon.current.position.y = 1.75 + Math.sin(t * 6) * 0.06;
        icon.current.scale.setScalar(0.42 + (warn ? Math.sin(t * 16) * 0.04 : 0));
      }
    }
    wasActive.current = showBar || showIcon || maybeActive;
  });

  return (
    <group position={[tile.x, 0, tile.z]}>
      <Billboard position={[0, 1.45, 0]}>
        <group ref={bar}>
          <mesh ref={freezeStaticTransform} geometry={FX_BAR_BG_GEO} material={FX_BAR_BG_MAT} />
          <mesh ref={fill} position={[0, 0, 0.001]} geometry={FX_BAR_FILL_GEO}>
            <meshBasicMaterial ref={fillMat} color="#f2c230" />
          </mesh>
        </group>
      </Billboard>
      <sprite ref={icon} position={[0, 1.75, 0]} visible={false}>
        <spriteMaterial ref={iconMat} map={warnTex} depthTest={false} />
      </sprite>
    </group>
  );
}

function OilFx() {
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const ringRefs = useRef<(THREE.Mesh | null)[]>([]);
  const didSync = useRef(false);
  const hadOil = useRef(false);
  const oilMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: oilTexture(),
        transparent: true,
        roughness: 0.05,
        metalness: 0.6,
        depthWrite: false,
      }),
    [],
  );
  const ringMats = useMemo(
    () =>
      [0, 1, 2].map(
        () =>
          new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            uniforms: { uProgress: { value: 0 } },
            vertexShader: `
              varying vec2 vLocal;
              void main() {
                vLocal = position.xy;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
              }
            `,
            fragmentShader: `
              uniform float uProgress;
              varying vec2 vLocal;
              void main() {
                float angle = atan(vLocal.x, vLocal.y);
                float frac = mod(angle / 6.2831853 + 1.0, 1.0);
                if (frac <= uProgress) {
                  gl_FragColor = vec4(0.243, 0.812, 0.557, 0.95);
                } else {
                  gl_FragColor = vec4(0.082, 0.094, 0.106, 0.72);
                }
              }
            `,
          }),
      ),
    [],
  );
  useFrame(() => {
    const g = runtime.game;
    if (!g) return;
    if (didSync.current && !runtime.sceneActive) return;
    const hasOil = g.oil.length > 0;
    if (!hasOil && !hadOil.current && didSync.current) return;
    didSync.current = true;
    hadOil.current = hasOil;
    for (let i = 0; i < 3; i++) {
      const m = refs.current[i];
      const ring = ringRefs.current[i];
      const o = g.oil[i];
      if (m) {
        const show = Boolean(o);
        if (m.visible !== show) m.visible = show;
        if (o) {
          m.position.set(o.x, 0.012, o.z);
          m.scale.setScalar(Math.max(0.02, 1 - (o.cleanProgress ?? 0) * 0.95));
        }
      }
      if (ring) {
        const progress = o ? Math.max(0, Math.min(1, o.cleanProgress ?? 0)) : 0;
        const showRing = Boolean(o && progress > 0);
        if (ring.visible !== showRing) ring.visible = showRing;
        if (showRing && o) {
          ring.position.set(o.x, 0.024, o.z);
          const u = ringMats[i]?.uniforms["uProgress"];
          if (u) u.value = progress;
        }
      }
    }
  });
  return (
    <group>
      {ringMats.map((ringMat, i) => (
        <group key={i}>
          <mesh
            ref={(m) => (refs.current[i] = m)}
            geometry={OIL_PLANE_GEO}
            material={oilMat}
            rotation={[-Math.PI / 2, 0, i]}
            visible={false}
            renderOrder={2}
          />
          <mesh
            ref={(m) => (ringRefs.current[i] = m)}
            geometry={OIL_RING_GEO}
            material={ringMat}
            rotation={[-Math.PI / 2, 0, 0]}
            visible={false}
            renderOrder={3}
          />
        </group>
      ))}
    </group>
  );
}

export function Fx({ game }: { game: Game }) {
  const machines = useMemo(() => game.tiles.filter((t) => MACHINES.has(t.kind)), [game.tiles]);
  return (
    <group>
      {machines.map((t) => (
        <MachineFx key={t.x + "," + t.z} tile={t} />
      ))}
      <OilFx />
    </group>
  );
}
