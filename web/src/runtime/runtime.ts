import * as THREE from "three";
import {
  SplatEdit,
  SplatEditRgbaBlendMode,
  SplatEditSdf,
  SplatEditSdfType,
  SplatFileType,
  SplatMesh,
  SparkRenderer,
} from "@sparkjsdev/spark";
import { CameraRig, type CameraSnapshot, type DioramaState, type ViewMode } from "./camera";
import { FrameStats, getHeapMb, type FrameSnapshot, type LongFrameSnapshot } from "./metrics";
import { QualityController, type QualityState } from "./quality";
import type { CutawayBox, LoadedScene, SceneManifest } from "./scene";

export interface RuntimeMetrics {
  sceneId: string;
  sceneTitle: string;
  mode: ViewMode;
  cutaway: boolean;
  cutawaySupported: boolean;
  quality: QualityState;
  frames: FrameSnapshot;
  rollingP95: number;
  longFrames: LongFrameSnapshot;
  loadMs: number;
  firstFrameMs: number;
  splats: number;
  heapMb: number | null;
  drawCalls: number;
  programs: number;
  resolution: { width: number; height: number };
}

export interface BenchmarkReport {
  createdAt: string;
  scene: {
    sceneId: string;
    title: string;
    sourceLabel: string;
    provenance: SceneManifest["provenance"];
  };
  mode: ViewMode;
  orbit: boolean;
  cutaway: boolean;
  quality: QualityState;
  resolution: { width: number; height: number };
  load: { loadMs: number; firstFrameMs: number; splats: number; notes: string };
  frames: FrameSnapshot;
  longFrames: LongFrameSnapshot;
  heapMb: number | null;
  renderer: {
    calls: number;
    triangles: number;
    points: number;
    lines: number;
    programs: number;
    gpu: string | null;
    webglVersion: string;
  };
  userAgent: string;
}

export interface FilmCameraKeyframe {
  t: number;
  position: readonly [number, number, number];
  target: readonly [number, number, number];
  fov: number;
}

interface FilmRenderState {
  camera: CameraSnapshot;
  cutaway: boolean;
  adaptive: boolean;
  scale: number;
}

export interface RuntimeHooks {
  onMetrics?: (metrics: RuntimeMetrics) => void;
  onProgress?: (loaded: number, total: number) => void;
  onStatus?: (message: string) => void;
  onError?: (error: Error) => void;
}

const BENCHMARK_WIDTH = 1920;
const BENCHMARK_HEIGHT = 1080;

function splatFileType(path: string): SplatFileType | undefined {
  const extension = path.split(".").pop()?.toLowerCase();
  if (extension === "ply") return SplatFileType.PLY;
  if (extension === "spz") return SplatFileType.SPZ;
  if (extension === "splat") return SplatFileType.SPLAT;
  if (extension === "ksplat") return SplatFileType.KSPLAT;
  return undefined;
}

