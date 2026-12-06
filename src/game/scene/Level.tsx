import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import type { Game } from "../sim/game";
import type { Tile } from "../sim/types";
import { freezeStaticTransform, freezeSubtree, mergeGeometryParts } from "./geometryMerge";
import { MODELS, useFitted } from "./models";
import { DOCK_COLORS, runtime } from "./runtime";
import {
  concreteTexture,
  counterTopTexture,
  floorTexture,
  grainTexture,
  hazardTexture,
  signTexture,
  wallTexture,
} from "./textures";

const COUNTER_BASES = new Set(["counter", "assembly", "weld", "press", "packer"]);

const UNIT_BOX_GEO = new THREE.BoxGeometry(1, 1, 1);

const DOOR_FRAME_GEO = (() => {
  const jamb = new THREE.BoxGeometry(1, 1.4, 0.06);
  const lintel = new THREE.BoxGeometry(0.3, 0.16, 1);
  const g = mergeGeometryParts([
    { geometry: jamb, x: 0, y: 0.7, z: -0.47 },
    { geometry: jamb, x: 0, y: 0.7, z: 0.47 },
    { geometry: lintel, x: 0, y: 1.42, z: 0 },
  ]);
  jamb.dispose();
  lintel.dispose();
  return g;
})();
const DOOR_PANEL_GEO = new THREE.BoxGeometry(0.16, 1.3, 0.5);
const DOOR_LAMP_GEO = new THREE.SphereGeometry(0.09, 12, 10);

const DOCK_POSTS_GEO = (() => {
  const post = new THREE.BoxGeometry(1, 1.6, 0.08);
  const g = mergeGeometryParts([
    { geometry: post, x: 0, y: 0.8, z: -0.47 },
    { geometry: post, x: 0, y: 0.8, z: 0.47 },
  ]);
  post.dispose();
  return g;
})();
const DOCK_PLATE_GEO = new THREE.PlaneGeometry(1, 0.96);
const DOCK_TOP_GEO = new THREE.BoxGeometry(1.02, 0.12, 1.02);
const DOCK_SIGN_GEO = new THREE.PlaneGeometry(1.5, 0.47);

const SPAWNER_POSTS_GEO = (() => {
  const post = new THREE.BoxGeometry(1, 1.4, 0.08);
  const g = mergeGeometryParts([
    { geometry: post, x: 0, y: 0.7, z: -0.47 },
    { geometry: post, x: 0, y: 0.7, z: 0.47 },
  ]);
  post.dispose();
  return g;
})();
const SPAWNER_HEADER_GEO = new THREE.BoxGeometry(1, 0.4, 1);
const SPAWNER_SIGN_GEO = new THREE.PlaneGeometry(1.3, 0.4);

const STEEL = "#4f7f8c";
const DARK = "#263035";

const PRESS_FRAME_GEO = (() => {
  const pillar = new THREE.BoxGeometry(0.16, 1.2, 0.62);
  const crown = new THREE.BoxGeometry(0.66, 0.16, 0.5);
  const g = mergeGeometryParts([
    { geometry: pillar, x: -0.4, y: 1.5, z: 0 },
    { geometry: crown, x: -0.15, y: 2.12, z: 0 },
  ]);
  pillar.dispose();
  crown.dispose();
  return g;
})();
const PRESS_HAZARD_GEO = new THREE.BoxGeometry(0.46, 0.03, 0.4);
const PRESS_RAM_PISTON_GEO = new THREE.CylinderGeometry(0.06, 0.06, 0.4, 12);
const PRESS_RAM_HEAD_GEO = new THREE.BoxGeometry(0.42, 0.08, 0.38);
const PRESS_GLOW_GEO = new THREE.SphereGeometry(0.05, 10, 8);

