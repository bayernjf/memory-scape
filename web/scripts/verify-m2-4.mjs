import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webRoot, "..");
const artifacts = resolve(webRoot, "artifacts");
const port = Number(process.env.M24_PORT ?? 5195);
const baseUrl = process.env.M24_URL ?? `http://127.0.0.1:${port}/`;
const scene = process.env.M24_SCENE ?? "/scenes/playroom-1p2m/";
const chromePath =
  process.env.M24_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

mkdirSync(artifacts, { recursive: true });
let vite = null;
let browser = null;

async function waitForServer(url, label) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // keep waiting
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw new Error(`${label} did not become ready: ${url}`);
}

async function waitForApp(page) {
  await page.waitForFunction(
    () => Boolean(window.__m02 && window.__m2 && window.__m03 && window.__m24 && window.__m03.editor?.projectKey),
    undefined,
    { timeout: 180_000, polling: 100 },
  );
}

async function waitForScene(page, projectKey, counts) {
  await page.waitForFunction(
    ({ key, expected }) => {
      const current = window.__m2?.current();
      const actual = window.__m03?.counts();
      return current?.projectKey === key && actual?.objects === expected.objects && actual?.memories === expected.memories;
    },
    { key: projectKey, expected: counts },
    { timeout: 180_000, polling: 100 },
  );
}

async function seedProject(page, era, offset) {
  return page.evaluate(({ era, offset }) => {
    const kinds = ["box", "cylinder", "plane", "sphere"];
    const ids = [];
    for (let index = 0; index < 20; index += 1) {
      const object = window.__m03?.addObject(kinds[(index + offset) % kinds.length]);
      if (!object) throw new Error(`addObject failed at ${index}`);
      ids.push(object.id);
    }
    const memoryIds = [];
    for (let index = 0; index < 10; index += 1) {
      const memory = window.__m03?.addMemory({
        objectId: ids[index],
        title: `${era} 记忆 ${index + 1}`,
        body: `只属于 ${era} 的独立项目，用于 .mworld 往返验证。`,
      });
      if (!memory) throw new Error(`addMemory failed at ${index}`);
      memoryIds.push(memory.id);
    }
    return { objectIds: ids, memoryIds, counts: window.__m03?.counts() };
  }, { era, offset });
}

async function attachMedia(page, memoryId, bytes, name) {
  return page.evaluate(async ({ memoryId, bytes, name }) => {
    const data = Uint8Array.from(bytes);
    const file = new File([data], name, { type: "text/plain" });
    const ref = await window.__m03?.attachMedia(memoryId, file);
    if (!ref) throw new Error("attachMedia failed");
    return ref;
  }, { memoryId, bytes, name });
}

