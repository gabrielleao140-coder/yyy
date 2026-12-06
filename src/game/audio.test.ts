// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("audio lazy decoding", () => {
  const originalAudioContext = window.AudioContext;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    window.AudioContext = originalAudioContext;
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("não baixa nem decodifica arquivos ao chamar initAudio, decodificando apenas o som usado", async () => {
    const decodeAudioData = vi.fn(async () => ({ duration: 0.2 }) as AudioBuffer);
    const startMock = vi.fn();
    const createBufferSource = vi.fn(() => ({
      buffer: null as AudioBuffer | null,
      playbackRate: { value: 1 },
      connect: () => ({ connect: () => {} }),
      start: startMock,
    }));
    const createGain = vi.fn(() => ({
      gain: { value: 1, setTargetAtTime: vi.fn() },
      connect: () => ({ connect: () => {} }),
    }));
    const createDynamicsCompressor = vi.fn(() => ({
      threshold: { value: 0 },
      ratio: { value: 0 },
    }));

    window.AudioContext = vi.fn(function MockAudioContext() {
      return {
        state: "running",
        currentTime: 1,
        destination: {},
        resume: vi.fn(),
        decodeAudioData,
        createBufferSource,
        createGain,
        createDynamicsCompressor,
      };
    }) as unknown as typeof AudioContext;

    const fetchMock = vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(8),
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { initAudio, play } = await import("./audio");
    initAudio();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(decodeAudioData).not.toHaveBeenCalled();

    play("click", 0.8, 1);
    play("click", 0.8, 1);

    await vi.waitFor(() => {
      expect(startMock).toHaveBeenCalledTimes(1);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/audio/click.ogg");
    expect(decodeAudioData).toHaveBeenCalledTimes(1);

    play("click", 0.5, 1.1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(decodeAudioData).toHaveBeenCalledTimes(1);
  });
});
