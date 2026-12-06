// Keyboard + gamepad → one PlayerInput per player per frame.
import type {
  PlayerInput,
  ProductKind,
  TerminalDispatchRequest,
  TransportModal,
} from "./sim/types";

export interface KeyBinding {
  up: string[];
  down: string[];
  left: string[];
  right: string[];
  lookLeft: string[];
  lookRight: string[];
  lookUp: string[];
  lookDown: string[];
  lookReset: string[];
  pick: string[];
  interact: string[];
  dash: string[];
  forkUp: string[];
  forkDown: string[];
}

export const BINDINGS: KeyBinding[] = [
  {
    up: ["KeyW"],
    down: ["KeyS"],
    left: ["KeyA"],
    right: ["KeyD"],
    lookLeft: ["KeyZ"],
    lookRight: ["KeyX"],
    lookUp: ["KeyT"],
    lookDown: ["KeyG"],
    lookReset: ["KeyV"],
    pick: ["Space"],
    interact: ["KeyE"],
    dash: ["ShiftLeft", "KeyQ"],
    forkUp: ["KeyR"],
    forkDown: ["KeyF"],
  },
  {
    up: ["ArrowUp"],
    down: ["ArrowDown"],
    left: ["ArrowLeft"],
    right: ["ArrowRight"],
    lookLeft: ["Comma"],
    lookRight: ["Period"],
    lookUp: ["KeyI"],
    lookDown: ["KeyM"],
    lookReset: ["KeyN"],
    pick: ["KeyK", "Numpad1", "Enter"],
    interact: ["KeyL", "Numpad2"],
    dash: ["KeyJ", "Numpad3", "ShiftRight"],
    forkUp: ["BracketRight", "Numpad8"],
    forkDown: ["BracketLeft", "Numpad5"],
  },
];

