import * as THREE from "three";

/** Turns per second while idle; dragging turns the character by hand instead. */
const SPIN_SPEED = 0.25;
/** Radians turned per pixel dragged. */
const DRAG_SPEED = 0.012;
/** Seconds after a drag before the slow spin resumes. */
const SPIN_RESUME = 2;

/**
 * A small view of the character on its own canvas, playing its Idle clip and
 * turning slowly, with its own renderer so it works while the game is paused.
 */
export class CharacterPreview {
  readonly canvas: HTMLCanvasElement;
  readonly #renderer: THREE.WebGLRenderer;
  readonly #scene = new THREE.Scene();
  readonly #camera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
  readonly #turntable = new THREE.Group();
  #mixer: THREE.AnimationMixer | null = null;
  #dragX: number | null = null;
  #sinceDrag = SPIN_RESUME;

  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.className = "character-preview";
    this.#renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    this.#camera.position.set(0, 1.05, 4.2);
    this.#camera.lookAt(0, 0.88, 0);
    this.#scene.add(new THREE.HemisphereLight(0xfff4e0, 0x8a6f4d, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(2, 3, 4);
    this.#scene.add(sun, this.#turntable);
    this.#turntable.rotation.y = -0.4; // start turned a little toward the grid

    this.canvas.addEventListener("pointerdown", (event) => {
      this.#dragX = event.clientX;
      this.canvas.setPointerCapture(event.pointerId);
    });
    this.canvas.addEventListener("pointermove", (event) => {
      if (this.#dragX === null) return;
      this.#turntable.rotation.y += (event.clientX - this.#dragX) * DRAG_SPEED;
      this.#dragX = event.clientX;
      this.#sinceDrag = 0;
    });
    const endDrag = (): void => {
      this.#dragX = null;
    };
    this.canvas.addEventListener("pointerup", endDrag);
    this.canvas.addEventListener("pointercancel", endDrag);
  }

  /** Shows a copy of the character model (not the one in the game) playing its Idle clip. */
  setModel(model: THREE.Object3D, clips: readonly THREE.AnimationClip[]): void {
    this.#turntable.clear();
    this.#turntable.add(model);
    this.#mixer = new THREE.AnimationMixer(model);
    const idle = THREE.AnimationClip.findByName(clips as THREE.AnimationClip[], "Idle");
    if (idle) this.#mixer.clipAction(idle).play();
  }

  /** Matches the canvas resolution to its size on the page; call when it becomes visible or resizes. */
  resize(): void {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (width === 0 || height === 0) return;
    this.#renderer.setSize(width, height, false);
    this.#camera.aspect = width / height;
    this.#camera.updateProjectionMatrix();
  }

  update(delta: number): void {
    this.#sinceDrag += delta;
    if (this.#dragX === null && this.#sinceDrag >= SPIN_RESUME) {
      this.#turntable.rotation.y += delta * SPIN_SPEED * Math.PI * 2;
    }
    this.#mixer?.update(delta);
    this.#renderer.render(this.#scene, this.#camera);
  }
}
