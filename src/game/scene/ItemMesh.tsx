import { useMemo } from "react";
import * as THREE from "three";
import type { ItemKind, LabelColor, ProductKind } from "../sim/types";
import { freezeSubtree, mergeGeometryParts } from "./geometryMerge";
import { boxLabelTexture } from "./textures";
import { MODELS, useFitted } from "./models";

const BOX_SIZE = 0.5;

// Shared geometries (created once)
const PCB_BASE_GEO = new THREE.BoxGeometry(0.42, 0.04, 0.32);
const PCB_CHIPS_GEO = (() => {
  const chip = new THREE.BoxGeometry(0.1, 0.04, 0.08);
  const g = mergeGeometryParts([
    { geometry: chip, x: -0.1, y: 0.06, z: -0.06 },
    { geometry: chip, x: 0.08, y: 0.06, z: 0.05 },
    { geometry: chip, x: 0.12, y: 0.06, z: -0.08 },
  ]);
  chip.dispose();
  return g;
})();
const PCB_TRACES_GEO = (() => {
  const trace = new THREE.BoxGeometry(0.36, 0.005, 0.012);
  const g = mergeGeometryParts([
    { geometry: trace, x: 0, y: 0.042, z: -0.12 },
    { geometry: trace, x: 0, y: 0.042, z: 0 },
    { geometry: trace, x: 0, y: 0.042, z: 0.12 },
  ]);
  trace.dispose();
  return g;
})();
const PCB_SOLDER_GEO = (() => {
  const dot = new THREE.SphereGeometry(0.025, 10, 8);
  const g = mergeGeometryParts([
    { geometry: dot, x: -0.15, y: 0.05, z: 0.1 },
    { geometry: dot, x: -0.02, y: 0.05, z: 0.1 },
    { geometry: dot, x: 0.15, y: 0.05, z: 0.1 },
    { geometry: dot, x: -0.15, y: 0.05, z: -0.12 },
  ]);
  dot.dispose();
  return g;
})();
const PCB_LED_GEO = new THREE.SphereGeometry(0.03, 10, 8);

const SHELL_BODY_GEO = new THREE.BoxGeometry(0.42, 0.22, 0.3);
const SHELL_FACE_GEO = new THREE.PlaneGeometry(0.34, 0.15);

const BATTERY_BODY_GEO = new THREE.CylinderGeometry(0.1, 0.1, 0.34, 16);
const BATTERY_BAND_GEO = new THREE.CylinderGeometry(0.102, 0.102, 0.17, 16);
const BATTERY_CAP_GEO = new THREE.CylinderGeometry(0.04, 0.04, 0.04, 10);

const SHEET_SINGLE_GEO = new THREE.BoxGeometry(0.52, 0.045, 0.42);

const RADIO_BODY_GEO = new THREE.BoxGeometry(0.46, 0.3, 0.2);
const RADIO_SPEAKER_GEO = new THREE.CylinderGeometry(0.09, 0.09, 0.01, 20);
const RADIO_DIAL_GEO = new THREE.PlaneGeometry(0.14, 0.07);
const RADIO_ANTENNA_GEO = new THREE.CylinderGeometry(0.008, 0.008, 0.3, 6);

const FLASH_BODY_GEO = new THREE.CylinderGeometry(0.07, 0.07, 0.36, 16);
const FLASH_HEAD_GEO = new THREE.CylinderGeometry(0.11, 0.075, 0.1, 16);
const FLASH_LENS_GEO = new THREE.CylinderGeometry(0.095, 0.095, 0.01, 16);

const REMOTE_BODY_GEO = new THREE.BoxGeometry(0.16, 0.07, 0.42);
const REMOTE_BTN_GEO = new THREE.CylinderGeometry(0.025, 0.025, 0.02, 10);

const SCRAP_MAIN_GEO = new THREE.DodecahedronGeometry(0.17, 0);
const SCRAP_SUB_GEO = new THREE.TetrahedronGeometry(0.1, 0);

const BOX_LABEL_GEO = new THREE.PlaneGeometry(0.3, 0.3);

// Shared materials (created once)
const PCB_BASE_MAT = new THREE.MeshStandardMaterial({ color: "#1f8a4c", roughness: 0.6 });
const PCB_CHIP_MAT = new THREE.MeshStandardMaterial({ color: "#1b1d20", roughness: 0.4 });
const PCB_TRACE_MAT = new THREE.MeshStandardMaterial({
  color: "#d8b04a",
  metalness: 0.8,
  roughness: 0.3,
});
const PCB_SOLDER_MAT = new THREE.MeshStandardMaterial({
  color: "#e6e9ec",
  metalness: 1,
  roughness: 0.15,
});
const PCB_LED_MAT = new THREE.MeshStandardMaterial({
  color: "#5dff8f",
  emissive: "#3dff7a",
  emissiveIntensity: 2.5,
});

