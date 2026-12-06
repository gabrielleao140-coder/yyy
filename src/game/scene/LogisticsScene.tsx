import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useUI } from "../store";
import { isSplitScreenActive } from "./splitLayout";
import {
  MODAL_COLORS,
  fefoHighlightCargo,
  targetAlignmentInfo,
  warehouseVehiclePrompt,
  type LogisticsCargo,
  type PalletJack,
} from "../sim/logistics";
import {
  PRODUCT_BLOCK_LETTER,
  PRODUCT_COLOR_NAME,
  PRODUCT_COLORS,
  PRODUCT_LABEL,
  PRODUCT_SYMBOL,
} from "../sim/items";
import type { Game } from "../sim/game";
import type { ProductKind } from "../sim/types";
import {
  BLOCK_GROUPS,
  HALL,
  HALL_WALL,
  RACK_CORRIDORS,
  RACK_TILES,
  WAREHOUSE_COLUMNS,
  ZONE_LIST,
  ZONES,
  zoneCenter,
  type ZoneId,
} from "../sim/warehouseWorld";
import {
  freezeStaticTransform,
  freezeSubtree,
  mergeColoredBoxes,
  mergeGeometryParts,
} from "./geometryMerge";
import {
  concreteTexture,
  fefoBadgeTexture,
  floorBadgeTexture,
  grainTexture,
  palletSideTexture,
  signTexture,
  vehiclePromptTexture,
} from "./textures";
import { Instances, WarehouseWorld, type Part } from "./WarehouseWorld";
import { runtime } from "./runtime";

const STEEL = "#34434a";
const ORANGE = "#e8871a";
const WOOD = "#9a6840";
const BOX = "#c98a4b";

const ZONE_COLORS: Record<ZoneId, string> = {
  recebimento: MODAL_COLORS.ferroviario,
  bloco: MODAL_COLORS.aeroviario,
  portaPaletes: MODAL_COLORS.maritimo,
  expedicao: MODAL_COLORS.rodoviario,
};

const UNIT_PLANE_GEO = new THREE.PlaneGeometry(1, 1);
const FLOOR_OVERLAY_MATS = new Map<string, THREE.MeshStandardMaterial>();
function getFloorOverlayMat(color: string, opacity: number): THREE.MeshStandardMaterial {
  const key = `${color}:${opacity}`;
  let m = FLOOR_OVERLAY_MATS.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, transparent: true, opacity });
    FLOOR_OVERLAY_MATS.set(key, m);
  }
  return m;
}

const GUIDE_RING_GEO = new THREE.RingGeometry(0.45, 0.65, 24);
const BAY_PLANE_GEO = new THREE.PlaneGeometry(1.08, 0.98);
const PALLET_RING_GEO = new THREE.RingGeometry(0.52, 0.72, 28);
const PALLET_RING_MAT = new THREE.MeshBasicMaterial({
  color: "#3ecf8e",
  transparent: true,
  opacity: 0.95,
});
const GUIDE_LINE_GEO = new THREE.BoxGeometry(0.14, 0.015, 1);
const CHEVRON_GEO = new THREE.ConeGeometry(0.22, 0.34, 3);
const FEFO_RING_GEO = new THREE.RingGeometry(0.56, 0.78, 28);
const FEFO_RING_MAT = new THREE.MeshBasicMaterial({
  color: "#38bdf8",
  transparent: true,
  opacity: 0.92,
});

const _mergeColor = new THREE.Color();
function mergeColoredParts(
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
    _mergeColor.set(p.color);
    for (let v = 0; v < count; v++) {
      colors[v * 3] = _mergeColor.r;
      colors[v * 3 + 1] = _mergeColor.g;
      colors[v * 3 + 2] = _mergeColor.b;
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

// Shared CargoView geometries & materials
const PALLET_CARGO_GEO = mergeColoredBoxes([
  { x: 0, y: -0.11, z: 0, w: 0.9, h: 0.14, d: 0.8, color: WOOD },
  { x: -0.3, y: -0.2, z: 0, w: 0.14, h: 0.12, d: 0.75, color: "#6c4b32" },
  { x: 0, y: -0.2, z: 0, w: 0.14, h: 0.12, d: 0.75, color: "#6c4b32" },
  { x: 0.3, y: -0.2, z: 0, w: 0.14, h: 0.12, d: 0.75, color: "#6c4b32" },
  { x: 0, y: 0.25, z: 0, w: 0.76, h: 0.62, d: 0.66, color: BOX },
]);
const PALLET_CARGO_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.65,
  metalness: 0.05,
});
const SMALL_BOX_GEO = new THREE.BoxGeometry(0.55, 0.5, 0.55);
const CARGO_BOX_MAT = new THREE.MeshStandardMaterial({
  color: BOX,
  roughness: 0.65,
  metalness: 0.05,
});
const SMALL_STRIPS_GEO = (() => {
  const strip = new THREE.BoxGeometry(0.38, 0.22, 0.015);
  const g = mergeGeometryParts([
    { geometry: strip, x: 0, y: 0, z: 0.28 },
    { geometry: strip, x: 0, y: 0, z: -0.28 },
  ]);
  strip.dispose();
  return g;
})();
const SMALL_STRIP_MATS = new Map<string, THREE.MeshStandardMaterial>();
function getSmallStripMat(color: string): THREE.MeshStandardMaterial {
  let m = SMALL_STRIP_MATS.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.65 });
    SMALL_STRIP_MATS.set(color, m);
  }
  return m;
}
const PALLET_SIDES_GEO = (() => {
  const frontBack = new THREE.PlaneGeometry(0.7, 0.48);
  const leftRight = new THREE.PlaneGeometry(0.6, 0.48);
  const g = mergeGeometryParts([
    { geometry: frontBack, x: 0, y: 0.26, z: 0.338, ry: 0 },
    { geometry: frontBack, x: 0, y: 0.26, z: -0.338, ry: Math.PI },
    { geometry: leftRight, x: 0.388, y: 0.26, z: 0, ry: Math.PI / 2 },
    { geometry: leftRight, x: -0.388, y: 0.26, z: 0, ry: -Math.PI / 2 },
  ]);
  frontBack.dispose();
  leftRight.dispose();
  return g;
})();
const PALLET_SIDE_MATS = new Map<ProductKind, THREE.MeshBasicMaterial>();
function getPalletSideMat(product: ProductKind): THREE.MeshBasicMaterial {
  let m = PALLET_SIDE_MATS.get(product);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ map: palletSideTexture(product) });
    PALLET_SIDE_MATS.set(product, m);
  }
  return m;
}

