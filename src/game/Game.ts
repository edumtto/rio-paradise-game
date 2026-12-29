import * as THREE from "three";
import { World } from "./World.ts";
import { COLORS } from "./scenario.ts";
import { Character } from "./Character.ts";
import { InputController } from "./InputController.ts";

export class Game {
  readonly clock: THREE.Clock;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly world: World;
  readonly character: Character;
  readonly input: InputController;

  // Offset kept constant from the character so the view follows it.
  readonly cameraOffset = new THREE.Vector3(0, 14, 10);

  constructor(container: HTMLElement) {
    this.clock = new THREE.Clock();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(COLORS.sky);
    // Fog hides where the ground and ocean planes end.
    this.scene.fog = new THREE.Fog(COLORS.sky, 50, 110);

    this.camera = this.#createCamera();
    this.renderer = this.#createRenderer(container);

    this.world = new World(this.scene);
    this.character = new Character(this.scene, this.world.spawn);
    this.input = new InputController();

    window.addEventListener("resize", () => this.#onResize());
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
    const target = this.character.mesh.position;

    this.camera.position.set(
      target.x + this.cameraOffset.x,
      target.y + this.cameraOffset.y,
      target.z + this.cameraOffset.z
    );
    this.camera.lookAt(target);
  }

  #createRenderer(container: HTMLElement): THREE.WebGLRenderer {
    const renderer = new THREE.WebGLRenderer({ antialias: true });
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

  #tick(): void {
    const delta = this.clock.getDelta();

    this.character.update(delta, this.input.getMoveVector(), this.world.bounds, this.world.colliders);
    this.world.followTarget(this.character.mesh.position);
    this.#updateCamera();

    this.renderer.render(this.scene, this.camera);
  }
}
