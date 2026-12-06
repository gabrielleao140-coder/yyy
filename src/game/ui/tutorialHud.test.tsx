import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { createGame } from "../sim/game";
import { LEVEL_1 } from "../sim/level1";
import { enableTraining, tutorialSummary } from "../sim/tutorial";
import { EMPTY_HUD, useUI } from "../store";
import { Hud } from "./Hud";
import { HowTo } from "./HowTo";
import { LogisticsHowTo } from "./LogisticsHowTo";
import { MenuSystems } from "./MenuSystems";
import { TutorialHud } from "./TutorialHud";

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
  useUI.setState({
    hud: EMPTY_HUD,
    trainingMode: false,
    trainedLevels: [false, false],
    players: 1,
    screen: "menu",
  });
});

describe("HUD de treino, seleção de fases e referência rápida", () => {
  it("renderiza checklist/botão pular, botão Começar fase ao concluir e oculta pontos/timer", () => {
    const g = createGame(LEVEL_1, 1, 1);
    enableTraining(g, 0);
    const summaryActive = tutorialSummary(g)!;

    useUI.setState({
      trainingMode: true,
      hud: { ...EMPTY_HUD, phase: "playing", timeLeft: 299, score: 150, tutorial: summaryActive },
    });
    const hudHtml = renderHtml(<Hud />);
    expect(hudHtml).toContain("Treino 1");
    expect(hudHtml).toContain("Pular treino");
    expect(hudHtml).not.toContain("Pontos");
    expect(hudHtml).not.toContain("Turno");

    const stepHtml = renderHtml(<TutorialHud />);
    expect(stepHtml).toContain("Mover e pegar na esteira");

    useUI.setState({
      hud: {
        ...EMPTY_HUD,
        tutorial: { ...summaryActive, done: true, skipped: false },
      },
    });
    const completedHtml = renderHtml(<TutorialHud />);
    expect(completedHtml).toContain("Treino concluído!");
    expect(completedHtml).toContain("Começar fase");

    const menuHtml = renderHtml(<MenuSystems />);
    expect(menuHtml).toContain("Treino");

    const howToHtml = renderHtml(<HowTo />);
    expect(howToHtml).toContain("Referência rápida");

    const logisticsHowToHtml = renderHtml(<LogisticsHowTo level={1} />);
    expect(logisticsHowToHtml).toContain("Armazenagem e entrega");
    expect(logisticsHowToHtml).toContain("Terminal de Distribuição");

    useUI.getState().startTraining(0);
    expect(useUI.getState().trainingMode).toBe(true);
    useUI.getState().bankCoins(100);
    expect(useUI.getState().progress.coins).toBe(0);
  });

  it("exibe Quadro Kanban no HUD da Fase 1 só no nível >= 1, permite recolher e destaca WIP/falta", () => {
    // Nível 0 (kanbanBoard undefined): mostra cards comuns, sem quadro Kanban
    useUI.setState({
      trainingMode: false,
      kanbanOpen: true,
      hud: {
        ...EMPTY_HUD,
        phase: "playing",
        timeLeft: 120,
        score: 80,
        orders: [{ id: 1, product: "radio", color: "azul", timeLeft: 45, total: 80, vip: false }],
      },
    });
    const lv0Html = renderHtml(<Hud />);
    expect(lv0Html).not.toContain("Kanban");
    expect(lv0Html).toContain("Doca azul");

    // Nível 1 com 4 colunas e cartões
    useUI.setState({
      kanbanOpen: true,
      hud: {
        ...EMPTY_HUD,
        phase: "playing",
        timeLeft: 120,
        score: 80,
        orders: [{ id: 1, product: "radio", color: "azul", timeLeft: 45, total: 80, vip: true }],
        kanbanBoard: {
          level: 1,
          wip: 2,
          wipLimit: 6,
          paused: false,
          starving: false,
          needed: "chapa",
          cards: [
            {
              id: 1,
              product: "radio",
              color: "azul",
              timeLeft: 45,
              total: 80,
              vip: true,
              column: "em_producao",
            },
          ],
          deliveredTotal: 3,
          deliveredByProduct: { radio: 2, lanterna: 1, controle: 0 },
        },
      },
    });
    const lv1OpenHtml = renderHtml(<Hud />);
    expect(lv1OpenHtml).toContain("Kanban");
    expect(lv1OpenHtml).toContain("Nv.1");
    expect(lv1OpenHtml).toContain("A fazer");
    expect(lv1OpenHtml).toContain("Em produção");
    expect(lv1OpenHtml).toContain("Embalado");
    expect(lv1OpenHtml).toContain("Entregue");
    expect(lv1OpenHtml).toContain("VIP");
    expect(lv1OpenHtml).toContain("Rádio");
    expect(lv1OpenHtml).not.toContain("WIP 2/6");
    expect(lv1OpenHtml).not.toContain("Doca azul");

    // Ao recolher o quadro Kanban, oculta as colunas e mostra OrdersHud logo abaixo
    useUI.getState().toggleKanban();
    const lv1CollapsedHtml = renderHtml(<Hud />);
    expect(lv1CollapsedHtml).toContain("Kanban");
    expect(lv1CollapsedHtml).not.toContain("Em produção");
    expect(lv1CollapsedHtml).toContain("Doca azul");

    // Nível 2 (WIP 5/6 -> 6/6) e Nível 3 (Falta)
    useUI.setState({
      kanbanOpen: true,
      hud: {
        ...useUI.getState().hud,
        kanbanBoard: {
          ...useUI.getState().hud.kanbanBoard!,
          level: 2,
          wip: 5,
          wipLimit: 6,
          paused: false,
        },
      },
    });
    expect(renderHtml(<Hud />)).toContain("WIP 5/6");

    useUI.setState({
      hud: {
        ...useUI.getState().hud,
        kanbanBoard: {
          ...useUI.getState().hud.kanbanBoard!,
          level: 3,
          wip: 6,
          wipLimit: 6,
          paused: true,
          starving: true,
        },
      },
    });
    const lv3LimitHtml = renderHtml(<Hud />);
    expect(lv3LimitHtml).toContain("WIP 6/6");
    expect(lv3LimitHtml).toContain("Limite");
    expect(lv3LimitHtml).toContain("Falta");

    // 2 linhas sobre o Kanban no HowTo e no tutorial
    const howToHtml = renderHtml(<HowTo />);
    expect(howToHtml).toContain("Quadro Kanban");
    expect(howToHtml).toContain("limite 6");

    const g = createGame(LEVEL_1, 1, 1);
    enableTraining(g, 0);
    const stepText = tutorialSummary(g)!.steps[0]!.text;
    expect(stepText).toContain("Com Kanban");
    expect(stepText).toContain("limite de WIP (6)");
  });
});
