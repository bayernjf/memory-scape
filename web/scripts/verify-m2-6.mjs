import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webRoot, "..");
const artifacts = resolve(webRoot, "artifacts");
const port = Number(process.env.M26_PORT ?? 5196);
const baseUrl = process.env.M26_URL ?? `http://127.0.0.1:${port}/`;
const scene = process.env.M26_SCENE ?? "/scenes/playroom-1p2m/";
const chromePath =
  process.env.M26_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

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

async function seedEra(page, placeId, era, config) {
  return page.evaluate(
    async ({ placeId: targetPlace, era: targetEra, config: targetConfig }) => {
      if (!window.__m2 || !window.__m03) throw new Error("test hooks missing");
      await window.__m2.loadPlace(targetPlace, targetEra);
      window.__m02?.setView("diorama");
      const objects = [];
      for (let index = 0; index < targetConfig.objects; index += 1) {
        const object = window.__m03.addObject(index % 2 === 0 ? "box" : "cylinder");
        if (object !== null) {
          window.__m03.setTransform(object.id, {
            position: [index * 0.35 - 1.2, 0.15, (index % 3) * 0.3 - 0.4],
            rotation: [0, index * 18, 0],
            scale: [0.4, 0.4, 0.4],
          });
          objects.push(object);
        }
      }
      const memories = [];
      for (let index = 0; index < targetConfig.memories; index += 1) {
        const object = objects[index % Math.max(1, objects.length)];
        const memory = window.__m03.addMemory({
          title: `${targetEra} 的记忆 ${index + 1}`,
          body: `${targetEra} 年，这张${object?.name ?? "桌子"}旁边发生过一件小事。`,
          year: Number(targetEra),
          provenance: "user_oral",
          sourceQuote: `我记得 ${targetEra} 年那会儿，就是在这张${object?.name ?? "桌子"}旁边。`,
          ...(object === undefined ? {} : { objectId: object.id }),
        });
        if (memory !== null) {
          window.__m03.setMemoryStatus(memory.id, "confirmed");
          memories.push(memory);
        }
      }
      let storyStatus = null;
      if (targetConfig.story && memories.length >= 3) {
        const story = window.__m03.generateStory(memories.map((memory) => memory.id), 60);
        if (story !== null) {
          window.__m03.confirmStory();
          storyStatus = window.__m03.story()?.status ?? null;
        }
      }
      await window.__m03.flush();
      return {
        projectKey: window.__m2.current()?.projectKey ?? null,
        counts: window.__m03.counts(),
        storyStatus,
      };
    },
    { placeId, era, config },
  );
}