const SIGN_SPRITE_MATS = new Map<THREE.Texture, THREE.SpriteMaterial>();
function getSignSpriteMat(texture: THREE.Texture): THREE.SpriteMaterial {
  let m = SIGN_SPRITE_MATS.get(texture);
  if (!m) {
    m = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
    SIGN_SPRITE_MATS.set(texture, m);
  }
  return m;
}

// MiniProductTop geometries & materials (merged per product)
const MINI_VERTEX_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.38,
  metalness: 0.18,
});
const MINI_FLASH_SHELL_GEO = (() => {
  const body = new THREE.CylinderGeometry(0.08, 0.08, 0.28, 10);
  const head = new THREE.CylinderGeometry(0.12, 0.08, 0.09, 10);
  const g = mergeColoredParts([
    { geometry: body, color: PRODUCT_COLORS.lanterna, rz: Math.PI / 2 },
    { geometry: head, color: "#e2e8f0", x: 0.16, rz: Math.PI / 2 },
  ]);
  body.dispose();
  head.dispose();
  return g;
})();
const MINI_FLASH_LENS_GEO = new THREE.CircleGeometry(0.1, 10);
const MINI_FLASH_LENS_MAT = new THREE.MeshStandardMaterial({
  color: "#fef08a",
  emissive: "#fde047",
  emissiveIntensity: 0.6,
});
const MINI_RADIO_GEO = (() => {
  const body = new THREE.BoxGeometry(0.26, 0.18, 0.14);
  const grill = new THREE.BoxGeometry(0.18, 0.11, 0.015);
  const ant = new THREE.CylinderGeometry(0.012, 0.015, 0.18, 6);
  const g = mergeColoredParts([
    { geometry: body, color: PRODUCT_COLORS.radio },
    { geometry: grill, color: "#1e293b", z: 0.075 },
    { geometry: ant, color: "#94a3b8", x: 0.09, y: 0.16 },
  ]);
  body.dispose();
  grill.dispose();
  ant.dispose();
  return g;
})();
const MINI_REMOTE_GEO = (() => {
  const body = new THREE.BoxGeometry(0.3, 0.1, 0.18);
  const stick = new THREE.CylinderGeometry(0.032, 0.032, 0.03, 8);
  const g = mergeColoredParts([
    { geometry: body, color: PRODUCT_COLORS.controle },
    { geometry: stick, color: "#1e293b", x: -0.08, y: 0.065 },
    { geometry: stick, color: "#1e293b", x: 0.08, y: 0.065 },
  ]);
  body.dispose();
  stick.dispose();
  return g;
})();

// JackView geometries & materials
const JACK_BODY_GEO = (() => {
  const tine = new THREE.BoxGeometry(0.13, 0.09, 1.25);
  const base = new THREE.BoxGeometry(0.65, 0.35, 0.35);
  const g = mergeGeometryParts([
    { geometry: tine, x: -0.25, y: 0.12, z: 0.45 },
    { geometry: tine, x: 0.25, y: 0.12, z: 0.45 },
    { geometry: base, x: 0, y: 0.28, z: -0.15 },
  ]);
  tine.dispose();
  base.dispose();
  return g;
})();
const JACK_POLE_GEO = new THREE.BoxGeometry(0.07, 1.25, 0.07);
const JACK_GRIP_GEO = new THREE.BoxGeometry(0.55, 0.08, 0.08);
const JACK_WHEELS_GEO = (() => {
  const w = new THREE.CylinderGeometry(0.13, 0.13, 0.09, 10);
  const g = mergeGeometryParts([
    { geometry: w, x: -0.3, y: 0.18, z: -0.25, rz: Math.PI / 2 },
    { geometry: w, x: 0.3, y: 0.18, z: -0.25, rz: Math.PI / 2 },
  ]);
  w.dispose();
  return g;
})();
const JACK_STEEL_MAT = new THREE.MeshStandardMaterial({
  color: STEEL,
  roughness: 0.65,
  metalness: 0.45,
});
const JACK_GRIP_MAT = new THREE.MeshStandardMaterial({
  color: "#20272b",
  roughness: 0.65,
  metalness: 0.05,
});
const JACK_WHEEL_MAT = new THREE.MeshStandardMaterial({ color: "#171b1d" });
const JACK_COLOR_MATS = new Map<string, THREE.MeshStandardMaterial>();
function getJackColorMat(color: string): THREE.MeshStandardMaterial {
  let m = JACK_COLOR_MATS.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0.05 });
    JACK_COLOR_MATS.set(color, m);
  }
  return m;
}

function AreaSign({
  text,
  color,
  position,
  width = 3,
}: {
  text: string;
  color: string;
  position: [number, number, number];
  width?: number;
}) {
  const texture = useMemo(() => signTexture(text, "#1b2429", color), [text, color]);
  const spriteMat = useMemo(() => getSignSpriteMat(texture), [texture]);
  return (
    <sprite
      ref={freezeStaticTransform}
      position={position}
      scale={[width, width * 0.28, 1]}
      material={spriteMat}
    />
  );
}

