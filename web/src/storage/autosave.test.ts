import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProject } from "../editor/project";
import type { ProjectState } from "../editor/types";
import { Autosave } from "./autosave";

const NOW = "2026-12-02T00:00:00.000Z";

function project(index: number): ProjectState {
  return createProject({ sceneId: `scene-${index}`, sceneTitle: "测试" }, NOW, `project-${index}`);
}

describe("Autosave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces a burst of updates into one write with the latest state", async () => {
    const save = vi.fn<(state: ProjectState) => Promise<void>>().mockResolvedValue();
    const autosave = new Autosave({ delayMs: 500, save });

    autosave.schedule(project(1));
    await vi.advanceTimersByTimeAsync(300);
    autosave.schedule(project(2));
    await vi.advanceTimersByTimeAsync(499);
    expect(save).toHaveBeenCalledTimes(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]?.projectId).toBe("project-2");
    expect(autosave.currentStatus).toBe("saved");
    expect(autosave.lastSavedAt).toBeInstanceOf(Date);
  });

  it("flushes pending work immediately", async () => {
    const save = vi.fn<(state: ProjectState) => Promise<void>>().mockResolvedValue();
    const autosave = new Autosave({ delayMs: 500, save });

    autosave.schedule(project(3));
    expect(autosave.currentStatus).toBe("pending");
    await autosave.flush();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]?.projectId).toBe("project-3");
  });

  it("surfaces write failures and keeps the error status", async () => {
    const failure = new Error("quota exceeded");
    const save = vi.fn<(state: ProjectState) => Promise<void>>().mockRejectedValue(failure);
    const statuses: string[] = [];
    const autosave = new Autosave({
      delayMs: 10,
      save,
      onStatus: (status) => statuses.push(status),
    });

    autosave.schedule(project(4));
    await expect(autosave.flush()).rejects.toThrow("quota exceeded");
    expect(autosave.currentStatus).toBe("error");
    expect(statuses).toContain("error");
  });

  it("does not write after dispose", async () => {
    const save = vi.fn<(state: ProjectState) => Promise<void>>().mockResolvedValue();
    const autosave = new Autosave({ delayMs: 100, save });
    autosave.schedule(project(5));
    autosave.dispose();
    await vi.advanceTimersByTimeAsync(500);
    expect(save).toHaveBeenCalledTimes(0);
  });
});
