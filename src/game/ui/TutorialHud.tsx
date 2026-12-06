import { CheckCircle2, Circle, FastForward, Play, RotateCcw } from "lucide-react";
import { initAudio, play } from "../audio";
import { useUI } from "../store";

export function TutorialHud() {
  const tut = useUI((s) => s.hud.tutorial);
  const skipTraining = useUI((s) => s.skipTraining);
  const completeTrainingToPhase = useUI((s) => s.completeTrainingToPhase);
  const startTraining = useUI((s) => s.startTraining);
  if (!tut) return null;

  const activeStep = tut.steps[tut.stepIndex];

  if (tut.done) {
    return (
      <div className="pointer-events-auto absolute right-3 top-14 z-20 w-80 max-w-[calc(100vw-1.5rem)] rounded-lg border-2 border-primary bg-background/95 p-4 shadow-2xl">
        <div className="text-[10px] font-bold uppercase tracking-[0.25em] text-primary">
          {tut.title}
        </div>
        <div className="mt-1 flex items-center gap-2 font-display text-2xl font-black uppercase text-success">
          <CheckCircle2 className="h-6 w-6 shrink-0" />
          Treino concluído!
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">
          {tut.skipped
            ? "Você pulou o restante do treino. Pronto para o turno valendo?"
            : "Todos os passos foram praticados. Agora você já pode iniciar a fase."}
        </p>
        <div className="mt-3 flex flex-col gap-2">
          <button
            className="btn-industrial w-full justify-center py-2 text-base"
            onClick={() => {
              initAudio();
              play("click");
              completeTrainingToPhase();
            }}
          >
            <Play className="h-4 w-4 fill-current" /> Começar fase
          </button>
          <button
            className="btn-steel w-full justify-center py-1.5 text-xs"
            onClick={() => {
              play("click");
              startTraining(tut.levelIndex);
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" /> Repetir treino
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-auto absolute right-3 top-14 z-20 flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-2 rounded-lg border border-border bg-background/90 p-3 shadow-xl backdrop-blur-sm">
      <div className="flex items-center justify-between gap-2 border-b border-border pb-1.5">
        <span className="font-display text-sm font-black uppercase tracking-wide text-primary">
          {tut.title}
        </span>
        <span className="tabular rounded bg-secondary px-1.5 py-0.5 text-[11px] font-bold text-foreground">
          Passo {Math.min(tut.stepIndex + 1, tut.totalSteps)}/{tut.totalSteps}
        </span>
      </div>

      {activeStep && (
        <div className="rounded-md border border-primary/50 bg-primary/10 px-2.5 py-2">
          <div className="font-display text-sm font-black uppercase leading-tight text-foreground">
            {activeStep.title}
          </div>
          <p className="mt-1 whitespace-pre-line text-xs leading-snug text-muted-foreground">
            {activeStep.text}
          </p>
        </div>
      )}

      <ul className="max-h-44 space-y-1 overflow-y-auto pr-1 text-[11px]">
        {tut.steps.map((step, i) => {
          const isCurrent = i === tut.stepIndex;
          return (
            <li
              key={step.id}
              className={`flex items-center gap-1.5 rounded px-1.5 py-0.5 ${
                step.done
                  ? "text-success"
                  : isCurrent
                    ? "bg-secondary/70 font-semibold text-foreground"
                    : "text-muted-foreground"
              }`}
            >
              {step.done ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />
              ) : (
                <Circle
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isCurrent ? "text-primary" : "text-muted-foreground/50"
                  }`}
                />
              )}
              <span className={`truncate ${step.done ? "line-through opacity-80" : ""}`}>
                {i + 1}. {step.title}
              </span>
            </li>
          );
        })}
      </ul>

      <div className="flex items-center justify-end border-t border-border pt-1.5">
        <button
          className="btn-steel px-2.5 py-1 text-xs"
          onClick={() => {
            play("click");
            skipTraining();
          }}
        >
          <FastForward className="h-3.5 w-3.5" /> Pular treino
        </button>
      </div>
    </div>
  );
}
