import type { BackendId } from "./backends";
import type { ViewMode } from "./camera";
import { formatFps, formatMs } from "./metrics";
import { SAMPLE } from "./sample";
import { Stage, type BenchmarkReport, type StageMetrics } from "./stage";

const stageEl = document.querySelector<HTMLElement>("#stage")!;
const fpsEl = document.querySelector<HTMLElement>("#fps")!;
const p50El = document.querySelector<HTMLElement>("#p50")!;
const p95El = document.querySelector<HTMLElement>("#p95")!;
const loadEl = document.querySelector<HTMLElement>("#load")!;
const firstEl = document.querySelector<HTMLElement>("#first")!;
const splatsEl = document.querySelector<HTMLElement>("#splats")!;
const heapEl = document.querySelector<HTMLElement>("#heap")!;
const badgeEl = document.querySelector<HTMLElement>("#stage-badge")!;
const hintEl = document.querySelector<HTMLElement>("#hint")!;
const toastEl = document.querySelector<HTMLElement>("#toast")!;
const cutawayButton = document.querySelector<HTMLButtonElement>("#cutaway")!;
const resetButton = document.querySelector<HTMLButtonElement>("#reset")!;
const benchmarkButton = document.querySelector<HTMLButtonElement>("#benchmark")!;
const exportButton = document.querySelector<HTMLButtonElement>("#export")!;
const sampleEl = document.querySelector<HTMLElement>("#sample")!;
const sampleMetaEl = document.querySelector<HTMLElement>("#sample-meta")!;

const stage = new Stage(stageEl);
let currentBackend: BackendId | null = null;
let currentView: ViewMode = "diorama";
let busy = false;
let lastReport: BenchmarkReport | null = null;
let toastTimer = 0;

const backendLabels: Record<BackendId, string> = {
  spark: "Spark 2.4.0",
  gs3d: "GaussianSplats3D 0.4.7",
};

const viewLabels: Record<ViewMode, string> = {
  diorama: "沙盘",
  first_person: "第一人称",
};

function setActive(selector: string, attribute: string, value: string): void {
  document.querySelectorAll<HTMLElement>(selector).forEach((button) => {
    button.classList.toggle("active", button.dataset[attribute] === value);
  });
}

function showToast(message: string, ms = 2600): void {
  toastEl.textContent = message;
  toastEl.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), ms);
}

function formatBytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatCount(value: number): string {
  return value > 0 ? value.toLocaleString("en-US") : "—";
}

function updateHud(metrics: StageMetrics): void {
  fpsEl.textContent = formatFps(metrics.frames.avgFps);
  p50El.textContent = formatMs(metrics.frames.p50FrameMs);
  p95El.textContent = formatMs(metrics.frames.p95FrameMs);
  loadEl.textContent = metrics.loadMs > 0 ? formatMs(metrics.loadMs) : "—";
  firstEl.textContent = metrics.firstFrameMs > 0 ? formatMs(metrics.firstFrameMs) : "—";
  splatsEl.textContent = formatCount(metrics.splats);
  heapEl.textContent = metrics.heapMb == null ? "—" : `${metrics.heapMb.toFixed(1)} MB`;
  badgeEl.textContent = `${metrics.backendLabel} · ${viewLabels[metrics.viewMode]}${
    metrics.cutaway ? " · 剖屋" : ""
  }`;
  cutawayButton.disabled = !stage.supportsCutaway || busy;
  cutawayButton.classList.toggle("active", metrics.cutaway);
  cutawayButton.textContent =
    metrics.backend === "spark" ? "剖屋" : "剖屋（当前库不支持）";
}

