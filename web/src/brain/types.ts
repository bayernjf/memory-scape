import type { ProjectState } from "../editor/types";
import type { WorldManifest, WorldSceneRef } from "../world/types";

export type BrainNodeKind = "place" | "era" | "object" | "memory" | "story";

export type BrainEdgeKind =
  | "place-era"
  | "era-object"
  | "era-memory"
  | "memory-object"
  | "era-story"
  | "story-memory";

export interface BrainNode {
  id: string;
  kind: BrainNodeKind;
  label: string;
  meta: string;
  body?: string;
  sourceQuote?: string;
  placeId?: string;
  era?: string;
  projectKey?: string;
  objectId?: string;
  memoryId?: string;
  year?: number | null;
  status?: string;
  provenance?: string;
  weight: number;
  color: string;
  position: readonly [number, number, number];
}

export interface BrainEdge {
  id: string;
  source: string;
  target: string;
  kind: BrainEdgeKind;
  color: string;
}

export interface BrainProject {
  placeId: string;
  placeLabel: string;
  sceneRef: WorldSceneRef;
  state: ProjectState | null;
}

export interface BrainStats {
  places: number;
  eras: number;
  objects: number;
  memories: number;
  stories: number;
  edges: number;
}

export interface BrainGraph {
  nodes: BrainNode[];
  edges: BrainEdge[];
  stats: BrainStats;
}

export interface BrainSource {
  world: WorldManifest;
  projects: BrainProject[];
}