const PACKER_GANTRY_GEO = (() => {
  const post = new THREE.BoxGeometry(0.07, 0.7, 0.07);
  const bar = new THREE.BoxGeometry(0.92, 0.08, 0.1);
  const g = mergeGeometryParts([
    { geometry: post, x: -0.42, y: 1.25, z: -0.3 },
    { geometry: post, x: 0.42, y: 1.25, z: -0.3 },
    { geometry: bar, x: 0, y: 1.6, z: -0.3 },
  ]);
  post.dispose();
  bar.dispose();
  return g;
})();
const PACKER_CARTONS_GEO = (() => {
  const box = new THREE.BoxGeometry(0.3, 0.02, 0.3);
  const g = mergeGeometryParts([
    { geometry: box, x: 0.3, y: 0.94, z: -0.28, ry: 0 },
    { geometry: box, x: 0.3, y: 0.965, z: -0.28, ry: 0.08 },
    { geometry: box, x: 0.3, y: 0.99, z: -0.28, ry: 0.16 },
  ]);
  box.dispose();
  return g;
})();
const PACKER_ROLL_GEO = new THREE.CylinderGeometry(0.1, 0.1, 0.16, 16);

const LABELER_POLE_GEO = new THREE.BoxGeometry(0.06, 1.1, 0.06);
const LABELER_SIGN_GEO = new THREE.PlaneGeometry(0.8, 0.25);
const TRUCK_ROOF_GEO = new THREE.PlaneGeometry(1.6, 0.7);

// Shared static materials
const CAP_MAT = new THREE.MeshStandardMaterial({ color: "#2b3236", roughness: 0.6 });
const PRESS_STEEL_MAT = new THREE.MeshStandardMaterial({
  color: STEEL,
  roughness: 0.45,
  metalness: 0.5,
});
const PRESS_PISTON_MAT = new THREE.MeshStandardMaterial({
  color: "#d0d6da",
  metalness: 1,
  roughness: 0.2,
});
const DARK_MAT = new THREE.MeshStandardMaterial({ color: DARK, roughness: 0.4, metalness: 0.6 });
const LABELER_POLE_MAT = new THREE.MeshStandardMaterial({ color: DARK });
const PACKER_GANTRY_MAT = new THREE.MeshStandardMaterial({ color: "#e07a1f", roughness: 0.5 });
const PACKER_ROLL_MAT = new THREE.MeshStandardMaterial({ color: "#c99a5b", roughness: 0.6 });
const PACKER_CARTON_MAT = new THREE.MeshStandardMaterial({ color: "#b9844d", roughness: 0.9 });

let _hazardMat: THREE.MeshStandardMaterial | null = null;
function getHazardMat(): THREE.MeshStandardMaterial {
  if (!_hazardMat) {
    _hazardMat = new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.6 });
  }
  return _hazardMat;
}

const DOCK_COLOR_MATS = new Map<string, THREE.MeshStandardMaterial>();
function getDockColorMat(color: string): THREE.MeshStandardMaterial {
  let m = DOCK_COLOR_MATS.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.5 });
    DOCK_COLOR_MATS.set(color, m);
  }
  return m;
}

const SIGN_MATS = new Map<THREE.Texture, THREE.MeshStandardMaterial>();
function getSignMat(
  map: THREE.Texture,
  emissive?: string,
  emissiveIntensity = 0,
): THREE.MeshStandardMaterial {
  let m = SIGN_MATS.get(map);
  if (!m) {
    m = emissive
      ? new THREE.MeshStandardMaterial({ map, emissive, emissiveIntensity })
      : new THREE.MeshStandardMaterial({ map, roughness: 0.6, side: THREE.DoubleSide });
    SIGN_MATS.set(map, m);
  }
  return m;
}

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _placeMat = new THREE.Matrix4();
const _finalMat = new THREE.Matrix4();

function m4(x: number, y: number, z: number, sx: number, sy: number, sz: number) {
  _pos.set(x, y, z);
  _quat.identity();
  _scale.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_pos, _quat, _scale);
}

