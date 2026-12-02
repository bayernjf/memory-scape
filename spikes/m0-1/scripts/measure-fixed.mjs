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
  await page.waitForTimeout(700);
}
async function setView(view) {
  await page.evaluate((target) => document.querySelector(`[data-view="${target}"]`)?.click(), view);
  await page.waitForTimeout(400);
}
async function benchmark(label, seconds = 15) {
  const report = await page.evaluate(async (duration) => window.__m01Stage.runBenchmark(duration, false), seconds);
  writeFileSync(resolve(artifacts, `report-fixed-${label}.json`), JSON.stringify(report, null, 2));
  console.log(`fixed ${label}: avg=${report.frames.avgFps.toFixed(1)} p95=${report.frames.p95FrameMs.toFixed(1)}ms heap=${report.heapMb ?? "n/a"}MB`);
  return report;
}

await waitForBackend("spark");
await setView("diorama");
const sparkDiorama = await benchmark("spark-diorama");
await setView("first_person");
const sparkFirst = await benchmark("spark-first-person");

await setView("diorama");
await page.click('[data-backend="gs3d"]');
await waitForBackend("gs3d");
await setView("diorama");
const gs3dDiorama = await benchmark("gs3d-diorama");
await setView("first_person");
const gs3dFirst = await benchmark("gs3d-first-person");

writeFileSync(
  resolve(artifacts, "summary-fixed.json"),
  JSON.stringify({ generatedAt: new Date().toISOString(), sparkDiorama, sparkFirst, gs3dDiorama, gs3dFirst }, null, 2),
);
await browser.close();
console.log("fixed done");
