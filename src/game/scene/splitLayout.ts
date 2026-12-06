// Cálculos puros de divisão de tela para 2 a 4 jogadores locais na fase 2.
import type { LevelMode } from "../sim/types";

export interface SplitViewport {
  player: number;
  /** Coordenada horizontal esquerda em px (WebGL e CSS). */
  x: number;
  /** Topo em px no espaço CSS (origem no topo esquerdo). */
  y: number;
  /** Base em px no espaço WebGL (origem na base esquerda). */
  glY: number;
  w: number;
  h: number;
  aspect: number;
  leftPct: number;
  topPct: number;
  wPct: number;
  hPct: number;
}

export interface SplitLayout {
  cols: number;
  rows: number;
  viewports: SplitViewport[];
  /** Quarto quadrante livre quando há 3 jogadores (placar/mapa). */
  extraQuad: Omit<SplitViewport, "player"> | null;
}

export function isSplitScreenActive(
  mode: LevelMode | undefined,
  playerCount: number,
  onlineRole: "host" | "guest" | null,
  splitPref: boolean,
): boolean {
  return mode === "warehouse" && playerCount >= 2 && onlineRole === null && splitPref;
}

function makeQuad(
  x: number,
  y: number,
  w: number,
  h: number,
  totalW: number,
  totalH: number,
): Omit<SplitViewport, "player"> {
  const safeW = Math.max(1, totalW);
  const safeH = Math.max(1, totalH);
  return {
    x,
    y,
    glY: totalH - (y + h),
    w,
    h,
    aspect: w / Math.max(1, h),
    leftPct: (x / safeW) * 100,
    topPct: (y / safeH) * 100,
    wPct: (w / safeW) * 100,
    hPct: (h / safeH) * 100,
  };
}

export function computeSplitLayout(
  playerCount: number,
  width: number,
  height: number,
): SplitLayout {
  const count = Math.max(2, Math.min(4, Math.floor(playerCount)));
  const totalW = Math.max(2, Math.floor(width));
  const totalH = Math.max(2, Math.floor(height));
  const w0 = Math.floor(totalW / 2);
  const w1 = totalW - w0;

  if (count === 2) {
    return {
      cols: 2,
      rows: 1,
      viewports: [
        { player: 0, ...makeQuad(0, 0, w0, totalH, totalW, totalH) },
        { player: 1, ...makeQuad(w0, 0, w1, totalH, totalW, totalH) },
      ],
      extraQuad: null,
    };
  }

  const h0 = Math.floor(totalH / 2);
  const h1 = totalH - h0;
  const viewports: SplitViewport[] = [
    { player: 0, ...makeQuad(0, 0, w0, h0, totalW, totalH) },
    { player: 1, ...makeQuad(w0, 0, w1, h0, totalW, totalH) },
    { player: 2, ...makeQuad(0, h0, w0, h1, totalW, totalH) },
  ];
  const fourth = makeQuad(w0, h0, w1, h1, totalW, totalH);
  if (count === 4) {
    viewports.push({ player: 3, ...fourth });
    return { cols: 2, rows: 2, viewports, extraQuad: null };
  }
  return { cols: 2, rows: 2, viewports, extraQuad: fourth };
}
