// Funções puras de câmera da fase logística (sem React, sem three.js).
export const CABIN_FOV = 75;
export const WAREHOUSE_FOV = 68;
export const CABIN_EYE_LOCAL = { x: 0, y: 1.25, z: -0.1 } as const;
export const CABIN_MAX_YAW = (120 * Math.PI) / 180;
export const CABIN_MIN_PITCH = (-20 * Math.PI) / 180;
export const CABIN_MAX_PITCH = (40 * Math.PI) / 180;
export const CABIN_BASE_PITCH = -0.13;

export interface CabinLook {
  yaw: number;
  pitch: number;
  idle: number;
}

export function createCabinLook(): CabinLook {
  return { yaw: 0, pitch: 0, idle: 0 };
}

export function clampCabinLook(yaw: number, pitch: number): { yaw: number; pitch: number } {
  return {
    yaw: Math.max(-CABIN_MAX_YAW, Math.min(CABIN_MAX_YAW, yaw)),
    pitch: Math.max(CABIN_MIN_PITCH, Math.min(CABIN_MAX_PITCH, pitch)),
  };
}

export function stepCabinLook(
  state: CabinLook,
  lookX: number,
  lookY: number,
  dt: number,
  reset = false,
): CabinLook {
  if (reset) {
    return { yaw: 0, pitch: 0, idle: 0 };
  }
  const hasInput = Math.abs(lookX) > 0.01 || Math.abs(lookY) > 0.01;
  if (hasInput) {
    // Em coordenadas do veículo (+Z = frente), olhar à direita (lookX > 0) reduz o desvio angular.
    const clamped = clampCabinLook(state.yaw - lookX * 0.003, state.pitch - lookY * 0.0025);
    return { yaw: clamped.yaw, pitch: clamped.pitch, idle: 0 };
  }
  // Sem retorno automático: mantém o ângulo enquanto o jogador não recentralizar.
  return {
    yaw: state.yaw,
    pitch: state.pitch,
    idle: state.idle + dt,
  };
}

export const FORKLIFT_ORBIT_DISTANCE = 3.2;
export const FORKLIFT_ORBIT_MIN_HEIGHT = 1.65;
export const FORKLIFT_ORBIT_HEIGHT = 2.65;
export const FORKLIFT_ORBIT_MIN_PITCH = -0.35;
export const FORKLIFT_ORBIT_MAX_PITCH = 0.55;
export const FORKLIFT_ORBIT_COLLISION_MARGIN = 0.3;

export interface ForkliftOrbit {
  yaw: number;
  pitch: number;
}

export function createForkliftOrbit(): ForkliftOrbit {
  return { yaw: 0, pitch: 0 };
}

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function stepForkliftOrbit(
  state: ForkliftOrbit,
  lookX: number,
  lookY: number,
  reset = false,
): ForkliftOrbit {
  if (reset) {
    return { yaw: 0, pitch: 0 };
  }
  const hasInput = Math.abs(lookX) > 0.01 || Math.abs(lookY) > 0.01;
  if (!hasInput) {
    return state;
  }
  return {
    yaw: wrapAngle(state.yaw - lookX * 0.003),
    pitch: Math.max(
      FORKLIFT_ORBIT_MIN_PITCH,
      Math.min(FORKLIFT_ORBIT_MAX_PITCH, state.pitch - lookY * 0.0025),
    ),
  };
}

export interface ForkliftOrbitInput {
  fx: number;
  fz: number;
  heading: number;
  orbit: ForkliftOrbit;
  isBlockedTile: (tx: number, tz: number) => boolean;
}

export interface ForkliftOrbitPose {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  angle: number;
  distance: number;
}

export function computeForkliftOrbitPose(input: ForkliftOrbitInput): ForkliftOrbitPose {
  const { fx, fz, heading, orbit, isBlockedTile } = input;
  const angle = heading + orbit.yaw;
  const vx = Math.sin(angle);
  const vz = Math.cos(angle);
  const clampedPitch = Math.max(
    FORKLIFT_ORBIT_MIN_PITCH,
    Math.min(FORKLIFT_ORBIT_MAX_PITCH, orbit.pitch),
  );

  const desiredX = fx - vx * FORKLIFT_ORBIT_DISTANCE;
  const desiredZ = fz - vz * FORKLIFT_ORBIT_DISTANCE;
  const safe = clampThirdPersonCamera(
    fx,
    fz,
    desiredX,
    desiredZ,
    isBlockedTile,
    FORKLIFT_ORBIT_COLLISION_MARGIN,
  );
  const distance = Math.hypot(safe.x - fx, safe.z - fz);
  const frac = Math.min(1, distance / FORKLIFT_ORBIT_DISTANCE);
  const baseY =
    FORKLIFT_ORBIT_MIN_HEIGHT + (FORKLIFT_ORBIT_HEIGHT - FORKLIFT_ORBIT_MIN_HEIGHT) * frac;
  const y = Math.max(1.25, Math.min(3.5, baseY - clampedPitch * 0.85));

  return {
    position: { x: safe.x, y, z: safe.z },
    target: {
      x: fx + vx * 2.0,
      y: Math.max(0.45, 1.1 + Math.sin(clampedPitch) * 1.8),
      z: fz + vz * 2.0,
    },
    angle,
    distance,
  };
}