const FLOOR_BADGE_MATS = new Map<THREE.Texture, THREE.MeshBasicMaterial>();
function getFloorBadgeMat(texture: THREE.Texture): THREE.MeshBasicMaterial {
  let m = FLOOR_BADGE_MATS.get(texture);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    FLOOR_BADGE_MATS.set(texture, m);
  }
  return m;
}

function FloorBadge({
  letter,
  subtitle,
  color,
  position,
  size = 2.1,
}: {
  letter: string;
  subtitle: string;
  color: string;
  position: [number, number, number];
  size?: number;
}) {
  const mat = useMemo(
    () => getFloorBadgeMat(floorBadgeTexture(letter, subtitle, color)),
    [letter, subtitle, color],
  );
  return (
    <mesh
      ref={freezeStaticTransform}
      rotation-x={-Math.PI / 2}
      position={position}
      scale={[size, size, 1]}
      geometry={UNIT_PLANE_GEO}
      material={mat}
    />
  );
}

function WarehouseShell({ splitActive }: { splitActive: boolean }) {
  const floor = useMemo(() => concreteTexture(), []);
  const grain = useMemo(() => grainTexture([16, 10]), []);
  const hallW = HALL_WALL.east - HALL_WALL.west + 1;
  const hallD = HALL_WALL.south - HALL_WALL.north + 1;
  const hallCenterX = (HALL_WALL.west + HALL_WALL.east) / 2;
  const hallCenterZ = (HALL_WALL.north + HALL_WALL.south) / 2;

  const parts = useMemo(() => {
    const p: Part[] = [];
    const add = (x: number, y: number, z: number, w: number, h: number, d: number, color: string) =>
      p.push({ x, y, z, w, h, d, color });

    // Paredes norte, sul e oeste sólidas; parede leste panorâmica (guarda-corpo + vidro).
    const wallH = 2.8;
    add(hallCenterX, wallH / 2, HALL_WALL.north, hallW, wallH, 0.28, STEEL);
    add(hallCenterX, wallH / 2, HALL_WALL.south, hallW, wallH, 0.28, STEEL);
    add(HALL_WALL.west, wallH / 2, hallCenterZ, 0.28, wallH, hallD, STEEL);

    // Guarda-corpo baixo + viga superior na fachada leste para ver a Área de Modais.
    add(HALL_WALL.east, 0.22, hallCenterZ, 0.3, 0.44, hallD, STEEL);
    add(HALL_WALL.east, 1.02, hallCenterZ, 0.14, 0.09, hallD, ZONE_COLORS.expedicao);
    add(HALL_WALL.east, 2.74, hallCenterZ, 0.28, 0.16, hallD, STEEL);
    for (let z = HALL.z0; z <= HALL.z1; z += 5) {
      add(HALL_WALL.east, wallH / 2, z, 0.16, wallH, 0.16, "#4b5b63");
    }

    // Colunas de apoio internas e pilastras ao longo das paredes sólidas do HALL.
    for (const col of WAREHOUSE_COLUMNS) {
      add(col.x, 1.8, col.z, 0.68, 3.6, 0.68, STEEL);
      add(col.x, 0.22, col.z, 0.74, 0.44, 0.74, ZONE_COLORS.expedicao);
    }
    for (let x = HALL.x0; x <= HALL.x1; x += 10) {
      add(x, 1.75, HALL_WALL.north + 0.1, 0.4, 3.5, 0.4, "#4b5b63");
      add(x, 1.75, HALL_WALL.south - 0.1, 0.4, 3.5, 0.4, "#4b5b63");
    }
    for (let z = HALL.z0; z <= HALL.z1; z += 10) {
      add(HALL_WALL.west + 0.1, 1.75, z, 0.4, 3.5, 0.4, "#4b5b63");
    }

    // Faixas de sinalização no contorno de cada zona.
    for (const zone of ZONE_LIST) {
      const color = ZONE_COLORS[zone.id];
      const cx = (zone.x0 + zone.x1) / 2;
      const cz = (zone.z0 + zone.z1) / 2;
      const w = zone.x1 - zone.x0 + 1;
      const d = zone.z1 - zone.z0 + 1;
      add(cx, 0.018, zone.z0 - 0.45, w, 0.025, 0.16, color);
      add(cx, 0.018, zone.z1 + 0.45, w, 0.025, 0.16, color);
      add(zone.x0 - 0.45, 0.018, cz, 0.16, 0.025, d, color);
      add(zone.x1 + 0.45, 0.018, cz, 0.16, 0.025, d, color);
    }

    // Marcações das posições de piso dos 3 blocos LIFO (2 colunas × 3 profundidades por produto).
    for (const block of BLOCK_GROUPS) {
      for (const x of block.cols) {
        for (const z of block.depths) {
          add(x, 0.02, z - 0.52, 1.05, 0.02, 0.08, block.color);
          add(x, 0.02, z + 0.52, 1.05, 0.02, 0.08, block.color);
          add(x - 0.5, 0.02, z, 0.08, 0.02, 1.05, block.color);
          add(x + 0.5, 0.02, z, 0.08, 0.02, 1.05, block.color);
        }
      }
    }

    // Estantes porta-paletes e faixas coloridas por corredor (amarelo, azul, verde).
    for (const c of RACK_CORRIDORS) {
      add(
        (ZONES.portaPaletes.x0 + ZONES.portaPaletes.x1) / 2,
        0.018,
        (c.corridorZ0 + c.corridorZ1) / 2,
        ZONES.portaPaletes.x1 - ZONES.portaPaletes.x0 - 1,
        0.02,
        0.22,
        c.color,
      );
    }
    for (const rack of RACK_TILES) {
      for (const px of [-0.45, 0.45])
        for (const pz of [-0.44, 0.44]) add(rack.x + px, 1.05, rack.z + pz, 0.07, 2.1, 0.07, STEEL);
      for (const y of [0.22, 1.08, 1.92]) add(rack.x, y, rack.z, 1, 0.09, 1, rack.color);
      add(rack.x, 0.09, rack.z, 0.92, 0.12, 0.92, "#6c4b32");
    }

    return p;
  }, [hallCenterX, hallCenterZ, hallD, hallW]);

  return (
    <group>
      <mesh
        ref={freezeStaticTransform}
        rotation-x={-Math.PI / 2}
        position={[hallCenterX, -0.02, hallCenterZ]}
        receiveShadow
      >
        <planeGeometry args={[hallW, hallD]} />
        <meshStandardMaterial map={floor} color="#9aa7a8" roughnessMap={grain} roughness={0.95} />
      </mesh>
      <WarehouseWorld splitActive={splitActive} />
      <Instances parts={parts} />
      {/* Painel de vidro panorâmico ao longo da parede leste */}
      <mesh ref={freezeStaticTransform} position={[HALL_WALL.east, 1.56, hallCenterZ]}>
        <boxGeometry args={[0.06, 2.22, hallD - 0.3]} />
        <meshStandardMaterial
          color="#bfe8f7"
          transparent
          opacity={0.18}
          roughness={0.08}
          metalness={0.25}
          depthWrite={false}
        />
      </mesh>
      {ZONE_LIST.map((zone) => {
        const center = zoneCenter(zone);
        const w = zone.x1 - zone.x0 + 1;
        const d = zone.z1 - zone.z0 + 1;
        const color = ZONE_COLORS[zone.id];
        return (
          <group key={zone.id}>
            <mesh
              ref={freezeStaticTransform}
              rotation-x={-Math.PI / 2}
              position={[center.x, 0.012, center.z]}
              scale={[w, d, 1]}
              geometry={UNIT_PLANE_GEO}
              material={getFloorOverlayMat(color, 0.14)}
            />
            <AreaSign
              text={zone.name.toUpperCase()}
              color={color}
              position={[center.x, 3.85, center.z]}
              width={6.2}
            />
          </group>
        );
      })}
      {BLOCK_GROUPS.map((block) => {
        const cx = (block.cols[0] + block.cols[1]) / 2;
        return (
          <group key={block.product}>
            <mesh
              ref={freezeStaticTransform}
              rotation-x={-Math.PI / 2}
              position={[cx, 0.014, block.depths[1]]}
              scale={[2.5, 4.6, 1]}
              geometry={UNIT_PLANE_GEO}
              material={getFloorOverlayMat(block.color, 0.22)}
            />
            <FloorBadge
              letter={block.letter}
              subtitle={PRODUCT_LABEL[block.product].toUpperCase()}
              color={block.color}
              position={[cx, 0.024, block.depths[0] + 1.35]}
              size={2.1}
            />
            <AreaSign
              text={`BLOCO ${block.letter} ${PRODUCT_SYMBOL[block.product]} ${PRODUCT_LABEL[block.product].toUpperCase()}`}
              color={block.color}
              position={[cx, 2.55, block.depths[2] - 0.5]}
              width={4.2}
            />
          </group>
        );
      })}
      {RACK_CORRIDORS.map((corridor) => {
        const letter = PRODUCT_BLOCK_LETTER[corridor.product];
        const symbol = PRODUCT_SYMBOL[corridor.product];
        const midZ = (corridor.corridorZ0 + corridor.corridorZ1) / 2;
        const midX = (ZONES.portaPaletes.x0 + ZONES.portaPaletes.x1) / 2;
        return (
          <group key={corridor.product}>
            <mesh
              ref={freezeStaticTransform}
              rotation-x={-Math.PI / 2}
              position={[midX, 0.014, midZ]}
              scale={[ZONES.portaPaletes.x1 - ZONES.portaPaletes.x0 + 0.5, 2.7, 1]}
              geometry={UNIT_PLANE_GEO}
              material={getFloorOverlayMat(corridor.color, 0.2)}
            />
            <FloorBadge
              letter={letter}
              subtitle={corridor.colorName.toUpperCase()}
              color={corridor.color}
              position={[ZONES.portaPaletes.x0 + 0.2, 0.024, midZ]}
              size={2.1}
            />
            <FloorBadge
              letter={letter}
              subtitle={PRODUCT_LABEL[corridor.product].toUpperCase()}
              color={corridor.color}
              position={[midX + 1.5, 0.024, midZ]}
              size={2.0}
            />
            <AreaSign
              text={`CORREDOR ${letter} ${symbol} ${PRODUCT_LABEL[corridor.product].toUpperCase()}`}
              color={corridor.color}
              position={[ZONES.portaPaletes.x0 + 3.5, 2.75, corridor.corridorZ0 + 0.6]}
              width={4.6}
            />
          </group>
        );
      })}
    </group>
  );
}

