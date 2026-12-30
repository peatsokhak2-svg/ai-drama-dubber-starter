export type AspectRatio = "9:16" | "16:9" | "1:1" | "4:5";

export type SubtitlePreset =
  | "karaoke_gold_pop"
  | "karaoke_cyan_box"
  | "karaoke_emerald_glow"
  | "karaoke_fire_red"
  | "hormozi_viral"
  | "royal_purple"
  | "m4u_drama"
  | "neon_amber"
  | "tiktok_box"
  | "cinema_clean";

export type FilterPreset = "none" | "teal_orange" | "warm_romance" | "cold_thriller" | "high_contrast" | "bw_noir";

export type BlurStyle =
  | "gaussian_clean"
  | "frosted_glass"
  | "mosaic_pixel"
  | "cinematic_bokeh"
  | "gradient_shadow"
  | "neon_frosted"
  | "motion_streak"
  | "dual_zone_blur";

export type VideoBorderPreset =
  | "none"
  | "soft_mirror_blur"
  | "dark_ambient_glow"
  | "double_frame_gold"
  | "cinema_letterbox_video";

export type LogoAnimationStyle =
  | "float_bob"
  | "pulse_glow"
  | "slide_bounce"
  | "spin_3d"
  | "corner_orbit"
  | "typewriter_shine";

export type LogoPosition = "top_left" | "top_right" | "bottom_left" | "bottom_right" | "center_top";

export type SponsorStyle =
  | "glass_cyan_ribbon"
  | "luxury_gold_card"
  | "breaking_news_ticker"
  | "neon_cyber_pill"
  | "minimal_clean_bar";

export type LeftTabKey =
  | "media"
  | "aidrama"
  | "batch"
  | "audio"
  | "text"
  | "blur"
  | "brand"
  | "ads"
  | "filters"
  | "glossary";

export type InspectorTabKey = "video" | "audio" | "captions" | "adjust";

export interface CropConfig {
  enabled: boolean;
  x: number; // 0..0.9
  y: number; // 0..0.9
  w: number; // 0.1..1
  h: number; // 0.1..1
}

export interface VideoBorderConfig {
  preset: VideoBorderPreset;
  fgScale: number;    // 0.55..0.96
  blurSigma: number;  // 8..50
  brightness: number; // -0.4..0.2
}

export interface BlurConfig {
  enabled: boolean;
  style: BlurStyle;
  x: number;
  y: number;
  w: number;
  h: number;
  strength: number;
}

export interface LogoConfig {
  enabled: boolean;
  imageUrl: string | null;
  imagePath: string;
  text: string;
  style: LogoAnimationStyle;
  position: LogoPosition;
  scale: number;   // 0.08..0.35
  opacity: number; // 0.2..1.0
}

export interface SponsorConfig {
  enabled: boolean;
  style: SponsorStyle;
  sponsorName: string;
  tagline: string;
  startSec: number;
  durationSec: number;
  repeatEverySec: number;
}

export interface AdBreakItem {
  id: string;
  label: string;
  adPath: string;
  adUrl?: string | null;
  insertAtSec: number;
  maxDurationSec: number;
  volume: number;
}

export interface GeminiPoolProfile {
  id: string;
  label: string;
  keyMasked: string;
  rpmUsed: number;
  rpmLimit: number;
  dailyUsed: number;
  rpdLimit: number;
  status: "healthy" | "cooldown" | "paused";
  cooldownSec: number;
}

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
  flipH: boolean;
  flipV: boolean;
  crop: CropConfig;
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
  type: "video" | "caption" | "fx" | "ad";
  id: string | number;
}
