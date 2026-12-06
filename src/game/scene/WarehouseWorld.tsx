import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { MODAL_NAMES } from "../levels";
import { useUI } from "../store";
import { MODAL_ORDER } from "../sim/logistics";
import type { TransportModal } from "../sim/types";
import {
  AGV_CONTROL,
  AGV_ROUTE_OPTIONS,
  AISLE_AGV_ROUTES,
  HALL_WALL,
  MODAL_STATIONS,
  SUPPLIER_DOCK,
  TERMINAL_POINT,
  TERMINAL_STAGING,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  YARD,
  type AgvPoint,
} from "../sim/warehouseWorld";
import { MODELS, useFitted } from "./models";
import {
  freezeStaticTransform,
  freezeSubtree,
  mergeColoredBoxes,
  mergeGeometryParts,
} from "./geometryMerge";
import { agvControlTexture, concreteTexture, signTexture, terminalBadgeTexture } from "./textures";
import { runtime } from "./runtime";

export type Part = {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  color: string;
};

const UNIT_BOX_GEO = new THREE.BoxGeometry(1, 1, 1);
const INSTANCES_MAT = new THREE.MeshStandardMaterial({ roughness: 0.85 });

export function Instances({ parts, castShadow = true }: { parts: Part[]; castShadow?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new THREE.Object3D();
    const color = new THREE.Color();
    parts.forEach((p, i) => {
      o.position.set(p.x, p.y, p.z);
      o.scale.set(p.w, p.h, p.d);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i, color.set(p.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
  }, [parts]);
  return (
    <instancedMesh
      ref={ref}
      args={[UNIT_BOX_GEO, INSTANCES_MAT, parts.length]}
      castShadow={castShadow}
      receiveShadow
    />
  );
}

const WORLD_SIGN_MATS = new Map<THREE.Texture, THREE.SpriteMaterial>();
function getWorldSignMat(texture: THREE.Texture): THREE.SpriteMaterial {
  let m = WORLD_SIGN_MATS.get(texture);
  if (!m) {
    m = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
    WORLD_SIGN_MATS.set(texture, m);
  }
  return m;
}

function WorldSign({
  text,
  color,
  x,
  y = 2.2,
  z,
  width = 3,
}: {
  text: string;
  color: string;
  x: number;
  y?: number;
  z: number;
  width?: number;
}) {
  const mat = useMemo(() => getWorldSignMat(signTexture(text, "#1b2429", color)), [text, color]);
  return (
    <sprite
      ref={freezeStaticTransform}
      position={[x, y, z]}
      scale={[width, width / 4, 1]}
      material={mat}
    />
  );
}

export function WarehouseWorld({ splitActive = false }: { splitActive?: boolean }) {
  const texture = useMemo(() => concreteTexture(), []);
  const parts = useMemo(() => {
    const p: Part[] = [];
    const add = (x: number, y: number, z: number, w: number, h: number, d: number, color: string) =>
      p.push({ x, y, z, w, h, d, color });

    const laneX0 = YARD.x0 + 0.8;
    const laneX1 = YARD.x1 + 0.4;
    const laneCenterX = (laneX0 + laneX1) / 2;
    const laneLen = laneX1 - laneX0;

    // Avental externo de concreto junto à fachada panorâmica leste.
    add(
      HALL_WALL.east + 1.15,
      0.008,
      (YARD.z0 + YARD.z1) / 2,
      2.0,
      0.02,
      YARD.z1 - YARD.z0 + 1,
      "#5c6a6d",
    );

    // 1. Pista Aérea (Aeroviário)
    const airZ = MODAL_STATIONS.aeroviario.z;
    add(laneCenterX, 0.015, airZ, laneLen, 0.03, 3.8, "#2c363f");
    // Faixas de cabeceira ("piano keys") no extremo oeste
    for (const off of [-1.2, -0.45, 0.45, 1.2]) {
      add(laneX0 + 0.85, 0.032, airZ + off, 1.2, 0.016, 0.28, "#e6eef2");
    }
    // Linha central tracejada branca
    for (let x = laneX0 + 2.6; x < laneX1 - 0.8; x += 2.0) {
      add(x, 0.032, airZ, 1.05, 0.016, 0.14, "#e6eef2");
    }
    // Balizas laterais da pista aérea
    for (let x = laneX0 + 1; x <= laneX1 - 0.5; x += 2.6) {
      add(x, 0.1, airZ - 1.98, 0.18, 0.16, 0.18, "#3ecf8e");
      add(x, 0.1, airZ + 1.98, 0.18, 0.16, 0.18, "#3ecf8e");
    }
    // Torre/biruta simples da pista aérea
    add(laneX0 + 0.9, 1.1, airZ - 2.45, 0.12, 2.2, 0.12, "#94a3b8");
    add(laneX0 + 1.35, 2.05, airZ - 2.45, 0.82, 0.24, 0.24, "#f97316");

    // 2. Ramal Ferroviário
    const railZ = MODAL_STATIONS.ferroviario.z;
    // Lastro de brita
    add(laneCenterX, 0.016, railZ, laneLen, 0.04, 2.7, "#59534c");
    // Dormentes de madeira
    for (let x = laneX0 + 0.4; x <= laneX1 - 0.3; x += 0.68) {
      add(x, 0.055, railZ, 0.2, 0.07, 1.95, "#6b4d35");
    }
    // Trilhos de aço paralelos
    add(laneCenterX, 0.12, railZ - 0.58, laneLen, 0.08, 0.1, "#9aa7b2");
    add(laneCenterX, 0.12, railZ + 0.58, laneLen, 0.08, 0.1, "#9aa7b2");
    // Plataforma de embarque ferroviário ao norte do ramal
    add(MODAL_STATIONS.ferroviario.x - 0.8, 0.18, railZ - 1.85, 7.6, 0.36, 1.05, "#839299");
    add(MODAL_STATIONS.ferroviario.x - 0.8, 0.37, railZ - 1.36, 7.6, 0.04, 0.1, "#3d8bfd");

    // 3. Pista Rodoviária
    const roadZ = MODAL_STATIONS.rodoviario.z;
    add(laneCenterX, 0.015, roadZ, laneLen, 0.03, 3.8, "#3c454c");
    // Faixa central amarela tracejada
    for (let x = laneX0 + 1.0; x < laneX1 - 0.6; x += 1.9) {
      add(x, 0.032, roadZ, 0.95, 0.016, 0.12, "#f2c230");
    }
    // Bordas brancas da pista
    add(laneCenterX, 0.03, roadZ - 1.78, laneLen, 0.015, 0.08, "#cbd5e1");
    add(laneCenterX, 0.03, roadZ + 1.78, laneLen, 0.015, 0.08, "#cbd5e1");
    // Doca rodoviária com para-choques de borracha
    add(laneX0 + 2.2, 0.22, roadZ - 2.45, 3.6, 0.44, 1.15, "#8c9a9e");
    add(laneX0 + 1.2, 0.32, roadZ - 1.86, 0.35, 0.24, 0.14, "#1e293b");
    add(laneX0 + 3.2, 0.32, roadZ - 1.86, 0.35, 0.24, 0.14, "#1e293b");

    // 4. Cais Marítimo (píer ao norte da bacia de água)
    const seaZ = MODAL_STATIONS.maritimo.z;
    const pierZ = seaZ - 3.0;
    add(laneCenterX, 0.22, pierZ, laneLen, 0.44, 1.85, "#8b989e");
    add(laneCenterX, 0.45, pierZ + 0.86, laneLen, 0.04, 0.14, "#39dacf");
    // Cabeços de amarração e defensas no cais
    for (let x = laneX0 + 1.5; x <= laneX1 - 1.0; x += 3.0) {
      add(x, 0.56, pierZ + 0.55, 0.24, 0.28, 0.24, "#1f2937");
      add(x, 0.26, pierZ + 0.96, 0.65, 0.26, 0.14, "#111827");
    }
    // Guindaste simples de cais (pórtico decorativo fora da passagem)
    add(laneX0 + 2.1, 1.75, pierZ - 0.15, 0.26, 3.1, 0.26, "#f59e0b");
    add(laneX0 + 2.1, 3.25, pierZ + 0.85, 0.24, 0.24, 2.3, "#f59e0b");

    // Cercas externas alinhadas com a grade de colisão (WORLD_WIDTH × WORLD_HEIGHT).
    add((WORLD_WIDTH - 1) / 2, 0.4, WORLD_HEIGHT - 1, WORLD_WIDTH, 0.8, 0.18, "#637f70");
    add(WORLD_WIDTH - 1, 0.4, (WORLD_HEIGHT - 1) / 2, 0.18, 0.8, WORLD_HEIGHT, "#637f70");
    const westOutLen = WORLD_HEIGHT - 1 - HALL_WALL.south;
    add(0, 0.4, HALL_WALL.south + westOutLen / 2, 0.18, 0.8, westOutLen, "#637f70");
    const northOutLen = WORLD_WIDTH - 1 - HALL_WALL.east;
    add(HALL_WALL.east + northOutLen / 2, 0.4, 0, northOutLen, 0.8, 0.18, "#637f70");

    // Circuitos dos AGVs de corredor (tráfego interno)
    for (const route of AISLE_AGV_ROUTES)
      for (let i = 0; i < route.length; i++) {
        const a = route[i];
        const b = route[(i + 1) % route.length];
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.7));
        for (let j = 0; j <= steps; j++)
          add(a.x + (dx * j) / steps, 0.022, a.z + (dz * j) / steps, 0.16, 0.018, 0.16, "#f59e0b");
      }

    // Doca de fornecedor na parede oeste do Recebimento
    add(HALL_WALL.west + 0.05, 0.04, SUPPLIER_DOCK.z, 0.55, 0.06, 6.2, "#f59e0b");
    add(HALL_WALL.west, 2.35, SUPPLIER_DOCK.z, 0.38, 0.45, 6.4, "#f59e0b");

    // Área de embarque do Terminal (4 vagas para paletes do AGV 2)
    for (const slot of TERMINAL_STAGING.slots) {
      add(slot.x, 0.022, slot.z - 0.52, 1.05, 0.02, 0.08, "#3ecf8e");
      add(slot.x, 0.022, slot.z + 0.52, 1.05, 0.02, 0.08, "#3ecf8e");
      add(slot.x - 0.5, 0.022, slot.z, 0.08, 0.02, 1.05, "#3ecf8e");
      add(slot.x + 0.5, 0.022, slot.z, 0.08, 0.02, 1.05, "#3ecf8e");
    }

    return p;
  }, []);

  const waterCenterX = (YARD.x0 + 0.8 + (YARD.x1 + 0.4)) / 2;
  const waterLen = YARD.x1 + 0.4 - (YARD.x0 + 0.8);
  const waterCenterZ = MODAL_STATIONS.maritimo.z + 1.1;

  return (
    <group>
      <mesh
        ref={freezeStaticTransform}
        rotation-x={-Math.PI / 2}
        position={[(WORLD_WIDTH - 1) / 2, -0.045, (WORLD_HEIGHT - 1) / 2]}
        receiveShadow
      >
        <planeGeometry args={[WORLD_WIDTH, WORLD_HEIGHT]} />
        <meshStandardMaterial color="#687c73" map={texture} roughness={1} />
      </mesh>
      {/* Bacia de água do Cais Marítimo */}
      <mesh
        ref={freezeStaticTransform}
        rotation-x={-Math.PI / 2}
        position={[waterCenterX, 0.015, waterCenterZ]}
        receiveShadow
      >
        <planeGeometry args={[waterLen, 6.4]} />
        <meshStandardMaterial color="#115e78" roughness={0.22} metalness={0.18} />
      </mesh>
      <mesh
        ref={freezeStaticTransform}
        rotation-x={-Math.PI / 2}
        position={[waterCenterX, 0.032, waterCenterZ]}
      >
        <planeGeometry args={[waterLen - 0.2, 6.2]} />
        <meshStandardMaterial
          color="#2297b5"
          transparent
          opacity={0.38}
          roughness={0.12}
          metalness={0.25}
          depthWrite={false}
        />
      </mesh>
      <Instances parts={parts} />
      <ModalAreaView />
      <mesh
        ref={freezeStaticTransform}
        rotation-x={-Math.PI / 2}
        position={[TERMINAL_STAGING.x, 0.015, TERMINAL_STAGING.z]}
      >
        <planeGeometry args={[3.1, 4.2]} />
        <meshStandardMaterial color="#3ecf8e" transparent opacity={0.18} />
      </mesh>
      <WorldSign
        text="EMBARQUE · AGV"
        color="#3ecf8e"
        x={TERMINAL_STAGING.x}
        z={TERMINAL_STAGING.z}
        y={2.35}
        width={3.2}
      />
      <DistributionTerminalView splitActive={splitActive} />
      <AgvMagneticTrack />
      <AgvControl splitActive={splitActive} />
      {[0, 1].map((i) => (
        <AgvView key={i} index={i} />
      ))}
      {[0, 1, 2].map((i) => (
        <AisleAgvView key={`aisle-${i}`} index={i} />
      ))}
      <SupplierTruckView />
    </group>
  );
}

