import { describe, expect, it } from "vitest";
import { layoutBrainGraph2D } from "./flat";
import type { BrainGraph, BrainNode } from "./types";

function node(id: string, position: readonly [number, number, number]): BrainNode {
  return {
    id,
    kind: "object",
    label: id,
    meta: "",
    weight: 1,
    color: "#ffffff",
    position,
  };
}

function graph(nodes: BrainNode[]): BrainGraph {
  return {
    nodes,
    edges: [],
    stats: { places: 0, eras: 0, objects: nodes.length, memories: 0, stories: 0, edges: 0 },
  };
}

describe("layoutBrainGraph2D", () => {
  it("returns an empty layout for an empty graph", () => {
    const layout = layoutBrainGraph2D(graph([]), 640, 480, 24);
    expect(layout.width).toBe(640);
    expect(layout.height).toBe(480);
    expect(layout.points.size).toBe(0);
  });

  it("keeps every point inside the padded viewport", () => {
    const layout = layoutBrainGraph2D(
      graph([
        node("a", [-1.5, -0.4, 0]),
        node("b", [0, 1.2, 0]),
        node("c", [1.7, 0.8, 0]),
      ]),
      640,
      480,
      32,
    );
    for (const point of layout.points.values()) {
      expect(point.x).toBeGreaterThanOrEqual(32);
      expect(point.x).toBeLessThanOrEqual(608);
      expect(point.y).toBeGreaterThanOrEqual(32);
      expect(point.y).toBeLessThanOrEqual(448);
    }
  });

  it("inverts the y axis and remains deterministic", () => {
    const source = graph([
      node("top", [0, 1, 0]),
      node("bottom", [0, -1, 0]),
    ]);
    const first = layoutBrainGraph2D(source, 320, 240, 20);
    const second = layoutBrainGraph2D(source, 320, 240, 20);
    expect(first.points.get("top")?.y).toBeLessThan(first.points.get("bottom")?.y ?? Infinity);
    expect(second.points).toEqual(first.points);
  });

  it("does not mutate the source positions", () => {
    const source = graph([node("a", [1, 2, 3])]);
    layoutBrainGraph2D(source, 200, 100);
    expect(source.nodes[0]?.position).toEqual([1, 2, 3]);
  });
});
