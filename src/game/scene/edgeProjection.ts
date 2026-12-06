import * as THREE from "three";

export interface EdgeProjectionResult {
  offScreen: boolean;
  leftPct: number;
  topPct: number;
  angleDeg: number;
}

const SAFE_X = 0.94;
const SAFE_Y = 0.9;
const EDGE_X = 0.88;
const EDGE_Y = 0.84;

const _view = new THREE.Vector3();
const _ndc = new THREE.Vector3();

/**
 * Projects a 3D world coordinate against `camera` into viewport percentages [0..100]
 * and determines whether an off-screen edge indicator is needed (including behind-camera targets).
 */
export function projectEdgeIndicator(
  world: { x: number; y: number; z: number },
  camera: THREE.Camera,
): EdgeProjectionResult {
  camera.updateMatrixWorld();
  _view.set(world.x, world.y, world.z).applyMatrix4(camera.matrixWorldInverse);
  const behind = _view.z >= -0.05;

  let nx: number;
  let ny: number;
  let nz = 0;

  if (behind) {
    nx = _view.x;
    ny = _view.y;
    if (!Number.isFinite(nx) || !Number.isFinite(ny) || Math.hypot(nx, ny) < 1e-4) {
      nx = 0;
      ny = -1;
    }
  } else {
    _ndc.set(world.x, world.y, world.z).project(camera);
    nx = _ndc.x;
    ny = _ndc.y;
    nz = _ndc.z;
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
      nx = _view.x;
      ny = _view.y;
    }
  }

  const onScreen =
    !behind && Math.abs(nx) <= SAFE_X && Math.abs(ny) <= SAFE_Y && nz >= -1 && nz <= 1;

  if (onScreen) {
    return {
      offScreen: false,
      leftPct: 50 + nx * 50,
      topPct: 50 - ny * 50,
      angleDeg: 0,
    };
  }

  const len = Math.hypot(nx, ny) || 1;
  const dx = nx / len;
  const dy = ny / len;
  const scale = Math.min(
    Math.abs(dx) > 1e-5 ? EDGE_X / Math.abs(dx) : Infinity,
    Math.abs(dy) > 1e-5 ? EDGE_Y / Math.abs(dy) : Infinity,
  );
  const bx = dx * scale;
  const by = dy * scale;

  return {
    offScreen: true,
    leftPct: 50 + bx * 50,
    topPct: 50 - by * 50,
    angleDeg: (Math.atan2(dx, dy) * 180) / Math.PI,
  };
}