const DEPART_TOTAL = 3.2;
const DEPART_OUT = 2.15;

function RoadTruckModel() {
  const fitted = useFitted(MODELS.truck, { footprint: 4.8 });
  const clone = useMemo(() => fitted.object.clone(true), [fitted]);
  return <primitive ref={freezeSubtree} object={clone} rotation-y={Math.PI / 2} />;
}

// Shared geometries & materials for modal vehicles
const _vehColor = new THREE.Color();
function mergeVehicleParts(
  parts: readonly {
    geometry: THREE.BufferGeometry;
    color: string;
    x?: number;
    y?: number;
    z?: number;
    rx?: number;
    ry?: number;
    rz?: number;
  }[],
): THREE.BufferGeometry {
  const specs = parts.map((p) => {
    let g = p.geometry.clone();
    if (g.getIndex()) {
      const nonIdx = g.toNonIndexed();
      g.dispose();
      g = nonIdx;
    }
    const count = g.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    _vehColor.set(p.color);
    for (let v = 0; v < count; v++) {
      colors[v * 3] = _vehColor.r;
      colors[v * 3 + 1] = _vehColor.g;
      colors[v * 3 + 2] = _vehColor.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return {
      geometry: g,
      x: p.x ?? 0,
      y: p.y ?? 0,
      z: p.z ?? 0,
      rx: p.rx ?? 0,
      ry: p.ry ?? 0,
      rz: p.rz ?? 0,
    };
  });
  const merged = mergeGeometryParts(specs);
  for (let i = 0; i < specs.length; i++) specs[i]!.geometry.dispose();
  return merged;
}

const VEHICLE_VERTEX_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.5,
  metalness: 0.25,
});