export function smoothAngle(current: number, target: number, rate: number, dt: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-rate * dt));
}

export function forkliftTiltPitch(forkHeight: number, reduced: boolean): number {
  if (reduced || forkHeight <= 0.9) return 0;
  const frac = Math.min(1, Math.max(0, (forkHeight - 0.9) / 0.45));
  return frac * 0.25;
}

export function forkliftCabinEye(fx: number, fz: number, heading: number) {
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  return {
    x: fx + CABIN_EYE_LOCAL.x * cos + CABIN_EYE_LOCAL.z * sin,
    y: CABIN_EYE_LOCAL.y,
    z: fz - CABIN_EYE_LOCAL.x * sin + CABIN_EYE_LOCAL.z * cos,
  };
}

export const JACK_CAM_DISTANCE = 2.75;
export const JACK_CAM_HEIGHT = 2.25;
export const JACK_CAM_MIN_HEIGHT = 1.65;
export const JACK_CAM_LOOK_AHEAD = 2.2;
export const JACK_CAM_LOOK_HEIGHT = 0.85;
export const JACK_CAM_MIN_PITCH = -0.35;
export const JACK_CAM_MAX_PITCH = 0.45;
export const JACK_CAM_HEADING_RATE = 10;
export const JACK_CAM_POS_RATE = 10;
export const JACK_CAM_COLLISION_MARGIN = 0.3;

export interface JackCameraInput {
  px: number;
  pz: number;
  jx: number;
  jz: number;
  heading: number;
  pitch: number;
  isBlockedTile: (tx: number, tz: number) => boolean;
}

export interface JackCameraPose {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  heading: number;
  distance: number;
}

/** Converte yaw do jogador a pé (frente = (sin, -cos)) para heading de mundo (frente = (sin, cos)). */
export function viewYawToWorldHeading(yaw: number): number {
  return Math.atan2(Math.sin(yaw), -Math.cos(yaw));
}

/**
 * Define se a câmera da fase logística está em primeira pessoa (mira central visível).
 * A paleteira usa visão externa em terceira pessoa; apenas a pé ou cabine da empilhadeira fica em 1ª pessoa.
 */
export function isWarehouseFirstPerson(
  mode: string | undefined,
  vehicle: "empilhadeira" | null | undefined,
  jackIndex: number | undefined,
  forkliftCabinPref: boolean,
): boolean {
  if (mode !== "warehouse") return false;
  if (typeof jackIndex === "number" && jackIndex >= 0) return false;
  if (!vehicle) return true;
  return vehicle === "empilhadeira" && forkliftCabinPref;
}

