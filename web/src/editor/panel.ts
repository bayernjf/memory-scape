import type { SceneEditor } from "./editor";
import { PROVENANCE_LABELS, type MemoryEntry, type Provenance, type SceneObject } from "./types";

export interface EditorPanelHooks {
  onToast?: (message: string) => void;
  onError?: (error: Error) => void;
}

export interface EditorPanel {
  refresh(): void;
  dispose(): void;
}

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing element #${id}`);
  return found as T;
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString("zh-CN", { hour12: false });
}

function statusLabel(status: string): string {
  if (status === "pending") return "待保存…";
  if (status === "saving") return "保存中…";
  if (status === "saved") return "已保存";
  if (status === "error") return "保存失败";
  return "未保存";
}

function setInputValue(input: HTMLInputElement, value: string): void {
  if (document.activeElement === input) return;
  if (input.value !== value) input.value = value;
}

function numberValue(input: HTMLInputElement, fallback: number): number {
  const parsed = Number(input.value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function mountEditorPanel(editor: SceneEditor, hooks: EditorPanelHooks = {}): EditorPanel {
  const selectionHint = element<HTMLElement>("selection-hint");
  const nameInput = element<HTMLInputElement>("object-name");
  const positionInputs = [
    element<HTMLInputElement>("object-x"),
    element<HTMLInputElement>("object-y"),
    element<HTMLInputElement>("object-z"),
  ] as const;
  const rotationInput = element<HTMLInputElement>("object-ry");
  const scaleInput = element<HTMLInputElement>("object-scale");
  const deleteButton = element<HTMLButtonElement>("object-delete");

  const memoryHint = element<HTMLElement>("memory-hint");
  const memoryList = element<HTMLUListElement>("memory-list");
  const memoryQuote = element<HTMLElement>("memory-quote");
  const memoryQuoteText = element<HTMLElement>("memory-quote-text");
  const memoryTitle = element<HTMLInputElement>("memory-title");
  const memoryBody = element<HTMLTextAreaElement>("memory-body");
  const memoryYear = element<HTMLInputElement>("memory-year");
  const memoryProvenance = element<HTMLSelectElement>("memory-provenance");
  const memoryAdd = element<HTMLButtonElement>("memory-add");
  const memorySave = element<HTMLButtonElement>("memory-save");
  const memoryCancel = element<HTMLButtonElement>("memory-cancel");
  const memoryMedia = element<HTMLInputElement>("memory-media");
  const memoryMediaHint = element<HTMLElement>("memory-media-hint");

  const storageStatus = element<HTMLElement>("storage-status");
  const storageCount = element<HTMLElement>("storage-count");
  const labelsToggle = element<HTMLInputElement>("labels-toggle");
  const projectExport = element<HTMLButtonElement>("project-export");
  const projectImport = element<HTMLButtonElement>("project-import");
  const projectImportFile = element<HTMLInputElement>("project-import-file");
  const projectClear = element<HTMLButtonElement>("project-clear");
  const undoButton = element<HTMLButtonElement>("history-undo");
  const redoButton = element<HTMLButtonElement>("history-redo");
  const historyInfo = element<HTMLElement>("history-info");
  const memoryStatus = element<HTMLButtonElement>("memory-status");

  let editingMemoryId: string | null = null;

  function toast(message: string): void {
    hooks.onToast?.(message);
  }

  function fail(error: unknown): void {
    const normalized = asError(error);
    hooks.onError?.(normalized);
    toast(normalized.message);
  }

  function currentObject(): SceneObject | null {
    return editor.selectedObject;
  }

  function renderHistory(): void {
    const info = editor.historyInfo();
    undoButton.disabled = !editor.canUndo;
    redoButton.disabled = !editor.canRedo;
    undoButton.title = info.undoLabel === null ? "没有可撤销操作" : `撤销：${info.undoLabel}`;
    redoButton.title = info.redoLabel === null ? "没有可重做操作" : `重做：${info.redoLabel}`;
    historyInfo.textContent = `${info.undoDepth} 撤销 · ${info.redoDepth} 重做`;
  }

  function renderMode(): void {
    const diorama = editor.viewMode === "diorama";
    for (const button of document.querySelectorAll<HTMLButtonElement>("[data-add-object]")) {
      button.disabled = !diorama;
    }
    for (const button of document.querySelectorAll<HTMLButtonElement>("[data-transform-mode]")) {
      button.disabled = !diorama;
    }
  }

  function renderSelection(): void {
    const object = currentObject();
    const editable = object !== null && editor.viewMode === "diorama";
    nameInput.disabled = !editable;
    for (const input of positionInputs) input.disabled = !editable;
    rotationInput.disabled = !editable;
    scaleInput.disabled = !editable;
    deleteButton.disabled = !editable;

    if (!object) {
      selectionHint.textContent =
        editor.viewMode === "diorama"
          ? "未选中物件 · 点击场景中的代理体"
          : "第一人称 · 点击物件查看或录入记忆";
      setInputValue(nameInput, "");
      for (const input of positionInputs) setInputValue(input, "");
      setInputValue(rotationInput, "");
      setInputValue(scaleInput, "");
      return;
    }

    const count = editor.memoryCountFor(object.id);
    selectionHint.textContent =
      editor.viewMode === "diorama"
        ? `已选中 ${object.name} · ${count} 条记忆`
        : `第一人称 · ${object.name} · ${count} 条记忆（可轻量录入）`;
    setInputValue(nameInput, object.name);
    setInputValue(positionInputs[0], object.transform.position[0].toFixed(2));
    setInputValue(positionInputs[1], object.transform.position[1].toFixed(2));
    setInputValue(positionInputs[2], object.transform.position[2].toFixed(2));
    setInputValue(rotationInput, object.transform.rotation[1].toFixed(1));
    setInputValue(scaleInput, object.transform.scale[0].toFixed(2));
  }

  function memoryItem(entry: MemoryEntry): HTMLLIElement {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "memory-item";
    button.dataset.memoryId = entry.id;
    if (entry.id === editingMemoryId) button.classList.add("active");

    const title = document.createElement("span");
    title.className = "memory-item-title";
    title.textContent = entry.title;

    const meta = document.createElement("span");
    meta.className = "memory-item-meta";
    if (entry.status === "confirmed") meta.classList.add("confirmed");
    const year = entry.year === null ? "年份未填" : `${entry.year}`;
    meta.textContent = `${year} · ${PROVENANCE_LABELS[entry.provenance]} · ${
      entry.status === "draft" ? "草稿" : "已确认"
    }${entry.sourceQuote ? " · 有原话" : ""}${entry.media.length > 0 ? ` · ${entry.media.length} 媒体` : ""}`;

    button.append(title, meta);
    button.addEventListener("click", () => {
      editingMemoryId = entry.id;
      memoryTitle.value = entry.title;
      memoryBody.value = entry.body;
      memoryYear.value = entry.year === null ? "" : String(entry.year);
      memoryProvenance.value = entry.provenance;
      renderMemories();
      memoryTitle.focus();
      memoryTitle.setSelectionRange(0, 0);
    });
    item.append(button);
    return item;
  }

  function renderMemories(): void {
    const object = currentObject();
    memoryList.replaceChildren();
    if (!object) {
      memoryHint.textContent = "选中物件后可添加记忆草稿";
      memoryAdd.disabled = true;
      memorySave.disabled = true;
      memoryCancel.disabled = true;
      memoryQuote.hidden = true;
      return;
    }

    const entries = editor.entriesForSelected();
    const confirmed = entries.filter((entry) => entry.status === "confirmed").length;
    memoryHint.textContent =
      entries.length === 0
        ? `${object.name} 还没有记忆`
        : `${object.name} · ${entries.length} 条记忆 · 已确认 ${confirmed}`;
    for (const entry of entries) memoryList.append(memoryItem(entry));

    if (editingMemoryId !== null && !entries.some((entry) => entry.id === editingMemoryId)) {
      resetForm();
    }

    memoryAdd.disabled = false;
    memoryAdd.textContent = editingMemoryId === null ? "添加草稿" : "保存为新草稿";
    memorySave.disabled = editingMemoryId === null;
    memoryCancel.disabled = editingMemoryId === null;
    memoryMedia.disabled = editingMemoryId === null || !editor.hasMediaStore;
    memoryMediaHint.textContent = editor.hasMediaStore
      ? editingMemoryId === null
        ? "先选中一条记忆，再附加照片/录音（存 OPFS）"
        : "媒体按 sha256 内容寻址存入 OPFS"
      : "当前浏览器不支持 OPFS，媒体不可用";

    const editingEntry = entries.find((entry) => entry.id === editingMemoryId) ?? null;
    memoryStatus.disabled = editingEntry === null;
    memoryStatus.textContent =
      editingEntry?.status === "confirmed" ? "退回草稿" : "确认这条记忆";
    const sourceQuote = editingEntry?.sourceQuote;
    memoryQuote.hidden = sourceQuote === undefined;
    memoryQuoteText.textContent = sourceQuote ?? "";
  }

  function resetForm(): void {
    editingMemoryId = null;
    memoryTitle.value = "";
    memoryBody.value = "";
    memoryYear.value = "";
    memoryProvenance.value = "user_oral";
    memoryMedia.value = "";
    memoryQuote.hidden = true;
    memoryQuoteText.textContent = "";
  }

  function renderStorage(): void {
    const info = editor.getSaveInfo();
    const counts = editor.counts();
    storageStatus.textContent =
      info.status === "saved" && info.savedAt !== null
        ? `已保存 ${formatTime(info.savedAt)}`
        : statusLabel(info.status);
    storageCount.textContent = `${counts.objects} 物件 · ${counts.memories} 条目`;
  }

  function refresh(): void {
    renderMode();
    renderSelection();
    renderMemories();
    renderStorage();
    renderHistory();
  }

  function runUndo(): void {
    const label = editor.historyInfo().undoLabel;
    if (!editor.undo()) {
      toast("没有可撤销的操作");
      return;
    }
    toast(label === null ? "已撤销" : `已撤销：${label}`);
    refresh();
  }

  function runRedo(): void {
    const label = editor.historyInfo().redoLabel;
    if (!editor.redo()) {
      toast("没有可重做的操作");
      return;
    }
    toast(label === null ? "已重做" : `已重做：${label}`);
    refresh();
  }

  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-add-object]")) {
    button.addEventListener("click", () => {
      const kind = button.dataset.addObject;
      if (kind !== "box" && kind !== "cylinder" && kind !== "plane" && kind !== "sphere") return;
      try {
        const object = editor.addObject(kind);
        if (object) toast(`已添加 ${object.name}`);
      } catch (error) {
        fail(error);
      }
      refresh();
    });
  }

  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-transform-mode]")) {
    button.addEventListener("click", () => {
      const mode = button.dataset.transformMode;
      if (mode !== "translate" && mode !== "rotate" && mode !== "scale") return;
      editor.setTransformMode(mode);
      for (const entry of document.querySelectorAll<HTMLButtonElement>("[data-transform-mode]")) {
        entry.classList.toggle("active", entry.dataset.transformMode === mode);
      }
    });
  }

  nameInput.addEventListener("change", () => {
    const object = currentObject();
    if (!object || nameInput.value.trim().length === 0) return;
    editor.updateObject(object.id, { name: nameInput.value.trim() });
  });

  function commitTransform(update: (object: SceneObject) => SceneObject["transform"]): void {
    const object = currentObject();
    if (!object) return;
    try {
      editor.setTransform(object.id, update(object));
    } catch (error) {
      fail(error);
    }
  }

  for (const input of positionInputs) {
    input.addEventListener("change", () => {
      commitTransform((object) => ({
        ...object.transform,
        position: [
          numberValue(positionInputs[0], object.transform.position[0]),
          numberValue(positionInputs[1], object.transform.position[1]),
          numberValue(positionInputs[2], object.transform.position[2]),
        ],
      }));
    });
  }

  rotationInput.addEventListener("change", () => {
    commitTransform((object) => ({
      ...object.transform,
      rotation: [
        object.transform.rotation[0],
        numberValue(rotationInput, object.transform.rotation[1]),
        object.transform.rotation[2],
      ],
    }));
  });

  scaleInput.addEventListener("change", () => {
    commitTransform((object) => {
      const scale = Math.max(0.2, Math.min(4, numberValue(scaleInput, object.transform.scale[0])));
      return { ...object.transform, scale: [scale, scale, scale] };
    });
  });

  deleteButton.addEventListener("click", () => {
    const object = currentObject();
    if (!object) return;
    if (!window.confirm(`删除 ${object.name} 及其全部记忆草稿？`)) return;
    editor.removeSelected();
    resetForm();
    refresh();
  });

  memoryAdd.addEventListener("click", () => {
    const object = currentObject();
    if (!object) return;
    const title = memoryTitle.value.trim();
    if (title.length === 0) {
      toast("记忆草稿需要标题");
      return;
    }
    try {
      const yearText = memoryYear.value.trim();
      const entry = editor.addMemory({
        objectId: object.id,
        title,
        body: memoryBody.value,
        year: yearText.length === 0 ? null : Number(yearText),
        provenance: memoryProvenance.value as Provenance,
      });
      if (entry) {
        editingMemoryId = entry.id;
        toast(`已添加草稿「${entry.title}」`);
      }
    } catch (error) {
      fail(error);
    }
    refresh();
  });

  memorySave.addEventListener("click", () => {
    if (editingMemoryId === null) return;
    const title = memoryTitle.value.trim();
    if (title.length === 0) {
      toast("记忆草稿需要标题");
      return;
    }
    const yearText = memoryYear.value.trim();
    try {
      editor.updateMemory(editingMemoryId, {
        title,
        body: memoryBody.value,
        year: yearText.length === 0 ? null : Number(yearText),
        provenance: memoryProvenance.value as Provenance,
      });
      toast("草稿已更新");
    } catch (error) {
      fail(error);
    }
    refresh();
  });

  memoryCancel.addEventListener("click", () => {
    resetForm();
    refresh();
  });

  memoryMedia.addEventListener("change", () => {
    const file = memoryMedia.files?.[0];
    memoryMedia.value = "";
    if (!file || editingMemoryId === null) return;
    const memoryId = editingMemoryId;
    void editor
      .attachMedia(memoryId, file)
      .then((asset) => {
        if (asset) toast(`已存入 OPFS：${asset.name}（${asset.bytes} 字节）`);
        refresh();
      })
      .catch(fail);
  });

  function download(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  projectExport.addEventListener("click", () => {
    const sceneId = editor.project?.sceneId ?? "project";
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    projectExport.disabled = true;
    void editor
      .exportProject()
      .then((blob) => {
        download(blob, `${sceneId}-${stamp}.mproject`);
        toast(`已导出 ${(blob.size / 1024).toFixed(1)} KB`);
      })
      .catch(fail)
      .finally(() => {
        projectExport.disabled = false;
      });
  });

  projectImport.addEventListener("click", () => {
    projectImportFile.click();
  });

  projectImportFile.addEventListener("change", () => {
    const file = projectImportFile.files?.[0];
    projectImportFile.value = "";
    if (!file) return;
    projectImport.disabled = true;
    void file
      .arrayBuffer()
      .then((buffer) => editor.importProject(new Uint8Array(buffer)))
      .then((result) => {
        resetForm();
        toast(`已导入 ${result.objects} 物件 · ${result.memories} 条目 · ${result.media} 媒体`);
        refresh();
      })
      .catch(fail)
      .finally(() => {
        projectImport.disabled = false;
      });
  });

  undoButton.addEventListener("click", runUndo);
  redoButton.addEventListener("click", runRedo);

  memoryStatus.addEventListener("click", () => {
    if (editingMemoryId === null) return;
    const entry = editor.snapshot()?.memories.find((memory) => memory.id === editingMemoryId);
    if (!entry) return;
    const next = entry.status === "draft" ? "confirmed" : "draft";
    try {
      editor.setMemoryStatus(entry.id, next);
      toast(next === "confirmed" ? `已确认「${entry.title}」` : `已退回草稿「${entry.title}」`);
    } catch (error) {
      fail(error);
    }
    refresh();
  });

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!(event.metaKey || event.ctrlKey)) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }
    event.preventDefault();
    if (key === "y" || (key === "z" && event.shiftKey)) runRedo();
    else runUndo();
  };
  document.addEventListener("keydown", onKeyDown);

  labelsToggle.addEventListener("change", () => {
    editor.setLabelsVisible(labelsToggle.checked);
  });

  projectClear.addEventListener("click", () => {
    if (!window.confirm("清空当前场景的全部物件与记忆草稿？此操作不可撤销。")) return;
    void editor
      .clearProject()
      .then(() => {
        resetForm();
        toast("本项目已清空");
        refresh();
      })
      .catch(fail);
  });

  const unsubscribe = editor.subscribe(refresh);
  refresh();

  return {
    refresh,
    dispose: () => {
      document.removeEventListener("keydown", onKeyDown);
      unsubscribe();
    },
  };
}