const contextKeys = ["KeyE", "Enter"];
const MODAL_SHORTCUT_KEYS: Record<string, TransportModal> = {
  Digit1: "rodoviario",
  Digit2: "ferroviario",
  Digit3: "aeroviario",
  Digit4: "maritimo",
};
const PREVENT = new Set(["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

const held = new Set<string>();
const pressed = new Set<string>();
let queuedModalSelect: TransportModal | undefined;
const queuedTerminalClose = new Set<number>();
const queuedTerminalDispatch = new Map<number, TerminalDispatchRequest>();
let mouseX = 0;
let mouseY = 0;

export function requestModalSelect(modal: TransportModal) {
  queuedModalSelect = modal;
}

export function requestTerminalClose(player = 0) {
  queuedTerminalClose.add(player);
}

export function requestTerminalDispatch(
  player: number,
  product: ProductKind,
  quantity: number,
  modal: TransportModal,
) {
  queuedTerminalDispatch.set(player, { product, quantity, modal });
}

export function modalFromKeys(p: Set<string>): TransportModal | undefined {
  for (const [code, modal] of Object.entries(MODAL_SHORTCUT_KEYS)) {
    if (p.has(code)) return modal;
  }
  return undefined;
}

export function attachKeyboard(): () => void {
  let dragging = false;
  const down = (e: KeyboardEvent) => {
    if (
      e.target instanceof HTMLElement &&
      (e.target.matches("input, textarea, select") || e.target.isContentEditable)
    )
      return;
    if (PREVENT.has(e.code)) e.preventDefault();
    if (!e.repeat) pressed.add(e.code);
    held.add(e.code);
  };
  const up = (e: KeyboardEvent) => held.delete(e.code);
  const blur = () => {
    held.clear();
    dragging = false;
  };
  const mousedown = (e: MouseEvent) => {
    if (e.button === 0 && e.target instanceof HTMLCanvasElement) dragging = true;
  };
  const mouseup = () => {
    dragging = false;
  };
  const mouse = (e: MouseEvent) => {
    if (!document.pointerLockElement && !(dragging && (e.buttons & 1) !== 0)) return;
    mouseX += e.movementX;
    mouseY += e.movementY;
  };
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", blur);
  window.addEventListener("mousedown", mousedown);
  window.addEventListener("mouseup", mouseup);
  window.addEventListener("mousemove", mouse);
  return () => {
    window.removeEventListener("keydown", down);
    window.removeEventListener("keyup", up);
    window.removeEventListener("blur", blur);
    window.removeEventListener("mousedown", mousedown);
    window.removeEventListener("mouseup", mouseup);
    window.removeEventListener("mousemove", mouse);
  };
}

const any = (set: Set<string>, codes: string[]) => codes.some((c) => set.has(c));

/** Pure mapping, unit-tested. Screen up (W) is world -Z with the fixed camera. */
export function keyboardToInput(h: Set<string>, p: Set<string>, b: KeyBinding): PlayerInput {
  const lx = ((any(h, b.lookRight) ? 1 : 0) - (any(h, b.lookLeft) ? 1 : 0)) * 9;
  const ly = ((any(h, b.lookDown) ? 1 : 0) - (any(h, b.lookUp) ? 1 : 0)) * 7;
  return {
    moveX: (any(h, b.right) ? 1 : 0) - (any(h, b.left) ? 1 : 0),
    moveZ: (any(h, b.down) ? 1 : 0) - (any(h, b.up) ? 1 : 0),
    pick: any(p, b.pick),
    interact: any(h, b.interact),
    interactPressed: any(p, b.interact),
    dash: any(p, b.dash),
    sprint: any(h, b.dash),
    lookX: lx === 0 ? 0 : lx,
    lookY: ly === 0 ? 0 : ly,
    lookReset: any(p, b.lookReset),
    forkUp: any(h, b.forkUp),
    forkDown: any(h, b.forkDown),
  };
}

function merge(a: PlayerInput, b: PlayerInput): PlayerInput {
  const mx = a.moveX + b.moveX;
  const mz = a.moveZ + b.moveZ;
  return {
    moveX: Math.max(-1, Math.min(1, mx)),
    moveZ: Math.max(-1, Math.min(1, mz)),
    pick: a.pick || b.pick,
    interact: a.interact || b.interact,
    interactPressed: a.interactPressed || b.interactPressed,
    dash: a.dash || b.dash,
    sprint: a.sprint === true || b.sprint === true,
    lookX: (a.lookX ?? 0) + (b.lookX ?? 0),
    lookY: (a.lookY ?? 0) + (b.lookY ?? 0),
    lookReset: a.lookReset === true || b.lookReset === true,
    forkUp: a.forkUp === true || b.forkUp === true,
    forkDown: a.forkDown === true || b.forkDown === true,
    contextPressed: a.contextPressed === true || b.contextPressed === true,
    cameraToggle: a.cameraToggle === true || b.cameraToggle === true,
    ...(a.modalSelect || b.modalSelect ? { modalSelect: a.modalSelect ?? b.modalSelect } : {}),
  };
}

const padPrev: Record<number, boolean[]> = {};

export function gamepadToInput(
  pad: { axes: readonly number[]; buttons: readonly { pressed: boolean }[] },
  idx: number,
): PlayerInput {
  let x = pad.axes[0] ?? 0;
  let z = pad.axes[1] ?? 0;
  const m = Math.hypot(x, z);
  const DZ = 0.18;
  if (m < DZ) {
    x = 0;
    z = 0;
  } else {
    const s = (m - DZ) / (1 - DZ) / m;
    x *= s;
    z *= s;
  }
  const btn = (i: number) => !!pad.buttons[i]?.pressed;
  if (btn(14)) x = -1;
  if (btn(15)) x = 1;
  if (btn(12)) z = -1;
  if (btn(13)) z = 1;
  const prev = padPrev[idx] ?? [];
  const now = pad.buttons.map((b) => b.pressed);
  padPrev[idx] = now;
  const edge = (i: number) => !!now[i] && !prev[i];
  return {
    moveX: x,
    moveZ: z,
    pick: edge(0), // A
    interact: btn(2) || btn(3), // X / Y
    interactPressed: edge(2) || edge(3),
    dash: edge(1) || edge(5), // B / RB
    sprint: btn(1) || btn(5),
    lookX: Math.abs(pad.axes[2] ?? 0) > 0.16 ? (pad.axes[2] ?? 0) * 9 : 0,
    lookY: Math.abs(pad.axes[3] ?? 0) > 0.16 ? (pad.axes[3] ?? 0) * 9 : 0,
    lookReset: edge(4) || edge(10), // LB / L3
    forkUp: btn(7),
    forkDown: btn(6),
    contextPressed: edge(2),
    cameraToggle: edge(11), // R3
  };
}

export function connectedPads(): number {
  if (typeof navigator === "undefined" || !navigator.getGamepads) return 0;
  return Array.from(navigator.getGamepads()).filter(Boolean).length;
}

/** Player 1: WASD (+ arrows when solo) + pad 1. Player 2: arrows + pad 2. Players 3–4: pads 3–4. */
export function readInputs(playerCount: number): PlayerInput[] {
  const pads =
    typeof navigator !== "undefined" && navigator.getGamepads
      ? Array.from(navigator.getGamepads()).filter(Boolean)
      : [];
  const out: PlayerInput[] = [];
  for (let i = 0; i < playerCount; i++) {
    const b = BINDINGS[i];
    let inp = b
      ? keyboardToInput(held, pressed, b)
      : keyboardToInput(new Set(), new Set(), (BINDINGS[0] ?? BINDINGS[1]) as KeyBinding);
    if (playerCount === 1)
      inp = merge(inp, keyboardToInput(held, pressed, (BINDINGS[1] ?? BINDINGS[0]) as KeyBinding));
    const pad = pads[i];
    if (pad) inp = merge(inp, gamepadToInput(pad, pad.index));
    const contextKey = contextKeys[i];
    inp.contextPressed =
      inp.contextPressed === true || Boolean(contextKey && pressed.has(contextKey));
    inp.cameraToggle = inp.cameraToggle === true || (i === 0 && pressed.has("KeyC"));
    if (queuedTerminalClose.has(i)) inp.terminalClose = true;
    const queuedDispatch = queuedTerminalDispatch.get(i);
    if (queuedDispatch) inp.terminalDispatch = queuedDispatch;
    out.push(inp);
  }
  const modalSelect = queuedModalSelect ?? modalFromKeys(pressed);
  queuedModalSelect = undefined;
  queuedTerminalClose.clear();
  queuedTerminalDispatch.clear();
  if (out[0]) {
    out[0].lookX = (out[0].lookX ?? 0) + mouseX;
    out[0].lookY = (out[0].lookY ?? 0) + mouseY;
    if (modalSelect) out[0].modalSelect = modalSelect;
  }
  mouseX = 0;
  mouseY = 0;
  pressed.clear();
  return out;
}

export function clearPressed() {
  pressed.clear();
  queuedModalSelect = undefined;
  queuedTerminalClose.clear();
  queuedTerminalDispatch.clear();
  mouseX = 0;
  mouseY = 0;
}
