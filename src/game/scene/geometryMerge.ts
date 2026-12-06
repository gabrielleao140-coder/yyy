import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export interface GeometryPartSpec {
  geometry: THREE.BufferGeometry;
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
}

export interface ColoredBoxSpec {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  color: string;
  rx?: number;
  ry?: number;
  rz?: number;
}

const _pos = new THREE.Vector3();
const _euler = new THREE.Euler();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _color = new THREE.Color();

export function mergeGeometryParts(parts: readonly GeometryPartSpec[]): THREE.BufferGeometry {
  if (parts.length === 0) return new THREE.BufferGeometry();

  let allHaveUv = true;
  let allIndexed = true;
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i]!.geometry;
    if (!g.getAttribute("uv")) allHaveUv = false;
    if (!g.getIndex()) allIndexed = false;
  }

  const prepared: THREE.BufferGeometry[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]!;
    let g = p.geometry.clone();
    if (!allIndexed && g.getIndex()) {
      const nonIdx = g.toNonIndexed();
      g.dispose();
      g = nonIdx;
    }
    if (!allHaveUv && g.getAttribute("uv")) {
      g.deleteAttribute("uv");
    }
    _pos.set(p.x ?? 0, p.y ?? 0, p.z ?? 0);
    _euler.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0);
    _quat.setFromEuler(_euler);
    _scale.set(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1);
    _mat.compose(_pos, _quat, _scale);
    g.applyMatrix4(_mat);
    prepared.push(g);
  }

  const merged = mergeGeometries(prepared, false);
  for (let i = 0; i < prepared.length; i++) prepared[i]!.dispose();
  if (!merged) {
    throw new Error("Falha ao fundir geometrias estáticas");
  }
  merged.computeBoundingSphere();
  return merged;
}

export function freezeStaticTransform(obj: THREE.Object3D | null) {
  if (!obj) return;
  obj.updateMatrix();
  obj.matrixAutoUpdate = false;
}

export function freezeSubtree(obj: THREE.Object3D | null) {
  if (!obj) return;
  obj.traverse((child) => {
    child.updateMatrix();
    child.matrixAutoUpdate = false;
  });
}


export function mergeColoredBoxes(boxes: readonly ColoredBoxSpec[]): THREE.BufferGeometry {
  if (boxes.length === 0) return new THREE.BufferGeometry();

  const prepared: THREE.BufferGeometry[] = [];
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i]!;
    const g = new THREE.BoxGeometry(b.w, b.h, b.d);
    if (b.rx || b.ry || b.rz) {
      _euler.set(b.rx ?? 0, b.ry ?? 0, b.rz ?? 0);
      _quat.setFromEuler(_euler);
    } else {
      _quat.identity();
    }
    _pos.set(b.x, b.y, b.z);
    _scale.set(1, 1, 1);
    _mat.compose(_pos, _quat, _scale);
    g.applyMatrix4(_mat);

    const count = g.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    _color.set(b.color);
    for (let v = 0; v < count; v++) {
      colors[v * 3] = _color.r;
      colors[v * 3 + 1] = _color.g;
      colors[v * 3 + 2] = _color.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    prepared.push(g);
  }

  const merged = mergeGeometries(prepared, false);
  for (let i = 0; i < prepared.length; i++) prepared[i]!.dispose();
  if (!merged) {
    throw new Error("Falha ao fundir caixas coloridas");
  }
  merged.computeBoundingSphere();
  return merged;
}
