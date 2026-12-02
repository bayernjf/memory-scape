import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  WorldParseError,
  defaultWorldPlace,
  findWorldPlace,
  findWorldScene,
  findWorldSceneByProjectKey,
  parseWorldManifest,
  worldSceneUrl,
} from "./model";

function fixture(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: "0.1.0",
    worldId: "test-world",
    title: "测试世界",
    map: {
      aspect: 1.4,
      streets: [
        {
          id: "street-1",
          name: "主街",
          width: 0.04,
          points: [
            { x: 0.1, y: 0.5 },
            { x: 0.9, y: 0.5 },
          ],
        },
      ],
      labels: [],
    },
    places: [
      {
        id: "home",
        label: "家",
        anchor: { x: 0.5, y: 0.5 },
        scenes: [
          {
            projectKey: "test-world:home:1998",
            manifestUrl: "../scenes/home-1998/scene.json",
            sceneId: "home-1998",
            title: "1998 · 家",
            era: "1998",
          },
          {
            projectKey: "test-world:home:2026",
            manifestUrl: "../scenes/home-2026/scene.json",
            sceneId: "home-2026",
            title: "2026 · 家",
            era: "2026",
          },
        ],
      },
      {
        id: "shop",
        label: "小卖部",
        anchor: { x: 0.25, y: 0.3 },
        scenes: [
          {
            projectKey: "test-world:shop:1998",
            manifestUrl: "../scenes/shop/scene.json",
            sceneId: "shop",
            title: "1998 · 小卖部",
            era: "1998",
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe("parseWorldManifest", () => {
  it("parses places, eras and default transform", () => {
    const world = parseWorldManifest(fixture());
    expect(world.worldId).toBe("test-world");
    expect(world.places).toHaveLength(2);
    expect(world.map.aspect).toBe(1.4);
    expect(defaultWorldPlace(world).id).toBe("home");
    expect(findWorldPlace(world, "shop")?.label).toBe("小卖部");
    expect(findWorldScene(world, "home", "2026")?.sceneId).toBe("home-2026");
    expect(findWorldSceneByProjectKey(world, "test-world:shop:1998")?.place.id).toBe("shop");

    const scene = findWorldScene(world, "home", "1998");
    expect(scene?.transform).toEqual({ position: [0, 0, 0], rotationYDeg: 0, scale: 1 });
  });

  it("respects defaultPlaceId", () => {
    const world = parseWorldManifest(fixture({ defaultPlaceId: "shop" }));
    expect(defaultWorldPlace(world).id).toBe("shop");
  });

  it("rejects duplicate place ids", () => {
    const input = fixture();
    const places = input.places as unknown[];
    (places[1] as Record<string, unknown>).id = "home";
    expect(() => parseWorldManifest(input)).toThrow(/duplicate id home/);
  });

  it("rejects duplicate projectKey across places", () => {
    const input = fixture();
    const places = input.places as unknown[];
    const shopScenes = (places[1] as Record<string, unknown>).scenes as Record<string, unknown>[];
    const shopScene = shopScenes[0] as Record<string, unknown>;
    shopScene.projectKey = "test-world:home:1998";
    expect(() => parseWorldManifest(input)).toThrow(/duplicate projectKey/);
  });

  it("rejects duplicate eras inside one place", () => {
    const input = fixture();
    const places = input.places as unknown[];
    const scenes = (places[0] as Record<string, unknown>).scenes as Record<string, unknown>[];
    const first = scenes[0] as Record<string, unknown>;
    const second = scenes[1] as Record<string, unknown>;
    second.era = String(first.era);
    expect(() => parseWorldManifest(input)).toThrow(/duplicate era/);
  });

  it("rejects out-of-range anchors", () => {
    const input = fixture();
    const places = input.places as unknown[];
    (places[0] as Record<string, unknown>).anchor = { x: 1.2, y: 0.5 };
    expect(() => parseWorldManifest(input)).toThrow(/anchor.x must be between 0 and 1/);
  });

  it("rejects unsupported schema versions", () => {
    expect(() => parseWorldManifest(fixture({ schemaVersion: "0.2.0" }))).toThrow(WorldParseError);
  });

  it("rejects a missing default place", () => {
    expect(() => parseWorldManifest(fixture({ defaultPlaceId: "missing" }))).toThrow(
      /defaultPlaceId missing does not exist/,
    );
  });
});

describe("worldSceneUrl", () => {
  it("resolves relative scene manifests against the world URL", () => {
    const world = parseWorldManifest(fixture());
    const scene = findWorldScene(world, "home", "1998");
    expect(scene).not.toBeNull();
    expect(worldSceneUrl("https://example.com/worlds/test.json", scene!)).toBe(
      "https://example.com/scenes/home-1998/scene.json",
    );
  });
});

describe("sample world", () => {
  it("parses the checked-in shiketang sample", () => {
    const path = fileURLToPath(new URL("../../public/worlds/shiketang.json", import.meta.url));
    const world = parseWorldManifest(JSON.parse(readFileSync(path, "utf8")) as unknown);
    expect(world.places.length).toBeGreaterThanOrEqual(2);
    expect(findWorldPlace(world, "heleli-1")?.scenes).toHaveLength(2);
    expect(findWorldScene(world, "heleli-1", "1998")?.projectKey).toBe(
      "shipai-heleli:heleli-1:1998",
    );
  });
});
