import { useState } from "react";
import { Boxes, Coins, GraduationCap, Lock, Warehouse, Wifi, Wrench, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LEVELS } from "../levels";
import { disconnectRoom, openRoom } from "../network";
import { formatStars } from "../progress";
import { GRAPHICS_ORDER, GRAPHICS_SPECS } from "../scene/runtime";
import { useUI } from "../store";

export function MenuSystems() {
  const ui = useUI();
  const [code, setCode] = useState("");
  const icons = [Boxes, Warehouse];
  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-2 font-display text-2xl font-bold text-primary">
          <Coins /> {ui.progress.coins} TurnoCoins
        </span>
        <Button variant="outline" onClick={() => useUI.setState({ screen: "workshop" })}>
          <Wrench /> Oficina Kaizen
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-muted-foreground">Seleção de fases</span>
        {ui.testMode && <TestBadge />}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto h-7 px-2 text-xs text-muted-foreground"
          aria-pressed={ui.testMode}
          onClick={() => ui.setTestMode(!ui.testMode)}
        >
          {ui.testMode ? "Desligar modo teste" : "Modo teste"}
        </Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {LEVELS.map((level, i) => {
          const Icon = icons[i] ?? Boxes;
          const locked = !ui.testMode && i + 1 > ui.progress.unlocked;
          const trained = ui.trainedLevels[i];
          return (
            <div
              key={level.id}
              className={`flex flex-col justify-between rounded-md border border-input bg-background/60 p-3 text-left transition ${
                ui.selectedLevel === i ? "ring-2 ring-primary" : ""
              } ${locked ? "opacity-60" : ""}`}
            >
              <button
                type="button"
                className="flex flex-col items-start text-left disabled:cursor-not-allowed"
                disabled={locked || ui.onlineRole === "guest"}
                onClick={() => useUI.setState({ selectedLevel: i })}
              >
                <span className="flex items-center gap-2 font-display text-xl font-bold">
                  <Icon className="h-5 w-5" /> Fase {i + 1} {locked && <Lock className="h-4 w-4" />}
                </span>
                <span className="font-semibold">{level.subtitle}</span>
                <span className="text-xs text-muted-foreground">
                  {locked
                    ? "Conclua a fase anterior"
                    : `${level.logistics?.coinMultiplier ?? 1}× coins · ${level.name}`}
                </span>
                <span className="mt-1 text-xs font-semibold text-primary">
                  Melhor: {formatStars(ui.progress.bestStars[i] ?? 0)}
                </span>
              </button>
              {!locked && (
                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/60 pt-2">
                  <span className="text-[11px] text-muted-foreground">
                    {trained ? "Treino concluído" : "Treino na 1ª vez"}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    disabled={Boolean(ui.onlineRole)}
                    onClick={() => ui.startTraining(i)}
                  >
                    <GraduationCap className="h-3.5 w-3.5" /> Treino
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {Array.from({ length: ui.players }, (_, i) => (
          <label key={i} className="text-sm font-semibold text-muted-foreground">
            {["Lumi", "Beni", "Lumi 2", "Beni 2"][i]} · Nome do jogador
            <input
              aria-label={`Nome do jogador ${i + 1}`}
              className="mt-1 w-full rounded-md border border-input bg-background/80 px-3 py-2 text-foreground"
              maxLength={12}
              value={ui.progress.names[i] ?? ""}
              disabled={Boolean(ui.onlineRole && (ui.onlineRole === "host" ? i === 1 : i === 0))}
              onChange={(e) => ui.setPlayerName(i, e.target.value)}
            />
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5" role="group" aria-label="Qualidade gráfica">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">Qualidade gráfica:</span>
            <div className="inline-flex rounded-md border border-input bg-background/60 p-0.5">
              {GRAPHICS_ORDER.map((profile) => {
                const selected = ui.progress.graphics === profile;
                return (
                  <button
                    key={profile}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => ui.setGraphics(profile)}
                    className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
                      selected
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {GRAPHICS_SPECS[profile].label}
                  </button>
                );
              })}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {GRAPHICS_SPECS[ui.progress.graphics].description}
          </p>
        </div>
        {ui.players >= 2 && ui.selectedLevel === 1 && !ui.onlineRole && (
          <label className="flex items-center gap-2 pt-1 text-sm font-semibold">
            <input
              type="checkbox"
              checked={ui.splitScreen}
              onChange={(e) => ui.setSplitScreen(e.target.checked)}
            />{" "}
            Tela dividida (Fase 2)
          </label>
        )}
      </div>
      <section className="border-t border-border pt-4">
        <h2 className="mb-3 flex items-center gap-2 font-display text-2xl font-bold">
          <Wifi /> Multiplayer Online · 2 jogadores
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            disabled={Boolean(ui.onlineRole)}
            onClick={() => void openRoom()}
          >
            Criar Sala
          </Button>
          <input
            aria-label="Código de sala"
            placeholder="Código de sala"
            maxLength={5}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            className="w-36 rounded-md border border-input bg-background/80 px-3 py-2 uppercase"
          />
          <Button
            variant="outline"
            disabled={code.length !== 5 || Boolean(ui.onlineRole)}
            onClick={() => void openRoom(code)}
          >
            Entrar na Sala
          </Button>
          {ui.onlineRole && (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Sair da sala"
              title="Sair da sala"
              onClick={disconnectRoom}
            >
              <X />
            </Button>
          )}
        </div>
        {ui.onlineCode && (
          <p className="mt-2 font-display text-xl font-bold text-primary">
            Código: {ui.onlineCode}
          </p>
        )}
        {ui.onlineStatus && (
          <p role="status" className="mt-2 text-sm text-muted-foreground">
            {ui.onlineStatus}
          </p>
        )}
      </section>
    </div>
  );
}
export function TestBadge() {
  return (
    <span className="rounded border border-primary/60 bg-primary/15 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-widest text-primary">
      MODO TESTE
    </span>
  );
}
