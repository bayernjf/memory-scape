import { unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { addMemory, addObject, createProject, setStory, updateMemory } from "../editor/project";
import type { MediaRef } from "../editor/types";
import type { StoryPlan } from "../story/types";
import { buildMproject, parseMproject, MprojectParseError } from "./mproject";
import { sha256Hex } from "./opfs";

const NOW = "2026-12-02T00:00:00.000Z";
const IMAGE_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);

async function fixture(): Promise<{
  state: ReturnType<typeof createProject>;
  media: { sha256: string; mime: string; name: string; bytes: Uint8Array }[];
  reference: MediaRef;
}> {
  const base = createProject({ sceneId: "playroom-1p2m", sceneTitle: "客厅" }, NOW, "project-1");
  const first = addObject(base, { kind: "box", position: [1, 2, 3] }, NOW, "object-1");
  const second = addObject(first.state, { kind: "sphere" }, NOW, "object-2");
  const created = addMemory(
    second.state,
    { objectId: "object-1", title: "旧沙发", body: "靠窗的那张", year: 1998 },
    NOW,
    "memory-1",
  );
  const sha256 = await sha256Hex(IMAGE_BYTES);
  const reference: MediaRef = {
    sha256,
    mime: "image/png",
    bytes: IMAGE_BYTES.byteLength,
    name: "sofa.png",
  };
  const state = updateMemory(created.state, "memory-1", { media: [reference], status: "confirmed" }, NOW);
  return {
    state,
    media: [{ sha256, mime: "image/png", name: "sofa.png", bytes: IMAGE_BYTES }],
    reference,
  };
}

function storyForMemory(): StoryPlan {
  const shot = (index: number): StoryPlan["shots"][number] => ({
    id: `shot-${index}`,
    index,
    durationSec: 12,
    mode: index < 2 ? "diorama" : "first_person",
    transition: "cut",
    camera: [{ t: 0, position: [0, 1, 2], target: [0, 0, 0], fov: 45, easing: "linear" }],
    objectRefs: ["object-1"],
    memoryRefs: ["memory-1"],
    narration: {
      text: "旁白",
      provenance: "user_oral",
      sourceRefs: [{ memoryId: "memory-1", objectId: "object-1", quote: "靠窗的那张" }],
    },
  });
  return {
    schemaVersion: "0.1.0",
    id: "story-1",
    sceneId: "playroom-1p2m",
    title: "测试故事",
    targetDurationSec: 60,
    fps: 30,
    resolution: { width: 1920, height: 1080 },
    status: "ready",
    shots: Array.from({ length: 5 }, (_, index) => shot(index)),
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe("mproject archive", () => {
  it("round-trips project, objects, memories and media", async () => {
    const { state, media } = await fixture();
    const archive = buildMproject(state, media, NOW);
    const files = unzipSync(archive);

    expect(Object.keys(files)).toEqual(
      expect.arrayContaining([
        "project.json",
        "objects.json",
        "memories.json",
        "provenance.json",
        "media/" + media[0]!.sha256,
        "media/" + media[0]!.sha256 + ".json",
      ]),
    );

    const parsed = await parseMproject(archive);
    expect(parsed.project).toEqual(state);
    expect(parsed.media).toHaveLength(1);
    expect(parsed.media[0]?.name).toBe("sofa.png");
    expect(Array.from(parsed.media[0]?.bytes ?? [])).toEqual(Array.from(IMAGE_BYTES));
  });

  it("round-trips the M1.3 story plan", async () => {
    const { state, media } = await fixture();
    const withStory = setStory(state, storyForMemory(), NOW);
    const parsed = await parseMproject(buildMproject(withStory, media, NOW));
    expect(parsed.project.story).toEqual(withStory.story);
  });

  it("rejects media whose bytes do not match the declared sha256", async () => {
    const { state, media } = await fixture();
    const wrong = [{ ...media[0]!, bytes: new Uint8Array([9, 9, 9]) }];
    const archive = buildMproject(state, wrong, NOW);
    await expect(parseMproject(archive)).rejects.toBeInstanceOf(MprojectParseError);
  });

  it("rejects memories that reference media missing from the archive", async () => {
    const { state } = await fixture();
    const archive = buildMproject(state, [], NOW);
    await expect(parseMproject(archive)).rejects.toThrow(/missing media/);
  });

  it("rejects archives without project.json", async () => {
    const files = unzipSync(buildMproject(createProject({ sceneId: "s", sceneTitle: "S" }, NOW), [], NOW));
    delete files["project.json"];
    const broken = zipSync(files);
    await expect(parseMproject(broken)).rejects.toThrow(/project.json/);
  });

  it("rejects unknown schema versions", async () => {
    const { state } = await fixture();
    const files = unzipSync(buildMproject(state, [], NOW));
    const project = JSON.parse(new TextDecoder().decode(files["project.json"])) as Record<string, unknown>;
    project.schemaVersion = "9.0.0";
    files["project.json"] = new TextEncoder().encode(JSON.stringify(project));
    await expect(parseMproject(zipSync(files))).rejects.toThrow(/schemaVersion/);
  });
});
