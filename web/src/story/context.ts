import type { ProjectState } from "../editor/types";
import type { SceneManifest } from "../runtime/scene";
import type { StorySceneContext } from "./types";

/** Build the read-only snapshot a story planner is allowed to see. */
export function buildStoryContext(
  state: ProjectState,
  manifest: SceneManifest,
): StorySceneContext {
  return {
    sceneId: manifest.sceneId,
    sceneTitle: manifest.title,
    bounds: manifest.bounds,
    dioramaCamera: manifest.diorama.camera,
    spawns: manifest.firstPerson.spawns,
    objects: state.objects.map((object) => ({
      id: object.id,
      name: object.name,
      transform: { position: object.transform.position },
    })),
    memories: state.memories.map((memory) => ({
      id: memory.id,
      objectId: memory.objectId,
      title: memory.title,
      body: memory.body,
      year: memory.year,
      provenance: memory.provenance,
      status: memory.status,
      ...(memory.sourceQuote === undefined ? {} : { sourceQuote: memory.sourceQuote }),
    })),
  };
}
