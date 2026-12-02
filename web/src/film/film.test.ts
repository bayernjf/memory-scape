import { describe, expect, it } from "vitest";
import { buildFilmSources } from "./tts";
import { provenanceSummary } from "./card";
import type { FilmSource } from "./types";
import type { StoryPlan } from "../story/types";

function story(memoryRefs: string[][]): StoryPlan {
  return {
    schemaVersion: "0.1.0",
    id: "story-1",
    sceneId: "scene-1",
    title: "测试故事",
    status: "ready",
    targetDurationSec: 60,
    fps: 30,
    resolution: { width: 1920, height: 1080 },
    createdAt: "2026-12-02T00:00:00.000Z",
    updatedAt: "2026-12-02T00:00:00.000Z",
    shots: memoryRefs.map((refs, index) => ({
      id: `shot-${index}`,
      index,
      mode: index === 0 ? "diorama" : "first_person",
      objectRefs: [],
      memoryRefs: refs,
      camera: [],
      transition: "cut",
      durationSec: 10,
      narration: {
        text: `旁白 ${index}`,
        provenance: "user_oral",
        sourceRefs: refs.map((memoryId) => ({ memoryId, objectId: "", quote: "" })),
      },
    })),
  };
}

const state = {
  objects: [
    { id: "obj-1", name: "盒子" },
    { id: "obj-2", name: "窗" },
  ],
  memories: [
    {
      id: "mem-1",
      objectId: "obj-1",
      title: "铁盒",
      provenance: "user_oral" as const,
      sourceQuote: "铁盒里有车票",
      body: "铁盒正文",
    },
    {
      id: "mem-2",
      objectId: "obj-2",
      title: "窗边",
      provenance: "ai_reconstructed" as const,
      body: "窗边正文",
    },
  ],
};

describe("M1.4 film sources", () => {
  it("dedupes memory refs across shots and preserves provenance", () => {
    const sources = buildFilmSources(story([["mem-1", "mem-2"], ["mem-1"]]), state);
    expect(sources).toHaveLength(2);
    expect(sources.map((source) => source.memoryId)).toEqual(["mem-1", "mem-2"]);
    expect(sources[0]?.quote).toBe("铁盒里有车票");
    expect(sources[1]?.provenance).toBe("ai_reconstructed");
  });

  it("skips missing memories instead of inventing sources", () => {
    const sources = buildFilmSources(story([["missing", "mem-1"]]), state);
    expect(sources.map((source) => source.memoryId)).toEqual(["mem-1"]);
  });

  it("summarizes provenance counts", () => {
    const sources: FilmSource[] = [
      { memoryId: "a", objectId: "o", title: "A", provenance: "user_oral", quote: "" },
      { memoryId: "b", objectId: "o", title: "B", provenance: "ai_reconstructed", quote: "" },
      { memoryId: "c", objectId: "o", title: "C", provenance: "ai_reconstructed", quote: "" },
    ];
    expect(provenanceSummary(sources)).toMatchObject({
      user_oral: 1,
      ai_reconstructed: 2,
      system_generated: 0,
      real_material: 0,
    });
  });

  it("rejects a story outside the 55-65s export window", async () => {
    const shortStory = story([["mem-1"]]);
    shortStory.shots[0]!.durationSec = 20;
    const { renderFilm } = await import("./render");
    await expect(
      renderFilm({
        story: shortStory,
        sources: buildFilmSources(shortStory, state),
        audio: { samples: new Float32Array(0), sampleRate: 48_000, durationSec: 0, segments: [] },
        runtime: {} as never,
        voice: "Tingting",
      }),
    ).rejects.toThrow("55–65s");
  });
});
