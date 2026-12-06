import {
  Boxes,
  Clock,
  Coins,
  Eye,
  Flame,
  Flashlight,
  Gamepad2,
  Gauge,
  Monitor,
  Package,
  Plane,
  Radio,
  Ship,
  Timer,
  TrainFront,
  TriangleAlert,
  Truck,
  Users,
  Zap,
} from "lucide-react";
import { requestTerminalClose, requestTerminalDispatch } from "../input";
import { MODAL_NAMES } from "../levels";
import { sendTerminalClose, sendTerminalDispatch } from "../network";
import {
  PRODUCT_BLOCK_LETTER,
  PRODUCT_COLOR_NAME,
  PRODUCT_COLORS,
  PRODUCT_LABEL,
  PRODUCT_SYMBOL,
} from "../sim/items";
import { FORK_LEVEL2_MIN, MODAL_COLORS } from "../sim/logistics";
import type { ProductKind, TransportModal } from "../sim/types";
import { expeditionComboMultiplier, orderCargoValue, type WarehouseWave } from "../sim/warehouse";
import { useUI } from "../store";
import { DistributionTerminal } from "./DistributionTerminal";

function ModalIcon({
  modal,
  className = "h-3.5 w-3.5",
}: {
  modal: TransportModal;
  className?: string;
}) {
  const color = MODAL_COLORS[modal];
  if (modal === "rodoviario") return <Truck className={className} style={{ color }} />;
  if (modal === "ferroviario") return <TrainFront className={className} style={{ color }} />;
  if (modal === "aeroviario") return <Plane className={className} style={{ color }} />;
  return <Ship className={className} style={{ color }} />;
}

const WAVE_SUBTITLE: Record<WarehouseWave, string> = {
  1: "Carga mista no recebimento · ritmos iniciais",
  2: "Mais caminhões, pedidos VIP e corredor ativo",
  3: "Ritmo máximo, pedidos curtos e bônus alto!",
};

function ProductGlyph({
  product,
  className = "h-3.5 w-3.5",
}: {
  product: ProductKind;
  className?: string;
}) {
  const color = PRODUCT_COLORS[product];
  if (product === "lanterna") return <Flashlight className={className} style={{ color }} />;
  if (product === "radio") return <Radio className={className} style={{ color }} />;
  return <Gamepad2 className={className} style={{ color }} />;
}

