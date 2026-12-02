import { findWorldPlace, findWorldScene, worldSceneUrl } from "./model";
import type { CameraPreserveRequest, CameraRestoreOutcome } from "./camera-compat";
import type { LoadedWorld, WorldManifest, WorldPlace, WorldSceneRef } from "./types";
import type { WorldArchiveStats } from "./archive";

const SVG_NS = "http://www.w3.org/2000/svg";
const MAP_WIDTH = 1000;
const SELECTION_STORAGE_KEY = "memory-scape.world.selection.v1";

export interface WorldSelection {
  worldId: string;
  placeId: string;
  era: string;
}

export interface WorldLoadResult {
  projectKey: string;
  restored: boolean;
  objects: number;
  memories: number;
  camera?: CameraRestoreOutcome;
}

export interface WorldSceneLoadOptions {
  projectKey: string;
  expectedSceneId: string;
  displayTitle: string;
  /** Ask main.ts to carry the current camera into this scene when compatible. */
  preserveCamera?: CameraPreserveRequest;
}

export interface WorldPanelOptions {
  world: LoadedWorld;
  /** Read-only share snapshot: hide archive import/export controls. */
  readOnly?: boolean;
  loadScene: (url: string, options: WorldSceneLoadOptions) => Promise<WorldLoadResult>;
  countProject?: (projectKey: string) => Promise<{ objects: number; memories: number }>;
  exportArchive?: () => Promise<Blob>;
  importArchive?: (bytes: Uint8Array) => Promise<WorldArchiveStats>;
  reloadProject?: () => Promise<unknown>;
  onToast?: (message: string) => void;
}

export interface WorldPanel {
  open(): void;
  close(): void;
  select(placeId: string, era?: string): Promise<WorldLoadResult>;
  current(): (WorldSelection & { projectKey: string }) | null;
  places(): readonly WorldPlace[];
  /** Called when a non-world scene is loaded directly. */
  reset(): void;
  readonly world: WorldManifest;
}

interface SelectionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function svgElement<K extends keyof SVGElementTagNameMap>(
  name: K,
  attributes: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) {
    node.setAttribute(key, String(value));
  }
  return node;
}

function shortPlaceLabel(place: WorldPlace): string {
  return place.label.replace(/[（(][^）)]*[）)]/g, "").trim() || place.label;
}

function required<T extends Element>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing element #${id}`);
  return found as unknown as T;
}

