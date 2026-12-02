import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: false,
  args: [
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "--disable-features=CalculateNativeWinOcclusion",
    "--window-size=1600,1200",
  ],
});

const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
page.on("console", (message) => {
  if (message.type() === "error" || message.type() === "warning") {
    console.log(`[page:${message.type()}]`, message.text());
  }
});
page.on("pageerror", (error) => console.error("[pageerror]", error));

await page.goto("http://127.0.0.1:5174/", { waitUntil: "domcontentloaded" });
await page.bringToFront();

const artifacts = resolve("artifacts");
mkdirSync(artifacts, { recursive: true });

async function waitForBackend(id) {
  await page.waitForFunction(
    (backendId) => {
      const stage = window.__m01Stage;
      return Boolean(stage && stage.backendId === backendId && stage.getMetrics().loadMs > 0);
    },
    id,
    { timeout: 180_000 },
  );
  await page.waitForTimeout(800);
}

async function metrics() {
  return page.evaluate(() => window.__m01Stage.getMetrics());
}

async function screenshot(name) {
  const path = resolve(artifacts, name);
  await page.screenshot({ path, fullPage: false });
  console.log(`screenshot: ${path}`);
}

async function setView(view) {
  await page.evaluate((target) => {
    const button = document.querySelector(`[data-view="${target}"]`);
    button?.click();
  }, view);
  await page.waitForTimeout(500);
}

async function setCutaway(enabled) {
  await page.evaluate((target) => {
    const stage = window.__m01Stage;
    if (!stage) return;
    stage.setCutaway(target);
  }, enabled);
  await page.waitForTimeout(500);
}

async function benchmark(label, seconds = 30) {
  console.log(`benchmark ${label} (${seconds}s)…`);
  const report = await page.evaluate(async (duration) => {
    return window.__m01Stage.runBenchmark(duration);
  }, seconds);
  const path = resolve(artifacts, `report-${label}.json`);
  writeFileSync(path, JSON.stringify(report, null, 2));
  console.log(
    `report ${label}: avgFps=${report.frames.avgFps.toFixed(1)} p95=${report.frames.p95FrameMs.toFixed(
      1,
    )}ms load=${report.load.loadMs.toFixed(0)}ms first=${report.load.firstFrameMs.toFixed(
      0,
    )}ms heap=${report.heapMb ?? "n/a"}MB`,
  );
  return report;
}

await waitForBackend("spark");
console.log("spark load", await metrics());
await setView("diorama");
await screenshot("spark-diorama.png");
await setCutaway(true);
await screenshot("spark-diorama-cutaway.png");
await setCutaway(false);
await setView("first_person");
await screenshot("spark-first-person.png");

await setView("diorama");
const sparkDiorama = await benchmark("spark-diorama");
await setView("first_person");
const sparkFirst = await benchmark("spark-first-person");

await setView("diorama");
await page.click('[data-backend="gs3d"]');
await waitForBackend("gs3d");
console.log("gs3d load", await metrics());
await setView("diorama");
await setCutaway(false);
await screenshot("gs3d-diorama.png");
const gs3dDiorama = await benchmark("gs3d-diorama");
await setView("first_person");
await screenshot("gs3d-first-person.png");
const gs3dFirst = await benchmark("gs3d-first-person");

writeFileSync(
  resolve(artifacts, "summary.json"),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      sparkDiorama,
      sparkFirst,
      gs3dDiorama,
      gs3dFirst,
    },
    null,
    2,
  ),
);

await browser.close();
console.log("done");
