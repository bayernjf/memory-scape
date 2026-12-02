import "./styles.css";
import { SceneEditor } from "./editor/editor";
import { mountEditorPanel } from "./editor/panel";
import { mountInterviewPanel, type InterviewPanel } from "./interview/panel";
import { mountStoryPanel, type StoryPanel } from "./story/panel";
import { mountFilmPanel, type FilmPanel } from "./film/panel";
import type {
  MediaRef,
  MemoryEntry,
  MemoryStatus,
  ProjectState,
  Provenance,
  ProxyKind,
  SceneObject,
  Transform3D,
} from "./editor/types";
import { formatFps, formatMs } from "./runtime/metrics";
import { SceneRuntime, type BenchmarkReport, type RuntimeMetrics } from "./runtime/runtime";
import { loadSceneFromFile, loadSceneFromUrl, loadSceneFromZipData, type LoadedScene } from "./runtime/scene";
import {
  createIndexedDbProjectStore,
  createMemoryProjectStore,
  isIndexedDbAvailable,
} from "./storage/idb";
import { createOpfsMediaStore, isOpfsAvailable } from "./storage/opfs";
import { loadWorldFromUrl } from "./world/model";
import {
  clearWorldArchiveData,
  exportWorldArchive,
  importWorldArchive,
  type WorldArchiveStats,
} from "./world/archive";
import {
  checkCameraCompatibility,
  type CameraRestoreOutcome,
} from "./world/camera-compat";
import {
  mountWorldPanel,
  readWorldSelection,
  type WorldPanel,
  type WorldSceneLoadOptions,
} from "./world/panel";
import { mountBrainPanel, type BrainPanel } from "./brain/panel";
import type { LoadedWorld } from "./world/types";
import {
  buildMshare,
  parseMshare,
  type MshareArchive,
  type MshareMeta,
  type MshareSceneInput,
} from "./share/mshare";
import { fetchSceneBundle } from "./share/scene-bundle";
import { createShareStore } from "./share/share-store";

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing element #${id}`);
  return found as T;
}

const viewport = element<HTMLElement>("viewport");
const loader = element<HTMLElement>("loader");
const loaderBar = element<HTMLElement>("loader-bar");
const loaderTitle = element<HTMLElement>("loader-title");
const loaderMeta = element<HTMLElement>("loader-meta");
const statusText = element<HTMLElement>("status");
const sceneTitle = element<HTMLElement>("scene-title");
const spawnSelect = element<HTMLSelectElement>("spawn-select");
const cutawayToggle = element<HTMLInputElement>("cutaway-toggle");
const qualitySelect = element<HTMLSelectElement>("quality-select");
const qualityHint = element<HTMLElement>("quality-hint");
const benchmarkHint = element<HTMLElement>("benchmark-hint");
const downloadButton = element<HTMLButtonElement>("download-report");
const spaceCheckButton = element<HTMLButtonElement>("space-check");
const sceneFile = element<HTMLInputElement>("scene-file");
const toast = element<HTMLElement>("toast");
const errorPanel = element<HTMLElement>("error-panel");
const errorMessage = element<HTMLElement>("error-message");
const errorClose = element<HTMLButtonElement>("error-close");
const readonlyBanner = element<HTMLElement>("readonly-banner");
const readonlyMeta = element<HTMLElement>("readonly-meta");
const readonlyExit = element<HTMLButtonElement>("readonly-exit");
const shareExportButton = element<HTMLButtonElement>("share-export");
const shareImportButton = element<HTMLButtonElement>("share-import");
const shareImportFile = element<HTMLInputElement>("share-import-file");
const shareHint = element<HTMLElement>("share-hint");

const hud = {
  fps: element<HTMLElement>("hud-fps"),
  p95: element<HTMLElement>("hud-p95"),
  mode: element<HTMLElement>("hud-mode"),
  resolution: element<HTMLElement>("hud-resolution"),
  quality: element<HTMLElement>("hud-quality"),
  cutaway: element<HTMLElement>("hud-cutaway"),
  note: element<HTMLElement>("hud-note"),
};

const diag = {
  scene: element<HTMLElement>("diag-scene"),
  load: element<HTMLElement>("diag-load"),
  splats: element<HTMLElement>("diag-splats"),
  heap: element<HTMLElement>("diag-heap"),
  draw: element<HTMLElement>("diag-draw"),
};

let loadedScene: LoadedScene | null = null;
let loadedWorld: LoadedWorld | null = null;
let shareArchive: MshareArchive | null = null;
let shareBusy = false;
let worldPanel: WorldPanel | null = null;
let lastReport: BenchmarkReport | null = null;
let toastTimer = 0;
let benchmarkRunning = false;

interface SceneLoadOptions extends Partial<WorldSceneLoadOptions> {}

interface SceneLoadResult {
  projectKey: string;
  restored: boolean;
  objects: number;
  memories: number;
  camera?: CameraRestoreOutcome;
}

const runtime = new SceneRuntime(viewport, {
  onMetrics: (metrics) => updateHud(metrics),
  onProgress: (loaded, total) => updateProgress(loaded, total),
  onStatus: (message) => setStatus(message),
  onError: (error) => showError(error),
});

