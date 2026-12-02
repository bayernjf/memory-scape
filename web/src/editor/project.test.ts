import { describe, expect, it } from "vitest";
import {
  addMemory,
  addObject,
  createProject,
  memoryCount,
  memoriesFor,
  parseProjectJson,
  removeMemory,
  removeObject,
  serializeProject,
  updateMemory,
  updateObject,
} from "./project";
import type { ProjectState } from "./types";

const NOW = "2026-12-02T00:00:00.000Z";
const LATER = "2026-12-02T01:00:00.000Z";

function emptyProject(): ProjectState {
  return createProject({ sceneId: "scene-1", sceneTitle: "测试房间" }, NOW, "project-1");
}

function projectWithObjects(): { state: ProjectState; boxId: string; cylinderId: string } {
  const created = emptyProject();
  const first = addObject(created, { kind: "box" }, NOW, "object-1");
  const second = addObject(first.state, { kind: "cylinder" }, NOW, "object-2");
  return { state: second.state, boxId: first.object.id, cylinderId: second.object.id };
}

describe("createProject", () => {
  it("creates an empty project with schema version and metadata", () => {
    const project = emptyProject();
    expect(project.schemaVersion).toBe("0.1.0");
    expect(project.projectId).toBe("project-1");
    expect(project.sceneId).toBe("scene-1");
    expect(project.name).toBe("测试房间");
    expect(project.objects).toEqual([]);
    expect(project.memories).toEqual([]);
    expect(project.createdAt).toBe(NOW);
    expect(project.updatedAt).toBe(NOW);
  });
});

describe("objects", () => {
  it("generates stable default names, colors and identity transforms", () => {
    const { state } = projectWithObjects();
    expect(state.objects.map((object) => object.name)).toEqual(["盒子 1", "圆柱 2"]);
    expect(state.objects[0]?.color).not.toBe(state.objects[1]?.color);
    expect(state.objects[0]?.transform).toEqual({
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    });
  });

  it("updates a transform without touching other objects", () => {
    const { state, boxId } = projectWithObjects();
    const next = updateObject(
      state,
      boxId,
      { transform: { position: [1, 0.5, -2], rotation: [0, 45, 0], scale: [1.5, 1.5, 1.5] } },
      LATER,
    );
    expect(next.objects[0]?.transform.position).toEqual([1, 0.5, -2]);
    expect(next.objects[0]?.updatedAt).toBe(LATER);
    expect(next.objects[1]).toEqual(state.objects[1]);
    expect(next.updatedAt).toBe(LATER);
    expect(next.createdAt).toBe(NOW);
  });

  it("ignores patches for unknown objects", () => {
    const { state } = projectWithObjects();
    expect(updateObject(state, "missing", { name: "x" }, LATER)).toBe(state);
  });

  it("removes an object together with its memories", () => {
    const { state, boxId } = projectWithObjects();
    const withMemory = addMemory(state, { objectId: boxId, title: "书架上的相框" }, NOW, "memory-1");
    const next = removeObject(withMemory.state, boxId, LATER);
    expect(next.objects.map((object) => object.id)).toEqual(["object-2"]);
    expect(next.memories).toEqual([]);
    expect(memoryCount(next, boxId)).toBe(0);
  });
});

