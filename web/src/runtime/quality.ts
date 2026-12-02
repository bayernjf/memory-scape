export interface QualityState {
  scale: number;
  adaptive: boolean;
  reason: string;
  lastChangeAt: number;
}

const MIN_SCALE = 0.5;
const SCALE_STEPS = [1, 0.85, 0.7, 0.55, 0.5];

export class QualityController {
  private scale = 1;
  private adaptive = true;
  private reason = "初始 1.0x";
  private lastChangeAt = 0;
  private highSince = 0;
  private lowSince = 0;

  getState(): QualityState {
    return {
      scale: this.scale,
      adaptive: this.adaptive,
      reason: this.reason,
      lastChangeAt: this.lastChangeAt,
    };
  }

  setAdaptive(enabled: boolean): void {
    this.adaptive = enabled;
    this.reason = enabled ? "自适应开启" : "自适应关闭，固定当前倍率";
    this.highSince = 0;
    this.lowSince = 0;
  }

  setScale(scale: number): void {
    this.scale = clampScale(scale);
    this.reason = `手动 ${this.scale.toFixed(2)}x`;
    this.highSince = 0;
    this.lowSince = 0;
  }

  update(now: number, p95FrameMs: number): boolean {
    if (!this.adaptive || p95FrameMs <= 0) return false;
    const tooSlow = p95FrameMs > 35;
    const fastEnough = p95FrameMs < 24;

    if (tooSlow) {
      this.lowSince = 0;
      if (this.highSince === 0) this.highSince = now;
      if (now - this.highSince >= 1500 && now - this.lastChangeAt >= 1500 && this.scale > MIN_SCALE) {
        const next = nextLowerScale(this.scale);
        this.scale = next;
        this.highSince = 0;
        this.lastChangeAt = now;
        this.reason = `P95 ${p95FrameMs.toFixed(1)} ms 连续偏高，降到 ${next.toFixed(2)}x`;
        return true;
      }
      return false;
    }

    this.highSince = 0;
    if (!fastEnough) {
      this.lowSince = 0;
      return false;
    }

    if (this.lowSince === 0) this.lowSince = now;
    if (now - this.lowSince >= 4000 && now - this.lastChangeAt >= 2000 && this.scale < 1) {
      const next = nextHigherScale(this.scale);
      this.scale = next;
      this.lowSince = 0;
      this.lastChangeAt = now;
      this.reason = `P95 ${p95FrameMs.toFixed(1)} ms 稳定，升到 ${next.toFixed(2)}x`;
      return true;
    }
    return false;
  }
}

function clampScale(scale: number): number {
  return Math.min(1, Math.max(MIN_SCALE, Math.round(scale * 100) / 100));
}

function nextLowerScale(current: number): number {
  for (const step of [...SCALE_STEPS].reverse()) {
    if (step < current - 0.001) return step;
  }
  return MIN_SCALE;
}

function nextHigherScale(current: number): number {
  for (const step of SCALE_STEPS) {
    if (step > current + 0.001) return step;
  }
  return 1;
}
