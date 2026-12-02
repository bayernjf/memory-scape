export interface HistoryEntry<T> {
  state: T;
  label: string;
}

/**
 * Snapshot-based undo/redo. The editor state is immutable, so storing references
 * is enough; no deep cloning is needed. Capacity defaults to 100 steps (M1 needs
 * at least 50).
 */
export class History<T> {
  private readonly limit: number;
  private undoStack: HistoryEntry<T>[] = [];
  private redoStack: HistoryEntry<T>[] = [];

  constructor(limit = 100) {
    this.limit = Math.max(1, limit);
  }

  record(state: T, label: string): void {
    this.undoStack.push({ state, label });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }

  undo(current: T): HistoryEntry<T> | null {
    const entry = this.undoStack.pop();
    if (entry === undefined) return null;
    this.redoStack.push({ state: current, label: entry.label });
    return entry;
  }

  redo(current: T): HistoryEntry<T> | null {
    const entry = this.redoStack.pop();
    if (entry === undefined) return null;
    this.undoStack.push({ state: current, label: entry.label });
    return entry;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoLabel(): string | null {
    return this.undoStack[this.undoStack.length - 1]?.label ?? null;
  }

  get redoLabel(): string | null {
    return this.redoStack[this.redoStack.length - 1]?.label ?? null;
  }

  get undoDepth(): number {
    return this.undoStack.length;
  }

  get redoDepth(): number {
    return this.redoStack.length;
  }
}
