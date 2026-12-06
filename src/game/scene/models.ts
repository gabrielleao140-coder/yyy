import { useGLTF } from "@react-three/drei";
import { useMemo } from "react";
import * as THREE from "three";
import { SkeletonUtils } from "three-stdlib";
import { CHARACTER_APPEARANCE, type CharacterVariant } from "./characterAction";

import boxSmall from "@/assets/models/f-box-small.glb.asset.json";
import cone from "@/assets/models/f-cone.glb.asset.json";
import conveyor from "@/assets/models/f-conveyor.glb.asset.json";
import hopper from "@/assets/models/f-hopper-square.glb.asset.json";
import robotArm from "@/assets/models/f-robot-arm-a.glb.asset.json";
import scanner from "@/assets/models/f-scanner-low.glb.asset.json";
import warning from "@/assets/models/f-warning-traffic.glb.asset.json";
import charFemale from "@/assets/models/character-female-b.glb.asset.json";
import charMale from "@/assets/models/character-male-c.glb.asset.json";
import truck from "@/assets/models/car-truck.glb.asset.json";
import delivery from "@/assets/models/car-delivery.glb.asset.json";

export const MODELS = {
  boxSmall: boxSmall.url,
  cone: cone.url,
  conveyor: conveyor.url,
  hopper: hopper.url,
  robotArm: robotArm.url,
  scanner: scanner.url,
  warning: warning.url,
  truck: truck.url,
  delivery: delivery.url,
};
export const CHARACTERS = [charFemale.url, charMale.url];

export const SKIN_TONES = {
  lumi: "#f3d0b0",
  beni: "#5a3826",
} as const;

export function skinForCharacter(idx: number): string {
  return Math.abs(Math.trunc(idx)) % 2 === 0 ? SKIN_TONES.lumi : SKIN_TONES.beni;
}

const PRODUCTION_MODELS = [
  MODELS.boxSmall,
  MODELS.cone,
  MODELS.conveyor,
  MODELS.hopper,
  MODELS.robotArm,
  MODELS.scanner,
  MODELS.warning,
  MODELS.truck,
  MODELS.delivery,
] as const;

const WAREHOUSE_MODELS = [MODELS.truck] as const;

const preloadedUrls = new Set<string>();

export function getModelUrlsForLevel(mode?: string, playerCount = 2): string[] {
  const levelModels = !mode || mode === "production" ? PRODUCTION_MODELS : WAREHOUSE_MODELS;
  const charCount = Math.min(CHARACTERS.length, Math.max(1, Math.trunc(playerCount)));
  return [...levelModels, ...CHARACTERS.slice(0, charCount)];
}

export function preloadModelsForLevel(mode?: string, playerCount = 2): string[] {
  const urls = getModelUrlsForLevel(mode, playerCount);
  const loaded: string[] = [];
  for (const url of urls) {
    if (preloadedUrls.has(url)) continue;
    preloadedUrls.add(url);
    useGLTF.preload(url);
    loaded.push(url);
  }
  return loaded;
}

export interface FitOpts {
  /** Fit the larger of X/Z to this size. */
  footprint?: number | undefined;
  /** Fit Y to this height (overrides footprint). */
  height?: number | undefined;
}