const SHELL_DEFAULT_MAT = new THREE.MeshStandardMaterial({
  color: "#4b555c",
  metalness: 0.55,
  roughness: 0.35,
});
const SHELL_FACE_MAT = new THREE.MeshStandardMaterial({ color: "#20262b", roughness: 0.8 });

const BATTERY_BODY_MAT = new THREE.MeshStandardMaterial({
  color: "#f2c230",
  roughness: 0.35,
  metalness: 0.2,
});
const BATTERY_BAND_MAT = new THREE.MeshStandardMaterial({ color: "#1d1f22", roughness: 0.4 });
const BATTERY_CAP_MAT = new THREE.MeshStandardMaterial({
  color: "#cfd4d8",
  metalness: 1,
  roughness: 0.2,
});

const SHEET_MAT = new THREE.MeshStandardMaterial({
  color: "#aab4bb",
  metalness: 0.85,
  roughness: 0.28,
});

const RADIO_BODY_MAT = new THREE.MeshStandardMaterial({ color: "#d6453b", roughness: 0.45 });
const RADIO_SPEAKER_MAT = new THREE.MeshStandardMaterial({ color: "#2a2d31", roughness: 0.9 });
const RADIO_DIAL_MAT = new THREE.MeshStandardMaterial({
  color: "#b8f1ff",
  emissive: "#7fdcff",
  emissiveIntensity: 1.2,
});
const RADIO_ANTENNA_MAT = new THREE.MeshStandardMaterial({
  color: "#d0d4d8",
  metalness: 1,
  roughness: 0.2,
});

const FLASH_BODY_MAT = new THREE.MeshStandardMaterial({
  color: "#2c6fd6",
  roughness: 0.35,
  metalness: 0.3,
});
const FLASH_HEAD_MAT = new THREE.MeshStandardMaterial({
  color: "#c7ccd0",
  metalness: 0.9,
  roughness: 0.2,
});
const FLASH_LENS_MAT = new THREE.MeshStandardMaterial({
  color: "#fff8d0",
  emissive: "#fff0a0",
  emissiveIntensity: 2,
});

const REMOTE_BODY_MAT = new THREE.MeshStandardMaterial({ color: "#26292e", roughness: 0.45 });
const REMOTE_BTN_SPECS = [
  { mat: new THREE.MeshStandardMaterial({ color: "#e5483b", roughness: 0.4 }), z: -0.12 },
  { mat: new THREE.MeshStandardMaterial({ color: "#3ecf8e", roughness: 0.4 }), z: -0.03 },
  { mat: new THREE.MeshStandardMaterial({ color: "#3d8bfd", roughness: 0.4 }), z: 0.05 },
  { mat: new THREE.MeshStandardMaterial({ color: "#f2c230", roughness: 0.4 }), z: 0.13 },
] as const;

const SCRAP_MAIN_MAT = new THREE.MeshStandardMaterial({
  color: "#6b4a33",
  roughness: 0.9,
  metalness: 0.4,
  flatShading: true,
});
const SCRAP_SUB_MAT = new THREE.MeshStandardMaterial({
  color: "#3e3a36",
  roughness: 0.8,
  metalness: 0.5,
  flatShading: true,
});

const BOX_LABEL_MATS = new Map<string, THREE.MeshStandardMaterial>();
function getBoxLabelMat(
  product: ProductKind | undefined,
  label: LabelColor | null | undefined,
): THREE.MeshStandardMaterial {
  const key = `${product ?? ""}:${label ?? ""}`;
  let m = BOX_LABEL_MATS.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      map: boxLabelTexture(product, label),
      roughness: 0.7,
    });
    BOX_LABEL_MATS.set(key, m);
  }
  return m;
}

function Pcb({ soldered }: { soldered?: boolean }) {
  return (
    <group ref={freezeSubtree}>
      <mesh position={[0, 0.02, 0]} geometry={PCB_BASE_GEO} material={PCB_BASE_MAT} />
      <mesh geometry={PCB_CHIPS_GEO} material={PCB_CHIP_MAT} />
      <mesh geometry={PCB_TRACES_GEO} material={PCB_TRACE_MAT} />
      {soldered && (
        <>
          <mesh geometry={PCB_SOLDER_GEO} material={PCB_SOLDER_MAT} />
          <mesh position={[0.17, 0.07, 0.11]} geometry={PCB_LED_GEO} material={PCB_LED_MAT} />
        </>
      )}
    </group>
  );
}

function Shell({ color = "#4b555c" }: { color?: string }) {
  const mat = useMemo(
    () =>
      color === "#4b555c"
        ? SHELL_DEFAULT_MAT
        : new THREE.MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.35 }),
    [color],
  );
  return (
    <group ref={freezeSubtree}>
      <mesh position={[0, 0.11, 0]} geometry={SHELL_BODY_GEO} material={mat} />
      <mesh position={[0, 0.12, 0.151]} geometry={SHELL_FACE_GEO} material={SHELL_FACE_MAT} />
    </group>
  );
}

