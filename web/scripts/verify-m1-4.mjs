import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webRoot, "..");
const artifacts = resolve(webRoot, "artifacts");
const port = Number(process.env.M14_PORT ?? 5198);
const ttsPort = Number(process.env.M14_TTS_PORT ?? 5197);
const scene = process.env.M14_SCENE ?? "/scenes/playroom-1p2m/";
const baseUrl = process.env.M14_URL ?? `http://127.0.0.1:${port}/`;
const chromePath =
  process.env.M14_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ffprobe = process.env.FFPROBE ?? "/opt/homebrew/bin/ffprobe";

mkdirSync(artifacts, { recursive: true });

let vite = null;
let tts = null;
let browser = null;

async function waitForServer(url, label) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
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

function probe(file) {
  const raw = execFileSync(ffprobe, [
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    file,
  ]);
  return JSON.parse(String(raw));
}

async function saveDownload(page, selector, fallbackUrlGetter, filePath) {
  const downloadPromise = page.waitForEvent("download", { timeout: 15_000 }).catch(() => null);
  await page.click(selector);
  const download = await downloadPromise;
  if (download) {
    await download.saveAs(filePath);
    return "download-event";
  }
  const base64 = await page.evaluate(async (getter) => {
    const url = new Function(`return (${getter})()`)();
    const response = await fetch(url);
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = "";
    for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
    return btoa(binary);
  }, fallbackUrlGetter);
  writeFileSync(filePath, Buffer.from(base64, "base64"));
  return "blob-fetch";
}

