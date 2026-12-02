import { unzipSync, zipSync, type Zippable } from "fflate";
import {
  PROJECT_SCHEMA_VERSION,
  parseProject,
  type ProjectState,
} from "../editor/types";
import { parseWorldManifest } from "../world/model";
import type { WorldManifest } from "../world/types";
import { sha256Hex } from "./opfs";

export const MWORLD_SCHEMA_VERSION = "0.1.0";
export const MWORLD_FORMAT = "memory-scape.mworld";
export const MWORLD_MAX_FILES = 512;
export const MWORLD_MAX_UNCOMPRESSED_BYTES = 256 * 1024 * 1024;

const PROJECT_KEY_PATTERN = /^[A-Za-z0-9._:-]+$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const PROJECT_PATH_PATTERN = /^projects\/([^/]+)\/project\.json$/;

export interface MworldMeta {
  format: typeof MWORLD_FORMAT;
  schemaVersion: string;
  worldId: string;
  exportedAt: string;
  projectCount: number;
  mediaCount: number;
}

export interface MworldProject {
  projectKey: string;
  project: ProjectState;
}

export interface MworldMedia {
  sha256: string;
  mime: string;
  name: string;
  bytes: Uint8Array;
}

export interface MworldArchive {
  meta: MworldMeta;
  world: WorldManifest;
  projects: MworldProject[];
  media: MworldMedia[];
}

export interface MworldProjectFile {
  schemaVersion: string;
  projectKey: string;
  project: ProjectState;
}

export interface MworldMediaFile {
  sha256: string;
  mime: string;
  name: string;
  bytes: number;
}

