import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { buildBrainGraph } from "./graph";
import { filterBrainGraph, type BrainFilterResult } from "./filter";
import { layoutBrainGraph2D } from "./flat";
import {
  labelTierForDistance,
  selectLabelNodes,
  type BrainLabelTier,
} from "./lod";
import type {
  BrainEdge,
  BrainGraph,
  BrainNode,
  BrainNodeKind,
  BrainSource,
  BrainStats,
} from "./types";

export interface BrainPanelOptions {
  loadSource: () => Promise<BrainSource>;
  onEnter: (node: BrainNode) => Promise<void> | void;
}

export type BrainViewMode = "3d" | "2d";

export interface BrainPanelState {
  opened: boolean;
  loading: boolean;
  mode: BrainViewMode;
  nodes: number;
  edges: number;
  visibleNodes: number;
  visibleEdges: number;
  matches: number;
  labels: number;
  labelTier: BrainLabelTier;
  query: string;
  era: string | null;
  stats: BrainStats | null;
  selectedId: string | null;
  selectedLabel: string | null;
}

export interface BrainNodeSummary {
  id: string;
  kind: BrainNodeKind;
  label: string;
  placeId: string | null;
  era: string | null;
  objectId: string | null;
}

export interface BrainPanel {
  open(): void;
  close(): void;
  refresh(): Promise<void>;
  selectNode(id: string): boolean;
  enterNode(id: string): Promise<boolean>;
  enterSelected(): Promise<boolean>;
  clearSelection(): void;
  setFilter(query: string, era?: string | null): void;
  clearFilter(): void;
  setMode(mode: BrainViewMode): boolean;
  setCameraDistance(distance: number): void;
  state(): BrainPanelState;
  nodes(): BrainNodeSummary[];
}

const KIND_LABELS: Record<BrainNodeKind, string> = {
  place: "地点",
  era: "年代",
  object: "物件",
  memory: "记忆",
  story: "故事线",
};

const KIND_SIZE: Record<BrainNodeKind, number> = {
  place: 0.2,
  era: 0.15,
  story: 0.14,
  memory: 0.1,
  object: 0.07,
};

const KIND_OPACITY: Record<BrainNodeKind, number> = {
  place: 1,
  era: 0.96,
  story: 0.92,
  memory: 0.94,
  object: 0.8,
};

const FLAT_RADIUS: Record<BrainNodeKind, number> = {
  place: 9,
  era: 7,
  story: 6,
  memory: 4.5,
  object: 3.5,
};

function byId<T extends Element>(id: string): T {
  const element = document.getElementById(id);
  if (element === null) {
    throw new Error(`Missing brain panel element #${id}`);
  }
  return element as unknown as T;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function glowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context !== null) {
    const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
    gradient.addColorStop(0, "rgba(255,255,255,0.95)");
    gradient.addColorStop(0.18, "rgba(255,255,255,0.55)");
    gradient.addColorStop(0.45, "rgba(255,255,255,0.16)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 256);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function labelSprite(
  text: string,
  color: string,
  fontSize: number,
  width = 2.2,
): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context !== null) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.font = `600 ${fontSize}px "PingFang SC", "Avenir Next", sans-serif`;
    context.lineJoin = "round";
    context.lineWidth = 10;
    context.strokeStyle = "rgba(2, 6, 12, 0.86)";
    context.strokeText(text, 512, 68);
    context.shadowColor = color;
    context.shadowBlur = 24;
    context.fillStyle = color;
    context.fillText(text, 512, 68);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    opacity: 0.84,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(width, width / 8, 1);
  return sprite;
}

function actionLabel(node: BrainNode): string {
  switch (node.kind) {
    case "place":
      return "进入这个地点";
    case "era":
      return "进入这个年代";
    case "story":
      return "进入故事所在年代";
    default:
      return "进入现场";
  }
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgElement<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, String(value));
  }
  return node;
}

function disposeTree(root: THREE.Object3D, preserve?: ReadonlySet<THREE.Texture>): void {
  root.traverse((child) => {
    const object = child as THREE.Object3D & {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
    };
    object.geometry?.dispose();
    const materials = Array.isArray(object.material)
      ? object.material
      : object.material === undefined
        ? []
        : [object.material];
    for (const material of materials) {
      const mapped = material as THREE.Material & { map?: THREE.Texture | null };
      if (mapped.map !== null && mapped.map !== undefined && !preserve?.has(mapped.map)) {
        mapped.map.dispose();
      }
      material.dispose();
    }
  });
}

