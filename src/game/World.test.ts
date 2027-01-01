import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { World } from "./World.ts";
import { createScenario, type Surface } from "./scenario.ts";

describe("World", () => {
  it("adds a mesh for every building in the scenario, standing on its raised block", () => {
    const world = new World(new THREE.Scene());
    const meshes = world.group.getObjectsByProperty("type", "Mesh");

    for (const { x, z, height } of world.scenario.buildings) {
      const ground = world.groundHeightAt(x, z);
      const match = meshes.find(
        (mesh) => mesh.position.x === x && mesh.position.z === z && mesh.position.y === ground + height / 2
      );
      expect(ground).toBeGreaterThan(0);
      expect(match).toBeDefined();
    }
  });

  it("exposes the scenario's bounds, colliders and spawn", () => {
    const world = new World(new THREE.Scene());

    expect(world.bounds).toBe(world.scenario.bounds);
    expect(world.colliders).toBe(world.scenario.colliders);
    expect(world.spawn).toBe(world.scenario.spawn);
  });

  it("moves the sun along with its target so shadows follow the character", () => {
    const world = new World(new THREE.Scene());
    const target = new THREE.Vector3(20, 0, 15);

    world.followTarget(target);

    expect(world.sun.target.position).toEqual(target);
    expect(world.sun.position.x).toBeGreaterThan(target.x);
    expect(world.sun.position.y).toBeGreaterThan(target.y);
  });

  it("applies the sidewalk texture with UVs tiled in world space", () => {
    const world = new World(new THREE.Scene());
    const surface = world.scenario.surfaces.find((s) => s.texture?.name === "beachSidewalk");
    expect(surface).toBeDefined();
    const { rect, texture: tile } = surface!;

    const texture = new THREE.Texture();
    world.setTexture("beachSidewalk", texture);

    const mesh = world.group
      .getObjectsByProperty("type", "Mesh")
      .find((m): m is THREE.Mesh => m instanceof THREE.Mesh && "map" in m.material && m.material.map === texture);
    expect(mesh).toBeDefined();

    // One tile spans the sidewalk's depth and repeats along its length.
    const uv = mesh!.geometry.getAttribute("uv");
    const position = mesh!.geometry.getAttribute("position");
    for (let i = 0; i < uv.count; i++) {
      expect(uv.getX(i)).toBeCloseTo(position.getX(i) / tile!.tileWidth);
      expect(uv.getY(i)).toBeCloseTo((position.getZ(i) - rect.minZ) / tile!.tileDepth);
    }
    expect(tile!.tileDepth).toBeCloseTo(rect.maxZ - rect.minZ);

    expect((mesh!.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xffffff);
    expect(texture.wrapS).toBe(THREE.RepeatWrapping);
  });

  it("covers the median with generated cobblestones that tile both ways", () => {
    const world = new World(new THREE.Scene());
    const cobbles = world.scenario.surfaces.filter((s) => s.texture?.name === "cobblestone");
    expect(cobbles.length).toBe(1);

    const mesh = world.group
      .getObjectsByProperty("type", "Mesh")
      .find((m): m is THREE.Mesh => m instanceof THREE.Mesh && "map" in m.material && m.material.map instanceof THREE.DataTexture);
    const map = (mesh!.material as THREE.MeshStandardMaterial).map!;

    expect(map.wrapS).toBe(THREE.RepeatWrapping);
    expect(map.wrapT).toBe(THREE.RepeatWrapping);
  });

  it("textures the curb faces with cement tiled along the curb", () => {
    const world = new World(new THREE.Scene());
    const curbs = world.group
      .getObjectsByProperty("type", "Mesh")
      .filter((m): m is THREE.Mesh => m instanceof THREE.Mesh && m.geometry instanceof THREE.BoxGeometry && "map" in m.material && m.material.map !== null);

    expect(curbs.length).toBe(world.scenario.platforms.length);

    // On the street-facing side, U runs along the curb and V up it, in tiles.
    const { geometry } = curbs[0]!;
    const tile = world.scenario.platforms[0]!.texture!;
    const position = geometry.getAttribute("position");
    const uv = geometry.getAttribute("uv");
    const normal = geometry.getAttribute("normal");
    const i = Array.from({ length: normal.count }, (_, i) => i).find((i) => normal.getZ(i) === 1)!;

    expect(uv.getX(i)).toBeCloseTo(position.getX(i) / tile.tileWidth);
    expect(uv.getY(i)).toBeCloseTo(position.getY(i) / tile.tileDepth);
  });

  it("turns a texture to run along Z when asked, as on curbs crossing the street", () => {
    const surface: Surface = {
      rect: { minX: 2, maxX: 2.2, minZ: 0, maxZ: 4 },
      color: 0x888888,
      elevation: 0.2,
      texture: { name: "cement", tileWidth: 1, tileDepth: 1, widthAxis: "z" },
    };
    const world = new World(new THREE.Scene(), { ...createScenario(), surfaces: [surface] });
    const mesh = world.group
      .getObjectsByProperty("type", "Mesh")
      .find((m): m is THREE.Mesh => m instanceof THREE.Mesh && Math.abs(m.geometry.getAttribute("position").getY(0) - 0.2) < 1e-6)!;

    const position = mesh.geometry.getAttribute("position");
    const uv = mesh.geometry.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) {
      expect(uv.getX(i)).toBeCloseTo(position.getZ(i));
      expect(uv.getY(i)).toBeCloseTo(position.getX(i) - surface.rect.minX);
    }
  });

  it("fades a building that hides the character from the camera, and only that one", () => {
    const world = new World(new THREE.Scene());
    const building = world.scenario.buildings[0]!;
    const materialOf = ({ x, z }: { x: number; z: number }) =>
      (world.group.getObjectsByProperty("type", "Mesh") as THREE.Mesh[]).find(
        (m) => m.position.x === x && m.position.z === z && m.geometry instanceof THREE.BoxGeometry
      )!.material as THREE.MeshStandardMaterial;

    // Character just behind the building (toward the sea), camera high in front of it.
    const target = new THREE.Vector3(building.x, 1, building.z - building.depth / 2 - 1);
    const eye = new THREE.Vector3(building.x, 3, building.z + building.depth / 2 + 3);

    for (let i = 0; i < 60; i++) world.fadeOccluders(eye, target, 1 / 60);
    expect(materialOf(building).opacity).toBeLessThan(0.5);
    expect(materialOf(building).transparent).toBe(true);
    expect(materialOf(world.scenario.buildings.at(-1)!).opacity).toBe(1);

    const clear = new THREE.Vector3(target.x, 10, target.z - 5);
    for (let i = 0; i < 60; i++) world.fadeOccluders(clear, target, 1 / 60);
    expect(materialOf(building).opacity).toBe(1);
    expect(materialOf(building).transparent).toBe(false);
  });

  it("builds the sand as a sloping, vertex-colored mesh that runs on under the sea", () => {
    const world = new World(new THREE.Scene());
    const sand = (world.group.getObjectsByProperty("type", "Mesh") as THREE.Mesh[]).find((m) =>
      Boolean((m.material as THREE.MeshStandardMaterial).vertexColors)
    )!;
    sand.geometry.computeBoundingBox();
    const { min, max } = sand.geometry.boundingBox!;

    expect(max.y).toBeCloseTo(0);
    expect(max.z).toBeCloseTo(world.scenario.beach.backZ);
    expect(min.z).toBeLessThan(world.scenario.beach.shorelineZ);
    expect(min.y).toBeLessThan(-world.scenario.beach.drop);
    // Faces point up, so the sand isn't culled from above.
    expect(sand.geometry.getAttribute("normal").getY(0)).toBeGreaterThan(0.9);
  });

  it("stands the umbrellas on the sloping sand", () => {
    const world = new World(new THREE.Scene());
    const roots = world.umbrellas.group.children;
    expect(roots.length).toBe(world.scenario.umbrellas.length);

    world.scenario.umbrellas.forEach(({ x, z }, i) => {
      expect(roots[i]!.position.x).toBe(x);
      expect(roots[i]!.position.z).toBe(z);
      expect(roots[i]!.position.y).toBeCloseTo(world.groundHeightAt(x, z));
    });
  });

  it("lays the shells on the sand, where they can be picked up", () => {
    const world = new World(new THREE.Scene());
    const { shells } = world;
    const spec = shells.specs[0]!;

    expect(shells.group.children).toHaveLength(shells.specs.length);
    expect(shells.group.children[0]!.position.y).toBeCloseTo(world.groundHeightAt(spec.x, spec.z));
    expect(shells.nearest(spec.x, spec.z, 0.1)).toBe(0);
  });
});
