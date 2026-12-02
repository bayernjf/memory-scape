import type { BrainGraph } from "./types";

export interface Brain2DPoint {
  x: number;
  y: number;
}

export interface Brain2DLayout {
  width: number;
  height: number;
  points: Map<string, Brain2DPoint>;
}

/**
 * Project deterministic 3D node positions to a padded 2D rectangle.
 *
 * The x/y source axes are used directly; z is intentionally ignored so the
 * fallback remains a simple, stable plan view rather than a pseudo-3D camera.
 */
export function layoutBrainGraph2D(
  graph: BrainGraph,
  width: number,
  height: number,
  padding = 28,
): Brain2DLayout {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const safePadding = Math.max(0, Math.min(padding, Math.min(safeWidth, safeHeight) / 2));
  const points = new Map<string, Brain2DPoint>();
  if (graph.nodes.length === 0) {
    return { width: safeWidth, height: safeHeight, points };
  }

  const xs = graph.nodes.map((node) => node.position[0]);
  const ys = graph.nodes.map((node) => node.position[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(0.2, maxX - minX);
  const spanY = Math.max(0.2, maxY - minY);
  const availableWidth = Math.max(1, safeWidth - safePadding * 2);
  const availableHeight = Math.max(1, safeHeight - safePadding * 2);
  const scale = Math.min(availableWidth / spanX, availableHeight / spanY);
  const offsetX = (safeWidth - spanX * scale) / 2;
  const offsetY = (safeHeight - spanY * scale) / 2;

  for (const node of graph.nodes) {
    points.set(node.id, {
      x: offsetX + (node.position[0] - minX) * scale,
      y: offsetY + (maxY - node.position[1]) * scale,
    });
  }

  return { width: safeWidth, height: safeHeight, points };
}
