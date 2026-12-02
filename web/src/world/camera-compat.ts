import type { CameraSnapshot } from "../runtime/camera";
import type { SceneManifest } from "../runtime/scene";
import type { WorldSceneRef } from "./types";

/** The parts of a scene manifest that determine whether a camera pose is reusable. */
export type SceneSpace = Pick<SceneManifest, "coordinateSystem" | "bounds">;

export type CameraRestoreReason =
  | "ok"
  | "place"
  | "coordinate-system"
  | "transform"
  | "bounds"
  | "target";

export interface CameraRestoreOutcome {
  restored: boolean;
  reason: CameraRestoreReason;
  detail: string;
}

export interface CameraPreserveRequest {
  samePlace: boolean;
  fromSceneRef: WorldSceneRef;
  toSceneRef: WorldSceneRef;
}

export interface CameraCompatibilityInput {
  samePlace: boolean;
  fromManifest: SceneSpace;
  toManifest: SceneSpace;
  fromSceneRef: WorldSceneRef;
  toSceneRef: WorldSceneRef;
  camera: CameraSnapshot;
}

const EPSILON = 1e-6;
const MIN_BOUNDS_OVERLAP = 0.5;

function fail(reason: Exclude<CameraRestoreReason, "ok">, detail: string): CameraRestoreOutcome {
  return { restored: false, reason, detail };
}

function sameNumber(left: number, right: number): boolean {
  return Math.abs(left - right) <= EPSILON;
}

function sameVec3(
  left: readonly [number, number, number],
  right: readonly [number, number, number],
): boolean {
  return (
    sameNumber(left[0], right[0]) &&
    sameNumber(left[1], right[1]) &&
    sameNumber(left[2], right[2])
  );
}

function sameCoordinateSystem(left: SceneSpace, right: SceneSpace): boolean {
  return (
    left.coordinateSystem.handedness === right.coordinateSystem.handedness &&
    left.coordinateSystem.up === right.coordinateSystem.up &&
    left.coordinateSystem.forward === right.coordinateSystem.forward &&
    left.coordinateSystem.unit === right.coordinateSystem.unit
  );
}

function sameTransform(left: WorldSceneRef, right: WorldSceneRef): boolean {
  return (
    sameVec3(left.transform.position, right.transform.position) &&
    sameNumber(left.transform.rotationYDeg, right.transform.rotationYDeg) &&
    sameNumber(left.transform.scale, right.transform.scale)
  );
}

function boundsVolume(bounds: SceneSpace["bounds"]): number {
  return (
    Math.max(0, bounds.max[0] - bounds.min[0]) *
    Math.max(0, bounds.max[1] - bounds.min[1]) *
    Math.max(0, bounds.max[2] - bounds.min[2])
  );
}

function boundsOverlapRatio(left: SceneSpace["bounds"], right: SceneSpace["bounds"]): number {
  const smaller = Math.min(boundsVolume(left), boundsVolume(right));
  if (smaller <= EPSILON) return 0;
  const overlapX = Math.max(
    0,
    Math.min(left.max[0], right.max[0]) - Math.max(left.min[0], right.min[0]),
  );
  const overlapY = Math.max(
    0,
    Math.min(left.max[1], right.max[1]) - Math.max(left.min[1], right.min[1]),
  );
  const overlapZ = Math.max(
    0,
    Math.min(left.max[2], right.max[2]) - Math.max(left.min[2], right.min[2]),
  );
  return (overlapX * overlapY * overlapZ) / smaller;
}

function withinBounds(bounds: SceneSpace["bounds"], point: readonly [number, number, number]): boolean {
  return (
    point[0] >= bounds.min[0] - EPSILON &&
    point[0] <= bounds.max[0] + EPSILON &&
    point[1] >= bounds.min[1] - EPSILON &&
    point[1] <= bounds.max[1] + EPSILON &&
    point[2] >= bounds.min[2] - EPSILON &&
    point[2] <= bounds.max[2] + EPSILON
  );
}

/**
 * Decide whether the outgoing camera can be reused for another era of the same place.
 * This is intentionally conservative: any coordinate, transform, or spatial mismatch
 * falls back to the target scene's default diorama camera.
 */
export function checkCameraCompatibility(
  input: CameraCompatibilityInput,
): CameraRestoreOutcome {
  if (!input.samePlace) {
    return fail("place", "地点不同，已回到该年代默认视角");
  }
  if (!sameCoordinateSystem(input.fromManifest, input.toManifest)) {
    return fail("coordinate-system", "两个年代坐标系不一致，已回到该年代默认视角");
  }
  if (!sameTransform(input.fromSceneRef, input.toSceneRef)) {
    return fail("transform", "两个年代场景变换不一致，已回到该年代默认视角");
  }
  if (
    boundsOverlapRatio(input.fromManifest.bounds, input.toManifest.bounds) <
    MIN_BOUNDS_OVERLAP
  ) {
    return fail("bounds", "两个年代空间范围差异过大，已回到该年代默认视角");
  }

  // A diorama camera usually sits outside the room bounds, so only its target must
  // fall inside the scanned space. A first-person camera must be inside it.
  const anchor =
    input.camera.mode === "diorama"
      ? input.camera.diorama.target
      : input.camera.firstPerson.position;
  if (!withinBounds(input.toManifest.bounds, anchor)) {
    return fail("target", "原机位不在目标年代空间范围内，已回到该年代默认视角");
  }

  return { restored: true, reason: "ok", detail: "已保留切换前机位" };
}
