import * as THREE from "three";
import {
  SplatEdit,
  SplatEditRgbaBlendMode,
  SplatEditSdf,
  SplatEditSdfType,
  SplatMesh,
  SparkRenderer,
} from "@sparkjsdev/spark";
import { DropInViewer, RenderMode, SceneRevealMode } from "@mkkellogg/gaussian-splats-3d";
import { ROOM, SAMPLE } from "./sample";

export type BackendId = "spark" | "gs3d";

export type LoadProgress = (loadedBytes: number, totalBytes: number) => void;

export type BackendLoadResult = {
  loadMs: number;
  splats: number;
  notes: string;
};

export interface SplatBackend {
  readonly id: BackendId;
  readonly label: string;
  mount(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void;
  load(url: string, onProgress: LoadProgress): Promise<BackendLoadResult>;
  setCutaway(enabled: boolean): boolean;
  dispose(): Promise<void> | void;
}

function withTimeout<T>(promise: Promise<T>, label: string, ms = 90000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export class SparkBackend implements SplatBackend {
  readonly id = "spark" as const;
  readonly label = "Spark 2.4.0";

  private scene: THREE.Scene | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private spark: SparkRenderer | null = null;
  private mesh: SplatMesh | null = null;
  private cutawayEdit: SplatEdit | null = null;

  mount(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void {
    this.scene = scene;
    this.renderer = renderer;
    this.spark = new SparkRenderer({
      renderer,
      autoUpdate: true,
      enableLod: false,
    });
    scene.add(this.spark);
  }

  async load(url: string, onProgress: LoadProgress): Promise<BackendLoadResult> {
    if (!this.scene) throw new Error("Spark backend not mounted");
    const started = performance.now();
    let loaded = 0;

    const mesh = new SplatMesh({
      url,
      editable: true,
      enableLod: false,
      onProgress: (event) => {
        loaded = event.loaded;
        onProgress(event.loaded, event.total || SAMPLE.bytes);
      },
    });
    // 3DGS/COLMAP 常见的 Y 向下坐标约定；翻转后统一为 Y 向上。
    mesh.quaternion.set(0, 0, 0, 1);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.mesh = mesh;

    await withTimeout(mesh.initialized, "Spark splat load");
    (window as unknown as Record<string, unknown>).__m01Spark = this;
    if (loaded === 0) loaded = SAMPLE.bytes;
    onProgress(loaded, SAMPLE.bytes);

    return {
      loadMs: performance.now() - started,
      splats: mesh.numSplats,
      notes: "WebGL2 · editable splats · no LOD",
    };
  }

  setCutaway(enabled: boolean): boolean {
    if (!this.mesh || !this.scene) return false;
    if (!this.cutawayEdit) {
      const ceiling = new SplatEditSdf({
        type: SplatEditSdfType.BOX,
        color: new THREE.Color(0, 0, 0),
        opacity: 0,
      });
      ceiling.position.set(...ROOM.cutaway.ceiling.position);
      ceiling.scale.set(...ROOM.cutaway.ceiling.halfExtents);
      ceiling.updateMatrixWorld(true);

      const frontWall = new SplatEditSdf({
        type: SplatEditSdfType.BOX,
        color: new THREE.Color(0, 0, 0),
        opacity: 0,
      });
      frontWall.position.set(...ROOM.cutaway.frontWall.position);
      frontWall.scale.set(...ROOM.cutaway.frontWall.halfExtents);
      frontWall.updateMatrixWorld(true);

      this.cutawayEdit = new SplatEdit({
        name: "M0.1 cutaway",
        rgbaBlendMode: SplatEditRgbaBlendMode.MULTIPLY,
        softEdge: 0.02,
        sdfs: [ceiling, frontWall],
      });
      this.scene.add(this.cutawayEdit);
      this.mesh.editable = true;
    }
    this.cutawayEdit.visible = enabled;
    this.mesh.needsUpdate = true;
    return true;
  }

  dispose(): void {
    if (this.mesh) {
      this.scene?.remove(this.mesh);
      this.mesh.dispose();
      this.mesh = null;
    }
    if (this.cutawayEdit) {
      this.scene?.remove(this.cutawayEdit);
      this.cutawayEdit = null;
    }
    if (this.spark) {
      this.scene?.remove(this.spark);
      this.spark.dispose();
      this.spark = null;
    }
    this.scene = null;
    this.renderer = null;
  }
}

export class Gs3dBackend implements SplatBackend {
  readonly id = "gs3d" as const;
  readonly label = "GaussianSplats3D 0.4.7";

  private scene: THREE.Scene | null = null;
  private viewer: DropInViewer | null = null;

  mount(scene: THREE.Scene, _renderer: THREE.WebGLRenderer): void {
    this.scene = scene;
    this.viewer = new DropInViewer({
      gpuAcceleratedSort: false,
      sharedMemoryForWorkers: false,
      renderMode: RenderMode.Always,
      sceneRevealMode: SceneRevealMode.Instant,
      antialiased: false,
      sphericalHarmonicsDegree: 0,
      logLevel: 0,
    });
    scene.add(this.viewer);
  }

  async load(url: string, onProgress: LoadProgress): Promise<BackendLoadResult> {
    if (!this.viewer) throw new Error("GaussianSplats3D backend not mounted");
    const started = performance.now();
    let loaded = 0;

    await withTimeout(
      this.viewer.addSplatScene(url, {
        showLoadingUI: false,
        splatAlphaRemovalThreshold: 5,
        rotation: [0, 0, 0, 1],
        onProgress: (event: ProgressEvent) => {
          loaded = event.loaded;
          onProgress(event.loaded, event.total || SAMPLE.bytes);
        },
      }),
      "GaussianSplats3D splat load",
    );

    if (loaded === 0) loaded = SAMPLE.bytes;
    onProgress(loaded, SAMPLE.bytes);
    (window as unknown as Record<string, unknown>).__m01Gs3d = this.viewer;

    return {
      loadMs: performance.now() - started,
      splats: this.viewer.viewer.splatMesh?.getSplatCount?.() ?? SAMPLE.splats,
      notes: "WebGL2 · CPU/WASM sort · .splat direct load",
    };
  }

  setCutaway(_enabled: boolean): boolean {
    // 0.4.7 没有暴露可用的实时裁剪/剖屋接口；见 README 的 M0.1 结论。
    return false;
  }

  async dispose(): Promise<void> {
    if (this.viewer) {
      this.scene?.remove(this.viewer);
      await this.viewer.dispose();
      this.viewer = null;
    }
    this.scene = null;
  }
}

export function createBackend(id: BackendId): SplatBackend {
  return id === "spark" ? new SparkBackend() : new Gs3dBackend();
}
