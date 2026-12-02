import {
  PROVENANCE_LABELS,
  PROXY_LABELS,
  type ProjectState,
} from "../editor/types";
import type { WorldPlace } from "../world/types";
import type {
  BrainEdge,
  BrainEdgeKind,
  BrainGraph,
  BrainNode,
  BrainProject,
  BrainSource,
} from "./types";

const PLACE_COLORS = ["#6ea8fe", "#7dd3fc", "#a7f3d0", "#f0abfc", "#fda4af"];
const EDGE_COLORS: Record<BrainEdgeKind, string> = {
  "place-era": "#4f6ef7",
  "era-object": "#3b82f6",
  "era-memory": "#64748b",
  "memory-object": "#f59e0b",
  "era-story": "#a855f7",
  "story-memory": "#d8b4fe",
};

function placeColor(index: number): string {
  return PLACE_COLORS[index % PLACE_COLORS.length] ?? PLACE_COLORS[0]!;
}

function placePositions(count: number): Array<readonly [number, number, number]> {
  if (count <= 0) return [];
  if (count === 1) return [[0, 0.08, 0]];
  const spacing = count === 2 ? 1.48 : Math.min(1.3, 2.7 / (count - 1));
  return Array.from({ length: count }, (_, index) => {
    const x = (index - (count - 1) / 2) * spacing;
    return [x, 0.08 + ((index % 2) - 0.5) * 0.08, 0] as const;
  });
}

function cloudPoint(
  center: readonly [number, number, number],
  index: number,
  total: number,
): readonly [number, number, number] {
  // Golden-angle spiral keeps the cluster stable across opens while avoiding
  // the grid-like look of a plain lattice.
  const angle = index * 2.399963229728653 + total * 0.17;
  const radius = 0.11 + 0.1 * Math.sqrt(index + 1);
  const y = (((index * 0.61803398875) % 1) - 0.5) * 0.72;
  return [
    center[0] + Math.cos(angle) * radius,
    center[1] + y * 0.72,
    center[2] + Math.sin(angle) * radius,
  ];
}

function eraCenter(
  placePosition: readonly [number, number, number],
  eraIndex: number,
  eraCount: number,
): readonly [number, number, number] {
  if (eraCount <= 1) return placePosition;
  const angle = (eraIndex / eraCount) * Math.PI * 2 + 0.5;
  return [
    placePosition[0] + Math.cos(angle) * 0.29,
    placePosition[1] + (eraIndex % 2) * 0.06,
    placePosition[2] + Math.sin(angle) * 0.46,
  ];
}

function nodeId(prefix: string, ...parts: string[]): string {
  return `${prefix}:${parts.join(":")}`;
}

function edge(
  edges: BrainEdge[],
  seen: Set<string>,
  source: string,
  target: string,
  kind: BrainEdgeKind,
): void {
  const id = `${kind}:${source}->${target}`;
  if (seen.has(id)) return;
  seen.add(id);
  edges.push({ id, source, target, kind, color: EDGE_COLORS[kind] });
}

function projectFor(
  projects: BrainProject[],
  place: WorldPlace,
  projectKey: string,
): BrainProject | undefined {
  return (
    projects.find(
      (project) => project.sceneRef.projectKey === projectKey && project.placeId === place.id,
    ) ?? projects.find((project) => project.sceneRef.projectKey === projectKey)
  );
}

function objectNode(
  placeId: string,
  projectKey: string,
  era: string,
  object: ProjectState["objects"][number],
  position: readonly [number, number, number],
): BrainNode {
  return {
    id: nodeId("object", projectKey, object.id),
    kind: "object",
    label: object.name,
    meta: `${PROXY_LABELS[object.kind]} · ${era}`,
    placeId,
    era,
    projectKey,
    objectId: object.id,
    weight: 0.85,
    color: "#a7f3d0",
    position,
  };
}

function memoryNode(
  placeId: string,
  projectKey: string,
  era: string,
  memory: ProjectState["memories"][number],
  position: readonly [number, number, number],
): BrainNode {
  return {
    id: nodeId("memory", projectKey, memory.id),
    kind: "memory",
    label: memory.title,
    meta: `${memory.year ?? "年份未记"} · ${memory.status === "confirmed" ? "已确认" : "草稿"}`,
    body: memory.body,
    ...(memory.sourceQuote === undefined ? {} : { sourceQuote: memory.sourceQuote }),
    placeId,
    era,
    projectKey,
    objectId: memory.objectId,
    memoryId: memory.id,
    year: memory.year,
    status: memory.status,
    provenance: PROVENANCE_LABELS[memory.provenance],
    weight: memory.status === "confirmed" ? 1.25 : 0.95,
    color: memory.status === "confirmed" ? "#fbbf24" : "#94a3b8",
    position,
  };
}

