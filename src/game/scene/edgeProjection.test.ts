import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { projectEdgeIndicator } from "./edgeProjection";

function makeCamera() {
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 200);
  cam.position.set(0, 1.4, 0);
  cam.lookAt(0, 1.4, -10);
  cam.updateMatrixWorld();
  return cam;
}

describe("projectEdgeIndicator", () => {
  it("marca alvo visível à frente como on-screen", () => {
    const cam = makeCamera();
    const res = projectEdgeIndicator({ x: 0, y: 1.4, z: -10 }, cam);
    expect(res.offScreen).toBe(false);
    expect(res.leftPct).toBeCloseTo(50, 1);
    expect(res.topPct).toBeCloseTo(50, 1);
  });

  it("prende na borda direita quando alvo está fora pela direita", () => {
    const cam = makeCamera();
    const res = projectEdgeIndicator({ x: 20, y: 1.4, z: -5 }, cam);
    expect(res.offScreen).toBe(true);
    expect(res.leftPct).toBeGreaterThan(90);
    expect(res.angleDeg).toBeCloseTo(90, 0);
  });

  it("mantém direção correta quando alvo está atrás da câmera", () => {
    const cam = makeCamera();
    const behindCenter = projectEdgeIndicator({ x: 0, y: 1.4, z: 8 }, cam);
    expect(behindCenter.offScreen).toBe(true);
    expect(behindCenter.topPct).toBeGreaterThan(88);
    expect(Math.abs(behindCenter.angleDeg)).toBeCloseTo(180, 0);

    const behindLeft = projectEdgeIndicator({ x: -12, y: 1.4, z: 4 }, cam);
    expect(behindLeft.offScreen).toBe(true);
    expect(behindLeft.leftPct).toBeLessThan(20);
    expect(behindLeft.angleDeg).toBeLessThan(0);
  });
});