const projectStore = isIndexedDbAvailable()
  ? createIndexedDbProjectStore()
  : createMemoryProjectStore();
const mediaStore = isOpfsAvailable() ? await createOpfsMediaStore() : null;
const shareStore = createShareStore();
const SHARE_BASE_URL = "https://mshare.local/world.json";
const SHARE_ORIGIN = "https://mshare.local";
const editor = new SceneEditor(runtime, {
  store: projectStore,
  mediaStore,
  onStatus: (message) => setStatus(message),
});
mountEditorPanel(editor, {
  onToast: (message) => showToast(message),
  onError: (error) => showError(error),
});
const interviewPanel = mountInterviewPanel(editor, {
  onToast: (message) => showToast(message),
  onError: (error) => showError(error),
});
const storyPanel = mountStoryPanel(editor, {
  onToast: (message) => showToast(message),
  onError: (error) => showError(error),
});
const filmPanel = mountFilmPanel(editor, runtime, {
  onToast: (message) => showToast(message),
  onError: (error) => showError(error),
});

function setStatus(message: string): void {
  statusText.textContent = message;
  statusText.title = message;
}

function showToast(message: string): void {
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 3200);
}

function updateProgress(loaded: number, total: number): void {
  if (total > 0) {
    const percent = Math.min(100, Math.round((loaded / total) * 100));
    loaderBar.style.width = `${percent}%`;
    loaderMeta.textContent = `${(loaded / 1024 / 1024).toFixed(1)} / ${(total / 1024 / 1024).toFixed(1)} MB`;
    return;
  }
  loaderBar.style.width = "100%";
  loaderMeta.textContent = `${(loaded / 1024 / 1024).toFixed(1)} MB`;
}

function updateHud(metrics: RuntimeMetrics): void {
  hud.fps.textContent = formatFps(metrics.frames.avgFps);
  hud.p95.textContent = formatMs(metrics.rollingP95 || metrics.frames.p95FrameMs);
  hud.mode.textContent = metrics.mode === "diorama" ? "沙盘" : "第一人称";
  hud.resolution.textContent = `${metrics.resolution.width}×${metrics.resolution.height}`;
  hud.quality.textContent = `${metrics.quality.scale.toFixed(2)}x`;
  hud.cutaway.textContent = metrics.cutawaySupported ? (metrics.cutaway ? "开" : "关") : "不支持";
  hud.note.textContent =
    metrics.mode === "diorama"
      ? "拖拽旋转 · 滚轮缩放 · 切第一人称进入"
      : "WASD 移动 · 拖拽转向 · Shift 加速";

  diag.scene.textContent = metrics.sceneId;
  diag.load.textContent = `${formatMs(metrics.loadMs)} / ${formatMs(metrics.firstFrameMs)}`;
  diag.splats.textContent = metrics.splats.toLocaleString("zh-CN");
  diag.heap.textContent = metrics.heapMb == null ? "n/a" : `${metrics.heapMb.toFixed(1)} MB`;
  diag.draw.textContent = `${metrics.drawCalls} calls · ${metrics.programs} programs`;

  qualityHint.textContent = `${metrics.quality.scale.toFixed(2)}x · ${metrics.quality.reason}`;
  if (benchmarkRunning) {
    benchmarkHint.textContent = "基准运行中，固定 1920×1080";
  } else {
    benchmarkHint.textContent = "固定 1920×1080，关闭自适应";
  }

  const isFirstPerson = metrics.mode === "first_person";
  cutawayToggle.disabled = !metrics.cutawaySupported || isFirstPerson;
  cutawayToggle.checked = metrics.cutaway && metrics.cutawaySupported;
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-view]")) {
    button.classList.toggle("active", button.dataset.view === metrics.mode);
  }
}

function updateSceneUi(scene: LoadedScene, displayTitle?: string): void {
  const title = displayTitle ?? scene.manifest.title;
  sceneTitle.textContent = `${title} · ${scene.manifest.sceneId}`;
  sceneTitle.title = title;
  spawnSelect.replaceChildren();
  for (const spawn of scene.manifest.firstPerson.spawns) {
    const option = document.createElement("option");
    option.value = spawn.id;
    option.textContent = spawn.label;
    spawnSelect.append(option);
  }
  if (scene.manifest.firstPerson.spawns.length > 0) {
    spawnSelect.value = scene.manifest.firstPerson.spawns[0]?.id ?? "";
  }
}

