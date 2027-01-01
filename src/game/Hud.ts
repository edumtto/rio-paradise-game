/** On-screen overlay: how full the bag is and a hint when something can be picked up. */
export class Hud {
  readonly element: HTMLElement;
  readonly #count: HTMLElement;
  readonly #bagHint: HTMLElement;
  readonly #prompt: HTMLElement;

  constructor(container: HTMLElement) {
    this.element = document.createElement("div");
    this.element.className = "hud";

    this.#count = document.createElement("div");
    this.#count.className = "hud-count";
    this.#bagHint = document.createElement("div");
    this.#bagHint.className = "hud-bag-hint";
    this.#bagHint.textContent = "I · Bag";
    this.#prompt = document.createElement("div");
    this.#prompt.className = "hud-prompt";
    this.#prompt.hidden = true;

    this.element.append(this.#count, this.#bagHint, this.#prompt);
    container.appendChild(this.element);
    this.setShells(0, 0);
  }

  /** Shows the shells carried, and how many fit in the bag. */
  setShells(count: number, capacity: number): void {
    this.#count.textContent = `🐚 ${count} / ${capacity}`;
  }

  /** Shows a hint at the bottom of the screen, or hides it with null. */
  setPrompt(text: string | null): void {
    this.#prompt.hidden = text === null;
    if (text !== null && this.#prompt.textContent !== text) this.#prompt.textContent = text;
  }
}
