import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { World } from "./World.ts";
import { COLORS } from "./scenario.ts";
import { Character, PICKUP_REACH } from "./Character.ts";
import { InputController } from "./InputController.ts";
import { Splashes } from "./Splashes.ts";
import { Hud } from "./Hud.ts";
import { Inventory } from "./Inventory.ts";
import { InventoryMenu } from "./InventoryMenu.ts";
import { shellItem } from "./shells.ts";
import sidewalkTextureUrl from "../../assets/sidewalk.png";

/** How close a shell must be for the character to pick it up. */
const SHELL_PICKUP_RANGE = PICKUP_REACH + 1;
/** The bag's size: slots, and how many shells of one kind share a slot. Fewer than the beach has. */
const BAG_SLOTS = 12;
const SHELLS_PER_SLOT = 3;

export class Game {
  readonly clock: THREE.Clock;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly world: World;
  readonly character: Character;
  readonly input: InputController;
  readonly splashes = new Splashes();
  readonly hud: Hud;
  /** What the character carries; collected shells go here. */
  readonly inventory = new Inventory(BAG_SLOTS, SHELLS_PER_SLOT);
  readonly inventoryMenu: InventoryMenu;
  /** The shell in the character's hand between grabbing it and putting it away. */
  #heldShell: THREE.Mesh | null = null;

  // Offset kept constant from the character so the view follows it. The height
  // stays above the tallest buildings so the camera never ends up inside one.
  readonly cameraOffset = new THREE.Vector3(0, 10, 7.5);
  /** Point on the character the camera aims at (roughly chest height). */
  readonly cameraLookHeight = 1.2;
  readonly #lookTarget = new THREE.Vector3();
  readonly #handPosition = new THREE.Vector3();

  constructor(container: HTMLElement) {
    this.clock = new THREE.Clock();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(COLORS.sky);
    // Fog hides where the ground and ocean planes end.
    this.scene.fog = new THREE.Fog(COLORS.sky, 50, 110);

    this.camera = this.#createCamera();
    this.renderer = this.#createRenderer(container);

    this.world = new World(this.scene);
    this.#loadSidewalkTexture();
    this.character = new Character(this.scene, this.world.spawn);
    this.#loadCharacterModel();
    this.input = new InputController();
    this.scene.add(this.splashes.group);
    this.hud = new Hud(container);
    this.inventoryMenu = new InventoryMenu(container, this.inventory);
    const showShells = (): void => this.hud.setShells(this.inventory.total, BAG_SLOTS * SHELLS_PER_SLOT);
    this.inventory.onChange(showShells);
    showShells();

    window.addEventListener("resize", () => this.#onResize());
  }

  /** The sidewalk keeps its plain color if the texture fails to load. */
  async #loadSidewalkTexture(): Promise<void> {
    try {
      const texture = await new THREE.TextureLoader().loadAsync(sidewalkTextureUrl);
      this.world.setTexture("beachSidewalk", texture);
    } catch (error) {
      console.error("Could not load the sidewalk texture, keeping the plain color.", error);
    }
  }

  /** Swaps the placeholder for the rigged model; the game stays playable if it fails. */
  async #loadCharacterModel(): Promise<void> {
    try {
      const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/boy.glb`);
      // The bag shows its own copy; clone before the character scales and turns the original.
      this.inventoryMenu.setModel(cloneSkinned(gltf.scene), gltf.animations);
      this.character.setModel(gltf.scene, gltf.animations);
    } catch (error) {
      console.error("Could not load the character model, keeping the placeholder.", error);
    }
  }

  #createCamera(): THREE.PerspectiveCamera {
    const camera = new THREE.PerspectiveCamera(
      50,
      window.innerWidth / window.innerHeight,
      0.1,
      150
    );

    camera.position.copy(this.cameraOffset);
    camera.lookAt(0, 0, 0);

    return camera;
  }

  #updateCamera(): void {
    const target = this.character.root.position;

    this.camera.position.set(
      target.x + this.cameraOffset.x,
      target.y + this.cameraOffset.y,
      target.z + this.cameraOffset.z
    );
    this.camera.lookAt(target.x, target.y + this.cameraLookHeight, target.z);
  }

  #createRenderer(container: HTMLElement): THREE.WebGLRenderer {
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;

    container.appendChild(renderer.domElement);

    return renderer;
  }

  #onResize(): void {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  start(): void {
    this.renderer.setAnimationLoop(() => this.#tick());
  }

  /** Picks up the closest shell within reach, if any and if it fits in the bag, when E or Space is pressed. */
  #handleInteract(): void {
    const { x, z } = this.character.root.position;
    const nearby = this.character.isBusy ? null : this.world.shells.nearest(x, z, SHELL_PICKUP_RANGE);
    const spec = nearby === null ? null : this.world.shells.specs[nearby]!;
    const fits = spec !== null && this.inventory.canAdd(shellItem(spec.kind));
    this.hud.setPrompt(
      spec === null ? null : fits ? "Press E to pick up the shell" : "Your bag is full · Press I to make room"
    );

    if (!this.input.takeInteract() || nearby === null || spec === null || !fits) return;
    this.character.pickUp(spec, {
      onGrab: () => {
        this.#heldShell = this.world.shells.take(nearby);
      },
      onDone: () => {
        if (this.#heldShell) this.world.shells.stow(this.#heldShell);
        this.#heldShell = null;
        this.inventory.add(shellItem(spec.kind));
      },
    });
  }

  #tick(): void {
    const delta = this.clock.getDelta();

    if (this.input.takeInventory() || (this.inventoryMenu.isOpen && this.input.takeBack())) {
      this.inventoryMenu.toggle();
    }
    if (this.inventoryMenu.isOpen) {
      // The game waits behind the bag. Drop presses meant for the menu (Space on a button).
      this.input.takeInteract();
      this.hud.setPrompt(null);
      this.inventoryMenu.update(delta);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.input.takeBack();
    this.#handleInteract();

    this.character.update(
      delta,
      this.input.getMoveVector(),
      this.world.bounds,
      this.world.colliders,
      (x, z) => this.world.groundHeightAt(x, z),
      this.input.isRunning
    );
    this.world.update(delta);
    if (this.#heldShell) this.#heldShell.position.copy(this.character.handPosition(this.#handPosition));
    const { x, z } = this.character.root.position;
    this.splashes.update(delta, {
      x,
      z,
      surfaceY: this.world.sea.surfaceHeightAt(z),
      inWater: this.world.sea.covers(x, z),
      running: this.input.isRunning,
    });
    this.world.followTarget(this.character.root.position);
    this.#updateCamera();
    this.#lookTarget.copy(this.character.root.position).setY(this.character.root.position.y + this.cameraLookHeight);
    this.world.fadeOccluders(this.camera.position, this.#lookTarget, delta);

    this.renderer.render(this.scene, this.camera);
  }
}