export function LogisticsHud() {
  const hud = useUI((s) => s.hud.logistics);
  const forkliftCabin = useUI((s) => s.forkliftCabin);
  const reduced = useUI((s) => s.progress.reduced);
  const trainingMode = useUI((s) => s.trainingMode || Boolean(s.hud.tutorial));
  const onlineRole = useUI((s) => s.onlineRole);
  const viewPlayer = useUI((s) => s.viewPlayer);
  if (!hud || hud.splitActive) return null;

  const comboMult = expeditionComboMultiplier(hud.expeditionCombo);
  const truck = hud.supplierTruck;
  const flash = hud.flashObjective;
  const selectedModal: TransportModal = hud.selectedModal ?? "rodoviario";
  const activeShipments = hud.activeShipments ?? [];
  const focusPlayer = onlineRole !== null ? viewPlayer : 0;
  const terminalOpen = Boolean(hud.terminalUsers[focusPlayer]);
  const totalStock =
    hud.stockSummary.lanterna.total +
    hud.stockSummary.radio.total +
    hud.stockSummary.controle.total;

  const handleCloseTerminal = () => {
    if (onlineRole === "guest") sendTerminalClose();
    else requestTerminalClose(focusPlayer);
  };

  const handleDispatch = (product: ProductKind, quantity: number, modal: TransportModal) => {
    if (onlineRole === "guest") sendTerminalDispatch(product, quantity, modal);
    else requestTerminalDispatch(focusPlayer, product, quantity, modal);
  };

  return (
    <>
      {/* Coluna esquerda: status do estoque/veículo + mini-objetivo relâmpago + pedidos */}
      <div className="absolute left-3 top-3 flex max-w-64 flex-col gap-1.5">
        <div className="plate rounded-md px-2.5 py-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-semibold text-foreground">
              <Boxes className="h-3.5 w-3.5 text-primary" />
              Estoque: <b className="tabular text-primary">{totalStock}</b>
            </span>
            <span className="tabular text-[11px] text-muted-foreground">
              Exp: <b className="text-foreground">{hud.expedited}</b>
            </span>
          </div>
          <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
            <span className="tabular flex items-center gap-0.5">
              <ProductGlyph product="lanterna" className="h-3 w-3" />
              <b className="text-foreground">{hud.stockSummary.lanterna.total}</b>
            </span>
            <span className="tabular flex items-center gap-0.5">
              <ProductGlyph product="radio" className="h-3 w-3" />
              <b className="text-foreground">{hud.stockSummary.radio.total}</b>
            </span>
            <span className="tabular flex items-center gap-0.5">
              <ProductGlyph product="controle" className="h-3 w-3" />
              <b className="text-foreground">{hud.stockSummary.controle.total}</b>
            </span>
          </div>

          {(() => {
            const staminaPct = Math.round(Math.max(0, Math.min(1, hud.stamina)) * 100);
            const blockedLow = !hud.sprinting && staminaPct < 25;
            return (
              <div className="mt-1.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span
                    className={`flex items-center gap-1 font-semibold uppercase tracking-wide ${
                      hud.sprinting
                        ? "text-primary"
                        : blockedLow
                          ? "text-destructive"
                          : "text-muted-foreground"
                    }`}
                  >
                    <Zap className="h-2.5 w-2.5" />
                    {hud.sprinting ? "Correndo" : blockedLow ? "Recuperando" : "Fôlego"}
                  </span>
                  <span className="tabular font-bold text-foreground">{staminaPct}%</span>
                </div>
                <div className="relative mt-0.5 h-1.5 overflow-hidden rounded bg-background">
                  <div
                    className={`h-full transition-[width] duration-75 ${
                      hud.sprinting ? "bg-primary" : blockedLow ? "bg-destructive" : "bg-success"
                    }`}
                    style={{ width: `${staminaPct}%` }}
                  />
                  <div className="absolute inset-y-0 left-1/4 w-px bg-foreground/45" />
                </div>
              </div>
            );
          })()}

          {hud.nearTerminal && !terminalOpen && (
            <div className="mt-1.5 flex items-center gap-1 rounded bg-primary/20 px-1.5 py-1 text-[11px] font-bold text-primary">
              <Monitor className="h-3.5 w-3.5 shrink-0" />
              <span>[E] Terminal de Distribuição</span>
            </div>
          )}

          {hud.forkHeight !== null && (
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className={hud.forkHeight > FORK_LEVEL2_MIN ? "text-success" : "text-primary"}>
                Garfo ↕ {hud.forkHeight.toFixed(1)} m
              </span>
              {hud.forkHeight > FORK_LEVEL2_MIN && (
                <span className="rounded bg-success/20 px-1 text-[10px] font-bold uppercase text-success">
                  Nível 2
                </span>
              )}
            </div>
          )}
          {hud.vehicleSpeed !== null && (
            <div className="mt-1 flex items-center justify-between gap-2 text-muted-foreground">
              <span className="flex items-center gap-1">
                <Gauge className="h-3.5 w-3.5" /> {hud.vehicleSpeed.toFixed(1)} m/s
              </span>
              {hud.forkHeight !== null && (
                <span className="flex items-center gap-1 text-[11px] text-foreground">
                  <Eye className="h-3 w-3" /> {forkliftCabin ? "Cabine" : "3ª pessoa"} · C
                </span>
              )}
            </div>
          )}
          {hud.forkHeight !== null && (
            <div className="mt-1 text-[10px] text-muted-foreground">
              Câmera livre: Mouse / Z-X-T-G · V centraliza
            </div>
          )}
          {hud.jackProduct && (
            <div className="mt-1.5 flex items-center gap-1.5">
              <span
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-[10px] font-black text-slate-950"
                style={{ background: PRODUCT_COLORS[hud.jackProduct] }}
              >
                {PRODUCT_BLOCK_LETTER[hud.jackProduct]}
              </span>
              <ProductGlyph product={hud.jackProduct} />
              <span>
                Paleteira {PRODUCT_LABEL[hud.jackProduct]} ({PRODUCT_COLOR_NAME[hud.jackProduct]}{" "}
                {PRODUCT_SYMBOL[hud.jackProduct]})
              </span>
            </div>
          )}
          {hud.carriedProduct && (
            <div className="mt-1 flex items-center justify-between gap-1.5">
              <span className="flex items-center gap-1.5">
                <span
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-[10px] font-black text-slate-950"
                  style={{ background: PRODUCT_COLORS[hud.carriedProduct] }}
                >
                  {PRODUCT_BLOCK_LETTER[hud.carriedProduct]}
                </span>
                <ProductGlyph product={hud.carriedProduct} />
                <span>
                  {PRODUCT_SYMBOL[hud.carriedProduct]} {PRODUCT_LABEL[hud.carriedProduct]}
                </span>
              </span>
              {hud.aligned && (
                <span className="rounded bg-success/20 px-1 text-[10px] font-bold uppercase text-success">
                  Alinhado
                </span>
              )}
            </div>
          )}
        </div>

        {!trainingMode && hud.mode === "warehouse" && flash && (
          <div className="plate rounded-md border border-primary/60 bg-background/90 px-2.5 py-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 font-display text-xs font-black uppercase tracking-wide text-primary">
                <Timer className="h-3.5 w-3.5" /> Relâmpago
              </span>
              <span className="tabular font-bold text-primary">
                +{flash.bonusCoins} coins · {Math.max(0, Math.ceil(flash.timeLeft))}s
              </span>
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 font-semibold text-foreground">
                {flash.product && <ProductGlyph product={flash.product} className="h-3.5 w-3.5" />}
                {flash.title}
              </span>
              <span className="tabular font-bold text-success">
                {flash.current}/{flash.target}
              </span>
            </div>
            <div className="mt-1 h-1 overflow-hidden rounded bg-background">
              <div
                className="h-full bg-primary transition-[width] duration-150"
                style={{
                  width: `${Math.max(0, Math.min(100, (flash.timeLeft / Math.max(1, flash.total)) * 100))}%`,
                }}
              />
            </div>
          </div>
        )}

        {hud.mode === "warehouse" && hud.warehouseOrders.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {hud.warehouseOrders.map((o) => {
              const frac = Math.max(0, Math.min(1, o.timeLeft / Math.max(1, o.total)));
              const urgent = frac < 0.25;
              const pColor = PRODUCT_COLORS[o.product];
              return (
                <div
                  key={o.id}
                  className={`plate overflow-hidden rounded-md border-l-4 px-2 py-1.5 text-xs ${
                    o.vip ? "ring-2 ring-vip" : ""
                  } ${urgent && !reduced ? "animate-danger" : ""}`}
                  style={{ borderLeftColor: pColor }}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="flex items-center gap-1.5 font-display text-sm font-black uppercase text-foreground">
                      <span
                        className="flex h-4 w-4 items-center justify-center rounded-sm text-[10px] font-black text-slate-950"
                        style={{ background: pColor }}
                      >
                        {PRODUCT_BLOCK_LETTER[o.product]}
                      </span>
                      <ProductGlyph product={o.product} />
                      <span>
                        {PRODUCT_SYMBOL[o.product]} {PRODUCT_LABEL[o.product]}
                      </span>
                    </span>
                    <span className="tabular rounded bg-secondary px-1.5 py-0.5 text-[11px] font-black text-foreground">
                      {o.fulfilled}/{o.quantity}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-1.5 text-[11px]">
                    <span className="flex items-center gap-1">
                      <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-bold uppercase text-foreground">
                        Terminal
                      </span>
                      {o.vip && (
                        <span className="flex items-center gap-0.5 rounded bg-vip px-1 font-display text-[10px] font-black uppercase text-primary-foreground">
                          <Zap className="h-2.5 w-2.5" /> VIP
                        </span>
                      )}
                      <span className="tabular flex items-center gap-0.5 font-bold text-primary">
                        <Coins className="h-2.5 w-2.5" />
                        {orderCargoValue(o)}
                      </span>
                    </span>
                    <span
                      className={`tabular font-bold ${urgent ? "text-destructive" : "text-muted-foreground"}`}
                    >
                      {Math.max(0, Math.ceil(o.timeLeft))}s
                    </span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded bg-background">
                    <div
                      className={`h-full transition-[width] duration-100 ${
                        urgent ? "bg-destructive" : frac < 0.5 ? "bg-accent" : "bg-success"
                      }`}
                      style={{ width: `${frac * 100}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Topo central: Onda, Caminhão de Fornecedor, Combo de Expedição e Coop Nível 2 */}
      {!trainingMode && hud.mode === "warehouse" && (
        <div className="absolute left-1/2 top-3 flex -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 text-xs">
          <div className="plate flex items-center gap-1.5 rounded-md px-2.5 py-1">
            <Package className="h-3.5 w-3.5 text-primary" />
            <span className="font-display text-sm font-black uppercase tracking-wide text-foreground">
              Onda {hud.wave}/3 · {hud.waveName}
            </span>
          </div>

          {truck && (
            <div
              className={`plate flex items-center gap-1.5 rounded-md px-2.5 py-1 ${
                truck.active ? "border border-primary/70" : ""
              }`}
            >
              <Truck
                className={`h-3.5 w-3.5 ${truck.active ? "text-primary" : "text-muted-foreground"}`}
              />
              {truck.active ? (
                <span className="tabular font-semibold text-foreground">
                  Fornecedor:{" "}
                  <b>
                    {truck.unloaded}/{truck.totalPallets}
                  </b>{" "}
                  ·{" "}
                  <b className={truck.timeLeft < 10 ? "text-destructive" : "text-primary"}>
                    {Math.max(0, Math.ceil(truck.timeLeft))}s
                  </b>
                </span>
              ) : (
                <span className="tabular text-muted-foreground">
                  Fornecedor em {Math.max(0, Math.ceil(truck.nextArriveIn))}s
                </span>
              )}
            </div>
          )}

          {hud.expeditionCombo > 1 && (
            <div className="flex items-center gap-1 rounded-md bg-accent px-2 py-1 font-display text-xs font-black uppercase text-accent-foreground shadow">
              <Flame className="h-3.5 w-3.5" />
              Expedição {hud.expeditionCombo} · ×{comboMult.toFixed(2).replace(/\.00$/, "")} coins
            </div>
          )}

          {(hud.coopActive || hud.coopCount > 0) && (
            <div
              className={`plate flex items-center gap-1 rounded-md px-2 py-1 font-semibold ${
                hud.coopActive ? "border border-success text-success" : "text-muted-foreground"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>
                Coop N2{hud.coopActive ? " ativo" : ""} · {hud.coopCount}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Aviso curto de início de onda */}
      {!trainingMode && hud.mode === "warehouse" && hud.waveBannerT > 0 && (
        <div
          className={`plate absolute left-1/2 top-14 z-10 -translate-x-1/2 rounded-md border-2 border-primary bg-background/95 px-5 py-2 text-center shadow-xl ${
            reduced ? "" : "animate-toast-in"
          }`}
        >
          <div className="font-display text-xl font-black uppercase tracking-wider text-primary">
            Onda {hud.wave}/3 · {hud.waveName}
          </div>
          <div className="text-xs font-semibold text-foreground">{WAVE_SUBTITLE[hud.wave]}</div>
        </div>
      )}

      {/* Remessas em trânsito (compacto no canto inferior direito) */}
      {hud.mode === "warehouse" && activeShipments.length > 0 && !terminalOpen && (
        <div className="plate absolute bottom-3 right-3 z-10 w-64 rounded-md border border-border bg-background/92 p-2 text-xs shadow-xl">
          <div className="mb-1 flex items-center justify-between">
            <span className="font-display text-[11px] font-black uppercase tracking-wider text-primary">
              Expedições em Trânsito
            </span>
            <span className="tabular text-[10px] font-bold text-muted-foreground">
              {activeShipments.length}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            {activeShipments.slice(0, 4).map((sh) => (
              <div
                key={sh.id}
                className="flex items-center justify-between gap-1.5 rounded bg-secondary/65 px-1.5 py-1 text-[11px]"
              >
                <span className="flex items-center gap-1 font-semibold text-foreground">
                  <ModalIcon modal={sh.modal} className="h-3 w-3" />
                  <span>
                    {sh.quantity}× {PRODUCT_LABEL[sh.product]}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    · {MODAL_NAMES[sh.modal]}
                  </span>
                </span>
                <span className="flex items-center gap-1 tabular">
                  {sh.delayed && (
                    <span className="flex items-center gap-0.5 rounded bg-destructive/20 px-1 text-[10px] font-bold text-destructive">
                      <TriangleAlert className="h-2.5 w-2.5" /> +{sh.delayExtra}s
                    </span>
                  )}
                  <Clock className="h-2.5 w-2.5 text-muted-foreground" />
                  <b className={sh.minDeadline < sh.timeLeft ? "text-destructive" : "text-primary"}>
                    {Math.max(0, Math.ceil(sh.timeLeft))}s
                  </b>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Painel do Terminal de Distribuição */}
      {terminalOpen && (
        <DistributionTerminal
          player={focusPlayer}
          stockSummary={hud.stockSummary}
          orders={hud.warehouseOrders}
          activeShipments={activeShipments}
          initialModal={selectedModal}
          onClose={handleCloseTerminal}
          onDispatch={handleDispatch}
        />
      )}

      {hud.firstPerson && !terminalOpen && (
        <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-foreground/80 bg-foreground/25 shadow-sm" />
      )}
    </>
  );
}
