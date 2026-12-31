import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { beachHeightAt, sandColorAt } from "./beach.ts";
import { createCementPixels, createCobblestonePixels, createSandPixels } from "./proceduralTextures.ts";
import { boxBlocks, fadeOccluders, type Occluder } from "./occlusion.ts";
import { PalmTrees } from "./palmTree.ts";
import { Sea } from "./Sea.ts";
import { createProceduralTexture } from "./textures.ts";
import type { AABB } from "./collision.ts";
import {
  COLORS,
  createScenario,
  groundHeightAt,
  type Platform,
  type Scenario,
  type Surface,
  type SurfaceTexture,
} from "./scenario.ts";

/** Offset of the sun from the point it lights, so shadows fall the same way everywhere. */
const SUN_OFFSET = new THREE.Vector3(15, 30, 10);
const SHADOW_EXTENT = 30;
/** Ground strips run this far past the walkable area, into the fog. */
const VISUAL_MARGIN = 30;
/** Grid spacing of the sand mesh: coarse along the beach, fine across its slope. */
const SAND_STEP_X = 2;
const SAND_STEP_Z = 0.5;
/** How far the sand continues under the water. */
const SAND_UNDERWATER = 10;
/** Sand covered by one repeat of the grain texture. */
const SAND_TILE = 2;
/** The sea runs on past the sand along the beach, out to the horizon. */
const SEA_EXTRA_COLUMNS = 60;

/** The mosaic image only tiles left to right; the generated textures tile both ways. */
const WRAP_Z: Record<SurfaceTexture["name"], THREE.Wrapping> = {
  beachSidewalk: THREE.ClampToEdgeWrapping,
  cobblestone: THREE.RepeatWrapping,
  cement: THREE.RepeatWrapping,
};

export class World {
  readonly group = new THREE.Group();
  readonly scenario: Scenario;
  readonly sun: THREE.DirectionalLight;
  readonly palms: PalmTrees;
  readonly sea: Sea;
  /** Buildings and palm crowns, which fade while they hide the character. */
  readonly #occluders: Occluder[] = [];

  // Many meshes share a color, so they share one material too.
  readonly #materials = new Map<number, THREE.MeshStandardMaterial>();
  // Textured surfaces get their own material, which shows its color until setTexture.
  readonly #texturedMaterials = new Map<SurfaceTexture["name"], THREE.MeshStandardMaterial>();