async function main() {
  if (!process.env.M24_URL) {
    vite = spawn(
      process.execPath,
      [
        resolve(repoRoot, "node_modules/vite/bin/vite.js"),
        "--config",
        resolve(webRoot, "vite.config.ts"),
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--strictPort",
      ],
      { cwd: repoRoot, stdio: ["ignore", "pipe", "pipe"] },
    );
    vite.stderr.on("data", (chunk) => process.stderr.write(chunk));
    await waitForServer(baseUrl, "vite");
  }

  browser = await chromium.launch({
    executablePath: chromePath,
    headless: false,
    args: [
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
      "--disable-features=CalculateNativeWinOcclusion",
      "--window-size=1600,1000",
    ],
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.setDefaultTimeout(180_000);
  page.setDefaultNavigationTimeout(180_000);
  page.on("console", (message) => {
    if (message.type() === "error") console.log("[page:error]", message.text());
  });
  page.on("pageerror", (error) => console.log("[page:exception]", error.message));

  const target = new URL(baseUrl);
  target.searchParams.set("scene", scene);
  console.log(`opening ${target.href}`);
  await page.goto(target.href, { waitUntil: "domcontentloaded" });
  await waitForApp(page);
  console.log("app ready");

  const manifest = await page.evaluate(() => {
    const world = window.__m24?.projectKeys() ?? [];
    return { worldId: window.__m2?.world?.worldId ?? "", projectKeys: world };
  });

  // Two eras of one place, each with 20 objects / 10 memories; the same media
  // bytes are attached in both projects to exercise cross-project dedupe.
  await page.evaluate(() => window.__m2?.loadPlace("heleli-1", "1998"));
  await waitForScene(page, "shipai-heleli:heleli-1:1998", { objects: 0, memories: 0 });
  const first = await seedProject(page, "1998", 0);
  const mediaBytes1998 = [77, 50, 52, 45, 115, 104, 97, 114, 101, 100];
  const firstMedia = await attachMedia(page, first.memoryIds[0], mediaBytes1998, "1998-note.txt");
  await page.evaluate(() => window.__m03?.flush());

  await page.evaluate(() => window.__m2?.loadPlace("heleli-1", "2026"));
  await waitForScene(page, "shipai-heleli:heleli-1:2026", { objects: 0, memories: 0 });
  const second = await seedProject(page, "2026", 1);
  const secondMedia = await attachMedia(page, second.memoryIds[0], mediaBytes1998, "2026-note.txt");
  await page.evaluate(() => window.__m03?.flush());

  const beforeArchive = await page.evaluate(() => ({
    current: window.__m2?.current(),
    counts: window.__m03?.counts(),
    projectKeys: window.__m24?.projectKeys() ?? [],
    mediaList: null,
  }));
  beforeArchive.mediaList = await page.evaluate(() => window.__m24?.mediaList());

  const exported = await page.evaluate(() => window.__m24?.exportArchive());
  if (!exported) throw new Error("exportArchive returned empty");
  const archiveBytes = Buffer.from(exported, "base64");
  const archiveFiles = unzipSync(new Uint8Array(archiveBytes));
  const archivePaths = Object.keys(archiveFiles);
  const archiveMeta = JSON.parse(new TextDecoder().decode(archiveFiles["meta.json"]));
  const archiveWorld = JSON.parse(new TextDecoder().decode(archiveFiles["world.json"]));
  const mediaPaths = archivePaths.filter((path) => path.startsWith("media/") && !path.endsWith(".json"));

  await page.evaluate(() => window.__m24?.clear());
  const cleared = await page.evaluate(async () => ({
    counts: window.__m03?.counts(),
    projects: await Promise.all((window.__m24?.projectKeys() ?? []).map(async (key) => {
      const project = await window.__m03?.editor.options.store.load(key);
      return { key, objects: project?.objects.length ?? null };
    })),
    mediaList: await window.__m24?.mediaList(),
  }));

  // Reload into a non-world scene so the editor has no world project state that
  // could flush over imported records on the next switch.
  await page.evaluate(() => localStorage.removeItem("memory-scape.world.selection.v1"));
  const plainTarget = new URL(baseUrl);
  plainTarget.searchParams.set("scene", scene);
  await page.goto(plainTarget.href, { waitUntil: "domcontentloaded" });
  await waitForApp(page);

  const imported = await page.evaluate((base64) => window.__m24?.importArchive(base64), exported);
  const afterImport = await page.evaluate(async () => ({
    counts: window.__m03?.counts(),
    current: window.__m2?.current(),
    mediaList: await window.__m24?.mediaList(),
  }));

  await page.evaluate(() => window.__m2?.loadPlace("heleli-1", "1998"));
  await waitForScene(page, "shipai-heleli:heleli-1:1998", { objects: 20, memories: 10 });
  const restored1998 = await page.evaluate(() => ({
    counts: window.__m03?.counts(),
    titles: window.__m03?.state()?.memories.map((memory) => memory.title) ?? [],
    media: window.__m03?.state()?.memories.find((memory) => memory.media?.length)?.media?.[0] ?? null,
  }));
  await page.evaluate(() => window.__m2?.loadPlace("heleli-1", "2026"));
  await waitForScene(page, "shipai-heleli:heleli-1:2026", { objects: 20, memories: 10 });
  const restored2026 = await page.evaluate(() => ({
    counts: window.__m03?.counts(),
    titles: window.__m03?.state()?.memories.map((memory) => memory.title) ?? [],
    media: window.__m03?.state()?.memories.find((memory) => memory.media?.length)?.media?.[0] ?? null,
  }));

  await page.evaluate(() => window.__m2?.open());
  await page.waitForFunction(() => document.getElementById("world-dialog")?.open === true);
  const uiState = await page.evaluate(() => ({
    exportButton: document.getElementById("world-export")?.disabled === false,
    importButton: document.getElementById("world-import")?.disabled === false,
    archiveInput: Boolean(document.getElementById("world-archive-file")),
    counts: document.getElementById("world-place-list")?.textContent ?? "",
  }));
  await page.screenshot({ path: resolve(artifacts, "m24-archive.png") });
  await page.evaluate(() => document.getElementById("world-close")?.click());

  const checks = {
    worldManifestLoaded: manifest.worldId === "shipai-heleli" && manifest.projectKeys.length === 3,
    archiveEntries:
      archivePaths.includes("meta.json") &&
      archivePaths.includes("world.json") &&
      archivePaths.some((path) => path.startsWith("projects/shipai-heleli:heleli-1:1998/")),
    archiveMetaCounts: archiveMeta.projectCount === 2 && archiveMeta.mediaCount === 1,
    archiveWorld: archiveWorld.worldId === "shipai-heleli",
    noScenePayload: archivePaths.every((path) => !path.toLowerCase().endsWith(".mscene")),
    exportMediaDeduped: mediaPaths.length === 1 && firstMedia.sha256 === secondMedia.sha256,
    exportSize: archiveBytes.byteLength > 0,
    clearRemoved:
      cleared.mediaList?.length === 0 &&
      cleared.projects.every((project) => project.objects === null),
    importStats:
      imported?.projects === 2 &&
      imported?.objects === 40 &&
      imported?.memories === 20 &&
      imported?.media === 1,
    restore1998:
      restored1998.counts?.objects === 20 &&
      restored1998.counts?.memories === 10 &&
      restored1998.titles.includes("1998 记忆 1") &&
      restored1998.media?.sha256 === firstMedia.sha256,
    restore2026:
      restored2026.counts?.objects === 20 &&
      restored2026.counts?.memories === 10 &&
      restored2026.titles.includes("2026 记忆 1") &&
      restored2026.media?.sha256 === firstMedia.sha256,
    mediaRoundtrip:
      afterImport.mediaList?.includes(firstMedia.sha256) ?? false,
    uiReady: uiState.exportButton && uiState.importButton && uiState.archiveInput,
    panelCounts: uiState.counts.includes("20 物件 / 10 记忆"),
  };
  const pass = Object.values(checks).every(Boolean);
  const report = {
    schemaVersion: "m2.4-verification/1",
    generatedAt: new Date().toISOString(),
    pass,
    checks,
    manifest,
    beforeArchive,
    archive: {
      bytes: archiveBytes.byteLength,
      fileCount: archivePaths.length,
      files: archivePaths,
      meta: archiveMeta,
      worldId: archiveWorld.worldId,
      media: mediaPaths,
      firstSha: firstMedia.sha256,
      secondSha: secondMedia.sha256,
    },
    cleared,
    imported,
    afterImport,
    restored1998,
    restored2026,
    uiState,
    artifacts: ["m24-archive.png"],
    userAgent: await page.evaluate(() => navigator.userAgent),
  };
  writeFileSync(resolve(artifacts, "report-m24-world.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ pass, checks }, null, 2));
  if (!pass) process.exitCode = 1;
}

try {
  await main();
} finally {
  await browser?.close().catch(() => undefined);
  vite?.kill("SIGTERM");
}
