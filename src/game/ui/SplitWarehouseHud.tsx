import {
  Clock,
  Coins,
  Eye,
  Flame,
  Flashlight,
  Gamepad2,
  Gauge,
  Monitor,
  Package,
  Pause,
  Plane,
  Radio,
  Ship,
  Timer,
  TrainFront,
  TriangleAlert,
  Truck,
  Users,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import { PLAYER_COLORS } from "../colors";
import { requestTerminalClose, requestTerminalDispatch } from "../input";
import { MODAL_NAMES } from "../levels";
import { computeSplitLayout } from "../scene/splitLayout";
import { EventEdgeArrowsHud } from "./EventEdgeArrowsHud";
import {
  PRODUCT_BLOCK_LETTER,
  PRODUCT_COLOR_NAME,
  PRODUCT_COLORS,
  PRODUCT_LABEL,
  PRODUCT_SYMBOL,
} from "../sim/items";
import { FORK_LEVEL2_MIN, MODAL_COLORS, MODAL_ORDER } from "../sim/logistics";
import type { ProductKind, TransportModal } from "../sim/types";
import { expeditionComboMultiplier, orderCargoValue } from "../sim/warehouse";
import {
  HALL,
  MODAL_STATIONS,
  TERMINAL_POINT,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  ZONE_LIST,
  interactionKey,
} from "../sim/warehouseWorld";
import { useUI, type SplitPlayerHud, type WarehouseMinimap } from "../store";
import { DistributionTerminal } from "./DistributionTerminal";

function SplitModalIcon({ modal }: { modal: TransportModal }) {
  const color = MODAL_COLORS[modal];
  if (modal === "rodoviario") return <Truck className="h-3 w-3 shrink-0" style={{ color }} />;
  if (modal === "ferroviario") return <TrainFront className="h-3 w-3 shrink-0" style={{ color }} />;
  if (modal === "aeroviario") return <Plane className="h-3 w-3 shrink-0" style={{ color }} />;
  return <Ship className="h-3 w-3 shrink-0" style={{ color }} />;
}

function SplitProductGlyph({ product }: { product: ProductKind }) {
  const color = PRODUCT_COLORS[product];
  if (product === "lanterna") return <Flashlight className="h-3 w-3 shrink-0" style={{ color }} />;
  if (product === "radio") return <Radio className="h-3 w-3 shrink-0" style={{ color }} />;
  return <Gamepad2 className="h-3 w-3 shrink-0" style={{ color }} />;
}

function fmt(s: number) {
  const m = Math.floor(s / 60);
  const ss = Math.floor(s % 60);
  return `${m}:${ss.toString().padStart(2, "0")}`;
}

function QuadrantMiniHud({
  ph,
  name,
  hintText,
  hintTone,
}: {
  ph: SplitPlayerHud;
  name: string;
  hintText: string | null;
  hintTone: "info" | "warn";
}) {
  const color = PLAYER_COLORS[ph.id] ?? "#ffffff";
  return (
    <>
      <div
        className="plate absolute left-2 top-2 max-w-[82%] rounded-md border px-2 py-1 text-[11px]"
        style={{ borderColor: color }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
          <span className="font-display text-sm font-black uppercase" style={{ color }}>
            {name}
          </span>
          {ph.forkHeight !== null && (
            <span className={ph.forkHeight > FORK_LEVEL2_MIN ? "text-success" : "text-primary"}>
              · Garfo {ph.forkHeight.toFixed(1)}m{ph.forkHeight > FORK_LEVEL2_MIN ? " (N2)" : ""}
            </span>
          )}
          {ph.vehicleSpeed !== null && (
            <span className="flex items-center gap-0.5 text-muted-foreground">
              · <Gauge className="h-3 w-3" /> {ph.vehicleSpeed.toFixed(1)}
            </span>
          )}
          {ph.inForklift && (
            <span className="flex items-center gap-0.5 text-foreground">
              · <Eye className="h-3 w-3" /> {ph.forkliftCabin ? "Cabine" : "3ª"}
            </span>
          )}
          {ph.nearTerminal && !ph.terminalOpen && (
            <span className="flex items-center gap-0.5 rounded bg-primary/20 px-1 font-bold text-primary">
              <Monitor className="h-3 w-3" /> [{interactionKey(ph.id)}] Terminal
            </span>
          )}
        </div>
        {(ph.jackProduct || ph.carriedProduct) && (
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
            {ph.jackProduct && (
              <span className="flex items-center gap-1">
                <span
                  className="flex h-3.5 w-3.5 items-center justify-center rounded-sm text-[9px] font-black text-slate-950"
                  style={{ background: PRODUCT_COLORS[ph.jackProduct] }}
                >
                  {PRODUCT_BLOCK_LETTER[ph.jackProduct]}
                </span>
                <SplitProductGlyph product={ph.jackProduct} />
                {PRODUCT_COLOR_NAME[ph.jackProduct]}
              </span>
            )}
            {ph.carriedProduct && (
              <span className="flex items-center gap-1 font-semibold">
                <span
                  className="flex h-3.5 w-3.5 items-center justify-center rounded-sm text-[9px] font-black text-slate-950"
                  style={{ background: PRODUCT_COLORS[ph.carriedProduct] }}
                >
                  {PRODUCT_BLOCK_LETTER[ph.carriedProduct]}
                </span>
                <SplitProductGlyph product={ph.carriedProduct} />
                {PRODUCT_SYMBOL[ph.carriedProduct]} {PRODUCT_LABEL[ph.carriedProduct]}
              </span>
            )}
            {ph.aligned && (
              <span className="rounded bg-success/20 px-1 text-[10px] font-bold uppercase text-success">
                Alinhado
              </span>
            )}
          </div>
        )}
        {(() => {
          const staminaPct = Math.round(Math.max(0, Math.min(1, ph.stamina)) * 100);
          const blockedLow = !ph.sprinting && staminaPct < 25;
          return (
            <div className="mt-1">
              <div className="flex items-center justify-between gap-2 text-[9px]">
                <span
                  className={`font-semibold uppercase ${
                    ph.sprinting
                      ? "text-primary"
                      : blockedLow
                        ? "text-destructive"
                        : "text-muted-foreground"
                  }`}
                >
                  {ph.sprinting ? "Correndo" : blockedLow ? "Recuperando" : "Fôlego"}
                </span>
                <span className="tabular font-bold text-foreground">{staminaPct}%</span>
              </div>
              <div className="relative mt-0.5 h-1 overflow-hidden rounded bg-background">
                <div
                  className={`h-full transition-[width] duration-75 ${
                    ph.sprinting ? "bg-primary" : blockedLow ? "bg-destructive" : "bg-success"
                  }`}
                  style={{ width: `${staminaPct}%` }}
                />
                <div className="absolute inset-y-0 left-1/4 w-px bg-foreground/45" />
              </div>
            </div>
          );
        })()}
        {ph.inForklift && (
          <div className="mt-1 text-[9px] text-muted-foreground">
            Câmera:{" "}
            {ph.id === 0
              ? "Mouse / Z-X-T-G · V centro · C"
              : ph.id === 1
                ? ", . I M olhar · N centro"
                : "Analógico dir · LB centro · R3"}
          </div>
        )}
      </div>

      {ph.firstPerson && !ph.terminalOpen && (
        <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-foreground/80 bg-foreground/25 shadow-sm" />
      )}

      {hintText && !ph.terminalOpen && (
        <div
          className={`plate absolute bottom-2 left-1/2 max-w-[92%] -translate-x-1/2 truncate rounded px-2 py-0.5 text-[11px] font-semibold ${
            hintTone === "warn" ? "ring-1 ring-destructive text-destructive" : "text-foreground"
          }`}
        >
          {hintText}
        </div>
      )}
    </>
  );
}

function MinimapScoreQuad({ minimap }: { minimap: WarehouseMinimap | null }) {
  const evolution = useUI((s) => s.hud.evolution);
  const logistics = useUI((s) => s.hud.logistics);
  const names = useUI((s) => s.progress.names);
  const contract = evolution?.missions[0];

  return (
    <div className="flex h-full w-full flex-col justify-between bg-background/95 p-3">
      <div className="flex items-center justify-between gap-2 border-b border-border pb-1.5">
        <span className="font-display text-sm font-black uppercase tracking-wider text-primary">
          Mapa & Placar
        </span>
        {evolution && (
          <div className="flex items-center gap-3 text-xs">
            <span className="flex items-center gap-1 font-bold text-primary">
              <Coins className="h-3.5 w-3.5" /> {evolution.coins}
            </span>
            {contract && (
              <span className="tabular font-bold text-foreground">
                Contrato {contract.current}/{contract.target}
              </span>
            )}
          </div>
        )}
      </div>

      {minimap && (
        <svg
          viewBox={`0 0 ${WORLD_WIDTH} ${WORLD_HEIGHT}`}
          className="my-1.5 min-h-0 w-full flex-1 rounded border border-border bg-[#192024]"
          preserveAspectRatio="xMidYMid meet"
        >
          <rect
            x={HALL.x0}
            y={HALL.z0}
            width={HALL.x1 - HALL.x0 + 1}
            height={HALL.z1 - HALL.z0 + 1}
            fill="#242e34"
            stroke="#4c5c66"
            strokeWidth={0.4}
          />
          {ZONE_LIST.map((z) => (
            <g key={z.id}>
              <rect
                x={z.x0}
                y={z.z0}
                width={z.x1 - z.x0 + 1}
                height={z.z1 - z.z0 + 1}
                fill="#33434c"
                fillOpacity={0.5}
                stroke="#647882"
                strokeWidth={0.25}
              />
              <text
                x={(z.x0 + z.x1) / 2}
                y={(z.z0 + z.z1) / 2}
                fill="#cbd5e1"
                fontSize={2}
                fontWeight="bold"
                textAnchor="middle"
                dominantBaseline="middle"
              >
                {z.name.toUpperCase()}
              </text>
            </g>
          ))}
          {/* Terminal de Distribuição */}
          <rect
            x={TERMINAL_POINT.x - 1}
            y={TERMINAL_POINT.z - 1}
            width={2}
            height={2}
            fill="#f2c230"
            rx={0.35}
          />
          {/* Estações dos 4 modais */}
          {MODAL_ORDER.map((m) => {
            const st = MODAL_STATIONS[m];
            return (
              <rect
                key={m}
                x={st.x - 1.8}
                y={st.z - 1.8}
                width={3.6}
                height={3.6}
                fill={st.color}
                fillOpacity={0.75}
                rx={0.4}
              />
            );
          })}
          {minimap.cargo.map((c, i) => (
            <circle
              key={i}
              cx={c.x}
              cy={c.z}
              r={c.held ? 0.55 : 0.75}
              fill={PRODUCT_COLORS[c.product]}
              opacity={c.held ? 0.65 : 0.95}
            />
          ))}
          <rect
            x={minimap.forklift.x - 0.8}
            y={minimap.forklift.z - 0.8}
            width={1.6}
            height={1.6}
            fill="#f2b705"
            rx={0.3}
          />
          {minimap.players.map((p) => (
            <circle
              key={p.id}
              cx={p.x}
              cy={p.z}
              r={1.1}
              fill={PLAYER_COLORS[p.id] ?? "#ffffff"}
              stroke="#0f1417"
              strokeWidth={0.35}
            />
          ))}
        </svg>
      )}

      <div className="grid grid-cols-3 gap-1.5 text-[11px]">
        {(evolution?.workers ?? []).map((w, i) => (
          <div key={i} className="rounded bg-secondary/60 px-2 py-1">
            <div className="flex items-center gap-1 font-display font-bold">
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: PLAYER_COLORS[i] ?? "#fff" }}
              />
              <span className="truncate" style={{ color: PLAYER_COLORS[i] ?? "#fff" }}>
                {w.name || names[i]}
              </span>
            </div>
            <div className="text-[10px] text-muted-foreground">
              Entregas: <b className="text-foreground">{w.delivered}</b> · Inf:{" "}
              <b className="text-destructive">{w.infractions}</b>
            </div>
          </div>
        ))}
        {logistics && (
          <div className="col-span-3 flex flex-wrap items-center justify-between gap-1 text-[10px] text-muted-foreground">
            <span>
              Onda {logistics.wave}/3 ({logistics.waveName}) · Armaz: {logistics.stored} · Exp:{" "}
              {logistics.expedited}
            </span>
            {logistics.coopCount > 0 && (
              <span className="font-bold text-success">Coop N2: {logistics.coopCount}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function SplitWarehouseHud() {
  const logistics = useUI((s) => s.hud.logistics);
  const timeLeft = useUI((s) => s.hud.timeLeft);
  const score = useUI((s) => s.hud.score);
  const phase = useUI((s) => s.hud.phase);
  const hints = useUI((s) => s.hud.hints);
  const evolution = useUI((s) => s.hud.evolution);
  const names = useUI((s) => s.onlineRun?.config.names ?? s.progress.names);
  const muted = useUI((s) => s.muted);
  const setMuted = useUI((s) => s.setMuted);
  const setPaused = useUI((s) => s.setPaused);

  const reduced = useUI((s) => s.progress.reduced);
  const trainingMode = useUI((s) => s.trainingMode || Boolean(s.hud.tutorial));

  if (!logistics?.splitActive) return null;

  const layout = computeSplitLayout(logistics.playerHuds.length, 1000, 1000);
  const sharedHint = hints.find((h) => h.player === null) ?? null;
  const contract = evolution?.missions[0];
  const lowTime = timeLeft <= 15 && phase === "playing";
  const comboMult = expeditionComboMultiplier(logistics.expeditionCombo);
  const truck = logistics.supplierTruck;
  const flash = trainingMode ? null : logistics.flashObjective;
  const hasSecondaryBar = Boolean(flash || logistics.warehouseOrders.length > 0);
  const selectedModal: TransportModal = logistics.selectedModal ?? "rodoviario";
  const activeShipments = logistics.activeShipments ?? [];

  return (
    <>
      {layout.viewports.map((vp) => {
        const ph = logistics.playerHuds[vp.player];
        if (!ph) return null;
        const playerHint = hints.find((h) => h.player === vp.player) ?? null;
        const playerName = names[vp.player] ?? `Jogador ${vp.player + 1}`;
        return (
          <div
            key={vp.player}
            className="absolute overflow-hidden"
            style={{
              left: `${vp.leftPct}%`,
              top: `${vp.topPct}%`,
              width: `${vp.wPct}%`,
              height: `${vp.hPct}%`,
              boxShadow: `inset 0 0 0 2px ${PLAYER_COLORS[vp.player] ?? "#ffffff"}`,
            }}
          >
            <QuadrantMiniHud
              ph={ph}
              name={playerName}
              hintText={playerHint?.text ?? null}
              hintTone={playerHint?.tone ?? "info"}
            />
            {ph.terminalOpen && (
              <DistributionTerminal
                compact
                player={vp.player}
                playerName={playerName}
                stockSummary={logistics.stockSummary}
                orders={logistics.warehouseOrders}
                activeShipments={activeShipments}
                initialModal={selectedModal}
                onClose={() => requestTerminalClose(vp.player)}
                onDispatch={(product, quantity, modal) =>
                  requestTerminalDispatch(vp.player, product, quantity, modal)
                }
              />
            )}
            <EventEdgeArrowsHud slotIndex={vp.player} />
          </div>
        );
      })}

      {layout.extraQuad && (
        <div
          className="absolute overflow-hidden border-l-2 border-t-2 border-border"
          style={{
            left: `${layout.extraQuad.leftPct}%`,
            top: `${layout.extraQuad.topPct}%`,
            width: `${layout.extraQuad.wPct}%`,
            height: `${layout.extraQuad.hPct}%`,
          }}
        >
          <MinimapScoreQuad minimap={logistics.minimap} />
        </div>
      )}

      {/* Barra compartilhada superior no modo dividido */}
      <div className="pointer-events-auto absolute left-1/2 top-1.5 z-10 flex max-w-[94vw] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-md border border-border bg-background/90 px-3 py-1 text-xs shadow-lg">
        {!trainingMode ? (
          <>
            <span
              className={`tabular font-bold ${lowTime ? "text-destructive" : "text-foreground"}`}
            >
              {fmt(timeLeft)}
            </span>
            <span className="tabular font-bold text-primary">{score} pts</span>
            <span className="flex items-center gap-1 rounded bg-secondary px-1.5 py-0.5 font-display text-[11px] font-black uppercase text-foreground">
              <Package className="h-3 w-3 text-primary" /> Onda {logistics.wave}/3 ·{" "}
              {logistics.waveName}
            </span>
            {truck && (
              <span
                className={`tabular flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                  truck.active ? "bg-primary/20 text-primary" : "text-muted-foreground"
                }`}
              >
                <Truck className="h-3 w-3" />
                {truck.active
                  ? `${truck.unloaded}/${truck.totalPallets} · ${Math.max(0, Math.ceil(truck.timeLeft))}s`
                  : `${Math.max(0, Math.ceil(truck.nextArriveIn))}s`}
              </span>
            )}
            {logistics.expeditionCombo > 1 && (
              <span className="flex items-center gap-0.5 rounded bg-accent px-1.5 py-0.5 font-display text-[11px] font-black uppercase text-accent-foreground">
                <Flame className="h-3 w-3" /> ×{comboMult.toFixed(2).replace(/\.00$/, "")}
              </span>
            )}
            {(logistics.coopActive || logistics.coopCount > 0) && (
              <span
                className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold ${
                  logistics.coopActive ? "bg-success/20 text-success" : "text-muted-foreground"
                }`}
              >
                <Users className="h-3 w-3" /> N2 {logistics.coopCount}
              </span>
            )}
            {contract && (
              <span className="tabular text-muted-foreground">
                Contrato{" "}
                <b className="text-foreground">
                  {contract.current}/{contract.target}
                </b>
              </span>
            )}
            {evolution && (
              <span className="flex items-center gap-1 font-bold text-primary">
                <Coins className="h-3.5 w-3.5" /> {evolution.coins}
              </span>
            )}
          </>
        ) : (
          <span className="font-display text-[11px] font-black uppercase text-primary">
            Modo Treino · Tela dividida
          </span>
        )}
        <div className="flex gap-1">
          <button
            aria-label={muted ? "Ativar som" : "Silenciar"}
            className="btn-steel px-2 py-1"
            onClick={() => setMuted(!muted)}
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
          <button
            aria-label="Pausar"
            className="btn-steel px-2 py-1"
            onClick={() => setPaused(true)}
          >
            <Pause className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Pedidos & Relâmpago compactos no modo dividido */}
      {hasSecondaryBar && (
        <div className="absolute left-1/2 top-10 z-10 flex max-w-[94vw] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 text-[11px]">
          {flash && (
            <div className="plate flex items-center gap-1.5 rounded border border-primary/70 bg-background/90 px-2 py-0.5">
              <Timer className="h-3 w-3 text-primary" />
              <span className="font-bold text-primary">
                {flash.title} ({flash.current}/{flash.target}) ·{" "}
                {Math.max(0, Math.ceil(flash.timeLeft))}s
              </span>
            </div>
          )}
          {logistics.warehouseOrders.map((o) => {
            const pColor = PRODUCT_COLORS[o.product];
            const urgent = o.timeLeft / Math.max(1, o.total) < 0.25;
            return (
              <div
                key={o.id}
                className={`plate flex items-center gap-1.5 rounded border-l-4 bg-background/90 px-2 py-0.5 ${
                  o.vip ? "ring-1 ring-vip" : ""
                }`}
                style={{ borderLeftColor: pColor }}
              >
                <span
                  className="flex h-3.5 w-3.5 items-center justify-center rounded-sm text-[9px] font-black text-slate-950"
                  style={{ background: pColor }}
                >
                  {PRODUCT_BLOCK_LETTER[o.product]}
                </span>
                <SplitProductGlyph product={o.product} />
                <span className="font-bold text-foreground">
                  {o.fulfilled}/{o.quantity}
                </span>
                {o.vip && <Zap className="h-3 w-3 text-vip" />}
                <span className="tabular font-bold text-primary">{orderCargoValue(o)}c</span>
                <span
                  className={`tabular font-bold ${urgent ? "text-destructive" : "text-muted-foreground"}`}
                >
                  {Math.max(0, Math.ceil(o.timeLeft))}s
                </span>
              </div>
            );
          })}
        </div>
      )}

      {!trainingMode && logistics.waveBannerT > 0 && (
        <div
          className={`plate absolute left-1/2 top-[4.6rem] z-10 -translate-x-1/2 rounded-md border border-primary bg-background/95 px-4 py-1 text-center font-display text-base font-black uppercase tracking-wider text-primary shadow-lg ${
            reduced ? "" : "animate-toast-in"
          }`}
        >
          Onda {logistics.wave}/3 · {logistics.waveName}
        </div>
      )}

      {sharedHint && (
        <div
          className={`plate absolute left-1/2 ${hasSecondaryBar ? "top-[4.75rem]" : "top-11"} z-10 -translate-x-1/2 rounded px-3 py-1 text-center font-display text-sm font-extrabold uppercase tracking-wide ${
            sharedHint.tone === "warn" ? "animate-danger ring-2 ring-destructive" : ""
          }`}
        >
          {sharedHint.text}
        </div>
      )}

      {/* Remessas em trânsito no modo dividido */}
      {!trainingMode && logistics.mode === "warehouse" && activeShipments.length > 0 && (
        <div className="plate absolute bottom-1.5 left-1/2 z-10 flex max-w-[96vw] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 rounded-md border border-border bg-background/92 px-2.5 py-1 text-[11px] shadow-lg">
          <span className="font-display text-[10px] font-black uppercase tracking-wider text-primary">
            Em trânsito
          </span>
          {activeShipments.slice(0, 3).map((sh) => (
            <span
              key={sh.id}
              className="tabular flex items-center gap-1 rounded bg-secondary/75 px-1.5 py-0.5 text-[10px] font-semibold text-foreground"
            >
              <SplitModalIcon modal={sh.modal} />
              <span>
                {sh.quantity}× {PRODUCT_LABEL[sh.product]} ({MODAL_NAMES[sh.modal]})
              </span>
              {sh.delayed && <TriangleAlert className="h-2.5 w-2.5 text-destructive" />}
              <Clock className="h-2.5 w-2.5 text-muted-foreground" />
              <b className={sh.minDeadline < sh.timeLeft ? "text-destructive" : "text-primary"}>
                {Math.max(0, Math.ceil(sh.timeLeft))}s
              </b>
            </span>
          ))}
        </div>
      )}
    </>
  );
}
