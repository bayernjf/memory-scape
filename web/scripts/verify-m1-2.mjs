import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webRoot, "..");
const artifacts = resolve(webRoot, "artifacts");
const port = Number(process.env.M12_PORT ?? 5195);
const scene = process.env.M12_SCENE ?? "/scenes/playroom-1p2m/";
const baseUrl = process.env.M12_URL ?? `http://127.0.0.1:${port}/`;
const chromePath =
  process.env.M12_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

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
  if (!process.env.M12_URL) {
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
    () => Boolean(window.__m03 && window.__m12 && window.__m02?.metrics().loadMs > 0),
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
        body: `第 ${index + 1} 条已确认记忆`,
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

  await page.evaluate((objectId) => {
    window.__m03?.select(objectId);
  }, seeded.objectIds[0]);
  await page.waitForFunction(() => document.getElementById("interview-start")?.disabled === false);
  await page.evaluate(() => document.getElementById("interview-start")?.click());
  await page.waitForSelector("#interview-dialog[open]");
  await page.waitForFunction(() => Boolean(window.__m12?.state().question));

  const opening = await page.evaluate(() => {
    const state = window.__m12?.state();
    return {
      open: state?.open,
      provider: state?.provider,
      question: state?.question,
      objectId: state?.objectId,
      counts: window.__m03?.counts(),
    };
  });
  console.log("opening question:", opening.question);

  const answer =
    "冬天就用那个铝锅烧水，旁边放把蒲扇，1998 年冬天特别冷。";
  await page.evaluate((text) => {
    const input = document.getElementById("interview-answer");
    if (input instanceof HTMLTextAreaElement) input.value = text;
    document.getElementById("interview-send")?.click();
  }, answer);
  await page.waitForSelector("#interview-preview:not([hidden])", { timeout: 15_000 });

  const extracted = await page.evaluate(() => {
    const state = window.__m12?.state();
    const title = document.getElementById("interview-draft-title");
    const quote = document.getElementById("interview-quote");
    const confidence = document.getElementById("interview-confidence");
    return {
      draft: state?.draft,
      title: title instanceof HTMLInputElement ? title.value : null,
      quote: quote?.textContent ?? null,
      confidence: confidence?.textContent ?? null,
      countsBeforeConfirm: window.__m03?.counts(),
      memories: window.__m03?.state()?.memories.length,
    };
  });
  console.log("extracted:", JSON.stringify(extracted.draft));
  await page.screenshot({ path: resolve(artifacts, "m12-interview.png") });

  await page.evaluate(() => document.getElementById("interview-confirm")?.click());
  await page.waitForFunction(() => window.__m03?.counts().memories === 11, undefined, {
    timeout: 15_000,
  });
  await page.waitForFunction(() => window.__m12?.state().turn === 1, undefined, {
    timeout: 15_000,
  });
  await page.waitForFunction(() => Boolean(window.__m12?.state().question), undefined, {
    timeout: 15_000,
  });

  const confirmed = await page.evaluate(() => {
    const state = window.__m03?.state();
    const memory = state?.memories.find((entry) => entry.sourceQuote);
    return {
      memory: memory
        ? {
            id: memory.id,
            title: memory.title,
            body: memory.body,
            year: memory.year,
            status: memory.status,
            provenance: memory.provenance,
            sourceQuote: memory.sourceQuote,
          }
        : null,
      confirmed: window.__m03?.confirmed(),
      counts: window.__m03?.counts(),
      nextQuestion: window.__m12?.state().question,
      turn: window.__m12?.state().turn,
    };
  });
  console.log("confirmed:", JSON.stringify(confirmed));
  await page.screenshot({ path: resolve(artifacts, "m12-confirmed.png") });

  await page.evaluate(() => window.__m03?.flush());
  await page.evaluate(() => document.getElementById("interview-end")?.click());
  await page.waitForFunction(() => !document.getElementById("interview-dialog")?.hasAttribute("open"));

  await page.evaluate((input) => {
    window.__m03?.select(input.objectId);
    const item = document.querySelector(`[data-memory-id="${input.memoryId}"]`);
    if (item instanceof HTMLElement) item.click();
  }, { objectId: seeded.objectIds[0], memoryId: confirmed.memory?.id ?? "" });
  await page.waitForSelector("#memory-quote:not([hidden])");
  const panelQuote = await page.evaluate(() => ({
    quote: document.getElementById("memory-quote-text")?.textContent ?? null,
    hint: document.getElementById("memory-hint")?.textContent ?? null,
  }));
  await page.screenshot({ path: resolve(artifacts, "m12-source-quote.png") });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__m03?.counts().objects === 20, undefined, {
    timeout: 180_000,
  });
  const restored = await page.evaluate(() => {
    const state = window.__m03?.state();
    const memory = state?.memories.find((entry) => entry.sourceQuote);
    return {
      counts: window.__m03?.counts(),
      confirmed: window.__m03?.confirmed(),
      memory: memory
        ? {
            title: memory.title,
            body: memory.body,
            year: memory.year,
            status: memory.status,
            provenance: memory.provenance,
            sourceQuote: memory.sourceQuote,
          }
        : null,
    };
  });
  console.log("restored:", JSON.stringify(restored));

  await page.evaluate(() => window.__m02?.setView("first_person"));
  await new Promise((resolveWait) => setTimeout(resolveWait, 1200));
  await page.evaluate((objectId) => window.__m03?.select(objectId), seeded.objectIds[1]);
  await page.waitForFunction(() => document.getElementById("interview-start")?.disabled === false);
  await page.evaluate(() => document.getElementById("interview-start")?.click());
  await page.waitForSelector("#interview-dialog[open]");
  await page.waitForFunction(() => Boolean(window.__m12?.state().question));

  const firstPersonQuestion = await page.evaluate(() => ({
    question: window.__m12?.state().question,
    mode: window.__m02?.metrics().mode,
    counts: window.__m03?.counts(),
  }));

  await page.evaluate(() => {
    const input = document.getElementById("interview-answer");
    if (input instanceof HTMLTextAreaElement) {
      input.value = "夏天傍晚搬个小凳子坐在门口，邻居会端来一碗绿豆汤。";
    }
    document.getElementById("interview-send")?.click();
  });
  await page.waitForSelector("#interview-preview:not([hidden])", { timeout: 15_000 });
  const firstPersonDraft = await page.evaluate(() => window.__m12?.state().draft);
  await page.evaluate(() => document.getElementById("interview-confirm")?.click());
  await page.waitForFunction(() => window.__m03?.counts().memories === 12, undefined, {
    timeout: 15_000,
  });
  await page.evaluate(() => window.__m03?.flush());
  const firstPersonConfirmed = await page.evaluate(() => ({
    counts: window.__m03?.counts(),
    confirmed: window.__m03?.confirmed(),
    memories: window.__m03
      ?.state()
      ?.memories.filter((entry) => entry.objectId === window.__m03?.state()?.objects[1]?.id)
      .map((entry) => ({
        status: entry.status,
        sourceQuote: entry.sourceQuote,
        provenance: entry.provenance,
      })),
  }));
  await page.screenshot({ path: resolve(artifacts, "m12-first-person.png") });

  const checks = {
    seededObjects: seeded.counts.objects,
    seededMemories: seeded.counts.memories,
    seededConfirmed: seeded.confirmed,
    openingProvider: opening.provider,
    openingQuestionHasObject: opening.question?.includes("盒子 1") ?? false,
    openingCounts: opening.counts,
    extractedQuote: extracted.draft?.sourceQuote ?? null,
    quoteIsExactAnswer: extracted.draft?.sourceQuote === answer,
    extractedYear: extracted.draft?.year ?? null,
    memoriesBeforeConfirm: extracted.countsBeforeConfirm?.memories ?? null,
    confirmedStatus: confirmed.memory?.status ?? null,
    confirmedProvenance: confirmed.memory?.provenance ?? null,
    confirmedSourceQuote: confirmed.memory?.sourceQuote ?? null,
    confirmedCountAfter: confirmed.confirmed,
    memoriesAfter: confirmed.counts.memories,
    nextQuestion: confirmed.nextQuestion,
    nextQuestionHasLatestTitle: confirmed.nextQuestion?.includes("铝锅") ?? false,
    reloadMemories: restored.counts.memories,
    reloadConfirmed: restored.confirmed,
    panelQuote: panelQuote.quote,
    panelQuoteMatches: panelQuote.quote === answer,
    reloadSourceQuote: restored.memory?.sourceQuote ?? null,
    reloadStatus: restored.memory?.status ?? null,
    firstPersonMode: firstPersonQuestion.mode,
    firstPersonQuestionHasObject: firstPersonQuestion.question?.includes("圆柱 2") ?? false,
    firstPersonDraftQuote: firstPersonDraft?.sourceQuote ?? null,
    firstPersonMemories: firstPersonConfirmed.counts.memories,
    firstPersonConfirmed: firstPersonConfirmed.confirmed,
    firstPersonObjectMemory: firstPersonConfirmed.memories?.[0] ?? null,
  };

  const pass =
    checks.seededObjects === 20 &&
    checks.seededMemories === 10 &&
    checks.seededConfirmed === 10 &&
    checks.openingProvider === "fixed-script" &&
    checks.openingQuestionHasObject &&
    checks.memoriesBeforeConfirm === 10 &&
    checks.quoteIsExactAnswer &&
    checks.extractedYear === 1998 &&
    checks.confirmedStatus === "confirmed" &&
    checks.confirmedProvenance === "user_oral" &&
    checks.confirmedSourceQuote === answer &&
    checks.confirmedCountAfter === 11 &&
    checks.memoriesAfter === 11 &&
    checks.nextQuestionHasLatestTitle &&
    checks.reloadMemories === 11 &&
    checks.reloadConfirmed === 11 &&
    checks.panelQuoteMatches &&
    checks.reloadSourceQuote === answer &&
    checks.reloadStatus === "confirmed" &&
    checks.firstPersonMode === "first_person" &&
    checks.firstPersonQuestionHasObject &&
    checks.firstPersonDraftQuote !== null &&
    checks.firstPersonMemories === 12 &&
    checks.firstPersonConfirmed === 12 &&
    checks.firstPersonObjectMemory?.status === "confirmed" &&
    checks.firstPersonObjectMemory?.provenance === "user_oral";

  const report = {
    createdAt: new Date().toISOString(),
    scene,
    checks,
    pass,
  };
  writeFileSync(resolve(artifacts, "report-m12-interview.json"), `${JSON.stringify(report, null, 2)}\n`);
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