function minClearanceToBlocked(
  px: number,
  pz: number,
  isBlockedTile: (tx: number, tz: number) => boolean,
): number {
  const cx = Math.round(px);
  const cz = Math.round(pz);
  let best = Infinity;
  for (let dzOff = -1; dzOff <= 1; dzOff++) {
    for (let dxOff = -1; dxOff <= 1; dxOff++) {
      const tx = cx + dxOff;
      const tz = cz + dzOff;
      if (!isBlockedTile(tx, tz)) continue;
      const qx = Math.max(tx - 0.5, Math.min(tx + 0.5, px));
      const qz = Math.max(tz - 0.5, Math.min(tz + 0.5, pz));
      const d = Math.hypot(px - qx, pz - qz);
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * Garante que uma câmera externa em terceira pessoa nunca atravesse paredes nem prateleiras
 * ao longo do segmento entre o personagem (ox, oz) e a posição desejada (dx, dz).
 */
export function clampThirdPersonCamera(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  isBlockedTile: (tx: number, tz: number) => boolean,
  margin = JACK_CAM_COLLISION_MARGIN,
): { x: number; z: number } {
  const vx = dx - ox;
  const vz = dz - oz;
  const dist = Math.hypot(vx, vz);
  if (dist < 0.001) return { x: ox, z: oz };

  const ux = vx / dist;
  const uz = vz / dist;
  const originClearance = minClearanceToBlocked(ox, oz, isBlockedTile);
  const effectiveMargin = Math.min(margin, Math.max(0.16, originClearance - 0.005));

  const isSafe = (d: number) =>
    minClearanceToBlocked(ox + ux * d, oz + uz * d, isBlockedTile) >= effectiveMargin;

  let lastSafe = 0;
  const step = 0.05;
  for (let d = step; d < dist; d += step) {
    if (!isSafe(d)) {
      let lo = lastSafe;
      let hi = d;
      for (let i = 0; i < 5; i++) {
        const mid = (lo + hi) * 0.5;
        if (isSafe(mid)) lo = mid;
        else hi = mid;
      }
      return { x: ox + ux * lo, z: oz + uz * lo };
    }
    lastSafe = d;
  }

  if (!isSafe(dist)) {
    let lo = lastSafe;
    let hi = dist;
    for (let i = 0; i < 5; i++) {
      const mid = (lo + hi) * 0.5;
      if (isSafe(mid)) lo = mid;
      else hi = mid;
    }
    return { x: ox + ux * lo, z: oz + uz * lo };
  }

  return { x: dx, z: dz };
}

/** Calcula posição e alvo da câmera externa em terceira pessoa atrás e acima da paleteira. */
export function computeJackCameraPose(input: JackCameraInput): JackCameraPose {
  const { px, pz, jx, jz, heading, pitch, isBlockedTile } = input;
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const clampedPitch = Math.max(JACK_CAM_MIN_PITCH, Math.min(JACK_CAM_MAX_PITCH, pitch));

  const desiredX = px - fx * JACK_CAM_DISTANCE;
  const desiredZ = pz - fz * JACK_CAM_DISTANCE;
  const safe = clampThirdPersonCamera(
    px,
    pz,
    desiredX,
    desiredZ,
    isBlockedTile,
    JACK_CAM_COLLISION_MARGIN,
  );
  const distance = Math.hypot(safe.x - px, safe.z - pz);
  const frac = Math.min(1, distance / JACK_CAM_DISTANCE);
  const baseY = JACK_CAM_MIN_HEIGHT + (JACK_CAM_HEIGHT - JACK_CAM_MIN_HEIGHT) * frac;
  const y = Math.max(1.45, Math.min(2.75, baseY - clampedPitch * 0.55));

  const ax = (px + jx) * 0.5;
  const az = (pz + jz) * 0.5;
  return {
    position: { x: safe.x, y, z: safe.z },
    target: {
      x: ax + fx * JACK_CAM_LOOK_AHEAD,
      y: JACK_CAM_LOOK_HEIGHT + Math.sin(clampedPitch) * 1.4,
      z: az + fz * JACK_CAM_LOOK_AHEAD,
    },
    heading,
    distance,
  };
}

/** Mantém o olho da câmera fora de paredes/estantes sem atravessar obstáculos. */
export function clampCabinEye(
  vx: number,
  vz: number,
  ex: number,
  ez: number,
  isBlockedTile: (tx: number, tz: number) => boolean,
  margin = 0.28,
): { x: number; z: number } {
  let rx = ex;
  let rz = ez;
  const dx = ex - vx;
  const dz = ez - vz;
  const dist = Math.hypot(dx, dz);
  if (dist > 0.001) {
    const ux = dx / dist;
    const uz = dz / dist;
    for (let d = 0.05; d <= dist + margin; d += 0.05) {
      const px = vx + ux * d;
      const pz = vz + uz * d;
      if (isBlockedTile(Math.round(px), Math.round(pz))) {
        const safe = Math.max(0, d - margin - 0.02);
        rx = vx + ux * Math.min(dist, safe);
        rz = vz + uz * Math.min(dist, safe);
        break;
      }
    }
  }
  const cx = Math.round(rx);
  const cz = Math.round(rz);
  for (let dzOff = -1; dzOff <= 1; dzOff++) {
    for (let dxOff = -1; dxOff <= 1; dxOff++) {
      const tx = cx + dxOff;
      const tz = cz + dzOff;
      if (!isBlockedTile(tx, tz)) continue;
      const qx = Math.max(tx - 0.5, Math.min(tx + 0.5, rx));
      const qz = Math.max(tz - 0.5, Math.min(tz + 0.5, rz));
      let ox = rx - qx;
      let oz = rz - qz;
      const d = Math.hypot(ox, oz);
      if (d >= margin) continue;
      if (d < 0.0001) {
        ox = vx - tx || 1;
        oz = vz - tz;
      }
      const len = Math.hypot(ox, oz) || 1;
      rx += (ox / len) * (margin - d + 0.001);
      rz += (oz / len) * (margin - d + 0.001);
    }
  }
  return { x: rx, z: rz };
}