const TRUCK_FB_GEO = mergeColoredBoxes([
  { x: -0.6, y: 1.0, z: 0, w: 3.1, h: 1.4, d: 1.55, color: "#e5e7eb" },
  { x: 1.45, y: 0.82, z: 0, w: 1.1, h: 1.1, d: 1.45, color: "#f2c230" },
]);

function RoadTruckFallback() {
  return (
    <mesh
      ref={freezeStaticTransform}
      castShadow
      geometry={TRUCK_FB_GEO}
      material={VEHICLE_VERTEX_MAT}
    />
  );
}

const TRAIN_CAST_GEO = mergeColoredBoxes([
  { x: 1.9, y: 0.52, z: 0, w: 2.55, h: 0.24, d: 1.32, color: "#1f2937" },
  { x: 2.0, y: 1.05, z: 0, w: 2.3, h: 0.88, d: 1.18, color: "#2563eb" },
  { x: 1.3, y: 1.56, z: 0, w: 0.92, h: 0.52, d: 1.14, color: "#1d4ed8" },
  { x: -0.95, y: 0.5, z: 0, w: 2.55, h: 0.22, d: 1.26, color: "#334155" },
  { x: -3.85, y: 0.5, z: 0, w: 2.55, h: 0.22, d: 1.26, color: "#334155" },
  { x: -0.95, y: 1.12, z: 0, w: 2.32, h: 1.04, d: 1.14, color: "#f59e0b" },
  { x: -3.85, y: 1.12, z: 0, w: 2.32, h: 1.04, d: 1.14, color: "#0ea5e9" },
]);
const TRAIN_DETAILS_GEO = (() => {
  const stripe = new THREE.BoxGeometry(2.34, 0.16, 1.22);
  const glass = new THREE.BoxGeometry(0.06, 0.34, 0.92);
  const stack = new THREE.CylinderGeometry(0.12, 0.15, 0.45, 10);
  const plow = new THREE.BoxGeometry(0.25, 0.3, 1.24);
  const coupler = new THREE.BoxGeometry(0.42, 0.12, 0.24);
  const wheel = new THREE.CylinderGeometry(0.22, 0.22, 0.1, 12);
  const parts: {
    geometry: THREE.BufferGeometry;
    color: string;
    x?: number;
    y?: number;
    z?: number;
    rx?: number;
  }[] = [
    { geometry: stripe, color: "#facc15", x: 2.0, y: 0.88 },
    { geometry: glass, color: "#bae6fd", x: 1.78, y: 1.58 },
    { geometry: stack, color: "#334155", x: 2.45, y: 1.68 },
    { geometry: plow, color: "#475569", x: 3.28, y: 0.4 },
    { geometry: coupler, color: "#1e293b", x: 0.48, y: 0.5 },
    { geometry: coupler, color: "#1e293b", x: -2.42, y: 0.5 },
  ];
  for (const x of [-4.6, -3.1, -1.6, -0.1, 1.25, 2.55]) {
    for (const z of [-0.58, 0.58]) {
      parts.push({ geometry: wheel, color: "#1e293b", x, y: 0.28, z, rx: Math.PI / 2 });
    }
  }
  const g = mergeVehicleParts(parts);
  stripe.dispose();
  glass.dispose();
  stack.dispose();
  plow.dispose();
  coupler.dispose();
  wheel.dispose();
  return g;
})();
const TRAIN_LAMP_GEO = new THREE.CylinderGeometry(0.14, 0.14, 0.08, 10);
const TRAIN_LAMP_MAT = new THREE.MeshStandardMaterial({
  color: "#fef08a",
  emissive: "#fde047",
  emissiveIntensity: 1.1,
});

/** Trem de carga feito exclusivamente com primitivas Three.js (locomotiva + 2 vagões). */
function FreightTrainModel() {
  return (
    <group ref={freezeSubtree}>
      <mesh castShadow geometry={TRAIN_CAST_GEO} material={VEHICLE_VERTEX_MAT} />
      <mesh geometry={TRAIN_DETAILS_GEO} material={VEHICLE_VERTEX_MAT} />
      <mesh
        position={[3.18, 1.15, 0]}
        rotation-z={Math.PI / 2}
        geometry={TRAIN_LAMP_GEO}
        material={TRAIN_LAMP_MAT}
      />
    </group>
  );
}

const PLANE_CAST_GEO = (() => {
  const fuselage = new THREE.CylinderGeometry(0.48, 0.44, 4.4, 14);
  const nose = new THREE.ConeGeometry(0.47, 1.05, 14);
  const tailCone = new THREE.ConeGeometry(0.42, 0.85, 12);
  const stripe = new THREE.BoxGeometry(4.2, 0.18, 0.98);
  const winglet = new THREE.BoxGeometry(0.65, 0.42, 0.08);
  const tail = new THREE.BoxGeometry(0.92, 1.15, 0.1);
  const mainWing = new THREE.BoxGeometry(1.15, 0.12, 4.9);
  const hStab = new THREE.BoxGeometry(0.62, 0.09, 2.05);
  const g = mergeVehicleParts([
    { geometry: fuselage, color: "#eef3f7", y: 1.05, rz: Math.PI / 2 },
    { geometry: nose, color: "#eef3f7", x: 2.65, y: 1.02, rz: -Math.PI / 2 },
    { geometry: tailCone, color: "#dfe7ed", x: -2.55, y: 1.08, rz: Math.PI / 2 },
    { geometry: stripe, color: "#3ecf8e", x: 0.05, y: 1.05 },
    { geometry: winglet, color: "#3ecf8e", x: 0.05, y: 1.18, z: -2.44 },
    { geometry: winglet, color: "#3ecf8e", x: 0.05, y: 1.18, z: 2.44 },
    { geometry: tail, color: "#3ecf8e", x: -2.25, y: 1.72 },
    { geometry: mainWing, color: "#d8e2e8", x: 0.2, y: 0.98 },
    { geometry: hStab, color: "#d8e2e8", x: -2.35, y: 1.22 },
  ]);
  fuselage.dispose();
  nose.dispose();
  tailCone.dispose();
  stripe.dispose();
  winglet.dispose();
  tail.dispose();
  mainWing.dispose();
  hStab.dispose();
  return g;
})();
const PLANE_DETAIL_GEO = (() => {
  const visor = new THREE.BoxGeometry(0.52, 0.24, 0.62);
  const turbine = new THREE.CylinderGeometry(0.2, 0.18, 0.88, 12);
  const strut = new THREE.CylinderGeometry(0.06, 0.06, 0.55, 8);
  const wheel = new THREE.CylinderGeometry(0.16, 0.16, 0.14, 10);
  const g = mergeVehicleParts([
    { geometry: visor, color: "#1e3a4c", x: 2.15, y: 1.24 },
    { geometry: turbine, color: "#334155", x: 0.45, y: 0.74, z: -1.25, rz: Math.PI / 2 },
    { geometry: turbine, color: "#334155", x: 0.45, y: 0.74, z: 1.25, rz: Math.PI / 2 },
    { geometry: strut, color: "#475569", x: 1.7, y: 0.42 },
    { geometry: strut, color: "#475569", x: -0.1, y: 0.42, z: -0.7 },
    { geometry: strut, color: "#475569", x: -0.1, y: 0.42, z: 0.7 },
    { geometry: wheel, color: "#111827", x: 1.7, y: 0.16, rx: Math.PI / 2 },
    { geometry: wheel, color: "#111827", x: -0.1, y: 0.16, z: -0.7, rx: Math.PI / 2 },
    { geometry: wheel, color: "#111827", x: -0.1, y: 0.16, z: 0.7, rx: Math.PI / 2 },
  ]);
  visor.dispose();
  turbine.dispose();
  strut.dispose();
  wheel.dispose();
  return g;
})();

