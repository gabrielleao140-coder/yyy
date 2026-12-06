import * as THREE from "three";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  freezeStaticTransform,
  freezeSubtree,
  mergeColoredBoxes,
  mergeGeometryParts,
} from "./geometryMerge";
import { LEVELS } from "../levels";
import { createGame } from "../sim/game";
import { targetAlignmentInfo } from "../sim/logistics";
import { resolveCharacterAction } from "./characterAction";
import {
  agvControlTexture,
  eventArrowTexture,
  fefoBadgeTexture,
  floorBadgeTexture,
  kanbanMissingTexture,
  palletSideTexture,
  signTexture,
  terminalBadgeTexture,
  vehiclePromptTexture,
} from "./textures";

beforeAll(() => {
  const noop = vi.fn();
  const mockCtx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "center",
    textBaseline: "middle",
    fillRect: noop,
    strokeRect: noop,
    clearRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    roundRect: noop,
    fill: noop,
    stroke: noop,
    fillText: noop,
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => mockCtx as unknown as CanvasRenderingContext2D,
  );
});

describe("geometryMerge & static transform helpers", () => {
  it("mescla geometrias em um único BufferGeometry com vértices", () => {
    const a = new THREE.BoxGeometry(1, 1, 1);
    const b = new THREE.BoxGeometry(0.5, 2, 0.5);
    const merged = mergeGeometryParts([
      { geometry: a, x: -1, y: 0.5, z: 0 },
      { geometry: b, x: 1, y: 1, z: 0, ry: Math.PI / 4 },
    ]);
    const pos = merged.getAttribute("position");
    expect(pos).toBeDefined();
    expect(pos.count).toBeGreaterThan(0);
    a.dispose();
    b.dispose();
    merged.dispose();
  });

  it("gera atributo de cor por vértice em mergeColoredBoxes", () => {
    const merged = mergeColoredBoxes([
      { x: 0, y: 0.5, z: 0, w: 1, h: 1, d: 1, color: "#ff0000" },
      { x: 2, y: 0.5, z: 0, w: 1, h: 1, d: 1, color: "#00ff00" },
    ]);
    const color = merged.getAttribute("color");
    expect(color).toBeDefined();
    expect(color.count).toBe(merged.getAttribute("position").count);
    merged.dispose();
  });

  it("congela matrizes estáticas com updateMatrix e matrixAutoUpdate=false", () => {
    const parent = new THREE.Group();
    const child = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    parent.position.set(3, 1, -2);
    child.position.set(0, 2, 0);
    parent.add(child);

    freezeStaticTransform(child);
    expect(child.matrixAutoUpdate).toBe(false);
    expect(child.matrix.elements[13]).toBeCloseTo(2);

    child.matrixAutoUpdate = true;
    freezeSubtree(parent);
    expect(parent.matrixAutoUpdate).toBe(false);
    expect(child.matrixAutoUpdate).toBe(false);
    expect(parent.matrix.elements[12]).toBeCloseTo(3);
  });
});

describe("texture cache reuse", () => {
  it("reutiliza a mesma instância de CanvasTexture para placas e badges", () => {
    const s1 = signTexture("ENTRADA", "#2b3236", "#f2c230");
    const s2 = signTexture("ENTRADA", "#2b3236", "#f2c230");
    const s3 = signTexture("SAÍDA", "#2b3236", "#f2c230");
    expect(s1).toBe(s2);
    expect(s1).not.toBe(s3);

    expect(eventArrowTexture("ENERGIA", "#ef4444")).toBe(eventArrowTexture("ENERGIA", "#ef4444"));
    expect(fefoBadgeTexture(true)).toBe(fefoBadgeTexture(true));
    expect(fefoBadgeTexture(false)).not.toBe(fefoBadgeTexture(true));
    expect(vehiclePromptTexture("ready", "Soltar palete [E]")).toBe(
      vehiclePromptTexture("ready", "Soltar palete [E]"),
    );
    expect(terminalBadgeTexture("#38bdf8", "TERMINAL DE DISTRIBUIÇÃO · [E]")).toBe(
      terminalBadgeTexture("#38bdf8", "TERMINAL DE DISTRIBUIÇÃO · [E]"),
    );
    expect(agvControlTexture("#34d399", "AGV Nv 1 · Rota 1")).toBe(
      agvControlTexture("#34d399", "AGV Nv 1 · Rota 1"),
    );
    expect(floorBadgeTexture("A", "LANTERNA", "#f59e0b")).toBe(
      floorBadgeTexture("A", "LANTERNA", "#f59e0b"),
    );
    expect(palletSideTexture("radio")).toBe(palletSideTexture("radio"));
    expect(kanbanMissingTexture("chapa")).toBe(kanbanMissingTexture("chapa"));
  });
});

describe("scene fast-path guards", () => {
  it("mantém equivalência dos fast-paths quando jogador está ocioso em produção e logística", () => {
    const g1 = createGame(LEVELS[0]!, 2, 123);
    expect(g1.players[0]!.cleaning).toBeUndefined();
    expect(g1.players[0]!.working).toBe(false);
    expect(resolveCharacterAction(g1, 0).kind).toBe("none");

    const g2 = createGame(LEVELS[1]!, 2, 123);
    expect(g2.logistics.forklift.cargo).toBe(-1);
    expect(targetAlignmentInfo(g2, 0)).toBeNull();

    const pallet = g2.logistics.cargo.find((c) => c.size === "palete");
    expect(pallet).toBeDefined();
    g2.logistics.workers[0]!.vehicle = "empilhadeira";
    g2.logistics.forklift.driver = 0;
    g2.logistics.forklift.cargo = pallet!.id;
    expect(targetAlignmentInfo(g2, 0)).not.toBeNull();
  });
});
