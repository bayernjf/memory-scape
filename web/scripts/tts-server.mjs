import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cacheRoot = resolve(webRoot, ".cache/tts");
const port = Number(process.env.M14_TTS_PORT ?? process.env.TTS_PORT ?? 5197);
const host = process.env.M14_TTS_HOST ?? "127.0.0.1";
const defaultVoice = process.env.M14_TTS_VOICE ?? "Tingting";
const defaultRate = Number(process.env.M14_TTS_RATE ?? 165);
const sayPath = process.env.M14_SAY ?? "/usr/bin/say";
const ffmpegPath = process.env.M14_FFMPEG ?? "/opt/homebrew/bin/ffmpeg";
const ffprobePath = process.env.M14_FFPROBE ?? "/opt/homebrew/bin/ffprobe";

function json(response, status, value) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
  });
  response.end(`${JSON.stringify(value)}\n`);
}

function run(command, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolvePromise({ stdout, stderr });
      else reject(new Error(`${command} exited ${code}: ${stderr.slice(0, 500)}`));
    });
    if (options.timeoutMs) {
      const timer = setTimeout(() => child.kill("SIGKILL"), options.timeoutMs);
      child.on("close", () => clearTimeout(timer));
    }
  });
}

async function probeDuration(file) {
  const { stdout } = await run(ffprobePath, [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=nw=1:nk=1",
    file,
  ]);
  const duration = Number(stdout.trim());
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("ffprobe returned an invalid duration");
  return duration;
}

function atempoChain(ratio) {
  let remaining = ratio;
  const filters = [];
  while (remaining > 2) {
    filters.push("atempo=2");
    remaining /= 2;
  }
  while (remaining < 0.5) {
    filters.push("atempo=0.5");
    remaining /= 0.5;
  }
  filters.push(`atempo=${remaining.toFixed(6)}`);
  return filters.join(",");
}

async function synthesize(text, voice, rate, targetDurationSec) {
  await mkdir(cacheRoot, { recursive: true });
  const key = createHash("sha256")
    .update(`${text}\u0000${voice}\u0000${rate}\u0000${targetDurationSec ?? ""}`)
    .digest("hex");
  const wavPath = join(cacheRoot, `${key}.wav`);
  if (existsSync(wavPath)) {
    const duration = await probeDuration(wavPath);
    return { path: wavPath, key, duration };
  }

  const temp = await mkdtemp(join(tmpdir(), "memory-scape-tts-"));
  const aiffPath = join(temp, "voice.aiff");
  const textPath = join(temp, "text.txt");
  const outPath = join(temp, "voice.wav");
  try {
    await writeFile(textPath, text, "utf8");
    await run(sayPath, ["-v", voice, "-r", String(rate), "-o", aiffPath, "-f", textPath], {
      timeoutMs: 60_000,
    });
    const sourceDuration = await probeDuration(aiffPath);
    const target =
      typeof targetDurationSec === "number" && Number.isFinite(targetDurationSec) && targetDurationSec > 0
        ? targetDurationSec
        : sourceDuration;
    const filters = [];
    if (Math.abs(sourceDuration - target) > 0.02) {
      filters.push(atempoChain(sourceDuration / target));
    }
    filters.push("apad", `atrim=0:${target.toFixed(6)}`);
    await run(ffmpegPath, [
      "-y",
      "-v",
      "error",
      "-i",
      aiffPath,
      "-af",
      filters.join(","),
      "-ar",
      "48000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      outPath,
    ]);
    await mkdir(dirname(wavPath), { recursive: true });
    await writeFile(wavPath, await readFile(outPath));
    return { path: wavPath, key, duration: target };
  } finally {
    await rm(temp, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function handleTts(request, response) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 128_000) {
      json(response, 413, { error: "request body too large" });
      return;
    }
  }
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    json(response, 400, { error: "invalid json" });
    return;
  }
  const text = typeof payload?.text === "string" ? payload.text.trim() : "";
  if (text.length === 0 || Array.from(text).length > 600) {
    json(response, 400, { error: "text must be 1-600 characters" });
    return;
  }
  const voice = typeof payload.voice === "string" && payload.voice.trim() ? payload.voice.trim() : defaultVoice;
  const rate = Number(payload.rate);
  const safeRate = Number.isFinite(rate) && rate >= 80 && rate <= 320 ? rate : defaultRate;
  const targetDurationSec = Number(payload.targetDurationSec);
  const target =
    Number.isFinite(targetDurationSec) && targetDurationSec > 0 ? Math.min(targetDurationSec, 20) : undefined;

  try {
    const result = await synthesize(text, voice, safeRate, target);
    const bytes = await readFile(result.path);
    response.writeHead(200, {
      "content-type": "audio/wav",
      "content-length": bytes.byteLength,
      "x-tts-hash": result.key,
      "x-tts-duration": String(result.duration),
      "x-tts-voice": voice,
      "cache-control": "public, max-age=31536000, immutable",
      "access-control-allow-origin": "*",
    });
    response.end(bytes);
  } catch (error) {
    console.error("[tts]", error instanceof Error ? error.message : error);
    json(response, 503, { error: "local TTS unavailable" });
  }
}

const server = createServer((request, response) => {
  if (request.method === "OPTIONS") {
    response.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "access-control-allow-headers": "content-type",
    });
    response.end();
    return;
  }
  if (request.method === "GET" && request.url === "/api/health") {
    json(response, 200, { ok: true, engine: "macos-say", voice: defaultVoice, sayPath, ffmpegPath, ffprobePath });
    return;
  }
  if (request.method === "POST" && request.url === "/api/tts") {
    void handleTts(request, response);
    return;
  }
  json(response, 404, { error: "not found" });
});

server.listen(port, host, () => {
  console.log(`[tts] http://${host}:${port} · cache ${cacheRoot}`);
});

function shutdown() {
  server.close(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
