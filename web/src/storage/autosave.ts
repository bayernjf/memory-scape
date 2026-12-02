import type { ProjectState } from "../editor/types";

export type AutosaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

export interface AutosaveStatusDetail {
  error: Error | null;
  savedAt: Date | null;
}

export interface AutosaveOptions {
  delayMs?: number;
  save: (state: ProjectState) => Promise<void>;
  onStatus?: (status: AutosaveStatus, detail: AutosaveStatusDetail) => void;
}

const DEFAULT_DELAY_MS = 500;

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Debounced writer for the local project. A burst of transform updates collapses
 * into one IndexedDB write; flush() waits for the queue to drain.
 */
export class Autosave {
  private readonly delayMs: number;
  private readonly save: (state: ProjectState) => Promise<void>;
  private readonly onStatus: AutosaveOptions["onStatus"];

  private timer: ReturnType<typeof setTimeout> | null = null;
  private queue: ProjectState | null = null;
  private running: Promise<void> | null = null;
  private status: AutosaveStatus = "idle";
  private savedAt: Date | null = null;
  private lastError: Error | null = null;
  private disposed = false;

  constructor(options: AutosaveOptions) {
    this.delayMs = options.delayMs ?? DEFAULT_DELAY_MS;
    this.save = options.save;
    this.onStatus = options.onStatus;
  }

  get currentStatus(): AutosaveStatus {
    return this.status;
  }

  get lastSavedAt(): Date | null {
    return this.savedAt;
  }

  schedule(state: ProjectState): void {
    if (this.disposed) return;
    this.queue = state;
    this.setStatus("pending");
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.drain();
    }, this.delayMs);
  }

  async flush(): Promise<void> {
    this.clearTimer();
    while (this.queue !== null || this.running !== null) {
      if (this.running !== null) {
        await this.running;
        continue;
      }
      await this.drain();
    }
    if (this.status === "error") {
      throw this.lastError ?? new Error("Autosave failed");
    }
  }

  /** Drop a queued write without persisting it, e.g. after importing over the same key. */
  cancelPending(): void {
    this.clearTimer();
    this.queue = null;
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer();
    this.queue = null;
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    clearTimeout(this.timer);
    this.timer = null;
  }

  private async drain(): Promise<void> {
    if (this.running !== null) {
      await this.running;
      if (this.queue !== null) await this.drain();
      return;
    }
    const task = (async () => {
      while (this.queue !== null) {
        const next = this.queue;
        this.queue = null;
        this.setStatus("saving");
        try {
          await this.save(next);
          this.savedAt = new Date();
          this.lastError = null;
          this.setStatus("saved");
        } catch (error) {
          this.lastError = asError(error);
          this.setStatus("error");
          break;
        }
      }
    })();
    this.running = task.finally(() => {
      this.running = null;
    });
    await this.running;
  }

  private setStatus(status: AutosaveStatus): void {
    this.status = status;
    this.onStatus?.(status, { error: this.lastError, savedAt: this.savedAt });
  }
}
