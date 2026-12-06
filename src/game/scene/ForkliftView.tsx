import { useFrame } from "@react-three/fiber";
import { useCallback, useEffect, useRef } from "react";
import * as THREE from "three";
import { useUI } from "../store";
import { freezeStaticTransform, mergeColoredBoxes, mergeGeometryParts } from "./geometryMerge";
import { runtime } from "./runtime";

const BODY = "#f2b705";
const DARK = "#25292d";

const CHASSIS_GEO = new THREE.BoxGeometry(0.66, 0.36, 0.8);
const COUNTER_GEO = new THREE.BoxGeometry(0.68, 0.46, 0.2);
const SEAT_GEO = new THREE.BoxGeometry(0.36, 0.14, 0.3);
const ROOF_GEO = new THREE.BoxGeometry(0.66, 0.05, 0.64);
const BEACON_GEO = new THREE.CylinderGeometry(0.07, 0.08, 0.12, 12);
const MAST_GEO = new THREE.BoxGeometry(0.06, 1.4, 0.06);
const CARRIAGE_GEO = new THREE.BoxGeometry(0.5, 0.12, 0.04);
const LOAD_CARGO_GEO = mergeColoredBoxes([
  { x: 0, y: 0.22, z: 0.7, w: 0.6, h: 0.08, d: 0.55, color: "#a0754a" },
  { x: 0, y: 0.45, z: 0.7, w: 0.5, h: 0.38, d: 0.45, color: "#c98a4b" },
]);

const CABIN_PILLARS_GEO = (() => {
  const pillar = new THREE.BoxGeometry(0.05, 0.75, 0.05);
  const g = mergeGeometryParts([
    { geometry: pillar, x: -0.29, y: 0.85, z: -0.35 },
    { geometry: pillar, x: 0.29, y: 0.85, z: -0.35 },
    { geometry: pillar, x: -0.29, y: 0.85, z: 0.2 },
    { geometry: pillar, x: 0.29, y: 0.85, z: 0.2 },
  ]);
  pillar.dispose();
  return g;
})();

const FORK_TINES_GEO = (() => {
  const tine = new THREE.BoxGeometry(0.07, 0.04, 0.6);
  const g = mergeGeometryParts([
    { geometry: tine, x: -0.15, y: 0.16, z: 0.7 },
    { geometry: tine, x: 0.15, y: 0.16, z: 0.7 },
  ]);
  tine.dispose();
  return g;
})();

const FORKLIFT_WHEELS_GEO = (() => {
  const wheel = new THREE.CylinderGeometry(0.14, 0.14, 0.12, 16);
  const g = mergeGeometryParts([
    { geometry: wheel, x: -0.34, y: 0.14, z: 0.25, rz: Math.PI / 2 },
    { geometry: wheel, x: 0.34, y: 0.14, z: 0.25, rz: Math.PI / 2 },
    { geometry: wheel, x: -0.34, y: 0.14, z: -0.35, rz: Math.PI / 2 },
    { geometry: wheel, x: 0.34, y: 0.14, z: -0.35, rz: Math.PI / 2 },
  ]);
  wheel.dispose();
  return g;
})();

const BODY_MAT = new THREE.MeshStandardMaterial({ color: BODY, roughness: 0.35, metalness: 0.2 });
const COUNTER_MAT = new THREE.MeshStandardMaterial({
  color: DARK,
  roughness: 0.6,
  metalness: 0.4,
});
const SEAT_MAT = new THREE.MeshStandardMaterial({ color: DARK, roughness: 0.8 });
const PILLAR_MAT = new THREE.MeshStandardMaterial({ color: DARK, roughness: 0.5, metalness: 0.5 });
const CARRIAGE_MAT = new THREE.MeshStandardMaterial({
  color: "#464d54",
  roughness: 0.4,
  metalness: 0.7,
});
const TINE_MAT = new THREE.MeshStandardMaterial({
  color: "#9aa3a9",
  roughness: 0.3,
  metalness: 0.8,
});
const LOAD_CARGO_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.88,
});
const WHEEL_MAT = new THREE.MeshStandardMaterial({ color: "#141618", roughness: 0.9 });

