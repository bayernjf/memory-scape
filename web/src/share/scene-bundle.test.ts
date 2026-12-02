import { unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorldManifest, WorldSceneRef } from "../world/types";
import { fetchSceneBundle } from "./scene-bundle";

const WORLD: WorldManifest = {
  schemaVersion: "0.1.0",
  worldId: "bundle-test",
  title: "测试",
  map: { aspect: 1.4, background: "#000000", streets: [], labels: [] },
  places: [
    {
      id: "home",
      label: "家",
      anchor: { x: 0.5, y: 0.5 },
      scenes: [
        {
          projectKey: "bundle-test:home:1998",
          manifestUrl: "../scenes/home/scene.json",
          sceneId: "home-scene",
          title: "1998",
          era: "1998",
          transform: { position: [0, 0, 0], rotationYDeg: 0, scale: 1 },
        },
      ],
    },
  ],
};

const SCENE_MANIFEST = {
  schemaVersion: "0.1.0",
  sceneId: "home-scene",
  title: "家",
  bounds: { min: [-1, -1, -1], max: [1, 1, 1] },
  splats: { default: "splats/home.splat", lod: [] },
  firstPerson: { spawns: [{ position: [0, 0, 0] }] },
};

function response(body: string | Uint8Array, status = 200): Response {
  return new Response(body as BodyInit, { status });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("scene bundle", () => {
  it("packs a directory scene with its splat asset", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("scene.json")) return response(JSON.stringify(SCENE_MANIFEST));
      if (url.endsWith("splats/home.splat")) return response(new Uint8Array([1, 2, 3]));
      return response("missing", 404);
    });

    const ref = WORLD.places[0]!.scenes[0] as WorldSceneRef;
    const result = await fetchSceneBundle("https://test.local/world.json", ref);
    expect(result.source).toBe("../scenes/home/scene.json");
    expect(result.sceneId).toBe("home-scene");
    const files = unzipSync(result.bytes);
    expect(files["scene.json"]).toBeDefined();
    expect(files["splats/home.splat"]).toBeDefined();
  });

  it("returns an existing .mscene bundle unchanged", async () => {
    const ref: WorldSceneRef = {
      ...WORLD.places[0]!.scenes[0]!,
      manifestUrl: "../scenes/home.mscene",
    };
    // The zip must contain scene.json for this path.
    const { zipSync } = await import("fflate");
    const validZip = zipSync({
      "scene.json": new TextEncoder().encode(JSON.stringify(SCENE_MANIFEST)),
      "splats/home.splat": [new Uint8Array([1, 2, 3]), { level: 0 }],
    });
    vi.stubGlobal("fetch", async () => response(validZip));
    const result = await fetchSceneBundle("https://test.local/world.json", ref);
    expect(result.bytes.byteLength).toBe(validZip.byteLength);
  });

  it("rejects a scene whose manifest id does not match the world", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("scene.json")) {
        return response(JSON.stringify({ ...SCENE_MANIFEST, sceneId: "other-scene" }));
      }
      return response(new Uint8Array([1]));
    });
    const ref = WORLD.places[0]!.scenes[0] as WorldSceneRef;
    await expect(fetchSceneBundle("https://test.local/world.json", ref)).rejects.toThrow(/不匹配/);
  });
});
