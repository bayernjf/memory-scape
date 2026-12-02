import type { SceneEditor } from "../editor/editor";
import type { SceneRuntime } from "../runtime/runtime";
import { buildFilmSources, LocalTtsProvider, buildNarrationTrack } from "./tts";
import { renderFilm } from "./render";
import type { FilmArtifacts, FilmProgress } from "./types";
import type { StoryPlan } from "../story/types";

export interface FilmPanelHooks {
  onToast?: (message: string) => void;
  onError?: (error: Error) => void;
}

function element<T extends HTMLElement>(id: string): T {
  const value = document.getElementById(id);
  if (!value) throw new Error(`Missing element #${id}`);
  return value as T;
}

function totalDuration(story: StoryPlan): number {
  return Math.round(story.shots.reduce((sum, shot) => sum + shot.durationSec, 0) * 10) / 10;
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function downloadName(kind: "video" | "manifest" | "provenance" | "cover"): string {
  if (kind === "video") return "film.mp4";
  if (kind === "manifest") return "film.json";
  if (kind === "provenance") return "provenance.json";
  return "cover.png";
}

export class FilmPanel {
  private readonly editor: SceneEditor;
  private readonly runtime: SceneRuntime;
  private readonly hooks: FilmPanelHooks;
  private readonly trigger = element<HTMLButtonElement>("film-open");
  private readonly hint = element<HTMLElement>("film-hint");
  private readonly dialog = element<HTMLDialogElement>("film-dialog");
  private readonly closeButton = element<HTMLButtonElement>("film-close");
  private readonly summary = element<HTMLElement>("film-summary");
  private readonly checks = element<HTMLElement>("film-checks");
  private readonly sources = element<HTMLElement>("film-sources");
  private readonly exportButton = element<HTMLButtonElement>("film-export");
  private readonly progress = element<HTMLElement>("film-progress");
  private readonly progressBar = element<HTMLElement>("film-progress-bar");
  private readonly progressText = element<HTMLElement>("film-progress-text");
  private readonly error = element<HTMLElement>("film-error");
  private readonly result = element<HTMLElement>("film-result");
  private readonly preview = element<HTMLVideoElement>("film-preview");
  private readonly cover = element<HTMLImageElement>("film-cover");
  private readonly meta = element<HTMLElement>("film-meta");
  private readonly downloads = {
    video: element<HTMLAnchorElement>("film-download-video"),
    manifest: element<HTMLAnchorElement>("film-download-manifest"),
    provenance: element<HTMLAnchorElement>("film-download-provenance"),
    cover: element<HTMLAnchorElement>("film-download-cover"),
  };
  private readonly unsubscribe: () => void;
  private readonly tts = new LocalTtsProvider();
  private objectUrls: string[] = [];
  private exported: FilmArtifacts | null = null;
  private exporting = false;
  private progressState: FilmProgress | null = null;
  private errorMessage = "";

  constructor(editor: SceneEditor, runtime: SceneRuntime, hooks: FilmPanelHooks = {}) {
    this.editor = editor;
    this.runtime = runtime;
    this.hooks = hooks;
    this.unsubscribe = editor.subscribe(() => this.render());

    this.trigger.addEventListener("click", () => {
      this.dialog.showModal();
      this.render();
    });
    this.closeButton.addEventListener("click", () => this.dialog.close());
    this.dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      this.dialog.close();
    });
    this.exportButton.addEventListener("click", () => {
      void this.exportFilm().catch((error) => {
        const normalized = asError(error);
        this.errorMessage = normalized.message;
        this.error.hidden = false;
        this.error.textContent = `导出失败：${normalized.message}`;
        this.hooks.onError?.(normalized);
      });
    });
    this.render();
  }

  state(): {
    open: boolean;
    exporting: boolean;
    storyReady: boolean;
    storyDuration: number;
    progress: FilmProgress | null;
    error: string;
    exported: boolean;
    videoUrl: string | null;
    downloadNames: Record<string, string> | null;
  } {
    return {
      open: this.dialog.open,
      exporting: this.exporting,
      storyReady: this.editor.story()?.status === "ready",
      storyDuration: this.editor.story() === null ? 0 : totalDuration(this.editor.story() as StoryPlan),
      progress: this.progressState,
      error: this.errorMessage,
      exported: this.exported !== null,
      videoUrl: this.exported === null ? null : this.downloads.video.href,
      downloadNames: this.exported === null ? null : {
        video: this.downloads.video.download,
        manifest: this.downloads.manifest.download,
        provenance: this.downloads.provenance.download,
        cover: this.downloads.cover.download,
      },
    };
  }

  dispose(): void {
    this.unsubscribe();
    this.revokeUrls();
    if (this.dialog.open) this.dialog.close();
  }

  private revokeUrls(): void {
    for (const url of this.objectUrls) URL.revokeObjectURL(url);
    this.objectUrls = [];
  }

  private toast(message: string): void {
    this.hooks.onToast?.(message);
  }

  async exportFilm(): Promise<FilmArtifacts | null> {
    if (this.exporting) return null;
    const story = this.editor.story();
    if (!story) throw new Error("还没有故事线");
    if (story.status !== "ready") throw new Error("请先在故事工作台确认故事线");
    const duration = totalDuration(story);
    if (duration < 55 || duration > 65) throw new Error(`故事时长 ${duration}s 不在 55–65s`);

    const state = this.editor.snapshot() ?? { objects: [], memories: [] };
    const sources = buildFilmSources(story, state);
    if (sources.length === 0) throw new Error("故事线没有可追溯的来源");

    this.exporting = true;
    this.errorMessage = "";
    this.error.hidden = true;
    this.result.hidden = true;
    this.progress.hidden = false;
    this.progressState = null;
    this.render();
    this.setProgress({
      phase: "tts",
      current: 0,
      total: story.shots.length,
      message: "准备旁白",
    });

    try {
      const audio = await buildNarrationTrack(story, this.tts, (progress) => {
        this.setProgress(progress);
      });
      this.setProgress({
        phase: "audio",
        current: audio.samples.length,
        total: audio.samples.length,
        message: "旁白音轨已就绪",
      });
      this.editor.setFilmMode(true);
      let artifacts: FilmArtifacts;
      try {
        artifacts = await renderFilm({
          story,
          sources,
          audio,
          runtime: this.runtime,
          voice: "Tingting",
          onProgress: (progress) => this.setProgress(progress),
        });
      } finally {
        this.editor.setFilmMode(false);
      }
      this.showResult(artifacts);
      this.toast("短片已导出：MP4、film.json、provenance.json、封面");
      return artifacts;
    } finally {
      this.exporting = false;
      this.render();
    }
  }

  private setProgress(progress: FilmProgress): void {
    this.progressState = progress;
    const percent = progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;
    this.progressBar.style.width = `${Math.min(100, Math.max(0, percent))}%`;
    this.progressText.textContent = progress.message;
  }

  private showResult(artifacts: FilmArtifacts): void {
    this.revokeUrls();
    this.exported = artifacts;
    this.errorMessage = "";
    this.error.hidden = true;
    this.progress.hidden = true;
    this.result.hidden = false;

    const videoUrl = URL.createObjectURL(artifacts.video);
    this.objectUrls.push(videoUrl);
    this.preview.src = videoUrl;
    this.preview.load();
    this.downloads.video.href = videoUrl;
    this.downloads.video.download = downloadName("video");

    const manifestBlob = new Blob([JSON.stringify(artifacts.manifest, null, 2)], {
      type: "application/json",
    });
    const manifestUrl = URL.createObjectURL(manifestBlob);
    this.objectUrls.push(manifestUrl);
    this.downloads.manifest.href = manifestUrl;
    this.downloads.manifest.download = downloadName("manifest");

    const provenanceBlob = new Blob([JSON.stringify(artifacts.provenance, null, 2)], {
      type: "application/json",
    });
    const provenanceUrl = URL.createObjectURL(provenanceBlob);
    this.objectUrls.push(provenanceUrl);
    this.downloads.provenance.href = provenanceUrl;
    this.downloads.provenance.download = downloadName("provenance");

    if (artifacts.cover) {
      const coverUrl = URL.createObjectURL(artifacts.cover);
      this.objectUrls.push(coverUrl);
      this.cover.src = coverUrl;
      this.cover.hidden = false;
      this.downloads.cover.href = coverUrl;
      this.downloads.cover.download = downloadName("cover");
      this.downloads.cover.hidden = false;
    } else {
      this.cover.hidden = true;
      this.downloads.cover.hidden = true;
    }

    const manifest = artifacts.manifest;
    this.meta.textContent = `${manifest.durationSec}s · ${manifest.resolution.width}×${manifest.resolution.height} · ${
      manifest.codecs.video.toUpperCase()
    }/${manifest.codecs.audio.toUpperCase()} · ${manifest.shots.length} 镜头 · ${manifest.sources.length} 来源`;
  }

  private render(): void {
    const story = this.editor.story();
    const state = this.editor.snapshot() ?? { objects: [], memories: [] };
    const duration = story === null ? 0 : totalDuration(story);
    const ready = story?.status === "ready";
    const hasDiorama = story?.shots.some((shot) => shot.mode === "diorama") ?? false;
    const hasFirstPerson = story?.shots.some((shot) => shot.mode === "first_person") ?? false;
    const sources = story === null ? [] : buildFilmSources(story, state);
    const sourceCount = sources.length;

    this.trigger.disabled = !ready || duration < 55 || duration > 65;
    this.hint.textContent =
      story === null
        ? "先生成并确认故事线"
        : !ready
          ? "故事线还是草稿，确认后才能导出"
          : "已确认 · 可导出 55–65 秒短片";
    this.exportButton.disabled = this.exporting || !ready;
    this.exportButton.textContent = this.exporting ? "正在导出…" : "导出 MP4";

    if (story === null) {
      this.summary.textContent = "没有故事线。先回到故事工作台生成一条 55–65 秒故事线。";
      this.checks.replaceChildren();
      this.sources.textContent = "来源会在导出时从故事镜头关联的记忆中生成。";
      return;
    }
    this.summary.textContent = `${story.title} · ${duration}s · ${story.shots.length} 镜头`;
    this.sources.textContent =
      sourceCount === 0
        ? "没有可追溯来源，无法导出。"
        : `${sourceCount} 条来源 · 含 AI 重构 ${sources.filter((source) => source.provenance === "ai_reconstructed").length} 条`;
    this.checks.replaceChildren(
      this.check(ready, ready ? "故事线已确认" : "故事线尚未确认"),
      this.check(duration >= 55 && duration <= 65, `时长 ${duration}s（要求 55–65s）`),
      this.check(hasDiorama, "至少一个沙盘镜头"),
      this.check(hasFirstPerson, "至少一个第一人称镜头"),
      this.check(
        sourceCount > 0,
        sourceCount > 0 ? `${sourceCount} 条来源可追溯` : "缺少来源",
      ),
    );

    if (this.exported) {
      this.meta.textContent = `${this.exported.manifest.durationSec}s · ${
        this.exported.manifest.resolution.width
      }×${this.exported.manifest.resolution.height} · ${this.exported.manifest.codecs.video.toUpperCase()}/${
        this.exported.manifest.codecs.audio.toUpperCase()
      } · ${this.exported.manifest.shots.length} 镜头 · ${this.exported.manifest.sources.length} 来源`;
    }
  }

  private check(ok: boolean, text: string): HTMLElement {
    const row = document.createElement("div");
    row.className = `film-check ${ok ? "ok" : "bad"}`;
    const mark = document.createElement("span");
    mark.textContent = ok ? "✓" : "×";
    const copy = document.createElement("span");
    copy.textContent = text;
    row.append(mark, copy);
    return row;
  }
}

export function mountFilmPanel(
  editor: SceneEditor,
  runtime: SceneRuntime,
  hooks: FilmPanelHooks = {},
): FilmPanel {
  return new FilmPanel(editor, runtime, hooks);
}
