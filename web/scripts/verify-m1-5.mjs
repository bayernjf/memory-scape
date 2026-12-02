import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webRoot, "..");
const artifacts = resolve(webRoot, "artifacts");
const port = Number(process.env.M15_PORT ?? 5193);
const ttsPort = Number(process.env.M15_TTS_PORT ?? 5197);
const scene = process.env.M15_SCENE ?? "/scenes/playroom-1p2m/";
const baseUrl = process.env.M15_URL ?? `http://127.0.0.1:${port}/`;
const chromePath =
  process.env.M15_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

mkdirSync(artifacts, { recursive: true });

let vite = null;
let tts = null;
let browser = null;

function dirBytes(dir) {
  return readdirSync(dir, { withFileTypes: true }).reduce((sum, entry) => {
    const path = resolve(dir, entry.name);
    return sum + (entry.isDirectory() ? dirBytes(path) : statSync(path).size);
  }, 0);
}

function maxDelta(a, b) {
  if (!a || !b) return Number.POSITIVE_INFINITY;
  const length = Math.max(a.length, b.length);
  let max = 0;
  for (let index = 0; index < length; index += 1) {
    max = Math.max(max, Math.abs((a[index] ?? 0) - (b[index] ?? 0)));
  }
  return max;
}

function readReport(name) {
  try {
    const report = JSON.parse(readFileSync(resolve(artifacts, name), "utf8"));
    return {
      name,
      pass:
        typeof report.pass === "boolean"
          ? report.pass
          : Boolean(
              report.checks?.importCountsMatch &&
                report.checks?.reloadCountsMatch &&
                report.checks?.mediaRestored,
            ),
      createdAt: report.createdAt ?? report.generatedAt ?? null,
    };
  } catch {
    return { name, pass: false, createdAt: null };
  }
}

async function waitForServer(url, label) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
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

