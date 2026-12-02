import { describe, expect, it } from "vitest";
import type { ProjectState } from "../editor/types";
import { parseWorldManifest } from "../world/model";
import { buildBrainGraph } from "./graph";
import type { BrainProject } from "./types";

function world() {
  return parseWorldManifest({
    schemaVersion: "0.1.0",
    worldId: "brain-world",
    title: "脑图测试世界",
    map: { aspect: 1.4, streets: [], labels: [] },
    places: [
      {
        id: "home",
        label: "家",
        anchor: { x: 0.5, y: 0.5 },
        scenes: [
          {
            projectKey: "brain-world:home:1998",
            manifestUrl: "../home-1998/scene.json",
            sceneId: "home-1998",
            title: "1998 · 家",
            era: "1998",
          },
          {
            projectKey: "brain-world:home:2026",
            manifestUrl: "../home-2026/scene.json",
            sceneId: "home-2026",
            title: "2026 · 家",
            era: "2026",
          },
        ],
      },
    ],
  });
}

function projectState(): ProjectState {
  return {
    schemaVersion: "0.1.0",
    projectId: "project-1",
    sceneId: "home-1998",
    sceneTitle: "1998 · 家",
    name: "家 · 1998",
    createdAt: "2026-12-02T00:00:00.000Z",
    updatedAt: "2026-12-02T00:00:00.000Z",
    objects: [
      {
        id: "obj-table",
        name: "木桌",
        kind: "box",
        color: "#ffd28f",
        transform: {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
        },
        createdAt: "2026-12-02T00:00:00.000Z",
        updatedAt: "2026-12-02T00:00:00.000Z",
      },
    ],
    memories: [
      {
        id: "mem-dinner",
        objectId: "obj-table",
        title: "年夜饭",
        body: "一家人围着木桌吃饭。",
        year: 1998,
        provenance: "user_oral",
        status: "confirmed",
        sourceQuote: "每年年夜饭都在这张桌子上吃。",
        media: [],
        createdAt: "2026-12-02T00:00:00.000Z",
        updatedAt: "2026-12-02T00:00:00.000Z",
      },
    ],
    story: {
      schemaVersion: "0.1.0",
      id: "story-1",
      sceneId: "home-1998",
      title: "家的年夜饭",
      targetDurationSec: 60,
      fps: 30,
      resolution: { width: 1920, height: 1080 },
      status: "ready",
      shots: [
        {
          id: "shot-1",
          index: 0,
          durationSec: 10,
          mode: "diorama",
          transition: "cut",
          camera: [],
          objectRefs: ["obj-table"],
          memoryRefs: ["mem-dinner"],
          narration: {
            text: "木桌还在。",
            provenance: "user_oral",
            sourceRefs: [
              { memoryId: "mem-dinner", objectId: "obj-table", quote: "年夜饭" },
            ],
          },
        },
      ],
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    },
  };
}

function source(): BrainProject[] {
  return [
    {
      placeId: "home",
      placeLabel: "家",
      sceneRef: {
        projectKey: "brain-world:home:1998",
        manifestUrl: "../home-1998/scene.json",
        sceneId: "home-1998",
        title: "1998 · 家",
        era: "1998",
        transform: { position: [0, 0, 0], rotationYDeg: 0, scale: 1 },
      },
      state: projectState(),
    },
    {
      placeId: "home",
      placeLabel: "家",
      sceneRef: {
        projectKey: "brain-world:home:2026",
        manifestUrl: "../home-2026/scene.json",
        sceneId: "home-2026",
        title: "2026 · 家",
        era: "2026",
        transform: { position: [0, 0, 0], rotationYDeg: 0, scale: 1 },
      },
      state: null,
    },
  ];
}

describe("buildBrainGraph", () => {
  it("builds place, era, object, memory and story nodes", () => {
    const graph = buildBrainGraph({ world: world(), projects: source() });
    expect(graph.stats).toEqual({
      places: 1,
      eras: 2,
      objects: 1,
      memories: 1,
      stories: 1,
      edges: 6,
    });
    expect(graph.nodes.map((node) => node.kind).sort()).toEqual([
      "era",
      "era",
      "memory",
      "object",
      "place",
      "story",
    ]);
    expect(graph.nodes.find((node) => node.kind === "memory")?.placeId).toBe("home");
  });

  it("links memories to objects and stories to referenced memories", () => {
    const graph = buildBrainGraph({ world: world(), projects: source() });
    expect(graph.edges.map((edge) => edge.kind)).toEqual(
      expect.arrayContaining(["memory-object", "story-memory", "era-story"]),
    );
    expect(graph.edges.find((edge) => edge.kind === "memory-object")?.target).toContain(
      "obj-table",
    );
  });

  it("keeps positions deterministic and finite", () => {
    const first = buildBrainGraph({ world: world(), projects: source() });
    const second = buildBrainGraph({ world: world(), projects: source() });
    expect(first.nodes.map((node) => node.position)).toEqual(
      second.nodes.map((node) => node.position),
    );
    for (const node of first.nodes) {
      expect(node.position.every((value) => Number.isFinite(value))).toBe(true);
    }
    const unique = new Set(first.nodes.map((node) => node.position.join(",")));
    expect(unique.size).toBe(first.nodes.length);
  });

  it("keeps era nodes when a project has no saved state", () => {
    const graph = buildBrainGraph({ world: world(), projects: [] });
    expect(graph.stats.eras).toBe(2);
    expect(graph.nodes.filter((node) => node.kind === "era")).toHaveLength(2);
    expect(graph.stats.memories).toBe(0);
  });
});