function Instanced({
  mats,
  geometry,
  material,
  castShadow = true,
}: {
  mats: THREE.Matrix4[];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow?: boolean;
}) {
  const mesh = useMemo(() => {
    const m = new THREE.InstancedMesh(geometry, material, Math.max(1, mats.length));
    for (let i = 0; i < mats.length; i++) m.setMatrixAt(i, mats[i]!);
    m.count = mats.length;
    m.castShadow = castShadow;
    m.receiveShadow = true;
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    m.updateMatrix();
    m.matrixAutoUpdate = false;
    return m;
  }, [mats, geometry, material, castShadow]);
  return <primitive object={mesh} />;
}

interface ModelPlacement {
  position: [number, number, number];
  rotationY?: number;
}

function InstancedModel({
  url,
  footprint,
  height,
  placements,
  castShadow,
}: {
  url: string;
  footprint?: number | undefined;
  height?: number | undefined;
  placements: ModelPlacement[];
  castShadow?: boolean;
}) {
  const fitted = useFitted(url, { footprint, height });
  const meshes = useMemo(() => {
    if (placements.length === 0) return [];
    fitted.object.updateWorldMatrix(true, true);
    const parts: Array<{
      geometry: THREE.BufferGeometry;
      material: THREE.Material | THREE.Material[];
      localMatrix: THREE.Matrix4;
      castShadow: boolean;
      receiveShadow: boolean;
    }> = [];
    fitted.object.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      parts.push({
        geometry: m.geometry,
        material: m.material,
        localMatrix: m.matrixWorld.clone(),
        castShadow: castShadow ?? m.castShadow,
        receiveShadow: m.receiveShadow,
      });
    });

    const out: THREE.InstancedMesh[] = [];
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p]!;
      const inst = new THREE.InstancedMesh(part.geometry, part.material, placements.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;
      for (let i = 0; i < placements.length; i++) {
        const pl = placements[i]!;
        _pos.set(pl.position[0], pl.position[1], pl.position[2]);
        _euler.set(0, pl.rotationY ?? 0, 0);
        _quat.setFromEuler(_euler);
        _scale.set(1, 1, 1);
        _placeMat.compose(_pos, _quat, _scale);
        _finalMat.multiplyMatrices(_placeMat, part.localMatrix);
        inst.setMatrixAt(i, _finalMat);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.updateMatrix();
      inst.matrixAutoUpdate = false;
      out.push(inst);
    }
    return out;
  }, [fitted, placements, castShadow]);

  return (
    <group ref={freezeStaticTransform}>
      {meshes.map((inst, i) => (
        <primitive key={i} object={inst} />
      ))}
    </group>
  );
}

