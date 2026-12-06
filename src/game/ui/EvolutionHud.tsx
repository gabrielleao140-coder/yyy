import { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Coins,
  Footprints,
  Hand,
  Kanban,
  ShieldCheck,
  TriangleAlert,
  Zap,
} from "lucide-react";
import { PLAYER_COLORS } from "../colors";
import { useUI } from "../store";
import { EPI_LEVELS } from "../epi";
import { PRODUCT_LABEL, PRODUCTS } from "../sim/items";
import type { KanbanOrderCard, KanbanOrderColumn } from "../sim/hints";

function fmtTime(s: number) {
  const m = Math.floor(s / 60);
  const ss = Math.floor(s % 60);
  return `${m}:${ss.toString().padStart(2, "0")}`;
}

const KANBAN_COLUMNS: { id: KanbanOrderColumn; label: string; accent: string }[] = [
  { id: "a_fazer", label: "A fazer", accent: "border-muted-foreground/40" },
  { id: "em_producao", label: "Em produção", accent: "border-primary/60" },
  { id: "embalado", label: "Embalado", accent: "border-success/60" },
];

function KanbanCard({ card }: { card: KanbanOrderCard }) {
  const frac = Math.max(0, Math.min(1, card.timeLeft / Math.max(1, card.total)));
  const urgent = frac < 0.25;
  const dockBg = card.color === "azul" ? "bg-dock-azul" : "bg-dock-laranja";
  return (
    <div
      className={`rounded border border-border/80 bg-background/90 p-1.5 text-[11px] leading-tight ${card.vip ? "ring-1 ring-vip" : ""} ${urgent ? "animate-danger" : ""}`}
    >
      <div className="flex items-center justify-between gap-1">
        <span
          className={`rounded px-1 py-0.5 font-display text-[10px] font-extrabold uppercase tracking-wide text-primary-foreground ${dockBg}`}
        >
          {card.color}
        </span>
        {card.vip && (
          <span className="flex items-center gap-0.5 rounded bg-vip px-1 py-0.5 font-display text-[10px] font-black text-primary-foreground">
            <Zap className="h-2.5 w-2.5" /> VIP
          </span>
        )}
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-1">
        <span className="truncate font-display text-sm font-black uppercase">
          {PRODUCT_LABEL[card.product]}
        </span>
        <span
          className={`tabular text-[11px] font-bold ${urgent ? "text-destructive" : "text-muted-foreground"}`}
        >
          {fmtTime(card.timeLeft)}
        </span>
      </div>
      <div className="mt-1 h-1 overflow-hidden rounded bg-secondary">
        <div
          className={`h-full transition-[width] duration-100 ${urgent ? "bg-destructive" : frac < 0.5 ? "bg-accent" : "bg-success"}`}
          style={{ width: `${frac * 100}%` }}
        />
      </div>
    </div>
  );
}

