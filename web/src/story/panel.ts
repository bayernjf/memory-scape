import type { SceneEditor } from "../editor/editor";
import type { MemoryEntry, ProjectState } from "../editor/types";
import { validateStoryPlan } from "./model";
import type { StoryPlan, StoryShot } from "./types";

export interface StoryPanelHooks {
  onToast?: (message: string) => void;
  onError?: (error: Error) => void;
}

const MODE_LABELS: Record<StoryShot["mode"], string> = {
  diorama: "沙盘",
  first_person: "第一人称",
};

const STATUS_LABELS: Record<StoryPlan["status"], string> = {
  draft: "草稿",
  ready: "已确认",
};

const NARRATION_LABELS: Record<StoryShot["narration"]["provenance"], string> = {
  user_oral: "用户口述",
  ai_reconstructed: "AI 重构",
  system_generated: "系统生成",
};

function element<T extends HTMLElement>(id: string): T {
  const value = document.getElementById(id);
  if (!value) throw new Error(`Missing element #${id}`);
  return value as T;
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function totalDuration(story: StoryPlan): number {
  return Math.round(story.shots.reduce((sum, shot) => sum + shot.durationSec, 0) * 10) / 10;
}

export class StoryPanel {
  private readonly editor: SceneEditor;
  private readonly hooks: StoryPanelHooks;
  private readonly trigger = element<HTMLButtonElement>("story-open");
  private readonly hint = element<HTMLElement>("story-hint");
  private readonly dialog = element<HTMLDialogElement>("story-dialog");
  private readonly closeButton = element<HTMLButtonElement>("story-close");
  private readonly sub = element<HTMLElement>("story-sub");
  private readonly memoryList = element<HTMLElement>("story-memory-list");
  private readonly selectedCount = element<HTMLElement>("story-selected-count");
  private readonly selectAllButton = element<HTMLButtonElement>("story-select-all");
  private readonly selectNoneButton = element<HTMLButtonElement>("story-select-none");
  private readonly durationInput = element<HTMLInputElement>("story-duration");
  private readonly generateButton = element<HTMLButtonElement>("story-generate");
  private readonly title = element<HTMLElement>("story-title");
  private readonly status = element<HTMLElement>("story-status");
  private readonly total = element<HTMLElement>("story-total");
  private readonly validation = element<HTMLElement>("story-validation");
  private readonly shots = element<HTMLElement>("story-shots");
  private readonly confirmButton = element<HTMLButtonElement>("story-confirm");
  private readonly clearButton = element<HTMLButtonElement>("story-clear");
  private readonly unsubscribe: () => void;
  private selected = new Set<string>();
  private selectionTouched = false;
  private disposed = false;

  constructor(editor: SceneEditor, hooks: StoryPanelHooks = {}) {
    this.editor = editor;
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
    this.selectAllButton.addEventListener("click", () => this.selectAll());
    this.selectNoneButton.addEventListener("click", () => this.selectNone());
    this.generateButton.addEventListener("click", () => this.generate());
    this.confirmButton.addEventListener("click", () => this.confirm());
    this.clearButton.addEventListener("click", () => this.clear());
    this.render();
  }

  state(): {
    open: boolean;
    selected: string[];
    story: StoryPlan | null;
    totalDuration: number;
    issues: string[];
  } {
    const story = this.editor.story();
    const context = this.editor.storyContext();
    return {
      open: this.dialog.open,
      selected: [...this.selected],
      story,
      totalDuration: story === null ? 0 : totalDuration(story),
      issues: story === null ? [] : context === null ? ["场景尚未加载"] : validateStoryPlan(story, context),
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribe();
    if (this.dialog.open) this.dialog.close();
  }

  private toast(message: string): void {
    this.hooks.onToast?.(message);
  }

  private fail(error: unknown): void {
    const normalized = asError(error);
    this.hooks.onError?.(normalized);
  }

  private confirmedMemories(state: ProjectState | null): MemoryEntry[] {
    return state?.memories.filter((memory) => memory.status === "confirmed") ?? [];
  }

  private selectAll(): void {
    this.selectionTouched = true;
    const confirmed = this.confirmedMemories(this.editor.snapshot());
    const ids = confirmed.slice(0, 8).map((memory) => memory.id);
    this.selected = new Set(ids);
    if (confirmed.length > 8) this.toast("故事线单次最多选择 8 条记忆");
    this.render();
  }

  private selectNone(): void {
    this.selectionTouched = true;
    this.selected = new Set();
    this.render();
  }

  private pruneSelection(confirmed: MemoryEntry[]): void {
    if (!this.selectionTouched) {
      this.selected = new Set(confirmed.slice(0, 5).map((memory) => memory.id));
      return;
    }
    const valid = new Set(confirmed.map((memory) => memory.id));
    this.selected = new Set([...this.selected].filter((id) => valid.has(id)));
  }

  private generate(): void {
    const state = this.editor.snapshot();
    const confirmed = this.confirmedMemories(state);
    this.pruneSelection(confirmed);
    if (this.selected.size < 3) {
      this.toast("至少选择 3 条已确认记忆");
      return;
    }
    if (this.selected.size > 8) {
      this.toast("故事线单次最多选择 8 条记忆");
      return;
    }
    const target = Number(this.durationInput.value);
    if (!Number.isFinite(target) || target < 55 || target > 65) {
      this.toast("目标时长必须在 55–65 秒");
      return;
    }
    try {
      this.editor.generateStory([...this.selected], target);
      this.toast("已生成故事线，旁白可逐句改写");
      this.render();
    } catch (error) {
      this.fail(error);
    }
  }

  private confirm(): void {
    try {
      this.editor.confirmStory();
      this.toast("故事线已确认");
      this.render();
    } catch (error) {
      this.fail(error);
    }
  }

  private clear(): void {
    this.editor.clearStory();
    this.toast("故事线已清空");
    this.render();
  }

  private render(): void {
    if (this.disposed) return;
    const state = this.editor.snapshot();
    const confirmed = this.confirmedMemories(state);
    this.pruneSelection(confirmed);

    this.trigger.disabled = confirmed.length < 3;
    this.hint.textContent =
      confirmed.length < 3
        ? `再确认 ${3 - confirmed.length} 条记忆即可生成故事线`
        : `已确认 ${confirmed.length} 条 · 已选 ${this.selected.size} 条`;
    this.sub.textContent = `已确认 ${confirmed.length} 条记忆 · 选择 3–8 条生成 5–7 个镜头`;
    this.selectedCount.textContent = `${this.selected.size} / ${confirmed.length}`;
    this.generateButton.disabled = this.selected.size < 3 || this.selected.size > 8;
    this.renderPicker(confirmed, state);
    this.renderStory(state?.story ?? null, state);
  }

  private renderPicker(confirmed: MemoryEntry[], state: ProjectState | null): void {
    this.memoryList.replaceChildren();
    if (confirmed.length === 0) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = "还没有已确认记忆。先在热点面板确认至少 3 条。";
      this.memoryList.append(empty);
      return;
    }
    const objectNames = new Map(state?.objects.map((object) => [object.id, object.name]) ?? []);
    for (const memory of confirmed) {
      const label = document.createElement("label");
      label.className = "story-memory";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = memory.id;
      checkbox.checked = this.selected.has(memory.id);
      checkbox.addEventListener("change", () => {
        this.selectionTouched = true;
        if (checkbox.checked) this.selected.add(memory.id);
        else this.selected.delete(memory.id);
        this.selectedCount.textContent = `${this.selected.size} / ${confirmed.length}`;
        this.generateButton.disabled = this.selected.size < 3 || this.selected.size > 8;
      });
      const copy = document.createElement("span");
      const title = document.createElement("strong");
      title.textContent = memory.title;
      const meta = document.createElement("span");
      const year = memory.year === null ? "年份未填" : `${memory.year}`;
      meta.textContent = `${objectNames.get(memory.objectId) ?? "未知物件"} · ${year}`;
      copy.append(title, meta);
      label.append(checkbox, copy);
      this.memoryList.append(label);
    }
  }

  private renderStory(story: StoryPlan | null, state: ProjectState | null): void {
    this.shots.replaceChildren();
    if (story === null) {
      this.title.textContent = "尚未生成";
      this.status.textContent = "草稿";
      this.status.className = "story-status draft";
      this.total.textContent = "0s";
      this.validation.textContent = "选择已确认记忆，生成 5–7 个镜头；目标时长 55–65 秒。";
      this.validation.className = "story-validation";
      this.confirmButton.disabled = true;
      this.clearButton.disabled = true;
      const empty = document.createElement("p");
      empty.className = "story-empty";
      empty.textContent = "故事线会先生成沙盘开场、第一人称物件镜头和一个沙盘收束。";
      this.shots.append(empty);
      return;
    }

    const context = this.editor.storyContext();
    const issues = context === null ? ["场景尚未加载"] : validateStoryPlan(story, context);
    this.title.textContent = story.title;
    this.status.textContent = STATUS_LABELS[story.status];
    this.status.className = `story-status ${story.status}`;
    this.total.textContent = `${totalDuration(story)}s`;
    this.validation.className = `story-validation ${issues.length > 0 ? "error" : "ok"}`;
    this.validation.textContent =
      issues.length > 0
        ? `需修正：${issues.slice(0, 2).join("；")}`
        : "通过：5–7 镜头 · 55–65 秒 · 至少 1 个沙盘 + 1 个第一人称镜头";
    this.confirmButton.disabled = story.status === "ready" || issues.length > 0;
    this.clearButton.disabled = false;

    const objectNames = new Map(state?.objects.map((object) => [object.id, object.name]) ?? []);
    const memoryTitles = new Map(state?.memories.map((memory) => [memory.id, memory.title]) ?? []);
    story.shots.forEach((shot, index) => {
      const card = document.createElement("article");
      card.className = "story-shot";
      card.dataset.shotId = shot.id;

      const head = document.createElement("header");
      const number = document.createElement("span");
      number.className = "story-shot-number";
      number.textContent = `镜头 ${String(index + 1).padStart(2, "0")}`;
      const mode = document.createElement("span");
      mode.className = `story-mode ${shot.mode}`;
      mode.textContent = MODE_LABELS[shot.mode];
      const duration = document.createElement("span");
      duration.className = "story-shot-duration";
      duration.textContent = `${shot.durationSec}s · ${shot.transition}`;
      head.append(number, mode, duration);

      const meta = document.createElement("div");
      meta.className = "story-shot-meta";
      meta.textContent = `${shot.objectRefs.map((id) => objectNames.get(id) ?? id).join(" / ")} · ${
        shot.memoryRefs.map((id) => memoryTitles.get(id) ?? id).join("、")
      }`;

      const label = document.createElement("label");
      label.className = "field story-narration-field";
      const labelText = document.createElement("span");
      labelText.textContent = `旁白 · ${NARRATION_LABELS[shot.narration.provenance]}`;
      const textarea = document.createElement("textarea");
      textarea.className = "story-narration";
      textarea.rows = 2;
      textarea.maxLength = 240;
      textarea.value = shot.narration.text;
      textarea.dataset.shotId = shot.id;
      textarea.addEventListener("change", () => {
        try {
          this.editor.updateStoryNarration(shot.id, textarea.value);
          this.toast("旁白已保存，故事线回到草稿");
        } catch (error) {
          textarea.value = shot.narration.text;
          this.fail(error);
        }
      });
      label.append(labelText, textarea);

      const source = document.createElement("div");
      source.className = "story-source";
      source.textContent = `来源：${shot.narration.sourceRefs
        .map((ref) => memoryTitles.get(ref.memoryId) ?? ref.memoryId)
        .join("、")}`;

      card.append(head, meta, label, source);
      this.shots.append(card);
    });
  }
}

export function mountStoryPanel(editor: SceneEditor, hooks: StoryPanelHooks = {}): StoryPanel {
  return new StoryPanel(editor, hooks);
}
