import { ArrowLeft, Play } from "lucide-react";
import { initAudio, play } from "../audio";
import { useUI } from "../store";
import { Button } from "@/components/ui/button";

const CONTENT = [
  null,
  {
    title: "Armazenagem e entrega",
    subtitle:
      "3 ondas crescentes no galpão: identifique produtos por cor, letra (A/B/C) e símbolo (▲/◆/●), respeite FEFO/LIFO e acelere os pedidos.",
    steps: [
      [
        "1 · Ondas e Fornecedor",
        "O turno tem 3 ondas (Aquecimento, Pico e Black Friday). A cada onda chegam caminhões de fornecedor ao Recebimento com tempo limitado: descarregue rápido antes da partida!",
      ],
      [
        "2 · Cor, Letra e Guia no Piso",
        "Lanterna = A ▲ Amarelo, Rádio = B ◆ Azul, Controle = C ● Verde. Ao carregar um palete, a seta no piso guia até a vaga certa e o destaque FEFO marca o lote mais antigo.",
      ],
      [
        "3 · Cooperação no Nível 2",
        "A paleteira abastece a base e a empilhadeira (garfo > 0,9 m com R/F ou ]/[) ergue ao nível 2. Quando os dois colaboram no mesmo corredor ou carga, o time ganha bônus coop!",
      ],
      [
        "4 · Terminal de Distribuição e Modais",
        "Na zona Expedição, interaja com o Terminal (E / ENTER) para ver o estoque real por produto e setor, selecionar quantidade e escolher o modal (Rodoviário, Ferroviário, Aéreo ou Marítimo). O jogo segue rodando com o painel aberto; Esc fecha.",
      ],
      [
        "5 · Prazo, Custo e Risco de Atraso",
        "Aéreo é rápido e caro; Marítimo é barato e lento; Rodoviário e Ferroviário equilibram custo e capacidade. Estourar o prazo gera penalidade e atraso reduz lucro; o AGV 2 (nível 3) adianta paletes no Embarque para cortar −2s e render +2 coins.",
      ],
      [
        "6 · AGVs nos Corredores e Óleo",
        "Além dos AGVs da Oficina Kaizen, AGVs autônomos patrulham os corredores do Porta-paletes: dê passagem! Poças de óleo ficam no piso até serem limpas com E/ENTER (1,5 s, +5 coins).",
      ],
      [
        "7 · Correr a Pé e Fôlego",
        "A pé e sem paleteira, segure Shift, Q (J1), J (J2) ou B/RB no controle para correr a ×1,5 da velocidade normal. O fôlego dura 3 s correndo, recarrega em 4 s e só volta a correr ao atingir 25%. Correr perto dos AGVs nos corredores aumenta o risco de colisão!",
      ],
    ],
  },
] as const;

export function LogisticsHowTo({ level }: { level: number }) {
  const start = useUI((s) => s.start);
  const close = useUI((s) => s.closeTutorial);
  const inGame = useUI((s) => s.screen !== "menu");
  const content = CONTENT[level] ?? CONTENT[1];
  if (!content) return null;
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-background/95 backdrop-blur-sm">
      <div className="plate mx-auto my-6 max-w-3xl overflow-hidden rounded-lg">
        <div className="hazard-stripes h-2" />
        <div className="p-5 md:p-7">
          <div className="text-xs font-bold uppercase tracking-[0.3em] text-primary">
            Turno Caótico · referência rápida · Fase {level + 1}
          </div>
          <h2 className="mt-1 font-display text-5xl font-black uppercase">{content.title}</h2>
          <p className="mt-2 text-muted-foreground">{content.subtitle}</p>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {content.steps.map(([title, text]) => (
              <section key={title} className="rounded-md bg-background/60 p-4">
                <h3 className="font-display text-xl font-black uppercase text-primary">{title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{text}</p>
              </section>
            ))}
          </div>
          {level === 1 && (
            <div className="mt-5 border-t border-border pt-3 text-sm">
              <strong>Câmera livre na empilhadeira e tela dividida:</strong> dentro da cabine você
              olha livremente até ±120° nos lados e −20°/+40° na vertical sem retorno automático;
              com <b>C</b> / <b>R3</b> em 3ª pessoa, orbita 360° em volta do veículo. Jogador 1 usa
              mouse (clique ou arraste), <b>Z/X/T/G</b> e <b>V</b> para centralizar; Jogador 2 usa{" "}
              <b>, / . / I / M</b> e <b>N</b>; controles usam analógico direito e <b>LB/L3</b>. Esc
              pausa e libera o mouse.
            </div>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <Button
              variant="outline"
              className="btn-steel"
              onClick={() => {
                play("click");
                close();
              }}
            >
              <ArrowLeft /> Voltar
            </Button>
            <Button
              className="btn-industrial"
              onClick={() => {
                initAudio();
                play("click");
                start();
              }}
            >
              <Play /> {inGame ? "Reiniciar turno" : "Iniciar turno"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
