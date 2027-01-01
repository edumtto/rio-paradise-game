import { describe, expect, it } from "vitest";
import { InputController } from "./InputController.ts";

function press(target: EventTarget, code: string, type: "keydown" | "keyup" = "keydown"): void {
  target.dispatchEvent(Object.assign(new Event(type), { code }));
}

describe("InputController", () => {
  it("returns a zero vector when no key is pressed", () => {
    const input = new InputController(new EventTarget());

    expect(input.getMoveVector()).toEqual({ x: 0, z: 0 });
  });

  it("maps WASD and arrow keys to directions", () => {
    const target = new EventTarget();
    const input = new InputController(target);

    press(target, "KeyW");
    expect(input.getMoveVector()).toEqual({ x: 0, z: -1 });

    press(target, "KeyW", "keyup");
    press(target, "ArrowRight");
    expect(input.getMoveVector()).toEqual({ x: 1, z: 0 });
  });

  it("normalizes diagonal movement", () => {
    const target = new EventTarget();
    const input = new InputController(target);

    press(target, "KeyS");
    press(target, "KeyA");
    const { x, z } = input.getMoveVector();

    expect(Math.hypot(x, z)).toBeCloseTo(1);
    expect(x).toBeLessThan(0);
    expect(z).toBeGreaterThan(0);
  });

  it("cancels out opposite keys", () => {
    const target = new EventTarget();
    const input = new InputController(target);

    press(target, "KeyA");
    press(target, "KeyD");

    expect(input.getMoveVector()).toEqual({ x: 0, z: 0 });
  });

  it("runs while either Shift key is held", () => {
    const target = new EventTarget();
    const input = new InputController(target);
    expect(input.isRunning).toBe(false);

    press(target, "ShiftLeft");
    expect(input.isRunning).toBe(true);

    press(target, "ShiftLeft", "keyup");
    press(target, "ShiftRight");
    expect(input.isRunning).toBe(true);

    press(target, "ShiftRight", "keyup");
    expect(input.isRunning).toBe(false);
  });

  it("reports each press of E or Space once, ignoring key repeat", () => {
    const target = new EventTarget();
    const input = new InputController(target);

    expect(input.takeInteract()).toBe(false);

    press(target, "KeyE");
    press(target, "KeyE"); // auto-repeat while held
    expect(input.takeInteract()).toBe(true);
    expect(input.takeInteract()).toBe(false);

    press(target, "KeyE", "keyup");
    press(target, "Space");
    expect(input.takeInteract()).toBe(true);
  });

  it("reads I (inventory) and Escape (back) once per press, separately from interact", () => {
    const target = new EventTarget();
    const input = new InputController(target);

    press(target, "KeyI");
    press(target, "KeyI"); // auto-repeat while held
    expect(input.takeInteract()).toBe(false);
    expect(input.takeInventory()).toBe(true);
    expect(input.takeInventory()).toBe(false);

    press(target, "Escape");
    expect(input.takeBack()).toBe(true);
    expect(input.takeBack()).toBe(false);
  });
});