export function LevelStatic({ game }: { game: Game }) {
  const { w, h, tiles, level } = game;
  const floorTex = useMemo(() => floorTexture(level.grid), [level.grid]);
  const asphalt = useMemo(() => concreteTexture(), []);
  const floorGrain = useMemo(() => grainTexture([Math.ceil(w / 3), Math.ceil(h / 3)]), [w, h]);
  const grain = useMemo(() => grainTexture([1, 1]), []);
  const outsideGrain = useMemo(() => grainTexture([10, 7]), []);
  const wallMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: wallTexture(),
        roughness: 0.85,
        color: "#c9d6dc",
        bumpMap: grain,
        bumpScale: 1.5,
      }),
    [grain],
  );
  const baseMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#3c474e",
        roughness: 0.7,
        roughnessMap: grain,
        metalness: 0.55,
        bumpMap: grain,
        bumpScale: 1,
      }),
    [grain],
  );
  const topMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: counterTopTexture(),
        roughness: 0.45,
        roughnessMap: grain,
        metalness: 0.7,
      }),
    [grain],
  );
  const kickMat = useMemo(
    () => new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.7 }),
    [],
  );

  const {
    walls,
    caps,
    bases,
    tops,
    kicks,
    doors,
    docks,
    spawners,
    dockPostMats,
    spawnerPostMats,
    spawnerHeaderMats,
    hMat,
  } = useMemo(() => {
    const walls: THREE.Matrix4[] = [];
    const caps: THREE.Matrix4[] = [];
    const bases: THREE.Matrix4[] = [];
    const tops: THREE.Matrix4[] = [];
    const kicks: THREE.Matrix4[] = [];
    const doors: Tile[] = [];
    const docks: Tile[] = [];
    const spawners: Tile[] = [];
    const dockPostMats: THREE.Matrix4[] = [];
    const spawnerPostMats: THREE.Matrix4[] = [];
    const spawnerHeaderMats: THREE.Matrix4[] = [];
    for (const t of tiles) {
      if (t.kind === "wall") {
        const front = t.z === h - 1;
        const hh = front ? 0.32 : 1.35;
        walls.push(m4(t.x, hh / 2, t.z, 1, hh, 1));
        caps.push(m4(t.x, hh + 0.03, t.z, 1.02, 0.06, 1.02));
      }
      if (COUNTER_BASES.has(t.kind)) {
        bases.push(m4(t.x, 0.43, t.z, 0.94, 0.86, 0.94));
        tops.push(m4(t.x, 0.88, t.z, 1, 0.08, 1));
        kicks.push(m4(t.x, 0.06, t.z, 0.96, 0.12, 0.96));
      }
      if (t.kind === "door") doors.push(t);
      else if (t.kind === "dock") {
        docks.push(t);
        dockPostMats.push(m4(t.x, 0, t.z, 1, 1, 1));
      } else if (t.kind === "spawner") {
        spawners.push(t);
        spawnerPostMats.push(m4(t.x, 0, t.z, 1, 1, 1));
        spawnerHeaderMats.push(m4(t.x, 1.2, t.z, 1, 1, 1));
      }
    }
    return {
      walls,
      caps,
      bases,
      tops,
      kicks,
      doors,
      docks,
      spawners,
      dockPostMats,
      spawnerPostMats,
      spawnerHeaderMats,
      hMat: getHazardMat(),
    };
  }, [tiles, h]);

  return (
    <group>
      <mesh
        ref={freezeStaticTransform}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[(w - 1) / 2, 0, (h - 1) / 2]}
        receiveShadow
      >
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial
          map={floorTex}
          roughness={1}
          roughnessMap={floorGrain}
          bumpMap={floorGrain}
          bumpScale={0.8}
          metalness={0.05}
        />
      </mesh>
      <mesh
        ref={freezeStaticTransform}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[(w - 1) / 2, -0.01, (h - 1) / 2]}
        receiveShadow
      >
        <planeGeometry args={[60, 40]} />
        <meshStandardMaterial map={asphalt} roughness={1} roughnessMap={outsideGrain} />
      </mesh>
      <Instanced mats={walls} geometry={UNIT_BOX_GEO} material={wallMat} />
      <Instanced mats={caps} geometry={UNIT_BOX_GEO} material={CAP_MAT} />
      <Instanced mats={bases} geometry={UNIT_BOX_GEO} material={baseMat} />
      <Instanced mats={tops} geometry={UNIT_BOX_GEO} material={topMat} castShadow={false} />
      <Instanced mats={kicks} geometry={UNIT_BOX_GEO} material={kickMat} castShadow={false} />
      {dockPostMats.length > 0 && (
        <Instanced mats={dockPostMats} geometry={DOCK_POSTS_GEO} material={CAP_MAT} />
      )}
      {spawnerPostMats.length > 0 && (
        <>
          <Instanced mats={spawnerPostMats} geometry={SPAWNER_POSTS_GEO} material={CAP_MAT} />
          <Instanced mats={spawnerHeaderMats} geometry={SPAWNER_HEADER_GEO} material={hMat} />
        </>
      )}
      {doors.map((t) => (
        <Door key={t.x + "," + t.z} tile={t} />
      ))}
      {docks.map((t) => (
        <DockFrame key={t.x + "," + t.z} tile={t} />
      ))}
      {spawners.map((t) => (
        <SpawnerFrame key={t.x + "," + t.z} tile={t} />
      ))}
    </group>
  );
}

