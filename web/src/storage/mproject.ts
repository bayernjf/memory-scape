import { unzipSync, zipSync, type Zippable } from "fflate";
import { parseProject, PROJECT_SCHEMA_VERSION, type ProjectState } from "../editor/types";
import { sha256Hex } from "./opfs";

export const MPROJECT_SCHEMA_VERSION = PROJECT_SCHEMA_VERSION;
export const MPROJECT_EXTENSION = ".mproject";

const PROJECT_FILE = "project.json";
const OBJECTS_FILE = "objects.json";
const MEMORIES_FILE = "memories.json";
const PROVENANCE_FILE = "provenance.json";
const MEDIA_PREFIX = "media/";
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

export interface MprojectMedia {
  sha256: string;
  mime: string;
  name: string;
  bytes: Uint8Array;
}

export interface MprojectArchive {
  project: ProjectState;
  media: MprojectMedia[];
}

export class MprojectParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MprojectParseError";
  }
}

function asRecord(input: unknown, label: string): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new MprojectParseError(`${label} must be an object`);
  }
  return input as Record<string, unknown>;
}

function asString(input: unknown, label: string): string {
  if (typeof input !== "string" || input.trim().length === 0) {
    throw new MprojectParseError(`${label} must be a non-empty string`);
  }
  return input;
}

function readJson(files: Record<string, Uint8Array>, path: string): unknown {
  const bytes = files[path];
  if (bytes === undefined) throw new MprojectParseError(`Missing ${path}`);
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch (error) {
    throw new MprojectParseError(`${path} is not valid JSON: ${String(error)}`);
  }
}

function encodeJson(value: unknown): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);
}

function provenanceSummary(state: ProjectState): Record<string, number> {
  const summary: Record<string, number> = {};
  for (const memory of state.memories) {
    summary[memory.provenance] = (summary[memory.provenance] ?? 0) + 1;
  }
  return summary;
}

function mediaPaths(sha256: string): { data: string; meta: string } {
  return { data: `${MEDIA_PREFIX}${sha256}`, meta: `${MEDIA_PREFIX}${sha256}.json` };
}

/**
 * Build a `.mproject` zip: project metadata, objects, memories, a provenance
 * summary and content-addressed media files. The scene bundle itself is not
 * embedded; `sceneRef.sceneId` points at the `.mscene` the project belongs to.
 */
export function buildMproject(
  state: ProjectState,
  media: readonly MprojectMedia[],
  exportedAt = new Date().toISOString(),
): Uint8Array {
  const unique = new Map<string, MprojectMedia>();
  for (const asset of media) unique.set(asset.sha256, asset);

  const files: Zippable = {
    [PROJECT_FILE]: encodeJson({
      format: "memory-scape.mproject",
      schemaVersion: MPROJECT_SCHEMA_VERSION,
      projectId: state.projectId,
      name: state.name,
      sceneRef: {
        sceneId: state.sceneId,
        sceneTitle: state.sceneTitle,
      },
      createdAt: state.createdAt,
      updatedAt: state.updatedAt,
      ...(state.story === undefined ? {} : { story: state.story }),
      exportedAt,
    }),
    [OBJECTS_FILE]: encodeJson({
      schemaVersion: MPROJECT_SCHEMA_VERSION,
      objects: state.objects,
    }),
    [MEMORIES_FILE]: encodeJson({
      schemaVersion: MPROJECT_SCHEMA_VERSION,
      memories: state.memories,
    }),
    [PROVENANCE_FILE]: encodeJson({
      schemaVersion: MPROJECT_SCHEMA_VERSION,
      generatedBy: "memory-scape/m0.4",
      counts: { objects: state.objects.length, memories: state.memories.length },
      summary: provenanceSummary(state),
    }),
  };

  for (const asset of unique.values()) {
    const paths = mediaPaths(asset.sha256);
    files[paths.data] = [asset.bytes, { level: 0 }];
    files[paths.meta] = encodeJson({
      sha256: asset.sha256,
      mime: asset.mime,
      name: asset.name,
      bytes: asset.bytes.byteLength,
    });
  }

  return zipSync(files, { level: 6 });
}

