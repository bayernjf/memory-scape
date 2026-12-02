import {
  IDENTITY_WORLD_TRANSFORM,
  WORLD_LABEL_KINDS,
  type LoadedWorld,
  type WorldLabel,
  type WorldLabelKind,
  type WorldManifest,
  type WorldMap,
  type WorldPlace,
  type WorldPoint,
  type WorldSceneRef,
  type WorldSceneTransform,
  type WorldStreet,
} from "./types";

export class WorldParseError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(issues.length > 0 ? `${message}: ${issues.join("; ")}` : message);
    this.name = "WorldParseError";
    this.issues = issues;
  }
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new WorldParseError(`${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function asArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new WorldParseError(`${path} must be an array`);
  return value;
}

function asString(value: unknown, path: string, fallback?: string): string {
  if (typeof value === "string" && value.trim().length > 0) return value.trim();
  if (fallback !== undefined) return fallback;
  throw new WorldParseError(`${path} must be a non-empty string`);
}

function asNumber(value: unknown, path: string, fallback?: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (fallback !== undefined) return fallback;
  throw new WorldParseError(`${path} must be a finite number`);
}

function asRange(value: unknown, path: string, min: number, max: number, fallback?: number): number {
  const number = asNumber(value, path, fallback);
  if (number < min || number > max) {
    throw new WorldParseError(`${path} must be between ${min} and ${max}`);
  }
  return number;
}

function asVec3(value: unknown, path: string, fallback: readonly [number, number, number]): readonly [number, number, number] {
  if (Array.isArray(value) && value.length === 3) {
    return [
      asNumber(value[0], `${path}[0]`),
      asNumber(value[1], `${path}[1]`),
      asNumber(value[2], `${path}[2]`),
    ];
  }
  if (fallback) return [...fallback];
  throw new WorldParseError(`${path} must be a 3-number array`);
}

function parsePoint(value: unknown, path: string): WorldPoint {
  const record = asRecord(value, path);
  return {
    x: asRange(record.x, `${path}.x`, 0, 1),
    y: asRange(record.y, `${path}.y`, 0, 1),
  };
}

function parseStreet(value: unknown, index: number): WorldStreet {
  const path = `map.streets[${index}]`;
  const record = asRecord(value, path);
  const points = asArray(record.points, `${path}.points`).map((point, pointIndex) =>
    parsePoint(point, `${path}.points[${pointIndex}]`),
  );
  if (points.length < 2) throw new WorldParseError(`${path}.points must contain at least 2 points`);
  return {
    id: asString(record.id, `${path}.id`),
    name: asString(record.name, `${path}.name`, `街道 ${index + 1}`),
    width: asRange(record.width, `${path}.width`, 0.001, 0.5, 0.04),
    points,
  };
}

function parseLabel(value: unknown, index: number): WorldLabel {
  const path = `map.labels[${index}]`;
  const record = asRecord(value, path);
  const kind = asString(record.kind, `${path}.kind`, "landmark") as WorldLabelKind;
  if (!WORLD_LABEL_KINDS.includes(kind)) {
    throw new WorldParseError(`${path}.kind must be one of ${WORLD_LABEL_KINDS.join(", ")}`);
  }
  return {
    id: asString(record.id, `${path}.id`),
    text: asString(record.text, `${path}.text`),
    position: parsePoint(record.position, `${path}.position`),
    kind,
  };
}

function parseMap(value: unknown): WorldMap {
  const record = asRecord(value ?? {}, "map");
  return {
    aspect: asRange(record.aspect, "map.aspect", 0.2, 5, 1.4),
    background: asString(record.background, "map.background", "#0a1118"),
    streets: asArray(record.streets ?? [], "map.streets").map(parseStreet),
    labels: asArray(record.labels ?? [], "map.labels").map(parseLabel),
  };
}

function parseTransform(value: unknown, path: string): WorldSceneTransform {
  if (value === undefined) {
    return {
      position: [...IDENTITY_WORLD_TRANSFORM.position],
      rotationYDeg: IDENTITY_WORLD_TRANSFORM.rotationYDeg,
      scale: IDENTITY_WORLD_TRANSFORM.scale,
    };
  }
  const record = asRecord(value, path);
  return {
    position: asVec3(record.position, `${path}.position`, IDENTITY_WORLD_TRANSFORM.position),
    rotationYDeg: asNumber(record.rotationYDeg, `${path}.rotationYDeg`, 0),
    scale: asRange(record.scale, `${path}.scale`, 0.01, 100, 1),
  };
}

function parseScene(value: unknown, path: string): WorldSceneRef {
  const record = asRecord(value, path);
  return {
    projectKey: asString(record.projectKey, `${path}.projectKey`),
    manifestUrl: asString(record.manifestUrl, `${path}.manifestUrl`),
    sceneId: asString(record.sceneId, `${path}.sceneId`),
    title: asString(record.title, `${path}.title`),
    era: asString(record.era, `${path}.era`),
    transform: parseTransform(record.transform, `${path}.transform`),
  };
}

function parsePlace(value: unknown, index: number): WorldPlace {
  const path = `places[${index}]`;
  const record = asRecord(value, path);
  const scenes = asArray(record.scenes, `${path}.scenes`).map((scene, sceneIndex) =>
    parseScene(scene, `${path}.scenes[${sceneIndex}]`),
  );
  if (scenes.length === 0) throw new WorldParseError(`${path}.scenes must not be empty`);
  const eras = new Set<string>();
  for (const scene of scenes) {
    if (eras.has(scene.era)) {
      throw new WorldParseError(`${path}.scenes contains duplicate era ${scene.era}`);
    }
    eras.add(scene.era);
  }

  let geo: WorldPlace["geo"];
  if (record.geo !== undefined) {
    const geoRecord = asRecord(record.geo, `${path}.geo`);
    geo = {
      lat: asRange(geoRecord.lat, `${path}.geo.lat`, -90, 90),
      lng: asRange(geoRecord.lng, `${path}.geo.lng`, -180, 180),
    };
  }

  return {
    id: asString(record.id, `${path}.id`),
    label: asString(record.label, `${path}.label`),
    anchor: parsePoint(record.anchor, `${path}.anchor`),
    ...(geo === undefined ? {} : { geo }),
    scenes,
  };
}

export function parseWorldManifest(input: unknown): WorldManifest {
  const root = asRecord(input, "world");
  const schemaVersion = asString(root.schemaVersion, "schemaVersion");
  if (!schemaVersion.startsWith("0.1")) {
    throw new WorldParseError(`Unsupported world schemaVersion: ${schemaVersion}`);
  }

  const places = asArray(root.places, "places").map(parsePlace);
  if (places.length === 0) throw new WorldParseError("places must not be empty");

  const placeIds = new Set<string>();
  const projectKeys = new Set<string>();
  for (const place of places) {
    if (placeIds.has(place.id)) throw new WorldParseError(`places contains duplicate id ${place.id}`);
    placeIds.add(place.id);
    for (const scene of place.scenes) {
      if (projectKeys.has(scene.projectKey)) {
        throw new WorldParseError(`scenes contains duplicate projectKey ${scene.projectKey}`);
      }
      projectKeys.add(scene.projectKey);
    }
  }

  const defaultPlaceId = root.defaultPlaceId === undefined
    ? undefined
    : asString(root.defaultPlaceId, "defaultPlaceId");
  if (defaultPlaceId !== undefined && !placeIds.has(defaultPlaceId)) {
    throw new WorldParseError(`defaultPlaceId ${defaultPlaceId} does not exist`);
  }

  return {
    schemaVersion,
    worldId: asString(root.worldId, "worldId"),
    title: asString(root.title, "title", "未命名世界"),
    map: parseMap(root.map),
    places,
    ...(defaultPlaceId === undefined ? {} : { defaultPlaceId }),
  };
}

export function findWorldPlace(world: WorldManifest, placeId: string): WorldPlace | null {
  return world.places.find((place) => place.id === placeId) ?? null;
}

export function defaultWorldPlace(world: WorldManifest): WorldPlace {
  const place = world.defaultPlaceId ? findWorldPlace(world, world.defaultPlaceId) : null;
  return place ?? world.places[0] as WorldPlace;
}

export function findWorldScene(
  world: WorldManifest,
  placeId: string,
  era: string,
): WorldSceneRef | null {
  return findWorldPlace(world, placeId)?.scenes.find((scene) => scene.era === era) ?? null;
}

export function findWorldSceneByProjectKey(
  world: WorldManifest,
  projectKey: string,
): { place: WorldPlace; scene: WorldSceneRef } | null {
  for (const place of world.places) {
    const scene = place.scenes.find((entry) => entry.projectKey === projectKey);
    if (scene) return { place, scene };
  }
  return null;
}

/** Resolve a scene manifest URL relative to the loaded world.json. */
export function worldSceneUrl(worldSourceUrl: string, scene: WorldSceneRef): string {
  try {
    return new URL(scene.manifestUrl, worldSourceUrl).href;
  } catch (error) {
    throw new WorldParseError(`Invalid manifestUrl for ${scene.projectKey}: ${asError(error).message}`);
  }
}

export async function loadWorldFromUrl(url: string): Promise<LoadedWorld> {
  const absolute = new URL(url, window.location.href).href;
  const response = await fetch(absolute);
  if (!response.ok) {
    throw new WorldParseError(`Unable to fetch ${absolute}: HTTP ${response.status}`);
  }
  let input: unknown;
  try {
    input = await response.json();
  } catch (error) {
    throw new WorldParseError(`Invalid JSON in ${absolute}: ${asError(error).message}`);
  }
  return { manifest: parseWorldManifest(input), sourceUrl: absolute };
}
