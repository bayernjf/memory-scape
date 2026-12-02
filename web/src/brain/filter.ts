import type { BrainEdge, BrainGraph, BrainNode } from "./types";

export interface BrainFilterOptions {
  query: string;
  era: string | null;
}

export interface BrainFilterResult {
  graph: BrainGraph;
  /** IDs that matched the text query before structural context was added. */
  matches: string[];
  visibleCount: number;
  totalCount: number;
}

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function placeLabels(nodes: BrainNode[]): Map<string, string> {
  const labels = new Map<string, string>();
  for (const node of nodes) {
    if (node.kind === "place" && node.placeId !== undefined) {
      labels.set(node.placeId, node.label);
    }
  }
  return labels;
}

function ownSearchableText(node: BrainNode): string {
  return normalize(
    [node.label, node.meta, node.body, node.sourceQuote, node.provenance]
      .filter((part): part is string => part !== undefined && part.length > 0)
      .join(" "),
  );
}

function searchableText(node: BrainNode, places: Map<string, string>): string {
  return normalize(
    [ownSearchableText(node), node.placeId === undefined ? "" : places.get(node.placeId)]
      .filter((part): part is string => part !== undefined && part.length > 0)
      .join(" "),
  );
}

function matchesTokens(node: BrainNode, tokens: string[], places: Map<string, string>): boolean {
  const text = searchableText(node, places);
  const year = node.year === null || node.year === undefined ? "" : String(node.year);
  const era = node.era ?? "";
  return tokens.every((token) => {
    if (/^\d{4}$/.test(token)) {
      // A four-digit year token must match the structured year/era field, not
      // an incidental year-looking substring in body text or meta.
      return year === token || era === token;
    }
    if (/^\d+$/.test(token)) {
      // Numeric tokens search the node's own text only. The place label is
      // inherited by every child, so "1" must not match "禾乐里 1 号" across
      // the whole graph. Strip four-digit years so "1" cannot match "1998".
      const haystack = ownSearchableText(node).replace(/\d{4}/g, " ");
      return haystack.includes(token);
    }
    return text.includes(token);
  });
}

function eraBase(graph: BrainGraph, era: string | null): Set<string> {
  const nodes = graph.nodes;
  if (era === null) return new Set(nodes.map((node) => node.id));

  const placeIds = new Set<string>();
  for (const node of nodes) {
    if (node.kind === "era" && node.era === era && node.placeId !== undefined) {
      placeIds.add(node.placeId);
    }
  }

  const base = new Set<string>();
  for (const node of nodes) {
    if (node.era === era) base.add(node.id);
    if (node.kind === "place" && node.placeId !== undefined && placeIds.has(node.placeId)) {
      base.add(node.id);
    }
  }
  return base;
}

function contextIds(
  matches: Set<string>,
  graph: BrainGraph,
  base: Set<string>,
): Set<string> {
  const visible = new Set(matches);
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const add = (id: string): void => {
    if (base.has(id)) visible.add(id);
  };

  for (const id of matches) {
    const node = byId.get(id);
    if (node === undefined) continue;
    if (node.kind === "place") {
      // Place search already matches descendants through the place label.
      continue;
    }
    // Keep the location anchor so a result never floats without its place.
    if (node.placeId !== undefined) add(`place:${node.placeId}`);
    if (node.era !== undefined) {
      const eraNode = graph.nodes.find(
        (candidate) =>
          candidate.kind === "era" &&
          candidate.era === node.era &&
          candidate.placeId === node.placeId &&
          (node.projectKey === undefined || candidate.projectKey === node.projectKey),
      );
      if (eraNode !== undefined) add(eraNode.id);
    }

    for (const edge of graph.edges) {
      if (edge.source !== id && edge.target !== id) continue;
      const otherId = edge.source === id ? edge.target : edge.source;
      const other = byId.get(otherId);
      if (other === undefined) continue;
      if (node.kind === "era") {
        // Era search matches its children through node.era; don't pull in
        // unrelated siblings through a broad anchor expansion.
        continue;
      }
      if (node.kind === "memory" && (other.kind === "era" || other.kind === "object" || other.kind === "story")) {
        add(other.id);
      }
      if (node.kind === "object" && (other.kind === "era" || other.kind === "memory")) {
        add(other.id);
      }
      if (node.kind === "story" && (other.kind === "era" || other.kind === "memory")) {
        add(other.id);
      }
    }
  }
  return visible;
}

/**
 * Filter a brain graph without mutating the source graph.
 *
 * - `era` first narrows to one era's node, its place parent, and nodes carrying
 *   that era.
 * - `query` matches searchable text; matching nodes keep structural context
 *   (place, era, directly connected object/memory/story) but do not expand an
 *   entire era or place hub.
 * - Edges survive only when both endpoints are visible.
 */
export function filterBrainGraph(
  graph: BrainGraph,
  options: BrainFilterOptions,
): BrainFilterResult {
  const query = normalize(options.query);
  const base = eraBase(graph, options.era);
  const places = placeLabels(graph.nodes);
  const tokens = query.split(/\s+/).filter((token) => token.length > 0);

  const matches = new Set<string>();
  if (tokens.length > 0) {
    // Multi-word queries that occur as a contiguous phrase are more precise
    // than token fallback (for example "记忆 1" should not match "1998 记忆 2").
    if (tokens.length > 1) {
      const phrase = tokens.join(" ");
      for (const node of graph.nodes) {
        if (base.has(node.id) && searchableText(node, places).includes(phrase)) {
          matches.add(node.id);
        }
      }
    }
    if (matches.size === 0) {
      for (const node of graph.nodes) {
        if (!base.has(node.id)) continue;
        if (matchesTokens(node, tokens, places)) {
          matches.add(node.id);
        }
      }
    }
  }

  const visible = tokens.length > 0 ? contextIds(matches, graph, base) : base;
  const visibleNodes = graph.nodes.filter((node) => visible.has(node.id));
  const visibleEdges = graph.edges.filter(
    (edge: BrainEdge) => visible.has(edge.source) && visible.has(edge.target),
  );
  const filtered: BrainGraph = {
    nodes: visibleNodes,
    edges: visibleEdges,
    stats: graph.stats,
  };

  return {
    graph: filtered,
    matches: [...matches],
    visibleCount: visibleNodes.length,
    totalCount: graph.nodes.length,
  };
}