function Door({ tile }: { tile: Tile }) {
  const a = useRef<THREE.Mesh>(null);
  const b = useRef<THREE.Mesh>(null);
  const lamp = useRef<THREE.MeshStandardMaterial>(null);
  const hMat = useMemo(() => getHazardMat(), []);
  const lastOpen = useRef(-1);
  const lastColor = useRef("");
  const didSync = useRef(false);
  useFrame(() => {
    const g = runtime.game;
    if (!g) return;
    if (didSync.current && !runtime.sceneActive) return;
    didSync.current = true;
    const open = g.door.amount;
    if (open !== lastOpen.current) {
      lastOpen.current = open;
      if (a.current) a.current.position.z = -0.25 - open * 0.42;
      if (b.current) b.current.position.z = 0.25 + open * 0.42;
    }
    if (lamp.current) {
      const c = g.door.open ? (g.door.t < 1.2 ? "#f2c230" : "#3ecf8e") : "#e5483b";
      if (c !== lastColor.current) {
        lastColor.current = c;
        lamp.current.color.set(c);
        lamp.current.emissive.set(c);
      }
    }
  });
  return (
    <group ref={freezeStaticTransform} position={[tile.x, 0, tile.z]}>
      <mesh ref={freezeStaticTransform} geometry={DOOR_FRAME_GEO} material={CAP_MAT} castShadow />
      <mesh ref={freezeStaticTransform} position={[0, 1.55, 0]} geometry={DOOR_LAMP_GEO}>
        <meshStandardMaterial ref={lamp} color="#3ecf8e" emissive="#3ecf8e" emissiveIntensity={2} />
      </mesh>
      <mesh
        ref={a}
        position={[0, 0.66, -0.25]}
        geometry={DOOR_PANEL_GEO}
        material={hMat}
        castShadow
      />
      <mesh
        ref={b}
        position={[0, 0.66, 0.25]}
        geometry={DOOR_PANEL_GEO}
        material={hMat}
        castShadow
      />
    </group>
  );
}

