/** Something the character can carry. Items with the same id stack in one slot. */
export interface InventoryItem {
  id: string;
  name: string;
}

export interface InventoryStack {
  readonly item: InventoryItem;
  readonly count: number;
}

/** A bag with a fixed number of slots; each slot holds up to `maxStack` of one item. */
export class Inventory {
  readonly capacity: number;
  readonly maxStack: number;
  readonly #slots: (InventoryStack | null)[];
  readonly #listeners = new Set<() => void>();

  constructor(capacity: number, maxStack: number) {
    if (capacity < 1 || maxStack < 1) throw new Error("An inventory needs at least one slot holding one item");
    this.capacity = capacity;
    this.maxStack = maxStack;
    this.#slots = new Array<InventoryStack | null>(capacity).fill(null);
  }

  /** Each slot's stack, or null when it's empty. */
  get slots(): readonly (InventoryStack | null)[] {
    return this.#slots;
  }

  /** How many items the bag holds in all. */
  get total(): number {
    return this.#slots.reduce((sum, stack) => sum + (stack?.count ?? 0), 0);
  }

  /** How many of an item the bag holds. */
  count(id: string): number {
    return this.#slots.reduce((sum, stack) => sum + (stack?.item.id === id ? stack.count : 0), 0);
  }

  /** Whether there's room for one more of an item: a stack of it that isn't full, or an empty slot. */
  canAdd(item: InventoryItem): boolean {
    return this.#slotFor(item) !== -1;
  }

  /** Adds one of an item, topping up an existing stack first. Returns false when there's no room. */
  add(item: InventoryItem): boolean {
    const index = this.#slotFor(item);
    if (index === -1) return false;
    const stack = this.#slots[index];
    this.#slots[index] = { item: stack?.item ?? item, count: (stack?.count ?? 0) + 1 };
    this.#changed();
    return true;
  }

  /** Takes up to `count` items out of a slot and returns how many were taken. */
  remove(index: number, count = 1): number {
    const stack = this.#slots[index];
    if (!stack || count < 1) return 0;
    const taken = Math.min(count, stack.count);
    this.#slots[index] = stack.count > taken ? { item: stack.item, count: stack.count - taken } : null;
    this.#changed();
    return taken;
  }

  /** Calls `listener` whenever the contents change; returns a function that stops it. */
  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #slotFor(item: InventoryItem): number {
    const stacking = this.#slots.findIndex((stack) => stack?.item.id === item.id && stack.count < this.maxStack);
    return stacking !== -1 ? stacking : this.#slots.indexOf(null);
  }

  #changed(): void {
    for (const listener of this.#listeners) listener();
  }
}
