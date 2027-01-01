import { describe, expect, it, vi } from "vitest";
import { Inventory } from "./Inventory.ts";

const cockle = { id: "cockle", name: "Cockle" };
const clam = { id: "clam", name: "Clam" };

describe("Inventory", () => {
  it("starts with every slot empty", () => {
    const inventory = new Inventory(4, 3);

    expect(inventory.slots).toEqual([null, null, null, null]);
    expect(inventory.total).toBe(0);
  });

  it("stacks the same item in one slot up to the limit, then starts another", () => {
    const inventory = new Inventory(4, 3);
    for (let i = 0; i < 4; i++) inventory.add(cockle);

    expect(inventory.slots[0]).toEqual({ item: cockle, count: 3 });
    expect(inventory.slots[1]).toEqual({ item: cockle, count: 1 });
    expect(inventory.count("cockle")).toBe(4);
  });

  it("puts different items in their own slots", () => {
    const inventory = new Inventory(4, 3);
    inventory.add(cockle);
    inventory.add(clam);
    inventory.add(cockle);

    expect(inventory.slots[0]).toEqual({ item: cockle, count: 2 });
    expect(inventory.slots[1]).toEqual({ item: clam, count: 1 });
    expect(inventory.total).toBe(3);
  });

  it("refuses items once every slot is full", () => {
    const inventory = new Inventory(2, 2);
    for (let i = 0; i < 4; i++) expect(inventory.add(cockle)).toBe(true);

    expect(inventory.canAdd(cockle)).toBe(false);
    expect(inventory.add(cockle)).toBe(false);
    expect(inventory.total).toBe(4);
  });

  it("still takes an item that tops up a stack when there's no empty slot", () => {
    const inventory = new Inventory(2, 3);
    inventory.add(cockle);
    inventory.add(clam);

    expect(inventory.canAdd(cockle)).toBe(true);
    expect(inventory.canAdd({ id: "scallop", name: "Scallop" })).toBe(false);
  });

  it("removes items from a slot and empties it when the last one goes", () => {
    const inventory = new Inventory(2, 3);
    inventory.add(cockle);
    inventory.add(cockle);

    expect(inventory.remove(0)).toBe(1);
    expect(inventory.slots[0]).toEqual({ item: cockle, count: 1 });
    expect(inventory.remove(0, 5)).toBe(1);
    expect(inventory.slots[0]).toBeNull();
    expect(inventory.remove(0)).toBe(0);
  });

  it("fills a freed slot again", () => {
    const inventory = new Inventory(1, 1);
    inventory.add(cockle);
    inventory.remove(0);

    expect(inventory.add(clam)).toBe(true);
    expect(inventory.slots[0]).toEqual({ item: clam, count: 1 });
  });

  it("tells listeners when its contents change", () => {
    const inventory = new Inventory(1, 1);
    const listener = vi.fn();
    const stop = inventory.onChange(listener);

    inventory.add(cockle);
    inventory.add(cockle); // no room: nothing changes
    inventory.remove(0);
    stop();
    inventory.add(cockle);

    expect(listener).toHaveBeenCalledTimes(2);
  });
});
