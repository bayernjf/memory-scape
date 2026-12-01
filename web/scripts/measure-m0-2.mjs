import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webRoot, "..");
const artifacts = resolve(webRoot, "artifacts");
const seconds = Number(process.env.M02_SECONDS ?? 60);
const port = Number(process.env.M02_PORT ?? 5190);
const baseUrl = process.env.M02_URL ?? `http://127.0.0.1:${port}/`;
const chromePath =
  process.env.M02_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

mkdirSync(artifacts, { recursive: true });

let vite = null;
let browser = null;

async function waitForServer(url) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // keep waiting
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`server did not become ready: ${url}`);
}

async function main() {
  if (!process.env.M02_URL) {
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
      "--window-size=1920,1080",
    ],
  });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      console.log(`[page:${message.type()}]`, message.text());
    }
  });
  page.on("pageerror", (error) => console.error("[pageerror]", error));

  const target = new URL(baseUrl);
  target.searchParams.set("scene", "/scenes/playroom.mscene");
  await page.goto(target.href, { waitUntil: "domcontentloaded" });
  await page.bringToFront();
  await page.waitForFunction(
    () => Boolean(window.__m02 && window.__m02.metrics().loadMs > 0),
    null,
    { timeout: 180_000 },
  );
  await page.waitForTimeout(4_000);

  const status = await page.locator("#status").textContent();
  console.log("loaded:", status);
  console.log("metrics:", JSON.stringify(await page.evaluate(() => window.__m02.metrics())));

  const spaceCheck = await page.evaluate(() => window.__m02.spaceCheck());
  console.log("space:", JSON.stringify(spaceCheck));
  await page.waitForTimeout(3_500);

  async function screenshot(name) {
    const path = resolve(artifacts, name);
    await page.screenshot({ path, fullPage: false });
    console.log("screenshot:", path);
  }

  async function setMode(mode) {
    await page.evaluate((targetMode) => window.__m02.setView(targetMode), mode);
    await page.waitForTimeout(500);
  }

  async function setCutaway(enabled) {
    await page.evaluate((value) => window.__m02.runtime.setCutaway(value), enabled);
    await page.waitForTimeout(500);
  }

  async function benchmark(label, orbit) {
    console.log(`benchmark ${label} (${seconds}s)…`);
    const report = await page.evaluate(
      async ({ duration, shouldOrbit }) =>
        window.__m02.runtime.runBenchmark(duration, shouldOrbit),
      { duration: seconds, shouldOrbit: orbit },
    );
    const path = resolve(artifacts, `report-m02-${label}.json`);
    writeFileSync(path, JSON.stringify(report, null, 2));
    console.log(
      `${label}: avg=${report.frames.avgFps.toFixed(1)} p95=${report.frames.p95FrameMs.toFixed(
        1,
      )}ms long=${report.longFrames.longFrames} longestCluster=${report.longFrames.longestClusterFrames} heap=${report.heapMb ?? "n/a"}MB scale=${report.quality.scale}`,
    );
    return report;
  }

  await setMode("diorama");
  await setCutaway(true);
  await screenshot("m02-diorama-cutaway.png");
  await setCutaway(false);
  await screenshot("m02-diorama-closed.png");
  await setCutaway(true);
  await setMode("first_person");
  await screenshot("m02-first-person.png");
  await setMode("diorama");

  const dioramaFixed = await benchmark("diorama-fixed", false);
  const dioramaOrbit = await benchmark("diorama-orbit", true);
  await setMode("first_person");
  const firstFixed = await benchmark("first-person-fixed", false);

  const gate = {
    seconds,
    dioramaFixedP95Pass: dioramaFixed.frames.p95FrameMs <= 33.3,
    dioramaOrbitLongClusterPass: dioramaOrbit.longFrames.longestClusterFrames <= 1,
    spaceConsistencyPass: spaceCheck.pass,
    pass:
      dioramaFixed.frames.p95FrameMs <= 33.3 &&
      dioramaOrbit.longFrames.longestClusterFrames <= 1 &&
      spaceCheck.pass,
  };

  const summary = {
    generatedAt: new Date().toISOString(),
    scene: "/scenes/playroom.mscene",
    spaceCheck,
    gate,
    dioramaFixed,
    dioramaOrbit,
    firstFixed,
  };
  writeFileSync(resolve(artifacts, "summary-m02.json"), JSON.stringify(summary, null, 2));
  console.log("gate:", JSON.stringify(gate));
  console.log("summary:", resolve(artifacts, "summary-m02.json"));
}

try {
  await main();
} finally {
  await browser?.close();
  vite?.kill("SIGTERM");
}
