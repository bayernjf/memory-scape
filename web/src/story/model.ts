import type {
  StoryCameraKeyframe,
  StoryMode,
  StoryNarration,
  StoryNarrationProvenance,
  StoryPlan,
  StorySceneContext,
  StoryShot,
  StorySourceRef,
  StoryStatus,
  StoryTransition,
} from "./types";
import { STORY_SCHEMA_VERSION, type Vec3 } from "./types";

const MIN_DURATION = 55;
const MAX_DURATION = 65;

const MODES: readonly StoryMode[] = ["diorama", "first_person"];
const TRANSITIONS: readonly StoryTransition[] = ["cut", "dive", "fade"];
const STATUSES: readonly StoryStatus[] = ["draft", "ready"];
const NARRATION_PROVENANCES: readonly StoryNarrationProvenance[] = [
  "user_oral",
  "ai_reconstructed",
  "system_generated",
];

export class StoryParseError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(issues.length === 0 ? message : `${message}: ${issues.join("; ")}`);
    this.name = "StoryParseError";
    this.issues = issues;
  }
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new StoryParseError(`${path} 必须是对象`);
  }
  return value as Record<string, unknown>;
}

function asArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new StoryParseError(`${path} 必须是数组`);
  return value;
}

function asString(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new StoryParseError(`${path} 必须是非空字符串`);
  }
  return value.trim();
}

function asNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new StoryParseError(`${path} 必须是有限数字`);
  }
  return value;
}

function asVec3(value: unknown, path: string): Vec3 {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new StoryParseError(`${path} 必须是三元数组`);
  }
  return [
    asNumber(value[0], `${path}[0]`),
    asNumber(value[1], `${path}[1]`),
    asNumber(value[2], `${path}[2]`),
  ];
}

function asEnum<T extends string>(value: unknown, path: string, allowed: readonly T[]): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new StoryParseError(`${path} 必须是 ${allowed.join(" / ")} 之一`);
  }
  return value as T;
}

function parseSourceRef(value: unknown, path: string): StorySourceRef {
  const record = asRecord(value, path);
  return {
    memoryId: asString(record.memoryId, `${path}.memoryId`),
    objectId: asString(record.objectId, `${path}.objectId`),
    quote: asString(record.quote, `${path}.quote`),
  };
}

function parseNarration(value: unknown, path: string): StoryNarration {
  const record = asRecord(value, path);
  return {
    text: asString(record.text, `${path}.text`),
    provenance: asEnum(record.provenance, `${path}.provenance`, NARRATION_PROVENANCES),
    sourceRefs: asArray(record.sourceRefs, `${path}.sourceRefs`).map((entry, index) =>
      parseSourceRef(entry, `${path}.sourceRefs[${index}]`),
    ),
  };
}

function parseCamera(value: unknown, path: string): StoryCameraKeyframe {
  const record = asRecord(value, path);
  return {
    t: asNumber(record.t, `${path}.t`),
    position: asVec3(record.position, `${path}.position`),
    target: asVec3(record.target, `${path}.target`),
    fov: asNumber(record.fov, `${path}.fov`),
    easing: asEnum(record.easing, `${path}.easing`, ["linear", "easeInOut"] as const),
  };
}

function parseShot(value: unknown, index: number): StoryShot {
  const path = `shots[${index}]`;
  const record = asRecord(value, path);
  return {
    id: asString(record.id, `${path}.id`),
    index: asNumber(record.index, `${path}.index`),
    durationSec: asNumber(record.durationSec, `${path}.durationSec`),
    mode: asEnum(record.mode, `${path}.mode`, MODES),
    transition: asEnum(record.transition, `${path}.transition`, TRANSITIONS),
    camera: asArray(record.camera, `${path}.camera`).map((entry, cameraIndex) =>
      parseCamera(entry, `${path}.camera[${cameraIndex}]`),
    ),
    objectRefs: asArray(record.objectRefs, `${path}.objectRefs`).map((entry, refIndex) =>
      asString(entry, `${path}.objectRefs[${refIndex}]`),
    ),
    memoryRefs: asArray(record.memoryRefs, `${path}.memoryRefs`).map((entry, refIndex) =>
      asString(entry, `${path}.memoryRefs[${refIndex}]`),
    ),
    narration: parseNarration(record.narration, `${path}.narration`),
  };
}

