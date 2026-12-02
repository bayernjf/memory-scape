import type { FilmCodecs } from "./types";

interface VideoCandidate {
  codec: string;
  mp4: FilmCodecs["video"];
}

const VIDEO_CANDIDATES: VideoCandidate[] = [
  { codec: "avc1.42001f", mp4: "avc" },
  { codec: "avc1.42E01E", mp4: "avc" },
  { codec: "avc1.640028", mp4: "avc" },
  { codec: "vp09.00.10.08", mp4: "vp9" },
];

export async function chooseFilmCodecs(width: number, height: number): Promise<FilmCodecs> {
  if (typeof VideoEncoder === "undefined" || typeof AudioEncoder === "undefined") {
    throw new Error("当前浏览器不支持 WebCodecs，无法导出 MP4");
  }

  let video: FilmCodecs | null = null;
  for (const candidate of VIDEO_CANDIDATES) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec: candidate.codec,
        width,
        height,
        bitrate: 4_000_000,
        framerate: 30,
        ...(candidate.mp4 === "avc" ? { avc: { format: "avc" as const } } : {}),
      });
      if (support.supported) {
        video = {
          video: candidate.mp4,
          videoEncoderCodec: candidate.codec,
          audio: "aac",
          audioEncoderCodec: "mp4a.40.2",
        };
        break;
      }
    } catch {
      // try the next codec
    }
  }
  if (!video) throw new Error("当前浏览器没有可用的视频编码器（H.264 / VP9）");

  for (const audio of [
    { codec: "mp4a.40.2", mp4: "aac" as const },
    { codec: "opus", mp4: "opus" as const },
  ]) {
    try {
      const support = await AudioEncoder.isConfigSupported({
        codec: audio.codec,
        sampleRate: 48_000,
        numberOfChannels: 1,
        bitrate: 128_000,
      });
      if (support.supported) {
        return { ...video, audio: audio.mp4, audioEncoderCodec: audio.codec };
      }
    } catch {
      // try the next codec
    }
  }
  throw new Error("当前浏览器没有可用的音频编码器（AAC / Opus）");
}

export function describeCodecs(codecs: FilmCodecs): string {
  return `${codecs.video.toUpperCase()} + ${codecs.audio.toUpperCase()}`;
}
