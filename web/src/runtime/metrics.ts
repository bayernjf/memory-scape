export interface FrameSnapshot {
  count: number;
  avgFps: number;
  p50FrameMs: number;
  p95FrameMs: number;
  minFrameMs: number;
  maxFrameMs: number;
}

export interface LongFrameSnapshot {
  thresholdMs: number;
  longFrames: number;
  longestClusterFrames: number;
  clusters: number;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[index] ?? 0;
}

export class FrameStats {
  private samples: number[] = [];

  clear(): void {
    this.samples = [];
  }

  push(frameMs: number): void {
    if (Number.isFinite(frameMs) && frameMs > 0 && frameMs < 5000) {
      this.samples.push(frameMs);
      if (this.samples.length > 7200) this.samples.shift();
    }
  }

  get length(): number {
    return this.samples.length;
  }

  get recentSamples(): readonly number[] {
    return this.samples;
  }

  snapshot(): FrameSnapshot {
    if (this.samples.length === 0) {
      return {
        count: 0,
        avgFps: 0,
        p50FrameMs: 0,
        p95FrameMs: 0,
        minFrameMs: 0,
        maxFrameMs: 0,
      };
    }
    const total = this.samples.reduce((sum, value) => sum + value, 0);
    return {
      count: this.samples.length,
      avgFps: 1000 / (total / this.samples.length),
      p50FrameMs: percentile(this.samples, 0.5),
      p95FrameMs: percentile(this.samples, 0.95),
      minFrameMs: Math.min(...this.samples),
      maxFrameMs: Math.max(...this.samples),
    };
  }

  longFrames(thresholdMs = 100): LongFrameSnapshot {
    let longFrames = 0;
    let clusters = 0;
    let currentCluster = 0;
    let longestClusterFrames = 0;

    for (const sample of this.samples) {
      if (sample > thresholdMs) {
        longFrames += 1;
        currentCluster += 1;
        longestClusterFrames = Math.max(longestClusterFrames, currentCluster);
      } else if (currentCluster > 0) {
        clusters += 1;
        currentCluster = 0;
      }
    }
    if (currentCluster > 0) clusters += 1;

    return { thresholdMs, longFrames, longestClusterFrames, clusters };
  }

  rollingP95(windowSize = 120): number {
    if (this.samples.length === 0) return 0;
    const window = this.samples.slice(-windowSize);
    return percentile(window, 0.95);
  }
}

type ChromePerformance = Performance & {
  memory?: {
    usedJSHeapSize: number;
    totalJSHeapSize: number;
    jsHeapSizeLimit: number;
  };
};

export function getHeapMb(): number | null {
  const used = (performance as ChromePerformance).memory?.usedJSHeapSize;
  return typeof used === "number" ? Math.round((used / 1024 / 1024) * 10) / 10 : null;
}

export function formatMs(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${value.toFixed(1)} ms`;
}

export function formatFps(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value <= 0) return "—";
  return value.toFixed(1);
}
