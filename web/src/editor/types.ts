import type { Vec3 } from "../runtime/scene";
import { parseStory } from "../story/model";
import type { StoryPlan } from "../story/types";

export type { Vec3 };

export const PROJECT_SCHEMA_VERSION = "0.1.0";

export type ProxyKind = "box" | "cylinder" | "plane" | "sphere";

export const PROXY_KINDS: readonly ProxyKind[] = ["box", "cylinder", "plane", "sphere"];

export type Provenance =
  | "real_material"
  | "user_oral"
  | "ai_reconstructed"
  | "system_generated";

export const PROVENANCE_LABELS: Record<Provenance, string> = {
  real_material: "真实素材",
  user_oral: "用户口述",
  ai_reconstructed: "AI 重构",
  system_generated: "系统生成",
};

export const PROVENANCE_VALUES: readonly Provenance[] = [
  "real_material",
  "user_oral",
  "ai_reconstructed",
  "system_generated",
];

export type MemoryStatus = "draft" | "confirmed";

export interface Transform3D {
  position: Vec3;
  /** Euler rotation in degrees, applied in YXZ order by the renderer. */
  rotation: Vec3;
  scale: Vec3;
}

export interface MediaRef {
  sha256: string;
  mime: string;
  bytes: number;
  name: string;
}