/**
 * Parse and validate a `.mproject` zip. Media bytes are verified against their
 * declared sha256 before being returned, so a corrupted archive cannot be
 * imported silently.
 */
export async function parseMproject(data: Uint8Array): Promise<MprojectArchive> {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data);
  } catch (error) {
    throw new MprojectParseError(`Not a readable zip archive: ${String(error)}`);
  }

  const projectFile = asRecord(readJson(files, PROJECT_FILE), PROJECT_FILE);
  const schemaVersion = asString(projectFile.schemaVersion, "project.schemaVersion");
  if (!schemaVersion.startsWith("0.1")) {
    throw new MprojectParseError(`Unsupported project schemaVersion: ${schemaVersion}`);
  }
  const sceneRef = asRecord(projectFile.sceneRef, "project.sceneRef");
  const sceneId = asString(sceneRef.sceneId, "project.sceneRef.sceneId");
  const sceneTitle =
    typeof sceneRef.sceneTitle === "string" && sceneRef.sceneTitle.trim().length > 0
      ? sceneRef.sceneTitle
      : sceneId;

  const objectsFile = asRecord(readJson(files, OBJECTS_FILE), OBJECTS_FILE);
  const memoriesFile = asRecord(readJson(files, MEMORIES_FILE), MEMORIES_FILE);
  if (!Array.isArray(objectsFile.objects)) {
    throw new MprojectParseError("objects.json must contain an objects array");
  }
  if (!Array.isArray(memoriesFile.memories)) {
    throw new MprojectParseError("memories.json must contain a memories array");
  }

  const project = parseProject({
    schemaVersion,
    projectId: asString(projectFile.projectId, "project.projectId"),
    sceneId,
    sceneTitle,
    name: asString(projectFile.name, "project.name"),
    createdAt: asString(projectFile.createdAt, "project.createdAt"),
    updatedAt: asString(projectFile.updatedAt, "project.updatedAt"),
    objects: objectsFile.objects,
    memories: memoriesFile.memories,
    ...(projectFile.story === undefined ? {} : { story: projectFile.story }),
  });

  const media: MprojectMedia[] = [];
  const seen = new Set<string>();
  for (const [path, bytes] of Object.entries(files)) {
    if (!path.startsWith(MEDIA_PREFIX)) continue;
    const filename = path.slice(MEDIA_PREFIX.length);
    if (filename.endsWith(".json")) continue;
    if (path.includes("..") || filename.includes("/")) {
      throw new MprojectParseError(`Unsafe media path: ${path}`);
    }
    if (!SHA256_PATTERN.test(filename)) {
      throw new MprojectParseError(`Media file must be named by sha256: ${path}`);
    }
    const meta = asRecord(readJson(files, mediaPaths(filename).meta), `${path}.json`);
    const declaredSha = asString(meta.sha256, `${path}.sha256`);
    if (declaredSha !== filename) {
      throw new MprojectParseError(`Media metadata sha256 mismatch: ${path}`);
    }
    const declaredBytes = typeof meta.bytes === "number" ? meta.bytes : bytes.byteLength;
    if (declaredBytes !== bytes.byteLength) {
      throw new MprojectParseError(`Media byte length mismatch: ${path}`);
    }
    const actualSha = await sha256Hex(bytes);
    if (actualSha !== filename) {
      throw new MprojectParseError(`Media content hash mismatch: ${path}`);
    }
    seen.add(filename);
    media.push({
      sha256: filename,
      mime: typeof meta.mime === "string" ? meta.mime : "application/octet-stream",
      name: typeof meta.name === "string" ? meta.name : filename,
      bytes: new Uint8Array(bytes),
    });
  }

  for (const memory of project.memories) {
    for (const reference of memory.media) {
      if (!seen.has(reference.sha256)) {
        throw new MprojectParseError(
          `Memory ${memory.id} references missing media ${reference.sha256}`,
        );
      }
    }
  }

  return { project, media };
}
