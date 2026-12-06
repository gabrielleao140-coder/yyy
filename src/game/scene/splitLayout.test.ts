import { describe, expect, it } from "vitest";
import { computeSplitLayout, isSplitScreenActive } from "./splitLayout";

describe("tela dividida", () => {
  it("ativa apenas para 2 a 4 jogadores locais na fase 2 quando habilitada", () => {
    expect(isSplitScreenActive("warehouse", 2, null, true)).toBe(true);
    expect(isSplitScreenActive("warehouse", 4, null, true)).toBe(true);
    expect(isSplitScreenActive("warehouse", 1, null, true)).toBe(false);
    expect(isSplitScreenActive("warehouse", 2, "host", true)).toBe(false);
    expect(isSplitScreenActive("warehouse", 2, null, false)).toBe(false);
    expect(isSplitScreenActive("production", 2, null, true)).toBe(false);
  });

  it("divide 2 jogadores lado a lado com proporções corretas", () => {
    const layout = computeSplitLayout(2, 1280, 720);
    expect(layout.cols).toBe(2);
    expect(layout.rows).toBe(1);
    expect(layout.extraQuad).toBeNull();
    expect(layout.viewports).toHaveLength(2);

    const [p1, p2] = layout.viewports;
    expect(p1).toMatchObject({ player: 0, x: 0, y: 0, glY: 0, w: 640, h: 720 });
    expect(p2).toMatchObject({ player: 1, x: 640, y: 0, glY: 0, w: 640, h: 720 });
    expect(p1!.aspect).toBeCloseTo(640 / 720, 5);
    expect(p2!.aspect).toBeCloseTo(640 / 720, 5);
  });

  it("divide 3 jogadores em grade 2x2 e reserva o quarto quadrante", () => {
    const layout = computeSplitLayout(3, 1200, 800);
    expect(layout.cols).toBe(2);
    expect(layout.rows).toBe(2);
    expect(layout.viewports).toHaveLength(3);
    expect(layout.viewports[0]).toMatchObject({
      player: 0,
      x: 0,
      y: 0,
      glY: 400,
      w: 600,
      h: 400,
    });
    expect(layout.viewports[1]).toMatchObject({
      player: 1,
      x: 600,
      y: 0,
      glY: 400,
      w: 600,
      h: 400,
    });
    expect(layout.viewports[2]).toMatchObject({
      player: 2,
      x: 0,
      y: 400,
      glY: 0,
      w: 600,
      h: 400,
    });
    expect(layout.extraQuad).toMatchObject({ x: 600, y: 400, glY: 0, w: 600, h: 400 });
    expect(layout.extraQuad?.aspect).toBeCloseTo(1.5, 5);
  });

  it("divide 4 jogadores em grade 2x2 cobrindo toda a área sem sobreposição", () => {
    const layout = computeSplitLayout(4, 1201, 701);
    expect(layout.extraQuad).toBeNull();
    expect(layout.viewports).toHaveLength(4);
    const totalArea = layout.viewports.reduce((sum, vp) => sum + vp.w * vp.h, 0);
    expect(totalArea).toBe(1201 * 701);
    expect(layout.viewports[3]!.x + layout.viewports[3]!.w).toBe(1201);
    expect(layout.viewports[3]!.y + layout.viewports[3]!.h).toBe(701);
  });
});