export interface SceneObject {
  id: string;
  name: string;
  kind: ProxyKind;
  color: string;
  transform: Transform3D;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryEntry {
  id: string;
  objectId: string;
  title: string;
  body: string;
  year: number | null;
  provenance: Provenance;
  status: MemoryStatus;
  /** Exact sentence from the user's interview answer, when the entry came from an interview. */
  sourceQuote?: string;
  media: MediaRef[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectState {
  schemaVersion: string;
  projectId: string;
  sceneId: string;
  sceneTitle: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  objects: SceneObject[];
  memories: MemoryEntry[];
  /** M1.3 story plan; optional so projects created before M1.3 stay valid. */
  story?: StoryPlan;
}

export const PROXY_COLORS: readonly string[] = [
  "#8fd3ff",
  "#ffd28f",
  "#a7f0c0",
  "#f4a9ff",
  "#ffb3a7",
  "#b9b6ff",
];

export const PROXY_LABELS: Record<ProxyKind, string> = {
  box: "盒子",
  cylinder: "圆柱",
  plane: "平面",
  sphere: "球体",
};

export function identityTransform(position: Vec3 = [0, 0, 0]): Transform3D {
  return { position, rotation: [0, 0, 0], scale: [1, 1, 1] };
}

export function proxyDefaultName(kind: ProxyKind, index: number): string {
  return `${PROXY_LABELS[kind]} ${index}`;
}

export class ProjectParseError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(issues.length > 0 ? `${message}: ${issues.join("; ")}` : message);
    this.name = "ProjectParseError";
    this.issues = issues;
  }
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ProjectParseError(`${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function asArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new ProjectParseError(`${path} must be an array`);
  return value;
}

function asString(value: unknown, path: string, fallback?: string): string {
  if (typeof value === "string" && value.length > 0) return value;
  if (fallback !== undefined) return fallback;
  throw new ProjectParseError(`${path} must be a non-empty string`);
}

function asNumber(value: unknown, path: string, fallback?: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (fallback !== undefined) return fallback;
  throw new ProjectParseError(`${path} must be a finite number`);
}

function asVec3(value: unknown, path: string, fallback?: Vec3): Vec3 {
  if (Array.isArray(value) && value.length === 3) {
    const values = value.map((entry, index) => asNumber(entry, `${path}[${index}]`));
    return [values[0] ?? 0, values[1] ?? 0, values[2] ?? 0];
  }
  if (fallback) return fallback;
  throw new ProjectParseError(`${path} must be a 3-number array`);
}

function asEnum<T extends string>(
  value: unknown,
  path: string,
  allowed: readonly T[],
  fallback?: T,
): T {
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) return value as T;
  if (fallback !== undefined) return fallback;
  throw new ProjectParseError(`${path} must be one of ${allowed.join(", ")}`);
}

function parseTransform(value: unknown, path: string): Transform3D {
  const record = asRecord(value ?? {}, path);
  return {
    position: asVec3(record.position, `${path}.position`, [0, 0, 0]),
    rotation: asVec3(record.rotation, `${path}.rotation`, [0, 0, 0]),
    scale: asVec3(record.scale, `${path}.scale`, [1, 1, 1]),
  };
}

function parseObject(value: unknown, index: number): SceneObject {
  const path = `objects[${index}]`;
  const record = asRecord(value, path);
  return {
    id: asString(record.id, `${path}.id`),
    name: asString(record.name, `${path}.name`, `${PROXY_LABELS.box} ${index + 1}`),
    kind: asEnum(record.kind, `${path}.kind`, PROXY_KINDS, "box"),
    color: asString(record.color, `${path}.color`, "#8fd3ff"),
    transform: parseTransform(record.transform, `${path}.transform`),
    createdAt: asString(record.createdAt, `${path}.createdAt`, new Date(0).toISOString()),
    updatedAt: asString(record.updatedAt, `${path}.updatedAt`, new Date(0).toISOString()),
  };
}

function parseMediaRef(value: unknown, path: string): MediaRef {
  const record = asRecord(value, path);
  return {
    sha256: asString(record.sha256, `${path}.sha256`),
    mime: asString(record.mime, `${path}.mime`, "application/octet-stream"),
    bytes: asNumber(record.bytes, `${path}.bytes`, 0),
    name: asString(record.name, `${path}.name`, "attachment"),
  };
}

function parseMemory(value: unknown, index: number): MemoryEntry {
  const path = `memories[${index}]`;
  const record = asRecord(value, path);
  const year =
    record.year === null || record.year === undefined
      ? null
      : Math.round(asNumber(record.year, `${path}.year`));
  return {
    id: asString(record.id, `${path}.id`),
    objectId: asString(record.objectId, `${path}.objectId`),
    title: asString(record.title, `${path}.title`),
    body: typeof record.body === "string" ? record.body : "",
    year,
    provenance: asEnum(record.provenance, `${path}.provenance`, PROVENANCE_VALUES, "user_oral"),
    status: asEnum(record.status, `${path}.status`, ["draft", "confirmed"] as const, "draft"),
    ...(typeof record.sourceQuote === "string" && record.sourceQuote.trim().length > 0
      ? { sourceQuote: record.sourceQuote.trim() }
      : {}),
    media: asArray(record.media ?? [], `${path}.media`).map((entry, mediaIndex) =>
      parseMediaRef(entry, `${path}.media[${mediaIndex}]`),
    ),
    createdAt: asString(record.createdAt, `${path}.createdAt`, new Date(0).toISOString()),
    updatedAt: asString(record.updatedAt, `${path}.updatedAt`, new Date(0).toISOString()),
  };
}

export function parseProject(input: unknown): ProjectState {
  const root = asRecord(input, "project");
  const schemaVersion = asString(root.schemaVersion, "schemaVersion");
  if (!schemaVersion.startsWith("0.1")) {
    throw new ProjectParseError(`Unsupported project schemaVersion: ${schemaVersion}`);
  }

  const objects = asArray(root.objects ?? [], "objects").map(parseObject);
  const objectIds = new Set(objects.map((entry) => entry.id));
  if (objectIds.size !== objects.length) {
    throw new ProjectParseError("objects contains duplicate ids");
  }

  const memories = asArray(root.memories ?? [], "memories").map(parseMemory);
  const memoryIds = new Set(memories.map((entry) => entry.id));
  if (memoryIds.size !== memories.length) {
    throw new ProjectParseError("memories contains duplicate ids");
  }
  for (const memory of memories) {
    if (!objectIds.has(memory.objectId)) {
      throw new ProjectParseError(`memory ${memory.id} references missing object ${memory.objectId}`);
    }
  }

  let story: StoryPlan | undefined;
  if (root.story !== undefined) {
    try {
      story = parseStory(root.story);
    } catch (error) {
      throw new ProjectParseError(`story is invalid: ${error instanceof Error ? error.message : String(error)}`);
    }
    const memoryMap = new Map(memories.map((memory) => [memory.id, memory]));
    for (const shot of story.shots) {
      for (const memoryId of shot.memoryRefs) {
        const memory = memoryMap.get(memoryId);
        if (!memory) {
          throw new ProjectParseError(`story shot ${shot.id} references missing memory ${memoryId}`);
        }
        if (memory.status !== "confirmed") {
          throw new ProjectParseError(`story shot ${shot.id} references unconfirmed memory ${memoryId}`);
        }
      }
      for (const objectId of shot.objectRefs) {
        if (!objectIds.has(objectId)) {
          throw new ProjectParseError(`story shot ${shot.id} references missing object ${objectId}`);
        }
      }
    }
  }

  return {
    schemaVersion,
    projectId: asString(root.projectId, "projectId"),
    sceneId: asString(root.sceneId, "sceneId"),
    sceneTitle: asString(root.sceneTitle, "sceneTitle", "未命名场景"),
    name: asString(root.name, "name", "未命名项目"),
    createdAt: asString(root.createdAt, "createdAt"),
    updatedAt: asString(root.updatedAt, "updatedAt"),
    objects,
    memories,
    ...(story === undefined ? {} : { story }),
  };
}