async function loadScene(url: string, options: SceneLoadOptions = {}): Promise<SceneLoadResult> {
  loader.classList.remove("hidden");
  loaderTitle.textContent = "加载场景包";
  loaderBar.style.width = "0%";
  loaderMeta.textContent = "准备 Spark 运行时…";
  setStatus(`读取 ${url}`);
  let scene: LoadedScene | null = null;
  try {
    // Save the outgoing project while its scene and projectKey are still live.
    await editor.flush();
    if (shareArchive !== null && url.startsWith(`${SHARE_ORIGIN}/`)) {
      const path = new URL(url).pathname.replace(/^\/+/, "");
      const bytes = shareArchive.scenes.get(path);
      if (bytes === undefined) throw new Error(`分享包缺少场景 ${path}`);
      scene = await loadSceneFromZipData(bytes, `mshare:${path}`);
    } else {
      scene = await loadSceneFromUrl(url);
    }
    if (
      options.expectedSceneId !== undefined &&
      scene.manifest.sceneId !== options.expectedSceneId
    ) {
      throw new Error(
        `场景资产不匹配：世界清单要求 ${options.expectedSceneId}，实际加载 ${scene.manifest.sceneId}`,
      );
    }
    loaderTitle.textContent = scene.manifest.title;
    const previousManifest = runtime.currentScene?.manifest ?? null;
    const cameraBeforeSwitch =
      options.preserveCamera === undefined ? null : runtime.captureCamera();
    await runtime.load(scene);
    loadedScene = scene;
    updateSceneUi(scene, options.displayTitle);
    let cameraOutcome: CameraRestoreOutcome | undefined;
    if (
      options.preserveCamera !== undefined &&
      cameraBeforeSwitch !== null &&
      previousManifest !== null
    ) {
      cameraOutcome = checkCameraCompatibility({
        samePlace: options.preserveCamera.samePlace,
        fromManifest: previousManifest,
        toManifest: scene.manifest,
        fromSceneRef: options.preserveCamera.fromSceneRef,
        toSceneRef: options.preserveCamera.toSceneRef,
        camera: cameraBeforeSwitch,
      });
      if (cameraOutcome.restored) runtime.restoreCamera(cameraBeforeSwitch);
    }
    editor.setViewMode(runtime.viewMode);
    const projectKey = options.projectKey ?? scene.manifest.sceneId;
    const sharedProject = shareArchive === null
      ? undefined
      : shareArchive.projects.find((entry) => entry.projectKey === projectKey)?.project;
    const attached = await editor.attach(scene, {
      projectKey,
      ...(options.displayTitle === undefined ? {} : { projectLabel: options.displayTitle }),
      ...(sharedProject === undefined ? {} : { project: sharedProject }),
      ...(shareArchive === null ? {} : { readOnly: true }),
    });
    if (attached.restored && (attached.objects > 0 || attached.memories > 0)) {
      showToast(
        shareArchive === null
          ? `已恢复 ${projectKey}：${attached.objects} 物件 · ${attached.memories} 条目`
          : `只读快照 ${projectKey}：${attached.objects} 物件 · ${attached.memories} 条目`,
      );
    }
    if (runtime.supportsCutaway) {
      runtime.setCutaway(true);
    }
    if (options.projectKey === undefined && shareArchive === null) worldPanel?.reset();
    lastReport = null;
    downloadButton.disabled = true;
    downloadButton.textContent = "下载最近报告 JSON";
    loader.classList.add("hidden");
    setStatus(`已加载 · ${scene.sourceLabel}`);
    showToast(options.displayTitle ? `已进入 ${options.displayTitle}` : "场景已加载，可在沙盘与第一人称之间切换");
    updateHud(runtime.getMetrics());
    return {
      ...attached,
      ...(cameraOutcome === undefined ? {} : { camera: cameraOutcome }),
    };
  } catch (error) {
    scene?.dispose();
    loader.classList.add("hidden");
    const failure = error instanceof Error ? error : new Error(String(error));
    showError(failure);
    throw failure;
  }
}

async function loadSceneFile(file: File): Promise<void> {
  if (shareArchive !== null) {
    showToast("只读分享快照不能导入本地场景");
    return;
  }
  loader.classList.remove("hidden");
  loaderTitle.textContent = file.name;
  loaderBar.style.width = "0%";
  loaderMeta.textContent = "读取 .mscene…";
  let scene: LoadedScene | null = null;
  try {
    await editor.flush();
    scene = await loadSceneFromFile(file);
    await runtime.load(scene);
    loadedScene = scene;
    updateSceneUi(scene);
    editor.setViewMode(runtime.viewMode);
    const attached = await editor.attach(scene);
    if (attached.restored && (attached.objects > 0 || attached.memories > 0)) {
      showToast(`已恢复本地项目：${attached.objects} 物件 · ${attached.memories} 条目`);
    }
    if (runtime.supportsCutaway) runtime.setCutaway(true);
    worldPanel?.reset();
    lastReport = null;
    downloadButton.disabled = true;
    loader.classList.add("hidden");
    setStatus(`已加载 · ${file.name}`);
    showToast("场景包已导入");
    updateHud(runtime.getMetrics());
  } catch (error) {
    scene?.dispose();
    loader.classList.add("hidden");
    showError(error instanceof Error ? error : new Error(String(error)));
  }
}

function showError(error: Error): void {
  errorMessage.textContent = error.message;
  errorPanel.hidden = false;
  setStatus("加载失败");
}

function setView(mode: "diorama" | "first_person"): void {
  if (!loadedScene) return;
  runtime.setViewMode(mode, spawnSelect.value || undefined);
  editor.setViewMode(mode);
  updateHud(runtime.getMetrics());
}

