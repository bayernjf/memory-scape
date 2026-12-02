import * as THREE from "three";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import type { ViewMode } from "../runtime/camera";
import type { SceneRuntime } from "../runtime/runtime";
import type { LoadedScene } from "../runtime/scene";
import { Autosave, type AutosaveStatus } from "../storage/autosave";
import type { ProjectStore } from "../storage/idb";
import type { MediaStore } from "../storage/opfs";
import { History } from "./history";
import { buildMproject, parseMproject, type MprojectMedia } from "../storage/mproject";
import {
  addMemory as addMemoryCommand,
  addObject as addObjectCommand,
  clearStory as clearStoryCommand,
  createProject,
  memoriesFor,
  memoryCount,
  nowIso,
  removeMemory as removeMemoryCommand,
  removeObject as removeObjectCommand,
  setStory as setStoryCommand,
  updateMemory as updateMemoryCommand,
  updateObject as updateObjectCommand,
  type AddMemoryInput,
  type MemoryPatch,
} from "./project";
import {
  applyProxyTransform,
  createProxyVisual,
  disposeProxyVisual,
  proxySize,
  setProxyLabel,
  setProxySelected,
  type ProxyVisual,
} from "./proxies";
import type {
  MediaRef,
  MemoryEntry,
  MemoryStatus,
  ProjectState,
  ProxyKind,
  SceneObject,
  Transform3D,
  Vec3,
} from "./types";
import { buildStoryContext } from "../story/context";
import {
  confirmStory as confirmStoryCommand,
  storyReferencesMemory,
  storyReferencesObject,
  updateStoryNarration as updateStoryNarrationCommand,
  validateStoryPlan,
} from "../story/model";
import { planStory } from "../story/planner";
import type { StoryPlan, StorySceneContext } from "../story/types";

export type TransformMode = "translate" | "rotate" | "scale";

export interface SceneEditorOptions {
  store: ProjectStore;
  mediaStore?: MediaStore | null;
  onStatus?: (message: string) => void;
}

export interface AttachResult {
  restored: boolean;
  objects: number;
  memories: number;
  projectKey: string;
}

export interface AttachOptions {
  /** M2 edit identity; defaults to the sceneId for M0/M1 projects. */
  projectKey?: string;
  /** Human-readable project name shown in storage/export. */
  projectLabel?: string;
  /** Read-only project state supplied by a share snapshot. */
  project?: ProjectState;
  /** Disable every write path; used by the read-only share viewer. */
  readOnly?: boolean;
}

export interface SaveInfo {
  status: AutosaveStatus;
  savedAt: Date | null;
}

