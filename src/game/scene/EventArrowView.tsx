import { useFrame } from "@react-three/fiber";
import { useCallback, useEffect, useRef } from "react";
import * as THREE from "three";
import { EVENT_COLORS, eventTargets, type EventTarget } from "../sim/hints";
import { useUI } from "../store";
import { runtime } from "./runtime";
import { eventArrowTexture } from "./textures";

interface SlotRefs {
  root: THREE.Group | null;
  arrow: THREE.Group | null;
  ring: THREE.Mesh | null;
  ringMat: THREE.MeshBasicMaterial | null;
  coneMat: THREE.MeshStandardMaterial | null;
  shaftMat: THREE.MeshStandardMaterial | null;
  labelMat: THREE.SpriteMaterial | null;
  lastKind: string;
  lastLabel: string;
}

const _uniqueTargets: EventTarget[] = [];
const ARROW_RING_GEO = new THREE.RingGeometry(0.42, 0.56, 24);
const ARROW_CONE_GEO = new THREE.ConeGeometry(0.32, 0.54, 6);
const ARROW_SHAFT_GEO = new THREE.CylinderGeometry(0.09, 0.09, 0.5, 6);

function makeSlotRefs(): SlotRefs {
  return {
    root: null,
    arrow: null,
    ring: null,
    ringMat: null,
    coneMat: null,
    shaftMat: null,
    labelMat: null,
    lastKind: "",
    lastLabel: "",
  };
}

