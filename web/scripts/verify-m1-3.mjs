import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webRoot, "..");
const artifacts = resolve(webRoot, "artifacts");
const port = Number(process.env.M13_PORT ?? 5196);
const scene = process.env.M13_SCENE ?? "/scenes/playroom-1p2m/";
const baseUrl = process.env.M13_URL ?? `http://127.0.0.1:${port}/`;
const chromePath =
  process.env.M13_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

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

async function main() {
  if (!process.env.M13_URL) {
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
    () => Boolean(window.__m03 && window.__m12 && window.__m13 && window.__m02?.metrics().loadMs > 0),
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
      objectIds.push(object.id);
    }
    const memoryIds = [];
    for (let index = 0; index < 10; index += 1) {
      const entry = api.addMemory({
        objectId: objectIds[index],
        title: `旧记忆 ${index + 1}`,
        body: `第 ${index + 1} 条已确认记忆，冬天用来烧水。`,
        year: 1990 + index,
      });
      if (!entry) throw new Error(`addMemory failed at ${index}`);
      memoryIds.push(entry.id);
    }
    for (const id of memoryIds) api.setMemoryStatus(id, "confirmed");
    await api.flush();
    return { objectIds, memoryIds, counts: api.counts(), confirmed: api.confirmed() };
  });
  console.log("seeded:", JSON.stringify(seeded.counts), "confirmed", seeded.confirmed);

  await page.evaluate((objectId) => window.__m03?.select(objectId), seeded.objectIds[0]);
  await page.waitForFunction(() => document.getElementById("story-open")?.disabled === false);
  await page.evaluate(() => document.getElementById("story-open")?.click());
  await page.waitForSelector("#story-dialog[open]");
  await page.waitForFunction(() => document.querySelectorAll(".story-memory input").length === 10);

  const initial = await page.evaluate(() => {
    const panel = window.__m13?.state();
    return {
      open: panel?.open,
      selected: panel?.selected,
      story: panel?.story,
      generateDisabled: document.getElementById("story-generate")?.disabled,
      memoryChecks: document.querySelectorAll(".story-memory input").length,
    };
  });
  console.log("initial:", JSON.stringify({ open: initial.open, selected: initial.selected?.length }));

  await page.evaluate(() => document.getElementById("story-generate")?.click());
  await page.waitForFunction(() => window.__m03?.story() !== null, undefined, { timeout: 15_000 });
  await page.waitForFunction(() => document.querySelectorAll(".story-shot").length >= 5);

  const generated = await page.evaluate(() => {
    const story = window.__m03?.story();
    const panel = window.__m13?.state();
    return {
      story,
      panel,
      shotsDom: document.querySelectorAll(".story-shot").length,
      validation: document.getElementById("story-validation")?.textContent,
      statusText: document.getElementById("story-status")?.textContent,
      totalText: document.getElementById("story-total")?.textContent,
    };
  });
  const total = generated.story?.shots.reduce((sum, shot) => sum + shot.durationSec, 0) ?? 0;
  console.log("generated:", JSON.stringify({
    shots: generated.story?.shots.length,
    total,
    status: generated.story?.status,
    modes: generated.story?.shots.map((shot) => shot.mode),
  }));

  const firstPersonShot = generated.story?.shots.find((shot) => shot.mode === "first_person");
  const editedText = "新的旁白，只改这一句，其他镜头不动。";
  await page.evaluate((text) => {
    const textarea = document.querySelectorAll(".story-narration")[1];
    if (!(textarea instanceof HTMLTextAreaElement)) throw new Error("narration textarea missing");
    textarea.value = text;
    textarea.dispatchEvent(new Event("change", { bubbles: true }));
  }, editedText);
  await page.waitForFunction(() => window.__m03?.story()?.status === "draft");
  await page.waitForFunction(
    () => window.__m03?.story()?.shots[1]?.narration.text === "新的旁白，只改这一句，其他镜头不动。",
  );
  await page.screenshot({ path: resolve(artifacts, "m13-story.png") });

  const edited = await page.evaluate((memoryId) => {
    const story = window.__m03?.story();
    const memory = window.__m03?.state()?.memories.find((entry) => entry.id === memoryId);
    return {
      status: story?.status,
      text: story?.shots[1]?.narration.text,
      firstShot: story?.shots[0]?.narration.text,
      memoryBody: memory?.body,
      validation: document.getElementById("story-validation")?.textContent,
    };
  }, firstPersonShot?.memoryRefs[0] ?? "");
  console.log("edited:", JSON.stringify(edited));

  await page.evaluate(() => document.getElementById("story-confirm")?.click());
  await page.waitForFunction(() => window.__m03?.story()?.status === "ready");
  await page.waitForFunction(() => document.getElementById("story-status")?.textContent === "已确认");
  const confirmed = await page.evaluate(() => {
    const story = window.__m03?.story();
    return {
      status: story?.status,
      statusText: document.getElementById("story-status")?.textContent,
      total: story?.shots.reduce((sum, shot) => sum + shot.durationSec, 0),
      shots: story?.shots.length,
      validation: document.getElementById("story-validation")?.textContent,
    };
  });
  await page.screenshot({ path: resolve(artifacts, "m13-confirmed.png") });
  console.log("confirmed:", JSON.stringify(confirmed));

  await page.evaluate(() => window.__m03?.flush());
  await page.evaluate(() => document.getElementById("story-close")?.click());
  await page.waitForFunction(() => !document.getElementById("story-dialog")?.hasAttribute("open"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__m03?.counts().objects === 20, undefined, {
    timeout: 180_000,
  });
  await page.waitForFunction(() => window.__m03?.story() !== null, undefined, { timeout: 15_000 });

  const restored = await page.evaluate(() => {
    const story = window.__m03?.story();
    return {
      counts: window.__m03?.counts(),
      confirmed: window.__m03?.confirmed(),
      status: story?.status,
      shots: story?.shots.length,
      total: story?.shots.reduce((sum, shot) => sum + shot.durationSec, 0),
      editedText: story?.shots[1]?.narration.text,
      sceneId: story?.sceneId,
      title: story?.title,
    };
  });
  console.log("restored:", JSON.stringify(restored));

  await page.evaluate((objectId) => window.__m03?.select(objectId), seeded.objectIds[0]);
  await page.waitForFunction(() => document.getElementById("interview-start")?.disabled === false);
  await page.evaluate(() => document.getElementById("interview-start")?.click());
  await page.waitForSelector("#interview-dialog[open]");
  await page.waitForFunction(() => Boolean(window.__m12?.state().question));
  const interviewRegression = await page.evaluate(() => ({
    question: window.__m12?.state().question,
    provider: window.__m12?.state().provider,
  }));
  await page.evaluate(() => document.getElementById("interview-end")?.click());
  await page.waitForFunction(() => !document.getElementById("interview-dialog")?.hasAttribute("open"));
  await page.screenshot({ path: resolve(artifacts, "m13-restored.png") });

  const checks = {
    seededObjects: seeded.counts.objects,
    seededMemories: seeded.counts.memories,
    seededConfirmed: seeded.confirmed,
    initialSelected: initial.selected?.length ?? 0,
    initialGenerateDisabled: initial.generateDisabled ?? true,
    generatedShots: generated.story?.shots.length ?? 0,
    generatedTotal: total,
    generatedModes: generated.story?.shots.map((shot) => shot.mode) ?? [],
    generatedHasDiorama: generated.story?.shots.some((shot) => shot.mode === "diorama") ?? false,
    generatedHasFirstPerson:
      generated.story?.shots.some((shot) => shot.mode === "first_person") ?? false,
    generatedStatus: generated.story?.status ?? null,
    generatedValidation: generated.validation ?? null,
    shotsDom: generated.shotsDom,
    editedStatus: edited.status,
    editedNarration: edited.text,
    untouchedNarration: edited.firstShot,
    memoryBodyUnchanged: edited.memoryBody?.includes("冬天用来烧水") ?? false,
    editedValidation: edited.validation,
    confirmedStatus: confirmed.status,
    confirmedStatusText: confirmed.statusText,
    confirmedTotal: confirmed.total,
    confirmedShots: confirmed.shots,
    restoredObjects: restored.counts?.objects ?? 0,
    restoredMemories: restored.counts?.memories ?? 0,
    restoredConfirmed: restored.confirmed,
    restoredStatus: restored.status,
    restoredShots: restored.shots,
    restoredTotal: restored.total,
    restoredEditedText: restored.editedText,
    restoredSceneId: restored.sceneId,
    restoredTitle: restored.title,
    interviewProvider: interviewRegression.provider,
    interviewQuestionHasObject: interviewRegression.question?.includes("盒子 1") ?? false,
  };

  const pass =
    checks.seededObjects === 20 &&
    checks.seededMemories === 10 &&
    checks.seededConfirmed === 10 &&
    checks.initialSelected === 5 &&
    checks.initialGenerateDisabled === false &&
    checks.generatedShots >= 5 &&
    checks.generatedShots <= 7 &&
    checks.generatedTotal === 60 &&
    checks.generatedHasDiorama &&
    checks.generatedHasFirstPerson &&
    checks.generatedStatus === "draft" &&
    checks.generatedValidation?.includes("通过") === true &&
    checks.shotsDom === checks.generatedShots &&
    checks.editedStatus === "draft" &&
    checks.editedNarration === "新的旁白，只改这一句，其他镜头不动。" &&
    checks.memoryBodyUnchanged &&
    checks.editedValidation?.includes("通过") === true &&
    checks.confirmedStatus === "ready" &&
    checks.confirmedStatusText === "已确认" &&
    checks.confirmedTotal === 60 &&
    checks.confirmedShots === checks.generatedShots &&
    checks.restoredObjects === 20 &&
    checks.restoredMemories === 10 &&
    checks.restoredConfirmed === 10 &&
    checks.restoredStatus === "ready" &&
    checks.restoredShots === checks.generatedShots &&
    checks.restoredTotal === 60 &&
    checks.restoredEditedText === "新的旁白，只改这一句，其他镜头不动。" &&
    checks.restoredSceneId === generated.story?.sceneId &&
    checks.interviewProvider === "fixed-script" &&
    checks.interviewQuestionHasObject;

  const report = {
    createdAt: new Date().toISOString(),
    scene,
    checks,
    pass,
  };
  writeFileSync(resolve(artifacts, "report-m13-story.json"), `${JSON.stringify(report, null, 2)}\n`);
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