describe("memory entries", () => {
  it("creates a draft entry anchored to an object", () => {
    const { state, boxId } = projectWithObjects();
    const { state: next, entry } = addMemory(
      state,
      { objectId: boxId, title: "  搬进新家那天  ", body: " 客厅只有一张床 ", year: 1998 },
      NOW,
      "memory-1",
    );
    expect(entry.title).toBe("搬进新家那天");
    expect(entry.body).toBe("客厅只有一张床");
    expect(entry.status).toBe("draft");
    expect(entry.provenance).toBe("user_oral");
    expect(entry.year).toBe(1998);
    expect(entry.media).toEqual([]);
    expect(memoriesFor(next, boxId)).toHaveLength(1);
  });

  it("defaults year to null and rejects empty titles or unknown anchors", () => {
    const { state, boxId } = projectWithObjects();
    const { entry } = addMemory(state, { objectId: boxId, title: "没有年份" }, NOW, "memory-2");
    expect(entry.year).toBeNull();
    expect(() => addMemory(state, { objectId: boxId, title: "   " }, NOW, "memory-3")).toThrow(
      "title is required",
    );
    expect(() => addMemory(state, { objectId: "missing", title: "孤儿" }, NOW)).toThrow(
      "does not exist",
    );
  });

  it("updates editable fields and clears the year", () => {
    const { state, boxId } = projectWithObjects();
    const added = addMemory(state, { objectId: boxId, title: "旧标题", year: 2001 }, NOW, "memory-1");
    const next = updateMemory(
      added.state,
      "memory-1",
      { title: "新标题", year: null, provenance: "real_material" },
      LATER,
    );
    expect(next.memories[0]?.title).toBe("新标题");
    expect(next.memories[0]?.year).toBeNull();
    expect(next.memories[0]?.provenance).toBe("real_material");
    expect(next.memories[0]?.updatedAt).toBe(LATER);
  });

  it("removes entries", () => {
    const { state, boxId } = projectWithObjects();
    const added = addMemory(state, { objectId: boxId, title: "待删" }, NOW, "memory-1");
    expect(removeMemory(added.state, "memory-1", LATER).memories).toEqual([]);
    expect(removeMemory(added.state, "missing", LATER)).toBe(added.state);
  });
});

describe("serialization", () => {
  it("round-trips through JSON with 20 objects and 10 entries", () => {
    let state = emptyProject();
    for (let index = 0; index < 20; index += 1) {
      const kind = index % 2 === 0 ? "box" : "cylinder";
      state = addObject(state, { kind, position: [index * 0.1, 0.2, 0] }, NOW, `object-${index}`).state;
    }
    const anchors = state.objects.slice(0, 10).map((object) => object.id);
    for (const [index, anchor] of anchors.entries()) {
      state = addMemory(
        state,
        { objectId: anchor, title: `记忆 ${index + 1}`, year: 1990 + index },
        NOW,
        `memory-${index}`,
      ).state;
    }

    const restored = parseProjectJson(serializeProject(state));
    expect(restored).toEqual(state);
    expect(restored.objects).toHaveLength(20);
    expect(restored.memories).toHaveLength(10);
  });

  it("confirms and reverts a memory without changing its content", () => {
    const { state, boxId } = projectWithObjects();
    const created = addMemory(
      state,
      {
        objectId: boxId,
        title: "旧沙发",
        body: "靠窗",
        year: 1998,
        sourceQuote: "沙发一直靠窗放，冬天晒得到太阳。",
      },
      NOW,
      "memory-1",
    );
    expect(created.entry.sourceQuote).toBe("沙发一直靠窗放，冬天晒得到太阳。");
    const confirmed = updateMemory(created.state, "memory-1", { status: "confirmed" }, NOW);
    expect(confirmed.memories[0]?.status).toBe("confirmed");
    expect(confirmed.memories[0]?.title).toBe("旧沙发");
    expect(confirmed.memories[0]?.body).toBe("靠窗");
    expect(confirmed.memories[0]?.sourceQuote).toBe("沙发一直靠窗放，冬天晒得到太阳。");

    const reverted = updateMemory(confirmed, "memory-1", { status: "draft" }, NOW);
    expect(reverted.memories[0]?.status).toBe("draft");
    const restored = parseProjectJson(serializeProject(reverted));
    expect(restored.memories[0]?.sourceQuote).toBe("沙发一直靠窗放，冬天晒得到太阳。");
  });

  it("rejects unknown schema versions and orphan memories", () => {
    const project = emptyProject();
    expect(() => parseProjectJson(JSON.stringify({ ...project, schemaVersion: "2.0.0" }))).toThrow(
      "Unsupported project schemaVersion",
    );
    const orphan = {
      ...project,
      memories: [
        {
          id: "memory-1",
          objectId: "missing",
          title: "孤儿",
          body: "",
          year: null,
          provenance: "user_oral",
          status: "draft",
          media: [],
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
    };
    expect(() => parseProjectJson(JSON.stringify(orphan))).toThrow("references missing object");
  });
});