export function EventArrowView({ lowFx, splitActive }: { lowFx: boolean; splitActive: boolean }) {
  const slots = useRef<SlotRefs[]>([
    makeSlotRefs(),
    makeSlotRefs(),
    makeSlotRefs(),
    makeSlotRefs(),
  ]);

  const applySlot = useCallback(
    (slotIdx: number, target: EventTarget | null, elapsed: number, reduced: boolean) => {
      const s = slots.current[slotIdx];
      if (!s?.root) return;
      if (!target) {
        s.root.visible = false;
        return;
      }

      const color = EVENT_COLORS[target.kind];
      s.root.visible = true;
      s.root.position.set(target.x, 0, target.z);

      const bounce = reduced ? 0 : Math.sin(elapsed * 5.2) * 0.18;
      const emissiveIntensity = reduced ? 1.15 : 1.2 + Math.sin(elapsed * 6) * 0.28;

      if (s.arrow) {
        s.arrow.position.y = 2.35 + bounce;
        s.arrow.rotation.y = reduced ? 0 : elapsed * 1.8;
      }
      if (s.ring) {
        const ringScale = reduced ? 1 : 1 + Math.sin(elapsed * 5.2) * 0.08;
        s.ring.scale.set(ringScale, ringScale, 1);
      }

      if (s.lastKind !== target.kind || s.lastLabel !== target.label) {
        s.lastKind = target.kind;
        s.lastLabel = target.label;
        s.ringMat?.color.set(color);
        if (s.coneMat) {
          s.coneMat.color.set(color);
          s.coneMat.emissive.set(color);
        }
        if (s.shaftMat) {
          s.shaftMat.color.set(color);
          s.shaftMat.emissive.set(color);
        }
        if (s.labelMat) {
          const tex = eventArrowTexture(target.label, color);
          if (tex && s.labelMat.map !== tex) {
            s.labelMat.map = tex;
            s.labelMat.needsUpdate = true;
          }
        }
      }

      if (s.coneMat) s.coneMat.emissiveIntensity = emissiveIntensity;
      if (s.shaftMat) s.shaftMat.emissiveIntensity = emissiveIntensity;
    },
    [],
  );

  const applySplitViewer = useCallback(
    (viewerIdx: number, elapsed: number) => {
      const g = runtime.game;
      if (!g || !runtime.splitActive) return;
      const reduced = lowFx || g.extra.reduced;
      const target = eventTargets(g, viewerIdx);
      applySlot(0, target, elapsed, reduced);
      for (let i = 1; i < 4; i++) applySlot(i, null, elapsed, reduced);
    },
    [applySlot, lowFx],
  );

  useEffect(() => {
    runtime.viewportHooks.add(applySplitViewer);
    return () => {
      runtime.viewportHooks.delete(applySplitViewer);
    };
  }, [applySplitViewer]);

  const didSync = useRef(false);

  useFrame((state) => {
    const g = runtime.game;
    if (!g) {
      for (let i = 0; i < 4; i++) applySlot(i, null, 0, true);
      return;
    }
    if (splitActive || runtime.splitActive) return;
    if (didSync.current && !runtime.sceneActive) return;
    didSync.current = true;

    const elapsed = state.clock.elapsedTime;
    const reduced = lowFx || g.extra.reduced;
    const ui = useUI.getState();

    if (ui.onlineRole !== null) {
      applySlot(0, eventTargets(g, ui.viewPlayer), elapsed, reduced);
      for (let i = 1; i < 4; i++) applySlot(i, null, elapsed, reduced);
      return;
    }

    if (g.level.mode === "warehouse") {
      const focusIdx = g.logistics.forklift.driver >= 0 ? g.logistics.forklift.driver : 0;
      applySlot(0, eventTargets(g, focusIdx), elapsed, reduced);
      for (let i = 1; i < 4; i++) applySlot(i, null, elapsed, reduced);
      return;
    }

    _uniqueTargets.length = 0;
    for (let i = 0; i < g.players.length; i++) {
      const t = eventTargets(g, g.players[i]!.id);
      if (!t) continue;
      const rx = Math.round(t.x * 10);
      const rz = Math.round(t.z * 10);
      let dup = false;
      for (let j = 0; j < _uniqueTargets.length; j++) {
        const u = _uniqueTargets[j]!;
        if (u.kind === t.kind && Math.round(u.x * 10) === rx && Math.round(u.z * 10) === rz) {
          dup = true;
          break;
        }
      }
      if (!dup) _uniqueTargets.push(t);
    }
    for (let i = 0; i < 4; i++) {
      applySlot(i, _uniqueTargets[i] ?? null, elapsed, reduced);
    }
  });

  return (
    <group>
      {[0, 1, 2, 3].map((i) => (
        <group
          key={i}
          ref={(el) => {
            slots.current[i]!.root = el;
          }}
          visible={false}
          renderOrder={10}
        >
          <mesh
            ref={(el) => {
              slots.current[i]!.ring = el;
            }}
            position={[0, 0.04, 0]}
            rotation-x={-Math.PI / 2}
            geometry={ARROW_RING_GEO}
          >
            <meshBasicMaterial
              ref={(el) => {
                slots.current[i]!.ringMat = el;
              }}
              color="#fbbf24"
              transparent
              opacity={0.85}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <group
            ref={(el) => {
              slots.current[i]!.arrow = el;
            }}
            position={[0, 2.35, 0]}
          >
            <mesh position={[0, -0.25, 0]} rotation-x={Math.PI} geometry={ARROW_CONE_GEO}>
              <meshStandardMaterial
                ref={(el) => {
                  slots.current[i]!.coneMat = el;
                }}
                color="#fbbf24"
                emissive="#fbbf24"
                emissiveIntensity={1.2}
                roughness={0.25}
                metalness={0.1}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[0, 0.24, 0]} geometry={ARROW_SHAFT_GEO}>
              <meshStandardMaterial
                ref={(el) => {
                  slots.current[i]!.shaftMat = el;
                }}
                color="#fbbf24"
                emissive="#fbbf24"
                emissiveIntensity={1.2}
                roughness={0.25}
                metalness={0.1}
                toneMapped={false}
              />
            </mesh>
            <sprite position={[0, 0.85, 0]} scale={[2.3, 0.54, 1]}>
              <spriteMaterial
                ref={(el) => {
                  slots.current[i]!.labelMat = el;
                }}
                transparent
                depthWrite={false}
                depthTest={false}
                toneMapped={false}
              />
            </sprite>
          </group>
        </group>
      ))}
    </group>
  );
}
