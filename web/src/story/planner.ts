import type {
  StoryCameraKeyframe,
  StoryMemory,
  StoryNarration,
  StoryNarrationProvenance,
  StoryPlan,
  StoryPlanInput,
  StorySceneContext,
  StoryShot,
  StorySourceRef,
  Vec3,
} from "./types";

const MIN_TARGET_SEC = 55;
const MAX_TARGET_SEC = 65;
const DEFAULT_TARGET_SEC = 60;
const MIN_MEMORIES = 3;

interface MemoryGroup {
  objectId: string;
  objectName: string;
  memories: StoryMemory[];
}

function fail(message: string): never {
  throw new Error(message);
}

function newId(): string {
  return globalThis.crypto.randomUUID();
}

function clip(text: string, maxChars: number): string {
  const chars = Array.from(text.trim());
  if (chars.length <= maxChars) return chars.join("");
  return `${chars.slice(0, Math.max(1, maxChars - 1)).join("")}…`;
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function quoteFor(memory: StoryMemory): string {
  return (memory.sourceQuote ?? memory.body).trim() || memory.title;
}

function sourceRef(memory: StoryMemory): StorySourceRef {
  return {
    memoryId: memory.id,
    objectId: memory.objectId,
    quote: quoteFor(memory),
  };
}

function memoryLine(memory: StoryMemory): string {
  const quote = quoteFor(memory);
  if (quote === memory.title) return `「${memory.title}」`;
  return `「${memory.title}」：${clip(quote, 48)}`;
}

function groupProvenance(memories: StoryMemory[]): StoryNarrationProvenance {
  return memories.some((memory) => memory.provenance === "ai_reconstructed")
    ? "ai_reconstructed"
    : "user_oral";
}

function allocateDurations(count: number, target: number): number[] {
  const weights = count === 5 ? [8, 14, 14, 10, 14] : [8, 12, 12, 10, 8, 10];
  const selectedWeights = weights.slice(0, count);
  const totalWeight = selectedWeights.reduce((sum, value) => sum + value, 0);
  const exact = selectedWeights.map((weight) => (target * weight) / totalWeight);
  const floors = exact.map((value) => Math.max(1, Math.floor(value)));
  let remainder = target - floors.reduce((sum, value) => sum + value, 0);
  let cursor = 0;
  while (remainder > 0) {
    floors[cursor % floors.length] = (floors[cursor % floors.length] ?? 1) + 1;
    remainder -= 1;
    cursor += 1;
  }
  while (remainder < 0) {
    const index = cursor % floors.length;
    if ((floors[index] ?? 1) > 1) {
      floors[index] = (floors[index] ?? 1) - 1;
      remainder += 1;
    }
    cursor += 1;
  }
  return floors;
}

function clampToBounds(value: Vec3, context: StorySceneContext, margin = 0.15): Vec3 {
  const clamp = (n: number, min: number, max: number): number =>
    Math.min(Math.max(n, min + margin), max - margin);
  return [
    clamp(value[0], context.bounds.min[0], context.bounds.max[0]),
    clamp(value[1], context.bounds.min[1], context.bounds.max[1]),
    clamp(value[2], context.bounds.min[2], context.bounds.max[2]),
  ];
}

function nearestSpawnPosition(context: StorySceneContext, target: Vec3): Vec3 {
  const spawn =
    context.spawns
      .map((entry) => ({
        entry,
        distance:
          (entry.position[0] - target[0]) ** 2 +
          (entry.position[1] - target[1]) ** 2 +
          (entry.position[2] - target[2]) ** 2,
      }))
      .sort((a, b) => a.distance - b.distance)[0]?.entry ?? null;
  return spawn?.position ?? [0, 1.6, 0];
}

function dioramaCamera(context: StorySceneContext, duration: number): StoryCameraKeyframe[] {
  const camera = context.dioramaCamera;
  return [
    { t: 0, position: camera.position, target: camera.target, fov: camera.fov, easing: "easeInOut" },
    {
      t: duration,
      position: camera.position,
      target: camera.target,
      fov: camera.fov,
      easing: "easeInOut",
    },
  ];
}

function firstPersonCamera(
  context: StorySceneContext,
  object: { transform: { position: Vec3 } },
  duration: number,
): StoryCameraKeyframe[] {
  const target = object.transform.position;
  const start = clampToBounds(nearestSpawnPosition(context, target), context);
  const toward = clampToBounds(
    [
      start[0] + (target[0] - start[0]) * 0.18,
      start[1] + (target[1] - start[1]) * 0.18,
      start[2] + (target[2] - start[2]) * 0.18,
    ],
    context,
  );
  return [
    { t: 0, position: start, target, fov: 55, easing: "easeInOut" },
    { t: duration, position: toward, target, fov: 55, easing: "easeInOut" },
  ];
}

function buildGroups(memories: StoryMemory[], context: StorySceneContext): MemoryGroup[] {
  const groups: MemoryGroup[] = [];
  for (const memory of memories) {
    const object = context.objects.find((entry) => entry.id === memory.objectId);
    if (!object) fail(`记忆 ${memory.id} 引用了不存在的物件 ${memory.objectId}`);
    const existing = groups.find((group) => group.objectId === memory.objectId);
    if (existing) {
      existing.memories.push(memory);
    } else if (groups.length < 3) {
      groups.push({ objectId: object.id, objectName: object.name, memories: [memory] });
    } else {
      groups[groups.length - 1]?.memories.push(memory);
    }
  }
  if (groups.length === 1) {
    const only = groups[0];
    if (!only) fail("没有可分组的记忆");
    const midpoint = Math.ceil(only.memories.length / 2);
    const first = only.memories.slice(0, midpoint);
    const second = only.memories.slice(midpoint);
    if (first.length > 0 && second.length > 0) {
      return [
        { objectId: only.objectId, objectName: only.objectName, memories: first },
        { objectId: only.objectId, objectName: only.objectName, memories: second },
      ];
    }
  }
  return groups;
}

function narration(
  text: string,
  provenance: StoryNarrationProvenance,
  memories: StoryMemory[],
  maxChars: number,
): StoryNarration {
  return {
    text: clip(text, maxChars),
    provenance,
    sourceRefs: memories.map(sourceRef),
  };
}

function makeShot(
  index: number,
  durationSec: number,
  mode: StoryShot["mode"],
  transition: StoryShot["transition"],
  camera: StoryCameraKeyframe[],
  memories: StoryMemory[],
  narrationValue: StoryNarration,
): StoryShot {
  return {
    id: newId(),
    index,
    durationSec,
    mode,
    transition,
    camera,
    objectRefs: unique(memories.map((memory) => memory.objectId)),
    memoryRefs: unique(memories.map((memory) => memory.id)),
    narration: narrationValue,
  };
}

export function planStory(
  context: StorySceneContext,
  input: StoryPlanInput,
  now = new Date().toISOString(),
): StoryPlan {
  const target = input.targetDurationSec ?? DEFAULT_TARGET_SEC;
  if (!Number.isFinite(target) || target < MIN_TARGET_SEC || target > MAX_TARGET_SEC) {
    fail(`目标时长必须在 ${MIN_TARGET_SEC}–${MAX_TARGET_SEC} 秒之间`);
  }

  const selectedIds = unique(input.selectedMemoryIds);
  if (selectedIds.length < MIN_MEMORIES) fail(`至少选择 ${MIN_MEMORIES} 条已确认记忆`);
  if (selectedIds.length > 8) fail("单次最多选择 8 条记忆");

  const memories = selectedIds.map((id) => {
    const memory = context.memories.find((entry) => entry.id === id);
    if (!memory) fail(`记忆 ${id} 不存在`);
    if (memory.status !== "confirmed") fail(`记忆「${memory.title}」尚未确认，不能进入故事`);
    return memory;
  });
  const groups = buildGroups(memories, context);
  if (groups.length < 2) fail("至少需要两个镜头主体；请选择不同物件或更多记忆");

  const count = groups.length + 3;
  const durations = allocateDurations(count, Math.round(target));
  const specs: Array<{
    mode: StoryShot["mode"];
    transition: StoryShot["transition"];
    memories: StoryMemory[];
    object: { transform: { position: Vec3 } } | null;
    narration: StoryNarration;
  }> = [];

  const first = groups[0];
  const last = groups[groups.length - 1];
  if (!first || !last) fail("分组失败");

  specs.push({
    mode: "diorama",
    transition: "cut",
    memories,
    object: null,
    narration: narration(
      `回到这个房间。镜头从沙盘开始，先看「${first.objectName}」和它旁边的日常。`,
      "system_generated",
      memories,
      Math.floor((durations[0] ?? 1) * 4.2),
    ),
  });

  groups.forEach((group, groupIndex) => {
    const groupMemories = group.memories;
    const object = context.objects.find((entry) => entry.id === group.objectId) ?? null;
    if (!object) fail(`物件 ${group.objectId} 不存在`);
    const raw = `关于「${group.objectName}」，我记得：${groupMemories.map(memoryLine).join("；")}`;
    specs.push({
      mode: "first_person",
      transition: groupIndex === 0 ? "dive" : "cut",
      memories: groupMemories,
      object,
      narration: narration(
        raw,
        groupProvenance(groupMemories),
        groupMemories,
        Math.floor((durations[groupIndex + 1] ?? 1) * 4.2),
      ),
    });
  });

  specs.push({
    mode: "diorama",
    transition: "fade",
    memories,
    object: null,
    narration: narration(
      `把「${first.objectName}」和「${last.objectName}」放回同一段时间里看，它们像同一段生活的两处坐标。`,
      "system_generated",
      memories,
      Math.floor((durations[durations.length - 2] ?? 1) * 4.2),
    ),
  });

  const lastMemory = last.memories[last.memories.length - 1] ?? memories[memories.length - 1];
  if (!lastMemory) fail("没有可用于收束的记忆");
  specs.push({
    mode: "diorama",
    transition: "cut",
    memories: [lastMemory],
    object: null,
    narration: narration(
      `故事先讲到这里。下次走进来，再从「${last.objectName}」接着看。`,
      "system_generated",
      [lastMemory],
      Math.floor((durations[durations.length - 1] ?? 1) * 4.2),
    ),
  });

  const shots = specs.map((spec, index) => {
    const durationSec = durations[index] ?? 1;
    const mode = spec.mode;
    const camera =
      mode === "first_person" && spec.object
        ? firstPersonCamera(context, spec.object, durationSec)
        : dioramaCamera(context, durationSec);
    return makeShot(index, durationSec, mode, spec.transition, camera, spec.memories, spec.narration);
  });

  return {
    schemaVersion: "0.1.0",
    id: newId(),
    sceneId: context.sceneId,
    title: input.title?.trim() || `记忆故事 · ${first.objectName} 与 ${last.objectName}`,
    targetDurationSec: Math.round(target),
    fps: 30,
    resolution: { width: 1920, height: 1080 },
    status: "draft",
    shots,
    createdAt: now,
    updatedAt: now,
  };
}
