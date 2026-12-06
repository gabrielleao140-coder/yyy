import { describe, expect, it } from "vitest";
import {
  INPUT_BIT_LOOK_RESET,
  INPUT_BIT_SPRINT,
  INTERP_DELAY_S,
  IdDeduper,
  InterpolationBuffer,
  decodeMessage,
  decodeModalCode,
  encodeMessage,
  encodeModalCode,
  isNewerSeq,
  lerp,
  lerpAngle,
  parseNetSim,
  type FastSnapshotMsg,
  type InputMsg,
  type SlowSnapshotMsg,
  type StartMsg,
} from "./netcode";

describe("netcode", () => {
  it("codifica e decodifica mensagens compactas start, rápida e lenta", () => {
    const start: StartMsg = {
      t: "start",
      level: 1,
      seed: 1234,
      players: 2,
      runId: 3,
      config: {
        names: ["Ana", "Beto", "Lumi 2", "Beni 2"],
        modules: { turbo: 1, bateria: 0, drone: 2, kanban: 1 },
        reduced: true,
        stockByProduct: { lanterna: 5, radio: 4, controle: 3 },
        agvLevel: 1,
      },
    };
    const fast: FastSnapshotMsg = {
      t: "f",
      q: 42,
      tm: 12.35,
      ack: 19,
      p: [[0, 4.5, 6.25, 1.2, -0.5, 0.8, -0.6, 1, 14, 0]],
      fk: [5.1, 3.2, 1.57],
    };
    const slow: SlowSnapshotMsg = {
      t: "s",
      q: 7,
      sc: 120,
      cb: 3,
      lg: {
        ag: 2,
        ar: 1,
        cg: [
          {
            id: 1,
            modal: "rodoviario",
            product: "radio",
            size: "palete",
            status: "recebimento",
            holder: null,
            slot: -1,
            storedOnce: false,
            x: 3.2,
            y: 0.22,
            z: 4.1,
            deadline: 82,
          },
        ],
      },
      ex: { kb: [4, 0, 1, "placa"] },
      ev: [{ id: 15, e: { type: "deliver", points: 45, combo: 3, product: "radio", vip: true } }],
    };

    const inputMsg: InputMsg = {
      t: "in",
      q: 9,
      mx: 0,
      mz: 0,
      fl: INPUT_BIT_SPRINT | INPUT_BIT_LOOK_RESET,
      lx: 0,
      ly: 0,
      md: encodeModalCode("ferroviario"),
    };

    expect(decodeMessage(encodeMessage(start))).toEqual(start);
    expect(decodeMessage(encodeMessage(fast))).toEqual(fast);
    expect(decodeMessage(encodeMessage(slow))).toEqual(slow);
    expect(decodeMessage(encodeMessage(inputMsg))).toEqual(inputMsg);
    expect(decodeModalCode(inputMsg.md)).toBe("ferroviario");
    expect(decodeModalCode(encodeModalCode("maritimo"))).toBe("maritimo");
    expect(decodeModalCode(0)).toBeUndefined();
    const termClose = { t: "term-close" as const };
    const termDispatch = {
      t: "term-dispatch" as const,
      product: "radio" as const,
      quantity: 2,
      modal: "ferroviario" as const,
    };
    expect(decodeMessage(encodeMessage(termClose))).toEqual(termClose);
    expect(decodeMessage(encodeMessage(termDispatch))).toEqual(termDispatch);
    expect(
      decodeMessage({ t: "term-dispatch", product: "radio", quantity: 0, modal: "ferroviario" }),
    ).toBeNull();
    expect(decodeMessage("not json")).toBeNull();
    expect(decodeMessage({ t: "unknown" })).toBeNull();
    expect(decodeMessage({ t: "f", q: "bad" })).toBeNull();
  });

  it("compara sequências tratando ordem e ignora duplicatas por ID", () => {
    expect(isNewerSeq(2, 1)).toBe(true);
    expect(isNewerSeq(1, 2)).toBe(false);
    expect(isNewerSeq(5, 5)).toBe(false);

    const deduper = new IdDeduper(8);
    expect(deduper.accept(1)).toBe(true);
    expect(deduper.accept(1)).toBe(false);
    expect(deduper.accept(3)).toBe(true);
    expect(deduper.accept(2)).toBe(true);
    expect(deduper.accept(2)).toBe(false);
    for (let i = 10; i < 20; i++) expect(deduper.accept(i)).toBe(true);
    expect(deduper.accept(1)).toBe(false);
  });

  it("interpola estado remoto com atraso de 100 ms e trata ângulo em ±π", () => {
    const buf = new InterpolationBuffer<{ x: number; yaw: number }>(INTERP_DELAY_S);
    expect(buf.push(1, 1.0, { x: 0, yaw: Math.PI - 0.1 })).toBe(true);
    expect(buf.push(2, 1.1, { x: 10, yaw: -Math.PI + 0.1 })).toBe(true);
    // Pacote atrasado/fora de ordem é descartado
    expect(buf.push(1, 1.05, { x: 99, yaw: 0 })).toBe(false);

    // Em tm=1.15 com atraso de 100 ms, amostra alvo é 1.05 (meio caminho entre 1.0 e 1.1)
    const sample = buf.sample(1.15, (a, b, alpha) => ({
      x: lerp(a.x, b.x, alpha),
      yaw: lerpAngle(a.yaw, b.yaw, alpha),
    }));
    expect(sample).toBeDefined();
    expect(sample!.x).toBeCloseTo(5, 4);
    expect(Math.abs(Math.abs(sample!.yaw) - Math.PI)).toBeLessThan(0.01);
  });

  it("interpreta ?netsim=lat:80,loss:5 com segurança", () => {
    expect(parseNetSim("")).toEqual({ enabled: false, latencyMs: 0, lossPct: 0 });
    expect(parseNetSim("?play=1&netsim=lat:80,loss:5")).toEqual({
      enabled: true,
      latencyMs: 80,
      lossPct: 5,
    });
    expect(parseNetSim("?netsim=lat:99999,loss:200")).toEqual({
      enabled: true,
      latencyMs: 5000,
      lossPct: 100,
    });
  });
});