function Battery() {
  return (
    <group ref={freezeSubtree} rotation={[0, 0, Math.PI / 2]} position={[0, 0.1, 0]}>
      <mesh geometry={BATTERY_BODY_GEO} material={BATTERY_BODY_MAT} />
      <mesh position={[0, -0.08, 0]} geometry={BATTERY_BAND_GEO} material={BATTERY_BAND_MAT} />
      <mesh position={[0, 0.185, 0]} geometry={BATTERY_CAP_GEO} material={BATTERY_CAP_MAT} />
    </group>
  );
}

function Sheet() {
  return (
    <group ref={freezeSubtree}>
      <mesh position={[0, 0.03, 0]} geometry={SHEET_SINGLE_GEO} material={SHEET_MAT} />
      <mesh position={[0.02, 0.085, -0.02]} geometry={SHEET_SINGLE_GEO} material={SHEET_MAT} />
    </group>
  );
}

function Radio() {
  return (
    <group ref={freezeSubtree}>
      <mesh position={[0, 0.15, 0]} geometry={RADIO_BODY_GEO} material={RADIO_BODY_MAT} />
      <mesh
        position={[-0.1, 0.15, 0.101]}
        rotation={[Math.PI / 2, 0, 0]}
        geometry={RADIO_SPEAKER_GEO}
        material={RADIO_SPEAKER_MAT}
      />
      <mesh position={[0.12, 0.2, 0.101]} geometry={RADIO_DIAL_GEO} material={RADIO_DIAL_MAT} />
      <mesh
        position={[0.17, 0.42, -0.05]}
        rotation={[0, 0, -0.35]}
        geometry={RADIO_ANTENNA_GEO}
        material={RADIO_ANTENNA_MAT}
      />
    </group>
  );
}

function Flashlight() {
  return (
    <group ref={freezeSubtree} position={[0, 0.1, 0]} rotation={[0, 0, Math.PI / 2]}>
      <mesh geometry={FLASH_BODY_GEO} material={FLASH_BODY_MAT} />
      <mesh position={[0, 0.22, 0]} geometry={FLASH_HEAD_GEO} material={FLASH_HEAD_MAT} />
      <mesh position={[0, 0.275, 0]} geometry={FLASH_LENS_GEO} material={FLASH_LENS_MAT} />
    </group>
  );
}

function Remote() {
  return (
    <group ref={freezeSubtree}>
      <mesh position={[0, 0.04, 0]} geometry={REMOTE_BODY_GEO} material={REMOTE_BODY_MAT} />
      {REMOTE_BTN_SPECS.map((b, i) => (
        <mesh key={i} position={[0, 0.08, b.z]} geometry={REMOTE_BTN_GEO} material={b.mat} />
      ))}
    </group>
  );
}

function Scrap() {
  return (
    <group ref={freezeSubtree} position={[0, 0.12, 0]}>
      <mesh rotation={[0.4, 0.7, 0.2]} geometry={SCRAP_MAIN_GEO} material={SCRAP_MAIN_MAT} />
      <mesh
        position={[0.12, 0.02, 0.06]}
        rotation={[1, 0.2, 0.6]}
        geometry={SCRAP_SUB_GEO}
        material={SCRAP_SUB_MAT}
      />
    </group>
  );
}

function Box({
  product,
  label,
}: {
  product?: ProductKind | undefined;
  label?: LabelColor | null | undefined;
}) {
  const fitted = useFitted(MODELS.boxSmall, { footprint: BOX_SIZE });
  const obj = useMemo(() => {
    const c = fitted.object.clone(true);
    c.traverse((child) => {
      const m = child as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
    return c;
  }, [fitted]);
  const mat = useMemo(() => getBoxLabelMat(product, label), [product, label]);
  return (
    <group ref={freezeSubtree}>
      <primitive object={obj} />
      <mesh
        position={[0, fitted.size.y + 0.004, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={BOX_LABEL_GEO}
        material={mat}
      />
    </group>
  );
}

export function ItemMesh({
  kind,
  product,
  label,
}: {
  kind: ItemKind;
  product?: ProductKind | undefined;
  label?: LabelColor | null | undefined;
}) {
  switch (kind) {
    case "chapa":
      return <Sheet />;
    case "placa":
      return <Pcb />;
    case "placa_soldada":
      return <Pcb soldered />;
    case "bateria":
      return <Battery />;
    case "carcaca":
      return <Shell />;
    case "radio":
      return <Radio />;
    case "lanterna":
      return <Flashlight />;
    case "controle":
      return <Remote />;
    case "caixa":
      return <Box product={product} label={label} />;
    case "sucata":
      return <Scrap />;
  }
}