function findJackOwner(jacks: readonly PalletJack[]): number {
  for (let i = 0; i < jacks.length; i++) {
    if (jacks[i]!.owner >= 0) return jacks[i]!.owner;
  }
  return -1;
}

function hasCarriedLogisticsCargo(g: Game, idx: number): boolean {
  const s = g.logistics;
  const w = s.workers[idx];
  if (!w) return false;
  if (w.vehicle === "empilhadeira" && s.forklift.driver === idx) return s.forklift.cargo >= 0;
  if (w.jack >= 0) return (s.jacks[w.jack]?.cargo ?? -1) >= 0;
  return false;
}

function TargetHighlight() {
  const guideRoot = useRef<THREE.Group>(null);
  const guideMat = useRef<THREE.MeshBasicMaterial>(null);
  const bayRoot = useRef<THREE.Group>(null);
  const bayMat = useRef<THREE.MeshBasicMaterial>(null);
  const palletRing = useRef<THREE.Group>(null);

  const applyForViewer = useCallback((viewerIdx: number, elapsed: number) => {
    const g = runtime.game;
    const gr = guideRoot.current;
    const br = bayRoot.current;
    const pr = palletRing.current;
    if (!g || !gr || !br || !pr) return;
    if (g.level.mode !== "warehouse") {
      gr.visible = false;
      br.visible = false;
      pr.visible = false;
      return;
    }
    const ui = useUI.getState();
    let idx = viewerIdx;
    if (!runtime.splitActive && ui.onlineRole === null) {
      if (g.logistics.forklift.driver >= 0) {
        idx = g.logistics.forklift.driver;
      } else {
        const jackOwner = findJackOwner(g.logistics.jacks);
        idx = jackOwner >= 0 ? jackOwner : 0;
      }
    }
    if (!hasCarriedLogisticsCargo(g, idx)) {
      if (gr.visible) gr.visible = false;
      if (br.visible) br.visible = false;
      if (pr.visible) pr.visible = false;
      return;
    }
    const target = targetAlignmentInfo(g, idx);
    if (!target) {
      if (gr.visible) gr.visible = false;
      if (br.visible) br.visible = false;
      if (pr.visible) pr.visible = false;
      return;
    }
    const pulse = g.extra.reduced ? 1 : 1 + Math.sin(elapsed * 6) * 0.08;
    const highlightColor = target.valid ? "#3ecf8e" : "#ef4444";

    gr.visible = true;
    gr.position.set(target.x, 0.045, target.z);
    gr.scale.set(pulse, 1, pulse);
    if (guideMat.current) {
      guideMat.current.color.set(highlightColor);
      guideMat.current.opacity = target.valid ? (target.aligned ? 0.95 : 0.72) : 0.9;
    }

    br.visible = true;
    br.position.set(target.slotX, target.slotY, target.slotZ);
    if (bayMat.current) {
      bayMat.current.color.set(highlightColor);
      bayMat.current.opacity = target.valid ? (target.aligned ? 0.52 : 0.24) : 0.48;
    }

    pr.visible = target.valid && target.aligned;
    if (pr.visible) {
      pr.position.set(target.cargoX, 0.048, target.cargoZ);
      pr.scale.set(pulse, 1, pulse);
    }
  }, []);

  useEffect(() => {
    runtime.viewportHooks.add(applyForViewer);
    return () => {
      runtime.viewportHooks.delete(applyForViewer);
    };
  }, [applyForViewer]);

  const didSync = useRef(false);
  useFrame((state) => {
    if (didSync.current && !runtime.sceneActive) return;
    didSync.current = true;
    if (!runtime.splitActive) applyForViewer(useUI.getState().viewPlayer, state.clock.elapsedTime);
  });
  return (
    <group>
      <group ref={guideRoot} visible={false}>
        <mesh ref={freezeStaticTransform} rotation-x={-Math.PI / 2} geometry={GUIDE_RING_GEO}>
          <meshBasicMaterial ref={guideMat} color="#3ecf8e" transparent opacity={0.72} />
        </mesh>
      </group>
      <group ref={bayRoot} visible={false}>
        <mesh ref={freezeStaticTransform} rotation-x={-Math.PI / 2} geometry={BAY_PLANE_GEO}>
          <meshBasicMaterial ref={bayMat} color="#3ecf8e" transparent opacity={0.24} />
        </mesh>
      </group>
      <group ref={palletRing} visible={false}>
        <mesh
          ref={freezeStaticTransform}
          rotation-x={-Math.PI / 2}
          geometry={PALLET_RING_GEO}
          material={PALLET_RING_MAT}
        />
      </group>
    </group>
  );
}

