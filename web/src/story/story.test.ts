import { describe, expect, it } from "vitest";
import {
  confirmStory,
  parseStory,
  storyReferencesMemory,
  updateStoryNarration,
  validateStoryPlan,
} from "./model";
import { planStory } from "./planner";
import type { StoryMemory, StorySceneContext } from "./types";

function memory(
  index: number,
  objectId: string,
  status: "draft" | "confirmed" = "confirmed",
): StoryMemory {
  return {
    id: `memory-${index}`,
    objectId,
    title: `旧记忆 ${index}`,
    body: `第 ${index} 条记忆的正文，冬天用来烧水。`,
    year: 1990 + index,
    provenance: "user_oral",
    status,
    sourceQuote: `第 ${index} 条记忆的原话，冬天用来烧水。`,
  };
}

function context(memoryStatus: "draft" | "confirmed" = "confirmed"): StorySceneContext {
  return {
    sceneId: "playroom",
    sceneTitle: "游戏室",
    bounds: { min: [-3, -3, -3], max: [3, 1, 3] },
    dioramaCamera: { position: [0, 2, 4], target: [0, 0, 0], up: [0, 1, 0], fov: 45 },
    spawns: [
      {
        id: "spawn-1",
        label: "门口",
        position: [0, -1.5, 2],
        yawDeg: 180,
        pitchDeg: 0,
        rollDeg: 0,
        eyeHeight: 1.6,
      },
    ],
    objects: [
      { id: "object-1", name: "盒子 1", transform: { position: [0, -1.7, 0] } },
      { id: "object-2", name: "圆柱 2", transform: { position: [1, -1.7, -1] } },
      { id: "object-3", name: "平面 3", transform: { position: [-1, -1.7, -1] } },
    ],
    memories: [
      memory(1, "object-1", memoryStatus),
      memory(2, "object-1", memoryStatus),
      memory(3, "object-2", memoryStatus),
      memory(4, "object-2", memoryStatus),
      memory(5, "object-3", memoryStatus),
    ],
  };
}

function plan(target = 60) {
  return planStory(context(), {
    selectedMemoryIds: ["memory-1", "memory-2", "memory-3", "memory-4", "memory-5"],
    targetDurationSec: target,
  });
}

describe("story planner", () => {
  it("builds 5–7 shots with both modes and an exact 60s total", () => {
    const story = plan();
    expect(story.shots.length).toBeGreaterThanOrEqual(5);
    expect(story.shots.length).toBeLessThanOrEqual(7);
    expect(story.shots.reduce((sum, shot) => sum + shot.durationSec, 0)).toBe(60);
    expect(new Set(story.shots.map((shot) => shot.mode))).toEqual(
      new Set(["diorama", "first_person"]),
    );
    expect(story.shots[0]?.mode).toBe("diorama");
    expect(story.shots.at(-1)?.mode).toBe("diorama");
    expect(story.shots.some((shot) => shot.mode === "first_person")).toBe(true);
    expect(story.status).toBe("draft");
  });

  it("keeps every memory reference confirmed and every source quote inside its memory", () => {
    const story = plan();
    for (const shot of story.shots) {
      expect(shot.memoryRefs.length).toBeGreaterThan(0);
      for (const ref of shot.narration.sourceRefs) {
        expect(shot.memoryRefs).toContain(ref.memoryId);
        expect(ref.quote.length).toBeGreaterThan(0);
      }
    }
    expect(story.shots.flatMap((shot) => shot.memoryRefs)).toEqual(
      expect.arrayContaining(["memory-1", "memory-3", "memory-5"]),
    );
  });

  it("supports 55s and 65s targets without leaving the 55–65s gate", () => {
    for (const target of [55, 65]) {
      const story = plan(target);
      expect(story.targetDurationSec).toBe(target);
      expect(story.shots.reduce((sum, shot) => sum + shot.durationSec, 0)).toBe(target);
      expect(validateStoryPlan(story, context())).toEqual([]);
    }
  });

  it("rejects fewer than three memories", () => {
    expect(() =>
      planStory(context(), { selectedMemoryIds: ["memory-1", "memory-2"] }),
    ).toThrow(/至少选择 3 条/);
  });

  it("rejects draft memories", () => {
    expect(() =>
      planStory(
        context("draft"),
        { selectedMemoryIds: ["memory-1", "memory-2", "memory-3"] },
      ),
    ).toThrow(/尚未确认/);
  });

  it("splits one object into two first-person shots instead of dropping to four shots", () => {
    const story = planStory(context(), {
      selectedMemoryIds: ["memory-1", "memory-2", "memory-5"],
      targetDurationSec: 60,
    });
    expect(story.shots.length).toBe(5);
    expect(story.shots.filter((shot) => shot.mode === "first_person")).toHaveLength(2);
  });
});

describe("story validation and persistence", () => {
  it("parses a generated story and keeps 6 shots", () => {
    const story = plan();
    const parsed = parseStory(JSON.parse(JSON.stringify(story)) as unknown);
    expect(parsed.shots).toHaveLength(story.shots.length);
    expect(parsed.shots[1]?.narration.text).toBe(story.shots[1]?.narration.text);
  });

  it("marks the story draft when one narration is rewritten", () => {
    const story = confirmStory(plan());
    const target = story.shots[1];
    expect(target).toBeDefined();
    const edited = updateStoryNarration(story, target?.id ?? "", "新的旁白，只改这一句。");
    expect(edited.status).toBe("draft");
    expect(edited.shots[1]?.narration.text).toBe("新的旁白，只改这一句。");
    expect(edited.shots[0]?.narration.text).toBe(story.shots[0]?.narration.text);
    expect(validateStoryPlan(edited, context())).toEqual([]);
  });

  it("detects an unconfirmed memory used by a story", () => {
    const story = plan();
    const issues = validateStoryPlan(story, context("draft"));
    expect(issues.some((issue) => issue.includes("未确认记忆"))).toBe(true);
  });

  it("detects a missing memory reference after deletion", () => {
    const story = plan();
    expect(storyReferencesMemory(story, "memory-1")).toBe(true);
    expect(storyReferencesMemory(story, "memory-999")).toBe(false);
    const broken = {
      ...story,
      shots: story.shots.map((shot, index) =>
        index === 0
          ? {
              ...shot,
              memoryRefs: [],
              narration: { ...shot.narration, sourceRefs: [] },
            }
          : shot,
      ),
    };
    expect(validateStoryPlan(broken, context()).some((issue) => issue.includes("memoryRefs"))).toBe(true);
  });
});
