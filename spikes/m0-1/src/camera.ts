import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { ROOM } from "./sample";

export type ViewMode = "diorama" | "first_person";

const UP = new THREE.Vector3(0, 1, 0);
const DIORAMA_UP = new THREE.Vector3(0, 0, -1);

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  private readonly dom: HTMLCanvasElement;
  private readonly dioramaControls: OrbitControls;
  private mode: ViewMode = "diorama";
  private yaw = Math.PI;
  private pitch = 0;
  private roll = Math.PI;
  private dragging = false;
  private lastPointer = { x: 0, y: 0 };
  private keys = new Set<string>();
  private autoOrbit = false;
  private readonly onKeyDown = (event: KeyboardEvent) => this.handleKey(event, true);
  private readonly onKeyUp = (event: KeyboardEvent) => this.handleKey(event, false);
  private readonly onPointerDown = (event: PointerEvent) => this.pointerDown(event);
  private readonly onPointerMove = (event: PointerEvent) => this.pointerMove(event);
  private readonly onPointerUp = (event: PointerEvent) => this.pointerUp(event);

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLCanvasElement) {
    this.camera = camera;
    this.dom = dom;
    this.camera.up.copy(DIORAMA_UP);
    this.dioramaControls = new OrbitControls(camera, dom);
    this.dioramaControls.enableDamping = false;
    this.dioramaControls.minDistance = 1;
    this.dioramaControls.maxDistance = 80;
    this.dioramaControls.maxPolarAngle = Math.PI * 0.86;
    this.dioramaControls.target.set(...ROOM.diorama.target);

    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    dom.addEventListener("pointerdown", this.onPointerDown);
    dom.addEventListener("pointermove", this.onPointerMove);
    dom.addEventListener("pointerup", this.onPointerUp);
    dom.addEventListener("pointercancel", this.onPointerUp);

    this.setMode("diorama");
  }

  get viewMode(): ViewMode {
    return this.mode;
  }

  setAutoOrbit(enabled: boolean): void {
    this.autoOrbit = enabled;
    this.dioramaControls.autoRotate = enabled && this.mode === "diorama";
    this.dioramaControls.autoRotateSpeed = 0.8;
  }

  setMode(mode: ViewMode): void {
    this.mode = mode;
    this.keys.clear();
    this.dragging = false;
    this.dioramaControls.enabled = mode === "diorama";
    this.dioramaControls.autoRotate = this.autoOrbit && mode === "diorama";
    this.dom.style.cursor = mode === "first_person" ? "grab" : "default";

    if (mode === "diorama") {
      this.camera.up.copy(DIORAMA_UP);
      this.camera.position.set(...ROOM.diorama.position);
      this.camera.lookAt(new THREE.Vector3(...ROOM.diorama.target));
      this.dioramaControls.target.set(...ROOM.diorama.target);
      this.dioramaControls.update();
      return;
    }

    this.camera.position.set(...ROOM.firstPerson.position);
    this.camera.up.copy(UP);
    this.camera.lookAt(new THREE.Vector3(...ROOM.firstPerson.target));
    this.camera.rotation.order = "YXZ";
    // 统一基准：朝向 +Z、固定 180° roll。两个库对 .splat 的 Y 轴约定不同，
    // 用同一世界姿态可以保证第一人称画面方向一致。
    this.yaw = Math.PI;
    this.pitch = 0;
    this.camera.rotation.set(this.pitch, this.yaw, this.roll, "YXZ");
  }

  reset(): void {
    this.setMode(this.mode);
  }

  update(dt: number): void {
    if (this.mode === "diorama") {
      this.dioramaControls.update();
      return;
    }

    if (this.autoOrbit) this.yaw += 0.18 * dt;
    this.camera.rotation.set(this.pitch, this.yaw, this.roll, "YXZ");

    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 1e-5) return;
    forward.normalize();
    const right = new THREE.Vector3().crossVectors(UP, forward).normalize();

    const moveForward = (this.keys.has("KeyW") ? 1 : 0) - (this.keys.has("KeyS") ? 1 : 0);
    const moveRight = (this.keys.has("KeyD") ? 1 : 0) - (this.keys.has("KeyA") ? 1 : 0);
    if (moveForward === 0 && moveRight === 0) return;

    const speed = (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight")) ? 4.0 : 2.0;
    const step = new THREE.Vector3()
      .addScaledVector(forward, moveForward)
      .addScaledVector(right, moveRight)
      .normalize()
      .multiplyScalar(speed * dt);
    this.camera.position.add(step);
    this.camera.position.y = ROOM.firstPerson.eyeHeight;
  }

  dispose(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    this.dom.removeEventListener("pointerdown", this.onPointerDown);
    this.dom.removeEventListener("pointermove", this.onPointerMove);
    this.dom.removeEventListener("pointerup", this.onPointerUp);
    this.dom.removeEventListener("pointercancel", this.onPointerUp);
    this.dioramaControls.dispose();
  }

  private handleKey(event: KeyboardEvent, down: boolean): void {
    if (this.mode !== "first_person") return;
    if (!["KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft", "ShiftRight"].includes(event.code)) return;
    event.preventDefault();
    if (down) this.keys.add(event.code);
    else this.keys.delete(event.code);
  }

  private pointerDown(event: PointerEvent): void {
    if (this.mode !== "first_person" || event.button !== 0) return;
    this.dragging = true;
    this.lastPointer.x = event.clientX;
    this.lastPointer.y = event.clientY;
    this.dom.setPointerCapture(event.pointerId);
    this.dom.style.cursor = "grabbing";
  }

  private pointerMove(event: PointerEvent): void {
    if (!this.dragging || this.mode !== "first_person") return;
    const dx = event.clientX - this.lastPointer.x;
    const dy = event.clientY - this.lastPointer.y;
    this.lastPointer.x = event.clientX;
    this.lastPointer.y = event.clientY;
    this.yaw -= dx * 0.0028;
    this.pitch -= dy * 0.0028;
    this.pitch = Math.max(-1.25, Math.min(1.25, this.pitch));
  }

  private pointerUp(event: PointerEvent): void {
    if (!this.dragging) return;
    this.dragging = false;
    if (this.dom.hasPointerCapture(event.pointerId)) this.dom.releasePointerCapture(event.pointerId);
    this.dom.style.cursor = "grab";
  }
}
