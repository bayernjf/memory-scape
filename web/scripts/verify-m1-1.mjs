import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webRoot, "..");
const artifacts = resolve(webRoot, "artifacts");
const port = Number(process.env.M11_PORT ?? 5194);
const scene = process.env.M11_SCENE ?? "/scenes/playroom-1p2m/";
const baseUrl = process.env.M11_URL ?? `http://127.0.0.1:${port}/`;
const chromePath =
  process.env.M11_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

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
  if (!process.env.M11_URL) {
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
        body: `第 ${index + 1} 条记忆`,
        year: 1990 + index,
      });
      if (!entry) throw new Error(`addMemory failed at ${index}`);
      memoryIds.push(entry.id);
    }
    await api.flush();
    return { objectIds, memoryIds, counts: api.counts() };
  });
  console.log("seeded:", JSON.stringify(seeded.counts));

  const confirmed = await page.evaluate(async (memoryIds) => {
    const api = window.__m03;
    if (!api) throw new Error("__m03 missing");
    for (const id of memoryIds) api.setMemoryStatus(id, "confirmed");
    await api.flush();
    return {
      confirmed: api.confirmed(),
      history: api.history(),
      statuses: api.state()?.memories.map((memory) => memory.status),
    };
  }, seeded.memoryIds);
  console.log("confirmed:", confirmed.confirmed);

  const undoConfirm = await page.evaluate(() => {
    const api = window.__m03;
    if (!api) throw new Error("__m03 missing");
    api.undo();
    return { confirmed: api.confirmed(), history: api.history() };
  });

  const redoConfirm = await page.evaluate(() => {
    const api = window.__m03;
    if (!api) throw new Error("__m03 missing");
    api.redo();
    return { confirmed: api.confirmed(), history: api.history() };
  });

  await page.evaluate(() => window.__m02?.setView("first_person"));
  await new Promise((resolveWait) => setTimeout(resolveWait, 1200));

  const firstPerson = await page.evaluate(async (objectId) => {
    const api = window.__m03;
    if (!api) throw new Error("__m03 missing");
    api.select(objectId);

    let addBlocked = false;
    let addMessage = "";
    try {
      api.addObject("box");
    } catch (error) {
      addBlocked = true;
      addMessage = error instanceof Error ? error.message : String(error);
    }

    let transformBlocked = false;
    let transformMessage = "";
    const state = api.state();
    const object = state?.objects.find((entry) => entry.id === objectId);
    if (object) {
      try {
        api.setTransform(objectId, {
          ...object.transform,
          position: [object.transform.position[0] + 1, object.transform.position[1], object.transform.position[2]],
        });
      } catch (error) {
        transformBlocked = true;
        transformMessage = error instanceof Error ? error.message : String(error);
      }
    }

    const entry = api.addMemory({
      objectId,
      title: "第一人称补记",
      body: "走到书架前想起来的细节",
      year: 2003,
    });
    if (!entry) throw new Error("first-person addMemory failed");
    api.setMemoryStatus(entry.id, "confirmed");

    return {
      viewMode: api.editor.viewMode,
      addBlocked,
      addMessage,
      transformBlocked,
      transformMessage,
      memoryId: entry.id,
      counts: api.counts(),
      confirmed: api.confirmed(),
      objectInputsDisabled:
        document.getElementById("object-x")?.disabled === true &&
        document.getElementById("object-name")?.disabled === true,
      addObjectButtonDisabled:
        document.querySelector("[data-add-object]")?.disabled === true,
      memoryAddEnabled: document.getElementById("memory-add")?.disabled === false,
    };
  }, seeded.objectIds[0]);
  console.log("first-person:", JSON.stringify(firstPerson.counts), "confirmed", firstPerson.confirmed);

  await page.evaluate(() => {
    document.getElementById("memory-hint")?.scrollIntoView({ block: "center" });
  });
  await page.screenshot({ path: resolve(artifacts, "m11-first-person.png") });

  const undone = await page.evaluate(() => {
    const api = window.__m03;
    if (!api) throw new Error("__m03 missing");
    api.undo();
    const afterDraft = { confirmed: api.confirmed(), counts: api.counts() };
    api.undo();
    const afterRemove = { confirmed: api.confirmed(), counts: api.counts() };
    return { afterDraft, afterRemove, history: api.history() };
  });

  const redone = await page.evaluate(() => {
    const api = window.__m03;
    if (!api) throw new Error("__m03 missing");
    api.redo();
    api.redo();
    return { confirmed: api.confirmed(), counts: api.counts() };
  });

  await page.evaluate(() => window.__m02?.setView("diorama"));
  await new Promise((resolveWait) => setTimeout(resolveWait, 600));
  await page.evaluate((objectId) => {
    const api = window.__m03;
    if (!api) throw new Error("__m03 missing");
    api.select(objectId);
    document.getElementById("panel")?.scrollTo({ top: 0, behavior: "instant" });
  }, seeded.objectIds[0]);
  await new Promise((resolveWait) => setTimeout(resolveWait, 300));
  await page.screenshot({ path: resolve(artifacts, "m11-history.png") });

  await page.evaluate(() => {
    document.getElementById("storage-count")?.scrollIntoView({ block: "center" });
  });
  await page.screenshot({ path: resolve(artifacts, "m11-diorama.png") });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => Boolean(window.__m03 && window.__m03.counts().objects === 20),
    undefined,
    { timeout: 180_000 },
  );

  const restored = await page.evaluate((memoryId) => {
    const api = window.__m03;
    if (!api) throw new Error("__m03 missing after reload");
    const memory = api.state()?.memories.find((entry) => entry.id === memoryId);
    return {
      counts: api.counts(),
      confirmed: api.confirmed(),
      memory: memory ? { title: memory.title, status: memory.status } : null,
      canUndo: api.canUndo(),
      history: api.history(),
    };
  }, firstPerson.memoryId);

  const checks = {
    seededObjects: seeded.counts.objects,
    seededMemories: seeded.counts.memories,
    confirmedAfterSeed: confirmed.confirmed,
    statusesAllConfirmed: (confirmed.statuses ?? []).every((status) => status === "confirmed"),
    historyDepthAfterSeed: confirmed.history.undoDepth,
    undoConfirmed: undoConfirm.confirmed,
    redoConfirmConfirmed: redoConfirm.confirmed,
    firstPersonMode: firstPerson.viewMode === "first_person",
    objectAddBlocked: firstPerson.addBlocked,
    transformBlocked: firstPerson.transformBlocked,
    firstPersonObjects: firstPerson.counts.objects,
    firstPersonMemories: firstPerson.counts.memories,
    firstPersonConfirmed: firstPerson.confirmed,
    objectInputsDisabled: firstPerson.objectInputsDisabled,
    addObjectButtonDisabled: firstPerson.addObjectButtonDisabled,
    memoryAddEnabled: firstPerson.memoryAddEnabled,
    undoToDraftConfirmed: undone.afterDraft.confirmed,
    undoToDraftMemories: undone.afterDraft.counts.memories,
    undoToRemoveMemories: undone.afterRemove.counts.memories,
    redoConfirmed: redone.confirmed,
    redoMemories: redone.counts.memories,
    reloadObjects: restored.counts.objects,
    reloadMemories: restored.counts.memories,
    reloadConfirmed: restored.confirmed,
    reloadMemoryStatus: restored.memory?.status ?? null,
    reloadHistoryCleared: restored.canUndo === false && restored.history.undoDepth === 0,
  };

  const pass =
    checks.seededObjects === 20 &&
    checks.seededMemories === 10 &&
    checks.confirmedAfterSeed === 10 &&
    checks.statusesAllConfirmed &&
    checks.undoConfirmed === 9 &&
    checks.redoConfirmConfirmed === 10 &&
    checks.firstPersonMode &&
    checks.objectAddBlocked &&
    checks.transformBlocked &&
    checks.firstPersonMemories === 11 &&
    checks.firstPersonConfirmed === 11 &&
    checks.objectInputsDisabled &&
    checks.addObjectButtonDisabled &&
    checks.memoryAddEnabled &&
    checks.undoToDraftConfirmed === 10 &&
    checks.undoToDraftMemories === 11 &&
    checks.undoToRemoveMemories === 10 &&
    checks.redoConfirmed === 11 &&
    checks.redoMemories === 11 &&
    checks.reloadObjects === 20 &&
    checks.reloadMemories === 11 &&
    checks.reloadConfirmed === 11 &&
    checks.reloadMemoryStatus === "confirmed" &&
    checks.reloadHistoryCleared;

  const report = {
    createdAt: new Date().toISOString(),
    scene,
    checks,
    messages: {
      objectAddBlocked: firstPerson.addMessage,
      transformBlocked: firstPerson.transformMessage,
    },
    userAgent: await page.evaluate(() => navigator.userAgent),
    pass,
  };

  writeFileSync(resolve(artifacts, "report-m11-editor.json"), `${JSON.stringify(report, null, 2)}\n`);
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
