import {
  Boxes,
  CheckCircle2,
  Clock,
  Coins,
  Flashlight,
  Gamepad2,
  Minus,
  Monitor,
  Plane,
  Plus,
  Radio,
  Send,
  Ship,
  TrainFront,
  TriangleAlert,
  Truck,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { MODAL_NAMES } from "../levels";
import {
  PRODUCT_BLOCK_LETTER,
  PRODUCT_COLORS,
  PRODUCT_LABEL,
  PRODUCT_SYMBOL,
  PRODUCTS,
} from "../sim/items";
import {
  MODAL_COLORS,
  MODAL_ORDER,
  MODAL_SPECS,
  type WarehouseStockSummary,
} from "../sim/logistics";
import type { ProductKind, TransportModal } from "../sim/types";
import { estimateTerminalDispatch, orderCargoValue, type WarehouseOrder } from "../sim/warehouse";
import type { ModalShipmentHud } from "../store";

function ModalGlyph({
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

export interface DistributionTerminalProps {
  player: number;
  playerName?: string;
  compact?: boolean;
  stockSummary: WarehouseStockSummary;
  orders: WarehouseOrder[];
  activeShipments: ModalShipmentHud[];
  initialModal: TransportModal;
  onClose: () => void;
  onDispatch: (product: ProductKind, quantity: number, modal: TransportModal) => void;
}

export function DistributionTerminal({
  playerName,
  compact = false,
  stockSummary,
  orders,
  activeShipments,
  initialModal,
  onClose,
  onDispatch,
}: DistributionTerminalProps) {
  const defaultProduct = useMemo<ProductKind>(() => {
    const urgent = [...orders].sort((a, b) => a.timeLeft - b.timeLeft)[0];
    if (urgent && stockSummary[urgent.product].total > 0) return urgent.product;
    for (const p of PRODUCTS) {
      if (stockSummary[p].total > 0) return p;
    }
    return urgent?.product ?? "lanterna";
  }, [orders, stockSummary]);

  const [product, setProduct] = useState<ProductKind>(defaultProduct);
  const [quantity, setQuantity] = useState<number>(1);
  const [modal, setModal] = useState<TransportModal>(initialModal);

  const available = stockSummary[product]?.total ?? 0;
  const stagedAvailable = stockSummary[product]?.embarque ?? 0;
  const clampedQty = available > 0 ? Math.max(1, Math.min(quantity, available)) : 0;

  // Pedido ativo mais urgente para o produto selecionado (usado na comparação de prazo e valor).
  const matchingOrders = useMemo(
    () =>
      orders
        .filter((o) => o.product === product && o.fulfilled < o.quantity)
        .sort((a, b) => (b.vip ? 1 : 0) - (a.vip ? 1 : 0) || a.timeLeft - b.timeLeft),
    [orders, product],
  );
  const primaryOrder = matchingOrders[0] ?? null;

  const estimatedGrossCoins = useMemo(() => {
    if (clampedQty <= 0) return 0;
    let rem = clampedQty;
    let gross = 0;
    for (const o of matchingOrders) {
      if (rem <= 0) break;
      const need = Math.max(0, o.quantity - o.fulfilled);
      const take = Math.min(rem, need);
      const unitValue = Math.round(orderCargoValue(o) / Math.max(1, o.quantity));
      gross += take * unitValue;
      rem -= take;
    }
    if (rem > 0) gross += rem * 18;
    return gross;
  }, [clampedQty, matchingOrders]);

  const deadlineLeft = primaryOrder ? primaryOrder.timeLeft : null;

  const estimates = useMemo(() => {
    const qtyForEstimate = Math.max(1, clampedQty);
    const grossForEstimate = clampedQty > 0 ? estimatedGrossCoins : 28;
    return {
      rodoviario: estimateTerminalDispatch(
        "rodoviario",
        qtyForEstimate,
        deadlineLeft,
        grossForEstimate,
        stagedAvailable,
      ),
      ferroviario: estimateTerminalDispatch(
        "ferroviario",
        qtyForEstimate,
        deadlineLeft,
        grossForEstimate,
        stagedAvailable,
      ),
      aeroviario: estimateTerminalDispatch(
        "aeroviario",
        qtyForEstimate,
        deadlineLeft,
        grossForEstimate,
        stagedAvailable,
      ),
      maritimo: estimateTerminalDispatch(
        "maritimo",
        qtyForEstimate,
        deadlineLeft,
        grossForEstimate,
        stagedAvailable,
      ),
    };
  }, [clampedQty, deadlineLeft, estimatedGrossCoins, stagedAvailable]);

  const selectedEstimate = estimates[modal];

  const handleSelectOrder = (order: WarehouseOrder) => {
    setProduct(order.product);
    const avail = stockSummary[order.product]?.total ?? 0;
    const remaining = Math.max(1, order.quantity - order.fulfilled);
    setQuantity(avail > 0 ? Math.min(remaining, avail) : 1);
  };

  const handleConfirm = () => {
    if (clampedQty <= 0) return;
    onDispatch(product, clampedQty, modal);
  };

  // Atalhos rápidos fora do modo compacto (evita colisão com Enter do P2 na tela dividida).
  useEffect(() => {
    if (compact) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "1") {
        e.preventDefault();
        setModal("rodoviario");
      } else if (e.key === "2") {
        e.preventDefault();
        setModal("ferroviario");
      } else if (e.key === "3") {
        e.preventDefault();
        setModal("aeroviario");
      } else if (e.key === "4") {
        e.preventDefault();
        setModal("maritimo");
      } else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
        if (clampedQty > 0) {
          e.preventDefault();
          onDispatch(product, clampedQty, modal);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [compact, clampedQty, modal, onDispatch, product]);

  const totalStock =
    stockSummary.lanterna.total + stockSummary.radio.total + stockSummary.controle.total;

  return (
    <div
      className={`pointer-events-auto plate flex flex-col overflow-hidden rounded-lg border-2 border-primary/80 bg-background/95 shadow-2xl backdrop-blur-sm ${
        compact
          ? "absolute inset-2 z-20 max-h-[calc(100%-1rem)] text-[11px]"
          : "fixed left-1/2 top-1/2 z-30 max-h-[90vh] w-[min(94vw,46rem)] -translate-x-1/2 -translate-y-1/2 text-xs"
      }`}
      role="dialog"
      aria-label="Terminal de Distribuição"
    >
      {/* Cabeçalho */}
      <div className="flex items-center justify-between gap-2 border-b border-border bg-secondary/70 px-3 py-2">
        <div className="flex items-center gap-2">
          <Monitor className="h-4 w-4 text-primary" />
          <span className="font-display text-base font-black uppercase tracking-wider text-primary">
            Terminal de Distribuição
          </span>
          {playerName && (
            <span className="rounded bg-background/80 px-1.5 py-0.5 text-[10px] font-bold text-foreground">
              {playerName}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden text-[10px] font-semibold text-muted-foreground sm:inline">
            Simulação ativa · Esc fecha
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar terminal"
            className="btn-steel flex items-center gap-1 rounded px-2 py-1 text-[11px] font-bold"
          >
            <X className="h-3.5 w-3.5" />
            <span>Esc</span>
          </button>
        </div>
      </div>

      {/* Corpo com scroll se necessário em telas menores */}
      <div className={`flex flex-1 flex-col gap-2.5 overflow-y-auto ${compact ? "p-2" : "p-3"}`}>
        {/* Estoque armazenado + Pedidos ativos */}
        <div className={`grid gap-2 ${compact ? "grid-cols-1" : "grid-cols-1 md:grid-cols-2"}`}>
          {/* Estoque Real por Produto e Setor */}
          <section className="rounded-md border border-border/80 bg-secondary/35 p-2">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1 font-display text-xs font-black uppercase tracking-wide text-foreground">
                <Boxes className="h-3.5 w-3.5 text-primary" /> Estoque Armazenado
              </span>
              <span className="tabular text-[10px] font-bold text-muted-foreground">
                Total: {totalStock} palete{totalStock === 1 ? "" : "s"}
              </span>
            </div>
            <div className="flex flex-col gap-1">
              {PRODUCTS.map((p) => {
                const st = stockSummary[p];
                const active = product === p;
                const pColor = PRODUCT_COLORS[p];
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      setProduct(p);
                      setQuantity((prev) =>
                        st.total > 0 ? Math.max(1, Math.min(prev, st.total)) : 1,
                      );
                    }}
                    aria-pressed={active}
                    className={`flex items-center justify-between gap-2 rounded border px-2 py-1.5 text-left transition ${
                      active
                        ? "border-primary bg-secondary ring-1 ring-primary"
                        : "border-border/70 bg-background/70 hover:bg-secondary/60"
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-[10px] font-black text-slate-950"
                        style={{ background: pColor }}
                      >
                        {PRODUCT_BLOCK_LETTER[p]}
                      </span>
                      <ProductGlyph product={p} />
                      <span className="font-display text-xs font-black uppercase text-foreground">
                        {PRODUCT_SYMBOL[p]} {PRODUCT_LABEL[p]}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[10px]">
                      <span className="tabular text-muted-foreground" title="Bloco">
                        Bloco <b className="text-foreground">{st.bloco}</b>
                      </span>
                      <span className="tabular text-muted-foreground" title="Porta-paletes">
                        Porta-p. <b className="text-foreground">{st.portaPaletes}</b>
                      </span>
                      {st.embarque > 0 && (
                        <span
                          className="tabular rounded bg-success/20 px-1 font-bold text-success"
                          title="Pronto no embarque (AGV 2)"
                        >
                          Emb {st.embarque}
                        </span>
                      )}
                      <span
                        className={`tabular rounded px-1.5 py-0.5 font-black ${
                          st.total > 0
                            ? "bg-primary/20 text-primary"
                            : "bg-secondary text-muted-foreground"
                        }`}
                      >
                        {st.total}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Pedidos Ativos */}
          <section className="rounded-md border border-border/80 bg-secondary/35 p-2">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1 font-display text-xs font-black uppercase tracking-wide text-foreground">
                <Clock className="h-3.5 w-3.5 text-primary" /> Pedidos Ativos
              </span>
              <span className="text-[10px] text-muted-foreground">Clique para selecionar</span>
            </div>
            {orders.length === 0 ? (
              <div className="rounded border border-dashed border-border/70 px-2 py-3 text-center text-[11px] text-muted-foreground">
                Nenhum pedido pendente agora. Você ainda pode expedir estoque excedente.
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {orders.map((o) => {
                  const pColor = PRODUCT_COLORS[o.product];
                  const remaining = Math.max(0, o.quantity - o.fulfilled);
                  const urgent = o.timeLeft / Math.max(1, o.total) < 0.25;
                  const selected = primaryOrder?.id === o.id;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => handleSelectOrder(o)}
                      className={`flex items-center justify-between gap-2 rounded border-l-4 px-2 py-1.5 text-left transition ${
                        selected
                          ? "bg-secondary ring-1 ring-primary"
                          : "bg-background/70 hover:bg-secondary/60"
                      }`}
                      style={{ borderLeftColor: pColor }}
                    >
                      <div className="flex items-center gap-1.5">
                        <ProductGlyph product={o.product} />
                        <span className="font-display text-xs font-black uppercase text-foreground">
                          {PRODUCT_LABEL[o.product]}
                        </span>
                        <span className="tabular rounded bg-secondary px-1 text-[10px] font-bold">
                          {o.fulfilled}/{o.quantity} (falta {remaining})
                        </span>
                        {o.vip && (
                          <span className="flex items-center gap-0.5 rounded bg-vip px-1 text-[9px] font-black uppercase text-primary-foreground">
                            <Zap className="h-2.5 w-2.5" /> VIP
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[10px]">
                        <span className="tabular flex items-center gap-0.5 font-bold text-primary">
                          <Coins className="h-2.5 w-2.5" />
                          {orderCargoValue(o)}c
                        </span>
                        <span
                          className={`tabular font-black ${
                            urgent ? "text-destructive" : "text-foreground"
                          }`}
                        >
                          {Math.max(0, Math.ceil(o.timeLeft))}s
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Quantidade + Contexto de Prazo */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/80 bg-secondary/45 px-2.5 py-2">
          <div className="flex items-center gap-2">
            <span className="font-display text-xs font-black uppercase text-foreground">
              Expedir {PRODUCT_LABEL[product]}:
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Diminuir quantidade"
                disabled={clampedQty <= 1}
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="btn-steel rounded px-1.5 py-1 disabled:opacity-40"
              >
                <Minus className="h-3 w-3" />
              </button>
              <span className="tabular min-w-8 text-center font-display text-base font-black text-primary">
                {clampedQty}
              </span>
              <button
                type="button"
                aria-label="Aumentar quantidade"
                disabled={clampedQty >= available || available === 0}
                onClick={() => setQuantity((q) => Math.min(available, q + 1))}
                className="btn-steel rounded px-1.5 py-1 disabled:opacity-40"
              >
                <Plus className="h-3 w-3" />
              </button>
              <button
                type="button"
                disabled={available === 0}
                onClick={() => setQuantity(available)}
                className="btn-steel ml-1 rounded px-2 py-1 text-[10px] font-bold uppercase disabled:opacity-40"
              >
                Máx ({available})
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {stagedAvailable > 0 && (
              <span className="rounded bg-success/20 px-1.5 py-0.5 font-bold text-success">
                AGV 2 Embarque: −2s trânsito e +2c/palete
              </span>
            )}
            {primaryOrder ? (
              <span className="tabular font-semibold text-foreground">
                Prazo do pedido:{" "}
                <b className={primaryOrder.timeLeft < 18 ? "text-destructive" : "text-primary"}>
                  {Math.max(0, Math.ceil(primaryOrder.timeLeft))}s
                </b>
              </span>
            ) : (
              <span className="text-muted-foreground">Sem pedido aberto para este produto</span>
            )}
          </div>
        </div>

        {/* Escolha do Modal */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-display text-xs font-black uppercase tracking-wider text-primary">
              Escolha o Modal de Transporte
            </span>
            {!compact && (
              <span className="text-[10px] font-semibold text-muted-foreground">
                Atalhos 1–4 · Enter confirma
              </span>
            )}
          </div>
          <div className={`grid gap-1.5 ${compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"}`}>
            {MODAL_ORDER.map((m) => {
              const spec = MODAL_SPECS[m];
              const est = estimates[m];
              const active = modal === m;
              const statusBadge =
                est.status === "late"
                  ? { label: "Vai atrasar", cls: "bg-destructive/20 text-destructive" }
                  : est.status === "risk"
                    ? { label: "Em risco", cls: "bg-accent/25 text-accent-foreground" }
                    : { label: "No prazo", cls: "bg-success/20 text-success" };

              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setModal(m)}
                  aria-pressed={active}
                  className={`flex flex-col justify-between rounded-md border p-2 text-left transition ${
                    active
                      ? "bg-secondary shadow-md ring-2 ring-primary"
                      : "border-border/80 bg-background/75 hover:bg-secondary/60"
                  }`}
                  style={active ? { borderColor: MODAL_COLORS[m] } : undefined}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="flex items-center gap-1 font-display text-xs font-black uppercase text-foreground">
                        <kbd className="rounded bg-secondary px-1 text-[10px] font-bold text-primary">
                          {spec.shortcut}
                        </kbd>
                        <ModalGlyph modal={m} className="h-3.5 w-3.5" />
                        {MODAL_NAMES[m]}
                      </span>
                    </div>
                    <div className="mt-1.5 space-y-0.5 text-[10px] text-muted-foreground">
                      <div className="flex justify-between">
                        <span>Custo/viagem:</span>
                        <b className="tabular text-primary">{spec.cost}c</b>
                      </div>
                      <div className="flex justify-between">
                        <span>Trânsito:</span>
                        <b className="tabular text-foreground">
                          {est.transitTime}s{est.stagedBonusTime > 0 ? " (-2s)" : ""}
                        </b>
                      </div>
                      <div className="flex justify-between">
                        <span>Capacidade:</span>
                        <b className="tabular text-foreground">{spec.capacity}/viagem</b>
                      </div>
                      <div className="flex justify-between">
                        <span>Risco atraso:</span>
                        <b className="tabular text-foreground">
                          {Math.round(spec.delayRisk * 100)}% (+{spec.delayExtra}s)
                        </b>
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-1 border-t border-border/60 pt-1.5 text-[10px]">
                    <span className={`rounded px-1 py-0.5 font-bold ${statusBadge.cls}`}>
                      {statusBadge.label}
                    </span>
                    <span className="tabular font-black text-foreground">
                      {est.trips}v · {est.totalCost}c
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Rodapé de confirmação e remessas em trânsito */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {clampedQty > 0 ? (
              <>
                <span className="tabular font-semibold text-foreground">
                  {clampedQty}× {PRODUCT_LABEL[product]} · {MODAL_NAMES[modal]} (
                  {selectedEstimate.trips} {selectedEstimate.trips === 1 ? "viagem" : "viagens"})
                </span>
                <span className="tabular text-muted-foreground">
                  Custo <b className="text-primary">{selectedEstimate.totalCost}c</b> · Lucro est.{" "}
                  <b
                    className={
                      selectedEstimate.estimatedNetCoins >= 0 ? "text-success" : "text-destructive"
                    }
                  >
                    {selectedEstimate.estimatedNetCoins >= 0 ? "+" : ""}
                    {selectedEstimate.estimatedNetCoins}c
                  </b>
                </span>
                {selectedEstimate.status === "late" && (
                  <span className="flex items-center gap-0.5 rounded bg-destructive/20 px-1.5 py-0.5 font-bold text-destructive">
                    <TriangleAlert className="h-3 w-3" /> Trânsito ({selectedEstimate.transitTime}s)
                    passa do prazo!
                  </span>
                )}
                {selectedEstimate.status === "ok" && primaryOrder && (
                  <span className="flex items-center gap-0.5 rounded bg-success/20 px-1.5 py-0.5 font-bold text-success">
                    <CheckCircle2 className="h-3 w-3" /> Chega no prazo
                  </span>
                )}
              </>
            ) : (
              <span className="font-semibold text-destructive">
                Armazene paletes de {PRODUCT_LABEL[product]} no Bloco ou Porta-paletes para expedir.
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={clampedQty <= 0}
            onClick={handleConfirm}
            className="btn-industrial flex items-center gap-1.5 rounded px-3.5 py-1.5 font-display text-sm font-black uppercase tracking-wide disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Send className="h-3.5 w-3.5" />
            Expedir {clampedQty > 0 ? `(${clampedQty})` : ""}
          </button>
        </div>

        {activeShipments.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-1.5 text-[10px]">
            <span className="font-bold uppercase text-muted-foreground">Em trânsito:</span>
            {activeShipments.slice(0, 4).map((sh) => (
              <span
                key={sh.id}
                className="tabular flex items-center gap-1 rounded bg-secondary/75 px-1.5 py-0.5 font-semibold text-foreground"
              >
                <ModalGlyph modal={sh.modal} className="h-3 w-3" />
                {sh.quantity}× {PRODUCT_LABEL[sh.product]} ·{" "}
                {sh.delayed && <TriangleAlert className="h-2.5 w-2.5 text-destructive" />}
                <b className={sh.minDeadline < sh.timeLeft ? "text-destructive" : "text-primary"}>
                  {Math.max(0, Math.ceil(sh.timeLeft))}s
                </b>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
