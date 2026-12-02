import { describe, expect, it } from "vitest";
import {
  LABEL_LIMIT_ALL,
  LABEL_LIMIT_MEMORY,
  labelLimitForTier,
  labelTierForDistance,
  selectLabelNodes,
} from "./lod";
import type { BrainNode } from "./types";

function node(
  id: string,
  kind: BrainNode["kind"],
  label: string,
  weight = 1,
): BrainNode {
  return {
    id,
    kind,
    label,
    weight,
    meta: "",
    color: "#ffffff",
    position: [0, 0, 0],
  };
}

const nodes = [
  node("place:home", "place", "家"),
  node("memory:strong", "memory", "强记忆", 1.25),
  node("memory:weak", "memory", "弱记忆", 0.95),
  node("object:table", "object", "木桌", 0.85),
  node("object:chair", "object", "椅子", 0.85),
];

describe("labelTierForDistance", () => {
  it("keeps the default distance label-free", () => {
    expect(labelTierForDistance(4.6)).toBe("none");
  });

  it("opens memory labels before object labels", () => {
    expect(labelTierForDistance(4.1)).toBe("memory");
    expect(labelTierForDistance(3.3)).toBe("object");
  });
});

describe("selectLabelNodes", () => {
  it("returns no overlay labels at the default distance", () => {
    expect(selectLabelNodes(nodes, 4.6)).toEqual([]);
  });

  it("returns only memories at the memory tier", () => {
    const result = selectLabelNodes(nodes, 4.1);
    expect(result.map((entry) => entry.id)).toEqual(["memory:strong", "memory:weak"]);
  });

  it("adds objects at the object tier and respects the cap", () => {
    const result = selectLabelNodes(nodes, 3.3);
    expect(result.map((entry) => entry.id)).toContain("memory:strong");
    expect(result.map((entry) => entry.id)).toContain("object:table");
    expect(result.map((entry) => entry.id)).toContain("object:chair");
    expect(result).toHaveLength(4);
    expect(labelLimitForTier("object")).toBe(LABEL_LIMIT_ALL);
  });

  it("keeps the selected node first when it is outside the default order", () => {
    const selected = selectLabelNodes(nodes, 4.1, "object:table");
    expect(selected[0]?.id).toBe("object:table");
  });

  it("caps the label set without mutating the input", () => {
    const many = Array.from({ length: 30 }, (_, index) =>
      node(`memory:${index}`, "memory", `记忆 ${index}`, 1),
    );
    const before = many.map((entry) => entry.id);
    const result = selectLabelNodes(many, 4.1);
    expect(result).toHaveLength(LABEL_LIMIT_MEMORY);
    expect(many.map((entry) => entry.id)).toEqual(before);
  });
});

describe("object tier quota", () => {
  it("keeps an object slot when memories fill the memory budget", () => {
    const memoryHeavy = Array.from({ length: 30 }, (_, index) =>
      node(`memory:${index}`, "memory", `记忆 ${index}`, 1),
    );
    const objectNodes = Array.from({ length: 10 }, (_, index) =>
      node(`object:${index}`, "object", `物件 ${index}`, 0.85),
    );
    const result = selectLabelNodes([...memoryHeavy, ...objectNodes], 3.3);
    expect(result).toHaveLength(LABEL_LIMIT_ALL);
    expect(result.filter((entry) => entry.kind === "memory")).toHaveLength(LABEL_LIMIT_MEMORY);
    expect(result.filter((entry) => entry.kind === "object")).toHaveLength(
      LABEL_LIMIT_ALL - LABEL_LIMIT_MEMORY,
    );
  });
});
