import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webRoot, "..");
const artifacts = resolve(webRoot, "artifacts");
const port = Number(process.env.M25_PORT ?? 5196);
const baseUrl = process.env.M25_URL ?? `http://127.0.0.1:${port}/`;
const scene = process.env.M25_SCENE ?? "/scenes/playroom-1p2m/";
const chromePath =
  process.env.M25_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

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

async function waitForScene(page, projectKey) {
  await page.waitForFunction(
    (key) => window.__m2?.current()?.projectKey === key && window.__m03?.editor?.projectKey === key,
    projectKey,
    { timeout: 180_000, polling: 100 },
  );
}

async function waitForCounts(page, counts) {
  await page.waitForFunction(
    (expected) => {
      const actual = window.__m03?.counts();
      return actual?.objects === expected.objects && actual?.memories === expected.memories;
    },
    counts,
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
    for (let index = 0; index < 10; index += 1) {
      const memory = window.__m03?.addMemory({
        objectId: ids[index],
        title: `${era} 记忆 ${index + 1}`,
        body: `M2.5 验收项目 ${era}。`,
      });
      if (!memory) throw new Error(`addMemory failed at ${index}`);
    }
    return window.__m03?.counts();
  }, { era, offset });
}

function vectorDelta(before, after) {
  if (!before || !after) return Number.POSITIVE_INFINITY;
  return Math.max(...before.map((value, index) => Math.abs(value - (after[index] ?? value))));
}

function cameraDelta(before, after) {
  if (!before || !after) return Number.POSITIVE_INFINITY;
  return {
    position: vectorDelta(before.position, after.position),
    target: vectorDelta(before.target, after.target),
  };
}

function priorReport(name) {
  try {
    return JSON.parse(readFileSync(resolve(artifacts, name), "utf8"));
  } catch {
    return null;
  }
}

