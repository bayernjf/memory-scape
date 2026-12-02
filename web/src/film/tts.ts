import type {
  FilmAudioTrack,
  FilmProgress,
  FilmSource,
  FilmTtsProvider,
  FilmTtsResult,
  FilmTtsSegment,
} from "./types";
import type { StoryPlan } from "../story/types";

export class LocalTtsProvider implements FilmTtsProvider {
  readonly id = "local-macos-say";
  private readonly endpoint: string;
  private readonly voice: string;
  private readonly rate: number;
  private readonly cache = new Map<string, FilmTtsResult>();

  constructor(endpoint = "/api/tts", voice = "Tingting", rate = 165) {
    this.endpoint = endpoint;
    this.voice = voice;
    this.rate = rate;
  }

  async synthesize(text: string, targetDurationSec: number): Promise<FilmTtsResult> {
    const key = `${this.voice}\u0000${this.rate}\u0000${targetDurationSec}\u0000${text}`;
    const cached = this.cache.get(key);
    if (cached) return cached;

    const response = await fetch(this.endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        text,
        voice: this.voice,
        rate: this.rate,
        targetDurationSec,
      }),
    });
    if (!response.ok) {
      throw new Error(`旁白合成失败（HTTP ${response.status}）`);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const result: FilmTtsResult = {
      bytes,
      mime: response.headers.get("content-type") ?? "audio/wav",
      hash: response.headers.get("x-tts-hash") ?? "",
      voice: response.headers.get("x-tts-voice") ?? this.voice,
      durationSec: Number(response.headers.get("x-tts-duration")) || targetDurationSec,
    };
    this.cache.set(key, result);
    return result;
  }
}

function audioContext(sampleRate: number): AudioContext {
  const Context = window.AudioContext;
  if (!Context) throw new Error("浏览器不支持 AudioContext");
  return new Context({ sampleRate });
}

export async function buildNarrationTrack(
  story: StoryPlan,
  provider: FilmTtsProvider,
  onProgress?: (progress: FilmProgress) => void,
): Promise<FilmAudioTrack> {
  const sampleRate = 48_000;
  const totalSamples = Math.round(
    story.shots.reduce((sum, shot) => sum + shot.durationSec, 0) * sampleRate,
  );
  const samples = new Float32Array(totalSamples);
  const segments: FilmTtsSegment[] = [];
  const context = audioContext(sampleRate);
  let cursor = 0;

  try {
    for (let index = 0; index < story.shots.length; index += 1) {
      const shot = story.shots[index];
      if (!shot) continue;
      const result = await provider.synthesize(shot.narration.text, shot.durationSec);
      const buffer = await context.decodeAudioData(result.bytes.slice().buffer);
      const start = cursor;
      const targetLength = Math.round(shot.durationSec * sampleRate);
      const channel = buffer.getChannelData(0);
      const copyLength = Math.min(targetLength, channel.length, samples.length - start);
      if (copyLength > 0) samples.set(channel.subarray(0, copyLength), start);
      segments.push({
        shotId: shot.id,
        hash: result.hash,
        voice: result.voice,
        bytes: result.bytes.byteLength,
        durationSec: shot.durationSec,
      });
      cursor += targetLength;
      onProgress?.({
        phase: "tts",
        current: index + 1,
        total: story.shots.length,
        message: `旁白 ${index + 1}/${story.shots.length} 已就绪`,
      });
    }
  } finally {
    await context.close().catch(() => undefined);
  }

  onProgress?.({
    phase: "audio",
    current: story.shots.length,
    total: story.shots.length,
    message: "旁白音轨已拼接",
  });

  return {
    samples,
    sampleRate,
    durationSec: totalSamples / sampleRate,
    segments,
  };
}

export function buildFilmSources(story: StoryPlan, state: {
  objects: Array<{ id: string; name: string }>;
  memories: Array<{
    id: string;
    objectId: string;
    title: string;
    provenance: FilmSource["provenance"];
    sourceQuote?: string;
    body: string;
  }>;
}): FilmSource[] {
  const memories = new Map(state.memories.map((memory) => [memory.id, memory]));
  const seen = new Set<string>();
  const sources: FilmSource[] = [];
  for (const shot of story.shots) {
    for (const memoryId of shot.memoryRefs) {
      if (seen.has(memoryId)) continue;
      seen.add(memoryId);
      const memory = memories.get(memoryId);
      if (!memory) continue;
      sources.push({
        memoryId,
        objectId: memory.objectId,
        title: memory.title,
        provenance: memory.provenance,
        quote: memory.sourceQuote ?? memory.body,
      });
    }
  }
  return sources;
}