const CHEVRON_COUNT = 5;

function FloorGuideLine() {
  const lineMesh = useRef<THREE.Mesh>(null);
  const lineMat = useRef<THREE.MeshBasicMaterial>(null);
  const chevrons = useRef<(THREE.Mesh | null)[]>([]);
  const chevMats = useRef<(THREE.MeshBasicMaterial | null)[]>([]);

  const wasVisible = useRef(false);

  const applyForViewer = useCallback((viewerIdx: number, elapsed: number) => {
    const g = runtime.game;
    const lm = lineMesh.current;
    if (!g || !lm) return;
    const hideAll = () => {
      if (!wasVisible.current) return;
      wasVisible.current = false;
      lm.visible = false;
      for (let i = 0; i < CHEVRON_COUNT; i++) {
        const ch = chevrons.current[i];
        if (ch && ch.visible) ch.visible = false;
      }
    };
    if (g.level.mode !== "warehouse") {
      hideAll();
      return;
    }
    const ui = useUI.getState();
    let idx = viewerIdx;
    if (!runtime.splitActive && ui.onlineRole === null) {
      if (g.logistics.forklift.driver >= 0) idx = g.logistics.forklift.driver;
      else {
        const jackOwner = findJackOwner(g.logistics.jacks);
        idx = jackOwner >= 0 ? jackOwner : 0;
      }
    }
    if (!hasCarriedLogisticsCargo(g, idx)) {
      hideAll();
      return;
    }
    const target = targetAlignmentInfo(g, idx);
    if (!target) {
      hideAll();
      return;
    }
    const dx = target.slotX - target.cargoX;
    const dz = target.slotZ - target.cargoZ;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.7) {
      hideAll();
      return;
    }
    wasVisible.current = true;
    const yaw = Math.atan2(dx, dz);
    const col = target.valid ? "#3ecf8e" : "#ef4444";

    lm.visible = true;
    lm.position.set((target.cargoX + target.slotX) / 2, 0.036, (target.cargoZ + target.slotZ) / 2);
    lm.rotation.set(0, yaw, 0);
    lm.scale.set(1, 1, Math.max(0.2, dist - 0.5));
    if (lineMat.current) lineMat.current.color.set(col);

    const phaseOffset = g.extra.reduced ? 0 : (elapsed * 0.9) % 1;
    for (let i = 0; i < CHEVRON_COUNT; i++) {
      const ch = chevrons.current[i];
      if (!ch) continue;
      const frac = ((i + phaseOffset) / CHEVRON_COUNT) * 0.86 + 0.08;
      ch.visible = dist > 1.3;
      ch.position.set(target.cargoX + dx * frac, 0.045, target.cargoZ + dz * frac);
      ch.rotation.set(Math.PI / 2, 0, -yaw);
      const mat = chevMats.current[i];
      if (mat) mat.color.set(col);
    }
  }, []);

  useEffect(() => {
    runtime.viewportHooks.add(applyForViewer);
    return () => {
      runtime.viewportHooks.delete(applyForViewer);
    };
  }, [applyForViewer]);

  const didSync = useRef(false);
  useFrame((state) => {
    if (didSync.current && !runtime.sceneActive) return;
    didSync.current = true;
    if (!runtime.splitActive) applyForViewer(useUI.getState().viewPlayer, state.clock.elapsedTime);
  });

  return (
    <group>
      <mesh ref={lineMesh} visible={false} geometry={GUIDE_LINE_GEO}>
        <meshBasicMaterial ref={lineMat} color="#3ecf8e" transparent opacity={0.55} />
      </mesh>
      {Array.from({ length: CHEVRON_COUNT }, (_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            chevrons.current[i] = el;
          }}
          visible={false}
          geometry={CHEVRON_GEO}
        >
          <meshBasicMaterial
            ref={(m) => {
              chevMats.current[i] = m;
            }}
            color="#3ecf8e"
            transparent
            opacity={0.9}
          />
        </mesh>
      ))}
    </group>
  );
}

