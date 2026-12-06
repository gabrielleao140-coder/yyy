import { MenuSystems, TestBadge } from "./MenuSystems";
import { useUI as useTestUI } from "../store";
import { Button } from "@/components/ui/button";
import { Link } from "@tanstack/react-router";
import { BookOpen, Gamepad2, Lock, Play, ScrollText, Users } from "lucide-react";
import keyArt from "@/assets/key-art.jpg";
import { initAudio, play } from "../audio";
import { useUI } from "../store";

export function Menu() {
  const onlineStartDisabled = useUI(
    (s) => s.onlineRole === "guest" || Boolean(s.onlineRole && !s.onlineConnected),
  );
  const players = useUI((s) => s.players);
  const setPlayers = useUI((s) => s.setPlayers);
  const start = useUI((s) => s.start);
  const startTraining = useUI((s) => s.startTraining);
  const selectedLevel = useUI((s) => s.selectedLevel);
  const trainedLevels = useUI((s) => s.trainedLevels);
  const openTutorial = useUI((s) => s.openTutorial);

  const begin = () => {
    const st = useUI.getState();
    if (st.onlineRole === "guest") return;
    if (st.onlineRole && !st.onlineConnected) return;
    initAudio();
    play("click");
    if (!st.onlineRole && !trainedLevels[selectedLevel]) startTraining(selectedLevel);
    else start();
  };

  const howTo = () => {
    initAudio();
    play("click");
    openTutorial();
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-background">
      <img
        src={keyArt}
        alt=""
        width={1536}
        height={1024}
        className="absolute inset-0 h-full w-full object-cover opacity-45"
      />
      <div className="absolute inset-0 bg-gradient-to-r from-background via-background/85 to-background/20" />
      <div className="hazard-stripes absolute left-0 right-0 top-0 h-2" />

      <div className="relative mx-auto flex min-h-screen max-w-6xl flex-col justify-center gap-8 px-6 py-10">
        <div>
          <div className="flex items-center gap-2 text-sm font-bold uppercase tracking-[0.35em] text-primary">
            Party game cooperativo · 1 a 4 jogadores <TestModeTag />
          </div>
          <h1 className="font-display text-6xl font-black uppercase leading-[0.85] md:text-8xl">
            Turno
            <br />
            <span className="text-primary">Caótico</span>
          </h1>
          <p className="mt-3 max-w-md text-lg text-muted-foreground">
            Produza, armazene e entregue pelos quatro modais. Duas fases conectadas e um turno de
            cinco minutos.
          </p>
        </div>

        <MenuSystems />

        <div className="flex flex-wrap items-end gap-4">
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-muted-foreground">
              <Users className="h-4 w-4" /> Jogadores
            </div>
            <div className="flex gap-1.5">
              {[1, 2, 3, 4].map((n) => (
                <Button
                  variant="outline"
                  key={n}
                  className="btn-steel w-12"
                  data-active={players === n}
                  disabled={useUI.getState().onlineRole !== null}
                  onClick={() => setPlayers(n)}
                >
                  {n}
                </Button>
              ))}
            </div>
          </div>
          <Button
            variant="outline"
            className="btn-industrial h-auto px-8 py-4 text-3xl"
            onClick={begin}
            disabled={onlineStartDisabled}
          >
            <Play className="h-7 w-7 fill-current" /> Bater o ponto
          </Button>
          <Button variant="outline" className="btn-steel" onClick={howTo}>
            <BookOpen className="h-5 w-5" /> Referência rápida
          </Button>
          <Link to="/design" className="btn-steel">
            <ScrollText className="h-5 w-5" /> Documento de design
          </Link>
        </div>

        <div className="grid max-w-3xl gap-2 text-sm sm:grid-cols-3">
          <div className="plate rounded-md p-3">
            <div className="font-display text-lg font-black uppercase text-primary">Jogador 1</div>
            <div className="mt-1 flex flex-wrap items-center gap-1 text-muted-foreground">
              <span className="keycap">WASD</span> mover
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1 text-muted-foreground">
              <span className="keycap">Espaço</span> pegar · <span className="keycap">E</span>{" "}
              operar · <span className="keycap">Shift</span> dash
            </div>
          </div>
          <div className="plate rounded-md p-3">
            <div className="font-display text-lg font-black uppercase text-dock-azul">
              Jogador 2
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1 text-muted-foreground">
              <span className="keycap">Setas</span> mover
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1 text-muted-foreground">
              <span className="keycap">K</span> pegar · <span className="keycap">L</span> operar ·{" "}
              <span className="keycap">J</span> dash
            </div>
          </div>
          <div className="plate rounded-md p-3">
            <div className="flex items-center gap-1.5 font-display text-lg font-black uppercase text-dock-laranja">
              <Gamepad2 className="h-5 w-5" /> Controle
            </div>
            <div className="mt-1 text-muted-foreground">
              Analógico move · <b>A</b> pegar · <b>X</b> operar · <b>B</b> dash. Lumi e Beni também
              podem usar controles.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TestModeTag() {
  const on = useTestUI((s) => s.testMode);
  return on ? <TestBadge /> : null;
}
