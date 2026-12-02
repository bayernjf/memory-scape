import { describe, expect, it } from "vitest";
import type { CameraSnapshot } from "../runtime/camera";
import { checkCameraCompatibility, type SceneSpace } from "./camera-compat";
import type { WorldSceneRef } from "./types";

function space(overrides: Partial<SceneSpace> = {}): SceneSpace {
  return {
    coordinateSystem: {
      handedness: "right",
      up: "Y",
      forward: "-Z",
      unit: "meter",
    },
    bounds: {
      min: [-5, 0, -5],
      max: [5, 3, 5],
    },
    ...overrides,
  };
}

function sceneRef(overrides: Partial<WorldSceneRef> = {}): WorldSceneRef {
  return {
    projectKey: "world:home:1998",
    manifestUrl: "../home-1998/scene.json",
    sceneId: "home-1998",
    title: "1998 · 家",
    era: "1998",
    transform: {
      position: [0, 0, 0],
      rotationYDeg: 0,
      scale: 1,
    },
    ...overrides,
  };
}

function camera(overrides: Partial<CameraSnapshot> = {}): CameraSnapshot {
  return {
    mode: "diorama",
    spawnId: "spawn-0",
    diorama: {
      position: [0, 12, 8],
      target: [0, 1.5, 0],
      up: [0, 1, 0],
      fov: 45,
    },
    firstPerson: {
      position: [0, 1.6, 0],
      yaw: 180,
      pitch: 0,
      roll: 0,
      fov: 60,
    },
    autoOrbit: false,
    ...overrides,
  };
}

function evaluate(input: {
  samePlace?: boolean;
  fromSpace?: SceneSpace;
  toSpace?: SceneSpace;
  fromRef?: WorldSceneRef;
  toRef?: WorldSceneRef;
  snapshot?: CameraSnapshot;
}) {
  return checkCameraCompatibility({
    samePlace: input.samePlace ?? true,
    fromManifest: input.fromSpace ?? space(),
    toManifest: input.toSpace ?? space(),
    fromSceneRef: input.fromRef ?? sceneRef(),
    toSceneRef:
      input.toRef ??
      sceneRef({
        projectKey: "world:home:2026",
        sceneId: "home-2026",
        era: "2026",
        title: "2026 · 家",
      }),
    camera: input.snapshot ?? camera(),
  });
}

describe("checkCameraCompatibility", () => {
  it("keeps the camera for another era in the same compatible space", () => {
    const outcome = evaluate({});
    expect(outcome).toEqual({
      restored: true,
      reason: "ok",
      detail: "已保留切换前机位",
    });
  });

  it("falls back when the target belongs to another place", () => {
    const outcome = evaluate({ samePlace: false });
    expect(outcome.restored).toBe(false);
    expect(outcome.reason).toBe("place");
    expect(outcome.detail).toContain("地点不同");
  });

  it("falls back when the coordinate systems differ", () => {
    const outcome = evaluate({
      toSpace: space({
        coordinateSystem: {
          handedness: "right",
          up: "-Y",
          forward: "+Z",
          unit: "meter",
        },
      }),
    });
    expect(outcome.restored).toBe(false);
    expect(outcome.reason).toBe("coordinate-system");
    expect(outcome.detail).toContain("坐标系不一致");
  });

  it("falls back when the scene-local transforms differ", () => {
    const outcome = evaluate({
      toRef: sceneRef({
        projectKey: "world:home:2026",
        sceneId: "home-2026",
        era: "2026",
        transform: { position: [1, 0, 0], rotationYDeg: 0, scale: 1 },
      }),
    });
    expect(outcome.restored).toBe(false);
    expect(outcome.reason).toBe("transform");
    expect(outcome.detail).toContain("场景变换不一致");
  });

  it("falls back when the scene bounds barely overlap", () => {
    const outcome = evaluate({
      toSpace: space({
        bounds: {
          min: [40, 0, 40],
          max: [50, 3, 50],
        },
      }),
    });
    expect(outcome.restored).toBe(false);
    expect(outcome.reason).toBe("bounds");
    expect(outcome.detail).toContain("空间范围差异过大");
  });

  it("falls back when the diorama target is outside the target bounds", () => {
    const outcome = evaluate({
      snapshot: camera({
        diorama: {
          position: [0, 12, 8],
          target: [30, 1.5, 30],
          up: [0, 1, 0],
          fov: 45,
        },
      }),
    });
    expect(outcome.restored).toBe(false);
    expect(outcome.reason).toBe("target");
    expect(outcome.detail).toContain("原机位不在目标年代空间范围内");
  });

  it("checks the first-person position rather than the diorama target", () => {
    const outcome = evaluate({
      snapshot: camera({
        mode: "first_person",
        diorama: {
          position: [0, 12, 8],
          target: [30, 1.5, 30],
          up: [0, 1, 0],
          fov: 45,
        },
        firstPerson: {
          position: [1, 1.6, 1],
          yaw: 180,
          pitch: 0,
          roll: 0,
          fov: 60,
        },
      }),
    });
    expect(outcome.restored).toBe(true);
  });
});
