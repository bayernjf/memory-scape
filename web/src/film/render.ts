import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { chooseFilmCodecs } from "./codecs";
import { createSourceCard, provenanceSummary } from "./card";
import type { FilmArtifacts, FilmAudioTrack, FilmManifest, FilmRenderOptions } from "./types";

const WIDTH = 1920;
const HEIGHT = 1080;
const FPS = 30;
const END_CARD_SEC = 2;
const AUDIO_CHUNK_FRAMES = 4800;

function sleep(ms = 0): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
}

async function encodeAudioTrack(
  audio: FilmAudioTrack,
  encoder: AudioEncoder,
  onProgress: FilmRenderOptions["onProgress"],
): Promise<void> {
  let offset = 0;
  while (offset < audio.samples.length) {
    const end = Math.min(offset + AUDIO_CHUNK_FRAMES, audio.samples.length);
    const chunk = audio.samples.slice(offset, end);
    const data = new AudioData({
      format: "f32-planar",
      sampleRate: audio.sampleRate,
      numberOfFrames: chunk.length,
      numberOfChannels: 1,
      timestamp: Math.round((offset / audio.sampleRate) * 1_000_000),
      data: chunk,
    });
    encoder.encode(data);
    data.close();
    offset = end;
    if (encoder.encodeQueueSize > 12) await sleep(0);
    onProgress?.({
      phase: "audio",
      current: offset,
      total: audio.samples.length,
      message: "编码旁白音轨",
    });
  }
  await encoder.flush();
}

export async function renderFilm(options: FilmRenderOptions): Promise<FilmArtifacts> {
  const { story, sources, audio, runtime, voice, onProgress } = options;
  const storyDurationSec = story.shots.reduce((sum, shot) => sum + shot.durationSec, 0);
  if (storyDurationSec < 55 || storyDurationSec > 65) {
    throw new Error(`故事时长 ${storyDurationSec}s 不在 55–65s`);
  }
  const endCardSec = Math.min(END_CARD_SEC, storyDurationSec);
  const codecs = await chooseFilmCodecs(WIDTH, HEIGHT);

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: codecs.video,
      width: WIDTH,
      height: HEIGHT,
      frameRate: FPS,
    },
    audio: {
      codec: codecs.audio,
      numberOfChannels: 1,
      sampleRate: audio.sampleRate,
    },
    fastStart: "in-memory",
    firstTimestampBehavior: "offset",
  });

  let encoderError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (error) => {
      encoderError = error;
    },
  });
  videoEncoder.configure({
    codec: codecs.videoEncoderCodec,
    width: WIDTH,
    height: HEIGHT,
    bitrate: 4_000_000,
    framerate: FPS,
    ...(codecs.video === "avc" ? { avc: { format: "avc" as const } } : {}),
  });

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (error) => {
      encoderError = error;
    },
  });
  audioEncoder.configure({
    codec: codecs.audioEncoderCodec,
    sampleRate: audio.sampleRate,
    numberOfChannels: 1,
    bitrate: 128_000,
  });

  try {
    onProgress?.({
      phase: "audio",
      current: 0,
      total: audio.samples.length,
      message: "编码旁白音轨",
    });
    await encodeAudioTrack(audio, audioEncoder, onProgress);

    const canvas = runtime.beginFilmRender();
    const endCard = createSourceCard(sources, story.title, WIDTH, HEIGHT);
    const totalFrames = Math.round(storyDurationSec * FPS);
    const endCardStart = storyDurationSec - endCardSec;
    let frameIndex = 0;
    let coverPromise: Promise<Blob | null> | null = null;

    try {
      for (const shot of story.shots) {
        runtime.prepareFilmShot(shot.mode);
        const shotFrames = Math.round(shot.durationSec * FPS);
        for (let index = 0; index < shotFrames; index += 1) {
          if (encoderError) throw encoderError;
          const globalTime = frameIndex / FPS;
          const showEndCard = globalTime >= endCardStart;
          if (!showEndCard) runtime.renderFilmFrame(shot.camera, index / FPS);
          if (frameIndex === 0) coverPromise = canvasToBlob(canvas);
          const source = showEndCard ? endCard : canvas;
          const frame = new VideoFrame(source, {
            timestamp: Math.round((frameIndex / FPS) * 1_000_000),
            duration: Math.round(1_000_000 / FPS),
          });
          videoEncoder.encode(frame, { keyFrame: frameIndex % (FPS * 2) === 0 });
          frame.close();
          frameIndex += 1;
          if (videoEncoder.encodeQueueSize > 10) await sleep(0);
          if (frameIndex % 15 === 0 || frameIndex === totalFrames) {
            onProgress?.({
              phase: "video",
              current: frameIndex,
              total: totalFrames,
              message: `渲染镜头 ${frameIndex}/${totalFrames}`,
            });
            await sleep(0);
          }
        }
      }
      if (frameIndex !== totalFrames) {
        throw new Error(`渲染帧数不匹配：${frameIndex}/${totalFrames}`);
      }
      await videoEncoder.flush();
      if (encoderError) throw encoderError;
      onProgress?.({
        phase: "mux",
        current: totalFrames,
        total: totalFrames,
        message: "封装 MP4",
      });
      muxer.finalize();
      const cover = coverPromise ? await coverPromise : null;
      const createdAt = new Date().toISOString();
      const filmId = crypto.randomUUID();
      const manifest: FilmManifest = {
        schemaVersion: "0.1.0",
        generatedBy: "memory-scape/m1.4",
        filmId,
        storyId: story.id,
        sceneId: story.sceneId,
        title: story.title,
        createdAt,
        durationSec: storyDurationSec,
        storyDurationSec,
        endCardSec,
        fps: FPS,
        resolution: { width: WIDTH, height: HEIGHT },
        codecs,
        audio: {
          provider: "local-macos-say",
          sampleRate: audio.sampleRate,
          channels: 1,
          segments: audio.segments,
        },
        shots: story.shots,
        sources,
      };
      const provenance = {
        schemaVersion: "0.1.0",
        generatedBy: "memory-scape/m1.4",
        filmId,
        createdAt,
        counts: {
          shots: story.shots.length,
          sources: sources.length,
          durationSec: storyDurationSec,
        },
        summary: provenanceSummary(sources),
        codecs,
        tts: { provider: "local-macos-say", voice, segments: audio.segments },
        sources,
      };
      return {
        video: new Blob([target.buffer], { type: "video/mp4" }),
        cover,
        manifest,
        provenance,
        story,
      };
    } finally {
      runtime.endFilmRender();
    }
  } finally {
    if (audioEncoder.state !== "closed") audioEncoder.close();
    if (videoEncoder.state !== "closed") videoEncoder.close();
  }
}

export { END_CARD_SEC, FPS, HEIGHT, WIDTH };