export function mountBrainPanel(options: BrainPanelOptions): BrainPanel {
  const dialog = byId<HTMLDialogElement>("brain-dialog");
  const stage = byId<HTMLDivElement>("brain-stage");
  const tooltip = byId<HTMLDivElement>("brain-tooltip");
  const loading = byId<HTMLDivElement>("brain-loading");
  const loadingTitle = byId<HTMLElement>("brain-loading-title");
  const loadingDetail = byId<HTMLElement>("brain-loading-detail");
  const empty = byId<HTMLDivElement>("brain-empty");
  const errorBox = byId<HTMLDivElement>("brain-error");
  const summary = byId<HTMLElement>("brain-summary");
  const statsLine = byId<HTMLElement>("brain-stats");
  const nodeCount = byId<HTMLElement>("brain-node-count");
  const card = byId<HTMLDivElement>("brain-card");
  const cardEmpty = byId<HTMLDivElement>("brain-card-empty");
  const resetButton = byId<HTMLButtonElement>("brain-reset");
  const refreshButton = byId<HTMLButtonElement>("brain-refresh");
  const closeButton = byId<HTMLButtonElement>("brain-close");
  const searchInput = byId<HTMLInputElement>("brain-search");
  const searchClear = byId<HTMLButtonElement>("brain-search-clear");
  const eraFilter = byId<HTMLDivElement>("brain-era-filter");
  const filterCount = byId<HTMLElement>("brain-filter-count");
  const modeButton = byId<HTMLButtonElement>("brain-mode");
  const footHint = byId<HTMLElement>("brain-foot-hint");
  const labelLayer = byId<HTMLDivElement>("brain-labels");
  const flatLayer = byId<HTMLDivElement>("brain-2d");
  const flatSvg = byId<SVGSVGElement>("brain-2d-svg");

  let graph: BrainGraph | null = null;
  let nodeById = new Map<string, BrainNode>();
  let edges: BrainEdge[] = [];
  let selected: BrainNode | null = null;
  let rememberedId: string | null = null;
  let refreshToken = 0;
  let initialized = false;
  let loadingNow = false;
  let filterQuery = "";
  let filterEra: string | null = null;
  let matchCount = 0;
  let visibleIds = new Set<string>();
  let viewEdges: BrainEdge[] = [];
  let viewGraph: BrainGraph | null = null;
  let viewMode: BrainViewMode = "3d";
  let webglFailed = false;
  let flatRender: (() => void) | null = null;
  let labelElements = new Map<string, HTMLSpanElement>();
  let visibleLabelCount = 0;
  let labelTier: BrainLabelTier = "none";
  let lastLabelUpdate = 0;
  let flatNodeElements = new Map<string, SVGGElement>();
  let flatEdgeElements = new Map<string, SVGLineElement>();
  let filterTimer: number | null = null;

  let renderer: THREE.WebGLRenderer | null = null;
  let composer: EffectComposer | null = null;
  let scene: THREE.Scene | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  let controls: OrbitControls | null = null;
  let worldGroup: THREE.Group | null = null;
  let graphGroup: THREE.Group | null = null;
  let shellMaterial: THREE.PointsMaterial | null = null;
  let shellPoints: THREE.Points | null = null;
  let glowSprite: THREE.Sprite | null = null;
  let hoverHalo: THREE.Sprite | null = null;
  let selectHalo: THREE.Sprite | null = null;
  let highlightLines: THREE.LineSegments | null = null;
  let raycaster: THREE.Raycaster | null = null;
  let pointer = new THREE.Vector2();
  let pointerDown: { x: number; y: number } | null = null;
  let lastInteraction = 0;
  let shellOpacityTarget = 0.7;
  let clock = new THREE.Clock();
  let sharedGlow: THREE.CanvasTexture | null = null;

  const resize = (): void => {
    if (renderer !== null && composer !== null && camera !== null) {
      const width = Math.max(1, stage.clientWidth);
      const height = Math.max(1, stage.clientHeight);
      renderer.setSize(width, height, false);
      composer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    if (viewMode === "2d") flatRender?.();
  };

  const updateHighlight = (node: BrainNode | null): void => {
    if (highlightLines === null) return;
    if (node === null) {
      highlightLines.visible = false;
      return;
    }
    const positions: number[] = [];
    for (const edge of viewEdges) {
      if (edge.source !== node.id && edge.target !== node.id) continue;
      const source = nodeById.get(edge.source);
      const target = nodeById.get(edge.target);
      if (source === undefined || target === undefined) continue;
      positions.push(...source.position, ...target.position);
    }
    if (positions.length === 0) {
      highlightLines.visible = false;
      return;
    }
    const geometry = highlightLines.geometry;
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeBoundingSphere();
    highlightLines.visible = true;
  };

  const relationCount = (node: BrainNode): number => {
    return edges.filter((edge) => edge.source === node.id || edge.target === node.id).length;
  };

  const neighborLabels = (node: BrainNode): string[] => {
    const labels: string[] = [];
    for (const edge of edges) {
      if (edge.source !== node.id && edge.target !== node.id) continue;
      const other = nodeById.get(edge.source === node.id ? edge.target : edge.source);
      if (other !== undefined && labels.length < 4) labels.push(other.label);
    }
    return [...new Set(labels)];
  };

  const syncEraButtons = (): void => {
    for (const button of eraFilter.querySelectorAll<HTMLButtonElement>("button")) {
      button.setAttribute("aria-pressed", String((button.dataset.era ?? "") === (filterEra ?? "")));
    }
  };

  const updateFilterUi = (result: BrainFilterResult | null): void => {
    searchClear.hidden = filterQuery.trim().length === 0;
    syncEraButtons();
    if (result === null) {
      filterCount.textContent = "—";
      return;
    }
    const queryActive = filterQuery.trim().length > 0;
    filterCount.textContent = queryActive
      ? `命中 ${result.matches.length} · 显示 ${result.visibleCount} / ${result.totalCount}`
      : `显示 ${result.visibleCount} / ${result.totalCount}`;
  };

  const renderEraOptions = (next: BrainGraph): void => {
    const eras = [...new Set(
      next.nodes
        .filter((node) => node.kind === "era" && node.era !== undefined)
        .map((node) => node.era as string),
    )].sort((left, right) => left.localeCompare(right, "zh-CN", { numeric: true }));
    eraFilter.replaceChildren();
    const addChip = (label: string, value: string): void => {
      const button = element("button", "brain-era-chip", label) as HTMLButtonElement;
      button.type = "button";
      button.dataset.era = value;
      button.addEventListener("click", () => setFilter(filterQuery, value.length === 0 ? null : value));
      eraFilter.append(button);
    };
    addChip("全部", "");
    for (const era of eras) addChip(era, era);
    syncEraButtons();
  };

  const cameraDistance = (): number => {
    if (camera === null || controls === null) return Number.POSITIVE_INFINITY;
    return camera.position.distanceTo(controls.target);
  };

  const hideAllLabels = (): void => {
    for (const label of labelElements.values()) label.hidden = true;
    visibleLabelCount = 0;
    labelTier = "none";
  };

  const updateModeUi = (): void => {
    const is2d = viewMode === "2d";
    if (renderer !== null) renderer.domElement.hidden = is2d;
    flatLayer.hidden = !is2d;
    labelLayer.hidden = is2d;
    modeButton.setAttribute("aria-pressed", String(is2d));
    modeButton.disabled = webglFailed;
    modeButton.textContent = webglFailed
      ? "2D 降级"
      : is2d
        ? "3D 视图"
        : "2D 视图";
    footHint.textContent = is2d
      ? "悬停看关系 · 单击看法 · 双击进入现场 · 切换 3D 恢复粒子视图"
      : "拖拽旋转 · 滚轮缩放 · 悬停看关系 · 单击看法 · 双击进入现场";
    stage.setAttribute("aria-label", is2d ? "2D 记忆脑图" : "3D 记忆脑图");
    if (is2d) hideAllLabels();
  };

  const rebuildLabelElements = (next: BrainGraph): void => {
    labelLayer.replaceChildren();
    labelElements = new Map();
    if (viewMode === "2d") {
      labelLayer.hidden = true;
      hideAllLabels();
      return;
    }
    labelLayer.hidden = false;
    for (const node of next.nodes) {
      if (node.kind !== "memory" && node.kind !== "object") continue;
      const label = element("span", "brain-label");
      label.dataset.kind = node.kind;
      label.style.setProperty("--label-color", node.color);
      label.append(element("i", ""));
      label.append(document.createTextNode(node.label));
      label.hidden = true;
      labelLayer.append(label);
      labelElements.set(node.id, label);
    }
    updateLabels(performance.now(), true);
  };

  const updateLabels = (now: number, force = false): void => {
    if (viewMode !== "3d" || graphGroup === null || camera === null || viewGraph === null) {
      hideAllLabels();
      return;
    }
    if (!force && now - lastLabelUpdate < 100) return;
    lastLabelUpdate = now;
    const distance = cameraDistance();
    labelTier = labelTierForDistance(distance);
    if (labelTier === "none") {
      hideAllLabels();
      return;
    }
    const chosen = selectLabelNodes(viewGraph.nodes, distance, selected?.id ?? null);
    const chosenIds = new Set(chosen.map((node) => node.id));
    const occupied: Array<{ left: number; top: number; right: number; bottom: number }> = [];
    const stageWidth = Math.max(1, stage.clientWidth);
    const stageHeight = Math.max(1, stage.clientHeight);
    graphGroup.updateMatrixWorld();
    let visible = 0;
    for (const [id, label] of labelElements) {
      const node = nodeById.get(id);
      if (node === undefined || !chosenIds.has(id) || !visibleIds.has(id)) {
        label.hidden = true;
        continue;
      }
      const world = new THREE.Vector3(...node.position);
      graphGroup.localToWorld(world);
      const projected = world.project(camera);
      if (projected.z < -1 || projected.z > 1) {
        label.hidden = true;
        continue;
      }
      const x = (projected.x * 0.5 + 0.5) * stageWidth;
      const y = (-projected.y * 0.5 + 0.5) * stageHeight;
      const width = Math.min(210, 28 + node.label.length * 10);
      const height = 18;
      const choices = [
        { left: x + 8, top: y },
        { left: x + 8, top: y - 16 },
        { left: x + 8, top: y + 16 },
        { left: x - width - 8, top: y },
      ];
      let placed: { left: number; top: number } | null = null;
      for (const choice of choices) {
        const box = {
          left: choice.left,
          top: choice.top - height / 2,
          right: choice.left + width,
          bottom: choice.top + height / 2,
        };
        if (
          box.left < 4
          || box.top < 4
          || box.right > stageWidth - 4
          || box.bottom > stageHeight - 4
        ) {
          continue;
        }
        if (occupied.some((entry) =>
          box.left < entry.right
          && box.right > entry.left
          && box.top < entry.bottom
          && box.bottom > entry.top
        )) {
          continue;
        }
        occupied.push(box);
        placed = choice;
        break;
      }
      if (placed === null) {
        label.hidden = true;
        continue;
      }
      label.style.left = `${placed.left}px`;
      label.style.top = `${placed.top}px`;
      label.hidden = false;
      visible += 1;
    }
    visibleLabelCount = visible;
  };

  const buildCard = (node: BrainNode): void => {
    card.replaceChildren();
    card.hidden = false;
    cardEmpty.hidden = true;
    errorBox.hidden = true;

    const head = element("div", "brain-card-head");
    const kind = element("span", "brain-kind", KIND_LABELS[node.kind]);
    kind.classList.add(`brain-kind-${node.kind}`);
    const meta = element("span", "brain-card-meta", node.meta);
    head.append(kind, meta);
    card.append(head);
    card.append(element("h4", "brain-card-title", node.label));

    const bodyText = node.body ?? (node.kind === "place" || node.kind === "era" ? node.meta : "");
    if (bodyText.length > 0) {
      card.append(element("p", "brain-card-body", bodyText));
    }

    const facts = element("dl", "brain-card-facts");
    const addFact = (term: string, value: string): void => {
      if (value.length === 0) return;
      facts.append(element("dt", "", term), element("dd", "", value));
    };
    if (node.kind === "memory") {
      addFact("年份", node.year === null || node.year === undefined ? "未记" : String(node.year));
      addFact("来源", node.provenance ?? "—");
      addFact("状态", node.status === "confirmed" ? "已确认" : "草稿");
    } else if (node.kind === "object") {
      addFact("类型", node.meta.split(" · ")[0] ?? "物件");
      addFact("年代", node.era ?? "—");
    } else if (node.kind === "era") {
      addFact("场景", node.meta);
    } else if (node.kind === "story") {
      addFact("镜头", node.meta);
    } else {
      addFact("地点", node.label);
    }
    const neighbors = neighborLabels(node);
    addFact("关联", `${relationCount(node)} 条`);
    if (neighbors.length > 0) addFact("相邻", neighbors.join(" · "));
    card.append(facts);

    if (node.sourceQuote !== undefined && node.sourceQuote.length > 0) {
      const quote = element("blockquote", "brain-card-quote");
      quote.append(element("span", "", "来源原话"), element("q", "", node.sourceQuote));
      card.append(quote);
    }

    const action = element("button", "brain-enter", actionLabel(node)) as HTMLButtonElement;
    action.type = "button";
    action.dataset.brainEnter = "1";
    action.addEventListener("click", () => {
      void enterNode(node);
    });
    card.append(action);

    card.scrollTop = 0;
  };

  function applyFlatSelection(): void {
    const selectedId = selected?.id ?? null;
    for (const [id, group] of flatNodeElements) {
      const active = id === selectedId;
      group.classList.toggle("is-selected", active);
      group.setAttribute("aria-selected", String(active));
    }
    if (viewGraph === null) return;
    for (const [id, line] of flatEdgeElements) {
      const edge = viewGraph.edges.find((candidate) => candidate.id === id);
      line.classList.toggle(
        "is-active",
        edge !== undefined && (edge.source === selectedId || edge.target === selectedId),
      );
    }
  }

  const clearSelection = (forget = false): void => {
    selected = null;
    if (forget) rememberedId = null;
    if (selectHalo !== null) selectHalo.visible = false;
    shellOpacityTarget = 0.7;
    updateHighlight(null);
    card.hidden = true;
    cardEmpty.hidden = false;
    cardEmpty.textContent = graph === null
      ? "先等记忆图谱亮起来"
      : "单击任意节点查看记忆，双击直接进入现场";
    applyFlatSelection();
    updateLabels(performance.now(), true);
  };

  const selectNode = (id: string): boolean => {
    const node = nodeById.get(id);
    if (node === undefined || !visibleIds.has(id)) return false;
    selected = node;
    rememberedId = id;
    if (selectHalo !== null) {
      selectHalo.position.set(...node.position);
      (selectHalo.material as THREE.SpriteMaterial).color.set(node.color);
      selectHalo.scale.setScalar(node.kind === "memory" ? 0.65 : 0.55);
      selectHalo.visible = true;
    }
    shellOpacityTarget = 0.24;
    buildCard(node);
    updateHighlight(node);
    applyFlatSelection();
    updateLabels(performance.now(), true);
    return true;
  };

  const enterNode = async (node: BrainNode): Promise<boolean> => {
    const button = card.querySelector<HTMLButtonElement>("[data-brain-enter]");
    if (button !== null) {
      button.disabled = true;
      button.textContent = "正在进入…";
    }
    errorBox.hidden = true;
    try {
      await options.onEnter(node);
      close();
      return true;
    } catch (error) {
      errorBox.hidden = false;
      errorBox.textContent = error instanceof Error ? error.message : String(error);
      return false;
    } finally {
      if (button !== null) {
        button.disabled = false;
        button.textContent = actionLabel(node);
      }
    }
  };

  const enterSelected = async (): Promise<boolean> => {
    if (selected === null) return false;
    return enterNode(selected);
  };

  const showFlatTooltip = (event: PointerEvent, node: BrainNode): void => {
    const rect = stage.getBoundingClientRect();
    tooltip.hidden = false;
    tooltip.textContent = `${node.label} · ${KIND_LABELS[node.kind]}`;
    tooltip.style.left = `${event.clientX - rect.left + 14}px`;
    tooltip.style.top = `${event.clientY - rect.top + 12}px`;
  };

  const renderFlatGraph = (): void => {
    const width = Math.max(1, stage.clientWidth);
    const height = Math.max(1, stage.clientHeight);
    flatSvg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    flatSvg.replaceChildren();
    flatNodeElements = new Map();
    flatEdgeElements = new Map();
    if (viewGraph === null || viewGraph.nodes.length === 0) {
      flatSvg.setAttribute("aria-label", "2D 记忆脑图：无节点");
      return;
    }

    const layout = layoutBrainGraph2D(viewGraph, width, height, 34);
    const edgeLayer = svgElement("g", { class: "brain-2d-edges" });
    for (const edge of viewGraph.edges) {
      const source = layout.points.get(edge.source);
      const target = layout.points.get(edge.target);
      if (source === undefined || target === undefined) continue;
      const line = svgElement("line", {
        class: "brain-2d-edge",
        x1: source.x,
        y1: source.y,
        x2: target.x,
        y2: target.y,
      });
      edgeLayer.append(line);
      flatEdgeElements.set(edge.id, line);
    }

    const nodeLayer = svgElement("g", { class: "brain-2d-nodes" });
    for (const node of viewGraph.nodes) {
      const point = layout.points.get(node.id);
      if (point === undefined) continue;
      const group = svgElement("g", {
        class: "brain-2d-node",
        "data-id": node.id,
        "data-kind": node.kind,
        role: "button",
        tabindex: "0",
        "aria-label": `${node.label} · ${KIND_LABELS[node.kind]}`,
      });
      group.style.setProperty("--node-color", node.color);
      const radius = FLAT_RADIUS[node.kind];
      group.append(
        svgElement("circle", {
          cx: point.x,
          cy: point.y,
          r: radius,
          fill: node.color,
          opacity: KIND_OPACITY[node.kind],
        }),
      );
      if (node.kind === "place" || node.kind === "era" || node.kind === "story") {
        const label = svgElement("text", {
          x: point.x + radius + 5,
          y: point.y + 3,
        });
        label.textContent = node.label.length > 18
          ? `${node.label.slice(0, 18)}…`
          : node.label;
        group.append(label);
      }
      group.addEventListener("click", (event) => {
        event.stopPropagation();
        selectNode(node.id);
      });
      group.addEventListener("dblclick", (event) => {
        event.stopPropagation();
        void enterNode(node);
      });
      group.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        selectNode(node.id);
      });
      group.addEventListener("pointerenter", (event) => showFlatTooltip(event, node));
      group.addEventListener("pointermove", (event) => showFlatTooltip(event, node));
      group.addEventListener("pointerleave", () => {
        tooltip.hidden = true;
      });
      nodeLayer.append(group);
      flatNodeElements.set(node.id, group);
    }
    flatSvg.append(edgeLayer, nodeLayer);
    flatSvg.setAttribute(
      "aria-label",
      `2D 记忆脑图：${viewGraph.nodes.length} 个节点，${viewGraph.edges.length} 条关联`,
    );
    applyFlatSelection();
  };

  flatRender = renderFlatGraph;

  const makeShell = (): void => {
    if (worldGroup === null) return;
    const random = mulberry32(0x51ed270b);
    const positions: number[] = [];
    const colors: number[] = [];
    const low = new THREE.Color("#2f46ff");
    const high = new THREE.Color("#b35cff");
    const target = 2400;
    let guard = 0;
    while (positions.length < target * 3 && guard < target * 8) {
      guard += 1;
      const side = random() < 0.5 ? -1 : 1;
      const theta = random() * Math.PI * 2;
      const phi = Math.acos(2 * random() - 1);
      const sinPhi = Math.sin(phi);
      const localX = 0.92 * sinPhi * Math.cos(theta);
      const localY = 0.68 * Math.cos(phi);
      const localZ = 1.02 * sinPhi * Math.sin(theta);
      const fold = 1
        + 0.05 * Math.sin(7 * theta + 4 * phi + side)
        + 0.028 * Math.sin(12 * theta - 3 * phi);
      const x = side * 0.58 + localX * fold;
      const y = localY * fold;
      const z = localZ * fold;
      if (Math.abs(x) < 0.085 && y > -0.35) continue;
      const mix = THREE.MathUtils.clamp(
        ((y + 0.8) / 1.6) * 0.55 + ((z + 1.05) / 2.1) * 0.45,
        0,
        1,
      );
      const color = low.clone().lerp(high, mix);
      const band = 0.5 + 0.5 * Math.sin(theta * 10 + phi * 7 + side * 1.7);
      color.multiplyScalar(0.58 + 0.5 * Math.abs(Math.sin(theta * 3 + phi * 2)) + 0.18 * band);
      positions.push(x, y, z);
      colors.push(color.r, color.g, color.b);
    }
    for (let index = 0; index < 220; index += 1) {
      const angle = random() * Math.PI * 2;
      const depth = random();
      const radius = 0.08 + depth * 0.1;
      positions.push(
        Math.cos(angle) * radius * 0.55,
        -0.62 - depth * 0.5,
        Math.sin(angle) * radius,
      );
      const color = new THREE.Color("#6b7dff").multiplyScalar(0.5 + 0.25 * random());
      colors.push(color.r, color.g, color.b);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    shellMaterial = new THREE.PointsMaterial({
      size: 0.021,
      vertexColors: true,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    shellPoints = new THREE.Points(geometry, shellMaterial);
    shellPoints.frustumCulled = false;
    shellPoints.renderOrder = 1;
    worldGroup.add(shellPoints);

    const starPositions: number[] = [];
    const starColors: number[] = [];
    for (let index = 0; index < 360; index += 1) {
      const theta = random() * Math.PI * 2;
      const phi = Math.acos(2 * random() - 1);
      const radius = 3.4 + random() * 4.2;
      starPositions.push(
        radius * Math.sin(phi) * Math.cos(theta),
        radius * Math.cos(phi),
        radius * Math.sin(phi) * Math.sin(theta),
      );
      const shade = 0.35 + random() * 0.4;
      starColors.push(0.42 * shade, 0.58 * shade, 1 * shade);
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute("position", new THREE.Float32BufferAttribute(starPositions, 3));
    starGeometry.setAttribute("color", new THREE.Float32BufferAttribute(starColors, 3));
    const stars = new THREE.Points(
      starGeometry,
      new THREE.PointsMaterial({
        size: 0.012,
        vertexColors: true,
        transparent: true,
        opacity: 0.5,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    stars.frustumCulled = false;
    worldGroup.add(stars);

    sharedGlow = glowTexture();
    glowSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: sharedGlow,
        color: 0x2448ff,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    glowSprite.scale.set(4.4, 3.2, 1);
    glowSprite.position.set(0, 0, -0.4);
    worldGroup.add(glowSprite);

    const violet = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: sharedGlow,
        color: 0xa855f7,
        transparent: true,
        opacity: 0.12,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    violet.scale.set(3.2, 2.4, 1);
    violet.position.set(0.8, 0.35, 0.2);
    worldGroup.add(violet);
  };

  const ensureScene = (): boolean => {
    if (initialized) return !webglFailed && scene !== null;
    initialized = true;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      webglFailed = true;
      renderer = null;
      return false;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x05080c, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.domElement.className = "brain-canvas";
    stage.prepend(renderer.domElement);
    renderer.domElement.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      webglFailed = true;
      setMode("2d");
      errorBox.hidden = false;
      errorBox.textContent = "WebGL 上下文丢失，已切换到 2D 视图。";
    });

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05080c);
    camera = new THREE.PerspectiveCamera(40, 1, 0.1, 80);
    camera.position.set(1.65, 0.78, 4.25);

    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = 3.0;
    controls.maxDistance = 8.5;
    controls.minPolarAngle = Math.PI * 0.22;
    controls.maxPolarAngle = Math.PI * 0.78;
    controls.target.set(0, 0, 0);

    worldGroup = new THREE.Group();
    scene.add(worldGroup);
    makeShell();

    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(
      new UnrealBloomPass(
        new THREE.Vector2(1, 1),
        1.14,
        0.9,
        0.045,
      ),
    );

    raycaster = new THREE.Raycaster();
    raycaster.params.Points = { threshold: 0.075 };

    renderer.domElement.addEventListener("pointerdown", (event) => {
      pointerDown = { x: event.clientX, y: event.clientY };
      lastInteraction = performance.now();
    });
    renderer.domElement.addEventListener("pointerup", (event) => {
      lastInteraction = performance.now();
      if (pointerDown === null || event.button !== 0) return;
      const moved = Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y);
      pointerDown = null;
      if (moved > 4) return;
      const node = pick(event.clientX, event.clientY);
      if (node === null) {
        clearSelection(true);
      } else {
        selectNode(node.id);
      }
    });
    renderer.domElement.addEventListener("dblclick", (event) => {
      const node = pick(event.clientX, event.clientY);
      if (node !== null) void enterNode(node);
    });
    renderer.domElement.addEventListener("pointermove", (event) => {
      lastInteraction = performance.now();
      if (event.buttons !== 0) {
        tooltip.hidden = true;
        return;
      }
      const node = pick(event.clientX, event.clientY);
      if (node === null) {
        tooltip.hidden = true;
        if (hoverHalo !== null) hoverHalo.visible = false;
        updateHighlight(selected);
        renderer?.domElement.style.setProperty("cursor", "grab");
        return;
      }
      renderer?.domElement.style.setProperty("cursor", "pointer");
      if (hoverHalo !== null) {
        hoverHalo.position.set(...node.position);
        (hoverHalo.material as THREE.SpriteMaterial).color.set(node.color);
        hoverHalo.scale.setScalar(node.kind === "memory" ? 0.7 : 0.55);
        hoverHalo.visible = true;
      }
      updateHighlight(node);
      const rect = stage.getBoundingClientRect();
      tooltip.hidden = false;
      tooltip.textContent = `${node.label} · ${KIND_LABELS[node.kind]}`;
      tooltip.style.left = `${event.clientX - rect.left + 14}px`;
      tooltip.style.top = `${event.clientY - rect.top + 12}px`;
    });
    renderer.domElement.addEventListener("pointerleave", () => {
      tooltip.hidden = true;
      if (hoverHalo !== null) hoverHalo.visible = false;
      updateHighlight(selected);
    });
    renderer.domElement.addEventListener("wheel", () => {
      lastInteraction = performance.now();
    }, { passive: true });

    window.addEventListener("resize", resize);
    clock = new THREE.Clock();
    resize();
    return true;
  };

  const pick = (clientX: number, clientY: number): BrainNode | null => {
    if (raycaster === null || camera === null || renderer === null || graphGroup === null) {
      return null;
    }
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    const pointGroups = graphGroup.children.filter(
      (child): child is THREE.Points =>
        child instanceof THREE.Points && Array.isArray(child.userData.nodes),
    );
    const hits = raycaster.intersectObjects(pointGroups, false);
    for (const hit of hits) {
      const nodes = hit.object.userData.nodes as BrainNode[];
      const node = nodes[hit.index ?? -1];
      if (node !== undefined) return node;
    }
    return null;
  };

  const rebuildGraph = (next: BrainGraph): void => {
    if (worldGroup === null) return;
    if (graphGroup !== null) {
      worldGroup.remove(graphGroup);
      disposeTree(graphGroup, sharedGlow === null ? undefined : new Set([sharedGlow]));
    }
    graphGroup = new THREE.Group();
    graphGroup.renderOrder = 2;
    worldGroup.add(graphGroup);

    if (sharedGlow === null) sharedGlow = glowTexture();

    const linePositions: number[] = [];
    const lineColors: number[] = [];
    for (const edge of next.edges) {
      const source = nodeById.get(edge.source);
      const target = nodeById.get(edge.target);
      if (source === undefined || target === undefined) continue;
      linePositions.push(...source.position, ...target.position);
      const color = new THREE.Color(edge.color);
      lineColors.push(color.r, color.g, color.b, color.r, color.g, color.b);
    }
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute("position", new THREE.Float32BufferAttribute(linePositions, 3));
    lineGeometry.setAttribute("color", new THREE.Float32BufferAttribute(lineColors, 3));
    const lineMaterial = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(lineGeometry, lineMaterial);
    lines.frustumCulled = false;
    lines.renderOrder = 2;
    graphGroup.add(lines);

    const kinds: BrainNodeKind[] = ["place", "era", "story", "memory", "object"];
    for (const kind of kinds) {
      const nodes = next.nodes.filter((node) => node.kind === kind);
      if (nodes.length === 0) continue;
      const positions: number[] = [];
      const colors: number[] = [];
      for (const node of nodes) {
        positions.push(...node.position);
        const color = new THREE.Color(node.color);
        colors.push(color.r, color.g, color.b);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      geometry.computeBoundingSphere();
      const material = new THREE.PointsMaterial({
        size: KIND_SIZE[kind],
        vertexColors: true,
        transparent: true,
        opacity: KIND_OPACITY[kind],
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      });
      const points = new THREE.Points(geometry, material);
      points.userData.nodes = nodes;
      points.frustumCulled = false;
      points.renderOrder = 4;
      graphGroup.add(points);
    }

    const memoryPositions: number[] = [];
    for (const node of next.nodes) {
      if (node.kind === "memory") memoryPositions.push(...node.position);
    }
    if (memoryPositions.length > 0) {
      const haloGeometry = new THREE.BufferGeometry();
      haloGeometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(memoryPositions, 3),
      );
      const haloMaterial = new THREE.PointsMaterial({
        size: 0.2,
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.09,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      });
      const memoryHalo = new THREE.Points(haloGeometry, haloMaterial);
      memoryHalo.frustumCulled = false;
      memoryHalo.renderOrder = 3;
      graphGroup.add(memoryHalo);
    }

    for (const node of next.nodes) {
      if (node.kind !== "place" && node.kind !== "era" && node.kind !== "story") continue;
      const placeNodes = next.nodes.filter((candidate) => candidate.kind === "place");
      const placeIndex = Math.max(0, placeNodes.findIndex((candidate) => candidate.id === node.id));
      const color = node.kind === "place"
        ? "#dbeafe"
        : node.kind === "era"
          ? "#9ad8ff"
          : "#e9d5ff";
      const sprite = labelSprite(
        node.label,
        color,
        node.kind === "place" ? 44 : node.kind === "era" ? 32 : 30,
        node.kind === "place" ? 1.9 : node.kind === "era" ? 1.55 : 1.4,
      );
      const labelY = node.kind === "place"
        ? node.position[1] + 0.42 + placeIndex * 0.2
        : node.kind === "story"
          ? node.position[1] + 0.24
          : node.position[1] + 0.24 + (node.position[2] < 0 ? -0.06 : 0.06);
      sprite.position.set(node.position[0], labelY, node.position[2]);
      sprite.renderOrder = 10;
      graphGroup.add(sprite);
    }

    const highlightGeometry = new THREE.BufferGeometry();
    highlightGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([], 3),
    );
    const highlightMaterial = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    highlightLines = new THREE.LineSegments(highlightGeometry, highlightMaterial);
    highlightLines.visible = false;
    highlightLines.frustumCulled = false;
    highlightLines.renderOrder = 5;
    graphGroup.add(highlightLines);

    const makeHalo = (scale: number, opacity: number): THREE.Sprite => {
      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: sharedGlow,
          color: 0xffffff,
          transparent: true,
          opacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      halo.scale.setScalar(scale);
      halo.visible = false;
      halo.renderOrder = 6;
      graphGroup?.add(halo);
      return halo;
    };
    hoverHalo = makeHalo(0.48, 0.55);
    selectHalo = makeHalo(0.62, 0.78);
  };

  const applyFilter = (): void => {
    if (graph === null) {
      updateFilterUi(null);
      return;
    }
    const result = filterBrainGraph(graph, { query: filterQuery, era: filterEra });
    visibleIds = new Set(result.graph.nodes.map((node) => node.id));
    viewEdges = result.graph.edges;
    viewGraph = result.graph;
    matchCount = result.matches.length;
    if (viewMode === "3d") {
      rebuildGraph(result.graph);
      rebuildLabelElements(result.graph);
    } else {
      flatRender?.();
    }
    updateFilterUi(result);
    nodeCount.textContent = filterQuery.trim().length > 0 || filterEra !== null
      ? `${result.visibleCount} / ${result.totalCount} 节点 · ${result.graph.edges.length} 关联`
      : `${result.totalCount} 节点 · ${result.graph.edges.length} 关联`;

    if (result.graph.nodes.length === 0) {
      empty.hidden = false;
      empty.textContent = graph.nodes.length === 0
        ? "这个世界还没有可聚合的记忆。先在地图里选一个地点，录入物件和记忆。"
        : "没有匹配的节点，试试其他关键词或年代。";
    } else {
      empty.hidden = true;
    }

    if (selected !== null && !visibleIds.has(selected.id)) {
      clearSelection();
    }
    if (rememberedId !== null && selected === null && visibleIds.has(rememberedId)) {
      selectNode(rememberedId);
    } else if (selected !== null) {
      selectNode(selected.id);
    }
  };

  const setFilter = (query: string, era: string | null = null): void => {
    filterQuery = query;
    filterEra = era;
    searchInput.value = query;
    applyFilter();
  };

  const scheduleFilter = (): void => {
    if (filterTimer !== null) window.clearTimeout(filterTimer);
    filterTimer = window.setTimeout(() => {
      filterTimer = null;
      applyFilter();
    }, 120);
  };

  const setMode = (mode: BrainViewMode): boolean => {
    if (mode === viewMode) {
      updateModeUi();
      if (mode === "2d") flatRender?.();
      return true;
    }
    if (mode === "3d" && !ensureScene()) {
      webglFailed = true;
      updateModeUi();
      errorBox.hidden = false;
      errorBox.textContent = "当前浏览器无法创建 WebGL 上下文，已保持 2D 视图。";
      return false;
    }
    viewMode = mode;
    updateModeUi();
    tooltip.hidden = true;
    if (mode === "2d") {
      renderer?.setAnimationLoop(null);
      flatRender?.();
    } else {
      if (viewGraph !== null) {
        rebuildGraph(viewGraph);
        rebuildLabelElements(viewGraph);
      }
      lastInteraction = performance.now();
      clock.start();
      renderer?.setAnimationLoop(tick);
      resize();
      updateLabels(performance.now(), true);
    }
    return true;
  };

  const setCameraDistance = (distance: number): void => {
    if (camera === null || controls === null) return;
    const clamped = Math.min(
      controls.maxDistance,
      Math.max(controls.minDistance, distance),
    );
    const direction = camera.position.clone().sub(controls.target).normalize();
    camera.position.copy(controls.target).addScaledVector(direction, clamped);
    camera.lookAt(controls.target);
    controls.update();
    lastInteraction = performance.now();
    updateLabels(performance.now(), true);
  };

  const renderSummary = (next: BrainGraph): void => {
    const stats = next.stats;
    statsLine.textContent =
      `${stats.places} 地点 · ${stats.eras} 年代 · ${stats.objects} 物件 · ${stats.memories} 记忆 · ${stats.stories} 故事线`;
    summary.textContent =
      `共 ${next.nodes.length} 个节点 / ${next.edges.length} 条关联 · 单击看关系，双击进入现场`;
    nodeCount.textContent = `${next.nodes.length} 节点 · ${next.edges.length} 关联`;
  };

  const refresh = async (): Promise<void> => {
    if (viewMode === "3d" && !ensureScene()) {
      setMode("2d");
    }
    const token = ++refreshToken;
    loadingNow = true;
    loading.hidden = false;
    loadingTitle.textContent = "正在感知记忆";
    loadingDetail.textContent = "聚合世界清单里的地点、物件、记忆与故事线…";
    errorBox.hidden = true;
    empty.hidden = true;
    summary.textContent = "读取世界记忆…";

    try {
      const source = await options.loadSource();
      if (token !== refreshToken) return;
      const next = buildBrainGraph(source);
      graph = next;
      nodeById = new Map(next.nodes.map((node) => [node.id, node]));
      edges = next.edges;
      renderEraOptions(next);
      if (
        filterEra !== null &&
        !next.nodes.some((node) => node.kind === "era" && node.era === filterEra)
      ) {
        filterEra = null;
      }
      clearSelection();
      renderSummary(next);
      applyFilter();
    } catch (error) {
      if (token !== refreshToken) return;
      graph = null;
      nodeById = new Map();
      edges = [];
      visibleIds = new Set();
      viewEdges = [];
      viewGraph = null;
      matchCount = 0;
      hideAllLabels();
      flatRender?.();
      updateFilterUi(null);
      summary.textContent = "记忆图谱读取失败";
      statsLine.textContent = "—";
      nodeCount.textContent = "—";
      if (graphGroup !== null && worldGroup !== null) {
        worldGroup.remove(graphGroup);
        disposeTree(graphGroup, sharedGlow === null ? undefined : new Set([sharedGlow]));
        graphGroup = null;
      }
      empty.hidden = true;
      errorBox.hidden = false;
      errorBox.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      if (token === refreshToken) {
        loadingNow = false;
        loading.hidden = true;
        resize();
      }
    }
  };

  const tick = (): void => {
    if (renderer === null || composer === null || controls === null) return;
    const delta = clock.getDelta();
    const now = performance.now();
    controls.update();
    if (worldGroup !== null && now - lastInteraction > 3200) {
      worldGroup.rotation.y += delta * 0.035;
    }
    if (shellMaterial !== null) {
      shellMaterial.opacity += (shellOpacityTarget - shellMaterial.opacity) * 0.06;
      shellMaterial.size = 0.018 + Math.sin(now * 0.0007) * 0.0015;
    }
    if (glowSprite !== null) {
      (glowSprite.material as THREE.SpriteMaterial).opacity =
        0.2 + Math.sin(now * 0.0006) * 0.035;
    }
    if (shellPoints !== null) {
      shellPoints.rotation.z = Math.sin(now * 0.00006) * 0.02;
    }
    updateLabels(now);
    composer.render();
  };

  const open = (): void => {
    if (dialog.open) return;
    if (viewMode === "3d" && !ensureScene()) setMode("2d");
    dialog.showModal();
    lastInteraction = performance.now();
    resize();
    clock.start();
    renderer?.setAnimationLoop(viewMode === "3d" ? tick : null);
    void refresh();
  };

  const close = (): void => {
    if (!dialog.open) return;
    dialog.close();
  };

  dialog.addEventListener("close", () => {
    renderer?.setAnimationLoop(null);
    tooltip.hidden = true;
    if (hoverHalo !== null) hoverHalo.visible = false;
  });
  closeButton.addEventListener("click", close);
  modeButton.addEventListener("click", () => {
    void setMode(viewMode === "3d" ? "2d" : "3d");
  });
  resetButton.addEventListener("click", () => {
    clearSelection(true);
    setFilter("", null);
    if (controls !== null) {
      controls.target.set(0, 0, 0);
    }
  });
  refreshButton.addEventListener("click", () => {
    void refresh();
  });
  searchInput.addEventListener("input", () => {
    filterQuery = searchInput.value;
    searchClear.hidden = filterQuery.trim().length === 0;
    scheduleFilter();
  });
  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setFilter("", filterEra);
    }
  });
  searchClear.addEventListener("click", () => {
    setFilter("", filterEra);
    searchInput.focus();
  });

  const openButton = document.getElementById("brain-open");
  if (openButton instanceof HTMLButtonElement) {
    openButton.addEventListener("click", open);
  }
  updateModeUi();

  return {
    open,
    close,
    refresh,
    selectNode,
    enterNode: async (id: string) => {
      const node = nodeById.get(id);
      if (node === undefined) return false;
      selectNode(id);
      return enterNode(node);
    },
    enterSelected,
    clearSelection,
    setFilter,
    clearFilter: () => setFilter("", null),
    setMode,
    setCameraDistance,
    state: () => ({
      opened: dialog.open,
      loading: loadingNow,
      mode: viewMode,
      nodes: graph?.nodes.length ?? 0,
      edges: graph?.edges.length ?? 0,
      visibleNodes: visibleIds.size,
      visibleEdges: viewEdges.length,
      matches: filterQuery.trim().length > 0 ? matchCount : 0,
      labels: visibleLabelCount,
      labelTier,
      query: filterQuery,
      era: filterEra,
      stats: graph?.stats ?? null,
      selectedId: selected?.id ?? null,
      selectedLabel: selected?.label ?? null,
    }),
    nodes: () =>
      graph?.nodes.map((node) => ({
        id: node.id,
        kind: node.kind,
        label: node.label,
        placeId: node.placeId ?? null,
        era: node.era ?? null,
        objectId: node.objectId ?? null,
      })) ?? [],
  };
}
