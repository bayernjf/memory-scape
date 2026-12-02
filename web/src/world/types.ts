/** World layer: places, map anchors and scene variants. */

export type WorldPoint = {
  /** Normalized X in [0, 1], origin at the map's top-left. */
  x: number;
  /** Normalized Y in [0, 1], origin at the map's top-left. */
  y: number;
};

export type WorldLabelKind = "district" | "street" | "landmark";

export type WorldLabel = {
  id: string;
  text: string;
  position: WorldPoint;
  kind: WorldLabelKind;
};

export type WorldStreet = {
  id: string;
  name: string;
  /** Normalized stroke width in [0, 1]. */
  width: number;
  points: WorldPoint[];
};

export type WorldMap = {
  /** Width / height. */
  aspect: number;
  background: string;
  streets: WorldStreet[];
  labels: WorldLabel[];
};

export type WorldGeoAnchor = {
  lat: number;
  lng: number;
};

export type WorldSceneTransform = {
  /** Scene-local position applied before the place transform. */
  position: readonly [number, number, number];
  /** Y-axis rotation in degrees. */
  rotationYDeg: number;
  /** Uniform scale. */
  scale: number;
};

export type WorldSceneRef = {
  /** Edit identity; independent from the 3DGS asset sceneId. */
  projectKey: string;
  /** Relative to world.json, or an absolute same-origin URL. */
  manifestUrl: string;
  /** Expected scene asset id; verified after loading the .mscene. */
  sceneId: string;
  title: string;
  era: string;
  /** Scene-local -> place-local transform. Defaults to identity. */
  transform: WorldSceneTransform;
};

export type WorldPlace = {
  id: string;
  label: string;
  anchor: WorldPoint;
  geo?: WorldGeoAnchor;
  scenes: WorldSceneRef[];
};

export type WorldManifest = {
  schemaVersion: string;
  worldId: string;
  title: string;
  map: WorldMap;
  places: WorldPlace[];
  defaultPlaceId?: string;
};

export type LoadedWorld = {
  manifest: WorldManifest;
  /** Absolute URL of the loaded world.json. */
  sourceUrl: string;
};

export const WORLD_SCHEMA_VERSION = "0.1.0";

export const WORLD_LABEL_KINDS: readonly WorldLabelKind[] = ["district", "street", "landmark"];

export const IDENTITY_WORLD_TRANSFORM: WorldSceneTransform = {
  position: [0, 0, 0],
  rotationYDeg: 0,
  scale: 1,
};
