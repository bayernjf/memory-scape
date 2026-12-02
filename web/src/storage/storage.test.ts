import { describe, expect, it } from "vitest";
import { addMemory, addObject, createProject } from "../editor/project";
import { createMemoryProjectStore } from "./idb";
import { sha256Hex } from "./opfs";

const NOW = "2026-12-02T00:00:00.000Z";

describe("sha256Hex", () => {
  it("matches the NIST vector for abc", async () => {
    const digest = await sha256Hex(new TextEncoder().encode("abc"));
    expect(digest).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("hashes empty input and is stable across calls", async () => {
    const empty = await sha256Hex(new Uint8Array());
    expect(empty).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    const first = await sha256Hex(new Uint8Array([1, 2, 3]));
    const second = await sha256Hex(new Uint8Array([1, 2, 3]));
    expect(first).toBe(second);
  });
});

describe("memory project store", () => {
  it("saves, reloads and removes a project by scene id", async () => {
    const store = createMemoryProjectStore();
    const project = createProject({ sceneId: "scene-9", sceneTitle: "客厅" }, NOW, "project-9");
    const withObject = addObject(project, { kind: "box" }, NOW, "object-1");
    const withMemory = addMemory(
      withObject.state,
      { objectId: "object-1", title: "第一条记忆" },
      NOW,
      "memory-1",
    ).state;

    expect(await store.load("scene-9")).toBeNull();
    await store.save("scene-9", withMemory);
    const restored = await store.load("scene-9");
    expect(restored?.objects).toHaveLength(1);
    expect(restored?.memories[0]?.title).toBe("第一条记忆");

    await store.remove("scene-9");
    expect(await store.load("scene-9")).toBeNull();
  });

  it("keeps two project keys for the same scene separate", async () => {
    const store = createMemoryProjectStore();
    const project = createProject({ sceneId: "scene-9", sceneTitle: "客厅" }, NOW, "project-9");
    const era1998 = addObject(project, { kind: "box" }, NOW, "object-1998").state;
    const era2026 = addObject(project, { kind: "sphere" }, NOW, "object-2026").state;

    await store.save("world:home:1998", era1998);
    await store.save("world:home:2026", era2026);

    expect((await store.load("world:home:1998"))?.objects[0]?.kind).toBe("box");
    expect((await store.load("world:home:2026"))?.objects[0]?.kind).toBe("sphere");
  });
});