function withTimeout<T>(promise: Promise<T>, label: string, ms = 90_000): Promise<T> {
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

function defaultCutawayBox(manifest: SceneManifest): CutawayBox {
  const bounds = manifest.bounds;
  const size: [number, number, number] = [
    ((bounds.max[0] ?? 0) - (bounds.min[0] ?? 0)) / 2,
    Math.min(1.2, ((bounds.max[1] ?? 0) - (bounds.min[1] ?? 0)) / 4),
    ((bounds.max[2] ?? 0) - (bounds.min[2] ?? 0)) / 2,
  ];
  return {
    name: "derived-ceiling",
    position: [
      ((bounds.min[0] ?? 0) + (bounds.max[0] ?? 0)) / 2,
      (bounds.max[1] ?? 0) - size[1],
      ((bounds.min[2] ?? 0) + (bounds.max[2] ?? 0)) / 2,
    ],
    halfExtents: size,
  };
}

export class SceneRuntime {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly stats = new FrameStats();
  readonly quality = new QualityController();

  private readonly container: HTMLElement;
  private readonly hooks: RuntimeHooks;
  private readonly resizeObserver: ResizeObserver;
  private loaded: LoadedScene | null = null;
  private manifest: SceneManifest | null = null;
  private spark: SparkRenderer | null = null;
  private mesh: SplatMesh | null = null;
  private cutawayEdit: SplatEdit | null = null;
  private rig: CameraRig | null = null;
  private loadInfo: { loadMs: number; firstFrameMs: number; splats: number; notes: string } | null =
    null;
  private cutaway = false;
  private cutawaySupported = false;
  private cutawayBeforeFirstPerson = false;
  private lastFrameAt = 0;
  private lastHudAt = 0;
  private lastQualityAt = 0;
  private benchmarkRunning = false;
  private lastBenchmark: BenchmarkReport | null = null;
  private renderWidth = 0;
  private renderHeight = 0;
  private filmState: FilmRenderState | null = null;

  constructor(container: HTMLElement, hooks: RuntimeHooks = {}) {
    this.container = container;
    this.hooks = hooks;
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(1);
    this.renderer.setClearColor(0x05080c, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.className = "scene-canvas";
    container.replaceChildren(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 300);

    this.resizeObserver = new ResizeObserver(() => {
      if (!this.benchmarkRunning) this.applyViewportSize();
    });
    this.resizeObserver.observe(container);
    this.applyViewportSize();
  }

  get currentScene(): LoadedScene | null {
    return this.loaded;
  }

  get viewMode(): ViewMode {
    return this.rig?.viewMode ?? "diorama";
  }

  get supportsCutaway(): boolean {
    return this.cutawaySupported;
  }

  get cutawayEnabled(): boolean {
    return this.cutaway;
  }

  get currentBenchmark(): BenchmarkReport | null {
    return this.lastBenchmark;
  }

  async load(scene: LoadedScene): Promise<void> {
    this.disposeScene();
    this.loaded = scene;
    this.manifest = scene.manifest;
    this.hooks.onStatus?.(`加载 ${scene.manifest.title}…`);

    const started = performance.now();
    this.spark = new SparkRenderer({
      renderer: this.renderer,
      autoUpdate: true,
      enableLod: false,
    });
    this.scene.add(this.spark);

    const sourcePath = scene.manifest.splats.default;
    const sourceUrl = scene.assetUrl(sourcePath);
    const fileType = splatFileType(sourcePath);
    const mesh = new SplatMesh({
      url: sourceUrl,
      editable: true,
      enableLod: false,
      ...(fileType ? { fileType } : {}),
      ...(sourceUrl.startsWith("blob:") ? { fileName: sourcePath } : {}),
      onProgress: (event) => {
        this.hooks.onProgress?.(event.loaded, event.total || 0);
      },
    });
    mesh.quaternion.set(0, 0, 0, 1);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.mesh = mesh;

    await withTimeout(mesh.initialized, "Spark splat load");
    this.hooks.onProgress?.(1, 1);
    const loadMs = performance.now() - started;
    this.setupCutaway(scene.manifest);

    this.rig = new CameraRig(this.camera, this.renderer.domElement, scene.manifest);
    this.rig.setMode("diorama");
    this.cutaway = false;
    this.cutawaySupported = Boolean(this.cutawayEdit);

    this.renderer.render(this.scene, this.camera);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const firstFrameMs = performance.now() - started;

    this.loadInfo = {
      loadMs,
      firstFrameMs,
      splats: Number(mesh.numSplats),
      notes: "WebGL2 · Spark 2.4.0 · SDF cutaway",
    };

    this.stats.clear();
    this.lastFrameAt = performance.now();
    this.lastHudAt = 0;
    this.lastQualityAt = 0;
    this.renderer.setAnimationLoop(() => this.frame());
    this.emitMetrics(true);
  }

  /** Stop the live loop and switch the renderer to a deterministic 1920x1080 film surface. */
  beginFilmRender(): HTMLCanvasElement {
    if (!this.rig) throw new Error("scene not loaded");
    if (this.filmState) throw new Error("film render already active");
    this.filmState = {
      camera: this.rig.captureState(),
      cutaway: this.cutaway,
      adaptive: this.quality.getState().adaptive,
      scale: this.quality.getState().scale,
    };
    this.renderer.setAnimationLoop(null);
    this.benchmarkRunning = true;
    this.quality.setAdaptive(false);
    this.quality.setScale(1);
    this.applyFixedBenchmarkSize();
    this.rig.setOrbitEnabled(false);
    return this.renderer.domElement;
  }

  prepareFilmShot(mode: ViewMode): void {
    if (!this.rig) return;
    if (mode === "diorama") {
      this.rig.setMode("diorama");
      this.applyCutaway(true);
    } else {
      this.rig.setMode("first_person");
      this.applyCutaway(false);
    }
  }

  renderFilmFrame(cameraFrames: FilmCameraKeyframe[], timeSec: number): void {
    if (!this.rig || cameraFrames.length === 0) return;
    const first = cameraFrames[0];
    const last = cameraFrames[cameraFrames.length - 1];
    if (!first || !last) return;
    let from = first;
    let to = last;
    for (let index = 1; index < cameraFrames.length; index += 1) {
      const candidate = cameraFrames[index];
      if (candidate && candidate.t >= timeSec) {
        from = cameraFrames[index - 1] ?? first;
        to = candidate;
        break;
      }
    }
    const span = Math.max(0.0001, to.t - from.t);
    const linear = Math.min(1, Math.max(0, (timeSec - from.t) / span));
    const eased = linear * linear * (3 - 2 * linear);
    const x = from.position[0] + (to.position[0] - from.position[0]) * eased;
    const y = from.position[1] + (to.position[1] - from.position[1]) * eased;
    const z = from.position[2] + (to.position[2] - from.position[2]) * eased;
    this.camera.position.set(x, y, z);
    this.camera.fov = from.fov + (to.fov - from.fov) * eased;
    this.camera.aspect = BENCHMARK_WIDTH / BENCHMARK_HEIGHT;
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(
      from.target[0] + (to.target[0] - from.target[0]) * eased,
      from.target[1] + (to.target[1] - from.target[1]) * eased,
      from.target[2] + (to.target[2] - from.target[2]) * eased,
    );
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }

  endFilmRender(): void {
    if (!this.filmState) return;
    const previous = this.filmState;
    this.filmState = null;
    this.benchmarkRunning = false;
    this.quality.setAdaptive(previous.adaptive);
    this.quality.setScale(previous.scale);
    this.applyViewportSize();
    this.rig?.restoreState(previous.camera);
    if (previous.camera.mode === "diorama") this.applyCutaway(previous.cutaway);
    else this.applyCutaway(false);
    this.lastFrameAt = performance.now();
    this.renderer.setAnimationLoop(() => this.frame());
    this.emitMetrics(true);
  }

  setViewMode(mode: ViewMode, spawnId?: string): void {
    if (!this.rig) return;
    if (mode === "diorama") {
      this.rig.setMode("diorama");
      if (this.cutawayBeforeFirstPerson) {
        this.cutawayBeforeFirstPerson = false;
        this.applyCutaway(true);
      }
    } else {
      if (this.cutaway) {
        this.cutawayBeforeFirstPerson = true;
        this.applyCutaway(false);
      }
      this.rig.setMode("first_person", spawnId);
    }
    this.emitMetrics(true);
  }

  enterFirstPerson(spawnId?: string): void {
    this.setViewMode("first_person", spawnId);
  }

  exitToDiorama(): void {
    this.setViewMode("diorama");
  }

  setCutaway(enabled: boolean): boolean {
    if (!this.rig || this.rig.viewMode === "first_person" || !this.cutawaySupported) return false;
    const applied = this.applyCutaway(enabled);
    this.emitMetrics(true);
    return applied;
  }

  setQualityScale(scale: number): void {
    this.quality.setScale(scale);
    if (!this.benchmarkRunning) this.applyViewportSize();
    this.emitMetrics(true);
  }

  setAdaptiveQuality(enabled: boolean): void {
    this.quality.setAdaptive(enabled);
    this.emitMetrics(true);
  }

  setOrbitEnabled(enabled: boolean): void {
    this.rig?.setOrbitEnabled(enabled);
  }

  setLodEnabled(_enabled: boolean): boolean {
    // M0.2 样本只有单个 LOD；Spark 内置 LOD 在 M0.1 实测无改善。
    return false;
  }

  resetDiorama(): void {
    this.rig?.resetDiorama();
    this.emitMetrics(true);
  }

  getDioramaState(): DioramaState | null {
    return this.rig?.getDioramaState() ?? null;
  }

  getCameraState(): ReturnType<CameraRig["getCameraState"]> | null {
    return this.rig?.getCameraState() ?? null;
  }

  captureCamera(): CameraSnapshot | null {
    return this.rig?.captureState() ?? null;
  }

  restoreCamera(snapshot: CameraSnapshot): boolean {
    if (!this.rig) return false;
    this.rig.restoreState(snapshot);
    this.emitMetrics(true);
    return true;
  }

  getMetrics(): RuntimeMetrics {
    const manifest = this.manifest;
    const quality = this.quality.getState();
    return {
      sceneId: manifest?.sceneId ?? "—",
      sceneTitle: manifest?.title ?? "—",
      mode: this.rig?.viewMode ?? "diorama",
      cutaway: this.cutaway,
      cutawaySupported: this.cutawaySupported,
      quality,
      frames: this.stats.snapshot(),
      rollingP95: this.stats.rollingP95(),
      longFrames: this.stats.longFrames(100),
      loadMs: this.loadInfo?.loadMs ?? 0,
      firstFrameMs: this.loadInfo?.firstFrameMs ?? 0,
      splats: this.loadInfo?.splats ?? 0,
      heapMb: getHeapMb(),
      drawCalls: this.renderer.info.render.calls,
      programs: this.renderer.info.programs?.length ?? 0,
      resolution: { width: this.renderWidth, height: this.renderHeight },
    };
  }

  async runBenchmark(seconds = 60, orbit = true): Promise<BenchmarkReport> {
    if (!this.rig || !this.loaded || !this.loadInfo) throw new Error("scene not loaded");
    if (this.benchmarkRunning) throw new Error("benchmark already running");

    const previousQuality = this.quality.getState();
    const previousMode = this.viewMode;
    const previousSpawnId = this.rig.activeSpawnId;
    const previousCutaway = this.cutaway;
    this.benchmarkRunning = true;
    this.quality.setAdaptive(false);
    this.quality.setScale(1);
    this.applyFixedBenchmarkSize();
    this.stats.clear();
    this.rig.setAutoOrbit(orbit && previousMode === "diorama");

    try {
      await new Promise<void>((resolve) => window.setTimeout(resolve, seconds * 1000));
    } finally {
      this.rig.setAutoOrbit(false);
      this.benchmarkRunning = false;
      this.quality.setAdaptive(previousQuality.adaptive);
      this.quality.setScale(previousQuality.scale);
      this.applyViewportSize();
      if (previousMode === "first_person") this.rig.setMode("first_person", previousSpawnId);
      else {
        this.rig.setMode("diorama");
        this.applyCutaway(previousCutaway);
      }
    }

    const gl = this.renderer.getContext();
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    const gpu = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? "unknown")
      : null;
    const report: BenchmarkReport = {
      createdAt: new Date().toISOString(),
      scene: {
        sceneId: this.loaded.manifest.sceneId,
        title: this.loaded.manifest.title,
        sourceLabel: this.loaded.sourceLabel,
        provenance: this.loaded.manifest.provenance,
      },
      mode: previousMode,
      orbit,
      cutaway: previousCutaway,
      quality: { ...previousQuality, scale: 1, adaptive: false, reason: "benchmark fixed 1.00x" },
      resolution: { width: BENCHMARK_WIDTH, height: BENCHMARK_HEIGHT },
      load: this.loadInfo,
      frames: this.stats.snapshot(),
      longFrames: this.stats.longFrames(100),
      heapMb: getHeapMb(),
      renderer: {
        calls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        points: this.renderer.info.render.points,
        lines: this.renderer.info.render.lines,
        programs: this.renderer.info.programs?.length ?? 0,
        gpu,
        webglVersion: String(gl.getParameter(gl.VERSION) ?? "unknown"),
      },
      userAgent: navigator.userAgent,
    };
    this.lastBenchmark = report;
    this.hooks.onStatus?.(
      `完成 ${seconds}s ${previousMode} ${orbit ? "环绕" : "固定"}：${report.frames.avgFps.toFixed(1)} FPS / P95 ${report.frames.p95FrameMs.toFixed(1)} ms`,
    );
    this.emitMetrics(true);
    return report;
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.disposeScene();
    this.renderer.dispose();
  }

  private setupCutaway(manifest: SceneManifest): void {
    this.cutawayEdit = null;
    this.cutawaySupported = false;
    if (manifest.diorama.cutaway.mode !== "clip" || !this.scene || !this.mesh) return;

    const boxes =
      manifest.diorama.cutaway.boxes.length > 0
        ? manifest.diorama.cutaway.boxes
        : [defaultCutawayBox(manifest)];
    const sdfs = boxes.map((box, index) => {
      const sdf = new SplatEditSdf({
        type: SplatEditSdfType.BOX,
        color: new THREE.Color(0, 0, 0),
        opacity: 0,
      });
      sdf.name = box.name || `cutaway-${index}`;
      sdf.position.set(box.position[0], box.position[1], box.position[2]);
      sdf.scale.set(box.halfExtents[0], box.halfExtents[1], box.halfExtents[2]);
      sdf.updateMatrixWorld(true);
      return sdf;
    });

    const edit = new SplatEdit({
      name: "M0.2 cutaway",
      rgbaBlendMode: SplatEditRgbaBlendMode.MULTIPLY,
      softEdge: 0.02,
      sdfs,
    });
    edit.visible = false;
    this.scene.add(edit);
    this.mesh.editable = true;
    this.cutawayEdit = edit;
    this.cutawaySupported = true;
  }

  private applyCutaway(enabled: boolean): boolean {
    if (!this.cutawayEdit || !this.mesh) return false;
    this.cutawayEdit.visible = enabled;
    this.cutaway = enabled;
    this.mesh.needsUpdate = true;
    return true;
  }

  private applyFixedBenchmarkSize(): void {
    this.renderer.setSize(BENCHMARK_WIDTH, BENCHMARK_HEIGHT, false);
    this.camera.aspect = BENCHMARK_WIDTH / BENCHMARK_HEIGHT;
    this.camera.updateProjectionMatrix();
    this.renderWidth = BENCHMARK_WIDTH;
    this.renderHeight = BENCHMARK_HEIGHT;
  }

  private applyViewportSize(): void {
    const quality = this.quality.getState();
    const width = Math.max(320, Math.round((this.container.clientWidth || 1280) * quality.scale));
    const height = Math.max(180, Math.round((this.container.clientHeight || 720) * quality.scale));
    if (width === this.renderWidth && height === this.renderHeight) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderWidth = width;
    this.renderHeight = height;
  }

  private frame(): void {
    const now = performance.now();
    const dt = this.lastFrameAt > 0 ? now - this.lastFrameAt : 16.7;
    this.lastFrameAt = now;
    this.rig?.update(Math.min(dt / 1000, 0.1));
    this.renderer.render(this.scene, this.camera);
    this.stats.push(dt);

    if (!this.benchmarkRunning && now - this.lastQualityAt > 1000) {
      this.lastQualityAt = now;
      const p95 = this.stats.rollingP95();
      if (this.quality.update(now, p95)) this.applyViewportSize();
    }

    if (now - this.lastHudAt > 150) {
      this.lastHudAt = now;
      this.emitMetrics(false);
    }
  }

  private emitMetrics(force: boolean): void {
    if (!this.hooks.onMetrics) return;
    if (!force && !this.loadInfo) return;
    this.hooks.onMetrics(this.getMetrics());
  }

  private disposeScene(): void {
    this.renderer.setAnimationLoop(null);
    this.rig?.dispose();
    this.rig = null;
    if (this.cutawayEdit) {
      this.scene.remove(this.cutawayEdit);
      this.cutawayEdit = null;
    }
    if (this.mesh) {
      this.scene.remove(this.mesh);
      // Spark's `SplatMesh.dispose()` does not release the accumulator's
      // SDF edit texture. Without this, every scene switch leaks one texture.
      const editable = this.mesh as SplatMesh & {
        rgbaDisplaceEdits?: { sdfTexture?: THREE.Texture };
      };
      editable.rgbaDisplaceEdits?.sdfTexture?.dispose();
      this.mesh.dispose();
      this.mesh = null;
    }
    if (this.spark) {
      this.scene.remove(this.spark);
      this.spark.dispose();
      this.spark = null;
    }
    this.scene.clear();
    this.loaded?.dispose();
    this.loaded = null;
    this.loadInfo = null;
    this.cutaway = false;
    this.cutawaySupported = false;
    this.cutawayBeforeFirstPerson = false;
    this.stats.clear();
  }
}
