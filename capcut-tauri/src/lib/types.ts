export type AspectRatio = "9:16" | "16:9" | "1:1" | "4:5";
export type SubtitlePreset = "m4u_drama" | "neon_amber" | "tiktok_box" | "cinema_clean";
export type FilterPreset = "none" | "teal_orange" | "warm_romance" | "cold_thriller" | "high_contrast" | "bw_noir";
export type LeftTabKey = "media" | "aidrama" | "batch" | "audio" | "text" | "stickers" | "effects" | "transitions" | "filters" | "glossary";
export type InspectorTabKey = "video" | "audio" | "captions" | "adjust";

export interface MediaAsset {
  id: string;
  name: string;
  src: string;
  url: string | null;
  duration: number;
  type: "video" | "audio";
  color: string;
  scene?: string;
}

export interface VideoClip {
  id: string;
  mediaId: string;
  name: string;
  src: string;
  url?: string | null;
  start: number;
  trimStart: number;
  trimEnd: number;
  speed: number;
  scale: number;
  posX: number;
  posY: number;
  rotate: number;
  opacity: number;
  filterPreset: FilterPreset;
  brightness: number;
  contrast: number;
  saturation: number;
  scene?: string;
}

export interface KhmerCaption {
  id: number;
  start: number;
  end: number;
  zh?: string;
  text: string;
  voice: string;
  atempo: number;
}

export interface FxClip {
  id: string;
  label: string;
  start: number;
  end: number;
  kind: "sticker" | "effect";
}

export interface GlossaryCharacter {
  zh: string;
  km: string;
  gender: "M" | "F";
  role: string;
}

export interface SeriesGlossary {
  series_title?: { zh: string; km: string };
  characters: GlossaryCharacter[];
  pronoun_rules: string[];
  terms?: Record<string, string>;
}

export interface BatchEpisode {
  folder: string;
  filename: string;
  status: "pending" | "running" | "done" | "skipped" | "failed";
}

export interface BatchFolder {
  folder: string;
  name: string;
  hasCustomGlossary: boolean;
  episodes: BatchEpisode[];
}

export interface DuckingConfig {
  enabled: boolean;
  threshold: number;
  ratio: number;
  attack: number;
  release: number;
}

export interface SelectionState {
  type: "video" | "caption" | "fx";
  id: string | number;
}