async function main() {
  if (!process.env.M25_URL) {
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
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("HeapProfiler.enable");
  page.setDefaultTimeout(180_000);
  page.setDefaultNavigationTimeout(180_000);
  const externalRequests = [];
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1" || url.hostname === "localhost") {
      await route.continue();
      return;
    }
    externalRequests.push(url.href);
    await route.abort();
  });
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
    const world = window.__m2?.world;
    if (!world) throw new Error("world missing");
    return {
      worldId: world.worldId,
      places: world.places.map((place) => ({
        id: place.id,
        label: place.label,
        anchor: place.anchor,
        eras: place.scenes.map((sceneRef) => sceneRef.era),
        projectKeys: place.scenes.map((sceneRef) => sceneRef.projectKey),
      })),
      aspect: world.map.aspect,
    };
  });

  await page.evaluate(() => window.__m2?.open());
  await page.waitForFunction(() => document.getElementById("world-dialog")?.open === true);
  const mapState = await page.evaluate(() => {
    const world = window.__m2?.world;
    if (!world) throw new Error("world missing");
    const map = document.getElementById("world-map");
    const height = 1000 / world.map.aspect;
    const pins = [...document.querySelectorAll("#world-map .world-pin")].map((pin) => {
      const transform = pin.getAttribute("transform") ?? "";
      const match = /translate\(([^ ]+) ([^)]+)\)/.exec(transform);
      return {
        placeId: pin.dataset.placeId ?? "",
        x: match ? Number(match[1]) : Number.NaN,
        y: match ? Number(match[2]) : Number.NaN,
      };
    });
    return {
      width: 1000,
      height,
      pins,
      places: document.querySelectorAll("#world-place-list .world-place").length,
      eras: document.querySelectorAll("#world-place-list .world-era").length,
      summary: document.getElementById("world-summary")?.textContent ?? "",
    };
  });
  await page.evaluate(() => document.getElementById("world-close")?.click());

  await page.evaluate(() => window.__m2?.loadPlace("heleli-1", "1998"));
  await waitForScene(page, "shipai-heleli:heleli-1:1998");
  await waitForCounts(page, { objects: 0, memories: 0 });
  await seedProject(page, "1998", 0);
  await page.evaluate(() => window.__m03?.flush());

  await page.evaluate(() => window.__m2?.loadPlace("heleli-1", "2026"));
  await waitForScene(page, "shipai-heleli:heleli-1:2026");
  await waitForCounts(page, { objects: 0, memories: 0 });
  await seedProject(page, "2026", 1);
  await page.evaluate(() => window.__m03?.flush());

  await page.bringToFront();
  await page.waitForTimeout(1200);
  const freshPerformance = await page.evaluate(() => window.__m02?.runtime.runBenchmark(30, false));

  const backResult = await page.evaluate(async () => {
    try { return await window.__m2?.loadPlace("heleli-1", "1998"); }
    catch (error) { return { error: String(error) }; }
  });
  await waitForScene(page, "shipai-heleli:heleli-1:1998");
  await waitForCounts(page, { objects: 20, memories: 10 });
  const era1998Snapshot = await page.evaluate(() => ({
    counts: window.__m03?.counts(),
    titles: window.__m03?.state()?.memories.map((memory) => memory.title) ?? [],
  }));
  const beforeCamera = await page.evaluate(() => window.__m02?.getDioramaState() ?? null);
  await page.evaluate(() => window.__m2?.loadPlace("heleli-1", "2026"));
  await waitForScene(page, "shipai-heleli:heleli-1:2026");
  await waitForCounts(page, { objects: 20, memories: 10 });
  const afterCamera = await page.evaluate(() => window.__m02?.getDioramaState() ?? null);
  const era2026Snapshot = await page.evaluate(() => ({
    counts: window.__m03?.counts(),
    titles: window.__m03?.state()?.memories.map((memory) => memory.title) ?? [],
  }));
  const camera = cameraDelta(beforeCamera, afterCamera);

  // Ten consecutive same-place era switches; the first five are the acceptance
  // path, the extra five act as a leak guard.
  await cdp.send("HeapProfiler.collectGarbage");
  await page.waitForTimeout(600);
  const heapBefore = await page.evaluate(() => window.__m02?.metrics().heapMb ?? null);
  const rendererBefore = await page.evaluate(() => {
    const renderer = window.__m02?.runtime.renderer;
    return renderer === undefined
      ? null
      : { ...renderer.info.memory, programs: renderer.info.programs?.length ?? 0 };
  });
  const switches = [];
  let performanceAfterFive = null;
  const switchEras = ["1998", "2026", "1998", "2026", "1998", "2026", "1998", "2026", "1998", "2026"];
  for (let switchIndex = 0; switchIndex < switchEras.length; switchIndex += 1) {
    const era = switchEras[switchIndex];
    const started = Date.now();
    await page.evaluate((targetEra) => window.__m2?.loadPlace("heleli-1", targetEra), era);
    await waitForScene(page, `shipai-heleli:heleli-1:${era}`);
    await waitForCounts(page, { objects: 20, memories: 10 });
    const snapshot = await page.evaluate(() => {
      const metrics = window.__m02?.metrics() ?? null;
      const renderer = window.__m02?.runtime.renderer;
      return {
        metrics,
        renderer: renderer === undefined
          ? null
          : { ...renderer.info.memory, programs: renderer.info.programs?.length ?? 0 },
      };
    });
    switches.push({
      era,
      wallMs: Date.now() - started,
      loadMs: snapshot.metrics?.loadMs ?? null,
      firstFrameMs: snapshot.metrics?.firstFrameMs ?? null,
      heapMb: snapshot.metrics?.heapMb ?? null,
      renderer: snapshot.renderer,
      interactive: await page.evaluate(() => Boolean(document.getElementById("viewport") && document.readyState === "complete")),
    });
    if (switchIndex === 4) {
      await page.bringToFront();
      await page.waitForTimeout(4000);
      performanceAfterFive = await page.evaluate(() => window.__m02?.runtime.runBenchmark(30, false));
    }
  }
  await cdp.send("HeapProfiler.collectGarbage");
  await page.waitForTimeout(600);
  const heapAfter = await page.evaluate(() => window.__m02?.metrics().heapMb ?? null);
  const rendererAfter = await page.evaluate(() => {
    const renderer = window.__m02?.runtime.renderer;
    return renderer === undefined
      ? null
      : { ...renderer.info.memory, programs: renderer.info.programs?.length ?? 0 };
  });
  const heapGrowth = heapBefore !== null && heapAfter !== null ? heapAfter - heapBefore : null;
  const rendererGrowth = rendererBefore === null || rendererAfter === null
    ? null
    : {
        geometries: rendererAfter.geometries - rendererBefore.geometries,
        textures: rendererAfter.textures - rendererBefore.textures,
        programs: rendererAfter.programs - rendererBefore.programs,
      };

  const performance = performanceAfterFive;
  const m1 = priorReport("report-m15-acceptance.json");
  const m1Baseline = m1?.checks?.dioramaBenchmark ?? null;

  // Persist 1998 and reload without ?scene: startup must restore the selection.
  await page.evaluate(() => window.__m2?.loadPlace("heleli-1", "1998"));
  await waitForScene(page, "shipai-heleli:heleli-1:1998");
  await waitForCounts(page, { objects: 20, memories: 10 });
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await waitForScene(page, "shipai-heleli:heleli-1:1998");
  await waitForCounts(page, { objects: 20, memories: 10 });
  const restored = await page.evaluate(() => ({
    current: window.__m2?.current(),
    counts: window.__m03?.counts(),
    title: document.getElementById("scene-title")?.textContent ?? "",
  }));

  await page.evaluate(() => window.__m2?.open());
  await page.waitForFunction(() => document.getElementById("world-dialog")?.open === true);
  await page.waitForFunction(
    () => document.getElementById("world-place-list")?.textContent?.includes("20 物件 / 10 记忆"),
    undefined,
    { timeout: 30_000, polling: 100 },
  );
  const currentMap = await page.evaluate(() => ({
    currentPins: document.querySelectorAll("#world-map .world-pin.current").length,
    currentEras: document.querySelectorAll("#world-place-list .world-era.current").length,
    selected: document.getElementById("world-selected")?.textContent ?? "",
    counts: document.getElementById("world-place-list")?.textContent ?? "",
    externalCount: 0,
  }));
  await page.screenshot({ path: resolve(artifacts, "m25-acceptance.png") });
  await page.evaluate(() => document.getElementById("world-close")?.click());

  const m22 = priorReport("report-m22-map.json");
  const m23 = priorReport("report-m23-era.json");
  const m24 = priorReport("report-m24-world.json");
  const pinAnchors = mapState.pins.map((pin) => {
    const place = manifest.places.find((entry) => entry.id === pin.placeId);
    return {
      placeId: pin.placeId,
      expectedX: (place?.anchor.x ?? Number.NaN) * 1000,
      expectedY: (place?.anchor.y ?? Number.NaN) * mapState.height,
      actualX: pin.x,
      actualY: pin.y,
    };
  });
  const anchorMaxDelta = pinAnchors.length === 0
    ? Number.POSITIVE_INFINITY
    : Math.max(...pinAnchors.map((pin) => Math.max(
        Math.abs(pin.actualX - pin.expectedX),
        Math.abs(pin.actualY - pin.expectedY),
      )));

  const checks = {
    locationsAndEras:
      manifest.places.length >= 2 &&
      manifest.places.some((place) => place.id === "heleli-1" && place.eras.includes("1998") && place.eras.includes("2026")),
    mapPinsAndAnchors:
      mapState.pins.length === manifest.places.length &&
      mapState.places === manifest.places.length &&
      mapState.eras === manifest.places.reduce((sum, place) => sum + place.eras.length, 0) &&
      anchorMaxDelta < 1,
    twoEraProjects:
      era1998Snapshot.counts?.objects === 20 &&
      era1998Snapshot.counts?.memories === 10 &&
      era1998Snapshot.titles.includes("1998 记忆 1") &&
      !era1998Snapshot.titles.includes("2026 记忆 1") &&
      era2026Snapshot.counts?.objects === 20 &&
      era2026Snapshot.counts?.memories === 10 &&
      era2026Snapshot.titles.includes("2026 记忆 1") &&
      !era2026Snapshot.titles.includes("1998 记忆 1"),
    refreshRestore:
      restored.current?.projectKey === "shipai-heleli:heleli-1:1998" &&
      restored.counts?.objects === 20 &&
      restored.counts?.memories === 10,
    cameraContinuity:
      camera.position < 0.01 && camera.target < 0.01,
    fiveSwitches:
      switches.length >= 5 &&
      switches.every((item) => item.firstFrameMs !== null && item.firstFrameMs <= 3000 && item.interactive) &&
      (heapGrowth === null || heapGrowth <= 16) &&
      (rendererGrowth === null ||
        (rendererGrowth.geometries <= 2 && rendererGrowth.textures <= 4 && rendererGrowth.programs <= 2)) &&
      (switches.length < 10 ||
        (switches[9].renderer !== null &&
          switches[4].renderer !== null &&
          switches[9].renderer.textures - switches[4].renderer.textures <= 2)),
    performance:
      performance !== null &&
      freshPerformance !== null &&
      performance.frames.avgFps >= freshPerformance.frames.avgFps * 0.9 &&
      performance.frames.p95FrameMs <= freshPerformance.frames.p95FrameMs * 1.15, 
    archiveRoundtrip: m24?.pass === true,
    offlineMap:
      externalRequests.length === 0 &&
      currentMap.currentPins === 1 &&
      currentMap.currentEras === 1 &&
      currentMap.counts.includes("20 物件 / 10 记忆"),
    priorRegressions: m22?.pass === true && m23?.pass === true,
  };
  const pass = Object.values(checks).every(Boolean);
  const report = {
    schemaVersion: "m2.5-verification/1",
    generatedAt: new Date().toISOString(),
    pass,
    checks,
    manifest,
    mapState,
    pinAnchors,
    anchorMaxDelta,
    camera,
    era1998Snapshot,
    era2026Snapshot,
    switches,
    heap: { before: heapBefore, after: heapAfter, growthMb: heapGrowth },
    renderer: { before: rendererBefore, after: rendererAfter, growth: rendererGrowth },
    performance,
    freshPerformance,
    m1Baseline,
    performanceNote:
      "M2.5 uses the same-session single-scene baseline with a 10% FPS / 15% P95 tolerance. The historical M1 baseline is kept in the report for reference; current host load can differ.",
    restored,
    currentMap,
    externalRequests,
    priorReports: {
      m22: { pass: m22?.pass ?? null, generatedAt: m22?.generatedAt ?? null },
      m23: { pass: m23?.pass ?? null, generatedAt: m23?.generatedAt ?? null },
      m24: { pass: m24?.pass ?? null, generatedAt: m24?.generatedAt ?? null },
    },
    artifacts: ["m25-acceptance.png"],
    userAgent: await page.evaluate(() => navigator.userAgent),
  };
  writeFileSync(resolve(artifacts, "report-m25-acceptance.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ pass, checks }, null, 2));
  if (!pass) process.exitCode = 1;
}

try {
  await main();
} finally {
  await browser?.close().catch(() => undefined);
  vite?.kill("SIGTERM");
}
