import { describe, expect, it } from "vitest";
import { History } from "./history";

describe("History", () => {
  it("undoes and redoes with labels", () => {
    const history = new History<number>(10);
    history.record(1, "one");
    history.record(2, "two");

    const undone = history.undo(3);
    expect(undone?.state).toBe(2);
    expect(undone?.label).toBe("two");
    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(true);
    expect(history.redoLabel).toBe("two");

    const redone = history.redo(2);
    expect(redone?.state).toBe(3);
    expect(history.canRedo).toBe(false);
  });

  it("drops the oldest entries beyond its limit", () => {
    const history = new History<number>(3);
    for (let value = 1; value <= 5; value += 1) history.record(value, `step-${value}`);
    expect(history.undoDepth).toBe(3);
    expect(history.undo(6)?.state).toBe(5);
    expect(history.undo(5)?.state).toBe(4);
    expect(history.undo(4)?.state).toBe(3);
    expect(history.undo(3)).toBeNull();
  });

  it("clears redo when a new edit is recorded", () => {
    const history = new History<number>(10);
    history.record(1, "one");
    history.undo(2);
    expect(history.canRedo).toBe(true);
    history.record(2, "two");
    expect(history.canRedo).toBe(false);
  });

  it("returns null when empty and clears all", () => {
    const history = new History<number>(10);
    expect(history.undo(1)).toBeNull();
    expect(history.redo(1)).toBeNull();
    history.record(1, "one");
    history.clear();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
  });
});