async function main() {
  if (!process.env.M14_URL) {
    tts = spawn(process.execPath, [resolve(webRoot, "scripts/tts-server.mjs")], {
      cwd: repoRoot,
      env: { ...process.env, M14_TTS_PORT: String(ttsPort) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    tts.stderr.on("data", (chunk) => process.stderr.write(`[tts] ${chunk}`));
    await waitForServer(`http://127.0.0.1:${ttsPort}/api/health`, "tts");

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
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
  page.on("console", (message) => {
    if (message.type() === "error") console.log("[page:error]", message.text());
  });
  page.on("pageerror", (error) => console.log("[page:exception]", error.message));

  const target = new URL(baseUrl);
  target.searchParams.set("scene", scene);
  console.log(`opening ${target.href}`);
  await page.goto(target.href, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () =>
      Boolean(window.__m03 && window.__m13 && window.__m14 && window.__m02?.metrics().loadMs > 0),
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
        body: `第 ${index + 1} 条已确认记忆，冬天用来烧水。窗边总有一层白汽。`,
        year: 1990 + index,
        provenance: index === 1 ? "ai_reconstructed" : "user_oral",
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
  await page.evaluate(() => document.getElementById("story-generate")?.click());
  await page.waitForFunction(() => window.__m03?.story() !== null, undefined, { timeout: 15_000 });
  await page.evaluate(() => document.getElementById("story-confirm")?.click());
  await page.waitForFunction(() => window.__m03?.story()?.status === "ready", undefined, {
    timeout: 15_000,
  });
  const story = await page.evaluate(() => window.__m03?.story());
  const storyDuration = story?.shots.reduce((sum, shot) => sum + shot.durationSec, 0) ?? 0;
  console.log(
    "story:",
    JSON.stringify({
      shots: story?.shots.length,
      duration: storyDuration,
      modes: story?.shots.map((shot) => shot.mode),
      status: story?.status,
    }),
  );

  await page.evaluate(() => document.getElementById("story-close")?.click());
  await page.waitForFunction(() => !document.getElementById("story-dialog")?.hasAttribute("open"));
  await page.waitForFunction(() => document.getElementById("film-open")?.disabled === false);
  await page.evaluate(() => document.getElementById("film-open")?.click());
  await page.waitForSelector("#film-dialog[open]");
  await page.waitForFunction(() => document.getElementById("film-export")?.disabled === false);

  const before = await page.evaluate(() => window.__m14?.state());
  await page.screenshot({ path: resolve(artifacts, "m14-film-dialog.png") });
  console.log("before export:", JSON.stringify({ ready: before?.storyReady, duration: before?.storyDuration }));

  const startedAt = Date.now();
  await page.evaluate(() => document.getElementById("film-export")?.click());
  await page.waitForFunction(
    () => document.getElementById("film-result")?.hidden === false,
    undefined,
    { timeout: 360_000 },
  );
  const exportMs = Date.now() - startedAt;
  console.log(`export finished in ${exportMs}ms`);
  await page.waitForTimeout(1200);
  await page.waitForFunction(
    () => {
      const video = document.getElementById("film-preview");
      return video instanceof HTMLVideoElement && video.readyState >= 1;
    },
    undefined,
    { timeout: 15_000 },
  );

  const result = await page.evaluate(() => {
    const video = document.getElementById("film-preview");
    const state = window.__m14?.state();
    return {
      state,
      video: video
        ? {
            src: video.src.slice(0, 80),
            readyState: video.readyState,
            duration: video.duration,
            videoWidth: video.videoWidth,
            videoHeight: video.videoHeight,
          }
        : null,
      meta: document.getElementById("film-meta")?.textContent,
      summary: document.getElementById("film-summary")?.textContent,
      checks: [...document.querySelectorAll(".film-check")].map((node) => node.textContent),
      error: document.getElementById("film-error")?.textContent,
    };
  });
  console.log("result:", JSON.stringify(result, null, 2));
  await page.screenshot({ path: resolve(artifacts, "m14-film-result.png") });

  const videoPath = resolve(artifacts, "m14-film.mp4");
  const manifestPath = resolve(artifacts, "m14-film.json");
  const provenancePath = resolve(artifacts, "m14-provenance.json");
  const coverPath = resolve(artifacts, "m14-cover.png");
  const videoMode = await saveDownload(
    page,
    "#film-download-video",
    () => document.getElementById("film-download-video").href,
    videoPath,
  );
  const manifestMode = await saveDownload(
    page,
    "#film-download-manifest",
    () => document.getElementById("film-download-manifest").href,
    manifestPath,
  );
  const provenanceMode = await saveDownload(
    page,
    "#film-download-provenance",
    () => document.getElementById("film-download-provenance").href,
    provenancePath,
  );
  const coverMode = await saveDownload(
    page,
    "#film-download-cover",
    () => document.getElementById("film-download-cover").href,
    coverPath,
  );

  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const provenance = JSON.parse(readFileSync(provenancePath, "utf8"));
  const media = probe(videoPath);
  if (media.format) delete media.format.filename;
  const videoStream = media.streams.find((stream) => stream.codec_type === "video");
  const audioStream = media.streams.find((stream) => stream.codec_type === "audio");
  const duration = Number(media.format?.duration);
  const modeCounts = (story?.shots ?? []).reduce((counts, shot) => {
    counts[shot.mode] = (counts[shot.mode] ?? 0) + 1;
    return counts;
  }, {});

  await page.evaluate(() => {
    const video = document.getElementById("film-preview");
    if (video) video.currentTime = Math.max(0, video.duration - 1);
  });
  await page.waitForTimeout(800);
  await page.locator("#film-preview").screenshot({ path: resolve(artifacts, "m14-endcard.png") });

  const checks = {
    seededObjects: seeded.counts.objects,
    seededMemories: seeded.counts.memories,
    seededConfirmed: seeded.confirmed,
    storyStatus: story?.status ?? null,
    storyShots: story?.shots.length ?? 0,
    storyDuration,
    storyHasDiorama: Boolean(story?.shots.some((shot) => shot.mode === "diorama")),
    storyHasFirstPerson: Boolean(story?.shots.some((shot) => shot.mode === "first_person")),
    exportButtonEnabled: before?.storyReady ?? false,
    exported: result.state?.exported ?? false,
    exportMs,
    videoPreviewReady: result.video?.readyState ?? 0,
    videoElementDuration: result.video?.duration ?? 0,
    videoPlayable:
      (result.video?.readyState ?? 0) >= 2 &&
      Math.abs((result.video?.duration ?? 0) - duration) <= 1,
    videoFileBytes: existsSync(videoPath) ? statSync(videoPath).size : 0,
    videoDuration: duration,
    durationInRange: duration >= 55 && duration <= 65,
    videoCodec: videoStream?.codec_name ?? null,
    videoWidth: videoStream?.width ?? 0,
    videoHeight: videoStream?.height ?? 0,
    videoFps: videoStream?.avg_frame_rate ?? null,
    hasVideoStream: Boolean(videoStream),
    hasAudioStream: Boolean(audioStream),
    audioCodec: audioStream?.codec_name ?? null,
    audioChannels: audioStream?.channels ?? 0,
    audioSampleRate: Number(audioStream?.sample_rate ?? 0),
    manifestDuration: manifest.durationSec,
    manifestShots: manifest.shots?.length ?? 0,
    manifestSources: manifest.sources?.length ?? 0,
    manifestAiSources: (manifest.sources ?? []).filter(
      (source) => source.provenance === "ai_reconstructed",
    ).length,
    manifestEndCardSec: manifest.endCardSec,
    provenanceSources: provenance.sources?.length ?? 0,
    provenanceAi: provenance.summary?.ai_reconstructed ?? 0,
    coverBytes: existsSync(coverPath) ? statSync(coverPath).size : 0,
    coverPng: existsSync(coverPath) && readFileSync(coverPath).subarray(0, 8).toString("hex") === "89504e470d0a1a0a",
    modeCounts,
    downloadModes: { videoMode, manifestMode, provenanceMode, coverMode },
    downloadNames: result.state?.downloadNames ?? null,
    dialogMeta: result.meta,
    error: result.error,
  };

  const pass =
    checks.storyStatus === "ready" &&
    checks.storyShots >= 5 &&
    checks.storyShots <= 7 &&
    checks.storyDuration >= 55 &&
    checks.storyDuration <= 65 &&
    checks.storyHasDiorama &&
    checks.storyHasFirstPerson &&
    checks.exported &&
    checks.videoFileBytes > 0 &&
    checks.videoPlayable &&
    checks.durationInRange &&
    checks.hasVideoStream &&
    checks.hasAudioStream &&
    checks.videoWidth === 1920 &&
    checks.videoHeight === 1080 &&
    checks.manifestDuration >= 55 &&
    checks.manifestDuration <= 65 &&
    checks.manifestSources > 0 &&
    checks.manifestAiSources > 0 &&
    checks.coverBytes > 0 &&
    checks.coverPng &&
    checks.downloadNames?.video === "film.mp4" &&
    checks.downloadNames?.manifest === "film.json" &&
    checks.downloadNames?.provenance === "provenance.json" &&
    checks.downloadNames?.cover === "cover.png" &&
    checks.error === "";

  const report = { pass, generatedAt: new Date().toISOString(), checks, manifest, provenance, media };
  writeFileSync(resolve(artifacts, "report-m14-film.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log("checks:", JSON.stringify(checks, null, 2));
  console.log(`pass=${pass}`);
  if (!pass) process.exitCode = 1;
}

try {
  await main();
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (vite) vite.kill("SIGTERM");
  if (tts) tts.kill("SIGTERM");
}