async function runBenchmark(kind: "diorama-fixed" | "diorama-orbit" | "first-fixed"): Promise<BenchmarkReport> {
  if (!loadedScene) throw new Error("scene not loaded");
  if (benchmarkRunning) throw new Error("benchmark already running");
  benchmarkRunning = true;
  setBenchmarkButtonsDisabled(true);
  downloadButton.disabled = true;
  updateHud(runtime.getMetrics());

  const config = {
    "diorama-fixed": { mode: "diorama" as const, orbit: false, label: "沙盘固定相机" },
    "diorama-orbit": { mode: "diorama" as const, orbit: true, label: "沙盘自动环绕" },
    "first-fixed": { mode: "first_person" as const, orbit: false, label: "第一人称固定相机" },
  }[kind];

  runtime.setViewMode(config.mode === "diorama" ? "diorama" : "first_person", spawnSelect.value || undefined);
  editor.setViewMode(config.mode);
  if (config.mode === "diorama" && runtime.supportsCutaway) runtime.setCutaway(true);
  setStatus(`${config.label}基准运行中（60s）…`);

  try {
    const report = await runtime.runBenchmark(60, config.orbit);
    lastReport = report;
    downloadButton.disabled = false;
    setStatus(`完成 · ${formatFps(report.frames.avgFps)} FPS / P95 ${formatMs(report.frames.p95FrameMs)}`);
    showToast(`基准完成：${report.frames.avgFps.toFixed(1)} FPS，P95 ${report.frames.p95FrameMs.toFixed(1)} ms`);
    return report;
  } finally {
    benchmarkRunning = false;
    editor.setViewMode(runtime.viewMode);
    setBenchmarkButtonsDisabled(false);
    updateHud(runtime.getMetrics());
  }
}

function setBenchmarkButtonsDisabled(disabled: boolean): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-benchmark]")) {
    button.disabled = disabled;
  }
  spaceCheckButton.disabled = disabled;
}

