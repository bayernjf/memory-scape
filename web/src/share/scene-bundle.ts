import { zipSync, unzipSync, type Zippable } from "fflate";
import { parseSceneManifest, type SceneManifest } from "../runtime/scene";
import { worldSceneUrl } from "../world/model";
import type { WorldSceneRef } from "../world/types";
import type { MshareSceneInput } from "./mshare";

const SCENE_ZIP_PATTERN = /\.(mscene|zip)(?:[?#].*)?$/i;

function jsonBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

function bytesOf(value: ArrayBuffer): Uint8Array {
  return new Uint8Array(value);
}

function assertSceneId(manifest: SceneManifest, expected: string, label: string): void {
  if (manifest.sceneId !== expected) {
    throw new Error(`${label} 场景资产不匹配：世界要求 ${expected}，实际是 ${manifest.sceneId}`);
  }
}

async function fetchSceneZip(url: string, expectedSceneId: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`读取场景包失败：HTTP ${response.status} ${url}`);
  const bytes = bytesOf(await response.arrayBuffer());
  const files = unzipSync(bytes);
  const sceneKey = Object.keys(files).find((name) => name === "scene.json" || name.endsWith("/scene.json"));
  if (sceneKey === undefined) throw new Error(`场景包缺少 scene.json：${url}`);
  const manifest = parseSceneManifest(JSON.parse(new TextDecoder().decode(files[sceneKey]!)) as unknown);
  assertSceneId(manifest, expectedSceneId, url);
  return bytes;
}

function sceneAssets(manifest: SceneManifest): string[] {
  const assets = new Set<string>();
  assets.add(manifest.splats.default);
  for (const entry of manifest.splats.lod) assets.add(entry.asset);
  if (manifest.splats.diorama !== undefined) assets.add(manifest.splats.diorama);
  return [...assets];
}

async function fetchDirectoryScene(url: string, expectedSceneId: string): Promise<Uint8Array> {
  const manifestUrl = url.endsWith(".json")
    ? url
    : new URL("scene.json", url.endsWith("/") ? url : `${url}/`).href;
  const response = await fetch(manifestUrl);
  if (!response.ok) throw new Error(`读取场景清单失败：HTTP ${response.status} ${manifestUrl}`);
  const text = await response.text();
  const manifest = parseSceneManifest(JSON.parse(text) as unknown);
  assertSceneId(manifest, expectedSceneId, manifestUrl);

  const base = new URL(".", manifestUrl);
  const files: Zippable = {
    "scene.json": new TextEncoder().encode(text),
  };
  for (const asset of sceneAssets(manifest)) {
    if (asset.startsWith("/") || asset.includes("..") || asset.includes("\\")) {
      throw new Error(`场景资产路径不安全：${asset}`);
    }
    const assetUrl = new URL(asset, base).href;
    const assetResponse = await fetch(assetUrl);
    if (!assetResponse.ok) throw new Error(`读取场景资产失败：HTTP ${assetResponse.status} ${assetUrl}`);
    const bytes = bytesOf(await assetResponse.arrayBuffer());
    files[asset] = [bytes, { level: 0 }];
  }
  return zipSync(files, { level: 6 });
}

/**
 * Read one world scene into a self-contained `.mscene` zip. Directory-based
 * scenes are packed with their referenced splat assets; existing `.mscene`
 * archives are returned as-is.
 */
export async function fetchSceneBundle(
  sourceUrl: string,
  ref: WorldSceneRef,
): Promise<MshareSceneInput> {
  const url = worldSceneUrl(sourceUrl, ref);
  const bytes = SCENE_ZIP_PATTERN.test(url)
    ? await fetchSceneZip(url, ref.sceneId)
    : await fetchDirectoryScene(url, ref.sceneId);
  return { source: ref.manifestUrl, sceneId: ref.sceneId, bytes };
}

export async function packSceneDirectory(manifest: SceneManifest, assets: Map<string, Uint8Array>): Promise<Uint8Array> {
  const files: Zippable = { "scene.json": jsonBytes(manifest) };
  for (const [path, bytes] of assets) {
    files[path] = [bytes, { level: 0 }];
  }
  return zipSync(files, { level: 6 });
}