export class MworldParseError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(issues.length > 0 ? `${message}: ${issues.join("; ")}` : message);
    this.name = "MworldParseError";
    this.issues = issues;
  }
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new MworldParseError(`${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown, path: string): string {
  if (typeof value === "string" && value.trim().length > 0) return value.trim();
  throw new MworldParseError(`${path} must be a non-empty string`);
}

function asNumber(value: unknown, path: string): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
  throw new MworldParseError(`${path} must be a non-negative finite number`);
}

function parseJson(files: Record<string, Uint8Array>, path: string): unknown {
  const bytes = files[path];
  if (!bytes) throw new MworldParseError(`${path} is missing`);
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new MworldParseError(`${path} is not valid JSON`);
  }
}

function jsonBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);
}

function assertProjectKey(projectKey: string): string {
  if (
    !PROJECT_KEY_PATTERN.test(projectKey) ||
    projectKey.length > 180 ||
    projectKey === "." ||
    projectKey === ".." ||
    projectKey.includes("..")
  ) {
    throw new MworldParseError(`projectKey is not archive-safe: ${projectKey}`);
  }
  return projectKey;
}

function expectedSceneId(world: WorldManifest, projectKey: string): string {
  const refs = world.places.flatMap((place) => place.scenes).filter((entry) => entry.projectKey === projectKey);
  const ref = refs[0];
  if (refs.length !== 1 || ref === undefined) {
    throw new MworldParseError(`world has ${refs.length} scene refs for ${projectKey}`);
  }
  return ref.sceneId;
}

function collectMediaRefs(project: ProjectState): string[] {
  const refs = new Set<string>();
  for (const memory of project.memories) {
    for (const media of memory.media ?? []) refs.add(media.sha256);
  }
  return [...refs];
}

function archiveMeta(world: WorldManifest, projects: MworldProject[], media: MworldMedia[], exportedAt: string): MworldMeta {
  return {
    format: MWORLD_FORMAT,
    schemaVersion: MWORLD_SCHEMA_VERSION,
    worldId: world.worldId,
    exportedAt,
    projectCount: projects.length,
    mediaCount: media.length,
  };
}

/**
 * Build a `.mworld` archive from already-loaded project state and media bytes.
 * The caller is responsible for reading IndexedDB / OPFS and verifying media sha256.
 */
export function buildMworld(
  world: WorldManifest,
  projects: MworldProject[],
  media: MworldMedia[],
  exportedAt = new Date().toISOString(),
): Uint8Array {
  const projectKeys = new Set<string>();
  const mediaBySha = new Map<string, MworldMedia>();
  const referencedMedia = new Set<string>();

  for (const entry of projects) {
    const projectKey = assertProjectKey(entry.projectKey);
    if (projectKeys.has(projectKey)) {
      throw new MworldParseError(`duplicate projectKey: ${projectKey}`);
    }
    projectKeys.add(projectKey);
    if (entry.project.sceneId !== expectedSceneId(world, projectKey)) {
      throw new MworldParseError(
        `project ${projectKey} sceneId ${entry.project.sceneId} does not match world scene`,
      );
    }
    for (const sha of collectMediaRefs(entry.project)) referencedMedia.add(sha);
  }

  for (const item of media) {
    if (!SHA256_PATTERN.test(item.sha256)) {
      throw new MworldParseError(`media sha256 is invalid: ${item.sha256}`);
    }
    if (mediaBySha.has(item.sha256)) {
      throw new MworldParseError(`duplicate media sha256: ${item.sha256}`);
    }
    mediaBySha.set(item.sha256, item);
  }

  for (const sha of referencedMedia) {
    if (!mediaBySha.has(sha)) {
      throw new MworldParseError(`media ${sha} is referenced by a project but missing from archive input`);
    }
  }

  const files: Zippable = {
    "meta.json": jsonBytes(archiveMeta(world, projects, media, exportedAt)),
    "world.json": jsonBytes(world),
  };

  for (const entry of projects) {
    const projectFile: MworldProjectFile = {
      schemaVersion: PROJECT_SCHEMA_VERSION,
      projectKey: entry.projectKey,
      project: entry.project,
    };
    files[`projects/${entry.projectKey}/project.json`] = jsonBytes(projectFile);
  }

  for (const item of media) {
    const metadata: MworldMediaFile = {
      sha256: item.sha256,
      mime: item.mime,
      name: item.name,
      bytes: item.bytes.byteLength,
    };
    files[`media/${item.sha256}`] = item.bytes;
    files[`media/${item.sha256}.json`] = jsonBytes(metadata);
  }

  return zipSync(files, { level: 6 });
}

/** Parse and verify a `.mworld` archive. Throws MworldParseError on any mismatch. */
export async function parseMworld(data: Uint8Array): Promise<MworldArchive> {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data);
  } catch (error) {
    throw new MworldParseError(`archive is not a valid zip: ${String(error)}`);
  }

  const paths = Object.keys(files);
  if (paths.length > MWORLD_MAX_FILES) {
    throw new MworldParseError(`archive has ${paths.length} files, limit ${MWORLD_MAX_FILES}`);
  }
  let uncompressedBytes = 0;
  for (const path of paths) {
    uncompressedBytes += files[path]!.byteLength;
    if (uncompressedBytes > MWORLD_MAX_UNCOMPRESSED_BYTES) {
      throw new MworldParseError(`archive exceeds ${MWORLD_MAX_UNCOMPRESSED_BYTES} uncompressed bytes`);
    }
  }

  const metaRecord = asRecord(parseJson(files, "meta.json"), "meta.json");
  if (asString(metaRecord.format, "meta.json.format") !== MWORLD_FORMAT) {
    throw new MworldParseError(`meta.json.format must be ${MWORLD_FORMAT}`);
  }
  const schemaVersion = asString(metaRecord.schemaVersion, "meta.json.schemaVersion");
  if (schemaVersion !== MWORLD_SCHEMA_VERSION) {
    throw new MworldParseError(`unsupported schemaVersion: ${schemaVersion}`);
  }
  const exportedAt = asString(metaRecord.exportedAt, "meta.json.exportedAt");
  const metaProjectCount = asNumber(metaRecord.projectCount, "meta.json.projectCount");
  const metaMediaCount = asNumber(metaRecord.mediaCount, "meta.json.mediaCount");
  asString(metaRecord.worldId, "meta.json.worldId");

  const world = parseWorldManifest(parseJson(files, "world.json"));
  if (metaRecord.worldId !== world.worldId) {
    throw new MworldParseError(`meta worldId ${String(metaRecord.worldId)} does not match world ${world.worldId}`);
  }

  const knownKeys = new Set(world.places.flatMap((place) => place.scenes).map((entry) => entry.projectKey));
  const projects: MworldProject[] = [];
  const projectKeys = new Set<string>();
  for (const path of paths) {
    const match = PROJECT_PATH_PATTERN.exec(path);
    if (!match) continue;
    const projectKey = assertProjectKey(match[1]!);
    if (!knownKeys.has(projectKey)) {
      throw new MworldParseError(`project ${projectKey} is not in the world manifest`);
    }
    if (projectKeys.has(projectKey)) {
      throw new MworldParseError(`duplicate projectKey: ${projectKey}`);
    }
    projectKeys.add(projectKey);

    const record = asRecord(parseJson(files, path), path);
    if (asString(record.projectKey, `${path}.projectKey`) !== projectKey) {
      throw new MworldParseError(`${path}.projectKey does not match its directory`);
    }
    if (asString(record.schemaVersion, `${path}.schemaVersion`) !== PROJECT_SCHEMA_VERSION) {
      throw new MworldParseError(`${path}.schemaVersion is unsupported`);
    }
    const project = parseProject(record.project);
    if (project.sceneId !== expectedSceneId(world, projectKey)) {
      throw new MworldParseError(
        `${path}.project.sceneId ${project.sceneId} does not match world scene ${expectedSceneId(world, projectKey)}`,
      );
    }
    projects.push({ projectKey, project });
  }

  const media: MworldMedia[] = [];
  const mediaShas = new Set<string>();
  for (const path of paths) {
    const match = /^media\/([a-f0-9]{64})$/.exec(path);
    if (!match) continue;
    const sha256 = match[1]!;
    if (mediaShas.has(sha256)) throw new MworldParseError(`duplicate media ${sha256}`);
    mediaShas.add(sha256);

    const metaPath = `${path}.json`;
    const mediaMeta = asRecord(parseJson(files, metaPath), metaPath);
    if (asString(mediaMeta.sha256, `${metaPath}.sha256`) !== sha256) {
      throw new MworldParseError(`${metaPath}.sha256 does not match its filename`);
    }
    const mime = asString(mediaMeta.mime, `${metaPath}.mime`);
    const name = asString(mediaMeta.name, `${metaPath}.name`);
    const expectedBytes = asNumber(mediaMeta.bytes, `${metaPath}.bytes`);
    const bytes = files[path]!;
    if (bytes.byteLength !== expectedBytes) {
      throw new MworldParseError(`${path} byte length ${bytes.byteLength} does not match ${expectedBytes}`);
    }
    const actualSha = await sha256Hex(bytes);
    if (actualSha !== sha256) {
      throw new MworldParseError(`${path} sha256 mismatch: ${actualSha}`);
    }
    media.push({ sha256, mime, name, bytes });
  }

  for (const entry of projects) {
    for (const sha of collectMediaRefs(entry.project)) {
      if (!mediaShas.has(sha)) {
        throw new MworldParseError(`project ${entry.projectKey} references missing media ${sha}`);
      }
    }
  }

  if (metaProjectCount !== projects.length) {
    throw new MworldParseError(`meta projectCount ${metaProjectCount} does not match ${projects.length}`);
  }
  if (metaMediaCount !== media.length) {
    throw new MworldParseError(`meta mediaCount ${metaMediaCount} does not match ${media.length}`);
  }

  return {
    meta: {
      format: MWORLD_FORMAT,
      schemaVersion,
      worldId: world.worldId,
      exportedAt,
      projectCount: projects.length,
      mediaCount: media.length,
    },
    world,
    projects,
    media,
  };
}