function downloadReport(): void {
  if (!lastReport) return;
  const blob = new Blob([JSON.stringify(lastReport, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const mode = lastReport.mode === "diorama" ? "diorama" : "first-person";
  anchor.href = url;
  anchor.download = `m0-2-${mode}-${lastReport.orbit ? "orbit" : "fixed"}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

async function checkSpaceConsistency(): Promise<{ pass: boolean; detail: string }> {
  const before = runtime.getDioramaState();
  runtime.setViewMode("first_person", spawnSelect.value || undefined);
  await new Promise((resolve) => window.setTimeout(resolve, 250));
  const firstPerson = runtime.getCameraState();
  runtime.setViewMode("diorama");
  await new Promise((resolve) => window.setTimeout(resolve, 250));
  const after = runtime.getDioramaState();

  const distance = (a: readonly number[] | null, b: readonly number[] | null): number => {
    if (!a || !b) return Number.POSITIVE_INFINITY;
    return Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
  };
  const positionDelta = distance(before?.position ?? null, after?.position ?? null);
  const targetDelta = distance(before?.target ?? null, after?.target ?? null);
  const pass = positionDelta < 0.01 && targetDelta < 0.01;
  const detail = `pos Δ ${positionDelta.toFixed(4)} m · target Δ ${targetDelta.toFixed(4)} m · fp ${firstPerson?.mode ?? "—"}`;
  showToast(`空间一致性：${pass ? "通过" : "失败"}（${detail}）`);
  return { pass, detail };
}

function worldArchiveDeps(): { world: LoadedWorld["manifest"]; projectStore: typeof projectStore; mediaStore: typeof mediaStore } {
  if (!loadedWorld) throw new Error("世界清单尚未加载");
  return { world: loadedWorld.manifest, projectStore, mediaStore };
}

async function initWorldPanel(): Promise<{
  panel: WorldPanel | null;
  world: LoadedWorld | null;
}> {
  const worldUrl =
    new URLSearchParams(window.location.search).get("world") ?? "/worlds/shiketang.json";
  const openButton = element<HTMLButtonElement>("world-open");
  const hint = element<HTMLElement>("world-hint");
  try {
    if (shareArchive !== null) {
      loadedWorld = { manifest: shareArchive.world, sourceUrl: SHARE_BASE_URL };
      worldPanel = mountWorldPanel({
        world: loadedWorld,
        loadScene: (url, options) => loadScene(url, options),
        readOnly: true,
        countProject: async (projectKey) => {
          const project = shareArchive?.projects.find((entry) => entry.projectKey === projectKey)?.project;
          return {
            objects: project?.objects.length ?? 0,
            memories: project?.memories.length ?? 0,
          };
        },
        onToast: (message) => showToast(message),
      });
    } else {
      loadedWorld = await loadWorldFromUrl(worldUrl);
      worldPanel = mountWorldPanel({
        world: loadedWorld,
        loadScene: (url, options) => loadScene(url, options),
        exportArchive: async () => {
          const bytes = await exportWorldArchive(worldArchiveDeps());
          return new Blob([bytes.buffer as ArrayBuffer], { type: "application/zip" });
        },
        importArchive: async (bytes) => importWorldArchive(bytes, worldArchiveDeps()),
        reloadProject: async () => editor.reloadFromStore(),
        countProject: async (projectKey) => {
          const project = await projectStore.load(projectKey);
          return {
            objects: project?.objects.length ?? 0,
            memories: project?.memories.length ?? 0,
          };
        },
        onToast: (message) => showToast(message),
      });
    }
    openButton.disabled = false;
    shareExportButton.disabled = shareArchive !== null;
    const scenes = loadedWorld.manifest.places.reduce(
      (sum, place) => sum + place.scenes.length,
      0,
    );
    hint.textContent = shareArchive === null
      ? `${loadedWorld.manifest.title} · ${loadedWorld.manifest.places.length} 个地点 / ${scenes} 个年代`
      : `${loadedWorld.manifest.title} · 只读分享 · ${loadedWorld.manifest.places.length} 个地点 / ${scenes} 个年代`;
  } catch (error) {
    hint.textContent = `世界地图未加载：${asError(error).message}`;
    const brainHint = document.getElementById("brain-hint");
    if (brainHint !== null) brainHint.textContent = "世界清单未加载，脑图不可用";
    setStatus("世界地图不可用，仍可单场景编辑");
    console.warn("world manifest unavailable", error);
  }

  window.__m2 = {
    world: worldPanel?.world ?? null,
    panel: worldPanel,
    loadPlace: async (placeId, era) => {
      if (!worldPanel) throw new Error("世界地图尚未加载");
      return worldPanel.select(placeId, era);
    },
    current: () => worldPanel?.current() ?? null,
    places: () => worldPanel?.places() ?? [],
    open: () => worldPanel?.open(),
  };
  if (shareArchive === null) {
    window.__m24 = {
      exportArchive: async () => bytesToBase64(await exportWorldArchive(worldArchiveDeps())),
      importArchive: async (base64) => importWorldArchive(base64ToBytes(base64), worldArchiveDeps()),
      clear: async () => {
        await editor.flush();
        await clearWorldArchiveData(worldArchiveDeps());
      },
      projectKeys: () => loadedWorld?.manifest.places.flatMap((place) => place.scenes.map((scene) => scene.projectKey)) ?? [],
      mediaList: async () => (mediaStore ? mediaStore.list() : []),
    };
  }
  return { panel: worldPanel, world: loadedWorld };
}

function downloadBytes(bytes: Uint8Array, filename: string, mime: string): void {
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function shareFileName(): string {
  const worldId = loadedWorld?.manifest.worldId ?? "memory-scape";
  return `${worldId.replace(/[^A-Za-z0-9._-]+/g, "-")}.mshare`;
}

async function collectShareScenes(): Promise<MshareSceneInput[]> {
  if (loadedWorld === null) throw new Error("世界清单尚未加载");
  const seen = new Set<string>();
  const scenes: MshareSceneInput[] = [];
  for (const place of loadedWorld.manifest.places) {
    for (const ref of place.scenes) {
      if (seen.has(ref.manifestUrl)) continue;
      seen.add(ref.manifestUrl);
      scenes.push(await fetchSceneBundle(loadedWorld.sourceUrl, ref));
    }
  }
  return scenes;
}

async function exportShareBytes(): Promise<Uint8Array> {
  if (loadedWorld === null) throw new Error("世界清单尚未加载");
  await editor.flush();
  const mworld = await exportWorldArchive(worldArchiveDeps());
  const scenes = await collectShareScenes();
  return buildMshare({ mworld, scenes });
}

async function exportShare(): Promise<void> {
  if (shareBusy || loadedWorld === null) return;
  shareBusy = true;
  shareExportButton.disabled = true;
  shareHint.textContent = "正在打包世界、项目、媒体与场景…";
  try {
    const bytes = await exportShareBytes();
    downloadBytes(bytes, shareFileName(), "application/zip");
    shareHint.textContent = `已导出 ${bytes.byteLength.toLocaleString("zh-CN")} 字节 · 自包含只读快照`;
    showToast("只读分享包已导出，可发给家人打开");
  } catch (error) {
    shareHint.textContent = `导出失败：${asError(error).message}`;
    showError(asError(error));
  } finally {
    shareBusy = false;
    shareExportButton.disabled = loadedWorld === null;
  }
}

async function installShare(bytes: Uint8Array): Promise<string> {
  const archive = await parseMshare(bytes);
  if (typeof indexedDB === "undefined") {
    throw new Error("当前浏览器不支持 IndexedDB，无法在当前标签页打开只读快照");
  }
  const id = await shareStore.save(bytes);
  shareHint.textContent = `已校验 ${archive.meta.title} · ${archive.meta.sceneCount} 个场景`;
  return id;
}

async function openShareFile(file: File): Promise<void> {
  shareBusy = true;
  shareImportButton.disabled = true;
  shareHint.textContent = "正在校验只读分享包…";
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const id = await installShare(bytes);
    const url = new URL(window.location.href);
    url.searchParams.set("share", id);
    url.searchParams.delete("scene");
    url.searchParams.delete("world");
    window.location.href = url.href;
  } catch (error) {
    shareHint.textContent = `打开失败：${asError(error).message}`;
    showError(asError(error));
    shareBusy = false;
    shareImportButton.disabled = false;
    shareImportFile.value = "";
  }
}

function updateReadonlyUi(): void {
  if (shareArchive === null) return;
  document.body.classList.add("readonly");
  readonlyBanner.hidden = false;
  readonlyMeta.textContent = `${shareArchive.meta.title} · ${shareArchive.meta.projectCount} 个项目 / ${shareArchive.meta.sceneCount} 个场景 · ${shareArchive.meta.exportedAt}`;
}

function getShareArchive(): MshareArchive | null {
  return shareArchive;
}

async function loadShareFromLocation(): Promise<void> {
  const id = new URLSearchParams(window.location.search).get("share");
  if (id === null) return;
  try {
    const bytes = await shareStore.load(id);
    if (bytes === null) throw new Error("只读分享快照不存在，可能已被清理");
    shareArchive = await parseMshare(bytes);
    updateReadonlyUi();
    setStatus(`只读分享 · ${shareArchive.meta.title}`);
  } catch (error) {
    shareArchive = null;
    showError(asError(error));
    const url = new URL(window.location.href);
    url.searchParams.delete("share");
    window.history.replaceState(null, "", url.href);
  }
}

function bindEvents(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-view]")) {
    button.addEventListener("click", () => {
      const mode = button.dataset.view;
      if (mode === "diorama" || mode === "first_person") setView(mode);
    });
  }

  spawnSelect.addEventListener("change", () => {
    if (runtime.viewMode === "first_person") {
      runtime.setViewMode("first_person", spawnSelect.value);
      updateHud(runtime.getMetrics());
    }
  });

  cutawayToggle.addEventListener("change", () => {
    const applied = runtime.setCutaway(cutawayToggle.checked);
    if (!applied) {
      cutawayToggle.checked = false;
      showToast("当前场景没有可用的实时剖屋配置");
    }
    updateHud(runtime.getMetrics());
  });

  element<HTMLButtonElement>("reset-camera").addEventListener("click", () => {
    runtime.resetDiorama();
    showToast("已重置沙盘视角");
  });

  qualitySelect.addEventListener("change", () => {
    const value = qualitySelect.value;
    if (value === "auto") {
      runtime.setQualityScale(1);
      runtime.setAdaptiveQuality(true);
      showToast("自适应画质开启：P95 超过 35 ms 时降分辨率");
    } else {
      const scale = Number(value);
      runtime.setAdaptiveQuality(false);
      runtime.setQualityScale(Number.isFinite(scale) ? scale : 1);
      showToast(`画质固定 ${scale.toFixed(2)}x`);
    }
    updateHud(runtime.getMetrics());
  });

  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-benchmark]")) {
    button.addEventListener("click", () => {
      const kind = button.dataset.benchmark;
      if (kind === "diorama-fixed" || kind === "diorama-orbit" || kind === "first-fixed") {
        void runBenchmark(kind).catch((error: unknown) => showError(asError(error)));
      }
    });
  }

  spaceCheckButton.addEventListener("click", () => {
    void checkSpaceConsistency().catch((error: unknown) => showError(asError(error)));
  });

  downloadButton.addEventListener("click", downloadReport);

  shareExportButton.addEventListener("click", () => {
    void exportShare().catch((error: unknown) => showError(asError(error)));
  });
  shareImportButton.addEventListener("click", () => shareImportFile.click());
  shareImportFile.addEventListener("change", () => {
    const file = shareImportFile.files?.[0];
    if (file) void openShareFile(file);
  });
  readonlyExit.addEventListener("click", () => {
    const url = new URL(window.location.href);
    url.searchParams.delete("share");
    window.location.href = url.href;
  });

  sceneFile.addEventListener("change", () => {
    const file = sceneFile.files?.[0];
    if (file) void loadSceneFile(file);
    sceneFile.value = "";
  });

  for (const type of ["dragenter", "dragover"] as const) {
    viewport.addEventListener(type, (event) => {
      event.preventDefault();
    });
  }
  viewport.addEventListener("drop", (event) => {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (file) void loadSceneFile(file);
  });

  errorClose.addEventListener("click", () => {
    errorPanel.hidden = true;
  });

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && runtime.viewMode === "first_person") {
      runtime.exitToDiorama();
      editor.setViewMode("diorama");
      updateHud(runtime.getMetrics());
    }
  });
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

declare global {
  interface Window {
    __m02?: {
      runtime: SceneRuntime;
      loadScene: (url: string, options?: SceneLoadOptions) => Promise<SceneLoadResult>;
      setView: (mode: "diorama" | "first_person") => void;
      runBenchmark: (kind: "diorama-fixed" | "diorama-orbit" | "first-fixed") => Promise<BenchmarkReport>;
      spaceCheck: () => Promise<{ pass: boolean; detail: string }>;
      metrics: () => RuntimeMetrics;
      getDioramaState: () => ReturnType<SceneRuntime["getDioramaState"]>;
      getCameraState: () => ReturnType<SceneRuntime["getCameraState"]>;
      get lastReport(): BenchmarkReport | null;
    };
    __m03?: {
      editor: SceneEditor;
      state: () => ProjectState | null;
      counts: () => { objects: number; memories: number };
      addObject: (kind: ProxyKind) => SceneObject | null;
      addMemory: (input: {
        title: string;
        body?: string;
        year?: number | null;
        provenance?: Provenance;
        sourceQuote?: string;
        objectId?: string;
      }) => MemoryEntry | null;
      setTransform: (id: string, transform: Transform3D) => void;
      select: (id: string | null) => void;
      flush: () => Promise<void>;
      clear: () => Promise<void>;
      attachMedia: (memoryId: string, file: File) => Promise<MediaRef | null>;
      mediaList: () => Promise<string[]>;
      setMemoryStatus: (id: string, status: MemoryStatus) => void;
      confirmed: () => number;
      undo: () => boolean;
      redo: () => boolean;
      canUndo: () => boolean;
      canRedo: () => boolean;
      history: () => ReturnType<SceneEditor["historyInfo"]>;
      story: () => ReturnType<SceneEditor["story"]>;
      generateStory: (memoryIds: string[], targetDurationSec?: number) => ReturnType<SceneEditor["generateStory"]>;
      updateStoryNarration: (shotId: string, text: string) => void;
      confirmStory: () => void;
      clearStory: () => void;
    };
    __m12?: InterviewPanel;
    __m13?: StoryPanel;
    __m14?: FilmPanel;
    __m2?: {
      world: WorldPanel["world"] | null;
      panel: WorldPanel | null;
      loadPlace: (placeId: string, era?: string) => Promise<SceneLoadResult>;
      current: () => ReturnType<WorldPanel["current"]>;
      places: () => ReturnType<WorldPanel["places"]>;
      open: () => void;
    };
    __m24?: {
      exportArchive: () => Promise<string>;
      importArchive: (base64: string) => Promise<WorldArchiveStats>;
      clear: () => Promise<void>;
      projectKeys: () => string[];
      mediaList: () => Promise<string[]>;
    };
    __brain?: {
      panel: BrainPanel | null;
      state: () => ReturnType<BrainPanel["state"]>;
      nodes: () => ReturnType<BrainPanel["nodes"]>;
      open: () => void;
      select: (id: string) => boolean;
      enter: (id: string) => Promise<boolean>;
      refresh: () => Promise<void>;
      setFilter: (query: string, era?: string | null) => void;
      clearFilter: () => void;
      setMode: (mode: "3d" | "2d") => boolean;
      setCameraDistance: (distance: number) => void;
    };
    __m04?: {
      editor: SceneEditor;
      exportArchive: () => Promise<string>;
      importArchive: (base64: string) => Promise<{ objects: number; memories: number; media: number }>;
      counts: () => { objects: number; memories: number };
      flush: () => Promise<void>;
      clear: () => Promise<void>;
    };
    __m3?: {
      exportShare: () => Promise<string>;
      exportShareToStore: () => Promise<string>;
      importShare: (base64: string) => Promise<string>;
      meta: () => MshareMeta | null;
      mode: () => "edit" | "readonly";
      scenePaths: () => string[];
      shareId: () => string | null;
    };
  }
}

window.__m02 = {
  runtime,
  loadScene,
  setView,
  runBenchmark,
  spaceCheck: checkSpaceConsistency,
  metrics: () => runtime.getMetrics(),
  getDioramaState: () => runtime.getDioramaState(),
  getCameraState: () => runtime.getCameraState(),
  get lastReport() {
    return lastReport;
  },
};

window.__m04 = {
  editor,
  exportArchive: async () => {
    const blob = await editor.exportProject();
    return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
  },
  importArchive: (base64) => editor.importProject(base64ToBytes(base64)),
  counts: () => editor.counts(),
  flush: () => editor.flush(),
  clear: () => editor.clearProject(),
};

window.__m12 = interviewPanel;
window.__m13 = storyPanel;
window.__m14 = filmPanel;

window.__m03 = {
  editor,
  state: () => editor.snapshot(),
  counts: () => editor.counts(),
  addObject: (kind) => editor.addObject(kind),
  addMemory: (input) => editor.addMemory(input),
  setTransform: (id, transform) => editor.setTransform(id, transform),
  select: (id) => editor.select(id),
  flush: () => editor.flush(),
  clear: () => editor.clearProject(),
  attachMedia: (memoryId, file) => editor.attachMedia(memoryId, file),
  mediaList: async () => (mediaStore ? mediaStore.list() : []),
  setMemoryStatus: (id, status) => editor.setMemoryStatus(id, status),
  confirmed: () => editor.confirmedCount(),
  undo: () => editor.undo(),
  redo: () => editor.redo(),
  canUndo: () => editor.canUndo,
  canRedo: () => editor.canRedo,
  history: () => editor.historyInfo(),
  story: () => editor.story(),
  generateStory: (memoryIds, targetDurationSec) => editor.generateStory(memoryIds, targetDurationSec),
  updateStoryNarration: (shotId, text) => editor.updateStoryNarration(shotId, text),
  confirmStory: () => editor.confirmStory(),
  clearStory: () => editor.clearStory(),
};

bindEvents();
updateHud(runtime.getMetrics());

await loadShareFromLocation();
const requestedScene = new URLSearchParams(window.location.search).get("scene");
const { panel: activePanel, world: activeWorld } = await initWorldPanel();

const brainPanel = activeWorld === null
  ? null
  : mountBrainPanel({
      loadSource: async () => {
        if (activeWorld === null) throw new Error("世界清单尚未加载");
        await editor.flush();
        const projects = activeWorld.manifest.places.flatMap((place) =>
          place.scenes.map((sceneRef) => {
            const state = shareArchive === null
              ? null
              : (shareArchive.projects.find((entry) => entry.projectKey === sceneRef.projectKey)?.project ?? null);
            return {
              placeId: place.id,
              placeLabel: place.label,
              sceneRef,
              state,
            };
          }),
        );
        if (shareArchive !== null) return { world: activeWorld.manifest, projects };
        return {
          world: activeWorld.manifest,
          projects: await Promise.all(
            projects.map(async (entry) => ({
              ...entry,
              state: await projectStore.load(entry.sceneRef.projectKey),
            })),
          ),
        };
      },
      onEnter: async (node) => {
        if (activePanel === null) throw new Error("世界地图尚未加载");
        if (node.placeId === undefined) throw new Error("这个节点没有地点归属");
        await editor.flush();
        await activePanel.select(node.placeId, node.era ?? undefined);
        setView("diorama");
        if (node.objectId !== undefined) {
          editor.select(node.objectId);
        }
        showToast(`已进入 ${node.label}`);
      },
    });

if (brainPanel !== null && activeWorld !== null) {
  const brainButton = element<HTMLButtonElement>("brain-open");
  brainButton.disabled = false;
  const brainHint = element<HTMLElement>("brain-hint");
  const counts = activeWorld.manifest.places.reduce(
    (sum, place) => sum + place.scenes.length,
    0,
  );
  brainHint.textContent = `${activeWorld.manifest.places.length} 个地点 / ${counts} 个年代 · 跨场景语义关联`;
}

window.__m3 = {
  exportShare: async () => bytesToBase64(await exportShareBytes()),
  exportShareToStore: async () => installShare(await exportShareBytes()),
  importShare: async (base64) => {
    const id = await installShare(base64ToBytes(base64));
    const url = new URL(window.location.href);
    url.searchParams.set("share", id);
    url.searchParams.delete("scene");
    url.searchParams.delete("world");
    window.location.href = url.href;
    return id;
  },
  meta: () => shareArchive?.meta ?? null,
  mode: () => (shareArchive === null ? "edit" : "readonly"),
  scenePaths: () => (shareArchive === null ? [] : [...shareArchive.scenes.keys()]),
  shareId: () => new URLSearchParams(window.location.search).get("share"),
};

window.__brain = {
  panel: brainPanel,
  state: () => brainPanel?.state() ?? {
    opened: false,
    loading: false,
    mode: "3d",
    nodes: 0,
    edges: 0,
    visibleNodes: 0,
    visibleEdges: 0,
    matches: 0,
    labels: 0,
    labelTier: "none",
    query: "",
    era: null,
    stats: null,
    selectedId: null,
    selectedLabel: null,
  },
  nodes: () => brainPanel?.nodes() ?? [],
  open: () => brainPanel?.open(),
  select: (id) => brainPanel?.selectNode(id) ?? false,
  enter: async (id) => brainPanel?.enterNode(id) ?? false,
  refresh: async () => {
    await brainPanel?.refresh();
  },
  setFilter: (query, era = null) => brainPanel?.setFilter(query, era),
  clearFilter: () => brainPanel?.clearFilter(),
  setMode: (mode) => brainPanel?.setMode(mode) ?? false,
  setCameraDistance: (distance) => brainPanel?.setCameraDistance(distance),
};

const defaultScene = "/scenes/playroom/scene.json";
const activeShare = getShareArchive();
if (activeShare !== null && activePanel !== null) {
  const place = activeShare.world.places[0];
  const scene = place?.scenes[0];
  if (place === undefined || scene === undefined) {
    showError(new Error("分享包没有可浏览的地点"));
  } else {
    await activePanel.select(place.id, scene.era).catch(() => undefined);
  }
} else if (requestedScene !== null) {
  await loadScene(requestedScene).catch(() => undefined);
} else {
  const savedSelection =
    activeWorld === null ? null : readWorldSelection(window.localStorage, activeWorld.manifest);
  if (savedSelection !== null && activePanel !== null) {
    try {
      await activePanel.select(savedSelection.placeId, savedSelection.era);
    } catch {
      errorPanel.hidden = true;
      await loadScene(defaultScene).catch(() => undefined);
    }
  } else {
    await loadScene(defaultScene).catch(() => undefined);
  }
}
