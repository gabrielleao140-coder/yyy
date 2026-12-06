import {
  AlertTriangle,
  ArrowLeft,
  Forklift,
  Gauge,
  Play,
  StickyNote,
  Timer,
  Zap,
} from "lucide-react";
import { initAudio, play } from "../audio";
import { useUI } from "../store";

const LINE: [string, string][] = [
  ["Esteira", "A doca de entrada cospe chapa, placa e bateria. Pegue com o botão de pegar."],
  ["Prensa", "Chapa vira carcaça em 4 s. Esqueceu lá? Vira sucata e a prensa trava."],
  ["Solda", "Placa vira placa soldada. Segure operar, de mãos vazias."],
  ["Montagem", "Duas peças viram um produto. A dica no HUD diz qual falta."],
  ["Embaladora", "Produto vira caixa. Segure operar."],
  ["Etiquetadora", "A caixa recebe a etiqueta azul ou laranja."],
  [
    "Doca",
    "O scanner inicia o embarque: a carga precisa alcançar o transporte antes do anel zerar.",
  ],
  [
    "Armário EPI",
    "Interaja no armário (Q) para equipar luvas, máscara de solda e botas — todos já liberados, com bônus fixo de ×1,3 nas estações.",
  ],
  [
    "Quadro elétrico",
    "Segure operar por 2 segundos no quadro elétrico (R) para restaurar todas as luminárias e encerrar o apagão geral.",
  ],
];

const HAZARDS: [string, string][] = [
  ["Prensa travada", "Carcaça esquecida vira sucata. Leve a sucata à lixeira (X) para destravar."],
  ["Empilhadeira", "Vai e volta na faixa amarela. Atropelou: você cai e larga o que carrega."],
  [
    "Óleo no chão",
    "A poça permanece no chão até ser limpa. De mãos vazias, segure E (Beni: L) por 1,5 s para limpar e ganhar +5 coins.",
  ],
  [
    "EPIs e apagão",
    "Faltar EPI dá infração; 3 infrações apagam a luz da zona (ou geram apagão). Segure E no quadro (R) por 2 s.",
  ],
  ["Porta automática", "Único corredor (D): abre e fecha sozinha, nunca em cima de alguém."],
  ["Pedido VIP", "Prazo curtíssimo e vale mais. Entregue primeiro."],
];

function Board({ children }: { children: React.ReactNode }) {
  return <div className="plate overflow-hidden rounded-lg">{children}</div>;
}

function Head({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-b border-border px-5 py-3 font-display text-2xl font-black uppercase tracking-wide text-primary">
      {children}
    </div>
  );
}