/** Avião cargueiro feito exclusivamente com primitivas Three.js (caixas e cilindros/cones). */
function CargoPlaneModel() {
  return (
    <group ref={freezeSubtree}>
      <mesh castShadow geometry={PLANE_CAST_GEO} material={VEHICLE_VERTEX_MAT} />
      <mesh geometry={PLANE_DETAIL_GEO} material={VEHICLE_VERTEX_MAT} />
    </group>
  );
}

const SHIP_CAST_GEO = (() => {
  const keel = new THREE.BoxGeometry(6.4, 0.46, 2.25);
  const hull = new THREE.BoxGeometry(6.6, 0.62, 2.38);
  const bow = new THREE.BoxGeometry(1.55, 0.92, 1.55);
  const containers = mergeColoredBoxes([
    { x: -0.75, y: 1.38, z: -0.52, w: 1.42, h: 0.58, d: 0.9, color: "#ef4444" },
    { x: -0.75, y: 1.38, z: 0.52, w: 1.42, h: 0.58, d: 0.9, color: "#2563eb" },
    { x: -0.75, y: 2.0, z: -0.52, w: 1.42, h: 0.58, d: 0.9, color: "#f59e0b" },
    { x: 0.85, y: 1.38, z: -0.52, w: 1.42, h: 0.58, d: 0.9, color: "#10b981" },
    { x: 0.85, y: 1.38, z: 0.52, w: 1.42, h: 0.58, d: 0.9, color: "#f59e0b" },
    { x: 0.85, y: 2.0, z: 0.52, w: 1.42, h: 0.58, d: 0.9, color: "#39dacf" },
    { x: 2.25, y: 1.38, z: 0, w: 1.42, h: 0.58, d: 0.9, color: "#2563eb" },
  ]);
  const bridgeBase = new THREE.BoxGeometry(1.18, 1.32, 1.95);
  const bridgeTop = new THREE.BoxGeometry(0.92, 0.46, 2.15);
  const funnel = new THREE.CylinderGeometry(0.22, 0.28, 0.95, 10);
  const g = mergeGeometryParts([
    ...(() => {
      const pre = [
        { geometry: keel, color: "#991b1b", x: 0.2, y: 0.28 },
        { geometry: hull, color: "#1e3a5f", x: 0.2, y: 0.78 },
        { geometry: bow, color: "#1e3a5f", x: 3.9, y: 0.65, ry: Math.PI / 4 },
        { geometry: bridgeBase, color: "#f1f5f9", x: -2.35, y: 1.78 },
        { geometry: bridgeTop, color: "#ffffff", x: -2.2, y: 2.62 },
        { geometry: funnel, color: "#39dacf", x: -2.62, y: 2.9 },
      ];
      return [{ geometry: mergeVehicleParts(pre) }, { geometry: containers }];
    })(),
  ]);
  keel.dispose();
  hull.dispose();
  bow.dispose();
  containers.dispose();
  bridgeBase.dispose();
  bridgeTop.dispose();
  funnel.dispose();
  return g;
})();
const SHIP_DETAIL_GEO = (() => {
  const deck = new THREE.BoxGeometry(6.3, 0.06, 2.15);
  const win = new THREE.BoxGeometry(0.06, 0.24, 1.85);
  const funnelCap = new THREE.CylinderGeometry(0.23, 0.23, 0.16, 10);
  const mast = new THREE.CylinderGeometry(0.04, 0.05, 0.85, 8);
  const radar = new THREE.BoxGeometry(0.08, 0.08, 0.9);
  const g = mergeVehicleParts([
    { geometry: deck, color: "#64748b", x: 0.2, y: 1.09 },
    { geometry: win, color: "#0f293d", x: -1.72, y: 2.65 },
    { geometry: funnelCap, color: "#1e293b", x: -2.62, y: 3.32 },
    { geometry: mast, color: "#94a3b8", x: -2.15, y: 3.22 },
    { geometry: radar, color: "#cbd5e1", x: -2.15, y: 3.55 },
  ]);
  deck.dispose();
  win.dispose();
  funnelCap.dispose();
  mast.dispose();
  radar.dispose();
  return g;
})();

/** Navio porta-contêineres feito exclusivamente com primitivas Three.js (caixas e cilindros). */
function CargoShipModel() {
  return (
    <group ref={freezeSubtree}>
      <mesh castShadow geometry={SHIP_CAST_GEO} material={VEHICLE_VERTEX_MAT} />
      <mesh geometry={SHIP_DETAIL_GEO} material={VEHICLE_VERTEX_MAT} />
    </group>
  );
}

