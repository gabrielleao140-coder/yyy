import { createPortal, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import {
  CHARACTER_APPEARANCE,
  type CharacterActionKind,
  type CharacterVariant,
  weldingMaskAngle,
} from "./characterAction";
import { freezeStaticTransform, mergeGeometryParts } from "./geometryMerge";
import { runtime } from "./runtime";

export interface WeldingRigState {
  action: CharacterActionKind;
  showMask: boolean;
  hasGloves: boolean;
  reduced: boolean;
  lowFx: boolean;
}

const CABLE_SEGMENTS = 16;
const CABLE_RADIAL = 6;
const CABLE_RADIUS = 0.016;
const SPARK_COUNT = 14;
const SPARK_COLORS = ["#39dacf", "#4fa8ff", "#ffffff", "#7cecff"] as const;

function createCableGeometry(): THREE.BufferGeometry {
  const vertexCount = (CABLE_SEGMENTS + 1) * (CABLE_RADIAL + 1);
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const indices: number[] = [];
  for (let i = 0; i < CABLE_SEGMENTS; i++) {
    for (let j = 0; j < CABLE_RADIAL; j++) {
      const a = i * (CABLE_RADIAL + 1) + j;
      const b = (i + 1) * (CABLE_RADIAL + 1) + j;
      const c = (i + 1) * (CABLE_RADIAL + 1) + (j + 1);
      const d = i * (CABLE_RADIAL + 1) + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

const _p = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _nrm = new THREE.Vector3();
const _bin = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _alt = new THREE.Vector3(1, 0, 0);
const _tipLocal = new THREE.Vector3();
const _endLocal = new THREE.Vector3();
const _sparkObj = new THREE.Object3D();

function updateCableGeometry(geo: THREE.BufferGeometry, curve: THREE.CatmullRomCurve3) {
  const posAttr = geo.getAttribute("position") as THREE.BufferAttribute;
  const normAttr = geo.getAttribute("normal") as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const normArr = normAttr.array as Float32Array;

  for (let i = 0; i <= CABLE_SEGMENTS; i++) {
    const t = i / CABLE_SEGMENTS;
    curve.getPoint(t, _p);
    curve.getTangent(t, _tan).normalize();
    const ref = Math.abs(_tan.dot(_up)) > 0.92 ? _alt : _up;
    _bin.crossVectors(_tan, ref).normalize();
    _nrm.crossVectors(_bin, _tan).normalize();

    for (let j = 0; j <= CABLE_RADIAL; j++) {
      const theta = (j / CABLE_RADIAL) * Math.PI * 2;
      const sin = Math.sin(theta);
      const cos = -Math.cos(theta);
      const nx = cos * _nrm.x + sin * _bin.x;
      const ny = cos * _nrm.y + sin * _bin.y;
      const nz = cos * _nrm.z + sin * _bin.z;
      const idx = (i * (CABLE_RADIAL + 1) + j) * 3;
      posArr[idx] = _p.x + CABLE_RADIUS * nx;
      posArr[idx + 1] = _p.y + CABLE_RADIUS * ny;
      posArr[idx + 2] = _p.z + CABLE_RADIUS * nz;
      normArr[idx] = nx;
      normArr[idx + 1] = ny;
      normArr[idx + 2] = nz;
    }
  }
  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  geo.computeBoundingSphere();
}

const WELD_SPARK_GEO = new THREE.BoxGeometry(0.015, 0.015, 0.065);
const WELD_SPARK_MAT = new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false });
const WELD_CABLE_MAT = new THREE.MeshStandardMaterial({
  color: "#585862",
  roughness: 0.75,
  metalness: 0.1,
});
const WELD_BOLTS_GEO = mergeGeometryParts([
  {
    geometry: new THREE.CylinderGeometry(0.022, 0.022, 0.036, 10),
    x: -0.215,
    rz: Math.PI / 2,
  },
  {
    geometry: new THREE.CylinderGeometry(0.022, 0.022, 0.036, 10),
    x: 0.215,
    rz: Math.PI / 2,
  },
]);
const WELD_BOLT_MAT = new THREE.MeshStandardMaterial({
  color: "#686d78",
  metalness: 0.5,
  roughness: 0.4,
});
const WELD_HELMET_SHELL_GEO = mergeGeometryParts([
  { geometry: new THREE.BoxGeometry(0.35, 0.26, 0.042) },
  { geometry: new THREE.BoxGeometry(0.36, 0.08, 0.16), y: 0.13, z: -0.075, rx: 0.22 },
]);
const WELD_HELMET_SIDES_GEO = mergeGeometryParts([
  { geometry: new THREE.BoxGeometry(0.04, 0.24, 0.13), x: -0.175, y: -0.01, z: -0.06 },
  { geometry: new THREE.BoxGeometry(0.04, 0.24, 0.13), x: 0.175, y: -0.01, z: -0.06 },
]);
const WELD_HELMET_MAT = new THREE.MeshStandardMaterial({
  color: "#474952",
  roughness: 0.5,
  metalness: 0.2,
});
const WELD_HELMET_SIDE_MAT = new THREE.MeshStandardMaterial({ color: "#41434c", roughness: 0.55 });
const WELD_VISOR_FRAME_GEO = new THREE.BoxGeometry(0.23, 0.105, 0.018);
const WELD_VISOR_FRAME_MAT = new THREE.MeshStandardMaterial({
  color: "#5c606b",
  roughness: 0.45,
  metalness: 0.3,
});
const WELD_VISOR_GLASS_GEO = new THREE.BoxGeometry(0.185, 0.072, 0.012);
const WELD_VISOR_GLASS_MAT = new THREE.MeshStandardMaterial({
  color: "#1b3154",
  roughness: 0.18,
  metalness: 0.45,
});
const WELD_GLOVE_LEFT_GEO = mergeGeometryParts([
  {
    geometry: new THREE.CylinderGeometry(0.052, 0.042, 0.065, 10),
    x: 0.185,
    y: -0.005,
    rz: Math.PI / 2,
  },
  { geometry: new THREE.BoxGeometry(0.09, 0.082, 0.082), x: 0.245, y: -0.008 },
]);
const WELD_GLOVE_RIGHT_GEO = mergeGeometryParts([
  {
    geometry: new THREE.CylinderGeometry(0.042, 0.052, 0.065, 10),
    x: -0.185,
    y: -0.005,
    rz: Math.PI / 2,
  },
  { geometry: new THREE.BoxGeometry(0.09, 0.082, 0.082), x: -0.245, y: -0.008 },
]);
const WELD_GLOVE_MAT = new THREE.MeshStandardMaterial({
  color: CHARACTER_APPEARANCE.lumi.gloves,
  roughness: 0.85,
});
const WELD_GLOVE_MATS: Record<CharacterVariant, THREE.MeshStandardMaterial> = {
  lumi: WELD_GLOVE_MAT,
  beni: WELD_GLOVE_MAT,
};
const WELD_HANDLE_GEO = new THREE.CylinderGeometry(0.02, 0.024, 0.14, 10);
const WELD_HANDLE_MAT = new THREE.MeshStandardMaterial({ color: "#3c3f47", roughness: 0.75 });
const WELD_JAW_GEO = new THREE.BoxGeometry(0.036, 0.052, 0.03);
const WELD_JAW_MAT = new THREE.MeshStandardMaterial({
  color: "#838994",
  metalness: 0.65,
  roughness: 0.35,
});
const WELD_ROD_GEO = new THREE.CylinderGeometry(0.007, 0.007, 0.17, 8);
const WELD_ROD_MAT = new THREE.MeshStandardMaterial({
  color: "#e0e6ec",
  metalness: 0.9,
  roughness: 0.2,
});
const WELDER_BODY_GEO = new THREE.BoxGeometry(0.24, 0.21, 0.2);
const WELDER_TRIM_GEO = new THREE.BoxGeometry(0.13, 0.19, 0.21);
const WELDER_ACCENTS_GEO = mergeGeometryParts([
  { geometry: new THREE.BoxGeometry(0.12, 0.025, 0.032), y: 0.255 },
  { geometry: new THREE.BoxGeometry(0.024, 0.03, 0.028), x: -0.048, y: 0.235 },
  { geometry: new THREE.BoxGeometry(0.024, 0.03, 0.028), x: 0.048, y: 0.235 },
  { geometry: new THREE.BoxGeometry(0.045, 0.045, 0.015), x: -0.055, y: 0.15, z: 0.115 },
]);
const WELDER_FACE_GEO = new THREE.BoxGeometry(0.16, 0.15, 0.015);
const WELDER_FACE_MAT = new THREE.MeshStandardMaterial({ color: "#272c34", roughness: 0.6 });
const WELDER_SCREEN_GEO = new THREE.BoxGeometry(0.05, 0.035, 0.015);
const WELDER_SCREEN_MAT = new THREE.MeshStandardMaterial({ color: "#182232", roughness: 0.3 });
const WELDER_DIAL_GEO = new THREE.CylinderGeometry(0.022, 0.022, 0.022, 10);
const WELDER_DIAL_MAT = new THREE.MeshStandardMaterial({
  color: "#6e7580",
  metalness: 0.5,
  roughness: 0.4,
});
const WELDER_BODY_MATS: Record<CharacterVariant, THREE.MeshStandardMaterial> = {
  lumi: new THREE.MeshStandardMaterial({
    color: CHARACTER_APPEARANCE.lumi.welderBody,
    roughness: 0.45,
    metalness: 0.2,
  }),
  beni: new THREE.MeshStandardMaterial({
    color: CHARACTER_APPEARANCE.beni.welderBody,
    roughness: 0.45,
    metalness: 0.2,
  }),
};
const WELDER_PANEL_MAT = new THREE.MeshStandardMaterial({
  color: CHARACTER_APPEARANCE.lumi.welderPanel,
  roughness: 0.45,
});
const WELDER_PANEL_MATS: Record<CharacterVariant, THREE.MeshStandardMaterial> = {
  lumi: WELDER_PANEL_MAT,
  beni: WELDER_PANEL_MAT,
};

export function WeldingView({
  variant,
  rootRef,
  headBone,
  armLeftBone,
  armRightBone,
  rigStateRef,
}: {
  variant: CharacterVariant;
  rootRef: React.RefObject<THREE.Group | null>;
  headBone: THREE.Bone | undefined;
  armLeftBone: THREE.Bone | undefined;
  armRightBone: THREE.Bone | undefined;
  rigStateRef: React.RefObject<WeldingRigState>;
}) {
  const maskPivotRef = useRef<THREE.Group>(null);
  const maskGroupRef = useRef<THREE.Group>(null);
  const leftGloveRef = useRef<THREE.Group>(null);
  const rightGloveRef = useRef<THREE.Group>(null);
  const holderRef = useRef<THREE.Group>(null);
  const tipRef = useRef<THREE.Object3D>(null);
  const cableEndRef = useRef<THREE.Object3D>(null);
  const welderGroupRef = useRef<THREE.Group>(null);
  const cableMeshRef = useRef<THREE.Mesh>(null);
  const sparksRef = useRef<THREE.InstancedMesh>(null);
  const cyanLightRef = useRef<THREE.PointLight>(null);
  const whiteLightRef = useRef<THREE.PointLight>(null);

  const maskAngleRef = useRef(weldingMaskAngle(false));
  const didSync = useRef(false);
  const wasWelding = useRef(false);
  const lastShowMask = useRef(false);
  const lastShowGloves = useRef(false);
  const maskSettled = useRef(true);
  const cableGeo = useMemo(() => createCableGeometry(), []);
  const cableCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.4, 0.09, 0.19),
        new THREE.Vector3(0.28, 0.03, 0.34),
        new THREE.Vector3(0.06, 0.14, 0.42),
        new THREE.Vector3(-0.1, 0.38, 0.48),
      ]),
    [],
  );

  useEffect(() => {
    const inst = sparksRef.current;
    if (!inst) return;
    const c = new THREE.Color();
    for (let i = 0; i < SPARK_COUNT; i++) {
      c.set(SPARK_COLORS[i % SPARK_COLORS.length]!);
      inst.setColorAt(i, c);
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }, []);

  useEffect(() => {
    return () => {
      cableGeo.dispose();
    };
  }, [cableGeo]);

  useFrame((state, delta) => {
    if (didSync.current && !runtime.sceneActive) return;
    const st = rigStateRef.current;
    const g = runtime.game;
    const isWelding = st.action === "weld";
    const isPanel = st.action === "panel";
    const showGloves = isWelding || isPanel || st.hasGloves;
    if (
      didSync.current &&
      !isWelding &&
      !wasWelding.current &&
      st.showMask === lastShowMask.current &&
      showGloves === lastShowGloves.current &&
      maskSettled.current
    ) {
      return;
    }
    didSync.current = true;
    wasWelding.current = isWelding;
    lastShowMask.current = st.showMask;
    lastShowGloves.current = showGloves;

    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const reduced = st.reduced || Boolean(g?.extra.reduced);
    const lowFx = st.lowFx;

    // 1. Welding mask (raised on forehead when idle, lowered over face while welding)
    if (maskGroupRef.current) {
      if (maskGroupRef.current.visible !== st.showMask) {
        maskGroupRef.current.visible = st.showMask;
      }
    }
    if (maskPivotRef.current && st.showMask) {
      const targetAngle = weldingMaskAngle(isWelding);
      maskAngleRef.current = reduced
        ? targetAngle
        : maskAngleRef.current + (targetAngle - maskAngleRef.current) * (1 - Math.exp(-14 * dt));
      if (Math.abs(targetAngle - maskAngleRef.current) < 0.0005) {
        maskAngleRef.current = targetAngle;
        maskSettled.current = true;
      } else {
        maskSettled.current = false;
      }
      maskPivotRef.current.rotation.x = maskAngleRef.current;
    } else {
      maskSettled.current = true;
    }

    // 2. Gloves visibility
    if (leftGloveRef.current && leftGloveRef.current.visible !== showGloves) {
      leftGloveRef.current.visible = showGloves;
    }
    if (rightGloveRef.current && rightGloveRef.current.visible !== showGloves) {
      rightGloveRef.current.visible = showGloves;
    }

    // 3. Electrode holder, portable welding machine, and dynamic cable
    if (holderRef.current && holderRef.current.visible !== isWelding) {
      holderRef.current.visible = isWelding;
    }
    if (welderGroupRef.current && welderGroupRef.current.visible !== isWelding) {
      welderGroupRef.current.visible = isWelding;
    }
    if (cableMeshRef.current && cableMeshRef.current.visible !== isWelding) {
      cableMeshRef.current.visible = isWelding;
    }

    const rootObj = rootRef.current;
    if (isWelding && rootObj && rootObj.visible) {
      _tipLocal.set(0, 0.96, 0.78);
      _endLocal.set(-0.14, 0.45, 0.46);

      if (cableEndRef.current) {
        cableEndRef.current.getWorldPosition(_endLocal);
        rootObj.worldToLocal(_endLocal);
      }
      if (tipRef.current) {
        tipRef.current.getWorldPosition(_tipLocal);
        rootObj.worldToLocal(_tipLocal);
      }

      // Update curved cable between portable welder socket and electrode holder
      const pts = cableCurve.points;
      pts[0]!.set(0.39, 0.09, 0.2);
      pts[1]!.set(0.24, 0.025, 0.34);
      pts[2]!.set(
        _endLocal.x * 0.55 + 0.08,
        Math.max(0.05, _endLocal.y * 0.45),
        _endLocal.z * 0.78,
      );
      pts[3]!.copy(_endLocal);
      updateCableGeometry(cableGeo, cableCurve);

      // 4. Electrode tip sparks (cyan / blue / white)
      if (sparksRef.current) {
        sparksRef.current.visible = true;
        const activeCount = reduced || lowFx ? 3 : SPARK_COUNT;
        sparksRef.current.count = activeCount;
        for (let i = 0; i < activeCount; i++) {
          const speed = reduced ? 1.6 : 4.2 + (i % 3) * 1.1;
          const phase = (((t * speed + i * 0.23) % 1) + 1) % 1;
          const ang = i * 2.39996 + (reduced ? 0 : Math.floor(t * speed + i * 0.23) * 1.3);
          const spread = (0.11 + (i % 4) * 0.03) * phase;
          const vx = Math.cos(ang) * spread;
          const vz = Math.sin(ang) * spread;
          const vy = (0.14 * phase - 0.26 * phase * phase) * (reduced ? 0.5 : 1);
          _sparkObj.position.set(_tipLocal.x + vx, _tipLocal.y + vy, _tipLocal.z + vz);
          _sparkObj.lookAt(_tipLocal.x + vx * 2, _tipLocal.y + vy - 0.05, _tipLocal.z + vz * 2);
          const s = (1 - phase) * (reduced ? 0.7 : 1.05);
          _sparkObj.scale.set(s, s, s * (1 + phase * 1.4));
          _sparkObj.updateMatrix();
          sparksRef.current.setMatrixAt(i, _sparkObj.matrix);
        }
        sparksRef.current.instanceMatrix.needsUpdate = true;
      }

      // 5. Flickering point lights on the board (disabled under reduced / lowFx)
      const lightOn = !reduced && !lowFx;
      if (cyanLightRef.current) {
        cyanLightRef.current.position.set(_tipLocal.x, _tipLocal.y + 0.06, _tipLocal.z + 0.04);
        cyanLightRef.current.intensity = lightOn
          ? Math.max(0.25, 1.5 + Math.sin(t * 47) * 0.85 + Math.cos(t * 73) * 0.55)
          : 0;
      }
      if (whiteLightRef.current) {
        whiteLightRef.current.position.set(_tipLocal.x, _tipLocal.y + 0.1, _tipLocal.z);
        whiteLightRef.current.intensity = lightOn
          ? Math.max(0, 1.1 + Math.sin(t * 61 + 1.2) * 0.9)
          : 0;
      }
    } else {
      if (sparksRef.current && sparksRef.current.visible) sparksRef.current.visible = false;
      if (cyanLightRef.current && cyanLightRef.current.intensity !== 0)
        cyanLightRef.current.intensity = 0;
      if (whiteLightRef.current && whiteLightRef.current.intensity !== 0)
        whiteLightRef.current.intensity = 0;
    }
  });

  return (
    <group>
      {/* Welding Mask attached to head bone */}
      {headBone &&
        createPortal(
          <group ref={maskGroupRef} visible={false}>
            <group ref={maskPivotRef} position={[0, 0.21, 0.01]}>
              <mesh ref={freezeStaticTransform} geometry={WELD_BOLTS_GEO} material={WELD_BOLT_MAT} />
              {/* Charcoal welding helmet shell & dark blue visor */}
              <group ref={freezeStaticTransform} position={[0, -0.045, 0.245]}>
                <mesh
                  ref={freezeStaticTransform}
                  geometry={WELD_HELMET_SHELL_GEO}
                  material={WELD_HELMET_MAT}
                />
                <mesh
                  ref={freezeStaticTransform}
                  geometry={WELD_HELMET_SIDES_GEO}
                  material={WELD_HELMET_SIDE_MAT}
                />
                <mesh
                  ref={freezeStaticTransform}
                  position={[0, 0.045, 0.023]}
                  geometry={WELD_VISOR_FRAME_GEO}
                  material={WELD_VISOR_FRAME_MAT}
                />
                <mesh
                  ref={freezeStaticTransform}
                  position={[0, 0.045, 0.03]}
                  geometry={WELD_VISOR_GLASS_GEO}
                  material={WELD_VISOR_GLASS_MAT}
                />
              </group>
            </group>
          </group>,
          headBone,
        )}

      {/* Left work glove */}
      {armLeftBone &&
        createPortal(
          <group ref={leftGloveRef} visible={false}>
            <mesh
              ref={freezeStaticTransform}
              geometry={WELD_GLOVE_LEFT_GEO}
              material={WELD_GLOVE_MATS[variant]}
            />
          </group>,
          armLeftBone,
        )}

      {/* Right work glove + electrode holder + rod */}
      {armRightBone &&
        createPortal(
          <group>
            <group ref={rightGloveRef} visible={false}>
              <mesh
                ref={freezeStaticTransform}
                geometry={WELD_GLOVE_RIGHT_GEO}
                material={WELD_GLOVE_MATS[variant]}
              />
            </group>

            <group ref={holderRef} position={[-0.265, -0.008, 0.01]} visible={false}>
              <group ref={freezeStaticTransform} rotation={[0.2, 0, -0.35]}>
                {/* Insulated handle */}
                <mesh
                  ref={freezeStaticTransform}
                  geometry={WELD_HANDLE_GEO}
                  material={WELD_HANDLE_MAT}
                />
                {/* Cable termination anchor at bottom of grip */}
                <object3D ref={cableEndRef} position={[0, -0.072, 0]} />
                {/* Metal clamp jaw */}
                <mesh
                  ref={freezeStaticTransform}
                  position={[0, 0.082, 0]}
                  geometry={WELD_JAW_GEO}
                  material={WELD_JAW_MAT}
                />
                {/* Thin welding rod extending toward the board */}
                <group ref={freezeStaticTransform} position={[-0.01, 0.095, 0]} rotation-z={1.18}>
                  <mesh
                    ref={freezeStaticTransform}
                    position={[0, 0.085, 0]}
                    geometry={WELD_ROD_GEO}
                    material={WELD_ROD_MAT}
                  />
                  <object3D ref={tipRef} position={[0, 0.17, 0]} />
                </group>
              </group>
            </group>
          </group>,
          armRightBone,
        )}

      {/* Portable welding machine on floor beside character */}
      <group ref={welderGroupRef} position={[0.4, 0, 0.08]} rotation-y={-0.35} visible={false}>
        <mesh
          ref={freezeStaticTransform}
          position={[0, 0.125, 0]}
          geometry={WELDER_BODY_GEO}
          material={WELDER_BODY_MATS[variant]}
          castShadow
        />
        <mesh
          ref={freezeStaticTransform}
          position={[0.06, 0.125, 0.02]}
          geometry={WELDER_TRIM_GEO}
          material={WELDER_PANEL_MATS[variant]}
        />
        <mesh
          ref={freezeStaticTransform}
          geometry={WELDER_ACCENTS_GEO}
          material={WELDER_PANEL_MATS[variant]}
        />
        <mesh
          ref={freezeStaticTransform}
          position={[-0.02, 0.125, 0.105]}
          geometry={WELDER_FACE_GEO}
          material={WELDER_FACE_MAT}
        />
        <mesh
          ref={freezeStaticTransform}
          position={[0.02, 0.15, 0.115]}
          geometry={WELDER_SCREEN_GEO}
          material={WELDER_SCREEN_MAT}
        />
        <mesh
          ref={freezeStaticTransform}
          position={[-0.02, 0.085, 0.116]}
          rotation-x={Math.PI / 2}
          geometry={WELDER_DIAL_GEO}
          material={WELDER_DIAL_MAT}
        />
      </group>

      {/* Curved cable connecting machine to electrode holder */}
      <mesh ref={cableMeshRef} geometry={cableGeo} material={WELD_CABLE_MAT} visible={false} />

      {/* Sparks at electrode tip */}
      <instancedMesh
        ref={sparksRef}
        args={[WELD_SPARK_GEO, WELD_SPARK_MAT, SPARK_COUNT]}
        visible={false}
        frustumCulled={false}
      />

      {/* Flickering arc lights illuminating the PCB */}
      <pointLight ref={cyanLightRef} color="#4ae6ff" intensity={0} distance={3.4} decay={2} />
      <pointLight ref={whiteLightRef} color="#f0fbff" intensity={0} distance={2.6} decay={2} />
    </group>
  );
}