function FefoHighlight() {
  const ring = useRef<THREE.Mesh>(null);
  const sprite = useRef<THREE.Sprite>(null);
  const spriteMat = useRef<THREE.SpriteMaterial>(null);
  const lastStored = useRef<boolean | null>(null);

  const didSync = useRef(false);
  useFrame((state) => {
    const g = runtime.game;
    const r = ring.current;
    const sp = sprite.current;
    if (!g || !r || !sp) return;
    if (didSync.current && !runtime.sceneActive) return;
    if (g.level.mode !== "warehouse") return;
    const info = fefoHighlightCargo(g);
    if (!info) {
      if (r.visible) r.visible = false;
      if (sp.visible) sp.visible = false;
      didSync.current = true;
      return;
    }
    didSync.current = true;
    const pulse = g.extra.reduced ? 1 : 1 + Math.sin(state.clock.elapsedTime * 5.5) * 0.1;
    r.visible = true;
    r.position.set(info.x, 0.055, info.z);
    r.scale.set(pulse, 1, pulse);

    sp.visible = true;
    sp.position.set(info.x, info.y + 1.15, info.z);
    if (lastStored.current !== info.storedOnce && spriteMat.current) {
      lastStored.current = info.storedOnce;
      spriteMat.current.map = fefoBadgeTexture(info.storedOnce);
      spriteMat.current.needsUpdate = true;
    }
  });

  return (
    <group>
      <mesh
        ref={ring}
        rotation-x={-Math.PI / 2}
        visible={false}
        geometry={FEFO_RING_GEO}
        material={FEFO_RING_MAT}
      />
      <sprite ref={sprite} visible={false} scale={[1.85, 0.48, 1]} renderOrder={9}>
        <spriteMaterial ref={spriteMat} transparent depthWrite={false} />
      </sprite>
    </group>
  );
}

function VehicleContextPrompt() {
  const sprite = useRef<THREE.Sprite>(null);
  const spriteMat = useRef<THREE.SpriteMaterial>(null);
  const lastTone = useRef("");
  const lastPromptText = useRef("");

  const applyForViewer = useCallback((viewerIdx: number) => {
    const g = runtime.game;
    const sp = sprite.current;
    if (!g || !sp) return;
    const ui = useUI.getState();
    if (g.level.mode !== "warehouse" || ui.screen !== "game" || ui.paused || ui.tutorial) {
      sp.visible = false;
      return;
    }
    let idx = viewerIdx;
    if (!runtime.splitActive && ui.onlineRole === null) {
      if (g.logistics.forklift.driver >= 0) {
        idx = g.logistics.forklift.driver;
      } else {
        const jackOwner = findJackOwner(g.logistics.jacks);
        idx = jackOwner >= 0 ? jackOwner : 0;
      }
    }
    const w = g.logistics.workers[idx];
    if (!w || (w.vehicle !== "empilhadeira" && w.jack < 0)) {
      if (sp.visible) sp.visible = false;
      return;
    }
    const prompt = warehouseVehiclePrompt(g, idx, ui.onlineRole !== null);
    if (!prompt) {
      if (sp.visible) sp.visible = false;
      return;
    }
    if (w.vehicle === "empilhadeira") {
      const f = g.logistics.forklift;
      sp.position.set(f.x + Math.sin(f.heading) * 1.35, 1.55, f.z + Math.cos(f.heading) * 1.35);
    } else if (w.jack >= 0) {
      const j = g.logistics.jacks[w.jack];
      if (!j) {
        sp.visible = false;
        return;
      }
      sp.position.set(j.x + Math.sin(j.heading) * 0.4, 1.15, j.z + Math.cos(j.heading) * 0.4);
    } else {
      sp.visible = false;
      return;
    }

    if (
      (lastTone.current !== prompt.tone || lastPromptText.current !== prompt.text) &&
      spriteMat.current
    ) {
      lastTone.current = prompt.tone;
      lastPromptText.current = prompt.text;
      spriteMat.current.map = vehiclePromptTexture(prompt.tone, prompt.text);
      spriteMat.current.needsUpdate = true;
    }
    sp.visible = true;
  }, []);

  useEffect(() => {
    runtime.viewportHooks.add(applyForViewer);
    return () => {
      runtime.viewportHooks.delete(applyForViewer);
    };
  }, [applyForViewer]);

  const didSync = useRef(false);
  useFrame(() => {
    if (didSync.current && !runtime.sceneActive) return;
    didSync.current = true;
    if (!runtime.splitActive) applyForViewer(useUI.getState().viewPlayer);
  });

  return (
    <sprite ref={sprite} visible={false} scale={[2.15, 0.38, 1]} renderOrder={10}>
      <spriteMaterial ref={spriteMat} transparent depthWrite={false} depthTest={false} />
    </sprite>
  );
}

