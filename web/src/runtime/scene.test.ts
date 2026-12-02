import { describe, expect, it } from "vitest";
import { parseSceneManifest, SceneLoadError } from "./scene";

function minimalManifest() {
  return {
    schemaVersion: "0.1.0",
    sceneId: "test-room",
    bounds: { min: [-2, 0, -2], max: [2, 3, 2] },
    splats: { default: "splats/room.splat" },
    firstPerson: {
      spawns: [{ id: "entry", position: [0, 1.6, 1] }],
    },
  };
}

describe("parseSceneManifest", () => {
  it("fills optional defaults and derives diorama fields", () => {
    const manifest = parseSceneManifest(minimalManifest());
    expect(manifest.sceneId).toBe("test-room");
    expect(manifest.diorama.cutaway.mode).toBe("clip");
    expect(manifest.diorama.camera.target).toEqual([0, 1.5, 0]);
    expect(manifest.firstPerson.spawns[0]?.eyeHeight).toBe(1.6);
    expect(manifest.splats.lod).toEqual([]);
  });

  it("keeps an explicit cutaway box clip plan", () => {
    const input = minimalManifest();
    Object.assign(input, {
      diorama: {
        cutaway: {
          mode: "clip",
          boxes: [{ position: [0, 2.8, 0], halfExtents: [2, 1, 2] }],
        },
        camera: { position: [0, 12, 0], target: [0, 1.5, 0], up: [0, 0, -1], fov: 50 },
      },
    });
    const manifest = parseSceneManifest(input);
    expect(manifest.diorama.cutaway.boxes).toHaveLength(1);
    expect(manifest.diorama.cutaway.boxes[0]?.name).toBe("box-0");
    expect(manifest.diorama.camera.fov).toBe(50);
  });

  it("rejects absolute or parent asset paths", () => {
    const input = minimalManifest();
    input.splats.default = "../room.splat";
    expect(() => parseSceneManifest(input)).toThrow(SceneLoadError);
  });

  it("rejects empty spawn lists", () => {
    const input = minimalManifest();
    Object.assign(input, { firstPerson: { spawns: [] } });
    expect(() => parseSceneManifest(input)).toThrow(SceneLoadError);
  });

  it("rejects unknown cutaway modes", () => {
    const input = minimalManifest();
    Object.assign(input, { diorama: { cutaway: { mode: "magic" } } });
    expect(() => parseSceneManifest(input)).toThrow(SceneLoadError);
  });
});
