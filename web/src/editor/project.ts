import {
  PROXY_COLORS,
  PROJECT_SCHEMA_VERSION,
  identityTransform,
  proxyDefaultName,
  type MediaRef,
  type MemoryEntry,
  type MemoryStatus,
  type ProjectState,
  type Provenance,
  type ProxyKind,
  type SceneObject,
  type Transform3D,
  type Vec3,
  parseProject,
} from "./types";
import type { StoryPlan } from "../story/types";

export interface ProjectMeta {
  sceneId: string;
  sceneTitle: string;
  name?: string;
}

export interface AddObjectInput {
  kind: ProxyKind;
  name?: string;
  color?: string;
  position?: Vec3;
  transform?: Transform3D;
}

export interface AddMemoryInput {
  objectId: string;
  title: string;
  body?: string;
  year?: number | null;
  provenance?: Provenance;
  sourceQuote?: string;
}

export interface ObjectPatch {
  name?: string;
  color?: string;
  transform?: Transform3D;
}

export interface MemoryPatch {
  title?: string;
  body?: string;
  year?: number | null;
  provenance?: Provenance;
  sourceQuote?: string;
  media?: MediaRef[];
  status?: MemoryStatus;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function newId(): string {
  return crypto.randomUUID();
}

export function createProject(meta: ProjectMeta, now = nowIso(), projectId = newId()): ProjectState {
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    projectId,
    sceneId: meta.sceneId,
    sceneTitle: meta.sceneTitle,
    name: meta.name ?? meta.sceneTitle,
    createdAt: now,
    updatedAt: now,
    objects: [],
    memories: [],
  };
}

function touch(state: ProjectState, now: string, patch: Partial<ProjectState>): ProjectState {
  return { ...state, ...patch, updatedAt: now };
}

export function addObject(
  state: ProjectState,
  input: AddObjectInput,
  now = nowIso(),
  id = newId(),
): { state: ProjectState; object: SceneObject } {
  const index = state.objects.length;
  const object: SceneObject = {
    id,
    name: input.name ?? proxyDefaultName(input.kind, index + 1),
    kind: input.kind,
    color: input.color ?? PROXY_COLORS[index % PROXY_COLORS.length] ?? "#8fd3ff",
    transform: input.transform ?? identityTransform(input.position ?? [0, 0, 0]),
    createdAt: now,
    updatedAt: now,
  };
  return { state: touch(state, now, { objects: [...state.objects, object] }), object };
}

export function updateObject(
  state: ProjectState,
  id: string,
  patch: ObjectPatch,
  now = nowIso(),
): ProjectState {
  let changed = false;
  const objects = state.objects.map((object) => {
    if (object.id !== id) return object;
    changed = true;
    return {
      ...object,
      ...(patch.name === undefined ? {} : { name: patch.name }),
      ...(patch.color === undefined ? {} : { color: patch.color }),
      ...(patch.transform === undefined ? {} : { transform: patch.transform }),
      updatedAt: now,
    };
  });
  if (!changed) return state;
  return touch(state, now, { objects });
}

export function removeObject(state: ProjectState, id: string, now = nowIso()): ProjectState {
  const objects = state.objects.filter((object) => object.id !== id);
  if (objects.length === state.objects.length) return state;
  const memories = state.memories.filter((memory) => memory.objectId !== id);
  return touch(state, now, { objects, memories });
}

export function addMemory(
  state: ProjectState,
  input: AddMemoryInput,
  now = nowIso(),
  id = newId(),
): { state: ProjectState; entry: MemoryEntry } {
  const object = state.objects.find((entry) => entry.id === input.objectId);
  if (!object) throw new Error(`Cannot add memory: object ${input.objectId} does not exist`);
  const title = input.title.trim();
  if (title.length === 0) throw new Error("Cannot add memory: title is required");

  const entry: MemoryEntry = {
    id,
    objectId: input.objectId,
    title,
    body: input.body?.trim() ?? "",
    year: input.year ?? null,
    provenance: input.provenance ?? "user_oral",
    status: "draft",
    ...(input.sourceQuote === undefined ? {} : { sourceQuote: input.sourceQuote.trim() }),
    media: [],
    createdAt: now,
    updatedAt: now,
  };
  return { state: touch(state, now, { memories: [...state.memories, entry] }), entry };
}

export function updateMemory(
  state: ProjectState,
  id: string,
  patch: MemoryPatch,
  now = nowIso(),
): ProjectState {
  let changed = false;
  const memories = state.memories.map((memory) => {
    if (memory.id !== id) return memory;
    changed = true;
    const title = patch.title === undefined ? memory.title : patch.title.trim();
    if (title.length === 0) throw new Error("Cannot update memory: title is required");
    return {
      ...memory,
      ...(patch.title === undefined ? {} : { title }),
      ...(patch.body === undefined ? {} : { body: patch.body.trim() }),
      ...(patch.year === undefined ? {} : { year: patch.year }),
      ...(patch.provenance === undefined ? {} : { provenance: patch.provenance }),
      ...(patch.sourceQuote === undefined ? {} : { sourceQuote: patch.sourceQuote.trim() }),
      ...(patch.media === undefined ? {} : { media: patch.media }),
      ...(patch.status === undefined ? {} : { status: patch.status }),
      updatedAt: now,
    };
  });
  if (!changed) return state;
  return touch(state, now, { memories });
}

export function removeMemory(state: ProjectState, id: string, now = nowIso()): ProjectState {
  const memories = state.memories.filter((memory) => memory.id !== id);
  if (memories.length === state.memories.length) return state;
  return touch(state, now, { memories });
}

export function setStory(state: ProjectState, story: StoryPlan, now = nowIso()): ProjectState {
  return touch(state, now, { story });
}

export function clearStory(state: ProjectState, now = nowIso()): ProjectState {
  if (state.story === undefined) return state;
  const next = { ...state, updatedAt: now };
  delete next.story;
  return next;
}

export function memoriesFor(state: ProjectState, objectId: string): MemoryEntry[] {
  return state.memories.filter((memory) => memory.objectId === objectId);
}

export function memoryCount(state: ProjectState, objectId: string): number {
  return state.memories.reduce(
    (count, memory) => (memory.objectId === objectId ? count + 1 : count),
    0,
  );
}

export function serializeProject(state: ProjectState): string {
  return JSON.stringify(state, null, 2);
}

export function parseProjectJson(text: string): ProjectState {
  return parseProject(JSON.parse(text) as unknown);
}
