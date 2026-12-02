import {
  buildMworld,
  parseMworld,
  type MworldMedia,
} from "../storage/mworld";
import {
  sha256Hex,
  type MediaStore,
} from "../storage/opfs";
import type { ProjectStore } from "../storage/idb";
import type { ProjectState } from "../editor/types";
import type { WorldManifest } from "./types";

export interface WorldArchiveDeps {
  world: WorldManifest;
  projectStore: ProjectStore;
  mediaStore: MediaStore | null;
}

export interface WorldArchiveStats {
  projects: number;
  objects: number;
  memories: number;
  media: number;
  projectKeys: string[];
}

export class WorldArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorldArchiveError";
  }
}

function projectKeys(world: WorldManifest): string[] {
  return world.places.flatMap((place) => place.scenes.map((scene) => scene.projectKey));
}

function mediaRefs(project: ProjectState): string[] {
  const refs = new Set<string>();
  for (const memory of project.memories) {
    for (const media of memory.media ?? []) refs.add(media.sha256);
  }
  return [...refs];
}

/** Read every project/media in the loaded world and build a `.mworld` zip. */
export async function exportWorldArchive(deps: WorldArchiveDeps): Promise<Uint8Array> {
  const projects: { projectKey: string; project: ProjectState }[] = [];
  const mediaBySha = new Map<string, MworldMedia>();

  for (const projectKey of projectKeys(deps.world)) {
    const project = await deps.projectStore.load(projectKey);
    if (!project) continue;
    if (project.sceneId !== sceneIdFor(deps.world, projectKey)) {
      throw new WorldArchiveError(
        `项目 ${projectKey} 的 sceneId 与世界清单不一致`,
      );
    }
    projects.push({ projectKey, project });

    for (const sha256 of mediaRefs(project)) {
      if (mediaBySha.has(sha256)) continue;
      if (!deps.mediaStore) throw new WorldArchiveError("当前浏览器无法读取媒体归档");
      const metadata = await deps.mediaStore.metadata(sha256);
      const blob = await deps.mediaStore.get(sha256);
      if (!metadata || !blob) throw new WorldArchiveError(`媒体 ${sha256} 缺失，无法导出`);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const actualSha = await sha256Hex(bytes);
      if (actualSha !== sha256) {
        throw new WorldArchiveError(`媒体 ${sha256} 校验失败`);
      }
      mediaBySha.set(sha256, {
        sha256,
        mime: metadata.mime,
        name: metadata.name,
        bytes,
      });
    }
  }

  return buildMworld(deps.world, projects, [...mediaBySha.values()]);
}

/** Parse an archive and overwrite same-projectKey records, keeping unrelated projects. */
export async function importWorldArchive(
  data: Uint8Array,
  deps: WorldArchiveDeps,
): Promise<WorldArchiveStats> {
  const archive = await parseMworld(data);
  if (archive.world.worldId !== deps.world.worldId) {
    throw new WorldArchiveError(
      `归档世界 ${archive.world.worldId} 与当前世界 ${deps.world.worldId} 不一致`,
    );
  }

  if (archive.media.length > 0) {
    if (!deps.mediaStore) throw new WorldArchiveError("当前浏览器无法写入媒体归档");
    for (const media of archive.media) {
      await deps.mediaStore.put(media.bytes, media.mime, media.name);
    }
  }

  const importedProjects: ProjectState[] = [];
  for (const entry of archive.projects) {
    await deps.projectStore.save(entry.projectKey, entry.project);
    importedProjects.push(entry.project);
  }

  return {
    projects: importedProjects.length,
    objects: importedProjects.reduce((sum, project) => sum + project.objects.length, 0),
    memories: importedProjects.reduce((sum, project) => sum + project.memories.length, 0),
    media: archive.media.length,
    projectKeys: archive.projects.map((entry) => entry.projectKey),
  };
}

/** Test / recovery helper: remove all project + media records owned by this world. */
export async function clearWorldArchiveData(deps: WorldArchiveDeps): Promise<void> {
  const allMedia = new Set<string>();
  for (const projectKey of projectKeys(deps.world)) {
    const project = await deps.projectStore.load(projectKey);
    if (project) {
      for (const sha of mediaRefs(project)) allMedia.add(sha);
    }
    await deps.projectStore.remove(projectKey);
  }
  if (deps.mediaStore) {
    for (const sha of allMedia) await deps.mediaStore.remove(sha);
  }
}

function sceneIdFor(world: WorldManifest, projectKey: string): string {
  const scene = world.places
    .flatMap((place) => place.scenes)
    .find((entry) => entry.projectKey === projectKey);
  if (!scene) throw new WorldArchiveError(`世界清单缺少 ${projectKey}`);
  return scene.sceneId;
}