function downloadReport(report: BenchmarkReport): void {
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `memory-scape-m0-1-${report.backendId}-${report.createdAt.replace(/[:.]/g, "-")}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

async function switchBackend(id: BackendId): Promise<void> {
  if (busy || (id === currentBackend && stage.backendId != null)) return;
  busy = true;
  benchmarkButton.disabled = true;
  exportButton.disabled = true;
  currentBackend = id;
  setActive("[data-backend]", "backend", id);
  showToast(`加载 ${backendLabels[id]}…`, 8000);
  hintEl.textContent = "加载中…";

  try {
    await stage.setBackend(id, (loaded, total) => {
      const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
      hintEl.textContent = `加载 ${backendLabels[id]} · ${percent}%`;
      badgeEl.textContent = `${backendLabels[id]} · 加载中 ${percent}%`;
    });
    currentView = "diorama";
    setActive("[data-view]", "view", currentView);
    hintEl.textContent =
      "拖拽旋转 · 滚轮缩放 · 切到第一人称后 WASD 移动、拖拽转头";
    exportButton.disabled = !lastReport;
    showToast(`${backendLabels[id]} 已加载`);
    updateHud(stage.getMetrics());
  } catch (error) {
    console.error(error);
    showToast(`加载失败：${error instanceof Error ? error.message : String(error)}`, 6000);
    hintEl.textContent = "加载失败，查看控制台";
  } finally {
    busy = false;
    benchmarkButton.disabled = false;
    updateHud(stage.getMetrics());
  }
}

document.querySelectorAll<HTMLButtonElement>("[data-backend]").forEach((button) => {
  button.addEventListener("click", () => {
    const id = button.dataset.backend as BackendId | undefined;
    if (id) void switchBackend(id);
  });
});

document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((button) => {
  button.addEventListener("click", () => {
    const view = button.dataset.view as ViewMode | undefined;
    if (!view || busy) return;
    currentView = view;
    setActive("[data-view]", "view", view);
    stage.setViewMode(view);
    hintEl.textContent =
      view === "first_person"
        ? "拖拽转头 · WASD 移动 · Shift 加速 · Esc 不锁定指针"
        : "拖拽旋转 · 滚轮缩放 · 切到第一人称后 WASD 移动、拖拽转头";
  });
});

cutawayButton.addEventListener("click", () => {
  if (busy) return;
  const next = !stage.getMetrics().cutaway;
  const applied = stage.setCutaway(next);
  if (!applied) {
    showToast("当前渲染库未暴露实时剖屋接口");
    return;
  }
  showToast(next ? "剖屋已开启：隐藏天花板与前墙" : "剖屋已关闭");
  updateHud(stage.getMetrics());
});

resetButton.addEventListener("click", () => {
  if (busy) return;
  stage.resetCamera();
  showToast("相机已重置");
});

benchmarkButton.addEventListener("click", async () => {
  if (busy) return;
  busy = true;
  benchmarkButton.disabled = true;
  cutawayButton.disabled = true;
  exportButton.disabled = true;
  showToast("基准运行 20 秒，请保持窗口在前台…", 20000);

  try {
    const report = await stage.runBenchmark(20);
    lastReport = report;
    window.__m01LastReport = report;
    exportButton.disabled = false;
    showToast(
      `完成：平均 ${formatFps(report.frames.avgFps)} FPS，P95 ${formatMs(
        report.frames.p95FrameMs,
      )}`,
      5000,
    );
    console.log("M0.1 benchmark report", report);
    downloadReport(report);
  } catch (error) {
    console.error(error);
    showToast(`基准失败：${error instanceof Error ? error.message : String(error)}`, 6000);
  } finally {
    busy = false;
    benchmarkButton.disabled = false;
    updateHud(stage.getMetrics());
  }
});

exportButton.addEventListener("click", () => {
  if (lastReport) downloadReport(lastReport);
});

sampleEl.textContent = SAMPLE.id;
sampleMetaEl.textContent = `公开样本：${SAMPLE.label} · ${formatCount(SAMPLE.splats)} splats · ${formatBytes(
  SAMPLE.bytes,
)}`;
stage.setMetricsListener(updateHud);
void switchBackend("spark");

declare global {
  interface Window {
    __m01Stage?: Stage;
    __m01LastReport?: BenchmarkReport;
  }
}
window.__m01Stage = stage;
