import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webRoot, "..");
const artifacts = resolve(webRoot, "artifacts");
const port = Number(process.env.M22_PORT ?? 5194);
const baseUrl = process.env.M22_URL ?? `http://127.0.0.1:${port}/`;
const scene = process.env.M22_SCENE ?? "/scenes/playroom-1p2m/";
const chromePath =
  process.env.M22_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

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

async function waitForScene(page, expectedProjectKey) {
  await page.waitForFunction(
    (projectKey) => window.__m2?.current()?.projectKey === projectKey,
    expectedProjectKey,
    { timeout: 180_000 },
  );
}

async function waitForCounts(page, expected) {
  await page.waitForFunction(
    ({ objects, memories }) => {
      const counts = window.__m03?.counts();
      return counts?.objects === objects && counts?.memories === memories;
    },
    expected,
    { timeout: 60_000 },
  );
}

async function main() {
  if (!process.env.M22_URL) {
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
    () => Boolean(window.__m02 && window.__m2 && window.__m03),
    undefined,
    { timeout: 180_000 },
  );
  console.log("world panel ready");

  const manifest = await page.evaluate(() => {
    const m2 = window.__m2;
    if (!m2?.world) throw new Error("world missing");
    return {
      worldId: m2.world.worldId,
      places: m2.world.places.map((place) => ({
        id: place.id,
        label: place.label,
        eras: place.scenes.map((sceneRef) => sceneRef.era),
        projectKeys: place.scenes.map((sceneRef) => sceneRef.projectKey),
      })),
    };
  });
  console.log("manifest", manifest);

  await page.click("#world-open");
  await page.waitForFunction(() => document.getElementById("world-dialog")?.open === true);
  const mapState = await page.evaluate(() => ({
    pins: document.querySelectorAll("#world-map .world-pin").length,
    places: document.querySelectorAll("#world-place-list .world-place").length,
    eras: document.querySelectorAll("#world-place-list .world-era").length,
    title: document.getElementById("world-dialog-title")?.textContent ?? "",
    summary: document.getElementById("world-summary")?.textContent ?? "",
  }));
  await page.screenshot({ path: resolve(artifacts, "m22-map.png") });

  // First switch goes through the visible era chip, covering the UI path.
  await page.click('#world-place-list .world-era[data-place-id="heleli-1"][data-era="1998"]');
  await waitForScene(page, "shipai-heleli:heleli-1:1998");
  await waitForCounts(page, { objects: 0, memories: 0 });
  const after1998 = await page.evaluate(() => ({
    key: window.__m2?.current()?.projectKey,
    title: document.getElementById("scene-title")?.textContent ?? "",
    dialogOpen: document.getElementById("world-dialog")?.open ?? false,
  }));

  const firstObject = await page.evaluate(() => {
    const kinds = ["box", "cylinder", "plane", "sphere"];
    const objectIds = [];
    for (let index = 0; index < 20; index += 1) {
      const object = window.__m03?.addObject(kinds[index % kinds.length]);
      if (!object) throw new Error(`addObject failed at ${index}`);
      objectIds.push(object.id);
    }
    for (let index = 0; index < 10; index += 1) {
      window.__m03?.addMemory({
        objectId: objectIds[index],
        title: `1998 记忆 ${index + 1}`,
        body: "只属于 1998 的独立项目。",
      });
    }
    return { objectIds, counts: window.__m03?.counts() };
  });
  // Switch immediately without an explicit flush: editor.attach must flush the
  // previous project before changing projectKey.
  const switchedTo2026 = await page.evaluate(() =>
    window.__m2?.loadPlace("heleli-1", "2026"),
  );
  await waitForScene(page, "shipai-heleli:heleli-1:2026");
  await waitForCounts(page, { objects: 0, memories: 0 });

  const secondObject = await page.evaluate(() => {
    const kinds = ["sphere", "box", "cylinder", "plane"];
    const objectIds = [];
    for (let index = 0; index < 20; index += 1) {
      const object = window.__m03?.addObject(kinds[index % kinds.length]);
      if (!object) throw new Error(`addObject failed at ${index}`);
      objectIds.push(object.id);
    }
    for (let index = 0; index < 10; index += 1) {
      window.__m03?.addMemory({
        objectId: objectIds[index],
        title: `2026 记忆 ${index + 1}`,
        body: "只属于 2026 的独立项目。",
      });
    }
    return { objectIds, counts: window.__m03?.counts() };
  });
  await page.evaluate(() => window.__m03?.flush());

  // Switch back and verify the unflushed 1998 project survived the switch.
  await page.evaluate(() => window.__m2?.loadPlace("heleli-1", "1998"));
  await waitForScene(page, "shipai-heleli:heleli-1:1998");
  await waitForCounts(page, { objects: 20, memories: 10 });
  const back1998 = await page.evaluate(() => ({
    key: window.__m03?.editor.projectKey,
    counts: window.__m03?.counts(),
    kinds: window.__m03?.state()?.objects.map((object) => object.kind) ?? [],
    titles: window.__m03?.state()?.memories.map((memory) => memory.title) ?? [],
  }));

  // Reload without ?scene so startup follows the persisted world selection.
  console.log("reloading base URL for selection restore");
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => Boolean(window.__m02 && window.__m2 && window.__m03),
    undefined,
    { timeout: 180_000 },
  );
  await waitForScene(page, "shipai-heleli:heleli-1:1998");
  await waitForCounts(page, { objects: 20, memories: 10 });
  const reloaded = await page.evaluate(() => ({
    key: window.__m2?.current()?.projectKey,
    counts: window.__m03?.counts(),
    kinds: window.__m03?.state()?.objects.map((object) => object.kind) ?? [],
    titles: window.__m03?.state()?.memories.map((memory) => memory.title) ?? [],
    title: document.getElementById("scene-title")?.textContent ?? "",
  }));
  await page.screenshot({ path: resolve(artifacts, "m22-restored.png") });

  await page.evaluate(() => window.__m2?.open());
  await page.waitForFunction(() => document.getElementById("world-dialog")?.open === true);
  await page.waitForFunction(
    () => document.getElementById("world-place-list")?.textContent?.includes("20 物件 / 10 记忆"),
    undefined,
    { timeout: 30_000 },
  );
  const currentMap = await page.evaluate(() => ({
    currentEras: document.querySelectorAll("#world-place-list .world-era.current").length,
    currentPins: document.querySelectorAll("#world-map .world-pin.current").length,
    selected: document.getElementById("world-selected")?.textContent ?? "",
    counts: document.getElementById("world-place-list")?.textContent ?? "",
  }));
  await page.screenshot({ path: resolve(artifacts, "m22-map-current.png") });
  await page.evaluate(() => document.getElementById("world-close")?.click());

  const checks = {
    worldManifestLoaded: manifest.worldId === "shipai-heleli",
    samplePlaces: manifest.places.length === 2,
    twoErasAtHeleli: manifest.places.some(
      (place) => place.id === "heleli-1" && place.eras.join(",") === "1998,2026",
    ),
    mapRendered: mapState.pins === 2 && mapState.places === 2 && mapState.eras === 3,
    firstSwitch: after1998.key === "shipai-heleli:heleli-1:1998" && after1998.dialogOpen === false,
    separateProjects:
      switchedTo2026?.projectKey === "shipai-heleli:heleli-1:2026" &&
      secondObject.counts?.objects === 20 &&
      secondObject.counts?.memories === 10 &&
      firstObject.objectIds.join(",") !== secondObject.objectIds.join(","),
    flushOnSwitch:
      back1998.counts?.objects === 20 &&
      back1998.counts?.memories === 10 &&
      back1998.kinds.includes("box") &&
      back1998.titles.includes("1998 记忆 1") &&
      !back1998.titles.includes("2026 记忆 1"),
    reloadRestored:
      reloaded.key === "shipai-heleli:heleli-1:1998" &&
      reloaded.counts?.objects === 20 &&
      reloaded.counts?.memories === 10 &&
      reloaded.kinds.includes("box") &&
      reloaded.titles.includes("1998 记忆 1") &&
      !reloaded.titles.includes("2026 记忆 1"),
    mapShowsCurrent:
      currentMap.currentEras === 1 &&
      currentMap.currentPins === 1 &&
      currentMap.selected.includes("当前正在浏览") &&
      currentMap.counts.includes("20 物件 / 10 记忆"),
  };
  const pass = Object.values(checks).every(Boolean);
  const report = {
    schemaVersion: "m2.2-verification/1",
    generatedAt: new Date().toISOString(),
    pass,
    checks,
    manifest,
    mapState,
    after1998,
    switchedTo2026,
    back1998,
    reloaded,
    currentMap,
    artifacts: ["m22-map.png", "m22-restored.png", "m22-map-current.png"],
    userAgent: await page.evaluate(() => navigator.userAgent),
  };
  writeFileSync(resolve(artifacts, "report-m22-map.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ pass, checks }, null, 2));
  if (!pass) process.exitCode = 1;
}

try {
  await main();
} finally {
  await browser?.close().catch(() => undefined);
  vite?.kill("SIGTERM");
}
