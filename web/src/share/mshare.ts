import { unzipSync, zipSync, type Zippable } from "fflate";
import {
  parseMworld,
  type MworldMedia,
  type MworldProject,
} from "../storage/mworld";
import { sha256Hex } from "../storage/opfs";
import { parseWorldManifest } from "../world/model";
import type { WorldManifest, WorldSceneRef } from "../world/types";

export const MSHARE_FORMAT = "memory-scape.mshare";
export const MSHARE_SCHEMA_VERSION = "0.1.0";
export const MSHARE_MAX_FILES = 768;
export const MSHARE_MAX_UNCOMPRESSED_BYTES = 512 * 1024 * 1024;

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const SCENE_PATH_PATTERN = /^scenes\/([a-f0-9]{64})\.mscene$/;

export interface MshareSceneInput {
  /** The world scene `manifestUrl` used as the stable source key. */
  source: string;
  sceneId: string;
  bytes: Uint8Array;
}

export interface MshareSceneRecord {
  source: string;
  path: string;
  sceneId: string;
  sha256: string;
}

export interface MshareMeta {
  format: typeof MSHARE_FORMAT;
  schemaVersion: string;
  shareId: string;
  title: string;
  exportedAt: string;
  worldId: string;
  projectCount: number;
  mediaCount: number;
  sceneCount: number;
  readOnly: true;
}

export interface MshareArchive {
  meta: MshareMeta;
  world: WorldManifest;
  projects: MworldProject[];
  media: MworldMedia[];
  /** Internal archive path (`scenes/<sha>.mscene`) -> scene bundle bytes. */
  scenes: Map<string, Uint8Array>;
  sceneRecords: MshareSceneRecord[];
}

