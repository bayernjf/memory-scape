import { unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createProject } from "../editor/project";
import type { WorldManifest } from "../world/types";
import { buildMworld } from "../storage/mworld";
import { buildMshare, parseMshare, MshareParseError } from "./mshare";

const NOW = "2026-12-02T00:00:00.000Z";
const WORLD: WorldManifest = {
  schemaVersion: "0.1.0",
  worldId: "share-test",
  title: "分享测试",
  map: { aspect: 1.4, background: "#000000", streets: [], labels: [] },
  places: [
    {
      id: "home",
      label: "家",
      anchor: { x: 0.5, y: 0.5 },
      scenes: [
        {
          projectKey: "share-test:home:1998",
          manifestUrl: "../scenes/home/scene.json",
          sceneId: "home-scene",
          title: "1998 · 家",
          era: "1998",
          transform: { position: [0, 0, 0], rotationYDeg: 0, scale: 1 },
        },
        {
          projectKey: "share-test:home:2026",
          manifestUrl: "../scenes/home/scene.json",
          sceneId: "home-scene",
          title: "2026 · 家",
          era: "2026",
          transform: { position: [0, 0, 0], rotationYDeg: 0, scale: 1 },
        },
      ],
    },
  ],
};

const SCENE_ZIP = zipSync({
  "scene.json": new TextEncoder().encode(
    JSON.stringify({
      schemaVersion: "0.1.0",
      sceneId: "home-scene",
      title: "家",
      bounds: { min: [-1, -1, -1], max: [1, 1, 1] },
      splats: { default: "splats/home.splat", lod: [] },
      firstPerson: { spawns: [{ position: [0, 0, 0] }] },
    }),
  ),
  "splats/home.splat": [new Uint8Array([1, 2, 3]), { level: 0 }],
});

async function mworldBytes(): Promise<Uint8Array> {
  const project = createProject({ sceneId: "home-scene", sceneTitle: "家" }, NOW, "project-1");
  return buildMworld(
    WORLD,
    [{ projectKey: "share-test:home:1998", project }],
    [],
    NOW,
  );
}

async function shareBytes(): Promise<Uint8Array> {
  return buildMshare({
    mworld: await mworldBytes(),
    scenes: [
      { source: "../scenes/home/scene.json", sceneId: "home-scene", bytes: SCENE_ZIP },
    ],
    exportedAt: NOW,
  });
}

describe("mshare", () => {
  it("builds a self-contained package and round-trips world, project and scene", async () => {
    const bytes = await shareBytes();
    const archive = await parseMshare(bytes);
    expect(archive.meta.format).toBe("memory-scape.mshare");
    expect(archive.meta.readOnly).toBe(true);
    expect(archive.meta.sceneCount).toBe(1);
    expect(archive.world.places[0]?.scenes.map((scene) => scene.manifestUrl)).toEqual([
      expect.stringMatching(/^scenes\/[a-f0-9]{64}\.mscene$/),
      expect.stringMatching(/^scenes\/[a-f0-9]{64}\.mscene$/),
    ]);
    expect(archive.projects[0]?.projectKey).toBe("share-test:home:1998");
    expect(archive.scenes.size).toBe(1);
    expect([...archive.scenes.values()][0]?.byteLength).toBe(SCENE_ZIP.byteLength);
  });

  it("rejects a world scene without a scene bundle", async () => {
    const mworld = await mworldBytes();
    await expect(
      buildMshare({
        mworld,
        scenes: [{ source: "../scenes/other/scene.json", sceneId: "home-scene", bytes: SCENE_ZIP }],
      }),
    ).rejects.toThrow(/has no scene bundle/);
  });

  it("rejects a bundle whose sceneId does not match the world", async () => {
    const mworld = await mworldBytes();
    await expect(
      buildMshare({
        mworld,
        scenes: [{ source: "../scenes/home/scene.json", sceneId: "other-scene", bytes: SCENE_ZIP }],
      }),
    ).rejects.toThrow(/expects home-scene/);
  });

  it("rejects tampered scene bytes", async () => {
    const bytes = await shareBytes();
    const files = unzipSync(bytes);
    const scenePath = Object.keys(files).find((path) => path.endsWith(".mscene"));
    expect(scenePath).toBeDefined();
    files[scenePath!] = new Uint8Array([9, 9, 9]);
    const tampered = zipSync(files);
    await expect(parseMshare(tampered)).rejects.toThrow(/sha256 mismatch/);
  });

  it("rejects a world manifest that changed a scene identity", async () => {
    const bytes = await shareBytes();
    const files = unzipSync(bytes);
    const world = JSON.parse(new TextDecoder().decode(files["world.json"]!)) as Record<string, unknown>;
    const places = world.places as Array<Record<string, unknown>>;
    const scenes = places[0]!.scenes as Array<Record<string, unknown>>;
    scenes[0]!.era = "2005";
    files["world.json"] = new TextEncoder().encode(JSON.stringify(world));
    const tampered = zipSync(files);
    await expect(parseMshare(tampered)).rejects.toThrow(/changed era/);
  });

  it("rejects a share whose scene record points outside the archive", async () => {
    const bytes = await shareBytes();
    const files = unzipSync(bytes);
    const records = JSON.parse(new TextDecoder().decode(files["scenes.json"]!)) as Array<Record<string, unknown>>;
    records[0]!.path = "../outside.mscene";
    files["scenes.json"] = new TextEncoder().encode(JSON.stringify(records));
    const tampered = zipSync(files);
    await expect(parseMshare(tampered)).rejects.toThrow(MshareParseError);
  });
});