/** Área externa de modais com os 4 veículos, placas e animação curta de partida ao expedir. */
function ModalAreaView() {
  const vehicleRefs = useRef<Record<TransportModal, THREE.Group | null>>({
    rodoviario: null,
    ferroviario: null,
    aeroviario: null,
    maritimo: null,
  });
  const animRef = useRef<Record<TransportModal, number>>({
    rodoviario: -1,
    ferroviario: -1,
    aeroviario: -1,
    maritimo: -1,
  });
  const seenShipments = useRef<Set<number>>(new Set());
  const lastGameRef = useRef<object | null>(null);
  const didSync = useRef(false);
  const wasAnimRef = useRef<Record<TransportModal, boolean>>({
    rodoviario: true,
    ferroviario: true,
    aeroviario: true,
    maritimo: true,
  });

  useFrame((state, delta) => {
    const g = runtime.game;
    if (didSync.current && !runtime.sceneActive) return;
    if (g && g.level.mode !== "warehouse" && didSync.current) return;
    const d = g?.logistics.delivery;
    if (g !== lastGameRef.current) {
      lastGameRef.current = g;
      seenShipments.current.clear();
      if (d) {
        const active = d.activeShipments;
        for (let i = 0; i < active.length; i++) seenShipments.current.add(active[i]!.id);
      }
      for (let i = 0; i < MODAL_ORDER.length; i++) {
        const m = MODAL_ORDER[i]!;
        animRef.current[m] = -1;
        wasAnimRef.current[m] = true;
      }
    }

    if (d) {
      const active = d.activeShipments;
      for (let i = 0; i < active.length; i++) {
        const sh = active[i]!;
        if (!seenShipments.current.has(sh.id)) {
          seenShipments.current.add(sh.id);
          animRef.current[sh.modal] = 0;
        }
      }
    }

    const dt = Math.min(delta, 0.05);
    const reduced = Boolean(g?.extra.reduced);
    const elapsed = state.clock.elapsedTime;

    for (let mi = 0; mi < MODAL_ORDER.length; mi++) {
      const modal = MODAL_ORDER[mi]!;
      const grp = vehicleRefs.current[modal];
      if (!grp) continue;
      const tCur = animRef.current[modal];
      const activeAnim = tCur >= 0 || (modal === "maritimo" && !reduced);
      if (!activeAnim && !wasAnimRef.current[modal] && didSync.current) continue;
      wasAnimRef.current[modal] = activeAnim;

      const st = MODAL_STATIONS[modal];
      let t = tCur;
      if (t >= 0) {
        t += dt;
        if (t >= DEPART_TOTAL) {
          animRef.current[modal] = -1;
          t = -1;
        } else {
          animRef.current[modal] = t;
        }
      }

      let dx = 0;
      let dy = 0;
      let pitchZ = 0;
      let rollX = 0;
      let scale = 1;

      if (t >= 0) {
        if (t < DEPART_OUT) {
          const u = t / DEPART_OUT;
          const easeIn = u * u;
          if (modal === "aeroviario") {
            dx = easeIn * 13.5;
            const lift = Math.max(0, (u - 0.3) / 0.7);
            dy = lift * lift * 4.4;
            pitchZ = lift * 0.25;
          } else if (modal === "ferroviario") {
            dx = easeIn * 12.5;
          } else if (modal === "rodoviario") {
            dx = easeIn * 12.0;
          } else {
            dx = easeIn * 11.0;
            if (!reduced) rollX = Math.sin(elapsed * 3.5) * 0.035;
          }
          // Encolhe suavemente ao cruzar o limite leste do mapa para não atravessar a cerca.
          const worldX = st.x + dx;
          if (worldX > WORLD_WIDTH - 3.5) {
            scale = Math.max(0, 1 - (worldX - (WORLD_WIDTH - 3.5)) / 3.0);
          }
        } else {
          const u = (t - DEPART_OUT) / (DEPART_TOTAL - DEPART_OUT);
          const easeOut = 1 - (1 - u) * (1 - u);
          dx = (1 - easeOut) * -5.8;
          scale = Math.min(1, u * 2.4);
        }
      } else if (modal === "maritimo" && !reduced) {
        dy = Math.sin(elapsed * 1.8) * 0.06;
        rollX = Math.sin(elapsed * 1.4) * 0.02;
      }

      grp.position.set(st.x + dx, dy, st.z);
      grp.rotation.set(rollX, 0, pitchZ);
      grp.scale.setScalar(Math.max(0.001, scale));
      grp.visible = scale > 0.02;
    }
    didSync.current = true;
  });

  return (
    <group>
      {MODAL_ORDER.map((modal) => {
        const st = MODAL_STATIONS[modal];
        const signY = modal === "maritimo" ? 3.9 : 3.2;
        return (
          <group key={modal}>
            <WorldSign
              text={`${MODAL_NAMES[modal].toUpperCase()} · ${st.label.toUpperCase()}`}
              color={st.color}
              x={st.x}
              z={st.z - (modal === "maritimo" ? 2.4 : 1.7)}
              y={signY}
              width={4.6}
            />
            <group
              ref={(el) => {
                vehicleRefs.current[modal] = el;
              }}
              position={[st.x, 0, st.z]}
            >
              {modal === "rodoviario" && (
                <Suspense fallback={<RoadTruckFallback />}>
                  <RoadTruckModel />
                </Suspense>
              )}
              {modal === "ferroviario" && <FreightTrainModel />}
              {modal === "aeroviario" && <CargoPlaneModel />}
              {modal === "maritimo" && <CargoShipModel />}
            </group>
          </group>
        );
      })}
    </group>
  );
}

