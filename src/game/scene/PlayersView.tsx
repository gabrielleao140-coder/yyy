import { Html, useAnimations, useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useUI } from "../store";
import { ITEM_Y } from "../sim/constants";
import type { Game } from "../sim/game";
import {
  CHARACTER_APPEARANCE,
  characterVariant,
  computePanelPose,
  computeWeldingPose,
  resolveCharacterAction,
  shouldShowWeldingMask,
} from "./characterAction";
import { CHARACTERS, applyWorkerPalette, fitObject, skinForCharacter } from "./models";
import { freezeStaticTransform } from "./geometryMerge";
import { PLAYER_COLORS, runtime } from "./runtime";
import { CleaningView } from "./CleaningView";
import { WeldingView, type WeldingRigState } from "./WeldingView";
import { signTexture, targetTexture } from "./textures";

const CLEANING_CLIP = "interact-both";
const DIAMOND_GEO = new THREE.OctahedronGeometry(0.1, 0);
const PLAYER_RING_GEO = new THREE.RingGeometry(0.34, 0.43, 32);
const PLAYER_ARROW_GEO = new THREE.CircleGeometry(0.06, 3);
const TARGET_PLANE_GEO = new THREE.PlaneGeometry(0.98, 0.98);
const PLAYER_RING_MATS = PLAYER_COLORS.map(
  (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9 }),
);
const PLAYER_ARROW_MATS = PLAYER_COLORS.map((c) => new THREE.MeshBasicMaterial({ color: c }));
const DIAMOND_MATS = {
  lumi: new THREE.MeshStandardMaterial({
    color: CHARACTER_APPEARANCE.lumi.diamond,
    emissive: CHARACTER_APPEARANCE.lumi.diamond,
    emissiveIntensity: 0.65,
    roughness: 0.35,
  }),
  beni: new THREE.MeshStandardMaterial({
    color: CHARACTER_APPEARANCE.beni.diamond,
    emissive: CHARACTER_APPEARANCE.beni.diamond,
    emissiveIntensity: 0.65,
    roughness: 0.35,
  }),
} as const;

function pickClip(
  p: Game["players"][number],
  names: Set<string>,
  fallback: string,
  sprinting = false,
): string {
  if (p.stunT > 0 && names.has("fall")) return "fall";
  if (p.cleaning && names.has(CLEANING_CLIP)) return CLEANING_CLIP;
  if (p.working && names.has("interact-right")) return "interact-right";
  if ((p.dashT > 0 || sprinting) && names.has("sprint")) return "sprint";
  if (p.moving) return names.has("walk") ? "walk" : fallback;
  if (p.held && names.has("holding-both")) return "holding-both";
  return names.has("idle") ? "idle" : fallback;
}