function DockFrame({ tile }: { tile: Tile }) {
  const color = DOCK_COLORS[tile.color!];
  const signMat = useMemo(
    () => getSignMat(signTexture(`DOCA ${tile.color!.toUpperCase()}`, color)),
    [tile.color, color],
  );
  const topMat = useMemo(() => getDockColorMat(color), [color]);
  const plate = useRef<THREE.MeshStandardMaterial>(null);
  const lastEmissive = useRef(-1);
  const didSync = useRef(false);
  useFrame(() => {
    if (didSync.current && !runtime.sceneActive) return;
    didSync.current = true;
    const next = 0.25 + tile.pulse * 2.5;
    if (plate.current && next !== lastEmissive.current) {
      lastEmissive.current = next;
      plate.current.emissiveIntensity = next;
    }
  });
  return (
    <group ref={freezeSubtree} position={[tile.x, 0, tile.z]}>
      <mesh
        position={[0, 0.015, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={DOCK_PLATE_GEO}
        receiveShadow
      >
        <meshStandardMaterial
          ref={plate}
          color={color}
          emissive={color}
          emissiveIntensity={0.25}
          roughness={0.5}
        />
      </mesh>
      <mesh position={[0, 1.58, 0]} geometry={DOCK_TOP_GEO} material={topMat} castShadow />
      <mesh
        position={[-0.2, 2.05, 0.05]}
        rotation={[-0.35, 0, 0]}
        geometry={DOCK_SIGN_GEO}
        material={signMat}
      />
    </group>
  );
}

function SpawnerFrame({ tile }: { tile: Tile }) {
  const signMat = useMemo(() => getSignMat(signTexture("ENTRADA", "#2b3236", "#f2c230")), []);
  return (
    <mesh
      ref={freezeStaticTransform}
      position={[tile.x + 0.6, 1.95, tile.z + 0.1]}
      rotation={[-0.35, 0, 0]}
      geometry={SPAWNER_SIGN_GEO}
      material={signMat}
    />
  );
}

// ---------- Procedural stations ----------

/** C-frame hydraulic press on a bench; the ram pumps while working. */
function Press({ tile }: { tile: Tile }) {
  const ram = useRef<THREE.Group>(null);
  const glow = useRef<THREE.MeshStandardMaterial>(null);
  const lastColor = useRef("");
  const didSync = useRef(false);
  useFrame((state) => {
    if (!ram.current) return;
    if (didSync.current && !runtime.sceneActive) return;
    const working = tile.item?.kind === "chapa" && tile.state === "working";
    const hot = tile.item?.kind === "carcaca" && tile.overtime > 3;
    const c =
      tile.state === "jammed" ? "#e5483b" : hot ? "#ff8a1f" : working ? "#f2c230" : "#3ecf8e";
    const settled =
      !working && Math.abs(ram.current.position.y - 1.78) < 0.0005 && c === lastColor.current;
    if (settled && didSync.current) return;
    didSync.current = true;
    const t = state.clock.elapsedTime;
    const y = working ? 1.45 + Math.cos(t * 5) * 0.25 : 1.78;
    if (!working && Math.abs(y - ram.current.position.y) < 0.0005) {
      ram.current.position.y = 1.78;
    } else {
      ram.current.position.y += (y - ram.current.position.y) * 0.3;
    }
    if (glow.current && c !== lastColor.current) {
      lastColor.current = c;
      glow.current.color.set(c);
      glow.current.emissive.set(c);
    }
  });
  return (
    <group ref={freezeStaticTransform} position={[tile.x, 0, tile.z]}>
      <group ref={ram} position={[0.02, 1.78, 0]}>
        <mesh
          ref={freezeStaticTransform}
          position={[0, 0.17, 0]}
          geometry={PRESS_RAM_PISTON_GEO}
          material={PRESS_PISTON_MAT}
        />
        <mesh ref={freezeStaticTransform} geometry={PRESS_RAM_HEAD_GEO} material={DARK_MAT} />
      </group>
      <mesh ref={freezeStaticTransform} position={[-0.31, 1.6, 0.25]} geometry={PRESS_GLOW_GEO}>
        <meshStandardMaterial ref={glow} color="#3ecf8e" emissive="#3ecf8e" emissiveIntensity={2} />
      </mesh>
    </group>
  );
}

/** Packing station: bench, a gantry with a tape roll, a stack of flat cartons. */
function Packer({ tile }: { tile: Tile }) {
  const roll = useRef<THREE.Mesh>(null);
  useFrame((_, d) => {
    if (!runtime.sceneActive) return;
    if (roll.current && tile.state === "working") roll.current.rotation.x += d * 12;
  });
  return (
    <group ref={freezeStaticTransform} position={[tile.x, 0, tile.z]}>
      <mesh
        ref={roll}
        position={[0, 1.48, -0.18]}
        rotation={[0, 0, Math.PI / 2]}
        geometry={PACKER_ROLL_GEO}
        material={PACKER_ROLL_MAT}
      />
    </group>
  );
}

function LabelerSign({ tile }: { tile: Tile }) {
  const color = DOCK_COLORS[tile.color!];
  const signMat = useMemo(
    () => getSignMat(signTexture(tile.color!.toUpperCase(), color), color, 0.25),
    [tile.color, color],
  );
  return (
    <mesh
      ref={freezeStaticTransform}
      position={[tile.x, 1.15, tile.z + 0.455]}
      geometry={LABELER_SIGN_GEO}
      material={signMat}
    />
  );
}

// ---------- GLB stations (inside Suspense) ----------

function Model({
  url,
  footprint,
  height,
  position,
  rotationY = 0,
}: {
  url: string;
  footprint?: number | undefined;
  height?: number | undefined;
  position: [number, number, number];
  rotationY?: number;
}) {
  const fitted = useFitted(url, { footprint, height });
  const obj = useMemo(() => fitted.object.clone(true), [fitted]);
  return <primitive ref={freezeSubtree} object={obj} position={position} rotation-y={rotationY} />;
}

const CONE_PLACEMENTS: ModelPlacement[] = [
  { position: [14.1, 0, 7.6] },
  { position: [2.2, 0, 7.6] },
];

export function StationModels({ game }: { game: Game }) {
  const {
    conveyors,
    presses,
    robotArms,
    packers,
    labelers,
    trashes,
    pressStaticMats,
    packerStaticMats,
    hMat,
  } = useMemo(() => {
    const conveyors: ModelPlacement[] = [];
    const presses: Tile[] = [];
    const robotArms: ModelPlacement[] = [];
    const packers: Tile[] = [];
    const labelers: Tile[] = [];
    const trashes: Tile[] = [];
    const pressStaticMats: THREE.Matrix4[] = [];
    const packerStaticMats: THREE.Matrix4[] = [];
    for (const t of game.tiles) {
      switch (t.kind) {
        case "conveyor":
        case "spawner": {
          const d = t.dir ?? { dx: 1, dz: 0 };
          conveyors.push({
            position: [t.x, 0, t.z],
            rotationY: Math.atan2(d.dx, d.dz) + Math.PI / 2,
          });
          break;
        }
        case "press":
          presses.push(t);
          pressStaticMats.push(m4(t.x, 0, t.z, 1, 1, 1));
          break;
        case "weld":
          robotArms.push({
            position: [t.x - 0.3, 0.92, t.z - 0.32],
            rotationY: Math.PI / 4,
          });
          break;
        case "assembly":
          robotArms.push({
            position: [t.x + 0.34, 0.92, t.z - 0.32],
            rotationY: -Math.PI / 4,
          });
          break;
        case "packer":
          packers.push(t);
          packerStaticMats.push(m4(t.x, 0, t.z, 1, 1, 1));
          break;
        case "labeler":
          labelers.push(t);
          break;
        case "trash":
          trashes.push(t);
          break;
      }
    }
    return {
      conveyors,
      presses,
      robotArms,
      packers,
      labelers,
      trashes,
      pressStaticMats,
      packerStaticMats,
      hMat: getHazardMat(),
    };
  }, [game.tiles]);

  const scannerPlacements = useMemo(
    () =>
      labelers.map((t) => ({
        position: [t.x, 0, t.z] as [number, number, number],
        rotationY: Math.PI / 2,
      })),
    [labelers],
  );
  const labelerPoleMats = useMemo(
    () => labelers.map((t) => m4(t.x, 0.55, t.z + 0.42, 1, 1, 1)),
    [labelers],
  );
  const trashPlacements = useMemo<ModelPlacement[]>(
    () => trashes.map((t) => ({ position: [t.x, 0, t.z] })),
    [trashes],
  );
  const pressHazardMats = useMemo(
    () => presses.map((t) => m4(t.x - 0.15, 2.21, t.z, 1, 1, 1)),
    [presses],
  );

  return (
    <group>
      {conveyors.length > 0 && (
        <InstancedModel url={MODELS.conveyor} footprint={1} placements={conveyors} />
      )}
      {robotArms.length > 0 && (
        <InstancedModel url={MODELS.robotArm} height={1.05} placements={robotArms} />
      )}
      {scannerPlacements.length > 0 && (
        <InstancedModel url={MODELS.scanner} footprint={0.98} placements={scannerPlacements} />
      )}
      {pressStaticMats.length > 0 && (
        <>
          <Instanced mats={pressStaticMats} geometry={PRESS_FRAME_GEO} material={PRESS_STEEL_MAT} />
          <Instanced
            mats={pressHazardMats}
            geometry={PRESS_HAZARD_GEO}
            material={hMat}
            castShadow={false}
          />
        </>
      )}
      {packerStaticMats.length > 0 && (
        <>
          <Instanced
            mats={packerStaticMats}
            geometry={PACKER_GANTRY_GEO}
            material={PACKER_GANTRY_MAT}
          />
          <Instanced
            mats={packerStaticMats}
            geometry={PACKER_CARTONS_GEO}
            material={PACKER_CARTON_MAT}
            castShadow={false}
          />
        </>
      )}
      {labelerPoleMats.length > 0 && (
        <Instanced
          mats={labelerPoleMats}
          geometry={LABELER_POLE_GEO}
          material={LABELER_POLE_MAT}
          castShadow={false}
        />
      )}
      {presses.map((t) => (
        <Press key={`${t.x},${t.z}`} tile={t} />
      ))}
      {packers.map((t) => (
        <Packer key={`${t.x},${t.z}`} tile={t} />
      ))}
      {labelers.map((t) => (
        <LabelerSign key={`${t.x},${t.z}`} tile={t} />
      ))}
      {trashPlacements.length > 0 && (
        <InstancedModel url={MODELS.hopper} footprint={0.92} placements={trashPlacements} />
      )}
      {/* Beacons at the forklift lane ends */}
      <Model url={MODELS.warning} height={1.1} position={[8, 0, 4.42]} />
      <InstancedModel
        url={MODELS.cone}
        footprint={0.35}
        placements={CONE_PLACEMENTS}
        castShadow={false}
      />
    </group>
  );
}

export function Trucks({ game }: { game: Game }) {
  const truck = useFitted(MODELS.truck, { footprint: 2.6 });
  const docks = useMemo(() => game.tiles.filter((t) => t.kind === "dock"), [game.tiles]);
  const vanPlacements = useMemo<ModelPlacement[]>(
    () =>
      game.tiles
        .filter((t) => t.kind === "spawner")
        .map((s) => ({
          position: [s.x - 1.7, 0, s.z + 0.15] as [number, number, number],
          rotationY: Math.PI / 2,
        })),
    [game.tiles],
  );
  const refs = useRef<(THREE.Object3D | null)[]>([]);
  const objs = useMemo(() => docks.map(() => truck.object.clone(true)), [docks, truck]);
  const lastPulses = useRef<number[]>([]);
  useFrame(() => {
    if (!runtime.sceneActive) return;
    for (let i = 0; i < docks.length; i++) {
      const d = docks[i]!;
      const p = d.pulse;
      if (p === 0 && (lastPulses.current[i] ?? 0) === 0) continue;
      lastPulses.current[i] = p;
      const o = refs.current[i];
      if (o) o.position.y = Math.sin(p * Math.PI) * 0.12;
    }
  });
  return (
    <group>
      {docks.map((d, i) => (
        <group key={d.x + "," + d.z} ref={freezeStaticTransform} position={[d.x + 1.75, 0, d.z]}>
          <primitive
            ref={(o: THREE.Object3D | null) => (refs.current[i] = o)}
            object={objs[i]!}
            rotation-y={Math.PI / 2}
          />
          <mesh
            ref={freezeStaticTransform}
            position={[0.2, 1.62, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            geometry={TRUCK_ROOF_GEO}
            material={getDockColorMat(DOCK_COLORS[d.color!])}
          />
        </group>
      ))}
      {vanPlacements.length > 0 && (
        <InstancedModel url={MODELS.delivery} footprint={2.4} placements={vanPlacements} />
      )}
    </group>
  );
}