function DistributionTerminalView({ splitActive = false }: { splitActive?: boolean }) {
  const screenMat = useRef<THREE.MeshStandardMaterial>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const spriteMat = useRef<THREE.SpriteMaterial>(null);
  const text = useRef<HTMLSpanElement>(null);
  const lastInUse = useRef<boolean | null>(null);
  const lastOrders = useRef(-1);
  const lastSplit = useRef<boolean | null>(null);
  const show = useUI((s) => s.screen === "game" && !s.paused && !s.tutorial);

  const didSync = useRef(false);
  const lastPulse = useRef(Number.NaN);

  useFrame((state) => {
    const g = runtime.game;
    if (didSync.current && !runtime.sceneActive) return;
    didSync.current = true;
    const d = g?.logistics.delivery;
    let inUse = false;
    if (d) {
      for (let i = 0; i < d.terminalUsers.length; i++) {
        if (d.terminalUsers[i]) {
          inUse = true;
          break;
        }
      }
    }
    const ordersCount = d?.warehouseOrders.length ?? 0;
    const pulse = g?.extra.reduced ? 1 : 1 + Math.sin(state.clock.elapsedTime * 4.5) * 0.07;
    if (ringRef.current && pulse !== lastPulse.current) {
      lastPulse.current = pulse;
      ringRef.current.scale.set(pulse, pulse, 1);
    }

    if (
      lastInUse.current !== inUse ||
      lastOrders.current !== ordersCount ||
      lastSplit.current !== splitActive
    ) {
      lastInUse.current = inUse;
      lastOrders.current = ordersCount;
      lastSplit.current = splitActive;
      const accent = inUse ? "#3ecf8e" : ordersCount > 0 ? "#f2c230" : "#38bdf8";
      if (screenMat.current) {
        screenMat.current.color.set(accent);
        screenMat.current.emissive.set(accent);
      }
      const label = inUse
        ? "TERMINAL EM USO · ESC FECHA"
        : ordersCount > 0
          ? `TERMINAL DE DISTRIBUIÇÃO · ${ordersCount} pedido${ordersCount > 1 ? "s" : ""} · [E]`
          : "TERMINAL DE DISTRIBUIÇÃO · [E]";
      if (text.current) {
        text.current.textContent = label;
      }
      if (splitActive && spriteMat.current) {
        spriteMat.current.map = terminalBadgeTexture(accent, label);
        spriteMat.current.needsUpdate = true;
      }
    }
  });

  const TERMINAL_RING_GEO = new THREE.RingGeometry(0.9, 1.15, 28);
  const TERMINAL_RING_MAT = new THREE.MeshBasicMaterial({
    color: "#f2c230",
    transparent: true,
    opacity: 0.85,
  });
  const TERMINAL_BASE_GEO = new THREE.BoxGeometry(0.85, 1.1, 0.65);
  const TERMINAL_BASE_MAT = new THREE.MeshStandardMaterial({
    color: "#263238",
    roughness: 0.5,
    metalness: 0.3,
  });
  const TERMINAL_BEZEL_GEO = new THREE.BoxGeometry(0.92, 0.58, 0.1);
  const TERMINAL_BEZEL_MAT = new THREE.MeshStandardMaterial({
    color: "#182026",
    roughness: 0.4,
    metalness: 0.4,
  });
  const TERMINAL_SCREEN_GEO = new THREE.BoxGeometry(0.8, 0.46, 0.03);

  return (
    <group ref={freezeStaticTransform} position={[TERMINAL_POINT.x, 0, TERMINAL_POINT.z]}>
      <mesh
        ref={ringRef}
        rotation-x={-Math.PI / 2}
        position={[0, 0.035, 0]}
        geometry={TERMINAL_RING_GEO}
        material={TERMINAL_RING_MAT}
      />
      <mesh
        ref={freezeStaticTransform}
        castShadow
        position={[0, 0.55, 0]}
        geometry={TERMINAL_BASE_GEO}
        material={TERMINAL_BASE_MAT}
      />
      <mesh
        ref={freezeStaticTransform}
        position={[0, 1.25, -0.08]}
        rotation-x={-0.35}
        geometry={TERMINAL_BEZEL_GEO}
        material={TERMINAL_BEZEL_MAT}
      />
      <mesh
        ref={freezeStaticTransform}
        position={[0, 1.26, -0.02]}
        rotation-x={-0.35}
        geometry={TERMINAL_SCREEN_GEO}
      >
        <meshStandardMaterial
          ref={screenMat}
          color="#f2c230"
          emissive="#f2c230"
          emissiveIntensity={0.65}
        />
      </mesh>
      {show && !splitActive && (
        <Html position={[0, 2.05, 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}>
          <span
            ref={text}
            className="whitespace-nowrap rounded border border-primary/70 bg-background/92 px-2 py-1 text-[10px] font-bold text-primary shadow"
          />
        </Html>
      )}
      {show && splitActive && (
        <sprite ref={freezeStaticTransform} position={[0, 2.1, 0]} scale={[3.8, 0.88, 1]}>
          <spriteMaterial ref={spriteMat} transparent depthWrite={false} />
        </sprite>
      )}
    </group>
  );
}

function addMagneticLine(parts: Part[], pts: readonly AgvPoint[], color: string, width: number) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const horizontal = Math.abs(dx) >= Math.abs(dz);
    parts.push({
      x: (a.x + b.x) / 2,
      y: 0.026,
      z: (a.z + b.z) / 2,
      w: horizontal ? len + width : width,
      h: 0.018,
      d: horizontal ? width : len + width,
      color,
    });
  }
}

function AgvMagneticTrack() {
  const groupRefs = useRef<(THREE.Group | null)[]>([]);
  const routeParts = useMemo(
    () =>
      AGV_ROUTE_OPTIONS.map((route) => {
        const parts: Part[] = [];
        const mainColor =
          route.risk === "baixo" ? "#34d399" : route.risk === "moderado" ? "#38bdf8" : "#fb923c";
        const branchColor =
          route.risk === "baixo" ? "#6ee7b7" : route.risk === "moderado" ? "#7dd3fc" : "#fdba74";
        addMagneticLine(parts, route.floorPath, mainColor, 0.2);
        for (const branch of route.branches) {
          addMagneticLine(parts, branch, branchColor, 0.14);
        }
        return parts;
      }),
    [],
  );

  const lastActive = useRef<boolean | null>(null);
  const lastSelected = useRef(-1);

  useFrame(() => {
    const d = runtime.game?.logistics.delivery;
    const active = Boolean(d && d.agvLevel > 0);
    const selected = d?.agvRoute ?? 0;
    if (active === lastActive.current && selected === lastSelected.current) return;
    lastActive.current = active;
    lastSelected.current = selected;
    for (let i = 0; i < AGV_ROUTE_OPTIONS.length; i++) {
      const grp = groupRefs.current[i];
      if (grp) grp.visible = active && selected === i;
    }
  });

  return (
    <group>
      {routeParts.map((parts, idx) => (
        <group
          key={idx}
          ref={(el) => {
            groupRefs.current[idx] = el;
            freezeStaticTransform(el);
          }}
          visible={false}
        >
          <Instances parts={parts} castShadow={false} />
        </group>
      ))}
    </group>
  );
}

const AGV_BODY_GEO = new THREE.BoxGeometry(0.8, 0.38, 1.1);
const AGV_TRIM_GEO = (() => {
  const top = new THREE.BoxGeometry(0.76, 0.08, 0.96);
  const w = new THREE.CylinderGeometry(0.12, 0.12, 0.08, 10);
  const g = mergeVehicleParts([
    { geometry: top, color: "#34434a", y: 0.43 },
    { geometry: w, color: "#263035", x: -0.42, y: 0.13, z: -0.3, rx: 0, rz: Math.PI / 2 },
    { geometry: w, color: "#263035", x: -0.42, y: 0.13, z: 0.3, rx: 0, rz: Math.PI / 2 },
    { geometry: w, color: "#263035", x: 0.42, y: 0.13, z: -0.3, rx: 0, rz: Math.PI / 2 },
    { geometry: w, color: "#263035", x: 0.42, y: 0.13, z: 0.3, rx: 0, rz: Math.PI / 2 },
  ]);
  top.dispose();
  w.dispose();
  return g;
})();
const AGV_BUMPER_GEO = new THREE.BoxGeometry(0.6, 0.1, 0.02);
const AGV_BEACON_GEO = new THREE.SphereGeometry(0.07, 8, 8);
const AGV_BODY_MAT = new THREE.MeshStandardMaterial({
  color: "#e5ebe4",
  roughness: 0.55,
  metalness: 0.15,
});
const AGV_BUMPER_MAT = new THREE.MeshStandardMaterial({
  color: "#62cfa6",
  emissive: "#62cfa6",
  emissiveIntensity: 0.7,
});

