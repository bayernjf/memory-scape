import { unzip } from "fflate";

export type Vec3 = readonly [number, number, number];

export type CutawayMode = "baked" | "clip";

export interface CutawayBox {
  name: string;
  position: Vec3;
  halfExtents: Vec3;
}

export interface DioramaCamera {
  position: Vec3;
  target: Vec3;
  up: Vec3;
  fov: number;
}

export interface FirstPersonSpawn {
  id: string;
  label: string;
  position: Vec3;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  eyeHeight: number;
}

export interface SceneManifest {
  schemaVersion: string;
  sceneId: string;
  title: string;
  coordinateSystem: {
    handedness: "right";
    up: "Y" | "-Y";
    forward: "+Z" | "-Z";
    unit: "meter";
  };
  bounds: {
    min: Vec3;
    max: Vec3;
  };
  splats: {
    default: string;
    lod: Array<{ maxDistance: number; asset: string }>;
    diorama?: string;
  };
  diorama: {
    cutaway: {
      mode: CutawayMode;
      boxes: CutawayBox[];
    };
    base: {
      enabled: boolean;
      padding: number;
    };
    camera: DioramaCamera;
    post: {
      tiltShift: boolean;
      dof: boolean;
    };
  };
  firstPerson: {
    spawns: FirstPersonSpawn[];
  };
  provenance: {
    source: string;
    dataset?: string;
    sourceUrl?: string;
    license?: string;
    note?: string;
  };
}

export class SceneLoadError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(issues.length > 0 ? `${message}: ${issues.join("; ")}` : message);
    this.name = "SceneLoadError";
    this.issues = issues;
  }
}

export class LoadedScene {
  readonly manifest: SceneManifest;
  readonly sourceLabel: string;
  private readonly objectUrls: string[];
  private readonly zipAssets: Map<string, string> | null;
  private readonly directoryUrl: URL | null;

  constructor(
    manifest: SceneManifest,
    sourceLabel: string,
    options: {
      objectUrls?: string[];
      zipAssets?: Map<string, string>;
      directoryUrl?: URL;
    } = {},
  ) {
    this.manifest = manifest;
    this.sourceLabel = sourceLabel;
    this.objectUrls = options.objectUrls ?? [];
    this.zipAssets = options.zipAssets ?? null;
    this.directoryUrl = options.directoryUrl ?? null;
  }

  assetUrl(path: string): string {
    assertRelativeAssetPath(path);
    const zipUrl = this.zipAssets?.get(path);
    if (zipUrl) return zipUrl;
    if (this.directoryUrl) return new URL(path, this.directoryUrl).href;
    throw new SceneLoadError(`Asset not found in scene bundle: ${path}`);
  }

  dispose(): void {
    for (const url of this.objectUrls) URL.revokeObjectURL(url);
    this.objectUrls.length = 0;
    this.zipAssets?.clear();
  }
}