function MiniProductTop({ product }: { product: ProductKind }) {
  if (product === "lanterna") {
    return (
      <group ref={freezeSubtree} position={[0, 0.64, 0]}>
        <mesh geometry={MINI_FLASH_SHELL_GEO} material={MINI_VERTEX_MAT} />
        <mesh
          position={[0.21, 0, 0]}
          rotation-z={-Math.PI / 2}
          geometry={MINI_FLASH_LENS_GEO}
          material={MINI_FLASH_LENS_MAT}
        />
      </group>
    );
  }
  if (product === "radio") {
    return (
      <mesh
        ref={freezeStaticTransform}
        position={[0, 0.66, 0]}
        geometry={MINI_RADIO_GEO}
        material={MINI_VERTEX_MAT}
      />
    );
  }
  return (
    <mesh
      ref={freezeStaticTransform}
      position={[0, 0.63, 0]}
      geometry={MINI_REMOTE_GEO}
      material={MINI_VERTEX_MAT}
    />
  );
}

function CargoView({
  cargo,
  index,
  splitActive,
}: {
  cargo: LogisticsCargo;
  index: number;
  splitActive: boolean;
}) {
  const root = useRef<THREE.Group>(null);
  const tag = useRef<THREE.Group>(null);
  const splitLabel = useRef<THREE.Sprite>(null);
  const text = useRef<HTMLSpanElement>(null);
  const stripMesh = useRef<THREE.Mesh>(null);
  const lastText = useRef("");
  const lastDisplay = useRef<string | null>(null);
  const lastColorProduct = useRef<ProductKind | null>(null);
  const lastStatus = useRef<string>("");
  const lastTextProduct = useRef<ProductKind | null>(null);
  const show = useUI((s) => s.screen === "game" && !s.paused && !s.tutorial) && !splitActive;
  const showSplit = useUI((s) => s.screen === "game" && !s.paused && !s.tutorial) && splitActive;
  const initialColor = cargo.product ? PRODUCT_COLORS[cargo.product] : MODAL_COLORS[cargo.modal];
  const initialStripMat = useMemo(() => getSmallStripMat(initialColor), [initialColor]);
  const sideMat = useMemo(
    () => (cargo.size === "palete" ? getPalletSideMat(cargo.product) : null),
    [cargo.size, cargo.product],
  );
  const shortNameMat = useMemo(() => {
    const label = `[${PRODUCT_BLOCK_LETTER[cargo.product]} ${PRODUCT_SYMBOL[cargo.product]}] ${PRODUCT_LABEL[cargo.product]}`;
    return getSignSpriteMat(signTexture(label, "#182026", PRODUCT_COLORS[cargo.product]));
  }, [cargo.product]);

  const didSync = useRef(false);
  const lastX = useRef(Number.NaN);
  const lastY = useRef(Number.NaN);
  const lastZ = useRef(Number.NaN);

  useFrame(() => {
    const g = runtime.game;
    const c = g?.logistics.cargo[index];
    const o = root.current;
    if (!g || !c || !o) return;
    if (didSync.current && !runtime.sceneActive) return;
    const vis = c.status !== "expedido";
    if (!vis && !o.visible && didSync.current) return;
    didSync.current = true;
    if (o.visible !== vis) o.visible = vis;
    if (!vis) return;
    if (c.x !== lastX.current || c.y !== lastY.current || c.z !== lastZ.current) {
      lastX.current = c.x;
      lastY.current = c.y;
      lastZ.current = c.z;
      o.position.set(c.x, c.y, c.z);
    }
    const mainColor = PRODUCT_COLORS[c.product];
    if (lastColorProduct.current !== c.product) {
      lastColorProduct.current = c.product;
      if (stripMesh.current) stripMesh.current.material = getSmallStripMat(mainColor);
    }
    let near = false;
    for (let i = 0; i < g.players.length; i++) {
      const p = g.players[i]!;
      const dx = p.pos.x - c.x;
      const dz = p.pos.z - c.z;
      if (dx * dx + dz * dz < 20.25) {
        near = true;
        break;
      }
    }
    if (tag.current && tag.current.visible !== near) tag.current.visible = near;
    if (splitLabel.current) splitLabel.current.visible = near && !c.holder;
    if (text.current) {
      const nextDisplay = near && !c.holder ? "" : "none";
      if (lastDisplay.current !== nextDisplay) {
        lastDisplay.current = nextDisplay;
        text.current.style.display = nextDisplay;
      }
      if (
        nextDisplay === "" &&
        (lastStatus.current !== c.status || lastTextProduct.current !== c.product)
      ) {
        lastStatus.current = c.status;
        lastTextProduct.current = c.product;
        const stateTag =
          c.status === "embarque"
            ? "EMBARQUE AGV"
            : c.status === "em_transito"
              ? "EM TRÂNSITO"
              : c.status === "armazenado"
                ? "ESTOQUE"
                : "ARMAZENAR";
        const nextText = `[${PRODUCT_BLOCK_LETTER[c.product]} ${PRODUCT_SYMBOL[c.product]}] ${PRODUCT_LABEL[c.product]} (${PRODUCT_COLOR_NAME[c.product]}) · ${stateTag}`;
        if (lastText.current !== nextText) {
          lastText.current = nextText;
          text.current.textContent = nextText;
          text.current.style.color = mainColor;
          text.current.style.borderColor = mainColor;
        }
      }
    }
  });
  return (
    <group ref={root}>
      {cargo.size === "palete" && sideMat ? (
        <>
          <mesh
            ref={freezeStaticTransform}
            geometry={PALLET_CARGO_GEO}
            material={PALLET_CARGO_MAT}
            castShadow
            receiveShadow
          />
          <mesh ref={freezeStaticTransform} geometry={PALLET_SIDES_GEO} material={sideMat} />
          <MiniProductTop product={cargo.product} />
        </>
      ) : (
        <>
          <mesh
            ref={freezeStaticTransform}
            geometry={SMALL_BOX_GEO}
            material={CARGO_BOX_MAT}
            castShadow
            receiveShadow
          />
          <mesh
            ref={(el) => {
              stripMesh.current = el;
              freezeStaticTransform(el);
            }}
            geometry={SMALL_STRIPS_GEO}
            material={initialStripMat}
          />
        </>
      )}
      <group ref={tag}>
        {show && (
          <Html
            position={[0, 1.18, 0]}
            center
            zIndexRange={[5, 0]}
            style={{ pointerEvents: "none" }}
          >
            <span
              ref={text}
              className="whitespace-nowrap rounded border bg-background/85 px-1.5 py-0.5 text-[10px] font-bold"
              style={{ borderColor: initialColor, color: initialColor }}
            />
          </Html>
        )}
      </group>
      {showSplit && (
        <sprite
          ref={(el) => {
            splitLabel.current = el;
            freezeStaticTransform(el);
          }}
          visible={false}
          position={[0, 1.15, 0]}
          scale={[1.8, 0.46, 1]}
          material={shortNameMat}
        />
      )}
    </group>
  );
}

