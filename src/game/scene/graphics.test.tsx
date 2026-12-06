import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { defaultProgress } from "../progress";
import { useUI } from "../store";
import { MenuSystems } from "../ui/MenuSystems";
import { PostFx } from "./PostFx";
import {
  GRAPHICS_AUTO_COOLDOWN_MS,
  GRAPHICS_INCLINE_STREAK,
  GRAPHICS_SPECS,
  computeShadowFrustum,
  createGraphicsAutoState,
  resolveProfileDpr,
  stepGraphicsAutoState,
} from "./runtime";

function mount(element: ReactElement) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(element);
  });
  return {
    host,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      host.remove();
    },
  };
}

afterEach(() => {
  localStorage.clear();
  useUI.setState({
    progress: defaultProgress(),
    selectedLevel: 0,
    players: 1,
    onlineRole: null,
  });
});

describe("perfis de qualidade gráfica", () => {
  it("define Alta, Média e Baixa com resolução, sombra e pós-processamento esperados", () => {
    expect(GRAPHICS_SPECS.alta).toMatchObject({
      maxDpr: 1.25,
      shadowMapSize: 1024,
      bloomScale: 0.5,
      lowFx: false,
    });
    expect(GRAPHICS_SPECS.media).toMatchObject({
      maxDpr: 1.0,
      shadowMapSize: 1024,
      bloomScale: 0.35,
      lowFx: false,
    });
    expect(GRAPHICS_SPECS.baixa).toMatchObject({
      maxDpr: 0.85,
      shadowMapSize: 512,
      bloomScale: 0,
      lowFx: true,
    });

    expect(resolveProfileDpr("alta", 2, false)).toBe(1.25);
    expect(resolveProfileDpr("alta", 1, false)).toBe(1);
    expect(resolveProfileDpr("media", 2, false)).toBe(1.0);
    expect(resolveProfileDpr("baixa", 2, false)).toBe(0.85);
    expect(resolveProfileDpr("baixa", 1, false)).toBe(0.85);
    expect(resolveProfileDpr("alta", 2, true)).toBe(1);
    expect(resolveProfileDpr("baixa", 2, true)).toBe(0.85);
  });

  it("desce um perfil por vez (Alta → Média → Baixa) e sobe com cooldown e histerese", () => {
    let st = createGraphicsAutoState("alta");

    // 1º decline: Alta -> Média (não salta direto para Baixa)
    st = stepGraphicsAutoState(st, "decline", 1000);
    expect(st.profile).toBe("media");

    // Dentro do cooldown, outro decline não derruba imediatamente
    st = stepGraphicsAutoState(st, "decline", 1000 + GRAPHICS_AUTO_COOLDOWN_MS - 1);
    expect(st.profile).toBe("media");

    // Após o cooldown, cai para Baixa
    const dropLowAt = 1000 + GRAPHICS_AUTO_COOLDOWN_MS;
    st = stepGraphicsAutoState(st, "decline", dropLowAt);
    expect(st.profile).toBe("baixa");

    // Incline único não sobe; precisa de GRAPHICS_INCLINE_STREAK janelas fora do cooldown
    let t = dropLowAt + GRAPHICS_AUTO_COOLDOWN_MS;
    for (let i = 0; i < GRAPHICS_INCLINE_STREAK - 1; i++) {
      st = stepGraphicsAutoState(st, "incline", t);
      expect(st.profile).toBe("baixa");
      t += 1000;
    }
    st = stepGraphicsAutoState(st, "incline", t);
    expect(st.profile).toBe("media");

    // Logo após subir para Média, está em cooldown: nem sobe nem cai antes do prazo
    const climbedMediaAt = t;
    st = stepGraphicsAutoState(st, "decline", climbedMediaAt + 100);
    expect(st.profile).toBe("media");

    // Fora do cooldown, 2 inclines não bastam; 1 decline derruba para Baixa e zera streak
    t = climbedMediaAt + GRAPHICS_AUTO_COOLDOWN_MS;
    st = stepGraphicsAutoState(st, "incline", t);
    st = stepGraphicsAutoState(st, "incline", t + 1000);
    expect(st.inclineStreak).toBe(2);
    expect(st.profile).toBe("media");
    st = stepGraphicsAutoState(st, "decline", t + 1500);
    expect(st.inclineStreak).toBe(0);
    expect(st.profile).toBe("baixa");

    // Sobe passo a passo de Baixa -> Média -> Alta respeitando cooldown + histerese
    t = t + 1500 + GRAPHICS_AUTO_COOLDOWN_MS;
    for (let i = 0; i < GRAPHICS_INCLINE_STREAK; i++) {
      st = stepGraphicsAutoState(st, "incline", t + i * 1000);
    }
    expect(st.profile).toBe("media");

    t = t + (GRAPHICS_INCLINE_STREAK - 1) * 1000 + GRAPHICS_AUTO_COOLDOWN_MS;
    for (let i = 0; i < GRAPHICS_INCLINE_STREAK; i++) {
      st = stepGraphicsAutoState(st, "incline", t + i * 1000);
    }
    expect(st.profile).toBe("alta");
  });

  it("nunca sobe acima do teto escolhido pelo jogador", () => {
    let st = createGraphicsAutoState("media");
    st = stepGraphicsAutoState(st, "decline", 1000);
    expect(st.profile).toBe("baixa");

    const startClimb = 1000 + GRAPHICS_AUTO_COOLDOWN_MS;
    for (let i = 0; i < GRAPHICS_INCLINE_STREAK * 3; i++) {
      st = stepGraphicsAutoState(st, "incline", startClimb + i * 1500);
    }
    expect(st.profile).toBe("media");

    let low = createGraphicsAutoState("baixa");
    low = stepGraphicsAutoState(low, "incline", 10000);
    expect(low.profile).toBe("baixa");
  });

  it("calcula frustum da sombra justo à área útil de cada fase", () => {
    const f1 = computeShadowFrustum(false, 16, 10);
    expect(f1.left).toBeLessThan(0);
    expect(f1.right).toBeGreaterThan(0);
    expect(f1.bottom).toBeLessThan(0);
    expect(f1.top).toBeGreaterThan(0);
    expect(f1.near).toBeGreaterThanOrEqual(1);
    expect(f1.far).toBeLessThan(50);
    expect(f1.top - f1.bottom).toBeLessThan(24);

    const f2 = computeShadowFrustum(true, 62, 34);
    expect(f2.near).toBeGreaterThan(5);
    expect(f2.far).toBeLessThan(140);
    expect(f2.right - f2.left).toBeLessThan(80.6);
    expect(f2.top - f2.bottom).toBeLessThan(80.6);
  });

  it("seletor do menu alterna entre Alta, Média e Baixa e PostFx desliga em Baixa", () => {
    const { host, unmount } = mount(<MenuSystems />);
    expect(host.textContent).toContain("Qualidade gráfica");
    expect(host.textContent).not.toContain("Reduzir efeitos");

    const btnMedia = Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Média",
    );
    const btnBaixa = Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Baixa",
    );
    expect(btnMedia).toBeTruthy();
    expect(btnBaixa).toBeTruthy();

    act(() => {
      btnMedia!.click();
    });
    expect(useUI.getState().progress.graphics).toBe("media");
    expect(useUI.getState().progress.reduced).toBe(false);

    act(() => {
      btnBaixa!.click();
    });
    expect(useUI.getState().progress.graphics).toBe("baixa");
    expect(useUI.getState().progress.reduced).toBe(true);
    unmount();

    const pfxLow = mount(<PostFx quality="baixa" />);
    expect(pfxLow.host.innerHTML).toBe("");
    pfxLow.unmount();
  });
});