const DEG = Math.PI / 180;
const CLICK_THRESHOLD_PX = 6;

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function round(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * M0.3 scene editor: proxy objects, transform gizmo, memory drafts and local
 * persistence. Editor writes are debounced through Autosave.
 */
export class SceneEditor {
  private readonly runtime: SceneRuntime;
  private readonly options: SceneEditorOptions;
  private readonly autosave: Autosave;
  private readonly root = new THREE.Group();
  private readonly visuals = new Map<string, ProxyVisual>();
  private readonly listeners = new Set<() => void>();
  private readonly raycaster = new THREE.Raycaster();
  private readonly history = new History<ProjectState>(100);

  private scene: LoadedScene | null = null;
  private state: ProjectState | null = null;
  private projectKeyValue: string | null = null;
  private selectedId: string | null = null;
  private labelsVisible = true;
  private transformMode: TransformMode = "translate";
  private viewModeValue: ViewMode = "diorama";
  private readOnlyValue = false;
  private gizmo: TransformControls | null = null;
  private pointerStart: { x: number; y: number } | null = null;
  private disposing = false;
  private upSign = 1;

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    this.pointerStart = { x: event.clientX, y: event.clientY };
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    const start = this.pointerStart;
    this.pointerStart = null;
    if (start === null || event.button !== 0) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_THRESHOLD_PX) return;
    if (this.gizmo?.dragging) return;
    this.select(this.pick(event));
  };

  constructor(runtime: SceneRuntime, options: SceneEditorOptions) {
    this.runtime = runtime;
    this.options = options;
    this.root.name = "m0.3-editor-root";
    this.autosave = new Autosave({
      save: (state) => options.store.save(this.projectKeyValue ?? state.sceneId, state),
      onStatus: () => this.notify(),
    });
    runtime.renderer.domElement.addEventListener("pointerdown", this.onPointerDown);
    runtime.renderer.domElement.addEventListener("pointerup", this.onPointerUp);
  }

  get project(): ProjectState | null {
    return this.state;
  }

  get projectKey(): string | null {
    return this.projectKeyValue;
  }

  get selectedObject(): SceneObject | null {
    if (this.state === null || this.selectedId === null) return null;
    return this.state.objects.find((object) => object.id === this.selectedId) ?? null;
  }

  get mode(): TransformMode {
    return this.transformMode;
  }

  get viewMode(): ViewMode {
    return this.viewModeValue;
  }

  get canUndo(): boolean {
    return this.history.canUndo;
  }

  get canRedo(): boolean {
    return this.history.canRedo;
  }

  historyInfo(): { undoDepth: number; redoDepth: number; undoLabel: string | null; redoLabel: string | null } {
    return {
      undoDepth: this.history.undoDepth,
      redoDepth: this.history.redoDepth,
      undoLabel: this.history.undoLabel,
      redoLabel: this.history.redoLabel,
    };
  }

  get hasMediaStore(): boolean {
    return Boolean(this.options.mediaStore);
  }

  get readOnly(): boolean {
    return this.readOnlyValue;
  }

  setReadOnly(value: boolean): void {
    this.readOnlyValue = value;
    if (value) this.gizmo?.detach();
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async attach(scene: LoadedScene, options: AttachOptions = {}): Promise<AttachResult> {
    await this.autosave.flush().catch(() => undefined);
    this.detachScene();
    this.history.clear();
    this.scene = scene;
    this.readOnlyValue = options.readOnly ?? false;
    const manifest = scene.manifest;
    this.upSign = manifest.coordinateSystem.up === "-Y" ? -1 : 1;
    this.projectKeyValue = options.projectKey ?? manifest.sceneId;

    let restored = false;
    let stored: ProjectState | null = options.project ?? null;
    if (stored !== null && stored.sceneId !== manifest.sceneId) {
      throw new Error(`分享项目属于场景 ${stored.sceneId}，当前场景是 ${manifest.sceneId}`);
    }
    if (stored === null && !this.readOnlyValue) {
      try {
        stored = await this.options.store.load(this.projectKeyValue);
      } catch (error) {
        this.options.onStatus?.(`本地项目无法读取，已新建：${asError(error).message}`);
      }
    }
    if (stored !== null) {
      if (stored.sceneId !== manifest.sceneId) {
        throw new Error(
          `项目 ${this.projectKeyValue} 属于场景 ${stored.sceneId}，当前场景是 ${manifest.sceneId}`,
        );
      }
      this.state = stored;
      restored = true;
    }
    if (this.state === null) {
      this.state = createProject({
        sceneId: manifest.sceneId,
        sceneTitle: manifest.title,
        ...(options.projectLabel === undefined ? {} : { name: options.projectLabel }),
      });
    }

    this.runtime.scene.add(this.root);
    this.rebuild();
    if (!restored && !this.readOnlyValue) this.autosave.schedule(this.state);
    this.notify();
    return {
      restored,
      objects: this.state.objects.length,
      memories: this.state.memories.length,
      projectKey: this.projectKeyValue,
    };
  }

  setViewMode(mode: ViewMode): void {
    this.viewModeValue = mode;
    if (mode === "first_person") {
      this.gizmo?.detach();
    } else {
      this.attachGizmo();
    }
    this.notify();
  }

  setTransformMode(mode: TransformMode): void {
    this.transformMode = mode;
    this.gizmo?.setMode(mode);
    this.notify();
  }

  setLabelsVisible(visible: boolean): void {
    this.labelsVisible = visible;
    for (const visual of this.visuals.values()) visual.label.visible = visible;
  }

  /** Hide editor-only labels, selection outlines and the transform gizmo for a clean film render. */
  setFilmMode(active: boolean): void {
    if (active) {
      this.gizmo?.detach();
      const helper = this.gizmo?.getHelper();
      if (helper) helper.visible = false;
      for (const visual of this.visuals.values()) {
        visual.group.visible = false;
        visual.label.visible = false;
        visual.selection.visible = false;
      }
      return;
    }
    for (const [objectId, visual] of this.visuals) {
      visual.group.visible = true;
      visual.label.visible = this.labelsVisible;
      setProxySelected(visual, objectId === this.selectedId);
    }
    const helper = this.gizmo?.getHelper();
    if (helper) helper.visible = this.selectedId !== null && this.viewModeValue === "diorama";
    this.attachGizmo();
  }

  select(id: string | null): void {
    const next = id !== null && this.visuals.has(id) ? id : null;
    if (next === this.selectedId) return;
    this.selectedId = next;
    for (const [objectId, visual] of this.visuals) {
      setProxySelected(visual, objectId === next);
    }
    this.attachGizmo();
    this.notify();
  }

  addObject(kind: ProxyKind, transform?: Transform3D): SceneObject | null {
    this.assertWritable("添加物件");
    this.assertDiorama("添加物件");
    if (this.state === null) return null;
    const placed = transform ?? this.nextPlacement(kind);
    const { state, object } = addObjectCommand(this.state, { kind, transform: placed });
    this.commit(state, "添加物件");
    const visual = createProxyVisual(object, this.upSign);
    this.visuals.set(object.id, visual);
    this.root.add(visual.group);
    this.autosave.schedule(state);
    this.select(object.id);
    this.notify();
    return object;
  }

  removeSelected(): void {
    this.assertWritable("删除物件");
    this.assertDiorama("删除物件");
    if (this.state === null || this.selectedId === null) return;
    const removedId = this.selectedId;
    const clearStory = this.state.story !== undefined && storyReferencesObject(this.state.story, removedId);
    let next = removeObjectCommand(this.state, removedId, nowIso());
    if (clearStory) next = clearStoryCommand(next, nowIso());
    if (!this.commit(next, clearStory ? "删除物件并清空故事线" : "删除物件")) return;
    const visual = this.visuals.get(removedId);
    if (visual) {
      disposeProxyVisual(visual);
      this.visuals.delete(removedId);
    }
    this.gizmo?.detach();
    this.selectedId = null;
    this.notify();
  }

  updateObject(id: string, patch: { name?: string; transform?: Transform3D }): void {
    this.assertWritable("修改物件");
    this.assertDiorama("修改物件");
    if (this.state === null) return;
    const next = updateObjectCommand(this.state, id, patch, nowIso());
    if (!this.commit(next, "修改物件")) return;
    const object = next.objects.find((entry) => entry.id === id);
    const visual = this.visuals.get(id);
    if (object && visual) {
      if (patch.transform) applyProxyTransform(visual.group, object.transform);
      if (patch.name !== undefined) {
        setProxyLabel(visual, object.name);
        visual.group.userData.objectId = object.id;
      }
    }
    this.notify();
  }

  setTransform(id: string, transform: Transform3D): void {
    this.updateObject(id, { transform });
  }

  entriesForSelected(): MemoryEntry[] {
    if (this.state === null || this.selectedId === null) return [];
    return memoriesFor(this.state, this.selectedId);
  }

  memoryCountFor(objectId: string): number {
    return this.state === null ? 0 : memoryCount(this.state, objectId);
  }

  addMemory(input: Omit<AddMemoryInput, "objectId"> & { objectId?: string }): MemoryEntry | null {
    this.assertWritable("添加记忆");
    if (this.state === null) return null;
    const objectId = input.objectId ?? this.selectedId;
    if (objectId === null) return null;
    const { state, entry } = addMemoryCommand(
      this.state,
      {
        objectId,
        title: input.title,
        ...(input.body === undefined ? {} : { body: input.body }),
        ...(input.year === undefined ? {} : { year: input.year }),
        ...(input.provenance === undefined ? {} : { provenance: input.provenance }),
        ...(input.sourceQuote === undefined ? {} : { sourceQuote: input.sourceQuote }),
      },
      nowIso(),
    );
    this.commit(state, "添加记忆");
    this.notify();
    return entry;
  }

  updateMemory(id: string, patch: MemoryPatch): void {
    this.assertWritable("编辑记忆");
    if (this.state === null) return;
    const next = updateMemoryCommand(this.state, id, patch, nowIso());
    if (!this.commit(next, "编辑记忆")) return;
    this.notify();
  }

  setMemoryStatus(id: string, status: MemoryStatus): void {
    this.assertWritable("修改记忆状态");
    if (this.state === null) return;
    const clearStory =
      status === "draft" &&
      this.state.story !== undefined &&
      storyReferencesMemory(this.state.story, id);
    let next = updateMemoryCommand(this.state, id, { status }, nowIso());
    if (clearStory) next = clearStoryCommand(next, nowIso());
    if (!this.commit(next, clearStory ? "退回草稿并清空故事线" : status === "confirmed" ? "确认记忆" : "退回草稿")) {
      return;
    }
    this.notify();
  }

  removeMemory(id: string): void {
    this.assertWritable("删除记忆");
    if (this.state === null) return;
    const clearStory = this.state.story !== undefined && storyReferencesMemory(this.state.story, id);
    let next = removeMemoryCommand(this.state, id, nowIso());
    if (clearStory) next = clearStoryCommand(next, nowIso());
    if (!this.commit(next, clearStory ? "删除记忆并清空故事线" : "删除记忆")) return;
    this.notify();
  }

  confirmedCount(): number {
    return this.state?.memories.filter((memory) => memory.status === "confirmed").length ?? 0;
  }

  story(): StoryPlan | null {
    return this.state?.story ?? null;
  }

  storyContext(): StorySceneContext | null {
    if (this.state === null || this.scene === null) return null;
    return buildStoryContext(this.state, this.scene.manifest);
  }

  generateStory(selectedMemoryIds: string[], targetDurationSec = 60): StoryPlan {
    this.assertWritable("生成故事线");
    if (this.state === null) throw new Error("项目尚未加载");
    const context = this.storyContext();
    if (context === null) throw new Error("场景尚未加载，无法规划故事");
    const story = planStory(context, { selectedMemoryIds, targetDurationSec }, nowIso());
    const next = setStoryCommand(this.state, story, nowIso());
    if (!this.commit(next, "生成故事线")) throw new Error("生成故事线失败");
    this.notify();
    return story;
  }

  updateStoryNarration(shotId: string, text: string): void {
    this.assertWritable("改写旁白");
    if (this.state === null || this.state.story === undefined) return;
    const story = updateStoryNarrationCommand(this.state.story, shotId, text, nowIso());
    this.commit(setStoryCommand(this.state, story, nowIso()), "改写旁白");
    this.notify();
  }

  confirmStory(): void {
    this.assertWritable("确认故事线");
    if (this.state === null || this.state.story === undefined) return;
    const context = this.storyContext();
    const issues = context === null
      ? ["场景尚未加载，无法校验故事"]
      : validateStoryPlan(this.state.story, context);
    if (issues.length > 0) throw new Error(`故事线未通过校验：${issues.slice(0, 3).join("；")}`);
    const story = confirmStoryCommand(this.state.story, nowIso());
    this.commit(setStoryCommand(this.state, story, nowIso()), "确认故事线");
    this.notify();
  }

  clearStory(): void {
    this.assertWritable("清空故事线");
    if (this.state === null || this.state.story === undefined) return;
    this.commit(clearStoryCommand(this.state, nowIso()), "清空故事线");
    this.notify();
  }

  undo(): boolean {
    this.assertWritable("撤销");
    if (this.state === null) return false;
    const entry = this.history.undo(this.state);
    if (entry === null) return false;
    this.restore(entry.state);
    return true;
  }

  redo(): boolean {
    this.assertWritable("重做");
    if (this.state === null) return false;
    const entry = this.history.redo(this.state);
    if (entry === null) return false;
    this.restore(entry.state);
    return true;
  }

  async attachMedia(memoryId: string, file: File): Promise<MediaRef | null> {
    this.assertWritable("附加媒体");
    const mediaStore = this.options.mediaStore;
    if (!mediaStore) throw new Error("OPFS 不可用，无法保存媒体");
    if (this.state === null) return null;
    const memory = this.state.memories.find((entry) => entry.id === memoryId);
    if (!memory) throw new Error(`记忆 ${memoryId} 不存在`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const asset = await mediaStore.put(bytes, file.type || "application/octet-stream", file.name);
    const next = updateMemoryCommand(
      this.state,
      memoryId,
      { media: [...memory.media, asset] },
      nowIso(),
    );
    this.commit(next, "附加媒体");
    this.notify();
    return asset;
  }

  async exportProject(): Promise<Blob> {
    if (this.state === null) throw new Error("当前没有可导出的项目");
    await this.autosave.flush();

    const references = new Map<string, MediaRef>();
    for (const memory of this.state.memories) {
      for (const reference of memory.media) references.set(reference.sha256, reference);
    }

    const media: MprojectMedia[] = [];
    for (const reference of references.values()) {
      const store = this.options.mediaStore;
      if (!store) throw new Error("OPFS 不可用，无法导出带媒体的项目");
      const [metadata, blob] = await Promise.all([
        store.metadata(reference.sha256),
        store.get(reference.sha256),
      ]);
      if (metadata === null || blob === null) {
        throw new Error(`媒体 ${reference.sha256} 缺失，无法导出`);
      }
      media.push({
        sha256: reference.sha256,
        mime: metadata.mime || reference.mime,
        name: metadata.name || reference.name,
        bytes: new Uint8Array(await blob.arrayBuffer()),
      });
    }

    const bytes = buildMproject(this.state, media);
    return new Blob([new Uint8Array(bytes)], { type: "application/zip" });
  }

  async importProject(data: Uint8Array): Promise<{ objects: number; memories: number; media: number }> {
    this.assertWritable("导入项目");
    if (this.scene === null) throw new Error("场景尚未加载，无法导入项目");
    const archive = await parseMproject(data);
    if (archive.project.sceneId !== this.scene.manifest.sceneId) {
      throw new Error(
        `项目属于场景 ${archive.project.sceneId}，当前场景是 ${this.scene.manifest.sceneId}`,
      );
    }
    const mediaStore = this.options.mediaStore;
    if (archive.media.length > 0 && !mediaStore) {
      throw new Error("OPFS 不可用，无法导入带媒体的项目");
    }
    for (const asset of archive.media) {
      await mediaStore?.put(asset.bytes, asset.mime, asset.name);
    }

    await this.autosave.flush().catch(() => undefined);
    this.history.clear();
    this.state = archive.project;
    this.selectedId = null;
    this.rebuild();
    this.autosave.schedule(this.state);
    await this.autosave.flush();
    this.notify();
    return {
      objects: archive.project.objects.length,
      memories: archive.project.memories.length,
      media: archive.media.length,
    };
  }

  async clearProject(): Promise<void> {
    this.assertWritable("清空项目");
    if (this.scene === null) return;
    await this.autosave.flush().catch(() => undefined);
    this.recordHistory("清空项目");
    await this.options.store.remove(this.projectKeyValue ?? this.scene.manifest.sceneId);
    this.state = createProject({
      sceneId: this.scene.manifest.sceneId,
      sceneTitle: this.scene.manifest.title,
    });
    this.selectedId = null;
    this.rebuild();
    this.autosave.schedule(this.state);
    this.notify();
  }

  async flush(): Promise<void> {
    await this.autosave.flush();
  }

  /** Re-read the current project from storage after an external import. */
  async reloadFromStore(): Promise<AttachResult | null> {
    if (this.scene === null || this.projectKeyValue === null) return null;
    this.autosave.cancelPending();
    const key = this.projectKeyValue;
    const stored = await this.options.store.load(key);
    if (stored === null) return null;
    if (stored.sceneId !== this.scene.manifest.sceneId) {
      throw new Error(`项目 ${key} 属于场景 ${stored.sceneId}，当前场景是 ${this.scene.manifest.sceneId}`);
    }
    this.state = stored;
    this.selectedId = null;
    this.history.clear();
    this.rebuild();
    this.notify();
    return {
      restored: true,
      objects: stored.objects.length,
      memories: stored.memories.length,
      projectKey: key,
    };
  }

  getSaveInfo(): SaveInfo {
    return { status: this.autosave.currentStatus, savedAt: this.autosave.lastSavedAt };
  }

  snapshot(): ProjectState | null {
    return this.state === null ? null : (structuredClone(this.state) as ProjectState);
  }

  counts(): { objects: number; memories: number } {
    return {
      objects: this.state?.objects.length ?? 0,
      memories: this.state?.memories.length ?? 0,
    };
  }

  dispose(): void {
    if (this.disposing) return;
    this.disposing = true;
    this.autosave.dispose();
    this.runtime.renderer.domElement.removeEventListener("pointerdown", this.onPointerDown);
    this.runtime.renderer.domElement.removeEventListener("pointerup", this.onPointerUp);
    this.detachScene();
  }

  private assertWritable(action: string): void {
    if (this.readOnlyValue) throw new Error(`只读分享快照不可${action}`);
  }

  private assertDiorama(action: string): void {
    if (this.readOnlyValue) throw new Error(`只读分享快照不可${action}`);
    if (this.viewModeValue !== "diorama") {
      throw new Error(`第一人称只读布景，无法${action}；请切回沙盘`);
    }
  }

  private recordHistory(label: string): void {
    if (this.state === null) return;
    this.history.record(this.state, label);
  }

  private commit(next: ProjectState, label: string): boolean {
    if (this.readOnlyValue) return false;
    if (this.state === null || next === this.state) return false;
    this.history.record(this.state, label);
    this.state = next;
    this.autosave.schedule(next);
    return true;
  }

  private restore(state: ProjectState): void {
    this.state = state;
    if (this.selectedId !== null && !state.objects.some((object) => object.id === this.selectedId)) {
      this.selectedId = null;
    }
    this.rebuild();
    this.autosave.schedule(state);
    this.notify();
  }

  private detachScene(): void {
    this.gizmo?.detach();
    const helper = this.gizmo?.getHelper();
    helper?.removeFromParent();
    this.gizmo?.dispose();
    this.gizmo = null;
    for (const visual of this.visuals.values()) disposeProxyVisual(visual);
    this.visuals.clear();
    this.root.clear();
    this.root.removeFromParent();
    this.pointerStart = null;
    this.selectedId = null;
    this.scene = null;
    this.state = null;
    this.projectKeyValue = null;
    this.upSign = 1;
    this.history.clear();
  }

  private rebuild(): void {
    for (const visual of this.visuals.values()) disposeProxyVisual(visual);
    this.visuals.clear();
    this.root.clear();
    if (this.state === null) return;
    for (const object of this.state.objects) {
      const visual = createProxyVisual(object, this.upSign);
      this.visuals.set(object.id, visual);
      this.root.add(visual.group);
    }
    if (this.selectedId !== null && this.visuals.has(this.selectedId)) {
      setProxySelected(this.visuals.get(this.selectedId) as ProxyVisual, true);
    } else {
      this.selectedId = null;
    }
    this.attachGizmo();
  }

  private attachGizmo(): void {
    if (this.readOnlyValue || this.viewModeValue !== "diorama" || this.selectedId === null) {
      this.gizmo?.detach();
      return;
    }
    const visual = this.visuals.get(this.selectedId);
    if (!visual) {
      this.gizmo?.detach();
      return;
    }
    const gizmo = this.ensureGizmo();
    gizmo.setMode(this.transformMode);
    gizmo.attach(visual.group);
  }

  private ensureGizmo(): TransformControls {
    if (this.gizmo !== null) return this.gizmo;
    const gizmo = new TransformControls(this.runtime.camera, this.runtime.renderer.domElement);
    gizmo.setSize(0.9);
    gizmo.addEventListener("dragging-changed", (event) => {
      const dragging = Boolean(event.value);
      this.runtime.setOrbitEnabled(!dragging);
      if (dragging) this.recordHistory("变换物件");
      if (!dragging) this.commitGizmoTransform();
    });
    gizmo.addEventListener("objectChange", () => this.applyGizmoTransform());
    this.runtime.scene.add(gizmo.getHelper());
    this.gizmo = gizmo;
    return gizmo;
  }

  private applyGizmoTransform(): void {
    if (this.readOnlyValue) return;
    if (this.state === null || this.selectedId === null) return;
    const visual = this.visuals.get(this.selectedId);
    if (!visual) return;
    const transform = this.readTransform(visual.group);
    this.state = updateObjectCommand(this.state, this.selectedId, { transform }, nowIso());
    this.autosave.schedule(this.state);
  }

  private commitGizmoTransform(): void {
    if (this.state === null || this.selectedId === null) return;
    const visual = this.visuals.get(this.selectedId);
    if (!visual) return;
    const object = this.state.objects.find((entry) => entry.id === this.selectedId);
    if (object) applyProxyTransform(visual.group, object.transform);
    this.notify();
  }

  private readTransform(group: THREE.Group): Transform3D {
    return {
      position: [round(group.position.x), round(group.position.y), round(group.position.z)],
      rotation: [
        round(group.rotation.x / DEG),
        round(group.rotation.y / DEG),
        round(group.rotation.z / DEG),
      ],
      scale: [round(group.scale.x), round(group.scale.y), round(group.scale.z)],
    };
  }

  private nextPlacement(kind: ProxyKind): Transform3D {
    const manifest = this.scene?.manifest;
    const bounds = manifest?.bounds;
    const target = manifest?.diorama.camera.target;
    const centerX = target?.[0] ?? (bounds ? ((bounds.min[0] ?? 0) + (bounds.max[0] ?? 0)) / 2 : 0);
    const centerZ = target?.[2] ?? (bounds ? ((bounds.min[2] ?? 0) + (bounds.max[2] ?? 0)) / 2 : 0);
    const spawn = manifest?.firstPerson.spawns[0];
    const eyeHeight = 1.6;
    const floorY =
      spawn !== undefined ? spawn.position[1] - this.upSign * eyeHeight : (bounds?.min[1] ?? 0);
    const index = this.state?.objects.length ?? 0;
    const columns = 5;
    const column = index % columns;
    const row = Math.floor(index / columns) % 4;
    const spacing = 0.62;
    const position: Vec3 = [
      round(centerX + (column - (columns - 1) / 2) * spacing),
      round(floorY + this.upSign * (proxySize(kind).height / 2 + 0.02)),
      round(centerZ + (row - 1.5) * spacing),
    ];
    return { position, rotation: [0, 0, 0], scale: [1, 1, 1] };
  }

  private pick(event: PointerEvent): string | null {
    const dom = this.runtime.renderer.domElement;
    const rect = dom.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(pointer, this.runtime.camera);
    const targets = Array.from(this.visuals.values(), (visual) => visual.body);
    const hit = this.raycaster.intersectObjects(targets, false)[0];
    const objectId = hit?.object.userData.objectId;
    return typeof objectId === "string" ? objectId : null;
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}