export function HowTo() {
  const start = useUI((s) => s.start);
  const closeTutorial = useUI((s) => s.closeTutorial);
  const inGame = useUI((s) => s.screen !== "menu");

  const begin = () => {
    initAudio();
    play("click");
    start();
  };
  const back = () => {
    play("click");
    closeTutorial();
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-background/95 backdrop-blur-sm">
      <div className="mx-auto max-w-4xl px-4 py-6 md:py-10">
        <Board>
          <div className="hazard-stripes h-2" />
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-5 py-4">
            <div>
              <div className="text-xs font-bold uppercase tracking-[0.35em] text-primary">
                Turno Caótico · referência rápida · Fase 1
              </div>
              <h2 className="font-display text-5xl font-black uppercase leading-none md:text-6xl">
                Referência rápida
              </h2>
            </div>
            <div className="text-sm text-muted-foreground">
              Fábrica · 3 botões · 1 a 4 jogadores
            </div>
          </div>

          <div className="grid gap-3 p-5 sm:grid-cols-3">
            <div className="rounded-md bg-background/60 p-3">
              <div className="flex items-center gap-1.5 font-display text-lg font-black uppercase">
                <StickyNote className="h-4 w-4 text-primary" /> O pedido manda
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Cada pedido mostra o produto e a cor da doca onde ele sai. Entregue o produto certo
                na doca da cor certa.
              </p>
            </div>
            <div className="rounded-md bg-background/60 p-3">
              <div className="flex items-center gap-1.5 font-display text-lg font-black uppercase">
                <Timer className="h-4 w-4 text-primary" /> Prazo
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                A barra é o tempo do pedido. Venceu: −10 pontos e o combo zera.
              </p>
            </div>
            <div className="rounded-md bg-background/60 p-3">
              <div className="flex items-center gap-1.5 font-display text-lg font-black uppercase">
                <Zap className="h-4 w-4 text-vip" /> Combo e VIP
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Entregas certas seguidas multiplicam os pontos. Pedidos VIP têm prazo curtíssimo e
                valem mais.
              </p>
            </div>
          </div>

          <div className="border-t border-border">
            <Head>A linha de produção</Head>
            <ol className="grid gap-2 p-5 sm:grid-cols-2">
              {LINE.map(([title, text], i) => (
                <li key={title} className="flex gap-3 rounded-md bg-background/60 p-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-primary font-display text-lg font-black text-primary-foreground">
                    {i + 1}
                  </span>
                  <div>
                    <div className="font-display text-lg font-extrabold uppercase leading-tight">
                      {title}
                    </div>
                    <div className="text-sm text-muted-foreground">{text}</div>
                  </div>
                </li>
              ))}
            </ol>
            <div className="mx-5 mb-5 rounded-md border border-primary/30 bg-background/60 px-3 py-2 text-sm text-muted-foreground">
              <p>
                <strong className="text-foreground">Quadro Kanban (Oficina Nv. 1+):</strong>{" "}
                acompanha cada pedido nas colunas <i>A fazer</i>, <i>Em produção</i>,{" "}
                <i>Embalado</i> e <i>Entregue</i>.
              </p>
              <p className="mt-1">
                No Nv. 2 mostra o contador de WIP (limite 6); no Nv. 3 pisca sobre a estação o item
                que falta.
              </p>
            </div>
          </div>

          <div className="border-t border-border">
            <Head>3 botões por jogador</Head>
            <div className="overflow-x-auto p-5">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-2 py-1.5">Ação</th>
                    <th className="px-2 py-1.5">Jogador 1</th>
                    <th className="px-2 py-1.5">Jogador 2</th>
                    <th className="px-2 py-1.5">Controle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {[
                    ["Mover", "W A S D", "Setas", "Analógico"],
                    ["Pegar / soltar", "Espaço", "K", "A"],
                    ["Operar (segurar)", "E", "L", "X"],
                    ["Dash / arremessar", "Shift", "J", "B"],
                  ].map((r) => (
                    <tr key={r[0]}>
                      <td className="px-2 py-1.5 font-semibold">{r[0]}</td>
                      <td className="px-2 py-1.5">
                        <span className="keycap">{r[1]}</span>
                      </td>
                      <td className="px-2 py-1.5">
                        <span className="keycap">{r[2]}</span>
                      </td>
                      <td className="px-2 py-1.5">
                        <span className="keycap">{r[3]}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-sm text-muted-foreground">
                Operar só funciona de mãos vazias. Item leve? Arremesse por cima da divisória — um
                colega de mãos vazias pega no ar. Na Fase 2, segure Dash (<b>Shift</b>/<b>Q</b>,{" "}
                <b>J</b> ou <b>B</b>/<b>RB</b>) a pé para correr com fôlego. Esc pausa.
              </p>
            </div>
          </div>

          <div className="border-t border-border">
            <Head>Cuidados no chão de fábrica</Head>
            <ul className="grid gap-2 p-5 sm:grid-cols-2">
              {HAZARDS.map(([title, text]) => (
                <li key={title} className="flex gap-2 rounded-md bg-background/60 p-3">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                  <div>
                    <div className="font-display text-base font-extrabold uppercase leading-tight">
                      {title}
                    </div>
                    <div className="text-sm text-muted-foreground">{text}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-border bg-background/40 px-5 py-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Gauge className="h-4 w-4 text-primary" />
              <span>No fundo da tela, cada jogador vê o próprio próximo passo na sua cor.</span>
            </div>
            <div className="ml-auto flex gap-2">
              <button className="btn-steel" onClick={back}>
                <ArrowLeft className="h-5 w-5" /> {inGame ? "Voltar ao jogo" : "Voltar ao menu"}
              </button>
              {inGame ? (
                <button className="btn-industrial" onClick={begin}>
                  <Play className="h-5 w-5 fill-current" /> Reiniciar turno
                </button>
              ) : (
                <button className="btn-industrial" onClick={begin}>
                  <Play className="h-5 w-5 fill-current" /> Iniciar turno
                </button>
              )}
            </div>
          </div>
        </Board>

        <div className="mt-4 flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <Forklift className="h-4 w-4" />
          <span>
            Referência rápida acessível pelo menu e pausa. Use o botão "Treino" na seleção de fases
            para praticar o passo a passo jogável.
          </span>
        </div>
      </div>
    </div>
  );
}
