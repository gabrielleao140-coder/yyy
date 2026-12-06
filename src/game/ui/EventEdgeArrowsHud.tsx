import { useEffect, useMemo, useRef } from "react";
import { runtime } from "../scene/runtime";
import { useUI } from "../store";

interface BadgeRefs {
  box: HTMLDivElement | null;
  icon: SVGSVGElement | null;
  text: HTMLSpanElement | null;
  lastKey: string;
}

const ALL_SLOTS = [0, 1, 2, 3] as const;

function makeBadgeRefs(): BadgeRefs {
  return { box: null, icon: null, text: null, lastKey: "" };
}

/**
 * Renders off-screen directional edge arrows synced to `runtime.edgeArrows`.
 * When `slotIndex` is provided, renders only that player's indicator inside their split-screen quadrant.
 */
export function EventEdgeArrowsHud({ slotIndex }: { slotIndex?: number }) {
  const badges = useRef<BadgeRefs[]>([
    makeBadgeRefs(),
    makeBadgeRefs(),
    makeBadgeRefs(),
    makeBadgeRefs(),
  ]);
  const slotsToRender = useMemo(
    () => (slotIndex !== undefined ? [slotIndex] : [...ALL_SLOTS]),
    [slotIndex],
  );

  useEffect(() => {
    let raf = 0;
    const sync = () => {
      const ui = useUI.getState();
      const g = runtime.game;
      const activeRun = Boolean(g && g.phase === "playing" && !ui.paused && ui.screen === "game");
      const splitActive = Boolean(ui.hud.logistics?.splitActive);
      const reduced = Boolean(g?.extra.reduced);
      const t = performance.now() * 0.006;

      for (const idx of slotsToRender) {
        const ref = badges.current[idx];
        const slot = runtime.edgeArrows[idx];
        if (!ref?.box) continue;
        const hideForSplit = slotIndex === undefined && splitActive;
        if (!activeRun || hideForSplit || !slot?.active || !slot.offScreen) {
          ref.box.style.display = "none";
          continue;
        }
        ref.box.style.display = "flex";
        ref.box.style.left = `${slot.leftPct.toFixed(2)}%`;
        ref.box.style.top = `${slot.topPct.toFixed(2)}%`;
        ref.box.style.opacity = reduced ? "1" : `${0.82 + Math.sin(t) * 0.18}`;

        const key = `${slot.kind}:${slot.label}:${slot.color}`;
        if (ref.lastKey !== key) {
          ref.lastKey = key;
          ref.box.style.borderColor = slot.color;
          ref.box.style.color = slot.color;
          if (ref.text) ref.text.textContent = slot.label;
        }
        if (ref.icon) {
          ref.icon.style.transform = `rotate(${slot.angleDeg.toFixed(1)}deg)`;
        }
      }
      raf = requestAnimationFrame(sync);
    };
    raf = requestAnimationFrame(sync);
    return () => cancelAnimationFrame(raf);
  }, [slotIndex, slotsToRender]);

  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
      {slotsToRender.map((idx) => (
        <div
          key={idx}
          ref={(el) => {
            badges.current[idx]!.box = el;
          }}
          style={{ display: "none", transform: "translate(-50%, -50%)" }}
          className="absolute items-center gap-1.5 rounded-md border-2 bg-background/92 px-2 py-1 shadow-lg"
        >
          <svg
            ref={(el) => {
              badges.current[idx]!.icon = el;
            }}
            viewBox="0 0 24 24"
            className="h-4 w-4 shrink-0 fill-current"
            aria-hidden="true"
          >
            <path d="M12 2L4.5 14h5v8h5v-8h5L12 2z" />
          </svg>
          <span
            ref={(el) => {
              badges.current[idx]!.text = el;
            }}
            className="whitespace-nowrap font-display text-[11px] font-black uppercase tracking-wide"
          />
        </div>
      ))}
    </div>
  );
}
