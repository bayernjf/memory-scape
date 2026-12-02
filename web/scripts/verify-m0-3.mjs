import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webRoot, "..");
const artifacts = resolve(webRoot, "artifacts");
const port = Number(process.env.M03_PORT ?? 5191);
const scene = process.env.M03_SCENE ?? "/scenes/playroom-1p2m/";
const baseUrl = process.env.M03_URL ?? `http://127.0.0.1:${port}/`;
const chromePath =
  process.env.M03_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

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

async function main() {
  if (!process.env.M03_URL) {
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
    () => Boolean(window.__m03 && window.__m02 && window.__m02.metrics().loadMs > 0),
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
    await api.attachMedia(
      memoryIds[0],
      new File([bytes], "note.png", { type: "image/png" }),
    );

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
      opfsAssets: await api.mediaList(),
    };
  });

  console.log("seeded:", JSON.stringify(seeded.counts));

  const stored = await page.evaluate(async (sceneId) => {
    const record = await new Promise((resolveRecord, rejectRecord) => {
      const request = indexedDB.open("memory-scape", 1);
      request.onerror = () => rejectRecord(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction("projects", "readonly");
        const get = transaction.objectStore("projects").get(sceneId);
        get.onsuccess = () => resolveRecord(get.result ?? null);
        get.onerror = () => rejectRecord(get.error);
      };
    });
    if (!record) return null;
    return {
      objects: record.objects?.length ?? 0,
      memories: record.memories?.length ?? 0,
    };
  }, seeded.sceneId);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => Boolean(window.__m03 && window.__m02 && window.__m02.metrics().loadMs > 0),
    undefined,
    { timeout: 180_000 },
  );
  await page.waitForFunction(
    () => Boolean(window.__m03 && window.__m03.counts().objects === 20),
    undefined,
    { timeout: 60_000 },
  );

  const restored = await page.evaluate((probeId) => {
    const api = window.__m03;
    if (!api) throw new Error("__m03 missing after reload");
    const state = api.state();
    const probe = state?.objects.find((object) => object.id === probeId) ?? null;
    return {
      counts: api.counts(),
      probeTransform: probe?.transform ?? null,
      firstMemoryMedia: state?.memories[0]?.media.length ?? null,
      saveStatus: api.editor.getSaveInfo().status,
    };
  }, seeded.probe?.id ?? "");

  await page.screenshot({ path: resolve(artifacts, "m03-editor.png") });

  await page.evaluate(() => window.__m02?.setView("first_person"));
  await new Promise((resolveWait) => setTimeout(resolveWait, 1200));
  await page.screenshot({ path: resolve(artifacts, "m03-first-person.png") });
  await page.evaluate(() => window.__m02?.setView("diorama"));

  const checks = {
    objectsBefore: seeded.counts.objects,
    memoriesBefore: seeded.counts.memories,
    objectsAfter: restored.counts.objects,
    memoriesAfter: restored.counts.memories,
    countsMatch: restored.counts.objects === 20 && restored.counts.memories === 10,
    indexedDbRecord: stored !== null && stored.objects === 20 && stored.memories === 10,
    transformMatch: sameTransform(seeded.probe?.transform ?? null, restored.probeTransform),
    mediaRefsAfter: restored.firstMemoryMedia ?? 0,
    opfsAssets: seeded.opfsAssets.length,
    opfsContentAddressed: seeded.opfsAssets.every((name) => /^[a-f0-9]{64}$/.test(name)),
  };

  const pass =
    checks.countsMatch &&
    checks.indexedDbRecord &&
    checks.transformMatch &&
    checks.mediaRefsAfter >= 1 &&
    checks.opfsAssets >= 1 &&
    checks.opfsContentAddressed;

  const report = {
    createdAt: new Date().toISOString(),
    scene,
    sceneId: seeded.sceneId,
    projectId: seeded.projectId,
    checks,
    probe: {
      objectId: seeded.probe?.id ?? null,
      before: seeded.probe?.transform ?? null,
      after: restored.probeTransform,
    },
    userAgent: await page.evaluate(() => navigator.userAgent),
    pass,
  };

  writeFileSync(resolve(artifacts, "report-m03-persistence.json"), `${JSON.stringify(report, null, 2)}\n`);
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
