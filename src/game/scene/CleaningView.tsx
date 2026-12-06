import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { freezeStaticTransform, freezeSubtree, mergeGeometryParts } from "./geometryMerge";
import { runtime } from "./runtime";

const HANDLE_GEO = new THREE.CylinderGeometry(0.022, 0.025, 1.3, 8);
const HANDLE_MAT = new THREE.MeshStandardMaterial({ color: "#ac783e", roughness: 0.85 });

const HEAD_GEO = new THREE.SphereGeometry(0.27, 12, 8);
const HEAD_MAT = new THREE.MeshStandardMaterial({ color: "#f1e6d0", roughness: 1 });

const BRISTLES_GEO = (() => {
  const b = new THREE.BoxGeometry(0.065, 0.035, 0.22);
  const g = mergeGeometryParts(
    [-0.18, -0.09, 0, 0.09, 0.18].map((x) => ({
      geometry: b,
      x: x + 0.18,
      y: 0.026,
      z: 1.06,
    })),
  );
  b.dispose();
  return g;
})();
const BRISTLES_MAT = new THREE.MeshStandardMaterial({ color: "#e8d3a0", roughness: 1 });

export function CleaningView({ index }: { index: number }) {
  const ref = useRef<THREE.Group>(null);
  const didSync = useRef(false);
  useFrame(() => {
    const o = ref.current;
    if (!o) return;
    if (didSync.current && !runtime.sceneActive) return;
    const c = runtime.game?.players[index]?.cleaning;
    const vis = Boolean(c);
    if (!vis && !o.visible && didSync.current) return;
    didSync.current = true;
    if (o.visible !== vis) o.visible = vis;
    if (c) {
      o.position.z = Math.sin(c.progress * Math.PI * 6) * 0.18;
      o.rotation.x = Math.sin(c.progress * Math.PI * 6) * 0.12;
    }
  });
  return (
    <group ref={ref} visible={false}>
      <group ref={freezeSubtree} position={[0.18, 0.53, 0.56]} rotation-x={-0.65}>
        <mesh geometry={HANDLE_GEO} material={HANDLE_MAT} />
      </group>
      <mesh
        ref={freezeStaticTransform}
        position={[0.18, 0.035, 0.96]}
        scale={[1, 0.2, 0.65]}
        geometry={HEAD_GEO}
        material={HEAD_MAT}
      />
      <mesh ref={freezeStaticTransform} geometry={BRISTLES_GEO} material={BRISTLES_MAT} />
    </group>
  );
}