function AgvView({ index }: { index: number }) {
  const ref = useRef<THREE.Group>(null);
  const beacon = useRef<THREE.MeshStandardMaterial>(null);
  const lastStopped = useRef<boolean | null>(null);
  const lastBeaconOn = useRef<boolean | null>(null);
  const lastX = useRef(Number.NaN);
  const lastZ = useRef(Number.NaN);
  const lastHeading = useRef(Number.NaN);
  const didSync = useRef(false);
  useFrame(() => {
    const g = runtime.game;
    const d = g?.logistics.delivery;
    const a = d?.agvs[index];
    const o = ref.current;
    if (!g || !d || !a || !o) return;
    if (didSync.current && !runtime.sceneActive) return;
    const vis = d.agvLevel >= (index === 0 ? 1 : 3);
    if (!vis && !o.visible && didSync.current) return;
    didSync.current = true;
    if (o.visible !== vis) o.visible = vis;
    if (!vis) return;
    if (a.x !== lastX.current || a.z !== lastZ.current) {
      lastX.current = a.x;
      lastZ.current = a.z;
      o.position.set(a.x, 0, a.z);
    }
    if (a.heading !== lastHeading.current) {
      lastHeading.current = a.heading;
      o.rotation.y = a.heading;
    }
    if (beacon.current) {
      if (lastStopped.current !== a.stopped) {
        lastStopped.current = a.stopped;
        const c = a.stopped ? "#f59e0b" : "#62cfa6";
        beacon.current.color.set(c);
        beacon.current.emissive.set(c);
      }
      const on = Math.sin(g.time * 7) > 0;
      if (on !== lastBeaconOn.current) {
        lastBeaconOn.current = on;
        beacon.current.emissiveIntensity = on ? 1.5 : 0.25;
      }
    }
  });
  return (
    <group ref={ref} visible={false}>
      <mesh
        ref={freezeStaticTransform}
        castShadow
        position={[0, 0.22, 0]}
        geometry={AGV_BODY_GEO}
        material={AGV_BODY_MAT}
      />
      <mesh ref={freezeStaticTransform} geometry={AGV_TRIM_GEO} material={VEHICLE_VERTEX_MAT} />
      <mesh
        ref={freezeStaticTransform}
        position={[0, 0.35, 0.56]}
        geometry={AGV_BUMPER_GEO}
        material={AGV_BUMPER_MAT}
      />
      <mesh ref={freezeStaticTransform} position={[0.3, 0.52, -0.4]} geometry={AGV_BEACON_GEO}>
        <meshStandardMaterial ref={beacon} color="#f1dc85" emissive="#f1dc85" />
      </mesh>
    </group>
  );
}

const AISLE_BODY_GEO = new THREE.BoxGeometry(0.78, 0.36, 1.05);
const AISLE_TRIM_GEO = (() => {
  const top = new THREE.BoxGeometry(0.72, 0.08, 0.92);
  const w = new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10);
  const g = mergeVehicleParts([
    { geometry: top, color: "#1f2937", y: 0.42 },
    { geometry: w, color: "#171b1d", x: -0.4, y: 0.12, z: -0.28, rz: Math.PI / 2 },
    { geometry: w, color: "#171b1d", x: -0.4, y: 0.12, z: 0.28, rz: Math.PI / 2 },
    { geometry: w, color: "#171b1d", x: 0.4, y: 0.12, z: -0.28, rz: Math.PI / 2 },
    { geometry: w, color: "#171b1d", x: 0.4, y: 0.12, z: 0.28, rz: Math.PI / 2 },
  ]);
  top.dispose();
  w.dispose();
  return g;
})();
const AISLE_BUMPER_GEO = new THREE.BoxGeometry(0.64, 0.12, 0.03);
const AISLE_BEACON_GEO = new THREE.SphereGeometry(0.08, 8, 8);
const AISLE_BODY_MAT = new THREE.MeshStandardMaterial({
  color: "#f59e0b",
  roughness: 0.45,
  metalness: 0.2,
});
const AISLE_BUMPER_MAT = new THREE.MeshStandardMaterial({
  color: "#fef08a",
  emissive: "#f59e0b",
  emissiveIntensity: 0.85,
});

function AisleAgvView({ index }: { index: number }) {
  const ref = useRef<THREE.Group>(null);
  const beacon = useRef<THREE.MeshStandardMaterial>(null);
  const lastX = useRef(Number.NaN);
  const lastZ = useRef(Number.NaN);
  const lastHeading = useRef(Number.NaN);
  const lastBeaconIntensity = useRef(-1);
  const didSync = useRef(false);
  useFrame(() => {
    const g = runtime.game;
    const a = g?.logistics.delivery.aisleAgvs[index];
    const o = ref.current;
    if (!g || !a || !o) return;
    if (didSync.current && !runtime.sceneActive) return;
    if (!a.active && !o.visible && didSync.current) return;
    didSync.current = true;
    if (o.visible !== a.active) o.visible = a.active;
    if (!a.active) return;
    if (a.x !== lastX.current || a.z !== lastZ.current) {
      lastX.current = a.x;
      lastZ.current = a.z;
      o.position.set(a.x, 0, a.z);
    }
    if (a.heading !== lastHeading.current) {
      lastHeading.current = a.heading;
      o.rotation.y = a.heading;
    }
    if (beacon.current) {
      const nextIntensity = g.extra.reduced ? 0.9 : Math.sin(g.time * 8 + index) > 0 ? 1.6 : 0.2;
      if (nextIntensity !== lastBeaconIntensity.current) {
        lastBeaconIntensity.current = nextIntensity;
        beacon.current.emissiveIntensity = nextIntensity;
      }
    }
  });
  return (
    <group ref={ref} visible={false}>
      <mesh
        ref={freezeStaticTransform}
        castShadow
        position={[0, 0.22, 0]}
        geometry={AISLE_BODY_GEO}
        material={AISLE_BODY_MAT}
      />
      <mesh ref={freezeStaticTransform} geometry={AISLE_TRIM_GEO} material={VEHICLE_VERTEX_MAT} />
      <mesh
        ref={freezeStaticTransform}
        position={[0, 0.28, 0.54]}
        geometry={AISLE_BUMPER_GEO}
        material={AISLE_BUMPER_MAT}
      />
      <mesh ref={freezeStaticTransform} position={[0, 0.52, -0.3]} geometry={AISLE_BEACON_GEO}>
        <meshStandardMaterial ref={beacon} color="#fbbf24" emissive="#f59e0b" />
      </mesh>
    </group>
  );
}

const SUPPLIER_BODY_GEO = mergeColoredBoxes([
  { x: 0, y: 1.35, z: 0, w: 2.3, h: 2.3, d: 5.4, color: "#e2e8f0" },
  { x: 0, y: 1.35, z: 0, w: 2.34, h: 0.35, d: 5.42, color: "#f59e0b" },
  { x: 0, y: 0.95, z: 3.35, w: 2.1, h: 1.6, d: 1.4, color: "#d97706" },
]);
const SUPPLIER_GLASS_GEO = new THREE.BoxGeometry(1.7, 0.55, 0.05);
const SUPPLIER_GLASS_MAT = new THREE.MeshStandardMaterial({ color: "#93c5fd", roughness: 0.2 });