async function dragCanvas(page) {
  const canvas = page.locator("#viewport canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("viewport canvas has no bounding box");
  const x = box.x + box.width * 0.56;
  const y = box.y + box.height * 0.46;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 140, y - 72, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(350);
}

async function main() {
  if (!process.env.M15_URL) {
    tts = spawn(process.execPath, [resolve(webRoot, "scripts/tts-server.mjs")], {
      cwd: repoRoot,
      env: { ...process.env, M14_TTS_PORT: String(ttsPort) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    tts.stderr.on("data", (chunk) => process.stderr.write(`[tts] ${chunk}`));
    await waitForServer(`http://127.0.0.1:${ttsPort}/api/health`, "tts");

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
  const page = await browser.newPage({
    viewport: { width: 1600, height: 1000 },
    acceptDownloads: true,
  });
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
  await page.waitForFunction(
    () => Boolean(window.__m02?.metrics().loadMs > 0 && window.__m03 && window.__m13 && window.__m14),
    undefined,
    { timeout: 180_000 },
  );
  console.log("scene ready");

  const sceneBytes = dirBytes(resolve(webRoot, "public/scenes/playroom-1p2m"));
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
        title: `旧记忆 ${index + 1}`,
        body: `第 ${index + 1} 条已确认记忆，冬天用来烧水。窗边总有一层白汽。`,
        year: 1990 + index,
        provenance: index === 1 ? "ai_reconstructed" : "user_oral",
      });
      if (!entry) throw new Error(`addMemory failed at ${index}`);
      memoryIds.push(entry.id);
    }
    for (const id of memoryIds) api.setMemoryStatus(id, "confirmed");
    await api.flush();
    return { objectIds, memoryIds, counts: api.counts(), confirmed: api.confirmed() };
  });
  console.log("seeded:", JSON.stringify(seeded.counts), "confirmed", seeded.confirmed);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__m03?.counts().objects === 20, undefined, {
    timeout: 180_000,
  });
  const restored = await page.evaluate(() => {
    const state = window.__m03?.state();
    return {
      counts: window.__m03?.counts(),
      confirmed: window.__m03?.confirmed(),
      firstTransform: state?.objects[0]?.transform ?? null,
      lastTransform: state?.objects[19]?.transform ?? null,
      statuses: state?.memories.map((memory) => memory.status) ?? [],
    };
  });
  await page.screenshot({ path: resolve(artifacts, "m15-overview.png") });

  const spaceCheck = await page.evaluate(() => window.__m02?.spaceCheck());

  await page.evaluate((objectId) => window.__m03?.select(objectId), seeded.objectIds[0]);
  await page.waitForFunction(() => document.getElementById("interview-start")?.disabled === false);
  await page.evaluate(() => document.getElementById("interview-start")?.click());
  await page.waitForSelector("#interview-dialog[open]");
  await page.waitForFunction(() => Boolean(window.__m12?.state().question));
  const interviewQuestion = await page.evaluate(() => window.__m12?.state().question ?? "");

  const answer = "冬天就用那个铝锅烧水，旁边放把蒲扇，1998 年冬天特别冷。";
  await page.evaluate((text) => {
    const input = document.getElementById("interview-answer");
    if (input instanceof HTMLTextAreaElement) input.value = text;
    document.getElementById("interview-send")?.click();
  }, answer);
  await page.waitForSelector("#interview-preview:not([hidden])", { timeout: 15_000 });
  const interviewDraft = await page.evaluate(() => ({
    draft: window.__m12?.state().draft ?? null,
    quote: document.getElementById("interview-quote")?.textContent ?? null,
  }));
  await page.evaluate(() => document.getElementById("interview-confirm")?.click());
  await page.waitForFunction(() => window.__m03?.counts().memories === 11, undefined, {
    timeout: 15_000,
  });
  await page.evaluate(() => window.__m03?.flush());
  const interviewConfirmed = await page.evaluate(() => {
    const memory = window.__m03?.state()?.memories.find((entry) => entry.sourceQuote);
    return {
      counts: window.__m03?.counts(),
      confirmed: window.__m03?.confirmed(),
      memory: memory
        ? {
            status: memory.status,
            provenance: memory.provenance,
            sourceQuote: memory.sourceQuote,
          }
        : null,
    };
  });
  await page.evaluate(() => document.getElementById("interview-end")?.click());
  await page.waitForFunction(() => !document.getElementById("interview-dialog")?.hasAttribute("open"));

  const story = await page.evaluate(async (memoryIds) => {
    const plan = window.__m03?.generateStory(memoryIds, 60);
    if (!plan) throw new Error("generateStory returned null");
    window.__m03?.confirmStory();
    await window.__m03?.flush();
    return window.__m03?.story() ?? null;
  }, seeded.memoryIds.slice(0, 5));
  await page.waitForFunction(() => window.__m03?.story()?.status === "ready", undefined, {
    timeout: 15_000,
  });
  const storySummary = {
    status: story?.status ?? null,
    shots: story?.shots.length ?? 0,
    durationSec: story?.shots.reduce((sum, shot) => sum + shot.durationSec, 0) ?? 0,
    modes: story?.shots.map((shot) => shot.mode) ?? [],
    hasDiorama: story?.shots.some((shot) => shot.mode === "diorama") ?? false,
    hasFirstPerson: story?.shots.some((shot) => shot.mode === "first_person") ?? false,
  };
  console.log("story:", JSON.stringify(storySummary));

  await page.evaluate(() => window.__m02?.setView("diorama"));
  await page.waitForTimeout(1200);
  const dioramaBenchmark = await page.evaluate(() => window.__m02?.runtime?.runBenchmark(30, false));
  await page.evaluate(() => window.__m02?.setView("first_person"));
  await page.waitForTimeout(1200);
  const firstPersonBenchmark = await page.evaluate(() => window.__m02?.runtime?.runBenchmark(30, false));
  console.log(
    "bench:",
    "diorama",
    dioramaBenchmark?.frames.avgFps,
    "first-person",
    firstPersonBenchmark?.frames.avgFps,
  );

  await page.evaluate(() => window.__m02?.setView("diorama"));
  await page.waitForTimeout(800);
  await dragCanvas(page);
  const directDiorama = await page.evaluate(() => {
    const runtime = window.__m02?.runtime;
    if (!runtime) throw new Error("runtime missing");
    const before = runtime.getDioramaState();
    runtime.beginFilmRender();
    runtime.endFilmRender();
    return { before, after: runtime.getDioramaState() };
  });

  await page.evaluate(() => window.__m02?.setView("first_person"));
  await page.waitForTimeout(800);
  await dragCanvas(page);
  const directFirstPerson = await page.evaluate(() => {
    const runtime = window.__m02?.runtime;
    if (!runtime) throw new Error("runtime missing");
    const before = runtime.getCameraState();
    runtime.beginFilmRender();
    runtime.prepareFilmShot("first_person");
    runtime.endFilmRender();
    return { before, after: runtime.getCameraState() };
  });

  await page.evaluate(() => window.__m02?.setView("diorama"));
  await page.waitForTimeout(800);
  await dragCanvas(page);
  const beforeExport = await page.evaluate(() => window.__m02?.getDioramaState() ?? null);
  const exported = await page.evaluate(async () => {
    const artifacts = await window.__m14?.exportFilm();
    if (!artifacts) throw new Error("exportFilm returned null");
    const manifest = artifacts.manifest;
    return {
      videoBytes: artifacts.video.size,
      coverBytes: artifacts.cover?.size ?? 0,
      manifest: {
        durationSec: manifest.durationSec,
        endCardSec: manifest.endCardSec,
        shots: manifest.shots.length,
        sources: manifest.sources.length,
        aiSources: manifest.sources.filter((source) => source.provenance === "ai_reconstructed").length,
        provenanceValues: [...new Set(manifest.sources.map((source) => source.provenance))],
        modes: [...new Set(manifest.shots.map((shot) => shot.mode))],
      },
      provenance: artifacts.provenance.summary,
      state: window.__m14?.state() ?? null,
    };
  });
  await page.waitForFunction(
    () => {
      const video = document.getElementById("film-preview");
      return video instanceof HTMLVideoElement && video.readyState >= 1;
    },
    undefined,
    { timeout: 20_000 },
  );
  const filmPreview = await page.evaluate(() => {
    const video = document.getElementById("film-preview");
    return {
      readyState: video?.readyState ?? 0,
      duration: video?.duration ?? 0,
      sourcesText: document.getElementById("film-sources")?.textContent ?? "",
      meta: document.getElementById("film-meta")?.textContent ?? "",
    };
  });
  const afterExport = await page.evaluate(() => ({
    state: window.__m02?.getDioramaState() ?? null,
    mode: window.__m02?.metrics().mode ?? null,
  }));

  await page.evaluate(() => document.getElementById("film-open")?.click());
  await page.waitForSelector("#film-dialog[open]");
  await page.screenshot({ path: resolve(artifacts, "m15-result.png") });
  await page.evaluate(() => {
    const video = document.getElementById("film-preview");
    if (video) video.currentTime = Math.max(0, video.duration - 1);
  });
  await page.waitForTimeout(800);
  await page.locator("#film-preview").screenshot({ path: resolve(artifacts, "m15-endcard.png") });
  await page.evaluate(() => document.getElementById("film-close")?.click());
  await page.waitForFunction(() => !document.getElementById("film-dialog")?.hasAttribute("open"));

  const directDioramaDelta = Math.max(
    maxDelta(directDiorama.before?.position, directDiorama.after?.position),
    maxDelta(directDiorama.before?.target, directDiorama.after?.target),
    Math.abs((directDiorama.before?.fov ?? 0) - (directDiorama.after?.fov ?? 0)),
  );
  const directFirstPersonDelta = Math.max(
    maxDelta(directFirstPerson.before?.position, directFirstPerson.after?.position),
    maxDelta(directFirstPerson.before?.target, directFirstPerson.after?.target),
    Math.abs((directFirstPerson.before?.fov ?? 0) - (directFirstPerson.after?.fov ?? 0)),
  );
  const exportCameraDelta = Math.max(
    maxDelta(beforeExport?.position, afterExport.state?.position),
    maxDelta(beforeExport?.target, afterExport.state?.target),
    Math.abs((beforeExport?.fov ?? 0) - (afterExport.state?.fov ?? 0)),
  );

  const sceneBytesUnder100Mb = sceneBytes < 100 * 1024 * 1024;
  const performancePass =
    (dioramaBenchmark?.frames.avgFps ?? 0) >= 30 &&
    (firstPersonBenchmark?.frames.avgFps ?? 0) >= 30;
  const persistencePass =
    restored.counts?.objects === 20 &&
    restored.counts?.memories === 10 &&
    restored.confirmed === 10 &&
    maxDelta(restored.firstTransform?.rotation, [0, 0, 0]) < 0.001 &&
    maxDelta(restored.lastTransform?.rotation, [0, 114, 0]) < 0.001;
  const interviewPass =
    interviewDraft.draft?.sourceQuote === answer &&
    interviewConfirmed.memory?.sourceQuote === answer &&
    interviewConfirmed.memory?.status === "confirmed" &&
    interviewConfirmed.memory?.provenance === "user_oral" &&
    interviewConfirmed.confirmed === 11;
  const storyPass =
    storySummary.status === "ready" &&
    storySummary.shots >= 5 &&
    storySummary.shots <= 7 &&
    storySummary.durationSec >= 55 &&
    storySummary.durationSec <= 65 &&
    storySummary.hasDiorama &&
    storySummary.hasFirstPerson;
  const filmPass =
    exported.videoBytes > 0 &&
    exported.manifest.durationSec >= 55 &&
    exported.manifest.durationSec <= 65 &&
    exported.manifest.endCardSec === 2 &&
    exported.manifest.shots >= 5 &&
    exported.manifest.shots <= 7 &&
    exported.manifest.sources > 0 &&
    exported.manifest.aiSources > 0 &&
    filmPreview.readyState >= 1;
  const sourceMarkerPass =
    exported.manifest.provenanceValues.every((value) =>
      ["user_oral", "ai_reconstructed", "system_generated", "real_material"].includes(value),
    ) && exported.manifest.aiSources > 0;
  const downloadNames = exported.state?.downloadNames ?? null;
  const downloadsPass =
    downloadNames?.video === "film.mp4" &&
    downloadNames?.manifest === "film.json" &&
    downloadNames?.provenance === "provenance.json" &&
    downloadNames?.cover === "cover.png";
  const cameraPass =
    directDioramaDelta < 0.001 &&
    directFirstPersonDelta < 0.001 &&
    exportCameraDelta < 0.001 &&
    afterExport.mode === "diorama";
  const regression = {
    m03: readReport("report-m03-persistence.json"),
    m04: readReport("report-m04-import-export.json"),
    m11: readReport("report-m11-editor.json"),
    m12: readReport("report-m12-interview.json"),
    m13: readReport("report-m13-story.json"),
    m14: readReport("report-m14-film.json"),
  };

  const checks = {
    sceneBytes,
    sceneBytesMb: Math.round((sceneBytes / 1024 / 1024) * 100) / 100,
    sceneBytesUnder100Mb,
    seededObjects: seeded.counts.objects,
    seededMemories: seeded.counts.memories,
    seededConfirmed: seeded.confirmed,
    reloadObjects: restored.counts?.objects ?? 0,
    reloadMemories: restored.counts?.memories ?? 0,
    reloadConfirmed: restored.confirmed,
    persistencePass,
    spaceCheck,
    interviewQuestion,
    interviewQuote: interviewDraft.draft?.sourceQuote ?? null,
    interviewQuotePanel: interviewDraft.quote,
    interviewConfirmed: interviewConfirmed.memory ?? null,
    interviewPass,
    story: storySummary,
    storyPass,
    dioramaBenchmark: {
      avgFps: dioramaBenchmark?.frames.avgFps ?? 0,
      p95FrameMs: dioramaBenchmark?.frames.p95FrameMs ?? 0,
      resolution: dioramaBenchmark?.resolution ?? null,
      mode: dioramaBenchmark?.mode ?? null,
    },
    firstPersonBenchmark: {
      avgFps: firstPersonBenchmark?.frames.avgFps ?? 0,
      p95FrameMs: firstPersonBenchmark?.frames.p95FrameMs ?? 0,
      resolution: firstPersonBenchmark?.resolution ?? null,
      mode: firstPersonBenchmark?.mode ?? null,
    },
    performancePass,
    directDioramaDelta,
    directFirstPersonDelta,
    exportCameraDelta,
    cameraPass,
    film: {
      videoBytes: exported.videoBytes,
      coverBytes: exported.coverBytes,
      manifest: exported.manifest,
      provenance: exported.provenance,
      previewReadyState: filmPreview.readyState,
      previewDuration: filmPreview.duration,
      sourcesText: filmPreview.sourcesText,
      meta: filmPreview.meta,
    },
    filmPass,
    sourceMarkerPass,
    downloadNames,
    downloadsPass,
    regression,
    regressionPass: Object.values(regression).every((entry) => entry.pass),
  };
  const pass =
    checks.sceneBytesUnder100Mb &&
    persistencePass &&
    spaceCheck?.pass === true &&
    interviewPass &&
    storyPass &&
    performancePass &&
    cameraPass &&
    filmPass &&
    sourceMarkerPass &&
    downloadsPass;
  const report = {
    pass,
    generatedAt: new Date().toISOString(),
    scene: {
      id: "playroom-1p2m",
      path: "/scenes/playroom-1p2m/",
      bytes: sceneBytes,
    },
    checks,
    userAgent: await page.evaluate(() => navigator.userAgent),
  };
  writeFileSync(resolve(artifacts, "report-m15-acceptance.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log("checks:", JSON.stringify(checks, null, 2));
  console.log(`pass=${pass}`);
  if (!pass) process.exitCode = 1;
}

try {
  await main();
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (vite) vite.kill("SIGTERM");
  if (tts) tts.kill("SIGTERM");
}
