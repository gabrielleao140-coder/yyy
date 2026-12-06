import { beforeEach, describe, expect, it, vi } from "vitest";

const { preloadMock } = vi.hoisted(() => ({ preloadMock: vi.fn() }));

vi.mock("@react-three/drei", () => ({
  useGLTF: Object.assign(() => ({ scene: {} }), { preload: preloadMock }),
}));

import { CHARACTERS, MODELS, SKIN_TONES, getModelUrlsForLevel, skinForCharacter } from "./models";

describe("skinForCharacter", () => {
  it("retorna o tom da Lumi para índices pares e do Beni para ímpares", () => {
    expect(skinForCharacter(0)).toBe(SKIN_TONES.lumi);
    expect(skinForCharacter(1)).toBe(SKIN_TONES.beni);
    expect(skinForCharacter(4)).toBe(SKIN_TONES.lumi);
    expect(skinForCharacter(5)).toBe(SKIN_TONES.beni);
  });

  it("cobre os 4 slots de jogadores alinhados com CHARACTERS", () => {
    const slots = [0, 1, 2, 3].map((idx) => skinForCharacter(idx));
    expect(slots).toEqual([SKIN_TONES.lumi, SKIN_TONES.beni, SKIN_TONES.lumi, SKIN_TONES.beni]);
  });
});

describe("preloadModelsForLevel", () => {
  beforeEach(() => {
    preloadMock.mockClear();
  });

  it("não pré-carrega nenhum modelo automaticamente ao importar o módulo", async () => {
    vi.resetModules();
    await import("./models");
    expect(preloadMock).not.toHaveBeenCalled();
  });

  it("pré-carrega apenas caminhão e Lumi no armazém para 1 jogador", async () => {
    vi.resetModules();
    const mod = await import("./models");
    const loaded = mod.preloadModelsForLevel("warehouse", 1);
    expect(loaded).toEqual([MODELS.truck, CHARACTERS[0]]);
    expect(preloadMock).toHaveBeenCalledTimes(2);
    expect(preloadMock).toHaveBeenCalledWith(MODELS.truck);
    expect(preloadMock).toHaveBeenCalledWith(CHARACTERS[0]);
  });

  it("pré-carrega todos os modelos da produção e evita preloads duplicados", async () => {
    vi.resetModules();
    const mod = await import("./models");
    const first = mod.preloadModelsForLevel("production", 4);
    expect(first).toEqual(getModelUrlsForLevel("production", 4));
    expect(first).toContain(MODELS.conveyor);
    expect(first).toContain(MODELS.boxSmall);
    expect(first).toContain(CHARACTERS[0]);
    expect(first).toContain(CHARACTERS[1]);

    const second = mod.preloadModelsForLevel("production", 4);
    expect(second).toEqual([]);
    expect(preloadMock).toHaveBeenCalledTimes(first.length);
  });
});