export function parseStory(input: unknown): StoryPlan {
  const record = asRecord(input, "story");
  const parsed: StoryPlan = {
    schemaVersion: asString(record.schemaVersion, "story.schemaVersion"),
    id: asString(record.id, "story.id"),
    sceneId: asString(record.sceneId, "story.sceneId"),
    title: asString(record.title, "story.title"),
    targetDurationSec: asNumber(record.targetDurationSec, "story.targetDurationSec"),
    fps: asNumber(record.fps, "story.fps"),
    resolution: {
      width: asNumber(asRecord(record.resolution, "story.resolution").width, "story.resolution.width"),
      height: asNumber(
        asRecord(record.resolution, "story.resolution").height,
        "story.resolution.height",
      ),
    },
    status: asEnum(record.status, "story.status", STATUSES),
    shots: asArray(record.shots, "story.shots").map(parseShot),
    createdAt: asString(record.createdAt, "story.createdAt"),
    updatedAt: asString(record.updatedAt, "story.updatedAt"),
  };
  const issues = validateStoryPlan(parsed);
  if (issues.length > 0) throw new StoryParseError("故事数据校验失败", issues);
  return parsed;
}

function duplicateIds(ids: string[]): boolean {
  return new Set(ids).size !== ids.length;
}

export function validateStoryPlan(story: StoryPlan, context?: StorySceneContext): string[] {
  const issues: string[] = [];
  if (!story.schemaVersion.startsWith("0.1")) issues.push("story.schemaVersion 不支持");
  if (story.shots.length < 5 || story.shots.length > 7) issues.push("故事镜头数必须是 5–7");
  if (story.targetDurationSec < MIN_DURATION || story.targetDurationSec > MAX_DURATION) {
    issues.push(`目标时长必须在 ${MIN_DURATION}–${MAX_DURATION} 秒`);
  }
  if (story.fps <= 0) issues.push("fps 必须大于 0");
  if (story.resolution.width <= 0 || story.resolution.height <= 0) issues.push("分辨率必须大于 0");

  const total = story.shots.reduce((sum, shot) => sum + shot.durationSec, 0);
  if (total < MIN_DURATION || total > MAX_DURATION) issues.push(`镜头总时长 ${total}s 不在 55–65s`);

  const modes = new Set(story.shots.map((shot) => shot.mode));
  if (!modes.has("diorama")) issues.push("至少需要 1 个沙盘镜头");
  if (!modes.has("first_person")) issues.push("至少需要 1 个第一人称镜头");

  story.shots.forEach((shot, shotIndex) => {
    const path = `shots[${shotIndex}]`;
    if (shot.index !== shotIndex) issues.push(`${path}.index 必须等于 ${shotIndex}`);
    if (shot.durationSec <= 0) issues.push(`${path}.durationSec 必须大于 0`);
    if (shot.camera.length === 0) issues.push(`${path}.camera 不能为空`);
    if (shot.memoryRefs.length === 0) issues.push(`${path}.memoryRefs 不能为空`);
    if (shot.objectRefs.length === 0) issues.push(`${path}.objectRefs 不能为空`);
    if (duplicateIds(shot.memoryRefs)) issues.push(`${path}.memoryRefs 不能重复`);
    if (duplicateIds(shot.objectRefs)) issues.push(`${path}.objectRefs 不能重复`);
    if (shot.narration.sourceRefs.length === 0) issues.push(`${path}.narration.sourceRefs 不能为空`);

    const maxNarrationChars = Math.ceil(shot.durationSec * 5.5);
    if (Array.from(shot.narration.text).length > maxNarrationChars) {
      issues.push(`${path}.narration 超出 ${shot.durationSec}s 的字数预算`);
    }
    for (const ref of shot.narration.sourceRefs) {
      if (!shot.memoryRefs.includes(ref.memoryId)) {
        issues.push(`${path}.narration 引用了不在 memoryRefs 中的记忆 ${ref.memoryId}`);
      }
    }

    for (let index = 0; index < shot.camera.length; index += 1) {
      const frame = shot.camera[index];
      if (!frame) continue;
      if (frame.fov < 10 || frame.fov > 120) issues.push(`${path}.camera[${index}].fov 超出范围`);
      if (frame.t < 0 || frame.t > shot.durationSec) issues.push(`${path}.camera[${index}].t 超出镜头`);
      if (index > 0) {
        const previous = shot.camera[index - 1];
        if (previous && frame.t < previous.t) issues.push(`${path}.camera 时间必须单调`);
      }
    }
  });

  if (context) {
    if (story.sceneId !== context.sceneId) issues.push("故事 sceneId 与当前场景不一致");
    const memoryMap = new Map(context.memories.map((memory) => [memory.id, memory]));
    const objectMap = new Map(context.objects.map((object) => [object.id, object]));
    for (const shot of story.shots) {
      for (const memoryId of shot.memoryRefs) {
        const memory = memoryMap.get(memoryId);
        if (!memory) {
          issues.push(`镜头引用了不存在的记忆 ${memoryId}`);
          continue;
        }
        if (memory.status !== "confirmed") {
          issues.push(`镜头引用了未确认记忆「${memory.title}」`);
        }
        if (!shot.objectRefs.includes(memory.objectId)) {
          issues.push(`镜头物件引用缺少记忆「${memory.title}」的物件`);
        }
      }
      for (const objectId of shot.objectRefs) {
        if (!objectMap.has(objectId)) issues.push(`镜头引用了不存在的物件 ${objectId}`);
      }
      for (const ref of shot.narration.sourceRefs) {
        const memory = memoryMap.get(ref.memoryId);
        if (!memory) continue;
        const sourceText = `${memory.sourceQuote ?? ""}\n${memory.body}\n${memory.title}`;
        if (!sourceText.includes(ref.quote)) {
          issues.push(`镜头来源原话不属于记忆「${memory.title}」`);
        }
      }
      if (shot.mode === "first_person") {
        for (const frame of shot.camera) {
          if (
            frame.position[0] < context.bounds.min[0] ||
            frame.position[0] > context.bounds.max[0] ||
            frame.position[1] < context.bounds.min[1] ||
            frame.position[1] > context.bounds.max[1] ||
            frame.position[2] < context.bounds.min[2] ||
            frame.position[2] > context.bounds.max[2]
          ) {
            issues.push("第一人称镜头位置超出场景 bounds");
          }
        }
      }
    }
  }

  return issues;
}

export function updateStoryNarration(
  story: StoryPlan,
  shotId: string,
  text: string,
  now = new Date().toISOString(),
): StoryPlan {
  const trimmed = text.trim();
  if (trimmed.length === 0) throw new Error("旁白不能为空");
  if (Array.from(trimmed).length > 240) throw new Error("旁白最多 240 字");
  let changed = false;
  const shots = story.shots.map((shot) => {
    if (shot.id !== shotId) return shot;
    changed = true;
    return {
      ...shot,
      narration: { ...shot.narration, text: trimmed },
    };
  });
  if (!changed) throw new Error("镜头不存在");
  return { ...story, shots, status: "draft", updatedAt: now };
}

export function confirmStory(story: StoryPlan, now = new Date().toISOString()): StoryPlan {
  return { ...story, status: "ready", updatedAt: now };
}

export function storyReferencesMemory(story: StoryPlan, memoryId: string): boolean {
  return story.shots.some((shot) => shot.memoryRefs.includes(memoryId));
}

export function storyReferencesObject(story: StoryPlan, objectId: string): boolean {
  return story.shots.some((shot) => shot.objectRefs.includes(objectId));
}

export const STORY_VERSION = STORY_SCHEMA_VERSION;