async function main() {
  if (!process.env.M26_URL) {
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
    () => Boolean(window.__m02 && window.__m2 && window.__m03 && window.__brain),
    undefined,
    { timeout: 180_000 },
  );
  await page.waitForFunction(
    () => {
      const status = document.getElementById("status")?.textContent ?? "";
      return Boolean(status.includes("已加载") && window.__m03?.state());
    },
    undefined,
    { timeout: 180_000 },
  );

  const seed1998 = await seedEra(page, "heleli-1", "1998", {
    objects: 8,
    memories: 6,
    story: true,
  });
  const seed2026 = await seedEra(page, "heleli-1", "2026", {
    objects: 4,
    memories: 3,
    story: false,
  });
  const seedArcade = await seedEra(page, "arcade", "1998", {
    objects: 4,
    memories: 3,
    story: false,
  });
  console.log("seeded", seed1998, seed2026, seedArcade);

  const buttonEnabled = await page.locator("#brain-open").isEnabled();
  await page.evaluate(() => window.__brain.open());
  await page.waitForFunction(
    () => {
      const state = window.__brain?.state();
      return Boolean(state && state.opened && !state.loading && state.nodes > 0);
    },
    undefined,
    { timeout: 60_000 },
  );
  await page.waitForTimeout(1200);

  const canvas = await page.evaluate(() => {
    const element = document.querySelector("#brain-stage canvas");
    if (!(element instanceof HTMLCanvasElement)) return null;
    return {
      width: element.width,
      height: element.height,
      clientWidth: element.clientWidth,
      clientHeight: element.clientHeight,
    };
  });
  const opened = await page.evaluate(() => ({
    state: window.__brain?.state() ?? null,
    nodes: window.__brain?.nodes() ?? [],
  }));
  await page.screenshot({ path: resolve(artifacts, "m26-brain.png") });

  const memory = opened.nodes.find(
    (node) => node.kind === "memory" && node.era === "1998",
  );
  if (memory === undefined) throw new Error("no 1998 memory node found");
  await page.evaluate((id) => window.__brain?.select(id), memory.id);
  await page.waitForFunction(
    () => {
      const card = document.getElementById("brain-card");
      return card instanceof HTMLElement && !card.hidden;
    },
    undefined,
    { timeout: 30_000 },
  );
  const selected = await page.evaluate(() => ({
    state: window.__brain?.state() ?? null,
    title: document.querySelector("#brain-card .brain-card-title")?.textContent ?? "",
    body: document.querySelector("#brain-card .brain-card-body")?.textContent ?? "",
    action: document.querySelector("#brain-card .brain-enter")?.textContent ?? "",
  }));
  await page.waitForTimeout(500);
  await page.screenshot({ path: resolve(artifacts, "m26-selected.png") });

  await page.evaluate((id) => window.__brain?.enter(id), memory.id);
  await page.waitForFunction(
    (projectKey) => window.__m2?.current()?.projectKey === projectKey,
    "shipai-heleli:heleli-1:1998",
    { timeout: 180_000 },
  );
  await page.waitForTimeout(800);
  const afterEnter = await page.evaluate(() => ({
    state: window.__brain?.state() ?? null,
    current: window.__m2?.current() ?? null,
    selectedObjectId: window.__m03?.editor.selectedObject?.id ?? null,
    counts: window.__m03?.counts() ?? null,
  }));
  await page.screenshot({ path: resolve(artifacts, "m26-entered.png") });

  await page.evaluate(() => window.__brain?.open());
  await page.waitForFunction(
    () => {
      const state = window.__brain?.state();
      return Boolean(state && state.opened && !state.loading && state.nodes > 0);
    },
    undefined,
    { timeout: 60_000 },
  );
  await page.waitForTimeout(700);
  const reopened = await page.evaluate(() => window.__brain?.state() ?? null);
  await page.screenshot({ path: resolve(artifacts, "m26-reopen.png") });
  await page.evaluate(() => window.__brain?.panel?.close());

  const checks = {
    buttonEnabled,
    opened: opened.state?.opened === true,
    hasStats:
      opened.state?.stats?.places === 2 &&
      opened.state?.stats?.eras === 3 &&
      opened.state?.stats?.objects === 16 &&
      opened.state?.stats?.memories === 12 &&
      opened.state?.stats?.stories === 1,
    hasNodes: opened.nodes.length >= 20,
    hasEdges: (opened.state?.edges ?? 0) > 0,
    canvasSized: canvas !== null && canvas.clientWidth > 800 && canvas.clientHeight > 500,
    cardVisible: selected.title.includes("1998 的记忆"),
    cardHasBody: selected.body.length > 0,
    cardAction: selected.action.includes("进入现场"),
    enteredScene: afterEnter.current?.projectKey === "shipai-heleli:heleli-1:1998",
    enteredObject: afterEnter.selectedObjectId === memory.objectId,
    brainClosedAfterEnter: afterEnter.state?.opened === false,
    reopenPreservedSelection: reopened?.selectedId === memory.id,
  };
  const pass = Object.values(checks).every(Boolean);

  const report = {
    pass,
    checks,
    checksDetail: {
      buttonEnabled,
      opened: opened.state,
      canvas,
      selected,
      afterEnter,
      reopened,
      memory,
      seed1998,
      seed2026,
      seedArcade,
    },
    screenshots: ["m26-brain.png", "m26-selected.png", "m26-entered.png", "m26-reopen.png"],
    generatedAt: new Date().toISOString(),
  };
  writeFileSync(resolve(artifacts, "report-m26-brain.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ pass, checks }, null, 2));
  if (!pass) process.exitCode = 1;
}

try {
  await main();
} finally {
  await browser?.close().catch(() => undefined);
  vite?.kill("SIGTERM");
}