export function KanbanBoardHud() {
  const kb = useUI((s) => s.hud.kanbanBoard);
  const splitActive = useUI((s) => Boolean(s.hud.logistics?.splitActive));
  const trainingMode = useUI((s) => s.trainingMode || Boolean(s.hud.tutorial));
  const open = useUI((s) => s.kanbanOpen);
  const toggleKanban = useUI((s) => s.toggleKanban);
  if (!kb || splitActive || trainingMode) return null;

  const atWipLimit = kb.level >= 2 && kb.wip >= kb.wipLimit;

  return (
    <div
      className={`plate absolute left-3 top-3 rounded-md px-2.5 py-1.5 text-xs ${
        open
          ? "w-[min(36rem,calc(100vw-8.5rem))] sm:w-[min(36rem,calc(100vw-13rem))]"
          : "max-w-[calc(100vw-8.5rem)] sm:max-w-[calc(100vw-13rem)]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="flex items-center gap-1 font-display text-sm font-black uppercase tracking-wide text-primary">
            <Kanban className="h-3.5 w-3.5" /> Kanban
          </span>
          <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-bold uppercase text-muted-foreground">
            Nv.{kb.level}
          </span>
          {kb.level >= 2 && (
            <span
              className={`tabular rounded px-1.5 py-0.5 text-[11px] font-extrabold ${
                atWipLimit
                  ? "bg-destructive/20 text-destructive ring-1 ring-destructive/60"
                  : "bg-secondary text-foreground"
              }`}
            >
              WIP {kb.wip}/{kb.wipLimit}
              {atWipLimit ? " · Limite" : ""}
            </span>
          )}
          {kb.level >= 3 && kb.starving && (
            <span className="flex items-center gap-0.5 rounded bg-destructive/20 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-destructive">
              <TriangleAlert className="h-3 w-3" /> Falta
            </span>
          )}
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? "Recolher Kanban" : "Expandir Kanban"}
          className="pointer-events-auto flex items-center gap-0.5 rounded bg-secondary/80 px-1.5 py-0.5 text-[11px] font-semibold text-foreground hover:bg-secondary"
          onClick={toggleKanban}
        >
          {open ? (
            <>
              <span>Recolher</span>
              <ChevronUp className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              <span>Quadro</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </div>

      {open && (
        <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {KANBAN_COLUMNS.map((col) => {
            const colCards = kb.cards.filter((c) => c.column === col.id);
            return (
              <div
                key={col.id}
                className={`flex min-h-16 flex-col gap-1 rounded border-t-2 bg-background/55 p-1.5 ${col.accent}`}
              >
                <div className="flex items-center justify-between gap-1 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
                  <span className="truncate">{col.label}</span>
                  <span className="tabular rounded bg-secondary px-1 text-foreground">
                    {colCards.length}
                  </span>
                </div>
                {colCards.length === 0 ? (
                  <div className="py-2 text-center text-[10px] text-muted-foreground/70">—</div>
                ) : (
                  <div className="flex flex-col gap-1">
                    {colCards.map((card) => (
                      <KanbanCard key={card.id} card={card} />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <div className="flex min-h-16 flex-col gap-1 rounded border-t-2 border-cyan-400/60 bg-background/55 p-1.5">
            <div className="flex items-center justify-between gap-1 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
              <span className="truncate">Entregue</span>
              <span className="tabular rounded bg-success/20 px-1 font-bold text-success">
                {kb.deliveredTotal}
              </span>
            </div>
            {kb.deliveredTotal === 0 ? (
              <div className="py-2 text-center text-[10px] text-muted-foreground/70">
                0 entregas
              </div>
            ) : (
              <div className="flex flex-col gap-0.5 text-[11px]">
                {PRODUCTS.filter((p) => kb.deliveredByProduct[p] > 0).map((p) => (
                  <div
                    key={p}
                    className="flex items-center justify-between gap-1 rounded bg-background/80 px-1.5 py-0.5"
                  >
                    <span className="truncate font-semibold">{PRODUCT_LABEL[p]}</span>
                    <span className="tabular font-bold text-success">
                      {kb.deliveredByProduct[p]}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function EvolutionHud() {
  const e = useUI((s) => s.hud.evolution);
  const splitActive = useUI((s) => Boolean(s.hud.logistics?.splitActive));
  const trainingMode = useUI((s) => s.trainingMode || Boolean(s.hud.tutorial));
  const [open, setOpen] = useState(false);
  if (splitActive || trainingMode) return null;
  if (!e) return <KanbanBoardHud />;
  const [contract, ...rest] = e.missions;
  return (
    <>
      <KanbanBoardHud />
      <div className="absolute bottom-12 left-3 w-44 rounded-md bg-background/85 px-2 py-1.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 font-display text-base font-bold text-primary">
            <Coins className="h-3.5 w-3.5" /> {e.coins}
          </span>
          <button
            aria-label={open ? "Recolher missões" : "Ver missões"}
            className="pointer-events-auto rounded p-0.5 text-muted-foreground hover:text-foreground"
            onClick={() => setOpen(!open)}
          >
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </button>
        </div>
        {contract && (
          <div className="flex items-center justify-between gap-2 text-foreground">
            <span>Contrato</span>
            <span className="tabular font-bold">
              {contract.current}/{contract.target}
            </span>
          </div>
        )}
        <div className="mt-0.5 flex gap-2">
          {rest.map((m) => (
            <span
              key={m.id}
              title={m.name}
              className={`font-bold ${m.failed ? "text-destructive" : m.complete ? "text-success" : "text-muted-foreground"}`}
            >
              {m.id === rest[0]?.id ? "Efic." : "Seg."} {m.failed ? "✗" : "✓"}
            </span>
          ))}
        </div>
        {open && (
          <div className="mt-1 space-y-0.5 border-t border-border pt-1 text-muted-foreground">
            {e.missions.map((m) => (
              <div key={m.id} className="flex justify-between gap-2">
                <span className="truncate">{m.name}</span>
                <span>{m.failed ? "✗" : m.complete ? "✓" : `${m.current}/${m.target}`}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="absolute bottom-12 right-3 grid max-w-[46%] grid-cols-2 gap-1 text-xs sm:flex sm:flex-wrap">
        {e.workers.map((w, i) => (
          <div key={i} className="rounded-md bg-background/85 px-2 py-1">
            <div className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full" style={{ background: PLAYER_COLORS[i] }} />
              <strong
                className="max-w-20 truncate font-display text-sm"
                style={{ color: PLAYER_COLORS[i] }}
              >
                {w.name}
              </strong>
            </div>
            <div className="flex gap-1.5">
              {(
                [
                  ["luvas", Hand],
                  ["mascara", ShieldCheck],
                  ["botas", Footprints],
                ] as const
              ).map(([slot, Icon]) => (
                <span
                  key={slot}
                  title={`${slot}: ${EPI_LEVELS[w.equipment[slot]]}`}
                  className={`flex items-center ${w.equipment[slot] ? "text-success" : "text-destructive"}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {w.equipment[slot] || ""}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
