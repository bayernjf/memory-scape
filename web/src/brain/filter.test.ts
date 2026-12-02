import { describe, expect, it } from "vitest";
import { filterBrainGraph } from "./filter";
import type { BrainEdge, BrainGraph, BrainNode } from "./types";

function node(
  id: string,
  kind: BrainNode["kind"],
  label: string,
  options: Partial<BrainNode> = {},
): BrainNode {
  return {
    id,
    kind,
    label,
    meta: "",
    weight: 1,
    color: "#ffffff",
    position: [0, 0, 0],
    ...options,
  };
}

function graph(): BrainGraph {
  const nodes: BrainNode[] = [
    node("place:home", "place", "家", { placeId: "home" }),
    node("era:home:1998", "era", "1998", {
      placeId: "home",
      era: "1998",
      projectKey: "w:home:1998",
    }),
    node("era:home:2026", "era", "2026", {
      placeId: "home",
      era: "2026",
      projectKey: "w:home:2026",
    }),
    node("object:table", "object", "木桌", {
      placeId: "home",
      era: "1998",
      objectId: "table",
      meta: "方盒 · 1998",
    }),
    node("memory:dinner", "memory", "年夜饭", {
      placeId: "home",
      era: "1998",
      memoryId: "dinner",
      body: "一家人围着木桌吃饭。",
      sourceQuote: "每年年夜饭都在这张桌子上吃。",
      year: 1998,
    }),
    node("story:dinner", "story", "家的年夜饭", {
      placeId: "home",
      era: "1998",
      projectKey: "w:home:1998",
    }),
  ];
  const edges: BrainEdge[] = [
    { id: "place-era-1998", source: "place:home", target: "era:home:1998", kind: "place-era", color: "#fff" },
    { id: "place-era-2026", source: "place:home", target: "era:home:2026", kind: "place-era", color: "#fff" },
    { id: "era-object", source: "era:home:1998", target: "object:table", kind: "era-object", color: "#fff" },
    { id: "memory-object", source: "memory:dinner", target: "object:table", kind: "memory-object", color: "#fff" },
    { id: "era-story", source: "era:home:1998", target: "story:dinner", kind: "era-story", color: "#fff" },
    { id: "story-memory", source: "story:dinner", target: "memory:dinner", kind: "story-memory", color: "#fff" },
  ];
  return {
    nodes,
    edges,
    stats: { places: 1, eras: 2, objects: 1, memories: 1, stories: 1, edges: 6 },
  };
}

describe("filterBrainGraph", () => {
  it("returns the full graph when no query or era is set", () => {
    const result = filterBrainGraph(graph(), { query: "", era: null });
    expect(result.graph.nodes).toHaveLength(6);
    expect(result.graph.edges).toHaveLength(6);
    expect(result.matches).toEqual([]);
    expect(result.visibleCount).toBe(6);
    expect(result.totalCount).toBe(6);
  });

  it("matches a memory and keeps its structural context", () => {
    const result = filterBrainGraph(graph(), { query: "围着", era: null });
    expect(result.matches).toEqual(["memory:dinner"]);
    expect(result.graph.nodes.map((entry) => entry.id).sort()).toEqual([
      "era:home:1998",
      "memory:dinner",
      "object:table",
      "place:home",
      "story:dinner",
    ]);
    expect(result.graph.edges.map((entry) => entry.id).sort()).toEqual([
      "era-object",
      "era-story",
      "memory-object",
      "place-era-1998",
      "story-memory",
    ]);
  });

  it("matches a place through the place label injected into descendants", () => {
    const result = filterBrainGraph(graph(), { query: "家", era: null });
    expect(result.matches).toHaveLength(6);
    expect(result.graph.nodes).toHaveLength(6);
  });

  it("narrows to one era and its place parent", () => {
    const result = filterBrainGraph(graph(), { query: "", era: "2026" });
    expect(result.graph.nodes.map((entry) => entry.id).sort()).toEqual([
      "era:home:2026",
      "place:home",
    ]);
    expect(result.graph.edges.map((entry) => entry.id)).toEqual(["place-era-2026"]);
  });

  it("combines era and text without expanding sibling memories", () => {
    const result = filterBrainGraph(graph(), { query: "方盒", era: "1998" });
    expect(result.matches).toEqual(["object:table"]);
    expect(result.graph.nodes.map((entry) => entry.id).sort()).toEqual([
      "era:home:1998",
      "memory:dinner",
      "object:table",
      "place:home",
    ]);
    expect(result.graph.nodes.some((entry) => entry.id === "story:dinner")).toBe(false);
  });

  it("does not match a year through a non-year numeric token on a plain label", () => {
    const result = filterBrainGraph(graph(), { query: "1", era: null });
    expect(result.matches).not.toContain("memory:dinner");
  });

  it("prefers a contiguous phrase over token fallback", () => {
    const source = graph();
    source.nodes.push(
      node("memory:first", "memory", "1998 记忆 1", { year: 1998 }),
      node("memory:second", "memory", "1998 记忆 2", { year: 1998 }),
    );
    const result = filterBrainGraph(source, { query: "记忆 1", era: null });
    expect(result.matches).toEqual(["memory:first"]);
  });

  it("matches a four-digit year against the year field exactly", () => {
    const result = filterBrainGraph(graph(), { query: "1998", era: null });
    expect(result.matches).toContain("era:home:1998");
    expect(result.matches).toContain("memory:dinner");
    expect(result.matches).not.toContain("era:home:2026");
  });

  it("does not match a four-digit year inside unrelated meta text", () => {
    const source = graph();
    source.nodes.push(
      node("object:false-year", "object", "旧盒子", {
        placeId: "home",
        era: "2026",
        meta: "盒子 · 1998",
      }),
    );
    const result = filterBrainGraph(source, { query: "1998", era: null });
    expect(result.matches).not.toContain("object:false-year");
  });

  it("does not inherit a place label's digit into every descendant", () => {
    const source = graph();
    source.nodes[0] = { ...source.nodes[0]!, label: "禾乐里 1 号" };
    const result = filterBrainGraph(source, { query: "1", era: null });
    expect(result.matches).toEqual(["place:home"]);
  });

  it("does not match short numeric tokens against four-digit years", () => {
    const source = graph();
    source.nodes.push(
      node("object:false-year", "object", "旧盒子", {
        placeId: "home",
        era: "2026",
        meta: "盒子 · 1998",
      }),
    );
    const result = filterBrainGraph(source, { query: "1", era: null });
    expect(result.matches).not.toContain("object:false-year");
  });

  it("returns an empty graph when nothing matches", () => {
    const result = filterBrainGraph(graph(), { query: "不存在", era: null });
    expect(result.matches).toEqual([]);
    expect(result.graph.nodes).toEqual([]);
    expect(result.graph.edges).toEqual([]);
  });

  it("does not mutate the source graph", () => {
    const source = graph();
    filterBrainGraph(source, { query: "木桌", era: null });
    expect(source.nodes).toHaveLength(6);
    expect(source.edges).toHaveLength(6);
  });
});