function PlayerView({
  idx,
  splitActive,
  lowFx,
}: {
  idx: number;
  splitActive: boolean;
  lowFx: boolean;
}) {
  const variant = characterVariant(idx);
  const { scene, animations } = useGLTF(
    CHARACTERS[idx % CHARACTERS.length] ?? CHARACTERS[0] ?? "",
  ) as unknown as { scene: THREE.Group; animations: THREE.AnimationClip[] };
  const fitted = useMemo(() => fitObject(scene, { height: 1.25 }, true), [scene]);
  const character = useMemo(() => {
    applyWorkerPalette(fitted.object, skinForCharacter(idx), variant);
    return fitted.object;
  }, [fitted, idx, variant]);
  const root = useRef<THREE.Group>(null);
  const innerRef = useRef<THREE.Object3D>(fitted.inner);
  innerRef.current = fitted.inner;
  const { actions, names, mixer } = useAnimations(animations, innerRef);
  const nameSet = useMemo(() => new Set(names), [names]);
  const fallbackClip = names[0] ?? "";
  const hasCleaningClip = nameSet.has(CLEANING_CLIP);
  const hasSittingClip = nameSet.has("sitting");
  const current = useRef<string>("");
  const lastLabelVisible = useRef(true);
  const proceduralActive = useRef(false);
  const diamondRef = useRef<THREE.Mesh>(null);
  const rigStateRef = useRef<WeldingRigState>({
    action: "none",
    showMask: false,
    hasGloves: false,
    reduced: false,
    lowFx,
  });
  const bones = useMemo(() => {
    const result = new Map<string, THREE.Bone>();
    character.traverse((o) => {
      if (o instanceof THREE.Bone) result.set(o.name, o);
    });
    return result;
  }, [character]);
  const boneRefs = useMemo(
    () => ({
      torso: bones.get("torso"),
      head: bones.get("head"),
      left: bones.get("arm-left"),
      right: bones.get("arm-right"),
      legL: bones.get("leg-left"),
      legR: bones.get("leg-right"),
    }),
    [bones],
  );
  const yaw = useRef(Math.PI);
  const name = useUI((s) => s.onlineRun?.config.names[idx] ?? s.progress.names[idx]);
  const label = useRef<HTMLSpanElement>(null);
  const nameSprite = useRef<THREE.Sprite>(null);
  const showLabel = useUI((s) => !s.paused && !s.tutorial && s.screen === "game");
  const color = PLAYER_COLORS[idx] ?? "#ffffff";
  const spriteTex = useMemo(
    () => (splitActive ? signTexture(name || `J${idx + 1}`, "#1b2226", color) : null),
    [splitActive, name, idx, color],
  );

  useEffect(() => {
    const a = actions["idle"];
    a?.reset().play();
    current.current = "idle";
  }, [actions]);

  const applyForViewer = useCallback(
    (viewerIdx: number) => {
      const g = runtime.game;
      const p = g?.players[idx];
      const o = root.current;
      if (!g || !p || !o) return;
      const worker = g.logistics.workers[idx];
      const viewerWorker = g.logistics.workers[viewerIdx];
      const viewingVehicle = Boolean(viewerWorker?.vehicle);
      const usingJack = Boolean(worker && worker.jack >= 0);
      const viewingJack = Boolean(viewerWorker && viewerWorker.jack >= 0);
      let anyJackOwned = false;
      if (!runtime.splitActive && useUI.getState().onlineRole === null) {
        const jacks = g.logistics.jacks;
        for (let i = 0; i < jacks.length; i++) {
          if (jacks[i]!.owner >= 0) {
            anyJackOwned = true;
            break;
          }
        }
      }
      const sharedJackActive = anyJackOwned;
      const vis =
        worker?.vehicle === "empilhadeira"
          ? false
          : g.level.mode !== "warehouse" ||
            idx !== viewerIdx ||
            viewingVehicle ||
            usingJack ||
            viewingJack ||
            sharedJackActive ||
            Boolean(p.cleaning);
      if (o.visible !== vis) o.visible = vis;
      if (label.current && lastLabelVisible.current !== vis) {
        lastLabelVisible.current = vis;
        label.current.style.display = vis ? "" : "none";
      }
      if (nameSprite.current) nameSprite.current.visible = vis && showLabel;
    },
    [idx, showLabel],
  );

  useEffect(() => {
    runtime.viewportHooks.add(applyForViewer);
    return () => {
      runtime.viewportHooks.delete(applyForViewer);
    };
  }, [applyForViewer]);

  const didSync = useRef(false);

  useFrame((state, delta) => {
    const g = runtime.game;
    const p = g?.players[idx];
    const o = root.current;
    if (!p || !o || !g) return;
    mixer.timeScale = runtime.sceneActive ? 1 : 0;
    if (didSync.current && !runtime.sceneActive) return;
    didSync.current = true;
    const seated = false;
    const uiState = useUI.getState();
    const action = p.cleaning || p.working ? resolveCharacterAction(g, idx) : null;
    const actionKind = action ? action.kind : "none";
    const elapsed = state.clock.elapsedTime;
    const reduced = g.extra.reduced;

    rigStateRef.current.action = actionKind;
    rigStateRef.current.showMask = shouldShowWeldingMask(g, seated);
    rigStateRef.current.hasGloves = Boolean(g.extra.workers[idx]?.equipment.luvas);
    rigStateRef.current.reduced = reduced;
    rigStateRef.current.lowFx = lowFx;

    o.position.set(p.pos.x, seated ? 0.42 : 0, p.pos.z);
    if (!runtime.splitActive) applyForViewer(uiState.viewPlayer);
    character.scale.setScalar(seated ? 0.7 : 1);
    character.rotation.x = p.cleaning && !hasCleaningClip ? 0.35 : seated ? -0.12 : 0;

    let targetYaw = Math.atan2(p.facing.x, p.facing.z);
    if (action?.faceTarget) {
      const fx = action.faceTarget.x - p.pos.x;
      const fz = action.faceTarget.z - p.pos.z;
      if (fx * fx + fz * fz > 1e-4) targetYaw = Math.atan2(fx, fz);
    }
    let d = targetYaw - yaw.current;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    yaw.current += d * (1 - Math.exp(-18 * Math.min(delta, 0.05)));
    o.rotation.y = yaw.current;

    const isSprinting = Boolean(g.logistics.workers[idx]?.sprinting);
    const clip =
      seated && hasSittingClip
        ? "sitting"
        : actionKind === "weld"
          ? nameSet.has("idle")
            ? "idle"
            : fallbackClip
          : actionKind === "panel"
            ? nameSet.has("interact-both")
              ? "interact-both"
              : nameSet.has("holding-both")
                ? "holding-both"
                : pickClip(p, nameSet, fallbackClip, isSprinting)
            : pickClip(p, nameSet, fallbackClip, isSprinting);
    if (clip !== current.current) {
      actions[current.current]?.fadeOut(0.12);
      const a = actions[clip];
      if (a) {
        a.reset().fadeIn(0.12).play();
        if (clip === "fall") {
          a.setLoop(THREE.LoopOnce, 1);
          a.clampWhenFinished = true;
        }
      }
      current.current = clip;
    }

    const { torso, head, left, right, legL, legR } = boneRefs;

    if (actionKind === "weld") {
      proceduralActive.current = true;
      const pose = computeWeldingPose(elapsed, reduced);
      if (torso) torso.rotation.set(pose.torsoX, 0, 0);
      if (head) head.rotation.set(pose.headX, 0, 0);
      if (right) right.rotation.set(pose.armRightX, pose.armRightY, pose.armRightZ);
      if (left) left.rotation.set(pose.armLeftX, pose.armLeftY, pose.armLeftZ);
    } else if (actionKind === "panel") {
      proceduralActive.current = true;
      const pose = computePanelPose(action!.progress);
      if (torso) torso.rotation.set(pose.torsoX, 0, 0);
      if (head) head.rotation.set(pose.headX, 0, 0);
      if (right) right.rotation.set(pose.armRightX, pose.armRightY, pose.armRightZ);
      if (left) left.rotation.set(pose.armLeftX, pose.armLeftY, pose.armLeftZ);
    } else if (seated || (p.cleaning && !hasCleaningClip)) {
      proceduralActive.current = true;
      if (torso) torso.rotation.x = p.cleaning ? 0.4 : -0.12;
      const scrub = p.cleaning ? Math.sin(p.cleaning.progress * Math.PI * 6) * 0.15 : 0;
      if (left) left.rotation.x = -0.65 + scrub;
      if (right) right.rotation.x = -0.65 + scrub;
      if (seated) {
        if (legL) legL.rotation.x = -1.2;
        if (legR) legR.rotation.x = -1.2;
      }
    } else if (proceduralActive.current) {
      proceduralActive.current = false;
      torso?.rotation.set(0, 0, 0);
      head?.rotation.set(0, 0, 0);
      left?.rotation.set(0, 0, 0);
      right?.rotation.set(0, 0, 0);
      legL?.rotation.set(0, 0, 0);
      legR?.rotation.set(0, 0, 0);
    }

    if (diamondRef.current) {
      const showDiamond = actionKind === "weld" || actionKind === "panel";
      if (diamondRef.current.visible !== showDiamond) {
        diamondRef.current.visible = showDiamond;
      }
      if (showDiamond) {
        const baseY = actionKind === "weld" ? 1.7 : 1.65;
        diamondRef.current.position.y = baseY + (reduced ? 0 : Math.sin(elapsed * 5) * 0.04);
        diamondRef.current.rotation.y = reduced ? 0.4 : elapsed * 2.4;
      }
    }

    const walk = actions["walk"];
    if (walk) walk.timeScale = Math.max(0.6, Math.hypot(p.vel.x, p.vel.z) / 3.2);
  });

  return (
    <group ref={root}>
      <primitive object={character} />
      {!hasCleaningClip && <CleaningView index={idx} />}
      <WeldingView
        variant={variant}
        rootRef={root}
        headBone={boneRefs.head}
        armLeftBone={boneRefs.left}
        armRightBone={boneRefs.right}
        rigStateRef={rigStateRef}
      />
      <mesh
        ref={diamondRef}
        position={[0, 1.66, 0]}
        visible={false}
        geometry={DIAMOND_GEO}
        material={DIAMOND_MATS[variant]}
      />
      {showLabel && !splitActive && (
        <Html position={[0, 1.9, 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}>
          <span
            ref={label}
            className="whitespace-nowrap rounded-sm border bg-background/80 px-1.5 py-px text-[11px] font-semibold text-foreground"
            style={{ borderColor: color }}
          >
            {name}
          </span>
        </Html>
      )}
      {showLabel && splitActive && spriteTex && (
        <sprite
          ref={(el) => {
            nameSprite.current = el;
            freezeStaticTransform(el);
          }}
          position={[0, 1.9, 0]}
          scale={[1.15, 0.34, 1]}
        >
          <spriteMaterial map={spriteTex} transparent depthWrite={false} />
        </sprite>
      )}
      <mesh
        ref={freezeStaticTransform}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.02, 0]}
        geometry={PLAYER_RING_GEO}
        material={PLAYER_RING_MATS[idx] ?? PLAYER_RING_MATS[0]}
      />
      <mesh
        ref={freezeStaticTransform}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.021, 0.48]}
        geometry={PLAYER_ARROW_GEO}
        material={PLAYER_ARROW_MATS[idx] ?? PLAYER_ARROW_MATS[0]}
      />
    </group>
  );
}