function SupplierTruckView() {
  const ref = useRef<THREE.Group>(null);
  const sprite = useRef<THREE.Sprite>(null);
  const lastActive = useRef<boolean | null>(null);
  const lastUnloaded = useRef(-1);
  const lastTotal = useRef(-1);
  const lastSec = useRef(-1);
  const badge = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return { canvas, ctx, texture };
  }, []);
  useEffect(() => () => badge.texture.dispose(), [badge]);

  const didSync = useRef(false);

  useFrame((_, delta) => {
    const g = runtime.game;
    const st = g?.logistics.delivery.supplierTruck;
    const root = ref.current;
    if (!g || !st || !root) return;
    if (didSync.current && !runtime.sceneActive) return;
    const targetX = st.active ? SUPPLIER_DOCK.dockX : SUPPLIER_DOCK.dockX - 7;
    const sec = st.active ? Math.ceil(st.timeLeft) : Math.max(1, Math.ceil(st.nextArriveIn));
    if (
      didSync.current &&
      root.position.x === targetX &&
      lastActive.current === st.active &&
      lastUnloaded.current === st.unloaded &&
      lastTotal.current === st.totalPallets &&
      lastSec.current === sec
    ) {
      return;
    }
    didSync.current = true;
    if (Math.abs(targetX - root.position.x) > 0.002) {
      root.position.x += (targetX - root.position.x) * (1 - Math.exp(-5 * Math.min(delta, 0.05)));
    } else if (root.position.x !== targetX) {
      root.position.x = targetX;
    }
    const showTruck = root.position.x > SUPPLIER_DOCK.dockX - 6.6;
    if (root.visible !== showTruck) root.visible = showTruck;
    if (
      (lastActive.current !== st.active ||
        lastUnloaded.current !== st.unloaded ||
        lastTotal.current !== st.totalPallets ||
        lastSec.current !== sec) &&
      badge.ctx
    ) {
      lastActive.current = st.active;
      lastUnloaded.current = st.unloaded;
      lastTotal.current = st.totalPallets;
      lastSec.current = sec;
      const { ctx, canvas, texture } = badge;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = st.active ? "rgba(24, 18, 10, 0.92)" : "rgba(18, 24, 28, 0.85)";
      ctx.beginPath();
      ctx.roundRect(8, 8, canvas.width - 16, canvas.height - 16, 18);
      ctx.fill();
      ctx.strokeStyle = st.active && st.timeLeft <= 12 ? "#ef4444" : "#f59e0b";
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.fillStyle = st.active ? "#fde68a" : "#cbd5e1";
      ctx.font = '800 34px "Inter", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const label = st.active
        ? `FORNECEDOR · ${st.unloaded}/${st.totalPallets} · ${sec}s`
        : `PRÓXIMO FORNECEDOR · ${sec}s`;
      ctx.fillText(label, canvas.width / 2, canvas.height / 2 + 2, canvas.width - 36);
      texture.needsUpdate = true;
    }
  });

  return (
    <group>
      <group ref={ref} position={[SUPPLIER_DOCK.dockX - 7, 0, SUPPLIER_DOCK.z]}>
        <mesh
          ref={freezeStaticTransform}
          castShadow
          geometry={SUPPLIER_BODY_GEO}
          material={VEHICLE_VERTEX_MAT}
        />
        <mesh
          ref={freezeStaticTransform}
          position={[0, 1.25, 4.06]}
          geometry={SUPPLIER_GLASS_GEO}
          material={SUPPLIER_GLASS_MAT}
        />
      </group>
      <sprite
        ref={(el) => {
          sprite.current = el;
          freezeStaticTransform(el);
        }}
        position={[SUPPLIER_DOCK.x + 0.6, 2.55, SUPPLIER_DOCK.z]}
        scale={[3.8, 0.95, 1]}
      >
        <spriteMaterial map={badge.texture} transparent depthWrite={false} />
      </sprite>
    </group>
  );
}

const AGV_CTRL_BASE_GEO = new THREE.BoxGeometry(0.65, 1, 0.5);
const AGV_CTRL_SCREEN_GEO = new THREE.BoxGeometry(0.55, 0.35, 0.08);
const AGV_CTRL_BASE_MAT = new THREE.MeshStandardMaterial({ color: "#34434a" });

function AgvControl({ splitActive = false }: { splitActive?: boolean }) {
  const text = useRef<HTMLSpanElement>(null);
  const screenMat = useRef<THREE.MeshStandardMaterial>(null);
  const spriteMat = useRef<THREE.SpriteMaterial>(null);
  const lastLevel = useRef(-1);
  const lastRoute = useRef(-1);
  const lastSplit = useRef<boolean | null>(null);
  const show = useUI((s) => s.screen === "game" && !s.paused && !s.tutorial);

  const didSync = useRef(false);

  useFrame(() => {
    if (didSync.current && !runtime.sceneActive) return;
    didSync.current = true;
    const d = runtime.game?.logistics.delivery;
    const level = d?.agvLevel ?? 0;
    const routeIdx = d?.agvRoute ?? 0;
    if (
      lastLevel.current === level &&
      lastRoute.current === routeIdx &&
      lastSplit.current === splitActive
    ) {
      return;
    }
    lastLevel.current = level;
    lastRoute.current = routeIdx;
    lastSplit.current = splitActive;
    const route = AGV_ROUTE_OPTIONS[routeIdx] ?? AGV_ROUTE_OPTIONS[0];
    const accent =
      level <= 0
        ? "#f59e0b"
        : route.risk === "baixo"
          ? "#34d399"
          : route.risk === "moderado"
            ? "#38bdf8"
            : "#fb923c";
    if (screenMat.current) {
      screenMat.current.color.set(accent);
      screenMat.current.emissive.set(accent);
    }
    const label =
      level > 0
        ? `AGV Nv ${level} · Rota ${route.id + 1}: ${route.shortName} (${route.riskLabel})`
        : "AGV bloqueado · 3★ Fase 1 + Oficina Kaizen";
    if (text.current) {
      text.current.textContent = label;
    }
    if (splitActive && spriteMat.current) {
      spriteMat.current.map = agvControlTexture(accent, label);
      spriteMat.current.needsUpdate = true;
    }
  });
  return (
    <group ref={freezeStaticTransform} position={[AGV_CONTROL.x, 0, AGV_CONTROL.z]}>
      <mesh
        ref={freezeStaticTransform}
        castShadow
        position={[0, 0.5, 0]}
        geometry={AGV_CTRL_BASE_GEO}
        material={AGV_CTRL_BASE_MAT}
      />
      <mesh
        ref={freezeStaticTransform}
        position={[0, 1, 0.1]}
        rotation-x={-0.3}
        geometry={AGV_CTRL_SCREEN_GEO}
      >
        <meshStandardMaterial
          ref={screenMat}
          color="#62cfa6"
          emissive="#62cfa6"
          emissiveIntensity={0.45}
        />
      </mesh>
      {show && !splitActive && (
        <Html position={[0, 1.6, 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}>
          <span
            ref={text}
            className="whitespace-nowrap rounded bg-background/90 px-2 py-1 text-[10px] font-bold text-success"
          />
        </Html>
      )}
      {show && splitActive && (
        <sprite ref={freezeStaticTransform} position={[0, 1.6, 0]} scale={[3.4, 0.85, 1]}>
          <spriteMaterial ref={spriteMat} transparent depthWrite={false} />
        </sprite>
      )}
    </group>
  );
}
