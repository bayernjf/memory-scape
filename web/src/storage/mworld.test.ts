import { unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { addMemory, addObject, createProject, updateMemory } from "../editor/project";
import type { MediaRef, ProjectState } from "../editor/types";
import type { WorldManifest } from "../world/types";
import { buildMworld, parseMworld, MworldParseError } from "./mworld";
import { sha256Hex } from "./opfs";

const NOW = "2026-12-02T00:00:00.000Z";
const MEDIA_BYTES = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

const WORLD: WorldManifest = {
  schemaVersion: "0.1.0",
  worldId: "test-world",
  title: "测试世界",
  map: { aspect: 1.4, background: "#000000", streets: [], labels: [] },
  places: [
    {
      id: "place",
      label: "地点",
      anchor: { x: 0.5, y: 0.5 },
      scenes: [
        {
          projectKey: "test-world:place:1998",
          manifestUrl: "/scenes/a/manifest.json",
          sceneId: "scene-a",
          title: "1998",
          era: "1998",
          transform: { position: [0, 0, 0], rotationYDeg: 0, scale: 1 },
        },
        {
          projectKey: "test-world:place:2005",
          manifestUrl: "/scenes/b/manifest.json",
          sceneId: "scene-b",
          title: "2005",
          era: "2005",
          transform: { position: [0, 0, 0], rotationYDeg: 0, scale: 1 },
        },
      ],
    },
  ],
};

async function projectWithMedia(sceneId: string, id: string): Promise<{ project: ProjectState; ref: MediaRef }> {
  const base = createProject({ sceneId, sceneTitle: sceneId }, NOW, id);
  const object = addObject(base, { kind: "box" }, NOW, `${id}-object`);
  const memory = addMemory(
    object.state,
    { objectId: `${id}-object`, title: "记忆", year: 1998 },
    NOW,
    `${id}-memory`,
  );
  const sha256 = await sha256Hex(MEDIA_BYTES);
  const ref: MediaRef = { sha256, mime: "image/png", bytes: MEDIA_BYTES.byteLength, name: "photo.png" };
  return {
    project: updateMemory(memory.state, `${id}-memory`, { media: [ref] }, NOW),
    ref,
  };
}

describe("mworld", () => {
  it("round-trips projects and deduplicates media across project keys", async () => {
    const first = await projectWithMedia("scene-a", "project-a");
    const second = await projectWithMedia("scene-b", "project-b");
    const bytes = buildMworld(
      WORLD,
      [
        { projectKey: "test-world:place:1998", project: first.project },
        { projectKey: "test-world:place:2005", project: second.project },
      ],
      [{ sha256: first.ref.sha256, mime: "image/png", name: "photo.png", bytes: MEDIA_BYTES }],
      NOW,
    );
    const archive = await parseMworld(bytes);
    expect(archive.meta.worldId).toBe("test-world");
    expect(archive.meta.projectCount).toBe(2);
    expect(archive.meta.mediaCount).toBe(1);
    expect(archive.projects.map((entry) => entry.projectKey)).toEqual([
      "test-world:place:1998",
      "test-world:place:2005",
    ]);
    expect(archive.media[0]?.bytes.byteLength).toBe(MEDIA_BYTES.byteLength);
  });

  it("rejects a project whose sceneId does not match its world key", async () => {
    const first = await projectWithMedia("scene-a", "project-a");
    expect(() =>
      buildMworld(
        WORLD,
        [{ projectKey: "test-world:place:1998", project: first.project }],
        [{ sha256: first.ref.sha256, mime: "image/png", name: "photo.png", bytes: MEDIA_BYTES }],
        NOW,
      ),
    ).not.toThrow();

    expect(() =>
      buildMworld(
        WORLD,
        [{ projectKey: "test-world:place:2005", project: first.project }],
        [],
        NOW,
      ),
    ).toThrow(MworldParseError);
  });

  it("rejects tampered media bytes on import", async () => {
    const first = await projectWithMedia("scene-a", "project-a");
    const bytes = buildMworld(
      WORLD,
      [{ projectKey: "test-world:place:1998", project: first.project }],
      [{ sha256: first.ref.sha256, mime: "image/png", name: "photo.png", bytes: MEDIA_BYTES }],
      NOW,
    );
    const files = unzipSync(bytes);
    files[`media/${first.ref.sha256}`] = new Uint8Array([9, 9, 9, 9, 9, 9, 9, 9]);
    const tampered = zipSync(files);
    await expect(parseMworld(tampered)).rejects.toThrow(/sha256 mismatch/);
  });

  it("rejects projectKey values that could escape the archive directory", () => {
    expect(() =>
      buildMworld(
        WORLD,
        [{ projectKey: "..", project: createProject({ sceneId: "scene-a", sceneTitle: "a" }, NOW, "unsafe") }],
        [],
        NOW,
      ),
    ).toThrow(/archive-safe/);
  });

  it("rejects project paths outside the world manifest", async () => {
    const first = await projectWithMedia("scene-a", "project-a");
    const bytes = buildMworld(
      WORLD,
      [{ projectKey: "test-world:place:1998", project: first.project }],
      [{ sha256: first.ref.sha256, mime: "image/png", name: "photo.png", bytes: MEDIA_BYTES }],
      NOW,
    );
    const files = unzipSync(bytes);
    files["projects/unknown/project.json"] = files["projects/test-world:place:1998/project.json"]!;
    const extra = zipSync(files);
    await expect(parseMworld(extra)).rejects.toThrow(/not in the world manifest/);
  });
});
