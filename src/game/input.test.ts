import { describe, expect, it } from "vitest";
import { BINDINGS, gamepadToInput, keyboardToInput } from "./input";

describe("controles", () => {
  it("W/↑ anda para o fundo da fábrica (-Z) e D/→ para a direita (+X)", () => {
    const p1 = keyboardToInput(new Set(["KeyW", "KeyD"]), new Set(), BINDINGS[0]!);
    expect(p1.moveZ).toBe(-1);
    expect(p1.moveX).toBe(1);
    const p2 = keyboardToInput(new Set(["ArrowUp", "ArrowRight"]), new Set(), BINDINGS[1]!);
    expect(p2.moveZ).toBe(-1);
    expect(p2.moveX).toBe(1);
  });

  it("três botões: Pegar/Soltar, Interagir, Dash/Arremessar", () => {
    const i = keyboardToInput(new Set(["KeyE"]), new Set(["Space", "ShiftLeft"]), BINDINGS[0]!);
    expect(i).toMatchObject({ pick: true, interact: true, dash: true });
  });

  it("controle: analógico para cima é -Z, mesmo sinal do teclado", () => {
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false }));
    const i = gamepadToInput({ axes: [0, -1], buttons }, 7);
    expect(i.moveZ).toBeLessThan(-0.9);
  });

  it("jogador 1 e 2 controlam olhar livre no teclado e controles leem analógico direito e LB/L3", () => {
    const p1Look = keyboardToInput(new Set(["KeyZ", "KeyT"]), new Set(), BINDINGS[0]!);
    expect(p1Look.lookX).toBeLessThan(0);
    expect(p1Look.lookY).toBeLessThan(0);
    const p1RightDown = keyboardToInput(new Set(["KeyX", "KeyG"]), new Set(["KeyV"]), BINDINGS[0]!);
    expect(p1RightDown.lookX).toBeGreaterThan(0);
    expect(p1RightDown.lookY).toBeGreaterThan(0);
    expect(p1RightDown.lookReset).toBe(true);

    expect(BINDINGS[1]?.lookLeft).toContain("Comma");
    expect(BINDINGS[1]?.lookRight).toContain("Period");
    const left = keyboardToInput(new Set(["Comma", "KeyI"]), new Set(), BINDINGS[1]!);
    const right = keyboardToInput(new Set(["Period", "KeyM"]), new Set(["KeyN"]), BINDINGS[1]!);
    expect(left.lookX).toBeLessThan(0);
    expect(left.lookY).toBeLessThan(0);
    expect(right.lookX).toBeGreaterThan(0);
    expect(right.lookY).toBeGreaterThan(0);
    expect(right.lookReset).toBe(true);

    const buttons = Array.from({ length: 16 }, () => ({ pressed: false }));
    buttons[3] = { pressed: true };
    buttons[4] = { pressed: true }; // LB recentraliza câmera
    buttons[11] = { pressed: true }; // R3 alterna cabine
    const pad = gamepadToInput({ axes: [0, 0, 0.75, -0.5], buttons }, 9);
    expect(pad.lookX).toBeGreaterThan(0);
    expect(pad.lookY).toBeLessThan(0);
    expect(pad.lookReset).toBe(true);
    expect(pad.cameraToggle).toBe(true);
    expect(pad.interactPressed).toBe(true);
    expect("truckPressed" in pad).toBe(false);

    // No quadro seguinte mantendo LB pressionado, lookReset não dispara de novo; L3 dispara
    buttons[10] = { pressed: true };
    const padL3 = gamepadToInput({ axes: [0, 0, 0, 0], buttons }, 9);
    expect(padL3.lookReset).toBe(true);
    const padHeld = gamepadToInput({ axes: [0, 0, 0, 0], buttons }, 9);
    expect(padHeld.lookReset).toBe(false);

    const forkInput = keyboardToInput(new Set(["KeyF"]), new Set(), BINDINGS[0]!);
    expect(forkInput.forkDown).toBe(true);
  });

  it("sprint permanece true enquanto o botão de dash é segurado no teclado ou controle", () => {
    // Segurar Q ou ShiftLeft sem novo aperto em pressed mantém sprint=true e dash=false
    const holdKey = keyboardToInput(new Set(["KeyQ"]), new Set(), BINDINGS[0]!);
    expect(holdKey.sprint).toBe(true);
    expect(holdKey.dash).toBe(false);

    const holdP2 = keyboardToInput(new Set(["KeyJ"]), new Set(), BINDINGS[1]!);
    expect(holdP2.sprint).toBe(true);
    expect(holdP2.dash).toBe(false);

    const buttons = Array.from({ length: 16 }, () => ({ pressed: false }));
    buttons[5] = { pressed: true }; // RB
    const firstPad = gamepadToInput({ axes: [0, -1], buttons }, 11);
    expect(firstPad.dash).toBe(true);
    expect(firstPad.sprint).toBe(true);

    // Quadro seguinte ainda segurando RB: dash vira false, sprint segue true
    const heldPad = gamepadToInput({ axes: [0, -1], buttons }, 11);
    expect(heldPad.dash).toBe(false);
    expect(heldPad.sprint).toBe(true);

    // Ao soltar RB, sprint volta a false
    buttons[5] = { pressed: false };
    const releasedPad = gamepadToInput({ axes: [0, -1], buttons }, 11);
    expect(releasedPad.sprint).toBe(false);
  });
});
