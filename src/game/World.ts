import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { AABB } from "./collision.ts";
import { COLORS, createScenario, type Scenario, type Surface } from "./scenario.ts";

/** Offset of the sun from the point it lights, so shadows fall the same way everywhere. */
const SUN_OFFSET = new THREE.Vector3(15, 30, 10);
const SHADOW_EXTENT = 30;

export class World {
  readonly group = new THREE.Group();
  readonly scenario: Scenario;
  readonly sun: THREE.DirectionalLight;

  // Many meshes share a color, so they share one material too.
  readonly #materials = new Map<number, THREE.MeshStandardMaterial>();

  constructor(scene: THREE.Scene, scenario: Scenario = createScenario()) {
    this.scenario = scenario;

    this.group.add(this.#createBaseGround());
    this.group.add(this.#createSurfaces(scenario.surfaces));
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

  /**
   * Keeps the sun's shadow camera centered on a point (usually the character),
   * so a small, sharp shadow map is enough for a large world.
   */
  followTarget(position: THREE.Vector3): void {
    this.sun.position.copy(position).add(SUN_OFFSET);
    this.sun.target.position.copy(position);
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
      { minX: minX - 30, maxX: maxX + 30, minZ: this.scenario.bounds.minZ, maxZ: maxZ + 30 },
      COLORS.asphalt,
      0
    );
  }

  /**
   * Merges surfaces that share a color and elevation into one mesh, so the
   * hundreds of sidewalk pattern tiles cost a single draw call.
   */
  #createSurfaces(surfaces: readonly Surface[]): THREE.Group {
    const byLayer = new Map<string, { color: number; geometries: THREE.BufferGeometry[] }>();

    for (const { rect, color, elevation } of surfaces) {
      const key = `${color}:${elevation}`;
      const layer = byLayer.get(key) ?? { color, geometries: [] };
      byLayer.set(key, layer);

      const width = rect.maxX - rect.minX;
      const depth = rect.maxZ - rect.minZ;
      const geometry = new THREE.PlaneGeometry(width, depth);
      geometry.rotateX(-Math.PI / 2);
      geometry.translate(rect.minX + width / 2, elevation, rect.minZ + depth / 2);
      layer.geometries.push(geometry);
    }

    const group = new THREE.Group();
    for (const { color, geometries } of byLayer.values()) {
      const mesh = new THREE.Mesh(mergeGeometries(geometries), this.#material(color));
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
      const mesh = this.#createBox(width, height, depth, color);
      mesh.position.set(x, height / 2, z);
      group.add(mesh);
    }

    return group;
  }

  #createBeachProps(): THREE.Group {
    const group = new THREE.Group();

    for (const { x, z, height } of this.scenario.palms) {
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.3, height, 6),
        this.#material(COLORS.palmTrunk)
      );
      trunk.position.set(x, height / 2, z);
      trunk.castShadow = true;

      const leaves = new THREE.Mesh(new THREE.SphereGeometry(1.4, 8, 6), this.#material(COLORS.palmLeaves));
      leaves.scale.set(1, 0.4, 1);
      leaves.position.set(x, height, z);
      leaves.castShadow = true;

      group.add(trunk, leaves);
    }

    for (const { x, z, color } of this.scenario.umbrellas) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 4), this.#material(COLORS.kiosk));
      pole.position.set(x, 1.1, z);

      const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.3, 0.6, 8), this.#material(color));
      canopy.position.set(x, 2.3, z);
      canopy.castShadow = true;

      group.add(pole, canopy);
    }

    for (const { x, z, roofColor } of this.scenario.kiosks) {
      const body = this.#createBox(2, 2.4, 2, COLORS.kiosk);
      body.position.set(x, 1.2, z);

      const roof = this.#createBox(3, 0.3, 3, roofColor);
      roof.position.set(x, 2.55, z);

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
