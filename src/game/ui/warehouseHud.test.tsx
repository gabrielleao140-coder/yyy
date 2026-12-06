import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  decodeMessage,
  encodeMessage,
  type FastSnapshotMsg,
  type SlowSnapshotMsg,
} from "../netcode";
import type { WarehouseStockSummary } from "../sim/logistics";
import { EMPTY_HUD, useUI } from "../store";
import { LogisticsHowTo } from "./LogisticsHowTo";
import { LogisticsHud } from "./LogisticsHud";
import { SplitWarehouseHud } from "./SplitWarehouseHud";

const SAMPLE_STOCK: WarehouseStockSummary = {
  lanterna: { product: "lanterna", bloco: 2, portaPaletes: 1, embarque: 1, total: 4 },
  radio: { product: "radio", bloco: 1, portaPaletes: 1, embarque: 0, total: 2 },
  controle: { product: "controle", bloco: 0, portaPaletes: 2, embarque: 0, total: 2 },
};

function renderHtml(element: ReactElement): string {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(element);
  });
  const html = host.innerHTML;
  act(() => {
    root.unmount();
  });
  host.remove();
  return html;
}

afterEach(() => {
  useUI.setState({ hud: EMPTY_HUD, players: 1, splitScreen: true });
});

describe("HUD e netcode da Fase 2 (1 e 2 jogadores)", () => {
  it("renderiza LogisticsHud para 1 jogador com estoque real, onda, fornecedor, terminal e modais", () => {
    useUI.setState({
      players: 1,
      hud: {
        ...EMPTY_HUD,
        phase: "playing",
        timeLeft: 185,
        score: 420,
        logistics: {
          mode: "warehouse",
          stored: 8,
          expedited: 3,
          distributed: 0,
          firstPerson: false,
          pointerLocked: false,
          forkHeight: 1.2,
          vehicleSpeed: 2.5,
          carriedProduct: "radio",
          jackProduct: null,
          aligned: true,
          nearTerminal: true,
          stamina: 0.65,
          sprinting: true,
          terminalUsers: [false],
          stockSummary: SAMPLE_STOCK,
          splitActive: false,
          playerHuds: [],
          minimap: null,
          wave: 2,
          waveName: "Pico",
          waveBannerT: 3.5,
          expeditionCombo: 3,
          coopActive: false,
          coopCount: 1,
          supplierTruck: {
            active: true,
            wave: 2,
            timeLeft: 28,
            totalTime: 48,
            totalPallets: 4,
            unloaded: 2,
            nextArriveIn: 0,
          },
          warehouseOrders: [
            {
              id: 1,
              product: "lanterna",
              quantity: 2,
              fulfilled: 1,
              timeLeft: 18,
              total: 42,
              vip: true,
              wave: 2,
              value: 42,
            },
          ],
          flashObjective: {
            id: 2,
            kind: "ship_product",
            title: "Expedir 3 Rádios (◆) em 60 s",
            product: "radio",
            current: 1,
            target: 3,
            timeLeft: 32,
            total: 60,
            bonusScore: 60,
            bonusCoins: 20,
          },
          selectedModal: "aeroviario",
          activeShipments: [
            {
              id: 7,
              modal: "ferroviario",
              product: "radio",
              quantity: 2,
              totalValue: 56,
              tripCost: 14,
              stagedBonusCoins: 0,
              timeLeft: 14,
              totalTime: 22,
              delayed: false,
              delayExtra: 0,
              minDeadline: 22,
            },
          ],
        },
      },
    });

    const closedHtml = renderHtml(<LogisticsHud />);
    expect(closedHtml).toContain("Onda 2/3");
    expect(closedHtml).toContain("Pico");
    expect(closedHtml).toContain("Fornecedor:");
    expect(closedHtml).toContain("2/4");
    expect(closedHtml).toContain("Expedição 3");
    expect(closedHtml).toContain("Lanterna");
    expect(closedHtml).toContain("VIP");
    expect(closedHtml).toContain("1/2");
    expect(closedHtml).toContain("Relâmpago");
    expect(closedHtml).toContain("1/3");
    expect(closedHtml).toContain("Terminal de Distribuição");
    expect(closedHtml).toContain("14s");
    expect(closedHtml).toContain("Correndo");
    expect(closedHtml).toContain("65%");

    // Com o Terminal aberto para o jogador local, exibe estoque por setor e os 4 modais com custos reais
    useUI.setState((s) => ({
      hud: {
        ...s.hud,
        logistics: s.hud.logistics ? { ...s.hud.logistics, terminalUsers: [true] } : undefined,
      },
    }));
    const openHtml = renderHtml(<LogisticsHud />);
    expect(openHtml).toContain("Terminal de Distribuição");
    expect(openHtml).toContain("Rodoviário");
    expect(openHtml).toContain("Ferroviário");
    expect(openHtml).toContain("Aeroviário");
    expect(openHtml).toContain("Marítimo");
    expect(openHtml).toContain("10c");
    expect(openHtml).toContain("14c");
    expect(openHtml).toContain("26c");
    expect(openHtml).toContain("8c");
    expect(openHtml).toContain("Bloco");
    expect(openHtml).toContain("Embarque");
  });

  it("renderiza SplitWarehouseHud para 2 jogadores com terminal no quadrante do operador e guia atualizado", () => {
    useUI.setState({
      players: 2,
      splitScreen: true,
      hud: {
        ...EMPTY_HUD,
        phase: "playing",
        timeLeft: 92,
        score: 760,
        logistics: {
          mode: "warehouse",
          stored: 8,
          expedited: 5,
          distributed: 0,
          firstPerson: false,
          pointerLocked: false,
          forkHeight: null,
          vehicleSpeed: null,
          carriedProduct: null,
          jackProduct: null,
          aligned: false,
          nearTerminal: false,
          stamina: 0.2,
          sprinting: false,
          terminalUsers: [true, false],
          stockSummary: SAMPLE_STOCK,
          splitActive: true,
          playerHuds: [
            {
              id: 0,
              firstPerson: false,
              forkHeight: null,
              vehicleSpeed: null,
              inForklift: false,
              forkliftCabin: false,
              carriedProduct: null,
              jackProduct: null,
              aligned: false,
              nearTerminal: true,
              terminalOpen: true,
              stamina: 0.2,
              sprinting: false,
            },
            {
              id: 1,
              firstPerson: false,
              forkHeight: null,
              vehicleSpeed: null,
              inForklift: false,
              forkliftCabin: false,
              carriedProduct: "lanterna",
              jackProduct: "lanterna",
              aligned: false,
              nearTerminal: false,
              terminalOpen: false,
              stamina: 0.8,
              sprinting: true,
            },
          ],
          minimap: null,
          wave: 3,
          waveName: "Black Friday",
          waveBannerT: 2.0,
          expeditionCombo: 2,
          coopActive: true,
          coopCount: 2,
          supplierTruck: {
            active: true,
            wave: 3,
            timeLeft: 19,
            totalTime: 42,
            totalPallets: 5,
            unloaded: 3,
            nextArriveIn: 0,
          },
          warehouseOrders: [
            {
              id: 5,
              product: "controle",
              quantity: 2,
              fulfilled: 0,
              timeLeft: 25,
              total: 35,
              vip: false,
              wave: 3,
              value: 52,
            },
          ],
          flashObjective: null,
          selectedModal: "ferroviario",
        },
      },
    });

    const html = renderHtml(<SplitWarehouseHud />);
    expect(html).toContain("Onda 3/3");
    expect(html).toContain("Black Friday");
    expect(html).toContain("N2 2");
    expect(html).toContain("3/5");
    expect(html).toContain("Controle");
    expect(html).toContain("Lanterna");
    expect(html).toContain("Terminal de Distribuição");
    expect(html).toContain("Ferroviário");
    expect(html).toContain("52c");
    expect(html).toContain("Recuperando");
    expect(html).toContain("20%");
    expect(html).toContain("Correndo");
    expect(html).toContain("80%");
    expect(html).not.toContain("Z-X-T-G");

    // Com inForklift ativo, exibe a dica de olhar livre e centralizar de cada jogador
    useUI.setState((s) => ({
      hud: {
        ...s.hud,
        logistics: s.hud.logistics
          ? {
              ...s.hud.logistics,
              playerHuds: s.hud.logistics.playerHuds.map((ph) => ({
                ...ph,
                inForklift: true,
                forkHeight: 0.4,
                vehicleSpeed: 1.5,
              })),
            }
          : undefined,
      },
    }));
    const forkSplitHtml = renderHtml(<SplitWarehouseHud />);
    expect(forkSplitHtml).toContain("Z-X-T-G");
    expect(forkSplitHtml).toContain("V centro");
    expect(forkSplitHtml).toContain(", . I M");
    expect(forkSplitHtml).toContain("N centro");

    const howTo = renderHtml(<LogisticsHowTo level={1} />);
    expect(howTo).toContain("Terminal de Distribuição");
    expect(howTo).toContain("Cooperação no Nível 2");
    expect(howTo).toContain("Correr a Pé e Fôlego");
    expect(howTo).toContain("±120°");
  });

  it("oculta mira de 1ª pessoa e alternador de cabine na paleteira, mantendo-o só na empilhadeira", () => {
    useUI.setState({
      players: 1,
      forkliftCabin: true,
      hud: {
        ...EMPTY_HUD,
        phase: "playing",
        timeLeft: 140,
        score: 200,
        logistics: {
          mode: "warehouse",
          stored: 1,
          expedited: 0,
          distributed: 0,
          firstPerson: false,
          pointerLocked: false,
          forkHeight: null,
          vehicleSpeed: null,
          carriedProduct: "lanterna",
          jackProduct: "lanterna",
          aligned: false,
          nearTerminal: false,
          stamina: 1,
          sprinting: false,
          terminalUsers: [false],
          stockSummary: SAMPLE_STOCK,
          splitActive: false,
          playerHuds: [],
          minimap: null,
          wave: 1,
          waveName: "Aquecimento",
          waveBannerT: 0,
          expeditionCombo: 0,
          coopActive: false,
          coopCount: 0,
          supplierTruck: null,
          warehouseOrders: [],
          flashObjective: null,
        },
      },
    });

    const jackHtml = renderHtml(<LogisticsHud />);
    expect(jackHtml).toContain("Paleteira Lanterna");
    expect(jackHtml).not.toContain("Cabine");
    expect(jackHtml).not.toContain("3ª pessoa");
    expect(jackHtml).not.toContain("Câmera livre");
    expect(jackHtml).not.toContain("top-1/2 h-2 w-2");

    // Na empilhadeira o alternador de cabine continua visível
    useUI.setState((s) => ({
      hud: {
        ...s.hud,
        logistics: s.hud.logistics
          ? {
              ...s.hud.logistics,
              firstPerson: true,
              forkHeight: 0.4,
              vehicleSpeed: 1.5,
              jackProduct: null,
            }
          : undefined,
      },
    }));
    const forkHtml = renderHtml(<LogisticsHud />);
    expect(forkHtml).toContain("Cabine");
    expect(forkHtml).toContain("Câmera livre");
    expect(forkHtml).toContain("V centraliza");
    expect(forkHtml).toContain("top-1/2 h-2 w-2");
  });

  it("sincroniza campos dinâmicos e terminal da Fase 2 via mensagens compactas de netcode", () => {
    const fast: FastSnapshotMsg = {
      t: "f",
      q: 10,
      tm: 112.4,
      ack: 4,
      p: [[0, 12, 10, 0, 0, 0, 0, 0, 0, 0]],
      lg: {
        f: [19, 18, 0, 0, 0.2, -1, -1],
        j: [[12, 18, 0, -1, -1]],
        w: [[0, 0, 0, -1, -1, 75, 1]],
        aa: [
          [14.2, 16.5, 1.57, 0, 1],
          [10.5, 8.2, 0, 0, 1],
          [26.0, 5.0, 0, 1, 0],
        ],
      },
    };
    const slow: SlowSnapshotMsg = {
      t: "s",
      q: 5,
      sc: 510,
      cb: 2,
      lg: {
        wv: 2,
        wb: 3.1,
        ec: 2,
        mc: 2,
        cc: 1,
        ca: true,
        rmCg: [3, 4],
        stTruck: {
          id: 2,
          active: true,
          wave: 2,
          timeLeft: 30,
          totalTime: 48,
          totalPallets: 4,
          unloaded: 1,
          cargoIds: [11, 12, 13, 14],
          nextArriveIn: 0,
        },
        wo: [
          {
            id: 2,
            product: "radio",
            quantity: 2,
            fulfilled: 1,
            timeLeft: 28,
            total: 42,
            vip: true,
            wave: 2,
          },
        ],
        fl: {
          id: 1,
          kind: "ship_product",
          title: "Expedir 3 Rádios (◆) em 60 s",
          product: "radio",
          current: 1,
          target: 3,
          timeLeft: 44,
          total: 60,
          bonusScore: 60,
          bonusCoins: 20,
        },
        sm: "aeroviario",
        tu: [true, false],
        sh: [
          {
            id: 4,
            modal: "aeroviario",
            product: "radio",
            quantity: 1,
            owner: 0,
            totalValue: 42,
            tripCost: 26,
            stagedBonusCoins: 2,
            timeLeft: 5.5,
            totalTime: 6,
            delayed: false,
            delayExtra: 0,
            minDeadline: 12,
            fromX: 37.5,
            fromZ: 23.5,
            toX: 54,
            toZ: 6,
          },
        ],
        mst: { onTime: 2, delayed: 1, netCoins: 34, penalties: 1 },
      },
    };
    expect(decodeMessage(encodeMessage(fast))).toEqual(fast);
    expect(decodeMessage(encodeMessage(slow))).toEqual(slow);
  });
});