function TargetMarker({ idx }: { idx: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const tex = useMemo(() => targetTexture(), []);
  const mat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: tex,
        color: PLAYER_COLORS[idx] ?? "#ffffff",
        transparent: true,
        depthWrite: false,
      }),
    [tex, idx],
  );
  const didSync = useRef(false);
  useFrame((state) => {
    const g = runtime.game;
    const p = g?.players[idx];
    const m = ref.current;
    if (!g || !p || !m) return;
    if (didSync.current && !runtime.sceneActive) return;
    if (g.level.mode === "warehouse" || p.target < 0 || g.phase !== "playing") {
      if (m.visible) m.visible = false;
      didSync.current = true;
      return;
    }
    const t = g.tiles[p.target];
    if (!t) return;
    didSync.current = true;
    if (!m.visible) m.visible = true;
    const y = (ITEM_Y[t.kind] ?? 0.5) + 0.015;
    m.position.set(t.x, y, t.z);
    const s = 1 + Math.sin(state.clock.elapsedTime * 6) * 0.03;
    m.scale.set(s, s, s);
  });
  return (
    <mesh
      ref={ref}
      rotation={[-Math.PI / 2, 0, 0]}
      renderOrder={5}
      geometry={TARGET_PLANE_GEO}
      material={mat}
    />
  );
}

export function PlayersView({
  count,
  splitActive = false,
  lowFx = false,
}: {
  count: number;
  splitActive?: boolean;
  lowFx?: boolean;
}) {
  return (
    <group>
      {Array.from({ length: count }, (_, i) => (
        <group key={i}>
          <PlayerView idx={i} splitActive={splitActive} lowFx={lowFx} />
          <TargetMarker idx={i} />
        </group>
      ))}
    </group>
  );
}
