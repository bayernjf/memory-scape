import * as THREE from "three";
import { CameraRig, type ViewMode } from "./camera";
import { createBackend, type BackendId, type BackendLoadResult, type SplatBackend } from "./backends";
import { FrameStats, getHeapMb, type FrameSnapshot } from "./metrics";
import { RENDER_SIZE, SAMPLE } from "./sample";

export type LoadInfo = BackendLoadResult & {
  firstFrameMs: number;
};

export type StageMetrics = {
  backend: BackendId;
  backendLabel: string;
  viewMode: ViewMode;
  loadMs: number;
  firstFrameMs: number;
  splats: number;
  frames: FrameSnapshot;
  heapMb: number | null;
  drawCalls: number;
  programs: number;
  cutaway: boolean;
};

export type BenchmarkReport = {
  createdAt: string;
  sample: typeof SAMPLE;
  backend: string;
  backendId: BackendId;
  viewMode: ViewMode;
  cutaway: boolean;
  load: LoadInfo;
  frames: FrameSnapshot;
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
};

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly rig: CameraRig;
  readonly stats = new FrameStats();

  private backend: SplatBackend | null = null;
  private loadInfo: LoadInfo | null = null;
  private lastFrameAt = 0;
  private lastHudAt = 0;
  private cutaway = false;
  private cutawaySupported = false;
  private lastReport: BenchmarkReport | null = null;
  private onMetrics: ((metrics: StageMetrics) => void) | null = null;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(RENDER_SIZE.width, RENDER_SIZE.height, false);
    this.renderer.setClearColor(0x05080c, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.replaceChildren(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, RENDER_SIZE.width / RENDER_SIZE.height, 0.05, 250);
    this.rig = new CameraRig(this.camera, this.renderer.domElement);
    this.renderer.setAnimationLoop((time) => this.frame(time));
  }

  setMetricsListener(listener: (metrics: StageMetrics) => void): void {
    this.onMetrics = listener;
  }

  get backendId(): BackendId | null {
    return this.backend?.id ?? null;
  }

  get supportsCutaway(): boolean {
    return this.cutawaySupported;
  }

  get currentReport(): BenchmarkReport | null {
    return this.lastReport;
  }

  async setBackend(id: BackendId, onProgress: (loaded: number, total: number) => void): Promise<void> {
    this.renderer.setAnimationLoop(null);
    this.stats.clear();
    this.loadInfo = null;
    this.cutaway = false;
    this.cutawaySupported = false;
    this.lastFrameAt = 0;

    if (this.backend) await this.backend.dispose();
    this.scene.clear();
    this.backend = createBackend(id);
    this.backend.mount(this.scene, this.renderer);

    const started = performance.now();
    const load = await this.backend.load(SAMPLE.url, onProgress);
    onProgress(SAMPLE.bytes, SAMPLE.bytes);

    // 首帧：包含首次 shader 编译/上传。
    this.renderer.render(this.scene, this.camera);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const firstFrameMs = performance.now() - started;

    this.loadInfo = { ...load, firstFrameMs };
    this.cutawaySupported = this.backend.setCutaway(false);
    this.cutaway = false;
    this.rig.setMode("diorama");
    this.stats.clear();
    this.lastFrameAt = performance.now();
    this.renderer.setAnimationLoop((time) => this.frame(time));
    this.emitMetrics(true);
  }

  setViewMode(mode: ViewMode): void {
    if (mode === "first_person" && this.cutaway) this.setCutaway(false);
    this.rig.setMode(mode);
    this.emitMetrics(true);
  }

  setCutaway(enabled: boolean): boolean {
    if (!this.backend || !this.cutawaySupported) return false;
    const applied = this.backend.setCutaway(enabled);
    if (applied) this.cutaway = enabled;
    this.emitMetrics(true);
    return applied;
  }

  resetCamera(): void {
    this.rig.reset();
  }

  async runBenchmark(seconds = 20, orbit = true): Promise<BenchmarkReport> {
    if (!this.backend || !this.loadInfo) throw new Error("backend not loaded");
    this.stats.clear();
    this.rig.setAutoOrbit(orbit);
    const start = performance.now();
    await new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000));
    const elapsed = performance.now() - start;
    this.rig.setAutoOrbit(false);

    const gl = this.renderer.getContext();
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    const gpu = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? "unknown")
      : null;
    const version = String(gl.getParameter(gl.VERSION) ?? "unknown");

    const report: BenchmarkReport = {
      createdAt: new Date().toISOString(),
      sample: SAMPLE,
      backend: this.backend.label,
      backendId: this.backend.id,
      viewMode: this.rig.viewMode,
      cutaway: this.cutaway,
      load: this.loadInfo,
      frames: this.stats.snapshot(),
      heapMb: getHeapMb(),
      renderer: {
        calls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        points: this.renderer.info.render.points,
        lines: this.renderer.info.render.lines,
        programs: this.renderer.info.programs?.length ?? 0,
        gpu,
        webglVersion: version,
      },
      userAgent: navigator.userAgent,
    };
    this.lastReport = report;
    this.emitMetrics(true);
    return report;
  }

  getMetrics(): StageMetrics {
    return {
      backend: this.backend?.id ?? "spark",
      backendLabel: this.backend?.label ?? "—",
      viewMode: this.rig.viewMode,
      loadMs: this.loadInfo?.loadMs ?? 0,
      firstFrameMs: this.loadInfo?.firstFrameMs ?? 0,
      splats: this.loadInfo?.splats ?? 0,
      frames: this.stats.snapshot(),
      heapMb: getHeapMb(),
      drawCalls: this.renderer.info.render.calls,
      programs: this.renderer.info.programs?.length ?? 0,
      cutaway: this.cutaway,
    };
  }

  private frame(time: number): void {
    const now = performance.now();
    const dt = this.lastFrameAt > 0 ? now - this.lastFrameAt : 16.7;
    this.lastFrameAt = now;
    this.rig.update(Math.min(dt / 1000, 0.1));
    this.renderer.render(this.scene, this.camera);
    this.stats.push(dt);

    if (now - this.lastHudAt > 150) {
      this.lastHudAt = now;
      this.emitMetrics(false);
    }
  }

  private emitMetrics(force: boolean): void {
    if (!this.onMetrics) return;
    if (!force && this.loadInfo == null) return;
    this.onMetrics(this.getMetrics());
  }
}