/** Procedural forklift (no CC0 forklift model was reachable). Forward = +Z (forks). */
export function ForkliftView() {
  const root = useRef<THREE.Group>(null);
  const cabinFrame = useRef<THREE.Group>(null);
  const mastMatLeft = useRef<THREE.MeshStandardMaterial>(null);
  const mastMatRight = useRef<THREE.MeshStandardMaterial>(null);
  const lastCabin = useRef<boolean | null>(null);
  const beacon = useRef<THREE.MeshStandardMaterial>(null);
  const forks = useRef<THREE.Group>(null);
  const load = useRef<THREE.Mesh>(null);

  const applyForViewer = useCallback((viewerIdx: number) => {
    const g = runtime.game;
    const o = root.current;
    if (!g || !o) return;
    const driven = g.level.mode === "warehouse";
    const ui = useUI.getState();
    const online = ui.onlineRole !== null;
    const viewingForklift =
      runtime.splitActive || online
        ? g.logistics.workers[viewerIdx]?.vehicle === "empilhadeira"
        : g.logistics.forklift.driver >= 0;
    const cabinPref = runtime.splitActive
      ? (ui.forkliftCabins[viewerIdx] ?? true)
      : ui.forkliftCabin;
    const inCabin = driven && viewingForklift && cabinPref;
    if (cabinFrame.current) cabinFrame.current.visible = !inCabin;
    if (lastCabin.current !== inCabin) {
      lastCabin.current = inCabin;
      for (let i = 0; i < 2; i++) {
        const m = i === 0 ? mastMatLeft.current : mastMatRight.current;
        if (!m) continue;
        m.transparent = inCabin;
        m.opacity = inCabin ? 0.25 : 1;
        m.depthWrite = !inCabin;
        m.needsUpdate = true;
      }
    }
  }, []);

  useEffect(() => {
    runtime.viewportHooks.add(applyForViewer);
    return () => {
      runtime.viewportHooks.delete(applyForViewer);
    };
  }, [applyForViewer]);

  const didSync = useRef(false);
  const lastX = useRef(Number.NaN);
  const lastZ = useRef(Number.NaN);
  const lastHeading = useRef(Number.NaN);
  const lastForkY = useRef(Number.NaN);
  const lastDriven = useRef<boolean | null>(null);
  const lastBeaconOn = useRef<boolean | null>(null);
  const lastViewerKey = useRef("");

  useFrame(() => {
    const g = runtime.game;
    const o = root.current;
    if (!g || !o) return;
    if (didSync.current && !runtime.sceneActive) return;
    const driven = g.level.mode === "warehouse";
    const f = driven ? g.logistics.forklift : g.forklift;
    if (!o.visible) o.visible = true;
    if (f.x !== lastX.current || f.z !== lastZ.current) {
      lastX.current = f.x;
      lastZ.current = f.z;
      o.position.set(f.x, 0, f.z);
    }
    if (f.heading !== lastHeading.current) {
      lastHeading.current = f.heading;
      o.rotation.y = f.heading;
    }

    if ((driven || lastDriven.current !== driven) && !runtime.splitActive) {
      const ui = useUI.getState();
      const drv = ui.onlineRole !== null ? ui.viewPlayer : g.logistics.forklift.driver;
      const veh = ui.onlineRole !== null ? (g.logistics.workers[drv]?.vehicle ?? "") : "";
      const key = `${driven ? 1 : 0}:${ui.onlineRole ?? ""}:${drv}:${veh}:${ui.forkliftCabin ? 1 : 0}`;
      if (key !== lastViewerKey.current) {
        lastViewerKey.current = key;
        applyForViewer(ui.viewPlayer);
      }
    }
    lastDriven.current = driven;

    const forkY = driven ? g.logistics.forklift.forkHeight - 0.16 : 0;
    if (forks.current && forkY !== lastForkY.current) {
      lastForkY.current = forkY;
      forks.current.position.y = forkY;
    }
    if (load.current && load.current.visible !== !driven) load.current.visible = !driven;
    const on = Math.sin(g.time * 9) > 0;
    if (beacon.current && on !== lastBeaconOn.current) {
      lastBeaconOn.current = on;
      beacon.current.emissiveIntensity = on ? 3 : 0.3;
    }
    didSync.current = true;
  });

  return (
    <group ref={root}>
      {/* chassis */}
      <mesh
        ref={freezeStaticTransform}
        castShadow
        position={[0, 0.32, -0.05]}
        geometry={CHASSIS_GEO}
        material={BODY_MAT}
      />
      {/* counterweight */}
      <mesh
        ref={freezeStaticTransform}
        position={[0, 0.36, -0.45]}
        geometry={COUNTER_GEO}
        material={COUNTER_MAT}
      />
      {/* seat */}
      <mesh
        ref={freezeStaticTransform}
        position={[0, 0.6, -0.15]}
        geometry={SEAT_GEO}
        material={SEAT_MAT}
      />
      {/* teto e pilares ocultos na visão em cabine para liberar o para-brisa */}
      <group ref={cabinFrame}>
        <mesh ref={freezeStaticTransform} geometry={CABIN_PILLARS_GEO} material={PILLAR_MAT} />
        <mesh
          ref={freezeStaticTransform}
          position={[0, 1.23, -0.07]}
          geometry={ROOF_GEO}
          material={BODY_MAT}
        />
        {/* beacon */}
        <mesh ref={freezeStaticTransform} position={[0, 1.32, -0.25]} geometry={BEACON_GEO}>
          <meshStandardMaterial
            ref={beacon}
            color="#ff8a1f"
            emissive="#ff7a00"
            emissiveIntensity={2}
          />
        </mesh>
      </group>
      {/* mastro (semitransparente em cabine) */}
      <mesh ref={freezeStaticTransform} position={[-0.22, 0.75, 0.4]} geometry={MAST_GEO}>
        <meshStandardMaterial ref={mastMatLeft} color={DARK} roughness={0.4} metalness={0.6} />
      </mesh>
      <mesh ref={freezeStaticTransform} position={[0.22, 0.75, 0.4]} geometry={MAST_GEO}>
        <meshStandardMaterial ref={mastMatRight} color={DARK} roughness={0.4} metalness={0.6} />
      </mesh>
      {/* garfos e porta-garfos móveis */}
      <group ref={forks}>
        <mesh
          ref={freezeStaticTransform}
          position={[0, 0.22, 0.43]}
          geometry={CARRIAGE_GEO}
          material={CARRIAGE_MAT}
        />
        <mesh ref={freezeStaticTransform} geometry={FORK_TINES_GEO} material={TINE_MAT} />
      </group>
      {/* A carga real da fase logística é desenhada por LogisticsScene. */}
      <mesh
        ref={(el) => {
          load.current = el;
          freezeStaticTransform(el);
        }}
        visible={false}
        geometry={LOAD_CARGO_GEO}
        material={LOAD_CARGO_MAT}
      />
      {/* wheels */}
      <mesh ref={freezeStaticTransform} geometry={FORKLIFT_WHEELS_GEO} material={WHEEL_MAT} />
    </group>
  );
}