/** Build a deterministic semantic graph from the world manifest and saved projects. */
export function buildBrainGraph(source: BrainSource): BrainGraph {
  const { world, projects } = source;
  const nodes: BrainNode[] = [];
  const edges: BrainEdge[] = [];
  const edgeIds = new Set<string>();
  const nodeIds = new Set<string>();
  const placeAnchors = placePositions(world.places.length);

  const addNode = (node: BrainNode): void => {
    if (nodeIds.has(node.id)) return;
    nodeIds.add(node.id);
    nodes.push(node);
  };

  let eras = 0;
  let objects = 0;
  let memories = 0;
  let stories = 0;

  world.places.forEach((place, placeIndex) => {
    const placeNodeId = nodeId("place", place.id);
    const placePosition = placeAnchors[placeIndex] ?? [0, 0.08, 0];
    addNode({
      id: placeNodeId,
      kind: "place",
      label: place.label,
      meta: `${place.scenes.length} 个年代 · ${world.title}`,
      placeId: place.id,
      weight: 3.1,
      color: placeColor(placeIndex),
      position: placePosition,
    });

    place.scenes.forEach((sceneRef, eraIndex) => {
      eras += 1;
      const center = eraCenter(placePosition, eraIndex, place.scenes.length);
      const eraNodeId = nodeId("era", sceneRef.projectKey);
      const project = projectFor(projects, place, sceneRef.projectKey);
      const state = project?.state ?? null;
      const objectCount = state?.objects.length ?? 0;
      const memoryCount = state?.memories.length ?? 0;

      addNode({
        id: eraNodeId,
        kind: "era",
        label: sceneRef.era,
        meta: `${sceneRef.title} · ${objectCount} 物件 / ${memoryCount} 记忆`,
        placeId: place.id,
        era: sceneRef.era,
        projectKey: sceneRef.projectKey,
        weight: 2.0,
        color: "#7dd3fc",
        position: center,
      });
      edge(edges, edgeIds, placeNodeId, eraNodeId, "place-era");

      if (state === null) return;

      const objectIds = new Set<string>();
      state.objects.forEach((object, objectIndex) => {
        objects += 1;
        objectIds.add(object.id);
        const id = nodeId("object", sceneRef.projectKey, object.id);
        addNode(
          objectNode(
            place.id,
            sceneRef.projectKey,
            sceneRef.era,
            object,
            cloudPoint(center, objectIndex, objectCount + memoryCount),
          ),
        );
        edge(edges, edgeIds, eraNodeId, id, "era-object");
      });

      state.memories.forEach((memory, memoryIndex) => {
        memories += 1;
        const id = nodeId("memory", sceneRef.projectKey, memory.id);
        addNode(
          memoryNode(
            place.id,
            sceneRef.projectKey,
            sceneRef.era,
            memory,
            cloudPoint(center, objectCount + memoryIndex, objectCount + memoryCount),
          ),
        );
        if (objectIds.has(memory.objectId)) {
          edge(
            edges,
            edgeIds,
            id,
            nodeId("object", sceneRef.projectKey, memory.objectId),
            "memory-object",
          );
        } else {
          edge(edges, edgeIds, eraNodeId, id, "era-memory");
        }
      });

      if (state.story !== undefined) {
        stories += 1;
        const storyId = nodeId("story", sceneRef.projectKey);
        addNode({
          id: storyId,
          kind: "story",
          label: state.story.title,
          meta: `${state.story.shots.length} 镜头 · ${state.story.status === "ready" ? "已确认" : "草稿"}`,
          placeId: place.id,
          era: sceneRef.era,
          projectKey: sceneRef.projectKey,
          weight: 1.6,
          color: "#c084fc",
          position: [center[0], center[1] + 0.58, center[2]],
        });
        edge(edges, edgeIds, eraNodeId, storyId, "era-story");
        const storyMemoryIds = new Set(
          state.story.shots.flatMap((shot) => shot.memoryRefs),
        );
        for (const memoryId of storyMemoryIds) {
          const target = nodeId("memory", sceneRef.projectKey, memoryId);
          if (nodeIds.has(target)) {
            edge(edges, edgeIds, storyId, target, "story-memory");
          }
        }
      }
    });
  });

  return {
    nodes,
    edges,
    stats: {
      places: world.places.length,
      eras,
      objects,
      memories,
      stories,
      edges: edges.length,
    },
  };
}
