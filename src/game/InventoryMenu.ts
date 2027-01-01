import type * as THREE from "three";
import { CharacterPreview } from "./CharacterPreview.ts";
import type { Inventory } from "./Inventory.ts";
import { itemIcon } from "./itemIcons.ts";

/**
 * The bag: a panel over the middle of the screen with the character on one
 * side and the inventory's slots on the other. Selecting a slot shows what's
 * in it and lets the player throw one away to make room.
 */
export class InventoryMenu {
  readonly element: HTMLElement;
  readonly preview = new CharacterPreview();
  readonly #inventory: Inventory;
  readonly #panel: HTMLElement;
  readonly #usage: HTMLElement;
  readonly #slots: HTMLButtonElement[];
  readonly #details: HTMLElement;
  #selected = 0;

  constructor(container: HTMLElement, inventory: Inventory) {
    this.#inventory = inventory;

    this.element = document.createElement("div");
    this.element.className = "inventory-overlay";
    this.element.hidden = true;
    // Clicking the dimmed game around the panel closes it.
    this.element.addEventListener("pointerdown", (event) => {
      if (event.target === this.element) this.close();
    });

    this.#panel = document.createElement("div");
    this.#panel.className = "inventory-panel";
    this.#panel.setAttribute("role", "dialog");
    this.#panel.setAttribute("aria-label", "Bag");
    this.#panel.tabIndex = -1;

    const header = document.createElement("header");
    header.className = "inventory-header";
    const title = document.createElement("h2");
    title.textContent = "Bag";
    this.#usage = document.createElement("span");
    this.#usage.className = "inventory-usage";
    const close = document.createElement("button");
    close.className = "inventory-close";
    close.type = "button";
    close.setAttribute("aria-label", "Close");
    close.textContent = "×";
    close.addEventListener("click", () => this.close());
    header.append(title, this.#usage, close);

    const previewFrame = document.createElement("div");
    previewFrame.className = "inventory-preview";
    previewFrame.append(this.preview.canvas);

    const grid = document.createElement("div");
    grid.className = "inventory-grid";
    this.#slots = inventory.slots.map((_, index) => {
      const slot = document.createElement("button");
      slot.type = "button";
      slot.className = "inventory-slot";
      slot.addEventListener("click", () => this.#select(index));
      grid.append(slot);
      return slot;
    });

    this.#details = document.createElement("div");
    this.#details.className = "inventory-details";

    const side = document.createElement("div");
    side.className = "inventory-side";
    side.append(grid, this.#details);

    const body = document.createElement("div");
    body.className = "inventory-body";
    body.append(previewFrame, side);

    const footer = document.createElement("footer");
    footer.className = "inventory-footer";
    footer.textContent = "Press I or Esc to close";

    this.#panel.append(header, body, footer);
    this.element.append(this.#panel);
    container.append(this.element);

    inventory.onChange(() => this.#render());
    window.addEventListener("resize", () => {
      if (this.isOpen) this.preview.resize();
    });
    this.#render();
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  open(): void {
    if (this.isOpen) return;
    this.element.hidden = false;
    this.preview.resize(); // the canvas has no size while hidden
    this.#render();
    this.#panel.focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.element.hidden = true;
    // Give the keyboard back to the game: a focused button would eat Space.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  /** Shows a copy of the character model next to the slots. */
  setModel(model: THREE.Object3D, clips: readonly THREE.AnimationClip[]): void {
    this.preview.setModel(model, clips);
  }

  /** Animates the character preview; only does work while the menu is open. */
  update(delta: number): void {
    if (this.isOpen) this.preview.update(delta);
  }

  #select(index: number): void {
    this.#selected = index;
    this.#render();
  }

  #render(): void {
    const inventory = this.#inventory;
    const used = inventory.slots.filter((stack) => stack !== null).length;
    this.#usage.textContent = `${used} / ${inventory.capacity} slots`;

    inventory.slots.forEach((stack, index) => {
      const slot = this.#slots[index]!;
      slot.classList.toggle("selected", index === this.#selected);
      slot.classList.toggle("empty", stack === null);
      slot.setAttribute("aria-label", stack ? `${stack.item.name}, ${stack.count}` : "Empty slot");
      slot.setAttribute("aria-pressed", String(index === this.#selected));
      slot.innerHTML = stack
        ? `${itemIcon(stack.item.id)}${stack.count > 1 ? `<span class="inventory-count">${stack.count}</span>` : ""}`
        : "";
    });

    const stack = inventory.slots[this.#selected];
    this.#details.replaceChildren();
    if (!stack) {
      const hint = document.createElement("p");
      hint.className = "inventory-hint";
      hint.textContent =
        used === inventory.capacity
          ? "Your bag is full. Throw something away to make room."
          : `Pick up shells on the beach with E. Each slot holds up to ${inventory.maxStack} of a kind.`;
      this.#details.append(hint);
      return;
    }
    const name = document.createElement("h3");
    name.textContent = stack.item.name;
    const count = document.createElement("p");
    count.textContent = `${stack.count} of ${inventory.maxStack} in this slot`;
    const discard = document.createElement("button");
    discard.type = "button";
    discard.className = "inventory-discard";
    discard.textContent = "Throw one away";
    discard.addEventListener("click", () => inventory.remove(this.#selected));
    this.#details.append(name, count, discard);
  }
}
