import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { FirstPersonSpawn, SceneManifest, Vec3 } from "./scene";

export type ViewMode = "diorama" | "first_person";

export interface DioramaState {
  position: Vec3;
  target: Vec3;
  up: Vec3;
  fov: number;
}

/** Full camera pose, used to restore the exact view after a film render. */
export interface CameraSnapshot {
  mode: ViewMode;
  spawnId: string;
  diorama: DioramaState;
  firstPerson: {
    position: Vec3;
    yaw: number;
    pitch: number;
    roll: number;
    fov: number;
  };
  autoOrbit: boolean;
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);

function toVec3(vector: THREE.Vector3): Vec3 {
  return [vector.x, vector.y, vector.z];
}

function fromVec3(value: Vec3): THREE.Vector3 {
  return new THREE.Vector3(value[0], value[1], value[2]);
}

function degrees(value: number): number {
  return (value * Math.PI) / 180;
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  private readonly dom: HTMLCanvasElement;
  private readonly controls: OrbitControls;
  private readonly manifest: SceneManifest;
  private mode: ViewMode = "diorama";
  private spawn: FirstPersonSpawn;
  private yaw = Math.PI;
  private pitch = 0;
  private roll = Math.PI;
  private dragging = false;
  private lastPointer = { x: 0, y: 0 };
  private keys = new Set<string>();
  private autoOrbit = false;
  private lastDiorama: DioramaState;

  private readonly onKeyDown = (event: KeyboardEvent) => this.handleKey(event, true);
  private readonly onKeyUp = (event: KeyboardEvent) => this.handleKey(event, false);
  private readonly onPointerDown = (event: PointerEvent) => this.pointerDown(event);
  private readonly onPointerMove = (event: PointerEvent) => this.pointerMove(event);
  private readonly onPointerUp = (event: PointerEvent) => this.pointerUp(event);

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLCanvasElement, manifest: SceneManifest) {
    this.camera = camera;
    this.dom = dom;
    this.manifest = manifest;
    this.spawn = manifest.firstPerson.spawns[0] ?? {
      id: "spawn-0",
      label: "落点",
      position: [0, 1.6, 0],
      yawDeg: 180,
      pitchDeg: 0,
      rollDeg: 0,
      eyeHeight: 1.6,
    };

    this.controls = new OrbitControls(camera, dom);
    this.controls.enableDamping = false;
    this.controls.minDistance = 1;
    this.controls.maxDistance = 120;
    this.controls.maxPolarAngle = Math.PI * 0.86;

    this.lastDiorama = this.initialDioramaState();
    this.resetDiorama();
    this.setMode("diorama");

    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    dom.addEventListener("pointerdown", this.onPointerDown);
    dom.addEventListener("pointermove", this.onPointerMove);
    dom.addEventListener("pointerup", this.onPointerUp);
    dom.addEventListener("pointercancel", this.onPointerUp);
  }

  get viewMode(): ViewMode {
    return this.mode;
  }

  get activeSpawnId(): string {
    return this.spawn.id;
  }

  getDioramaState(): DioramaState {
    if (this.mode === "diorama") {
      this.lastDiorama = this.readDioramaState();
    }
    return {
      position: [...this.lastDiorama.position],
      target: [...this.lastDiorama.target],
      up: [...this.lastDiorama.up],
      fov: this.lastDiorama.fov,
    };
  }

  getCameraState(): {
    mode: ViewMode;
    position: Vec3;
    target: Vec3;
    up: Vec3;
    fov: number;
  } {
    const direction = new THREE.Vector3();
    this.camera.getWorldDirection(direction);
    const target = this.camera.position.clone().add(direction.multiplyScalar(5));
    return {
      mode: this.mode,
      position: toVec3(this.camera.position),
      target: toVec3(target),
      up: toVec3(this.camera.up),
      fov: this.camera.fov,
    };
  }

  captureState(): CameraSnapshot {
    if (this.mode === "diorama") this.lastDiorama = this.readDioramaState();
    return {
      mode: this.mode,
      spawnId: this.spawn.id,
      diorama: {
        position: [...this.lastDiorama.position],
        target: [...this.lastDiorama.target],
        up: [...this.lastDiorama.up],
        fov: this.lastDiorama.fov,
      },
      firstPerson: {
        position: toVec3(this.camera.position),
        yaw: this.yaw,
        pitch: this.pitch,
        roll: this.roll,
        fov: this.camera.fov,
      },
      autoOrbit: this.autoOrbit,
    };
  }

  restoreState(snapshot: CameraSnapshot): void {
    this.lastDiorama = {
      position: [...snapshot.diorama.position],
      target: [...snapshot.diorama.target],
      up: [...snapshot.diorama.up],
      fov: snapshot.diorama.fov,
    };
    const spawn = this.manifest.firstPerson.spawns.find((entry) => entry.id === snapshot.spawnId);
    if (spawn) this.spawn = spawn;
    this.autoOrbit = snapshot.autoOrbit;
    this.keys.clear();
    this.dragging = false;
    if (snapshot.mode === "diorama") {
      this.mode = "diorama";
      this.controls.enabled = true;
      this.controls.autoRotate = this.autoOrbit;
      this.dom.style.cursor = "default";
      this.restoreDiorama(this.lastDiorama);
      return;
    }
    this.mode = "first_person";
    this.controls.enabled = false;
    this.controls.autoRotate = false;
    this.dom.style.cursor = "grab";
    this.camera.up.copy(WORLD_UP);
    this.camera.position.copy(fromVec3(snapshot.firstPerson.position));
    this.camera.fov = snapshot.firstPerson.fov;
    this.camera.updateProjectionMatrix();
    this.yaw = snapshot.firstPerson.yaw;
    this.pitch = snapshot.firstPerson.pitch;
    this.roll = snapshot.firstPerson.roll;
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.set(this.pitch, this.yaw, this.roll, "YXZ");
  }

  setAutoOrbit(enabled: boolean): void {
    this.autoOrbit = enabled;
    this.controls.autoRotate = enabled && this.mode === "diorama";
    this.controls.autoRotateSpeed = 0.8;
  }

  /** The editor disables orbit while a transform gizmo drag is in progress. */
  setOrbitEnabled(enabled: boolean): void {
    this.controls.enabled = enabled;
  }

  setMode(mode: ViewMode, spawnId?: string): void {
    if (mode === "first_person") {
      if (this.mode === "diorama") this.lastDiorama = this.readDioramaState();
      const nextSpawn = spawnId
        ? this.manifest.firstPerson.spawns.find((entry) => entry.id === spawnId)
        : undefined;
      if (nextSpawn) this.spawn = nextSpawn;
      this.applyFirstPerson(this.spawn);
      return;
    }

    this.mode = "diorama";
    this.keys.clear();
    this.dragging = false;
    this.controls.enabled = true;
    this.controls.autoRotate = this.autoOrbit;
    this.dom.style.cursor = "default";
    this.restoreDiorama(this.lastDiorama);
  }

  resetDiorama(): void {
    this.lastDiorama = this.initialDioramaState();
    if (this.mode === "diorama") this.restoreDiorama(this.lastDiorama);
  }

  update(dt: number): void {
    if (this.mode === "diorama") {
      this.controls.update();
      return;
    }

    if (this.autoOrbit) this.yaw += 0.18 * dt;
    this.camera.rotation.set(this.pitch, this.yaw, this.roll, "YXZ");

    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 1e-5) return;
    forward.normalize();
    const right = new THREE.Vector3().crossVectors(WORLD_UP, forward).normalize();

    const moveForward = (this.keys.has("KeyW") ? 1 : 0) - (this.keys.has("KeyS") ? 1 : 0);
    const moveRight = (this.keys.has("KeyD") ? 1 : 0) - (this.keys.has("KeyA") ? 1 : 0);
    if (moveForward === 0 && moveRight === 0) return;

    const speed = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? 4.0 : 2.0;
    const step = new THREE.Vector3()
      .addScaledVector(forward, moveForward)
      .addScaledVector(right, moveRight)
      .normalize()
      .multiplyScalar(speed * dt);
    this.camera.position.add(step);

    const bounds = this.manifest.bounds;
    const margin = 0.15;
    this.camera.position.x = THREE.MathUtils.clamp(
      this.camera.position.x,
      (bounds.min[0] ?? 0) + margin,
      (bounds.max[0] ?? 0) - margin,
    );
    this.camera.position.z = THREE.MathUtils.clamp(
      this.camera.position.z,
      (bounds.min[2] ?? 0) + margin,
      (bounds.max[2] ?? 0) - margin,
    );
    this.camera.position.y = this.spawn.eyeHeight;
  }

  dispose(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    this.dom.removeEventListener("pointerdown", this.onPointerDown);
    this.dom.removeEventListener("pointermove", this.onPointerMove);
    this.dom.removeEventListener("pointerup", this.onPointerUp);
    this.dom.removeEventListener("pointercancel", this.onPointerUp);
    this.controls.dispose();
  }

  private initialDioramaState(): DioramaState {
    const camera = this.manifest.diorama.camera;
    return {
      position: [...camera.position],
      target: [...camera.target],
      up: [...camera.up],
      fov: camera.fov,
    };
  }

  private readDioramaState(): DioramaState {
    return {
      position: toVec3(this.camera.position),
      target: toVec3(this.controls.target),
      up: toVec3(this.camera.up),
      fov: this.camera.fov,
    };
  }

  private restoreDiorama(state: DioramaState): void {
    this.camera.up.copy(fromVec3(state.up));
    this.camera.fov = state.fov;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(fromVec3(state.position));
    this.controls.target.copy(fromVec3(state.target));
    this.camera.lookAt(this.controls.target);
    this.controls.update();
  }

  private applyFirstPerson(spawn: FirstPersonSpawn): void {
    this.mode = "first_person";
    this.keys.clear();
    this.dragging = false;
    this.controls.enabled = false;
    this.controls.autoRotate = false;
    this.dom.style.cursor = "grab";
    this.spawn = spawn;
    this.camera.up.copy(WORLD_UP);
    this.camera.position.copy(fromVec3(spawn.position));
    this.camera.updateProjectionMatrix();
    this.yaw = degrees(spawn.yawDeg);
    this.pitch = degrees(spawn.pitchDeg);
    this.roll = degrees(spawn.rollDeg);
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.set(this.pitch, this.yaw, this.roll, "YXZ");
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
    this.pitch = THREE.MathUtils.clamp(this.pitch, -1.25, 1.25);
  }

  private pointerUp(event: PointerEvent): void {
    if (!this.dragging) return;
    this.dragging = false;
    if (this.dom.hasPointerCapture(event.pointerId)) this.dom.releasePointerCapture(event.pointerId);
    this.dom.style.cursor = "grab";
  }
}
