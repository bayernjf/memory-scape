import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webRoot, "..");
const artifacts = resolve(webRoot, "artifacts");
const port = Number(process.env.M23_PORT ?? 5195);
const baseUrl = process.env.M23_URL ?? `http://127.0.0.1:${port}/`;
const scene = process.env.M23_SCENE ?? "/scenes/playroom-1p2m/";
const chromePath =
  process.env.M23_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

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

function maxVectorDelta(before, after) {
  return Math.max(
    ...before.map((value, index) => Math.abs(value - (after[index] ?? value))),
  );
}

function poseDelta(before, after) {
  if (!before || !after) return Number.POSITIVE_INFINITY;
  return {
    position: maxVectorDelta(before.position, after.position),
    target: maxVectorDelta(before.target, after.target),
    up: maxVectorDelta(before.up, after.up),
    fov: Math.abs(before.fov - after.fov),
  };
}

async function main() {
  if (!process.env.M23_URL) {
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
  // __m2 is exposed before the initial ?scene load finishes; wait for that load so
  // the first select does not race the startup load and get reset by it.
  await page.waitForFunction(
    () => {
      const status = document.getElementById("status")?.textContent ?? "";
      return Boolean(status.includes("已加载") && window.__m03?.state());
    },
    undefined,
    { timeout: 180_000 },
  );
  console.log("world panel ready");

  const initial = await page.evaluate(async () => {
    await window.__m2.loadPlace("heleli-1", "1998");
    window.__m02.setView("diorama");
    return {
      current: window.__m2.current(),
      title: document.getElementById("scene-title")?.textContent ?? "",
    };
  });
  await waitForScene(page, "shipai-heleli:heleli-1:1998");
  await page.waitForTimeout(800);
  await dragCanvas(page);
  const beforeSwitch = await page.evaluate(() => window.__m02.getDioramaState());
  await page.screenshot({ path: resolve(artifacts, "m23-before-switch.png") });

  const switchResult = await page.evaluate(async () => {
    const result = await window.__m2.loadPlace("heleli-1", "2026");
    return {
      result,
      current: window.__m2.current(),
      title: document.getElementById("scene-title")?.textContent ?? "",
      state: window.__m02.getDioramaState(),
      mode: window.__m02.metrics().mode,
    };
  });
  await waitForScene(page, "shipai-heleli:heleli-1:2026");
  await page.waitForTimeout(300);
  await page.screenshot({ path: resolve(artifacts, "m23-continuity.png") });
  const continuityDelta = poseDelta(beforeSwitch, switchResult.state);

  // Drag again, then make the 1998 scene transform incompatible. The next switch
  // must fall back to 1998's default diorama camera and explain why.
  await dragCanvas(page);
  const fallback = await page.evaluate(async () => {
    const world = window.__m2?.world;
    if (!world) throw new Error("world missing");
    const place = world.places.find((entry) => entry.id === "heleli-1");
    const sceneRef = place?.scenes.find((entry) => entry.era === "1998");
    if (!sceneRef) throw new Error("1998 scene ref missing");
    sceneRef.transform = { ...sceneRef.transform, scale: 2 };
    const result = await window.__m2.loadPlace("heleli-1", "1998");
    return {
      result,
      current: window.__m2.current(),
      state: window.__m02.getDioramaState(),
      targetDefault: window.__m02.runtime.currentScene?.manifest.diorama.camera ?? null,
      toast: document.getElementById("toast")?.textContent ?? "",
    };
  });
  await waitForScene(page, "shipai-heleli:heleli-1:1998");
  await page.waitForTimeout(300);
  await page.screenshot({ path: resolve(artifacts, "m23-fallback.png") });
  const fallbackDelta = poseDelta(fallback.targetDefault, fallback.state);

  const continuityPass =
    switchResult.result.camera?.restored === true &&
    switchResult.result.camera?.reason === "ok" &&
    switchResult.mode === "diorama" &&
    continuityDelta.position < 0.01 &&
    continuityDelta.target < 0.01 &&
    continuityDelta.up < 0.01 &&
    continuityDelta.fov < 0.01;
  const fallbackPass =
    fallback.result.camera?.restored === false &&
    fallback.result.camera?.reason === "transform" &&
    fallback.result.camera?.detail.includes("场景变换不一致") &&
    fallback.toast.includes("场景变换不一致") &&
    fallbackDelta.position < 0.01 &&
    fallbackDelta.target < 0.01 &&
    fallbackDelta.up < 0.01 &&
    fallbackDelta.fov < 0.01;
  const checks = {
    entered1998:
      initial.current?.projectKey === "shipai-heleli:heleli-1:1998" &&
      initial.title.includes("1998"),
    switchedTo2026:
      switchResult.current?.projectKey === "shipai-heleli:heleli-1:2026" &&
      switchResult.title.includes("2026"),
    cameraRestored: continuityPass,
    fallbackClear: fallbackPass,
    fallbackCurrent:
      fallback.current?.projectKey === "shipai-heleli:heleli-1:1998",
  };
  const pass = Object.values(checks).every(Boolean);
  const report = {
    schemaVersion: "m2.3-verification/1",
    generatedAt: new Date().toISOString(),
    pass,
    checks,
    initial,
    beforeSwitch,
    switchResult,
    continuityDelta,
    fallback: {
      result: fallback.result,
      current: fallback.current,
      state: fallback.state,
      targetDefault: fallback.targetDefault,
      toast: fallback.toast,
      delta: fallbackDelta,
    },
    artifacts: ["m23-before-switch.png", "m23-continuity.png", "m23-fallback.png"],
    userAgent: await page.evaluate(() => navigator.userAgent),
  };
  writeFileSync(resolve(artifacts, "report-m23-era.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ pass, checks, continuityDelta, fallbackDelta }, null, 2));
  if (!pass) process.exitCode = 1;
}

try {
  await main();
} finally {
  await browser?.close().catch(() => undefined);
  vite?.kill("SIGTERM");
}