export class MshareParseError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(issues.length > 0 ? `${message}: ${issues.join("; ")}` : message);
    this.name = "MshareParseError";
    this.issues = issues;
  }
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new MshareParseError(`${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown, path: string): string {
  if (typeof value === "string" && value.trim().length > 0) return value.trim();
  throw new MshareParseError(`${path} must be a non-empty string`);
}

function asNumber(value: unknown, path: string): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
  throw new MshareParseError(`${path} must be a non-negative finite number`);
}

function parseJson(files: Record<string, Uint8Array>, path: string): unknown {
  const bytes = files[path];
  if (!bytes) throw new MshareParseError(`${path} is missing`);
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new MshareParseError(`${path} is not valid JSON`);
  }
}

function jsonBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);
}

function shareId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `share-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function cloneWorld(world: WorldManifest): WorldManifest {
  return JSON.parse(JSON.stringify(world)) as WorldManifest;
}

function sceneRefs(world: WorldManifest): WorldSceneRef[] {
  return world.places.flatMap((place) => place.scenes);
}

/**
 * Rewrite each scene ref to the internal `.mscene` path while keeping the
 * rest of the world manifest unchanged. The returned manifest is safe to
 * render without any original server paths.
 */
function rewriteWorld(world: WorldManifest, sourcePaths: Map<string, string>): WorldManifest {
  const next = cloneWorld(world);
  for (const ref of sceneRefs(next)) {
    const path = sourcePaths.get(ref.manifestUrl);
    if (path === undefined) {
      throw new MshareParseError(`scene source ${ref.manifestUrl} is missing from the share package`);
    }
    ref.manifestUrl = path;
  }
  return next;
}

function assertScenePath(path: string): string {
  if (!SCENE_PATH_PATTERN.test(path) || path.includes("..")) {
    throw new MshareParseError(`scene path is not archive-safe: ${path}`);
  }
  return path;
}

function compareWorldRefs(base: WorldManifest, shared: WorldManifest): void {
  if (base.worldId !== shared.worldId) {
    throw new MshareParseError(`worldId ${shared.worldId} does not match ${base.worldId}`);
  }
  const baseRefs = new Map(sceneRefs(base).map((ref) => [ref.projectKey, ref]));
  if (baseRefs.size !== sceneRefs(shared).length) {
    throw new MshareParseError("world.json has a different scene ref count");
  }
  for (const ref of sceneRefs(shared)) {
    const expected = baseRefs.get(ref.projectKey);
    if (expected === undefined) {
      throw new MshareParseError(`world.json contains an unknown scene ref ${ref.projectKey}`);
    }
    if (expected.sceneId !== ref.sceneId) {
      throw new MshareParseError(
        `world.json scene ${ref.projectKey} changed sceneId from ${expected.sceneId} to ${ref.sceneId}`,
      );
    }
    if (expected.era !== ref.era || expected.title !== ref.title) {
      throw new MshareParseError(`world.json scene ${ref.projectKey} changed era/title`);
    }
  }
}

/**
 * Build a self-contained read-only `.mshare` package.
 *
 * The package embeds a standard `.mworld` archive (world, projects and media)
 * plus one zipped scene bundle per distinct scene source. The rewritten
 * `world.json` points only at internal `scenes/<sha>.mscene` paths, so a
 * viewer never needs the original scene server.
 */
export async function buildMshare(input: {
  mworld: Uint8Array;
  scenes: readonly MshareSceneInput[];
  exportedAt?: string;
}): Promise<Uint8Array> {
  const archive = await parseMworld(input.mworld);
  const sources = new Map<string, MshareSceneInput>();
  for (const scene of input.scenes) {
    if (!scene.source || !scene.sceneId) {
      throw new MshareParseError("scene source and sceneId are required");
    }
    const existing = sources.get(scene.source);
    if (existing !== undefined) {
      if (existing.sceneId !== scene.sceneId) {
        throw new MshareParseError(`scene source ${scene.source} has conflicting sceneId values`);
      }
      continue;
    }
    sources.set(scene.source, scene);
  }

  const byHash = new Map<string, MshareSceneRecord>();
  for (const scene of sources.values()) {
    const sha256 = await sha256Hex(scene.bytes);
    const path = `scenes/${sha256}.mscene`;
    if (byHash.has(sha256)) continue;
    byHash.set(sha256, {
      source: scene.source,
      path,
      sceneId: scene.sceneId,
      sha256,
    });
  }

  const sourcePaths = new Map<string, string>();
  const records: MshareSceneRecord[] = [];
  for (const ref of sceneRefs(archive.world)) {
    const scene = sources.get(ref.manifestUrl);
    if (scene === undefined) {
      throw new MshareParseError(`world scene ${ref.projectKey} has no scene bundle`);
    }
    const sha256 = await sha256Hex(scene.bytes);
    const record = byHash.get(sha256);
    if (record === undefined) {
      throw new MshareParseError(`scene bundle for ${ref.projectKey} was not registered`);
    }
    sourcePaths.set(ref.manifestUrl, record.path);
    if (record.sceneId !== ref.sceneId) {
      throw new MshareParseError(
        `scene ${ref.projectKey} expects ${ref.sceneId}, bundle is ${record.sceneId}`,
      );
    }
    if (!records.some((entry) => entry.path === record.path)) records.push(record);
  }

  const sharedWorld = rewriteWorld(archive.world, sourcePaths);
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const meta: MshareMeta = {
    format: MSHARE_FORMAT,
    schemaVersion: MSHARE_SCHEMA_VERSION,
    shareId: shareId(),
    title: archive.world.title,
    exportedAt,
    worldId: archive.world.worldId,
    projectCount: archive.projects.length,
    mediaCount: archive.media.length,
    sceneCount: records.length,
    readOnly: true,
  };

  const files: Zippable = {
    "share.json": jsonBytes(meta),
    "world.json": jsonBytes(sharedWorld),
    "world.mworld": [input.mworld, { level: 0 }],
    "scenes.json": jsonBytes(records),
  };
  for (const record of records) {
    const scene = sources.get(record.source);
    if (scene === undefined) throw new MshareParseError(`missing scene bytes for ${record.source}`);
    files[record.path] = [scene.bytes, { level: 0 }];
  }

  return zipSync(files, { level: 6 });
}

/**
 * Parse and validate a `.mshare` package. Scene bytes are content-addressed
 * and checked; the embedded `.mworld` is validated by the existing parser.
 */
export async function parseMshare(data: Uint8Array): Promise<MshareArchive> {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data);
  } catch (error) {
    throw new MshareParseError(`archive is not a valid zip: ${String(error)}`);
  }

  const paths = Object.keys(files);
  if (paths.length > MSHARE_MAX_FILES) {
    throw new MshareParseError(`archive has ${paths.length} files, limit ${MSHARE_MAX_FILES}`);
  }
  let uncompressedBytes = 0;
  for (const path of paths) {
    uncompressedBytes += files[path]!.byteLength;
    if (uncompressedBytes > MSHARE_MAX_UNCOMPRESSED_BYTES) {
      throw new MshareParseError(`archive exceeds ${MSHARE_MAX_UNCOMPRESSED_BYTES} uncompressed bytes`);
    }
  }

  const share = asRecord(parseJson(files, "share.json"), "share.json");
  if (asString(share.format, "share.json.format") !== MSHARE_FORMAT) {
    throw new MshareParseError(`share.json.format must be ${MSHARE_FORMAT}`);
  }
  if (asString(share.schemaVersion, "share.json.schemaVersion") !== MSHARE_SCHEMA_VERSION) {
    throw new MshareParseError(`unsupported share schemaVersion: ${asString(share.schemaVersion, "share.json.schemaVersion")}`);
  }
  const meta: MshareMeta = {
    format: MSHARE_FORMAT,
    schemaVersion: MSHARE_SCHEMA_VERSION,
    shareId: asString(share.shareId, "share.json.shareId"),
    title: asString(share.title, "share.json.title"),
    exportedAt: asString(share.exportedAt, "share.json.exportedAt"),
    worldId: asString(share.worldId, "share.json.worldId"),
    projectCount: asNumber(share.projectCount, "share.json.projectCount"),
    mediaCount: asNumber(share.mediaCount, "share.json.mediaCount"),
    sceneCount: asNumber(share.sceneCount, "share.json.sceneCount"),
    readOnly: true,
  };

  const mworldBytes = files["world.mworld"];
  if (!mworldBytes) throw new MshareParseError("world.mworld is missing");
  const archive = await parseMworld(mworldBytes);
  const world = parseWorldManifest(parseJson(files, "world.json"));
  compareWorldRefs(archive.world, world);
  if (meta.worldId !== archive.world.worldId) {
    throw new MshareParseError(`share worldId ${meta.worldId} does not match ${archive.world.worldId}`);
  }
  if (meta.projectCount !== archive.projects.length || meta.mediaCount !== archive.media.length) {
    throw new MshareParseError("share counts do not match the embedded .mworld");
  }

  const sceneRecordFile = parseJson(files, "scenes.json");
  if (!Array.isArray(sceneRecordFile)) {
    throw new MshareParseError("scenes.json must contain a scene record array");
  }
  const records: MshareSceneRecord[] = [];
  const sceneMap = new Map<string, Uint8Array>();
  const sources = new Set<string>();
  for (const [index, value] of sceneRecordFile.entries()) {
    const record = asRecord(value, `scenes.json[${index}]`);
    const source = asString(record.source, `scenes.json[${index}].source`);
    const path = assertScenePath(asString(record.path, `scenes.json[${index}].path`));
    const sceneId = asString(record.sceneId, `scenes.json[${index}].sceneId`);
    const sha256 = asString(record.sha256, `scenes.json[${index}].sha256`);
    if (!SHA256_PATTERN.test(sha256)) {
      throw new MshareParseError(`scenes.json[${index}].sha256 is invalid`);
    }
    const match = SCENE_PATH_PATTERN.exec(path);
    if (match === null || match[1] !== sha256) {
      throw new MshareParseError(`scene path ${path} does not match sha256 ${sha256}`);
    }
    if (sources.has(source)) throw new MshareParseError(`duplicate scene source: ${source}`);
    sources.add(source);
    const bytes = files[path];
    if (!bytes) throw new MshareParseError(`scene file ${path} is missing`);
    const actualSha = await sha256Hex(bytes);
    if (actualSha !== sha256) {
      throw new MshareParseError(`scene file ${path} sha256 mismatch: ${actualSha}`);
    }
    records.push({ source, path, sceneId, sha256 });
    sceneMap.set(path, bytes);
  }

  for (const ref of sceneRefs(world)) {
    const record = records.find((entry) => entry.source === ref.manifestUrl || entry.path === ref.manifestUrl);
    if (record === undefined) {
      throw new MshareParseError(`world scene ${ref.projectKey} has no scene record`);
    }
    if (record.sceneId !== ref.sceneId) {
      throw new MshareParseError(
        `world scene ${ref.projectKey} expects ${ref.sceneId}, record is ${record.sceneId}`,
      );
    }
  }

  if (meta.sceneCount !== records.length) {
    throw new MshareParseError(`share sceneCount ${meta.sceneCount} does not match ${records.length}`);
  }

  return { meta, world, projects: archive.projects, media: archive.media, scenes: sceneMap, sceneRecords: records };
}