export function readWorldSelection(
  storage: SelectionStorage | null,
  world: WorldManifest,
): WorldSelection | null {
  if (storage === null) return null;
  let parsed: unknown;
  try {
    const raw = storage.getItem(SELECTION_STORAGE_KEY);
    if (raw === null) return null;
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const record = parsed as Record<string, unknown>;
  if (record.worldId !== world.worldId) return null;
  if (typeof record.placeId !== "string") return null;
  const place = findWorldPlace(world, record.placeId);
  if (place === null) return null;
  const era = typeof record.era === "string" ? record.era : "";
  const scene = findWorldScene(world, place.id, era) ?? place.scenes[0];
  if (scene === undefined) return null;
  return { worldId: world.worldId, placeId: place.id, era: scene.era };
}

export function writeWorldSelection(
  storage: SelectionStorage | null,
  selection: WorldSelection,
): void {
  if (storage === null) return;
  try {
    storage.setItem(SELECTION_STORAGE_KEY, JSON.stringify(selection));
  } catch {
    // Storage can be unavailable in private windows; the map still works.
  }
}

export function clearWorldSelection(storage: SelectionStorage | null): void {
  if (storage === null) return;
  try {
    storage.removeItem(SELECTION_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function mountWorldPanel(options: WorldPanelOptions): WorldPanel {
  const { world } = options;
  const manifest = world.manifest;
  const dialog = required<HTMLDialogElement>("world-dialog");
  const openButton = required<HTMLButtonElement>("world-open");
  const closeButton = required<HTMLButtonElement>("world-close");
  const summary = required<HTMLElement>("world-summary");
  const count = required<HTMLElement>("world-count");
  const placeList = required<HTMLElement>("world-place-list");
  const selectedBox = required<HTMLElement>("world-selected");
  const errorBox = required<HTMLElement>("world-error");
  const map = required<SVGSVGElement>("world-map");
  const mapMeta = required<HTMLElement>("world-map-meta");
  const loading = required<HTMLElement>("world-loading");
  const loadingTitle = required<HTMLElement>("world-loading-title");
  const loadingDetail = required<HTMLElement>("world-loading-detail");
  const exportButton = required<HTMLButtonElement>("world-export");
  const importButton = required<HTMLButtonElement>("world-import");
  const archiveFile = required<HTMLInputElement>("world-archive-file");
  const readOnly = options.readOnly === true;
  exportButton.hidden = readOnly;
  importButton.hidden = readOnly;
  archiveFile.disabled = readOnly;
  const storage = readOnly || typeof window.localStorage === "undefined" ? null : window.localStorage;

  let selection: WorldSelection | null = null;
  let active: WorldSelection | null = null;
  let activeProjectKey: string | null = null;
  let busy = false;
  let archiveBusy = false;
  const projectCounts = new Map<string, { objects: number; memories: number }>();

  const sceneCount = manifest.places.reduce((sum, place) => sum + place.scenes.length, 0);
  summary.textContent = `${manifest.title} · ${manifest.places.length} 个地点 · ${sceneCount} 个年代版本`;
  count.textContent = `${manifest.places.length} 个地点 · ${sceneCount} 个年代`;
  mapMeta.textContent = `图幅 ${manifest.map.aspect.toFixed(2)} · ${manifest.map.streets.length} 条街道 · ${manifest.map.labels.length} 个标签`;

  function sceneFor(place: WorldPlace, era: string | undefined): WorldSceneRef | null {
    if (place.scenes.length === 0) return null;
    if (era === undefined) return place.scenes[0] ?? null;
    return findWorldScene(manifest, place.id, era);
  }

  function isCurrent(placeId: string, era: string): boolean {
    return selection?.placeId === placeId && selection.era === era;
  }

  function buildMap(): void {
    const height = MAP_WIDTH / manifest.map.aspect;
    map.setAttribute("viewBox", `0 0 ${MAP_WIDTH} ${height}`);
    map.setAttribute("preserveAspectRatio", "xMidYMid meet");
    map.replaceChildren();

    const background = svgElement("rect", {
      x: 0,
      y: 0,
      width: MAP_WIDTH,
      height,
      fill: manifest.map.background,
    });
    map.append(background);

    for (const street of manifest.map.streets) {
      const points = street.points
        .map((point) => `${(point.x * MAP_WIDTH).toFixed(2)},${(point.y * height).toFixed(2)}`)
        .join(" ");
      const line = svgElement("polyline", {
        points,
        class:
          street.width >= 0.012
            ? "world-street world-street-major"
            : street.width >= 0.006
              ? "world-street"
              : "world-street world-street-lane",
        "stroke-width": Math.max(2, street.width * MAP_WIDTH),
      });
      map.append(line);
      const middle = street.points[Math.floor(street.points.length / 2)];
      const pinLabels = manifest.places.map(shortPlaceLabel);
      if (
        middle !== undefined &&
        street.name.length > 0 &&
        !pinLabels.some((pin) => pin.includes(street.name) || street.name.includes(pin))
      ) {
        const label = svgElement("text", {
          x: middle.x * MAP_WIDTH,
          y: middle.y * height - 8,
          class: "world-street-label",
          "text-anchor": "middle",
        });
        label.textContent = street.name;
        map.append(label);
      }
    }

    const pinLabels = manifest.places.map(shortPlaceLabel);
    for (const label of manifest.map.labels) {
      if (pinLabels.includes(label.text)) continue;
      const text = svgElement("text", {
        x: label.position.x * MAP_WIDTH,
        y: label.position.y * height,
        class: label.kind === "district" ? "world-map-label" : "world-street-label",
        "text-anchor": "middle",
      });
      text.textContent = label.text;
      map.append(text);
    }

    for (const place of manifest.places) {
      const group = svgElement("g", {
        class: "world-pin",
        transform: `translate(${place.anchor.x * MAP_WIDTH} ${place.anchor.y * height})`,
        tabindex: 0,
        role: "button",
        "aria-label": `${place.label}，${place.scenes.length} 个年代`,
      });
      group.dataset.placeId = place.id;
      group.append(
        svgElement("circle", { class: "world-pin-hit", r: 34 }),
        svgElement("circle", { class: "world-pin-halo", r: 22 }),
        svgElement("circle", { class: "world-pin-dot", r: 7 }),
      );
      const label = svgElement("text", {
        y: -28,
        class: "world-pin-label",
        "text-anchor": "middle",
      });
      label.textContent = shortPlaceLabel(place);
      group.append(label);
      const activate = () => {
        if (busy) return;
        void select(place.id).catch(() => undefined);
      };
      group.addEventListener("click", activate);
      group.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          activate();
        }
      });
      map.append(group);
    }
    syncMapPins();
  }

  function syncMapPins(): void {
    for (const pin of map.querySelectorAll<SVGGElement>(".world-pin")) {
      pin.classList.toggle("current", pin.dataset.placeId === selection?.placeId);
    }
  }

  function renderPlaces(): void {
    placeList.replaceChildren();
    for (const place of manifest.places) {
      const card = document.createElement("article");
      card.className = "world-place";
      card.classList.toggle("current", place.id === selection?.placeId);

      const head = document.createElement("header");
      head.className = "world-place-head";
      const title = document.createElement("h5");
      title.textContent = place.label;
      const meta = document.createElement("span");
      meta.textContent = `${place.scenes.length} 个年代`;
      head.append(title, meta);

      const note = document.createElement("p");
      note.textContent =
        place.geo === undefined
          ? `地图锚点 ${(place.anchor.x * 100).toFixed(1)}% / ${(place.anchor.y * 100).toFixed(1)}%`
          : `地图锚点 ${(place.anchor.x * 100).toFixed(1)}% / ${(place.anchor.y * 100).toFixed(1)}% · ${place.geo.lat.toFixed(4)}, ${place.geo.lng.toFixed(4)}`;

      const row = document.createElement("div");
      row.className = "world-era-row";
      for (const scene of place.scenes) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "world-era";
        button.classList.toggle("current", isCurrent(place.id, scene.era));
        button.dataset.placeId = place.id;
        button.dataset.era = scene.era;
        button.disabled = busy;
        const era = document.createElement("strong");
        era.textContent = scene.era;
        const caption = document.createElement("span");
        const counts = projectCounts.get(scene.projectKey);
        caption.textContent =
          counts === undefined
            ? scene.title
            : `${scene.title} · ${counts.objects} 物件 / ${counts.memories} 记忆`;
        button.append(era, caption);
        button.addEventListener("click", () => {
          void select(place.id, scene.era).catch(() => undefined);
        });
        row.append(button);
      }

      card.append(head, note, row);
      placeList.append(card);
    }
  }

  function renderSelected(): void {
    selectedBox.replaceChildren();
    if (selection === null) {
      const empty = document.createElement("div");
      empty.className = "world-selected-empty";
      empty.textContent = "从地图或列表选择一个地点；同一地点的不同年代共用编辑身份之外的场景资产。";
      selectedBox.append(empty);
      return;
    }
    const place = findWorldPlace(manifest, selection.placeId);
    const scene = findWorldScene(manifest, selection.placeId, selection.era);
    if (place === null || scene === null) {
      selection = null;
      activeProjectKey = null;
      renderSelected();
      return;
    }

    const title = document.createElement("h5");
    title.textContent = `${place.label} · ${scene.era}`;
    const meta = document.createElement("div");
    meta.className = "world-selected-meta";
    meta.textContent = `${readOnly ? "项目身份" : "编辑身份"} ${scene.projectKey} · 资产 ${scene.sceneId}`;
    const current = document.createElement("p");
    current.className = "world-selected-quote";
    current.textContent =
      active?.placeId === place.id && active.era === scene.era && activeProjectKey === scene.projectKey
        ? readOnly
          ? `当前正在浏览：${scene.title}。只读快照按 projectKey 展示物件与记忆，不会写入本地存储；同地点切换会保留机位。`
          : `当前正在浏览：${scene.title}。编辑数据按 projectKey 独立保存，切换年代不会互相覆盖；同地点切换会保留机位，空间不兼容时回到目标年代默认视角。`
        : readOnly
          ? `待查看：${scene.title}。载入后只读展示该 projectKey 下的物件、记忆与故事。`
          : `待进入：${scene.title}。载入后会恢复该 projectKey 下的物件、记忆与故事；同地点切换会保留机位。`;

    const actions = document.createElement("div");
    actions.className = "world-selected-actions";
    const reload = document.createElement("button");
    reload.type = "button";
    reload.className = "ghost";
    reload.disabled = busy;
    reload.textContent =
      active?.placeId === place.id && active.era === scene.era && activeProjectKey === scene.projectKey
        ? "重新载入"
        : "进入这个年代";
    reload.addEventListener("click", () => {
      void select(place.id, scene.era).catch(() => undefined);
    });
    actions.append(reload);

    selectedBox.append(title, meta, current, actions);
  }

  function render(): void {
    renderPlaces();
    renderSelected();
    syncMapPins();
    errorBox.hidden = errorBox.textContent === "";
  }

  async function refreshCounts(): Promise<void> {
    const countProject = options.countProject;
    if (!countProject) return;
    projectCounts.clear();
    const entries = await Promise.all(
      manifest.places.flatMap((place) =>
        place.scenes.map(async (scene) => {
          try {
            return [scene.projectKey, await countProject(scene.projectKey)] as const;
          } catch {
            return null;
          }
        }),
      ),
    );
    for (const entry of entries) {
      if (entry !== null) projectCounts.set(entry[0], entry[1]);
    }
    renderPlaces();
  }

  function syncArchiveButtons(): void {
    if (readOnly) {
      exportButton.disabled = true;
      importButton.disabled = true;
      return;
    }
    const disabled = busy || archiveBusy || !options.exportArchive || !options.importArchive;
    exportButton.disabled = disabled || !options.exportArchive;
    importButton.disabled = disabled || !options.importArchive;
  }

  function archiveFileName(): string {
    return `${manifest.worldId.replace(/[^A-Za-z0-9._-]+/g, "-")}.mworld`;
  }

  async function runExport(): Promise<void> {
    if (archiveBusy || busy || !options.exportArchive) return;
    archiveBusy = true;
    syncArchiveButtons();
    errorBox.textContent = "";
    try {
      const blob = await options.exportArchive();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = archiveFileName();
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      options.onToast?.(`已导出 ${blob.size.toLocaleString("zh-CN")} 字节 .mworld`);
    } catch (error) {
      errorBox.textContent = `导出失败：${error instanceof Error ? error.message : String(error)}`;
    } finally {
      archiveBusy = false;
      syncArchiveButtons();
      render();
    }
  }

  async function runImport(file: File): Promise<void> {
    if (archiveBusy || busy || !options.importArchive) return;
    archiveBusy = true;
    syncArchiveButtons();
    errorBox.textContent = "";
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const stats = await options.importArchive(bytes);
      await refreshCounts();
      options.onToast?.(
        `已导入 ${stats.projects} 个项目 · ${stats.objects} 物件 / ${stats.memories} 记忆 / ${stats.media} 媒体`,
      );
      if (activeProjectKey !== null && stats.projectKeys.includes(activeProjectKey)) {
        await options.reloadProject?.();
        options.onToast?.("当前场景已从导入数据重新载入");
      }
    } catch (error) {
      errorBox.textContent = `导入失败：${error instanceof Error ? error.message : String(error)}`;
    } finally {
      archiveBusy = false;
      archiveFile.value = "";
      syncArchiveButtons();
      render();
    }
  }

  function setBusy(next: boolean, title = "", detail = ""): void {
    busy = next;
    loading.hidden = !next;
    loadingTitle.textContent = title;
    loadingDetail.textContent = detail;
    syncArchiveButtons();
    render();
  }

  async function select(placeId: string, era?: string): Promise<WorldLoadResult> {
    if (busy) throw new Error("正在加载另一个年代，请稍候");
    const place = findWorldPlace(manifest, placeId);
    if (place === null) throw new Error(`世界中没有地点 ${placeId}`);
    const scene = sceneFor(place, era);
    if (scene === null) throw new Error(`地点 ${placeId} 没有年代 ${era ?? ""}`.trim());
    const previousScene =
      active === null ? null : findWorldScene(manifest, active.placeId, active.era);

    selection = { worldId: manifest.worldId, placeId: place.id, era: scene.era };
    errorBox.textContent = "";
    setBusy(true, `正在进入 ${place.label} · ${scene.era}`, `${scene.title} · ${scene.projectKey}`);

    try {
      const result = await options.loadScene(worldSceneUrl(world.sourceUrl, scene), {
        projectKey: scene.projectKey,
        expectedSceneId: scene.sceneId,
        displayTitle: `${place.label} · ${scene.era}`,
        ...(active !== null && previousScene !== null
          ? {
              preserveCamera: {
                samePlace: active.placeId === place.id,
                fromSceneRef: previousScene,
                toSceneRef: scene,
              },
            }
          : {}),
      });
      active = { worldId: manifest.worldId, placeId: place.id, era: scene.era };
      activeProjectKey = result.projectKey;
      projectCounts.set(scene.projectKey, {
        objects: result.objects,
        memories: result.memories,
      });
      if (!readOnly) writeWorldSelection(storage, active);
      const cameraNote =
        result.camera === undefined
          ? ""
          : result.camera.restored
            ? " · 已保留切换前机位"
            : ` · ${result.camera.detail}`;
      options.onToast?.(`已进入 ${place.label} · ${scene.era}${cameraNote}`);
      if (dialog.open) dialog.close();
      return result;
    } catch (error) {
      errorBox.textContent = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      setBusy(false);
    }
  }

  function open(): void {
    if (dialog.open) return;
    errorBox.textContent = "";
    render();
    void refreshCounts().catch(() => undefined);
    dialog.showModal();
  }

  function close(): void {
    if (dialog.open) dialog.close();
  }

  function reset(): void {
    selection = null;
    active = null;
    activeProjectKey = null;
    if (!readOnly) clearWorldSelection(storage);
    render();
  }

  exportButton.addEventListener("click", () => {
    void runExport().catch(() => undefined);
  });
  importButton.addEventListener("click", () => archiveFile.click());
  archiveFile.addEventListener("change", () => {
    const file = archiveFile.files?.[0];
    if (file) void runImport(file).catch(() => undefined);
  });
  openButton.addEventListener("click", open);
  closeButton.addEventListener("click", close);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
  });

  syncArchiveButtons();
  buildMap();
  render();

  return {
    open,
    close,
    select,
    current: () =>
      active === null || activeProjectKey === null
        ? null
        : { ...active, projectKey: activeProjectKey },
    places: () => manifest.places,
    reset,
    world: manifest,
  };
}
