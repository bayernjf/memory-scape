import type { DioramaCamera, FirstPersonSpawn, Vec3 } from "../runtime/scene";

export type { Vec3 };

export const STORY_SCHEMA_VERSION = "0.1.0";

export type StoryStatus = "draft" | "ready";
export type StoryMode = "diorama" | "first_person";
export type StoryTransition = "cut" | "dive" | "fade";
export type StoryNarrationProvenance = "user_oral" | "ai_reconstructed" | "system_generated";
export type StoryProvenance =
  | "real_material"
  | "user_oral"
  | "ai_reconstructed"
  | "system_generated";

export interface StoryCameraKeyframe {
  t: number;
  position: Vec3;
  target: Vec3;
  fov: number;
  easing: "linear" | "easeInOut";
}

export interface StorySourceRef {
  memoryId: string;
  objectId: string;
  quote: string;
}

export interface StoryNarration {
  text: string;
  provenance: StoryNarrationProvenance;
  sourceRefs: StorySourceRef[];
}

export interface StoryShot {
  id: string;
  index: number;
  durationSec: number;
  mode: StoryMode;
  transition: StoryTransition;
  camera: StoryCameraKeyframe[];
  objectRefs: string[];
  memoryRefs: string[];
  narration: StoryNarration;
}

export interface StoryPlan {
  schemaVersion: string;
  id: string;
  sceneId: string;
  title: string;
  targetDurationSec: number;
  fps: number;
  resolution: { width: number; height: number };
  status: StoryStatus;
  shots: StoryShot[];
  createdAt: string;
  updatedAt: string;
}

export interface StoryObject {
  id: string;
  name: string;
  transform: {
    position: Vec3;
  };
}

export interface StoryMemory {
  id: string;
  objectId: string;
  title: string;
  body: string;
  year: number | null;
  provenance: StoryProvenance;
  status: "draft" | "confirmed";
  sourceQuote?: string;
}

export interface StorySceneContext {
  sceneId: string;
  sceneTitle: string;
  bounds: {
    min: Vec3;
    max: Vec3;
  };
  dioramaCamera: DioramaCamera;
  spawns: FirstPersonSpawn[];
  objects: StoryObject[];
  memories: StoryMemory[];
}

export interface StoryPlanInput {
  selectedMemoryIds: string[];
  targetDurationSec?: number;
  title?: string;
}
