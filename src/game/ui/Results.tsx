import { EvolutionResults } from "./EvolutionResults";
import { Star } from "lucide-react";
import { formatStars } from "../progress";
import { difficultySummary } from "../sim/difficulty";
import { penaltiesFor } from "../sim/scoring";
import { useUI } from "../store";

export function Results() {
  const r = useUI((s) => s.results);
  const start = useUI((s) => s.start);
  const toMenu = useUI((s) => s.toMenu);
  const testMode = useUI((s) => s.testMode);
  const selectedLevel = useUI((s) => s.selectedLevel);
  const players = useUI((s) => s.players);
  const bestStars = useUI((s) => s.progress.bestStars);
  if (!r) return null;
  const playerCount = r.evolution?.workers.length ?? players;
  const diff = difficultySummary(playerCount);
  const penalties = penaltiesFor(playerCount);
  const levelIndex = r.evolution ? r.evolution.level - 1 : selectedLevel;
  const best = bestStars[levelIndex] ?? 0;
  const rows: [string, string | number][] = [
    ["Pedidos entregues", r.stats.delivered],
    ["Maior combo", r.stats.maxCombo],
    [`Pedidos perdidos (−${penalties.expired})`, r.stats.expired],
    [`Entregas erradas (−${penalties.wrong})`, r.stats.wrong],
    [`Desperdício (−${penalties.waste})`, r.stats.wasted],
  ];
  return (
    <div className="absolute inset-0 overflow-y-auto flex items-start justify-center bg-background/75 p-4 backdrop-blur-sm">
      <div className="plate w-full max-w-md overflow-hidden rounded-lg">
        <div className="hazard-stripes h-2" />
        <div className="p-6 text-center">
          <div className="text-xs font-bold uppercase tracking-[0.3em] text-muted-foreground">
            {r.levelName}
          </div>
          <div className="font-display text-4xl font-black uppercase">
            Turno Caótico · Relatório
          </div>
          <div
            className={`mx-auto mt-2 w-fit rounded border px-3 py-1 text-xs ${
              diff.playerCount === 1
                ? "border-success/50 bg-success/10"
                : diff.playerCount >= 3
                  ? "border-accent/60 bg-accent/10"
                  : "border-border bg-background/60"
            }`}
          >
            <div className="font-display text-sm font-black uppercase tracking-wide text-primary">
              {diff.badge} · {diff.playerCount} {diff.playerCount === 1 ? "jogador" : "jogadores"}
            </div>
            <div className="tabular text-[11px] font-semibold text-muted-foreground">
              Metas {diff.starScaleText} · Máx {diff.maxOrders} ped. · Prazo {diff.orderTime}s ·
              Prensa {diff.pressOvertime}s · Pen. {diff.penaltyText}
            </div>
          </div>
          {testMode && (
            <div
              role="status"
              className="mx-auto mt-2 w-fit rounded border border-primary/60 bg-primary/15 px-2 py-1 text-xs font-bold text-primary"
            >
              Modo teste: progresso não salvo
            </div>
          )}
          <div className="mt-4 flex justify-center gap-3">
            {[0, 1, 2].map((i) => (
              <Star
                key={i}
                className={`h-14 w-14 animate-star ${i < r.stars ? "fill-primary text-primary" : "text-steel-light"}`}
                style={{ animationDelay: `${0.2 + i * 0.25}s` }}
              />
            ))}
          </div>
          <div className="tabular mt-3 text-5xl font-bold text-primary">{r.score}</div>
          <div className="mt-1 flex justify-center gap-3 text-xs text-muted-foreground">
            {r.thresholds.map((t, i) => (
              <span key={i}>
                {"★".repeat(i + 1)} {t}
              </span>
            ))}
          </div>
          <div className="mt-1.5 text-xs font-semibold text-primary">
            Melhor: {formatStars(best)}
          </div>
          <div className="mt-5 divide-y divide-border rounded-md bg-background/60 text-left text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="flex justify-between px-3 py-1.5">
                <span className="text-muted-foreground">{k}</span>
                <span className="tabular font-bold">{v}</span>
              </div>
            ))}
          </div>
          {r.evolution && <EvolutionResults result={r.evolution} />}
          <div className="mt-6 flex gap-2">
            <button className="btn-steel flex-1" onClick={toMenu}>
              Menu
            </button>
            <button className="btn-industrial flex-1" onClick={start}>
              Jogar de novo
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
