export type FrameSnapshot = {
  count: number;
  avgFps: number;
  p50FrameMs: number;
  p95FrameMs: number;
  minFrameMs: number;
  maxFrameMs: number;
};

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[index];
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
