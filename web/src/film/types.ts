import type { StoryPlan } from "../story/types";

export type FilmPhase = "tts" | "audio" | "video" | "mux";
export type FilmVideoCodec = "avc" | "vp9";
export type FilmAudioCodec = "aac" | "opus";
export type FilmSourceProvenance = "user_oral" | "ai_reconstructed" | "system_generated" | "real_material";

export interface FilmSource {
  memoryId: string;
  objectId: string;
  title: string;
  provenance: FilmSourceProvenance;
  quote: string;
}

export interface FilmTtsSegment {
  shotId: string;
  hash: string;
  voice: string;
  bytes: number;
  durationSec: number;
}

export interface FilmAudioTrack {
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
  segments: FilmTtsSegment[];
}

export interface FilmTtsResult {
  bytes: Uint8Array;
  mime: string;
  hash: string;
  voice: string;
  durationSec: number;
}

export interface FilmTtsProvider {
  readonly id: string;
  synthesize(text: string, targetDurationSec: number): Promise<FilmTtsResult>;
}

export interface FilmCodecs {
  video: FilmVideoCodec;
  videoEncoderCodec: string;
  audio: FilmAudioCodec;
  audioEncoderCodec: string;
}

export interface FilmManifest {
  schemaVersion: "0.1.0";
  generatedBy: "memory-scape/m1.4";
  filmId: string;
  storyId: string;
  sceneId: string;
  title: string;
  createdAt: string;
  durationSec: number;
  storyDurationSec: number;
  endCardSec: number;
  fps: number;
  resolution: { width: number; height: number };
  codecs: FilmCodecs;
  audio: {
    provider: string;
    sampleRate: number;
    channels: number;
    segments: FilmTtsSegment[];
  };
  shots: StoryPlan["shots"];
  sources: FilmSource[];
}

export interface FilmProgress {
  phase: FilmPhase | "cover";
  current: number;
  total: number;
  message: string;
}

export interface FilmArtifacts {
  video: Blob;
  cover: Blob | null;
  manifest: FilmManifest;
  provenance: Record<string, unknown>;
  story: StoryPlan;
}

export interface FilmRenderOptions {
  story: StoryPlan;
  sources: FilmSource[];
  audio: FilmAudioTrack;
  runtime: import("../runtime/runtime").SceneRuntime;
  voice: string;
  onProgress?: (progress: FilmProgress) => void;
}
