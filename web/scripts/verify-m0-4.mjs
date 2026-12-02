import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webRoot, "..");
const artifacts = resolve(webRoot, "artifacts");
const port = Number(process.env.M04_PORT ?? 5193);
const scene = process.env.M04_SCENE ?? "/scenes/playroom-1p2m/";
const baseUrl = process.env.M04_URL ?? `http://127.0.0.1:${port}/`;
const chromePath =
  process.env.M04_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

mkdirSync(artifacts, { recursive: true });

let vite = null;
let browser = null;

async function waitForServer(url) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // keep waiting
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw new Error(`server did not become ready: ${url}`);
}

function sameTransform(a, b, tolerance = 1e-6) {
  if (!a || !b) return false;
  for (const key of ["position", "rotation", "scale"]) {
    for (let index = 0; index < 3; index += 1) {
      if (Math.abs((a[key]?.[index] ?? 0) - (b[key]?.[index] ?? 0)) > tolerance) return false;
    }
  }
  return true;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function main() {
  if (!process.env.M04_URL) {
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
    await waitForServer(baseUrl);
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
  page.on("console", (message) => {
    if (message.type() === "error") console.log("[page:error]", message.text());
  });
  page.on("pageerror", (error) => console.log("[page:exception]", error.message));

  const target = new URL(baseUrl);
  target.searchParams.set("scene", scene);
  console.log(`opening ${target.href}`);
  await page.goto(target.href, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () =>
      Boolean(
        window.__m04 && window.__m03 && window.__m02 && window.__m02.metrics().loadMs > 0,
      ),
    undefined,
    { timeout: 180_000 },
  );
  console.log("scene ready");

  const seeded = await page.evaluate(async () => {
    const api = window.__m03;
    if (!api) throw new Error("__m03 missing");
    await api.clear();

    const kinds = ["box", "cylinder", "plane", "sphere"];
    const objectIds = [];
    for (let index = 0; index < 20; index += 1) {
      const object = api.addObject(kinds[index % kinds.length]);
      if (!object) throw new Error(`addObject failed at ${index}`);
      api.setTransform(object.id, {
        position: object.transform.position,
        rotation: [0, index * 6, 0],
        scale: [1, 1, 1],
      });
      objectIds.push(object.id);
    }

    const memoryIds = [];
    for (let index = 0; index < 10; index += 1) {
      const entry = api.addMemory({
        objectId: objectIds[index],
        title: `记忆 ${index + 1}`,
        body: `第 ${index + 1} 条热点草稿`,
        year: 1990 + index,
      });
      if (!entry) throw new Error(`addMemory failed at ${index}`);
      memoryIds.push(entry.id);
    }

    const pngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const bytes = Uint8Array.from(atob(pngBase64), (char) => char.charCodeAt(0));
    await api.attachMedia(memoryIds[0], new File([bytes], "note.png", { type: "image/png" }));
    await api.flush();

    const state = api.state();
    if (!state) throw new Error("project state missing");
    const probe = state.objects[7];
    return {
      counts: api.counts(),
      sceneId: state.sceneId,
      projectId: state.projectId,
      probe: probe ? { id: probe.id, transform: probe.transform } : null,
      mediaRefs: state.memories[0]?.media.length ?? 0,
      mediaHashes: (state.memories[0]?.media ?? []).map((item) => item.sha256),
      transforms: Object.fromEntries(state.objects.map((object) => [object.id, object.transform])),
    };
  });
  console.log("seeded:", JSON.stringify(seeded.counts));

  await page.evaluate(() => {
    document.getElementById("storage-count")?.scrollIntoView({ block: "center" });
  });
  await page.screenshot({ path: resolve(artifacts, "m04-export-panel.png") });

  const exported = await page.evaluate(async () => {
    const api = window.__m04;
    if (!api) throw new Error("__m04 missing");
    const base64 = await api.exportArchive();
    return { base64, bytes: Math.floor((base64.length * 3) / 4) };
  });
  console.log(`exported ~${exported.bytes} bytes`);

  const files = unzipSync(Buffer.from(exported.base64, "base64"));
  const entries = Object.keys(files).sort();
  const projectJson = JSON.parse(new TextDecoder().decode(files["project.json"]));
  const mediaHash = seeded.mediaHashes[0] ?? "";
  const mediaBytes = files[`media/${mediaHash}`];
  const mediaMeta = files[`media/${mediaHash}.json`]
    ? JSON.parse(new TextDecoder().decode(files[`media/${mediaHash}.json`]))
    : null;
  const archive = {
    entries,
    fileCount: entries.length,
    projectSchema: projectJson.schemaVersion,
    sceneId: projectJson.sceneRef?.sceneId,
    hasObjects: entries.includes("objects.json"),
    hasMemories: entries.includes("memories.json"),
    hasProvenance: entries.includes("provenance.json"),
    mediaHashMatch: mediaBytes ? sha256(Buffer.from(mediaBytes)) === mediaHash : false,
    mediaMetaMatch: mediaMeta?.sha256 === mediaHash && mediaMeta?.bytes === mediaBytes?.byteLength,
    mediaSize: mediaBytes?.byteLength ?? 0,
  };
  console.log("archive:", JSON.stringify(archive));

  const afterClear = await page.evaluate(async () => {
    const api = window.__m04;
    if (!api) throw new Error("__m04 missing");
    await api.clear();
    await api.flush();
    return api.counts();
  });

  const imported = await page.evaluate(async (base64) => {
    const api = window.__m04;
    if (!api) throw new Error("__m04 missing");
    const result = await api.importArchive(base64);
    const state = window.__m03?.state();
    const media = await window.__m03?.mediaList();
    return {
      result,
      counts: api.counts(),
      mediaRefs: state?.memories[0]?.media.length ?? 0,
      mediaList: media ?? [],
      transforms: Object.fromEntries(
        (state?.objects ?? []).map((object) => [object.id, object.transform]),
      ),
    };
  }, exported.base64);
  console.log("imported:", JSON.stringify(imported.counts));

  const probeAfterImport = await page.evaluate((probeId) => {
    const state = window.__m03?.state();
    return state?.objects.find((object) => object.id === probeId)?.transform ?? null;
  }, seeded.probe?.id ?? "");

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => Boolean(window.__m04 && window.__m03 && window.__m03.counts().objects === 20),
    undefined,
    { timeout: 180_000 },
  );

  const restored = await page.evaluate((probeId) => {
    const api = window.__m03;
    if (!api) throw new Error("__m03 missing after reload");
    const state = api.state();
    const probe = state?.objects.find((object) => object.id === probeId) ?? null;
    return {
      counts: api.counts(),
      probeTransform: probe?.transform ?? null,
      mediaRefs: state?.memories[0]?.media.length ?? 0,
      saveStatus: api.editor.getSaveInfo().status,
      transforms: Object.fromEntries(
        (state?.objects ?? []).map((object) => [object.id, object.transform]),
      ),
    };
  }, seeded.probe?.id ?? "");

  await page.screenshot({ path: resolve(artifacts, "m04-restored.png") });

  const allTransformsMatch = (actual) =>
    Object.entries(seeded.transforms).every(([id, transform]) =>
      sameTransform(transform, actual[id] ?? null),
    ) && Object.keys(actual).length === Object.keys(seeded.transforms).length;

  const checks = {
    objectsBefore: seeded.counts.objects,
    memoriesBefore: seeded.counts.memories,
    objectsAfterClear: afterClear.objects,
    memoriesAfterClear: afterClear.memories,
    objectsImported: imported.counts.objects,
    memoriesImported: imported.counts.memories,
    objectsAfterReload: restored.counts.objects,
    memoriesAfterReload: restored.counts.memories,
    importCountsMatch: imported.counts.objects === 20 && imported.counts.memories === 10,
    reloadCountsMatch: restored.counts.objects === 20 && restored.counts.memories === 10,
    archiveFileCount: archive.fileCount,
    archiveHasRequiredEntries:
      archive.hasObjects && archive.hasMemories && archive.hasProvenance,
    archiveSceneMatches: archive.sceneId === seeded.sceneId,
    archiveMediaMatch: archive.mediaHashMatch && archive.mediaMetaMatch,
    importedMediaRefs: imported.mediaRefs,
    reloadMediaRefs: restored.mediaRefs,
    mediaRestored: imported.mediaRefs >= 1 && restored.mediaRefs >= 1,
    importTransformMatch: sameTransform(seeded.probe?.transform ?? null, probeAfterImport),
    reloadTransformMatch: sameTransform(seeded.probe?.transform ?? null, restored.probeTransform),
    allTransformsMatchAfterImport: allTransformsMatch(imported.transforms),
    allTransformsMatchAfterReload: allTransformsMatch(restored.transforms),
    saveStatus: restored.saveStatus,
  };

  const pass =
    checks.objectsAfterClear === 0 &&
    checks.memoriesAfterClear === 0 &&
    checks.importCountsMatch &&
    checks.reloadCountsMatch &&
    checks.archiveHasRequiredEntries &&
    checks.archiveSceneMatches &&
    checks.archiveMediaMatch &&
    checks.mediaRestored &&
    checks.importTransformMatch &&
    checks.reloadTransformMatch &&
    checks.allTransformsMatchAfterImport &&
    checks.allTransformsMatchAfterReload;

  const report = {
    createdAt: new Date().toISOString(),
    scene,
    sceneId: seeded.sceneId,
    projectId: seeded.projectId,
    archive,
    checks,
    probe: {
      objectId: seeded.probe?.id ?? null,
      before: seeded.probe?.transform ?? null,
      afterImport: probeAfterImport,
      afterReload: restored.probeTransform,
    },
    userAgent: await page.evaluate(() => navigator.userAgent),
    pass,
  };

  writeFileSync(
    resolve(artifacts, "report-m04-import-export.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  console.log(`report written · pass=${pass}`);
  console.log(JSON.stringify(checks, null, 2));
  if (!pass) process.exitCode = 1;
}

try {
  await main();
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (vite) vite.kill("SIGTERM");
}
