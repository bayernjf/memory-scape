import type { BrainNode } from "./types";

export type BrainLabelTier = "none" | "memory" | "object";

export const LABEL_DISTANCE_MEMORY = 4.35;
export const LABEL_DISTANCE_OBJECT = 3.55;
export const LABEL_LIMIT_MEMORY = 12;
export const LABEL_LIMIT_ALL = 20;

/** Map an orbit distance to the overlay-label tier shown in the 3D view. */
export function labelTierForDistance(distance: number): BrainLabelTier {
  if (distance <= LABEL_DISTANCE_OBJECT) return "object";
  if (distance <= LABEL_DISTANCE_MEMORY) return "memory";
  return "none";
}

/**
 * Select a bounded set of memory/object labels for a given camera distance.
 *
 * The caller passes only visible nodes. The selected node is always retained
 * when any overlay tier is active; the rest are ordered by kind and weight so
 * the result stays deterministic.
 */
export function selectLabelNodes(
  nodes: BrainNode[],
  distance: number,
  selectedId: string | null = null,
): BrainNode[] {
  const tier = labelTierForDistance(distance);
  if (tier === "none") return [];

  const allowed = nodes.filter(
    (node) => node.kind === "memory" || (tier === "object" && node.kind === "object"),
  );
  if (allowed.length === 0) return [];

  const limit = tier === "object" ? LABEL_LIMIT_ALL : LABEL_LIMIT_MEMORY;
  const selected = selectedId === null
    ? undefined
    : nodes.find(
        (node) =>
          node.id === selectedId && (node.kind === "memory" || node.kind === "object"),
      );
  const rest = allowed
    .filter((node) => node.id !== selectedId)
    .sort((left, right) => {
      const byWeight = right.weight - left.weight;
      return byWeight !== 0 ? byWeight : left.label.localeCompare(right.label, "zh-CN");
    });
  const ordered = selected === undefined ? rest : [selected, ...rest];

  if (tier === "memory") return ordered.slice(0, limit);

  // At the object tier, memories keep their own 12-label budget and objects
  // fill the remaining slots up to the combined cap. Without this split, a
  // world with 12+ memories would never surface any object label.
  const memories = ordered.filter((node) => node.kind === "memory");
  const objects = ordered.filter((node) => node.kind === "object");
  const result: BrainNode[] = memories.slice(0, LABEL_LIMIT_MEMORY);
  for (const object of objects) {
    if (result.length >= LABEL_LIMIT_ALL) break;
    result.push(object);
  }
  return result;
}

export function labelLimitForTier(tier: BrainLabelTier): number {
  if (tier === "object") return LABEL_LIMIT_ALL;
  if (tier === "memory") return LABEL_LIMIT_MEMORY;
  return 0;
}