function JackView({ jack, index }: { jack: PalletJack; index: number }) {
  const root = useRef<THREE.Group>(null);
  const handle = useRef<THREE.Group>(null);
  const color = jack.product ? PRODUCT_COLORS[jack.product] : ORANGE;
  const bodyMat = useMemo(() => getJackColorMat(color), [color]);

  const didSync = useRef(false);
  const lastX = useRef(Number.NaN);
  const lastZ = useRef(Number.NaN);
  const lastHeading = useRef(Number.NaN);
  const lastOwned = useRef<boolean | null>(null);

  useFrame(() => {
    const j = runtime.game?.logistics.jacks[index];
    if (!root.current || !j) return;
    if (didSync.current && !runtime.sceneActive) return;
    didSync.current = true;
    if (j.x !== lastX.current || j.z !== lastZ.current) {
      lastX.current = j.x;
      lastZ.current = j.z;
      root.current.position.set(j.x, 0, j.z);
    }
    if (j.heading !== lastHeading.current) {
      lastHeading.current = j.heading;
      root.current.rotation.y = j.heading;
    }
    const owned = j.owner >= 0;
    if (handle.current && owned !== lastOwned.current) {
      lastOwned.current = owned;
      handle.current.rotation.x = owned ? -0.25 : 0;
    }
  });
  return (
    <group ref={root}>
      <mesh
        ref={freezeStaticTransform}
        geometry={JACK_BODY_GEO}
        material={bodyMat}
        castShadow
        receiveShadow
      />
      <group ref={handle} position={[0, 0.28, -0.35]}>
        <mesh
          ref={freezeStaticTransform}
          position={[0, 0.57, 0]}
          geometry={JACK_POLE_GEO}
          material={JACK_STEEL_MAT}
        />
        <mesh
          ref={freezeStaticTransform}
          position={[0, 1.15, 0]}
          geometry={JACK_GRIP_GEO}
          material={JACK_GRIP_MAT}
        />
      </group>
      <mesh ref={freezeStaticTransform} geometry={JACK_WHEELS_GEO} material={JACK_WHEEL_MAT} />
    </group>
  );
}

export function LogisticsScene({ game }: { game: Game }) {
  const cargoKeys = useUI((s) => s.itemKeys);
  const players = useUI((s) => s.players);
  const onlineRole = useUI((s) => s.onlineRole);
  const splitPref = useUI((s) => s.splitScreen);
  const splitActive = isSplitScreenActive(game.level.mode, players, onlineRole, splitPref);
  const jack0 = game.logistics.jacks[0];
  return (
    <group>
      <ambientLight intensity={0.35} />
      <WarehouseShell splitActive={splitActive} />
      <TargetHighlight />
      <FloorGuideLine />
      <FefoHighlight />
      <VehicleContextPrompt />

      {cargoKeys.map((key) => {
        const index = game.logistics.cargo.findIndex((c) => String(c.id) === key);
        const cargo = game.logistics.cargo[index];
        return cargo ? (
          <CargoView key={key} cargo={cargo} index={index} splitActive={splitActive} />
        ) : null;
      })}
      {game.logistics.jacks.map((jack, i) => (
        <JackView key={i} jack={jack} index={i} />
      ))}
      <AreaSign
        text="PALETEIRAS · E"
        color="#e8871a"
        position={[jack0?.x ?? 5, 1.9, jack0?.z ?? 13]}
        width={2.6}
      />
    </group>
  );
}
