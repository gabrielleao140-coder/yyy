import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowLeft, Play } from "lucide-react";
import { T } from "@/game/sim/constants";
import { LEVEL_1 } from "@/game/sim/level1";
import { PENALTY, PRODUCT_VALUE } from "@/game/sim/scoring";
import { WORLDS } from "@/game/worlds";

export const Route = createFileRoute("/design")({
  head: () => ({
    meta: [
      { title: "Documento de design — Turno Caótico" },
      {
        name: "description",
        content:
          "Fluxos de produção, layout da Fase 1-1, sistema de pontuação e estrelas e mapa de controles de Turno Caótico.",
      },
      { property: "og:title", content: "Documento de design — Turno Caótico" },
      {
        property: "og:description",
        content:
          "Como funciona a fábrica: fluxos com tempos, pontos de falha, grade da primeira fase, combos e estrelas.",
      },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DesignDoc,
});

interface Step {
  stage: string;
  station: string;
  time: string;
  fail: string;
}

const FLOWS: { name: string; value: number; summary: string; steps: Step[] }[] = [
  {
    name: "Lanterna",
    value: PRODUCT_VALUE.lanterna,
    summary: "Carcaça + Bateria · fluxo de introdução, uma só máquina automática",
    steps: [
      {
        stage: "Recebimento",
        station: "Esteira de entrada → Chapa metálica (pesada)",
        time: `~${(5 / T.CONVEYOR_SPEED).toFixed(1)} s de percurso`,
        fail: "Esteira lotada para a doca de entrada; carregar chapa reduz a velocidade em 38%",
      },
      {
        stage: "Processamento",
        station: "Prensa hidráulica (automática)",
        time: `${T.PRESS_TIME} s · janela de ${T.PRESS_OVERTIME} s`,
        fail: `Alerta aos ${T.PRESS_WARN} s; se ninguém retirar, vira sucata e trava a prensa`,
      },
      {
        stage: "Processamento",
        station: "Bateria (direto da esteira)",
        time: "—",
        fail: "Item leve: pode ser arremessado por cima das bancadas divisórias",
      },
      {
        stage: "Montagem",
        station: "Bancada de montagem (manual)",
        time: `${T.ASSEMBLY_TIME} s segurando Operar`,
        fail: "Só aceita pares válidos; para se o operador soltar o botão",
      },
      {
        stage: "Qualidade e embalagem",
        station: "Embaladora (manual) → Etiquetadora da cor (auto)",
        time: `${T.PACK_TIME} s + ${T.LABEL_TIME} s`,
        fail: "Caixa sem etiqueta é recusada na doca",
      },
      {
        stage: "Expedição",
        station: "Doca da cor do pedido",
        time: `Prazo ${T.ORDER_TIME} s (VIP ${T.VIP_TIME} s)`,
        fail: `Doca errada −${PENALTY.wrong}, pedido expirado −${PENALTY.expired}`,
      },
    ],
  },
  {
    name: "Rádio",
    value: PRODUCT_VALUE.radio,
    summary: "Carcaça + Placa soldada · exige dividir a equipe entre prensa e solda",
    steps: [
      {
        stage: "Recebimento",
        station: "Esteira → Chapa metálica e Placa de circuito",
        time: `Novo insumo a cada ${T.SPAWN_INTERVAL} s`,
        fail: "Sequência fixa de insumos: deixar a esteira cheia atrasa o próximo",
      },
      {
        stage: "Processamento",
        station: "Prensa (auto) → Carcaça",
        time: `${T.PRESS_TIME} s`,
        fail: "Queima/trava se passar do tempo",
      },
      {
        stage: "Processamento",
        station: "Estação de solda (manual) → Placa soldada",
        time: `${T.WELD_TIME} s segurando Operar`,
        fail: "Nas quedas de energia (2:00, 5:00 e 8:00 de fase) a solda para por 10–14 s",
      },
      {
        stage: "Montagem",
        station: "Bancada: Carcaça + Placa soldada",
        time: `${T.ASSEMBLY_TIME} s`,
        fail: "Gargalo: só há 2 bancadas para os 3 produtos",
      },
      {
        stage: "Embalagem",
        station: "Embaladora + Etiquetadora",
        time: `${T.PACK_TIME + T.LABEL_TIME} s`,
        fail: "Etiquetar na cor errada manda a caixa para a doca errada",
      },
      {
        stage: "Expedição",
        station: "Doca da cor",
        time: `Prazo ${T.ORDER_TIME} s`,
        fail: "Empilhadeira cruza a frente das docas e derruba quem carrega caixa",
      },
    ],
  },
  {
    name: "Controle remoto",
    value: PRODUCT_VALUE.controle,
    summary: "Placa soldada + Bateria · tudo leve: o fluxo dos arremessos",
    steps: [
      {
        stage: "Recebimento",
        station: "Esteira → Placa e Bateria",
        time: "—",
        fail: "Itens leves: arremessar pela divisória economiza a porta",
      },
      {
        stage: "Processamento",
        station: "Solda (manual)",
        time: `${T.WELD_TIME} s`,
        fail: "Operador fica preso na estação enquanto solda",
      },
      {
        stage: "Montagem",
        station: "Bancada: Placa soldada + Bateria",
        time: `${T.ASSEMBLY_TIME} s`,
        fail: "Arremesso errado cai no chão (e pode cair no óleo)",
      },
      {
        stage: "Embalagem",
        station: "Embaladora + Etiquetadora",
        time: `${T.PACK_TIME + T.LABEL_TIME} s`,
        fail: "Caixa é pesada: não pode ser arremessada",
      },
      {
        stage: "Expedição",
        station: "Doca da cor",
        time: `Prazo ${T.ORDER_TIME} s`,
        fail: `A cada ${T.VIP_EVERY}º pedido vem um VIP com ${T.VIP_TIME} s`,
      },
    ],
  },
];

const LEGEND: [string, string][] = [
  ["#", "Parede"],
  [".", "Chão"],
  ["C", "Bancada (apoio)"],
  [">", "Esteira"],
  ["I", "Doca de entrada"],
  ["P", "Prensa (auto)"],
  ["S", "Solda (manual)"],
  ["M", "Montagem (manual)"],
  ["E", "Embaladora (manual)"],
  ["A / L", "Etiquetadora azul / laranja"],
  ["B / O", "Doca de saída azul / laranja"],
  ["X", "Lixeira"],
  ["D", "Porta automática"],
];

function H2({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-3 font-display text-4xl font-black uppercase">
      <span className="flex h-10 w-10 items-center justify-center rounded bg-primary text-2xl text-primary-foreground">
        {n}
      </span>
      {children}
    </h2>
  );
}

function DesignDoc() {
  return (
    <div className="min-h-screen bg-background">
      <div className="hazard-stripes h-2" />
      <div className="mx-auto max-w-5xl px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/" className="btn-steel">
            <ArrowLeft className="h-5 w-5" /> Voltar ao jogo
          </Link>
          <Link to="/" className="btn-industrial">
            <Play className="h-5 w-5 fill-current" /> Jogar a Fase 1-1
          </Link>
        </div>

        <header className="mt-8">
          <div className="text-sm font-bold uppercase tracking-[0.35em] text-primary">
            Documento de design · v0.1
          </div>
          <h1 className="font-display text-6xl font-black uppercase leading-none md:text-8xl">
            Turno Caótico
          </h1>
          <p className="mt-3 max-w-2xl text-lg text-muted-foreground">
            Ação cooperativa para 1 ou 2 jogadores, câmera isométrica, gestão de tempo sob pressão.
            Cada fase é uma linha de produção: recebimento → processamento → qualidade e embalagem →
            expedição.
          </p>
        </header>

        <section className="mt-10 grid gap-3 sm:grid-cols-2">
          {WORLDS.map((w) => (
            <div
              key={w.n}
              className={`plate rounded-md p-4 ${w.playable ? "ring-2 ring-primary" : ""}`}
            >
              <div className="font-display text-sm font-black uppercase tracking-widest text-muted-foreground">
                Mundo {w.n} {w.playable ? "· jogável" : "· planejado"}
              </div>
              <div className="font-display text-3xl font-extrabold uppercase">{w.name}</div>
              <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm text-muted-foreground">
                {w.mechanics.map((m) => (
                  <li key={m}>· {m}</li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <section className="mt-14 space-y-6">
          <H2 n={1}>Fluxos de produção</H2>
          {FLOWS.map((f) => (
            <div key={f.name} className="plate overflow-hidden rounded-md">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
                <div className="font-display text-3xl font-black uppercase">{f.name}</div>
                <div className="text-sm text-muted-foreground">
                  {f.summary} · <b className="text-primary">{f.value} pts</b>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2">Etapa</th>
                      <th className="px-4 py-2">Estação</th>
                      <th className="px-4 py-2">Tempo</th>
                      <th className="px-4 py-2">Ponto de falha</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {f.steps.map((s, i) => (
                      <tr key={i}>
                        <td className="whitespace-nowrap px-4 py-2 font-semibold">{s.stage}</td>
                        <td className="px-4 py-2">{s.station}</td>
                        <td className="tabular whitespace-nowrap px-4 py-2 text-primary">
                          {s.time}
                        </td>
                        <td className="px-4 py-2 text-muted-foreground">{s.fail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </section>

        <section className="mt-14 space-y-4">
          <H2 n={2}>Fase 1-1 · {LEVEL_1.name}</H2>
          <div className="grid gap-4 md:grid-cols-[auto_1fr]">
            <pre className="plate tabular overflow-x-auto rounded-md p-4 text-lg leading-tight text-primary">
              {"   " +
                Array.from({ length: LEVEL_1.grid[0]!.length }, (_, i) => (i % 10).toString()).join(
                  "",
                ) +
                "\n"}
              {LEVEL_1.grid.map((r, i) => `${i.toString().padStart(2, " ")} ${r}`).join("\n")}
            </pre>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              {LEGEND.map(([k, v]) => (
                <div key={k} className="flex items-center gap-2">
                  <span className="keycap">{k}</span>
                  <span className="text-muted-foreground">{v}</span>
                </div>
              ))}
            </div>
          </div>
          <ul className="grid gap-2 text-sm text-muted-foreground md:grid-cols-2">
            <li className="plate rounded-md p-3">
              <b className="text-foreground">Área dividida:</b> a coluna 7 separa Recebimento
              (esquerda) de Montagem/Expedição (direita). Bancadas na divisória servem de
              passa-pratos; itens leves podem ser arremessados por cima.
            </li>
            <li className="plate rounded-md p-3">
              <b className="text-foreground">Porta automática (D):</b> o único corredor. Abre{" "}
              {T.DOOR_OPEN} s, fecha {T.DOOR_CLOSED} s — nunca fecha com alguém no vão.
            </li>
            <li className="plate rounded-md p-3">
              <b className="text-foreground">Empilhadeira autônoma:</b> vai e volta na faixa amarela
              da linha 5, bem na saída da porta e em frente às docas. Atropelou: o jogador cai e
              larga o que carrega.
            </li>
            <li className="plate rounded-md p-3">
              <b className="text-foreground">Eventos:</b> óleo no chão a cada {T.OIL_INTERVAL} s
              (escorrega), três quedas de energia (2:00, 5:00 e 8:00) no recebimento, pedido VIP a
              cada {T.VIP_EVERY} pedidos.
            </li>
          </ul>
        </section>

        <section className="mt-14 space-y-4">
          <H2 n={3}>Pontuação e estrelas</H2>
          <div className="grid gap-3 md:grid-cols-3">
            <div className="plate rounded-md p-4">
              <div className="font-display text-2xl font-black uppercase">Entrega</div>
              <p className="mt-1 text-sm text-muted-foreground">
                (valor do produto + gorjeta) × combo
              </p>
              <ul className="mt-2 space-y-1 text-sm">
                <li>
                  Lanterna {PRODUCT_VALUE.lanterna} · Controle {PRODUCT_VALUE.controle} · Rádio{" "}
                  {PRODUCT_VALUE.radio}
                </li>
                <li>Gorjeta: até +10 pelo tempo restante</li>
                <li>VIP: valor base ×1,5</li>
              </ul>
            </div>
            <div className="plate rounded-md p-4">
              <div className="font-display text-2xl font-black uppercase">Combo</div>
              <p className="mt-1 text-sm text-muted-foreground">Entregas certas seguidas</p>
              <ul className="mt-2 space-y-1 text-sm">
                <li>1ª ×1 · 2ª ×1,25 · 3ª ×1,5 · 4ª ×1,75</li>
                <li>5ª em diante ×2 (teto)</li>
                <li>Zera com entrega errada ou pedido perdido</li>
              </ul>
            </div>
            <div className="plate rounded-md p-4">
              <div className="font-display text-2xl font-black uppercase">Penalidades</div>
              <ul className="mt-2 space-y-1 text-sm">
                <li>Pedido expirado (atraso): −{PENALTY.expired}</li>
                <li>Doca errada / produto não pedido: −{PENALTY.wrong}</li>
                <li>Material na lixeira (desperdício): −{PENALTY.waste}</li>
                <li>A pontuação nunca fica negativa</li>
              </ul>
            </div>
          </div>
          <div className="plate flex flex-wrap items-center gap-6 rounded-md p-4">
            <div className="font-display text-2xl font-black uppercase">
              Fase 1-1 · {Math.floor(LEVEL_1.duration / 60)}:
              {(LEVEL_1.duration % 60).toString().padStart(2, "0")} de turno
            </div>
            {LEVEL_1.stars.map((s, i) => (
              <div key={i} className="text-lg">
                <span className="text-primary">{"★".repeat(i + 1)}</span>{" "}
                <span className="tabular">{s}+</span>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-14 space-y-4">
          <H2 n={4}>Controles · 3 botões</H2>
          <div className="plate overflow-x-auto rounded-md">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-2">Ação</th>
                  <th className="px-4 py-2">Jogador 1</th>
                  <th className="px-4 py-2">Jogador 2</th>
                  <th className="px-4 py-2">Controle</th>
                  <th className="px-4 py-2">O que faz</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {[
                  [
                    "Mover",
                    "W A S D",
                    "Setas",
                    "Analógico / D-pad",
                    "Andar; carregar chapa ou caixa deixa mais lento",
                  ],
                  [
                    "Pegar / Soltar",
                    "Espaço",
                    "K",
                    "A",
                    "Pega da bancada, máquina, esteira ou chão; solta onde estiver mirando",
                  ],
                  [
                    "Interagir / Operar",
                    "E (segurar)",
                    "L (segurar)",
                    "X",
                    "Opera solda, montagem e embaladora enquanto segurar, de mãos vazias",
                  ],
                  [
                    "Dash / Arremessar",
                    "Shift",
                    "J",
                    "B",
                    "Mãos vazias: dash. Item leve: arremessa (colegas de mãos vazias pegam no ar)",
                  ],
                ].map((r) => (
                  <tr key={r[0]}>
                    <td className="px-4 py-2 font-semibold">{r[0]}</td>
                    <td className="px-4 py-2">
                      <span className="keycap">{r[1]}</span>
                    </td>
                    <td className="px-4 py-2">
                      <span className="keycap">{r[2]}</span>
                    </td>
                    <td className="px-4 py-2">
                      <span className="keycap">{r[3]}</span>
                    </td>
                    <td className="px-4 py-2 text-muted-foreground">{r[4]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-sm text-muted-foreground">
            Esc pausa. Jogadores 3 e 4 entram com controles conectados.
          </p>
        </section>

        <section className="mt-14 space-y-4 pb-16">
          <H2 n={5}>Ensino no jogo</H2>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="plate rounded-md p-4">
              <div className="font-display text-2xl font-black uppercase">
                Briefing antes do turno
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                "Bater o ponto" abre a tela "Como jogar": o pedido e a cor da doca, os 7 postos da
                linha, os 3 botões e os cuidados. Ela aparece uma vez antes do primeiro turno; da
                pausa, "Como jogar" chama de novo.
              </p>
            </div>
            <div className="plate rounded-md p-4">
              <div className="font-display text-2xl font-black uppercase">Próximo passo no HUD</div>
              <p className="mt-1 text-sm text-muted-foreground">
                O aviso da equipe (prensa travada, porta, empilhadeira, óleo, energia) e o passo de
                cada jogador na sua cor saem de{" "}
                <span className="tabular text-primary">sim/hints.ts</span>, puro e testado — o HUD
                só desenha.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