function assertRelativeAssetPath(path: string): void {
  if (path.length === 0 || path.startsWith("/") || path.includes("..") || path.includes("\\")) {
    throw new SceneLoadError(`Invalid asset path: ${path}`);
  }
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new SceneLoadError(`${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown, path: string, fallback?: string): string {
  if (typeof value === "string" && value.length > 0) return value;
  if (fallback !== undefined) return fallback;
  throw new SceneLoadError(`${path} must be a non-empty string`);
}

function asNumber(value: unknown, path: string, fallback?: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (fallback !== undefined) return fallback;
  throw new SceneLoadError(`${path} must be a finite number`);
}

function asBoolean(value: unknown, path: string, fallback?: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (fallback !== undefined) return fallback;
  throw new SceneLoadError(`${path} must be a boolean`);
}

function asVec3(value: unknown, path: string, fallback?: Vec3): Vec3 {
  if (Array.isArray(value) && value.length === 3) {
    const values = value.map((entry, index) => asNumber(entry, `${path}[${index}]`));
    return [values[0] ?? 0, values[1] ?? 0, values[2] ?? 0];
  }
  if (fallback) return fallback;
  throw new SceneLoadError(`${path} must be a 3-number array`);
}

function asArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new SceneLoadError(`${path} must be an array`);
  return value;
}

function parseCamera(value: unknown, bounds: SceneManifest["bounds"]): DioramaCamera {
  const center: Vec3 = [
    ((bounds.min[0] ?? 0) + (bounds.max[0] ?? 0)) / 2,
    ((bounds.min[1] ?? 0) + (bounds.max[1] ?? 0)) / 2,
    ((bounds.min[2] ?? 0) + (bounds.max[2] ?? 0)) / 2,
  ];
  const defaults: DioramaCamera = {
    position: [center[0], center[1] + 12, center[2] + 0.01],
    target: center,
    up: [0, 0, -1],
    fov: 60,
  };
  if (value === undefined) return defaults;
  const record = asRecord(value, "diorama.camera");
  return {
    position: asVec3(record.position, "diorama.camera.position", defaults.position),
    target: asVec3(record.target, "diorama.camera.target", defaults.target),
    up: asVec3(record.up, "diorama.camera.up", defaults.up),
    fov: asNumber(record.fov, "diorama.camera.fov", defaults.fov),
  };
}

function parseCutaway(value: unknown): SceneManifest["diorama"]["cutaway"] {
  if (value === undefined) return { mode: "clip", boxes: [] };
  const record = asRecord(value, "diorama.cutaway");
  const mode = asString(record.mode, "diorama.cutaway.mode", "clip");
  if (mode !== "baked" && mode !== "clip") {
    throw new SceneLoadError(`diorama.cutaway.mode must be baked or clip, got ${mode}`);
  }
  const boxes = asArray(record.boxes ?? [], "diorama.cutaway.boxes").map((entry, index) => {
    const box = asRecord(entry, `diorama.cutaway.boxes[${index}]`);
    return {
      name: asString(box.name, `diorama.cutaway.boxes[${index}].name`, `box-${index}`),
      position: asVec3(box.position, `diorama.cutaway.boxes[${index}].position`),
      halfExtents: asVec3(box.halfExtents, `diorama.cutaway.boxes[${index}].halfExtents`),
    };
  });
  return { mode, boxes };
}

function parseSpawns(value: unknown): FirstPersonSpawn[] {
  const entries = asArray(value, "firstPerson.spawns");
  if (entries.length === 0) throw new SceneLoadError("firstPerson.spawns must not be empty");
  return entries.map((entry, index) => {
    const record = asRecord(entry, `firstPerson.spawns[${index}]`);
    return {
      id: asString(record.id, `firstPerson.spawns[${index}].id`, `spawn-${index}`),
      label: asString(record.label, `firstPerson.spawns[${index}].label`, `落点 ${index + 1}`),
      position: asVec3(record.position, `firstPerson.spawns[${index}].position`),
      yawDeg: asNumber(record.yawDeg, `firstPerson.spawns[${index}].yawDeg`, 180),
      pitchDeg: asNumber(record.pitchDeg, `firstPerson.spawns[${index}].pitchDeg`, 0),
      rollDeg: asNumber(record.rollDeg, `firstPerson.spawns[${index}].rollDeg`, 0),
      eyeHeight: asNumber(
        record.eyeHeight,
        `firstPerson.spawns[${index}].eyeHeight`,
        (asVec3(record.position, `firstPerson.spawns[${index}].position`)[1] ?? 0),
      ),
    };
  });
}

export function parseSceneManifest(input: unknown): SceneManifest {
  const root = asRecord(input, "scene.json");
  const schemaVersion = asString(root.schemaVersion, "schemaVersion", "0.1.0");
  if (!schemaVersion.startsWith("0.1")) {
    throw new SceneLoadError(`Unsupported scene schemaVersion: ${schemaVersion}`);
  }

  const boundsRecord = asRecord(root.bounds, "bounds");
  const bounds = {
    min: asVec3(boundsRecord.min, "bounds.min"),
    max: asVec3(boundsRecord.max, "bounds.max"),
  };
  if (bounds.min.some((value, index) => value >= (bounds.max[index] ?? value))) {
    throw new SceneLoadError("bounds.min must be smaller than bounds.max on every axis");
  }

  const coordinate = asRecord(root.coordinateSystem ?? {}, "coordinateSystem");
  const up = asString(coordinate.up, "coordinateSystem.up", "Y");
  if (up !== "Y" && up !== "-Y") throw new SceneLoadError("coordinateSystem.up must be Y or -Y");
  const forward = asString(coordinate.forward, "coordinateSystem.forward", "-Z");
  if (forward !== "+Z" && forward !== "-Z") {
    throw new SceneLoadError("coordinateSystem.forward must be +Z or -Z");
  }

  const splatsRecord = asRecord(root.splats, "splats");
  const defaultAsset = asString(splatsRecord.default, "splats.default");
  assertRelativeAssetPath(defaultAsset);
  const lod = asArray(splatsRecord.lod ?? [], "splats.lod").map((entry, index) => {
    const record = asRecord(entry, `splats.lod[${index}]`);
    return {
      maxDistance: asNumber(record.maxDistance, `splats.lod[${index}].maxDistance`),
      asset: asString(record.asset, `splats.lod[${index}].asset`),
    };
  });
  for (const entry of lod) assertRelativeAssetPath(entry.asset);

  const dioramaRecord = asRecord(root.diorama ?? {}, "diorama");
  const baseRecord = asRecord(dioramaRecord.base ?? {}, "diorama.base");
  const postRecord = asRecord(dioramaRecord.post ?? {}, "diorama.post");
  const firstPersonRecord = asRecord(root.firstPerson, "firstPerson");

  const provenanceRecord = asRecord(root.provenance ?? {}, "provenance");

  const manifest: SceneManifest = {
    schemaVersion,
    sceneId: asString(root.sceneId, "sceneId"),
    title: asString(root.title, "title", "未命名场景"),
    coordinateSystem: {
      handedness: "right",
      up,
      forward,
      unit: "meter",
    },
    bounds,
    splats: {
      default: defaultAsset,
      lod,
    },
    diorama: {
      cutaway: parseCutaway(dioramaRecord.cutaway),
      base: {
        enabled: asBoolean(baseRecord.enabled, "diorama.base.enabled", true),
        padding: asNumber(baseRecord.padding, "diorama.base.padding", 0.4),
      },
      camera: parseCamera(dioramaRecord.camera, bounds),
      post: {
        tiltShift: asBoolean(postRecord.tiltShift, "diorama.post.tiltShift", false),
        dof: asBoolean(postRecord.dof, "diorama.post.dof", false),
      },
    },
    firstPerson: {
      spawns: parseSpawns(firstPersonRecord.spawns),
    },
    provenance: {
      source: asString(provenanceRecord.source, "provenance.source", "unknown"),
    },
  };

  const dioramaAsset = splatsRecord.diorama;
  if (typeof dioramaAsset === "string" && dioramaAsset.length > 0) {
    assertRelativeAssetPath(dioramaAsset);
    manifest.splats.diorama = dioramaAsset;
  }
  const dataset = provenanceRecord.dataset;
  if (typeof dataset === "string") manifest.provenance.dataset = dataset;
  const sourceUrl = provenanceRecord.sourceUrl;
  if (typeof sourceUrl === "string") manifest.provenance.sourceUrl = sourceUrl;
  const license = provenanceRecord.license;
  if (typeof license === "string") manifest.provenance.license = license;
  const note = provenanceRecord.note;
  if (typeof note === "string") manifest.provenance.note = note;

  return manifest;
}

function mimeForPath(path: string): string {
  if (path.endsWith(".json")) return "application/json";
  if (path.endsWith(".png")) return "image/png";
  if (path.endsWith(".webp")) return "image/webp";
  if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
  if (path.endsWith(".glb")) return "model/gltf-binary";
  return "application/octet-stream";
}

function unzipAsync(data: Uint8Array): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) => {
    unzip(data, (error, files) => {
      if (error) reject(new SceneLoadError(`Unable to unzip .mscene: ${error.message}`));
      else resolve(files as Record<string, Uint8Array>);
    });
  });
}

export async function loadSceneFromZipData(
  data: Uint8Array,
  sourceLabel: string,
): Promise<LoadedScene> {
  const files = await unzipAsync(data);
  const names = Object.keys(files).filter((name) => !name.startsWith("__MACOSX/"));
  const sceneKey =
    names.find((name) => name === "scene.json") ??
    names.find((name) => name.endsWith("/scene.json"));
  if (!sceneKey) throw new SceneLoadError("scene.json not found at the root of the .mscene");

  const prefix = sceneKey.slice(0, -"scene.json".length);
  const sceneBytes = files[sceneKey];
  if (!sceneBytes) throw new SceneLoadError("scene.json is empty");

  const manifest = parseSceneManifest(JSON.parse(new TextDecoder().decode(sceneBytes)) as unknown);
  const zipAssets = new Map<string, string>();
  const objectUrls: string[] = [];

  for (const name of names) {
    if (name === sceneKey || name.endsWith("/")) continue;
    if (!name.startsWith(prefix)) continue;
    const relative = name.slice(prefix.length);
    assertRelativeAssetPath(relative);
    const bytes = files[name];
    if (!bytes) continue;
    const blob = new Blob([bytes as unknown as BlobPart], { type: mimeForPath(relative) });
    const url = URL.createObjectURL(blob);
    zipAssets.set(relative, url);
    objectUrls.push(url);
  }

  if (!zipAssets.has(manifest.splats.default)) {
    throw new SceneLoadError(`Scene bundle is missing ${manifest.splats.default}`);
  }

  return new LoadedScene(manifest, sourceLabel, { objectUrls, zipAssets });
}

export async function loadSceneFromUrl(url: string): Promise<LoadedScene> {
  const isZip = /\.(mscene|zip)(?:[?#].*)?$/.test(url);
  if (isZip) {
    const response = await fetch(url);
    if (!response.ok) throw new SceneLoadError(`Unable to fetch ${url}: HTTP ${response.status}`);
    const data = new Uint8Array(await response.arrayBuffer());
    const absolute = new URL(url, window.location.href);
    return loadSceneFromZipData(data, absolute.pathname.split("/").pop() ?? ".mscene");
  }

  const absolute = new URL(url, window.location.href);
  const manifestUrl = absolute.href.endsWith(".json")
    ? absolute.href
    : new URL("scene.json", absolute.href.endsWith("/") ? absolute.href : `${absolute.href}/`).href;
  const response = await fetch(manifestUrl);
  if (!response.ok) {
    throw new SceneLoadError(
      `Unable to fetch ${manifestUrl}: HTTP ${response.status}. Run npm run scene:fetch first.`,
    );
  }
  const manifest = parseSceneManifest((await response.json()) as unknown);
  const directoryUrl = new URL(".", manifestUrl);
  const defaultAssetUrl = new URL(manifest.splats.default, directoryUrl).href;
  const probe = await fetch(defaultAssetUrl, { method: "HEAD" });
  if (!probe.ok) {
    throw new SceneLoadError(
      `Scene asset ${manifest.splats.default} is missing. Run npm run scene:fetch first.`,
    );
  }
  return new LoadedScene(manifest, manifestUrl, { directoryUrl });
}

export async function loadSceneFromFile(file: File): Promise<LoadedScene> {
  if (!/\.(mscene|zip)$/i.test(file.name)) {
    throw new SceneLoadError("请选择 .mscene 或 .zip 场景包");
  }
  const data = new Uint8Array(await file.arrayBuffer());
  return loadSceneFromZipData(data, file.name);
}
