import { describe, expect, it } from "vitest";
import { parseWorldManifest } from "./model";
import { clearWorldSelection, readWorldSelection, writeWorldSelection } from "./panel";

function world() {
  return parseWorldManifest({
    schemaVersion: "0.1.0",
    worldId: "shipai-test",
    title: "测试街区",
    map: { aspect: 1.4, streets: [], labels: [] },
    defaultPlaceId: "home",
    places: [
      {
        id: "home",
        label: "家",
        anchor: { x: 0.5, y: 0.5 },
        scenes: [
          {
            projectKey: "shipai-test:home:1998",
            manifestUrl: "../scenes/home-1998/scene.json",
            sceneId: "home-1998",
            title: "1998 · 家",
            era: "1998",
          },
          {
            projectKey: "shipai-test:home:2026",
            manifestUrl: "../scenes/home-2026/scene.json",
            sceneId: "home-2026",
            title: "2026 · 家",
            era: "2026",
          },
        ],
      },
    ],
  });
}

function fakeStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
    values,
  };
}

describe("world selection persistence", () => {
  it("round-trips the selected place and era", () => {
    const storage = fakeStorage();
    const manifest = world();
    writeWorldSelection(storage, { worldId: manifest.worldId, placeId: "home", era: "2026" });
    expect(readWorldSelection(storage, manifest)).toEqual({
      worldId: "shipai-test",
      placeId: "home",
      era: "2026",
    });
  });

  it("ignores selections from another world", () => {
    const storage = fakeStorage({
      "memory-scape.world.selection.v1": JSON.stringify({
        worldId: "other-world",
        placeId: "home",
        era: "1998",
      }),
    });
    expect(readWorldSelection(storage, world())).toBeNull();
  });

  it("falls back to the first era when the stored era is gone", () => {
    const storage = fakeStorage({
      "memory-scape.world.selection.v1": JSON.stringify({
        worldId: "shipai-test",
        placeId: "home",
        era: "1978",
      }),
    });
    expect(readWorldSelection(storage, world())?.era).toBe("1998");
  });

  it("clears the stored selection", () => {
    const storage = fakeStorage();
    const manifest = world();
    writeWorldSelection(storage, { worldId: manifest.worldId, placeId: "home", era: "1998" });
    clearWorldSelection(storage);
    expect(readWorldSelection(storage, manifest)).toBeNull();
  });
});