  constructor(scene: THREE.Scene, scenario: Scenario = createScenario()) {
    this.scenario = scenario;

    this.sea = this.#createSea();
    this.group.add(this.#createBaseGround(), this.#createSand(), this.sea.mesh);
    this.group.add(this.#createPlatforms(scenario.platforms));
    this.group.add(this.#createSurfaces(scenario.surfaces));
    this.setTexture("cobblestone", createProceduralTexture(createCobblestonePixels));
    this.setTexture("cement", createProceduralTexture(createCementPixels));
    this.palms = new PalmTrees(scenario.palms, (x, z) => this.groundHeightAt(x, z));
    this.#occluders.push(...this.palms.occluders);
    this.group.add(this.#createBuildings(), this.#createBeachProps());

    this.sun = this.#createSun();
    this.group.add(new THREE.AmbientLight(0xffffff, 0.7), this.sun, this.sun.target);

    scene.add(this.group);
  }

  get bounds(): AABB {
    return this.scenario.bounds;
  }

  get colliders(): readonly AABB[] {
    return this.scenario.colliders;
  }

  get spawn(): { x: number; z: number } {
    return this.scenario.spawn;
  }

  groundHeightAt(x: number, z: number): number {
    return groundHeightAt(this.scenario, x, z);
  }

  /**
   * Keeps the sun's shadow camera centered on a point (usually the character),
   * so a small, sharp shadow map is enough for a large world.
   */
  /** Fades buildings and palm crowns that hide `target` from `eye`, and restores the rest. */
  fadeOccluders(eye: THREE.Vector3, target: THREE.Vector3, delta: number): void {
    fadeOccluders(this.#occluders, eye, target, delta);
  }

  /** Animates what moves on its own: the waves and the palm fronds in the wind. */
  update(delta: number): void {
    this.sea.update(delta);
    this.palms.update(delta);
  }

  followTarget(position: THREE.Vector3): void {
    this.sun.position.copy(position).add(SUN_OFFSET);
    this.sun.target.position.copy(position);
  }

  /** Applies a texture to every surface using it, tiled as the scenario says. */
  setTexture(name: SurfaceTexture["name"], texture: THREE.Texture): void {
    const material = this.#texturedMaterials.get(name);
    if (!material) return;

    // Clamping Z on textures that don't tile that way keeps strip edges from bleeding.
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = WRAP_Z[name];
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8; // the renderer clamps it to what the GPU supports
    texture.needsUpdate = true;

    material.map = texture;
    material.color.set(0xffffff);
    material.needsUpdate = true;
  }

  #material(color: number): THREE.MeshStandardMaterial {
    let material = this.#materials.get(color);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color });
      this.#materials.set(color, material);
    }
    return material;
  }

  /** Asphalt under the whole city; streets are wherever nothing covers it. */
  #createBaseGround(): THREE.Mesh {
    const { minX, maxX, maxZ } = this.scenario.bounds;
    return this.#createSurface(
      { minX: minX - VISUAL_MARGIN, maxX: maxX + VISUAL_MARGIN, minZ: this.scenario.beach.backZ, maxZ: maxZ + VISUAL_MARGIN },
      COLORS.asphalt,
      0
    );
  }

  #texturedMaterial(name: SurfaceTexture["name"], color: number): THREE.MeshStandardMaterial {
    let material = this.#texturedMaterials.get(name);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color });
      this.#texturedMaterials.set(name, material);
    }
    return material;
  }

  /**
   * Merges surfaces that share a color, elevation and texture into one mesh,
   * so the many lane markings cost a single draw call.
   */
  #createSurfaces(surfaces: readonly Surface[]): THREE.Group {
    const byLayer = new Map<string, { material: THREE.Material; geometries: THREE.BufferGeometry[] }>();

    for (const { rect, color, elevation, texture } of surfaces) {
      const key = `${color}:${elevation}:${texture?.name ?? ""}`;
      const material = texture ? this.#texturedMaterial(texture.name, color) : this.#material(color);
      const layer = byLayer.get(key) ?? { material, geometries: [] };
      byLayer.set(key, layer);

      const width = rect.maxX - rect.minX;
      const depth = rect.maxZ - rect.minZ;
      const geometry = new THREE.PlaneGeometry(width, depth);
      geometry.rotateX(-Math.PI / 2);
      geometry.translate(rect.minX + width / 2, elevation, rect.minZ + depth / 2);
      if (texture) setTileUVs(geometry, rect, texture);
      layer.geometries.push(geometry);
    }

    const group = new THREE.Group();
    for (const { material, geometries } of byLayer.values()) {
      const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    return group;
  }

  /**
   * The sand as a grid following the beach's slope, colored by zone through
   * vertex colors with the grain texture on top, and running on under the sea.
   */
  #createSand(): THREE.Mesh {
    const { beach, bounds } = this.scenario;
    const minX = bounds.minX - VISUAL_MARGIN;
    const columns = Math.ceil((bounds.maxX - bounds.minX + 2 * VISUAL_MARGIN) / SAND_STEP_X);
    const rows = Math.ceil((beach.backZ - beach.shorelineZ + SAND_UNDERWATER) / SAND_STEP_Z);

    const positions: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const color = new THREE.Color();

    for (let row = 0; row <= rows; row++) {
      const z = beach.backZ - row * SAND_STEP_Z;
      for (let column = 0; column <= columns; column++) {
        const x = minX + column * SAND_STEP_X;
        positions.push(x, beachHeightAt(beach, z), z);
        uvs.push(x / SAND_TILE, z / SAND_TILE);
        // Zone colors are sRGB; vertex colors are blended in linear space.
        const [r, g, b] = sandColorAt(beach, x, z);
        color.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
        colors.push(color.r, color.g, color.b);
      }
    }

    const width = columns + 1;
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const a = row * width + column;
        // Rows run toward the sea (-Z), so this winding faces up.
        indices.push(a, a + 1, a + width, a + 1, a + width + 1, a + width);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    const grain = createProceduralTexture(createSandPixels);
    grain.wrapS = THREE.RepeatWrapping;
    grain.wrapT = THREE.RepeatWrapping;
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: grain, vertexColors: true }));
    mesh.receiveShadow = true;
    return mesh;
  }

  /** The sea on the same columns and rows as the sand, so the wash lies right on it. */
  #createSea(): Sea {
    const { beach, bounds } = this.scenario;
    const sandColumns = Math.ceil((bounds.maxX - bounds.minX + 2 * VISUAL_MARGIN) / SAND_STEP_X);
    return new Sea(beach, {
      minX: bounds.minX - VISUAL_MARGIN - SEA_EXTRA_COLUMNS * SAND_STEP_X,
      stepX: SAND_STEP_X,
      columns: sandColumns + 2 * SEA_EXTRA_COLUMNS,
      stepZ: SAND_STEP_Z,
    });
  }

  /** Boxes for the raised ground; their sides are the curbs, surfaces cover their tops. */
  #createPlatforms(platforms: readonly Platform[]): THREE.Group {
    const group = new THREE.Group();

    for (const { rect, height, color, texture } of platforms) {
      const width = rect.maxX - rect.minX;
      const depth = rect.maxZ - rect.minZ;
      const geometry = new THREE.BoxGeometry(width, height, depth);
      geometry.translate(rect.minX + width / 2, height / 2, rect.minZ + depth / 2);
      if (texture) setBoxUVs(geometry, texture);

      const material = texture ? this.#texturedMaterial(texture.name, color) : this.#material(color);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    return group;
  }

  #createSurface(rect: AABB, color: number, elevation: number): THREE.Mesh {
    const width = rect.maxX - rect.minX;
    const depth = rect.maxZ - rect.minZ;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), this.#material(color));

    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(rect.minX + width / 2, elevation, rect.minZ + depth / 2);
    mesh.receiveShadow = true;

    return mesh;
  }

  #createBox(width: number, height: number, depth: number, color: number): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), this.#material(color));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  #createBuildings(): THREE.Group {
    const group = new THREE.Group();

    for (const { x, z, width, depth, height, color } of this.scenario.buildings) {
      // Buildings stand on the raised block around them. Each has its own
      // material so it can fade alone while it hides the character.
      const ground = this.groundHeightAt(x, z);
      const material = new THREE.MeshStandardMaterial({ color });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
      mesh.position.set(x, ground + height / 2, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);

      const box = new THREE.Box3(
        new THREE.Vector3(x - width / 2, ground, z - depth / 2),
        new THREE.Vector3(x + width / 2, ground + height, z + depth / 2)
      );
      this.#occluders.push({ materials: [material], blocks: boxBlocks(box) });
    }

    return group;
  }

  #createBeachProps(): THREE.Group {
    const group = new THREE.Group();

    group.add(this.palms.group);

    for (const { x, z, color } of this.scenario.umbrellas) {
      const ground = this.groundHeightAt(x, z);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 4), this.#material(COLORS.kiosk));
      pole.position.set(x, ground + 1.1, z);

      const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.3, 0.6, 8), this.#material(color));
      canopy.position.set(x, ground + 2.3, z);
      canopy.castShadow = true;

      group.add(pole, canopy);
    }

    for (const { x, z, roofColor } of this.scenario.kiosks) {
      const ground = this.groundHeightAt(x, z);

      const body = this.#createBox(2, 2.4, 2, COLORS.kiosk);
      body.position.set(x, ground + 1.2, z);

      const roof = this.#createBox(3, 0.3, 3, roofColor);
      roof.position.set(x, ground + 2.55, z);

      group.add(body, roof);
    }

    return group;
  }

  #createSun(): THREE.DirectionalLight {
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.copy(SUN_OFFSET);
    sun.castShadow = true;

    const camera = sun.shadow.camera;
    camera.left = -SHADOW_EXTENT;
    camera.right = SHADOW_EXTENT;
    camera.top = SHADOW_EXTENT;
    camera.bottom = -SHADOW_EXTENT;
    camera.near = 1;
    camera.far = 80;
    sun.shadow.mapSize.set(2048, 2048);

    return sun;
  }
}

/** UVs from world X/Z, so the image keeps its size however large the surface is. */
function setTileUVs(geometry: THREE.BufferGeometry, rect: AABB, texture: SurfaceTexture): void {
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");

  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    if (texture.widthAxis === "z") {
      uv.setXY(i, z / texture.tileWidth, (x - rect.minX) / texture.tileDepth);
    } else {
      uv.setXY(i, x / texture.tileWidth, (z - rect.minZ) / texture.tileDepth);
    }
  }
  uv.needsUpdate = true;
}

/** World-space UVs on each face of a box: X along it where possible, Y up on the sides. */
function setBoxUVs(geometry: THREE.BufferGeometry, texture: SurfaceTexture): void {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const uv = geometry.getAttribute("uv");

  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const [u, v] =
      Math.abs(normal.getY(i)) > 0.5 ? [x, z] : Math.abs(normal.getX(i)) > 0.5 ? [z, y] : [x, y];
    uv.setXY(i, u / texture.tileWidth, v / texture.tileDepth);
  }
  uv.needsUpdate = true;
}
