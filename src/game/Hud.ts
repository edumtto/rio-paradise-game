/** On-screen overlay: the shell count and a hint when something can be picked up. */
export class Hud {
  readonly element: HTMLElement;
  readonly #count: HTMLElement;
  readonly #prompt: HTMLElement;

  constructor(container: HTMLElement) {
    this.element = document.createElement("div");
    this.element.className = "hud";

    this.#count = document.createElement("div");
    this.#count.className = "hud-count";
    this.#prompt = document.createElement("div");
    this.#prompt.className = "hud-prompt";
    this.#prompt.hidden = true;

    this.element.append(this.#count, this.#prompt);
    container.appendChild(this.element);
    this.setShells(0);
  }

  setShells(count: number): void {
    this.#count.textContent = `🐚 ${count}`;
  }

  /** Shows a hint at the bottom of the screen, or hides it with null. */
  setPrompt(text: string | null): void {
    this.#prompt.hidden = text === null;
    if (text !== null && this.#prompt.textContent !== text) this.#prompt.textContent = text;
  }
}
