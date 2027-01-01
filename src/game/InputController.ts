type Action = "up" | "down" | "left" | "right" | "run" | "interact" | "inventory" | "back";

/** Actions that happen once per key press rather than while the key is held. */
const ONE_SHOT: ReadonlySet<Action> = new Set<Action>(["interact", "inventory", "back"]);

/** Normalized movement direction on the XZ plane. */
export interface MoveVector {
  x: number;
  z: number;
}

const KEY_TO_ACTION: Record<string, Action> = {
  KeyW: "up",
  ArrowUp: "up",
  KeyS: "down",
  ArrowDown: "down",
  KeyA: "left",
  ArrowLeft: "left",
  KeyD: "right",
  ArrowRight: "right",
  ShiftLeft: "run",
  ShiftRight: "run",
  KeyE: "interact",
  Space: "interact",
  KeyI: "inventory",
  Escape: "back",
};

export class InputController {
  readonly actions: Record<Action, boolean> = {
    up: false,
    down: false,
    left: false,
    right: false,
    run: false,
    interact: false,
    inventory: false,
    back: false,
  };

  /** One-shot actions pressed since they were last read with `#take`. */
  readonly #pressed = new Set<Action>();

  // The event target is injectable so tests can drive input without a browser.
  constructor(target: EventTarget = window) {
    target.addEventListener("keydown", (event) => this.#setAction(event as KeyboardEvent, true));
    target.addEventListener("keyup", (event) => this.#setAction(event as KeyboardEvent, false));
  }

  #setAction(event: KeyboardEvent, value: boolean): void {
    const action = KEY_TO_ACTION[event.code];
    if (!action) return;
    // Holding the key down repeats keydown; only the first one counts as a press.
    if (ONE_SHOT.has(action) && value && !this.actions[action]) this.#pressed.add(action);
    this.actions[action] = value;
  }

  #take(action: Action): boolean {
    return this.#pressed.delete(action);
  }

  /** Whether an interact key (E or Space) was pressed since the last call. */
  takeInteract(): boolean {
    return this.#take("interact");
  }

  /** Whether I, which opens and closes the inventory, was pressed since the last call. */
  takeInventory(): boolean {
    return this.#take("inventory");
  }

  /** Whether Escape, which closes menus, was pressed since the last call. */
  takeBack(): boolean {
    return this.#take("back");
  }

  /** Whether a Shift key is held to run. */
  get isRunning(): boolean {
    return this.actions.run;
  }

  /** Movement vector on the XZ plane, normalized. x: left/right, z: forward/back. */
  getMoveVector(): MoveVector {
    const x = (this.actions.right ? 1 : 0) - (this.actions.left ? 1 : 0);
    const z = (this.actions.down ? 1 : 0) - (this.actions.up ? 1 : 0);

    const length = Math.hypot(x, z);
    if (length === 0) return { x: 0, z: 0 };

    return { x: x / length, z: z / length };
  }
}