/** Clone, scale, centre on XZ and put the base at y=0. One helper for every model. */
export function fitObject(src: THREE.Object3D, opts: FitOpts, skinned = false) {
  const clone = skinned ? SkeletonUtils.clone(src) : src.clone(true);
  clone.traverse((o: THREE.Object3D) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
  const box = new THREE.Box3().setFromObject(clone);
  const size = box.getSize(new THREE.Vector3());
  const s = opts.height ? opts.height / size.y : (opts.footprint ?? 1) / Math.max(size.x, size.z);
  const c = box.getCenter(new THREE.Vector3());
  clone.scale.multiplyScalar(s);
  clone.position.set(-c.x * s, -box.min.y * s, -c.z * s);
  const wrap = new THREE.Group();
  wrap.add(clone);
  return { object: wrap, size: size.multiplyScalar(s), inner: clone };
}

/** Restore the worker palette without tinting the whole model or sharing materials. */
export function applyWorkerPalette(root: THREE.Object3D, skin: string, variant?: CharacterVariant) {
  const resolvedVariant: CharacterVariant = variant ?? (skin === SKIN_TONES.lumi ? "lumi" : "beni");
  const outfit = CHARACTER_APPEARANCE[resolvedVariant];
  const palette = [
    skin,
    outfit.shirt,
    outfit.overallsOrPants,
    outfit.reflective,
    outfit.beltOrTrim,
    outfit.hair,
    "#29262a",
    outfit.boots,
  ];
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const original = mesh.material as THREE.Material | THREE.Material[];
    const list = Array.isArray(original) ? original : [original];
    const geometry = mesh.geometry.clone();
    const uv = geometry.getAttribute("uv");
    const position = geometry.getAttribute("position");
    const head = mesh.name.includes("head");
    const cloned = list.map((material) => {
      const m = material.clone() as THREE.MeshStandardMaterial;
      m.color?.set("#ffffff");
      m.vertexColors = false;
      m.roughness = 0.85;
      m.metalness = 0;
      m.envMapIntensity = 0.25;
      const source = m.map;
      const image = source?.image as
        (CanvasImageSource & { width?: number; height?: number }) | undefined;
      if (!source || !image?.width || !image.height || !uv || !position) return m;
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (!context) return m;
      context.drawImage(image, 0, 0);
      // This model's atlas has eight 64×128 gradient swatches and two unused top rows.
      // Exact-RGB replacements miss interpolated UV samples; remap only the UV colour slots.
      const cellW = canvas.width / 8;
      const cellH = canvas.height / 4;
      const base = new THREE.Color();
      const tmp = new THREE.Color();
      for (let i = 0; i < palette.length; i++) {
        base.set(palette[i]!);
        for (let y = 0; y < cellH; y++) {
          const shade = 1.04 - (y / cellH) * 0.18;
          tmp.copy(base).multiplyScalar(shade);
          context.fillStyle = tmp.getStyle(THREE.SRGBColorSpace);
          context.fillRect(i * cellW, y, cellW, 1);
        }
      }
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i);
        const v = source.flipY ? 1 - uv.getY(i) : uv.getY(i);
        const col = Math.min(7, Math.floor(u * 8));
        const row = Math.floor(v * 4);
        const y = position.getY(i);
        const x = Math.abs(position.getX(i));
        let role: number | undefined;
        if (col === 2 && row === 2) {
          role = 0; // skin, not clothing
        } else if (head) {
          if (col === 0 && row === 2)
            role = 5; // hair
          else if (col === 0 && (row === 1 || row === 3))
            role = 3; // cap/headband
          else if (col === 3 && row === 3) role = 6; // eyes/smile
        } else if (resolvedVariant === "lumi") {
          if (col === 2 && row === 1) {
            role = y < 0.031 ? 6 : 2; // purple overalls pants
          } else if (col === 0 && row === 3) {
            // sleeves & upper collar in light-yellow shirt; overalls bib & straps in purple
            role = x > 0.13 ? 1 : y > 0.312 && x < 0.11 ? 1 : 2;
          } else if ((col === 3 || col === 7) && row === 3) {
            role = y < 0.01 ? 6 : 7;
          }
        } else {
          if ((col === 3 && row === 3) || (col === 0 && row === 1)) {
            if (y < 0.031) role = 6;
            else if (y < 0.048)
              role = 7; // beige boots upper
            else if (y < 0.072)
              role = 3; // reflective ankle band
            else if (y < 0.166)
              role = 2; // blue pants
            else if (y < 0.205)
              role = 4; // orange belt
            else if (y < 0.228)
              role = 3; // reflective waist band
            else if (x > 0.155 && y > 0.235 && y < 0.275)
              role = 3; // reflective sleeve band
            else role = 1; // blue shirt
          } else if (col === 0 && row === 3) {
            role = y < 0.23 ? 3 : 1; // belt buckle / reflective chest trim & shirt
          } else if (col === 1 && row === 3) {
            role = y < 0.01 ? 6 : 7; // beige boots
          }
        }
        if (role === undefined) continue;
        const localU = Math.min(0.95, Math.max(0.05, u * 8 - col));
        const localV = Math.min(0.97, Math.max(0.03, v * 4 - row));
        const nextV = localV / 4;
        uv.setXY(i, (role + localU) / 8, source.flipY ? 1 - nextV : nextV);
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = source.flipY;
      texture.wrapS = source.wrapS;
      texture.wrapT = source.wrapT;
      texture.magFilter = source.magFilter;
      texture.minFilter = source.minFilter;
      m.map = texture;
      m.needsUpdate = true;
      return m;
    });
    uv.needsUpdate = true;
    mesh.geometry = geometry;
    const first = cloned[0];
    if (Array.isArray(original)) mesh.material = cloned;
    else if (first) mesh.material = first;
  });
}

export function useFitted(url: string, opts: FitOpts) {
  const { scene } = useGLTF(url);
  return useMemo(() => {
    const f = fitObject(scene, opts);
    if (import.meta.env.DEV) {
      const w = window as unknown as { __fit?: Record<string, number[]> };
      (w.__fit ??= {})[url.split("/").pop() ?? url] = [f.size.x, f.size.y, f.size.z].map(
        (v) => +v.toFixed(3),
      );
    }
    return f;
  }, [scene, opts.footprint, opts.height]); // eslint-disable-line react-hooks/exhaustive-deps
}
