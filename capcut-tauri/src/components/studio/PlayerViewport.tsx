import React, { useEffect, useMemo, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Captions,
  FlipHorizontal2,
  Megaphone,
  Pause,
  Play,
  Shield,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatTimecode } from "@/lib/khmerGate";
import { EASE_OUT_EXPO, splitKhmerKaraokeTokens } from "@/lib/motion";
import type {
  AdBreakItem,
  AspectRatio,
  BlurConfig,
  DuckingConfig,
  FxClip,
  KhmerCaption,
  LogoConfig,
  SponsorConfig,
  SponsorStyle,
  SubtitlePreset,
  VideoBorderConfig,
  VideoClip,
} from "@/lib/types";

interface PlayerViewportProps {
  aspectRatio: AspectRatio;
  onAspectChange: (ratio: AspectRatio) => void;
  playhead: number;
  totalDuration: number;
  isPlaying: boolean;
  muted: boolean;
  showSubtitles: boolean;
  showSafeZone: boolean;
  subtitlePreset: SubtitlePreset;
  karaokeWordSync: boolean;
  fontSize: number;
  marginV: number;
  activeClip?: VideoClip;
  activeCaption?: KhmerCaption;
  activeStickers: FxClip[];
  activeEffect: string;
  blurConfig: BlurConfig;
  videoBorder: VideoBorderConfig;
  logoConfig: LogoConfig;
  sponsorConfig: SponsorConfig;
  adBreaks: AdBreakItem[];
  ducking: DuckingConfig;
  bgVolume: number;
  voVolume: number;
  voWavUrl: string | null;
  voMuted: boolean;
  bgMuted: boolean;
  onTogglePlay: () => void;
  onStep: (delta: number) => void;
  onToggleMute: () => void;
  onToggleSafeZone: () => void;
  onToggleSubtitles: () => void;
  onQuickFlipH: () => void;
}

const CANVAS_DIMS: Record<AspectRatio, [number, number]> = {
  "9:16": [540, 960],
  "16:9": [960, 540],
  "1:1": [640, 640],
  "4:5": [560, 700],
};

function buildCssFilter(clip: VideoClip, effect: string): string {
  let f = `brightness(${1 + clip.brightness}) contrast(${clip.contrast}) saturate(${clip.saturation})`;
  if (clip.filterPreset === "teal_orange") f += " sepia(0.18) hue-rotate(-10deg) saturate(1.25)";
  if (clip.filterPreset === "warm_romance") f += " sepia(0.24) brightness(1.04) saturate(1.15)";
  if (clip.filterPreset === "cold_thriller") f += " hue-rotate(18deg) saturate(0.75) contrast(1.14)";
  if (clip.filterPreset === "high_contrast") f += " contrast(1.28) saturate(1.15)";
  if (clip.filterPreset === "bw_noir") f += " grayscale(1) contrast(1.28)";
  if (effect === "blur_bg") f += " blur(1.5px)";
  if (effect === "glow") f += " brightness(1.08)";
  return f;
}

function drawSyntheticScene(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  clip: VideoClip,
  localTime: number,
  aspectRatio: AspectRatio
) {
  const grad = ctx.createLinearGradient(0, 0, W, H);
  if (clip.scene === "contract") {
    grad.addColorStop(0, "#1c1236");
    grad.addColorStop(0.55, "#2c1b4e");
    grad.addColorStop(1, "#0d0f1c");
  } else if (clip.scene === "cliffhanger") {
    grad.addColorStop(0, "#0b2239");
    grad.addColorStop(0.55, "#193a54");
    grad.addColorStop(1, "#120d1f");
  } else {
    grad.addColorStop(0, "#0e1d36");
    grad.addColorStop(0.5, "#1d2d50");
    grad.addColorStop(1, "#0b0e18");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  for (let i = 0; i < 6; i++) {
    const x = ((i * 117 + localTime * (14 + i * 5)) % (W + 140)) - 70;
    const y = 130 + ((i * 151) % (H - 300)) + Math.sin(localTime * 1.4 + i) * 18;
    const r = 45 + (i % 3) * 30;
    const rg = ctx.createRadialGradient(x, y, 2, x, y, r);
    rg.addColorStop(0, i % 2 === 0 ? "rgba(0, 212, 255, 0.24)" : "rgba(245, 158, 11, 0.22)");
    rg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Stylized speaker silhouette + simulated Chinese hardsub sample strip so Blur preview is crystal clear
  ctx.fillStyle = "rgba(8, 12, 24, 0.56)";
  ctx.beginPath();
  ctx.ellipse(W * 0.5, H * 0.43, W * 0.14, W * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(W * 0.24, H * 0.55, W * 0.52, H * 0.32, 48);
  ctx.fill();

  // Mock original Chinese hardsub text at bottom so user sees Blur presets covering it in real time!
  ctx.fillStyle = "rgba(255,255,255,0.68)";
  ctx.font = "700 20px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("老板，这份合同三千万！", W / 2, H * 0.86);
  ctx.textAlign = "left";

  ctx.fillStyle = "rgba(0, 0, 0, 0.46)";
  ctx.beginPath();
  ctx.roundRect(18, H - 52, W - 36, 32, 8);
  ctx.fill();
  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 12px ui-monospace, monospace";
  ctx.fillText(`${clip.name} · ${aspectRatio} setsar=1${clip.flipH ? " · H-FLIP" : ""}`, 30, H - 31);
}

function drawClipFrame(
  ctx: CanvasRenderingContext2D,
  vEl: HTMLVideoElement | null,
  W: number,
  H: number,
  clip: VideoClip,
  localTime: number,
  aspectRatio: AspectRatio
) {
  if (clip.url && vEl && vEl.readyState >= 2) {
    const vw = vEl.videoWidth || W;
    const vh = vEl.videoHeight || H;
    const sx = clip.crop?.enabled ? vw * clip.crop.x : 0;
    const sy = clip.crop?.enabled ? vh * clip.crop.y : 0;
    const sw = clip.crop?.enabled ? vw * clip.crop.w : vw;
    const sh = clip.crop?.enabled ? vh * clip.crop.h : vh;
    const cover = Math.max(W / sw, H / sh);
    ctx.drawImage(vEl, sx, sy, sw, sh, (W - sw * cover) / 2, (H - sh * cover) / 2, sw * cover, sh * cover);
  } else {
    drawSyntheticScene(ctx, W, H, clip, localTime, aspectRatio);
  }
}

function drawBlurZone(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  style: BlurConfig["style"],
  strength: number
) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, style === "frosted_glass" || style === "neon_frosted" ? 12 : 4);
  ctx.clip();

  if (style === "mosaic_pixel") {
    const block = Math.max(8, Math.round(strength * 0.55));
    const smallW = Math.max(2, Math.floor(bw / block));
    const smallH = Math.max(2, Math.floor(bh / block));
    const tmp = document.createElement("canvas");
    tmp.width = smallW;
    tmp.height = smallH;
    const tctx = tmp.getContext("2d");
    if (tctx) {
      tctx.drawImage(canvas, bx, by, bw, bh, 0, 0, smallW, smallH);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmp, 0, 0, smallW, smallH, bx, by, bw, bh);
      ctx.imageSmoothingEnabled = true;
    }
  } else {
    const pxBlur = Math.max(4, Math.min(20, Math.round(strength * 0.55)));
    ctx.filter =
      style === "cinematic_bokeh"
        ? `blur(${Math.min(22, pxBlur + 4)}px) saturate(1.25)`
        : style === "gradient_shadow"
        ? `blur(${pxBlur}px) brightness(0.55)`
        : style === "motion_streak"
        ? `blur(${pxBlur}px) contrast(1.06)`
        : `blur(${pxBlur}px)`;
    ctx.drawImage(canvas, bx, by, bw, bh, bx, by, bw, bh);
    ctx.filter = "none";
  }

  if (style === "frosted_glass") {
    ctx.fillStyle = "rgba(226, 232, 240, 0.14)";
    ctx.fillRect(bx, by, bw, bh);
  } else if (style === "gradient_shadow") {
    const g = ctx.createLinearGradient(bx, by, bx, by + bh);
    g.addColorStop(0, "rgba(7, 10, 18, 0.52)");
    g.addColorStop(1, "rgba(7, 10, 18, 0.80)");
    ctx.fillStyle = g;
    ctx.fillRect(bx, by, bw, bh);
  } else if (style === "neon_frosted") {
    ctx.fillStyle = "rgba(8, 22, 36, 0.34)";
    ctx.fillRect(bx, by, bw, bh);
  }
  ctx.restore();

  if (style === "frosted_glass") {
    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 12);
    ctx.stroke();
  } else if (style === "neon_frosted") {
    ctx.strokeStyle = "rgba(34, 211, 238, 0.88)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 12);
    ctx.stroke();
  }
}

const SUBTITLE_THEME: Record<
  SubtitlePreset,
  { base: string; active: string; box?: string; karaokeDefault: boolean }
> = {
  karaoke_gold_pop: {
    base: "text-white/95 font-extrabold [text-shadow:_-2px_-2px_0_#090d1a,_2px_-2px_0_#090d1a,_-2px_2px_0_#090d1a,_2px_2px_0_#090d1a,_0_4px_10px_rgba(0,0,0,0.85)]",
    active: "text-yellow-300 scale-110 [text-shadow:_-2px_-2px_0_#090d1a,_2px_2px_0_#090d1a,_0_0_14px_rgba(250,204,21,0.7)]",
    karaokeDefault: true,
  },
  karaoke_cyan_box: {
    base: "text-slate-200 font-bold",
    active: "text-cyan-300 scale-105 [text-shadow:0_0_10px_rgba(34,211,238,0.65)]",
    box: "bg-[#080d1a]/82 px-2.5 py-1 rounded-lg border border-cyan-400/30 shadow-lg",
    karaokeDefault: true,
  },
  karaoke_emerald_glow: {
    base: "text-slate-50 font-extrabold [text-shadow:_-2px_-2px_0_#052e16,_2px_2px_0_#052e16]",
    active: "text-emerald-300 scale-110 [text-shadow:_-2px_-2px_0_#052e16,_0_0_14px_rgba(52,211,153,0.75)]",
    karaokeDefault: true,
  },
  karaoke_fire_red: {
    base: "text-orange-50 font-extrabold [text-shadow:_-2px_-2px_0_#4c0519,_2px_2px_0_#4c0519]",
    active: "text-rose-400 scale-110 [text-shadow:_-2px_-2px_0_#4c0519,_0_0_14px_rgba(251,113,133,0.75)]",
    karaokeDefault: true,
  },
  hormozi_viral: {
    base: "text-white font-black [text-shadow:_-2.5px_-2.5px_0_#000,_2.5px_-2.5px_0_#000,_-2.5px_2.5px_0_#000,_2.5px_2.5px_0_#000]",
    active: "text-green-400 scale-110 [text-shadow:_-2.5px_-2.5px_0_#000,_2.5px_2.5px_0_#000,_0_0_12px_rgba(74,222,128,0.7)]",
    karaokeDefault: true,
  },
  royal_purple: {
    base: "text-purple-50 font-extrabold [text-shadow:_-2px_-2px_0_#2e1065,_2px_2px_0_#2e1065]",
    active: "text-purple-300 scale-105 [text-shadow:0_0_14px_rgba(192,132,252,0.8)]",
    karaokeDefault: true,
  },
  m4u_drama: {
    base: "text-white font-extrabold [text-shadow:_-2px_-2px_0_#090d1a,_2px_-2px_0_#090d1a,_-2px_2px_0_#090d1a,_2px_2px_0_#090d1a,_0_3px_8px_rgba(0,0,0,0.85)]",
    active: "text-white font-extrabold",
    karaokeDefault: false,
  },
  neon_amber: {
    base: "text-amber-300 font-extrabold [text-shadow:_-2px_-2px_0_#090d1a,_2px_2px_0_#090d1a,_0_0_12px_rgba(245,158,11,0.55)]",
    active: "text-yellow-200 font-extrabold",
    karaokeDefault: false,
  },
  tiktok_box: {
    base: "text-white font-bold",
    active: "text-sky-300 font-bold",
    box: "bg-[#0a0f1e]/80 px-2.5 py-1 rounded-md shadow-lg",
    karaokeDefault: false,
  },
  cinema_clean: {
    base: "text-slate-50 font-semibold [text-shadow:0_2px_6px_rgba(0,0,0,0.9)]",
    active: "text-white font-semibold",
    karaokeDefault: false,
  },
};

const SPONSOR_THEMES: Record<SponsorStyle, { wrap: string; accent: string; badge: string; title: string; tag: string; badgeText: string }> = {
  glass_cyan_ribbon: {
    wrap: "bg-[#091120]/88 border-cyan-400/40 backdrop-blur-md",
    accent: "bg-cyan-400",
    badge: "bg-cyan-400 text-[#041016]",
    title: "text-white",
    tag: "text-cyan-200/90",
    badgeText: "SPONSOR",
  },
  luxury_gold_card: {
    wrap: "bg-[#171208]/92 border-amber-400/55 backdrop-blur-md",
    accent: "bg-amber-400",
    badge: "bg-amber-400 text-[#181004]",
    title: "text-amber-100",
    tag: "text-slate-200/90",
    badgeText: "VIP PARTNER",
  },
  breaking_news_ticker: {
    wrap: "bg-[#1d0810]/92 border-rose-400/50",
    accent: "bg-rose-500",
    badge: "bg-rose-500 text-white",
    title: "text-white",
    tag: "text-amber-200",
    badgeText: "HOT PROMO",
  },
  neon_cyber_pill: {
    wrap: "bg-[#120b26]/90 border-violet-400/55 rounded-2xl shadow-[0_0_20px_rgba(168,85,247,0.3)]",
    accent: "bg-violet-400",
    badge: "bg-violet-400 text-[#0e071c]",
    title: "text-fuchsia-100",
    tag: "text-cyan-200",
    badgeText: "OFFICIAL",
  },
  minimal_clean_bar: {
    wrap: "bg-[#0a0d14]/82 border-emerald-400/35 backdrop-blur-sm",
    accent: "bg-emerald-400",
    badge: "bg-emerald-400 text-[#03140e]",
    title: "text-slate-50",
    tag: "text-slate-300",
    badgeText: "PRESENTED BY",
  },
};

export const PlayerViewport: React.FC<PlayerViewportProps> = ({
  aspectRatio,
  onAspectChange,
  playhead,
  totalDuration,
  isPlaying,
  muted,
  showSubtitles,
  showSafeZone,
  subtitlePreset,
  karaokeWordSync,
  fontSize,
  marginV,
  activeClip,
  activeCaption,
  activeStickers,
  activeEffect,
  blurConfig,
  videoBorder,
  logoConfig,
  sponsorConfig,
  adBreaks,
  ducking,
  bgVolume,
  voVolume,
  voWavUrl,
  voMuted,
  bgMuted,
  onTogglePlay,
  onStep,
  onToggleMute,
  onToggleSafeZone,
  onToggleSubtitles,
  onQuickFlipH,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const voAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<{ ctx: AudioContext; bgGain: GainNode; voGain: GainNode } | null>(null);

  const voActive = Boolean(activeCaption) && !voMuted;
  const bgDucked = voActive && ducking.enabled;
  const voLevel = voActive ? (isPlaying ? 0.68 + Math.abs(Math.sin(playhead * 19)) * 0.26 : 0.74) : 0.06;
  const bgLevel = bgMuted || muted ? 0.02 : bgDucked ? Math.max(0.06, bgVolume) : 0.72;

  // Check if Sponsor Lower-Third is visible at current playhead (with repeat interval)
  const sponsorVisible = useMemo(() => {
    if (!sponsorConfig.enabled) return false;
    if (playhead < sponsorConfig.startSec) return false;
    const elapsed = playhead - sponsorConfig.startSec;
    if (sponsorConfig.repeatEverySec > 0) {
      return elapsed % sponsorConfig.repeatEverySec <= sponsorConfig.durationSec;
    }
    return elapsed <= sponsorConfig.durationSec;
  }, [sponsorConfig, playhead]);

  // Check if playhead is currently inside an Ad Break marker window (visual preview cue)
  const activeAd = useMemo(
    () => adBreaks.find((ad) => Math.abs(playhead - ad.insertAtSec) <= 0.45),
    [adBreaks, playhead]
  );

  // Compute live word-by-word karaoke token index for the active Khmer caption
  const karaokeTokens = useMemo(
    () => (activeCaption ? splitKhmerKaraokeTokens(activeCaption.text) : []),
    [activeCaption]
  );
  const karaokeActiveIndex = useMemo(() => {
    if (!activeCaption || !karaokeTokens.length) return -1;
    const dur = Math.max(0.2, activeCaption.end - activeCaption.start);
    const prog = Math.max(0, Math.min(0.999, (playhead - activeCaption.start) / dur));
    return Math.floor(prog * karaokeTokens.length);
  }, [activeCaption, karaokeTokens.length, playhead]);

  // WebAudio Dual-Track Sidechain Ducking Mixer
  useEffect(() => {
    const vEl = videoRef.current;
    const aEl = voAudioRef.current;
    if (!vEl || !aEl) return;

    if (isPlaying && !audioCtxRef.current) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        try {
          const ctx = new AC();
          const bgSrc = ctx.createMediaElementSource(vEl);
          const voSrc = ctx.createMediaElementSource(aEl);
          const bgGain = ctx.createGain();
          const voGain = ctx.createGain();
          bgSrc.connect(bgGain).connect(ctx.destination);
          voSrc.connect(voGain).connect(ctx.destination);
          audioCtxRef.current = { ctx, bgGain, voGain };
        } catch {
          // fallback to native element volume
        }
      }
    }

    const targetBg = muted || bgMuted ? 0 : bgDucked ? bgVolume : 0.85;
    const targetVo = muted || voMuted ? 0 : Math.min(2, voVolume);

    if (audioCtxRef.current) {
      const { ctx, bgGain, voGain } = audioCtxRef.current;
      if (isPlaying && ctx.state === "suspended") ctx.resume().catch(() => {});
      const tau = bgDucked ? Math.max(0.01, ducking.attack / 1000) : Math.max(0.05, ducking.release / 1000);
      bgGain.gain.setTargetAtTime(targetBg, ctx.currentTime, tau);
      voGain.gain.setTargetAtTime(targetVo, ctx.currentTime, 0.02);
    } else {
      vEl.volume = Math.max(0, Math.min(1, targetBg));
      aEl.volume = Math.max(0, Math.min(1, targetVo));
    }
  }, [isPlaying, muted, bgMuted, voMuted, bgDucked, bgVolume, voVolume, ducking.attack, ducking.release]);

  // Sync HTML5 video + VO audio elements with playhead
  useEffect(() => {
    const vEl = videoRef.current;
    if (vEl) {
      if (activeClip?.url) {
        if (vEl.src !== activeClip.url) vEl.src = activeClip.url;
        vEl.playbackRate = activeClip.speed || 1;
        const targetT = activeClip.trimStart + (playhead - activeClip.start) * (activeClip.speed || 1);
        if (Math.abs(vEl.currentTime - targetT) > 0.25) vEl.currentTime = Math.max(0, targetT);
        if (isPlaying && vEl.paused) vEl.play().catch(() => {});
        if (!isPlaying && !vEl.paused) vEl.pause();
      } else if (!vEl.paused) {
        vEl.pause();
      }
    }

    const aEl = voAudioRef.current;
    if (aEl && voWavUrl) {
      if (aEl.src !== voWavUrl) aEl.src = voWavUrl;
      if (Math.abs(aEl.currentTime - playhead) > 0.25) aEl.currentTime = playhead;
      if (isPlaying && aEl.paused && playhead < (aEl.duration || totalDuration)) aEl.play().catch(() => {});
      if (!isPlaying && !aEl.paused) aEl.pause();
    }
  }, [playhead, isPlaying, activeClip, voWavUrl, totalDuration]);

  // Render live Canvas frame (Flip H/V + Crop + Video-as-Border + 8 Blur Styles)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const [W, H] = CANVAS_DIMS[aspectRatio];
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }

    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#06070a";
    ctx.fillRect(0, 0, W, H);

    if (activeClip) {
      const localTime = activeClip.trimStart + (playhead - activeClip.start) * activeClip.speed;
      const vEl = videoRef.current;
      const useVideoBorder = videoBorder.preset !== "none";

      // Layer 0: Video-as-Border Frame (live blurred video forms its own border!)
      if (useVideoBorder) {
        ctx.save();
        const bPx = Math.min(20, Math.max(6, Math.round(videoBorder.blurSigma * 0.55)));
        const bright = Math.max(0.45, 1 + videoBorder.brightness);
        ctx.filter = `blur(${bPx}px) brightness(${bright}) saturate(1.22)`;
        ctx.translate(W / 2, H / 2);
        ctx.scale(activeClip.flipH ? -1.08 : 1.08, activeClip.flipV ? -1.08 : 1.08);
        ctx.translate(-W / 2, -H / 2);
        drawClipFrame(ctx, vEl, W, H, activeClip, localTime, aspectRatio);
        ctx.restore();
      }

      // Layer 1: Foreground Video with Transform, Flip H/V, Crop & Scale
      ctx.save();
      ctx.filter = buildCssFilter(activeClip, activeEffect);
      ctx.globalAlpha = activeClip.opacity / 100;

      const fgScale = useVideoBorder ? videoBorder.fgScale : 1;
      const fgW = W * fgScale;
      const fgH = H * fgScale;
      const fgX = (W - fgW) / 2;
      const fgY = (H - fgH) / 2;

      if (useVideoBorder) {
        ctx.beginPath();
        ctx.roundRect(fgX, fgY, fgW, fgH, 10);
        ctx.clip();
      }

      ctx.translate(W / 2 + activeClip.posX, H / 2 + activeClip.posY);
      ctx.rotate((activeClip.rotate * Math.PI) / 180);
      const sc = (activeClip.scale / 100) * fgScale;
      ctx.scale(activeClip.flipH ? -sc : sc, activeClip.flipV ? -sc : sc);
      ctx.translate(-W / 2, -H / 2);
      drawClipFrame(ctx, vEl, W, H, activeClip, localTime, aspectRatio);
      ctx.restore();

      // Sleek frame rim around Video-as-Border foreground
      if (useVideoBorder) {
        ctx.save();
        ctx.strokeStyle =
          videoBorder.preset === "double_frame_gold"
            ? "rgba(250, 204, 21, 0.88)"
            : videoBorder.preset === "dark_ambient_glow"
            ? "rgba(34, 211, 238, 0.55)"
            : "rgba(255, 255, 255, 0.25)";
        ctx.lineWidth = videoBorder.preset === "double_frame_gold" ? 3 : 2;
        ctx.beginPath();
        ctx.roundRect(fgX, fgY, fgW, fgH, 10);
        ctx.stroke();
        ctx.restore();
      }

      // Layer 2: Stylish Blur / Hardsub Cover (8 presets)
      if (blurConfig.enabled) {
        const bx = W * blurConfig.x;
        const by = H * blurConfig.y;
        const bw = W * blurConfig.w;
        const bh = H * blurConfig.h;
        drawBlurZone(ctx, canvas, bx, by, bw, bh, blurConfig.style, blurConfig.strength);
        if (blurConfig.style === "dual_zone_blur") {
          drawBlurZone(ctx, canvas, bx, H * 0.03, bw, H * 0.085, "frosted_glass", blurConfig.strength);
        }
      }
    }
    ctx.restore();

    if (activeEffect === "vignette") {
      const vg = ctx.createRadialGradient(W / 2, H / 2, W * 0.25, W / 2, H / 2, H * 0.65);
      vg.addColorStop(0, "rgba(0,0,0,0)");
      vg.addColorStop(1, "rgba(0,0,0,0.68)");
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
    }
  }, [playhead, aspectRatio, activeClip, activeEffect, blurConfig, videoBorder]);

  const ratioClass: Record<AspectRatio, string> = {
    "9:16": "aspect-[9/16] h-full",
    "16:9": "aspect-video w-[min(92%,640px)]",
    "1:1": "aspect-square h-full",
    "4:5": "aspect-[4/5] h-full",
  };

  const logoPosClass: Record<LogoConfig["position"], string> = {
    top_left: "left-3 top-3",
    top_right: "right-3 top-3",
    bottom_left: "left-3 bottom-14",
    bottom_right: "right-3 bottom-14",
    center_top: "left-1/2 top-3 -translate-x-1/2",
  };

  const logoAnimProps = useMemo(() => {
    switch (logoConfig.style) {
      case "float_bob":
        return { animate: { y: [0, -6, 0] }, transition: { duration: 2.6, repeat: Infinity, ease: "easeInOut" as const } };
      case "pulse_glow":
        return {
          animate: { scale: [1, 1.06, 1], opacity: [logoConfig.opacity * 0.8, logoConfig.opacity, logoConfig.opacity * 0.8] },
          transition: { duration: 1.9, repeat: Infinity, ease: "easeInOut" as const },
        };
      case "slide_bounce":
        return { animate: { x: [14, 0, 3, 0] }, transition: { duration: 2.2, repeat: Infinity, repeatDelay: 2.5, ease: EASE_OUT_EXPO } };
      case "spin_3d":
        return { animate: { rotateY: [0, 22, -22, 0] }, transition: { duration: 3.2, repeat: Infinity, ease: "easeInOut" as const } };
      case "corner_orbit":
        return { animate: { x: [0, -34, 0], y: [0, 8, 0] }, transition: { duration: 6.0, repeat: Infinity, ease: "easeInOut" as const } };
      default: // typewriter_shine
        return { animate: { filter: ["brightness(1)", "brightness(1.32)", "brightness(1)"] }, transition: { duration: 2.4, repeat: Infinity } };
    }
  }, [logoConfig.style, logoConfig.opacity]);

  const subTheme = SUBTITLE_THEME[subtitlePreset] ?? SUBTITLE_THEME.karaoke_gold_pop;
  const sponsorTheme = SPONSOR_THEMES[sponsorConfig.style] ?? SPONSOR_THEMES.glass_cyan_ribbon;
  const useKaraokeLive = karaokeWordSync || subTheme.karaokeDefault;

  return (
    <section className="flex min-h-0 flex-col bg-[#07080b]" aria-label="Video preview player">
      {/* Player Topbar */}
      <div className="nle-surface flex h-9 shrink-0 items-center justify-between border-b border-border px-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-300">Player</span>
          {videoBorder.preset !== "none" && <Badge variant="default">Video Border</Badge>}
          {blurConfig.enabled && <Badge variant="violet">Blur · {blurConfig.style.replace("_", " ")}</Badge>}
        </div>
        <div className="flex items-center gap-1.5">
          <select
            aria-label="Aspect ratio"
            value={aspectRatio}
            onChange={(e) => onAspectChange(e.target.value as AspectRatio)}
            className="h-6 rounded border border-border bg-capcut-bg2 px-2 text-[11px] text-foreground outline-none focus:border-capcut-cyan"
          >
            <option value="9:16">9:16 (1080×1920)</option>
            <option value="16:9">16:9 (1920×1080)</option>
            <option value="1:1">1:1 (1080×1080)</option>
            <option value="4:5">4:5 (1080×1350)</option>
          </select>
          <Button
            variant={activeClip?.flipH ? "outline" : "ghost"}
            size="xs"
            onClick={onQuickFlipH}
            title="Flip Video Left/Right (hflip)"
          >
            <FlipHorizontal2 className="h-3 w-3" /> Flip
          </Button>
          <Button variant={showSafeZone ? "outline" : "ghost"} size="xs" onClick={onToggleSafeZone}>
            <Shield className="h-3 w-3" /> Safe
          </Button>
          <Button variant={showSubtitles ? "outline" : "ghost"} size="xs" onClick={onToggleSubtitles}>
            <Captions className="h-3 w-3" /> CC ខ្មែរ
          </Button>
        </div>
      </div>

      {/* Center Stage + GPU-Accelerated Audio Ducking Meters */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center gap-4 overflow-hidden p-3">
        <div className={`relative overflow-hidden rounded-lg border border-white/10 bg-black shadow-2xl ${ratioClass[aspectRatio]}`}>
          <video ref={videoRef} playsInline crossOrigin="anonymous" className="hidden" />
          <audio ref={voAudioRef} preload="auto" crossOrigin="anonymous" className="hidden" />
          <canvas ref={canvasRef} className="block h-full w-full" />

          {showSafeZone && (
            <div className="pointer-events-none absolute inset-0 border border-dashed border-capcut-cyan/50">
              <div className="absolute inset-x-0 bottom-0 flex h-[18%] items-center justify-center border-t border-dashed border-red-400/70 bg-red-500/15 text-[10px] text-red-200">
                Safe Zone · MarginV 240px above TikTok/Reels UI
              </div>
            </div>
          )}

          {/* Animated Logo Overlay (6 styles) */}
          {logoConfig.enabled && (
            <motion.div
              key={`${logoConfig.style}-${logoConfig.position}`}
              style={{ opacity: logoConfig.opacity }}
              animate={logoAnimProps.animate}
              transition={logoAnimProps.transition}
              className={`pointer-events-none absolute z-20 ${logoPosClass[logoConfig.position]}`}
            >
              {logoConfig.imageUrl ? (
                <img
                  src={logoConfig.imageUrl}
                  alt="Channel logo"
                  style={{ width: `${Math.round(logoConfig.scale * 260)}px` }}
                  className="h-auto rounded drop-shadow-[0_3px_10px_rgba(0,0,0,0.65)]"
                />
              ) : (
                <div className="flex items-center gap-1.5 rounded-full border border-white/20 bg-black/60 px-2.5 py-1 text-[10px] font-extrabold tracking-wide text-white shadow-lg backdrop-blur-md">
                  <span className="h-1.5 w-1.5 rounded-full bg-capcut-cyan shadow-[0_0_8px_#00d4ff]" />
                  <span>{logoConfig.text || "M4U KHMER PRO"}</span>
                </div>
              )}
            </motion.div>
          )}

          {/* Stickers */}
          <div className="pointer-events-none absolute left-3 right-3 top-10 flex flex-wrap gap-1.5">
            <AnimatePresence>
              {activeStickers.map((st) => (
                <motion.div
                  key={st.id}
                  initial={{ opacity: 0, scale: 0.9, y: -4 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                  className="rounded-md bg-amber-500/90 px-2 py-0.5 text-[10.5px] font-bold text-[#140a02] shadow"
                >
                  {st.label}
                </motion.div>
              ))}
            </AnimatePresence>
          </div>

          {/* Stylish Sponsors Lower-Third (5 styles) */}
          <AnimatePresence>
            {sponsorVisible && (
              <motion.div
                key={sponsorConfig.style + sponsorConfig.sponsorName}
                initial={{ opacity: 0, x: -24, filter: "blur(2px)" }}
                animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, x: -18, filter: "blur(2px)" }}
                transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
                className={`pointer-events-none absolute left-2.5 right-6 bottom-[28%] z-20 flex overflow-hidden rounded-lg border shadow-2xl ${sponsorTheme.wrap}`}
              >
                <div className={`w-1.5 shrink-0 ${sponsorTheme.accent}`} />
                <div className="min-w-0 flex-1 px-2.5 py-1.5">
                  <div className="mb-0.5 flex items-center gap-1.5">
                    <span className={`rounded px-1.5 py-0.2 text-[8px] font-black tracking-wider ${sponsorTheme.badge}`}>
                      {sponsorTheme.badgeText}
                    </span>
                  </div>
                  <div className={`truncate text-[11px] font-extrabold leading-tight ${sponsorTheme.title}`}>
                    {sponsorConfig.sponsorName}
                  </div>
                  {sponsorConfig.tagline && (
                    <div className={`truncate text-[9.5px] leading-tight ${sponsorTheme.tag}`}>
                      {sponsorConfig.tagline}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Ads Break Splice Indicator when playhead crosses an Ad timestamp */}
          <AnimatePresence>
            {activeAd && (
              <motion.div
                key={activeAd.id}
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.94 }}
                transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                className="pointer-events-none absolute inset-x-3 top-1/2 z-30 -translate-y-1/2 rounded-xl border border-rose-400/60 bg-[#1a0910]/92 px-3 py-2.5 text-center shadow-2xl backdrop-blur-md"
              >
                <div className="flex items-center justify-center gap-1.5 text-[10px] font-black tracking-wider text-rose-300">
                  <Megaphone className="h-3.5 w-3.5" /> AD BREAK INSERTED @ {activeAd.insertAtSec.toFixed(1)}s
                </div>
                <div className="mt-0.5 truncate text-xs font-bold text-white">{activeAd.label}</div>
                <div className="font-mono text-[9.5px] text-rose-200/80">
                  {activeAd.adPath} · {activeAd.maxDurationSec > 0 ? `${activeAd.maxDurationSec}s` : "Full Ad"}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Live Mouth-Synced Karaoke Khmer Subtitle Overlay (10 presets) */}
          <AnimatePresence mode="wait">
            {showSubtitles && activeCaption && (
              <motion.div
                key={activeCaption.id + subtitlePreset}
                initial={{ opacity: 0, y: 4, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.13, ease: EASE_OUT_EXPO }}
                style={{
                  bottom: `${Math.round((marginV / 1920) * 100)}%`,
                  fontSize: `${Math.round(fontSize * 0.27)}px`,
                }}
                className="pointer-events-none absolute inset-x-[6%] z-20 flex justify-center text-center leading-snug"
              >
                <div className={`inline-flex flex-wrap justify-center gap-x-[2px] ${subTheme.box ?? ""}`}>
                  {useKaraokeLive ? (
                    karaokeTokens.map((tok, i) => {
                      const isCurrent = i === karaokeActiveIndex;
                      const isSpoken = i < karaokeActiveIndex;
                      return (
                        <span
                          key={i}
                          className={`inline-block transition-[transform,color] duration-100 ease-out ${
                            isCurrent
                              ? subTheme.active
                              : isSpoken
                              ? `${subTheme.active} opacity-90 scale-100`
                              : subTheme.base
                          }`}
                        >
                          {tok}
                        </span>
                      );
                    })
                  ) : (
                    <span className={subTheme.base}>{activeCaption.text}</span>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* GPU-Accelerated scaleY Audio Ducking Meters (Zero Layout Thrashing) */}
        <div className="nle-card flex h-36 items-end gap-2 rounded-lg border border-border px-2 py-2.5">
          <div className="flex h-full flex-col items-center gap-1">
            <div className="nle-well relative w-2 flex-1 overflow-hidden rounded-full">
              <motion.div
                animate={{ scaleY: voLevel }}
                transition={{ duration: 0.08, ease: "easeOut" }}
                style={{ originY: 1 }}
                className="h-full w-full rounded-full bg-gradient-to-t from-amber-500 to-yellow-300"
              />
            </div>
            <span className="text-[9px] font-medium text-muted-foreground">VO</span>
          </div>
          <div className="flex h-full flex-col items-center gap-1">
            <div className="nle-well relative w-2 flex-1 overflow-hidden rounded-full">
              <motion.div
                animate={{ scaleY: bgLevel }}
                transition={{ duration: 0.1, ease: "easeOut" }}
                style={{ originY: 1 }}
                className="h-full w-full rounded-full bg-gradient-to-t from-indigo-500 to-capcut-cyan"
              />
            </div>
            <span className="text-[9px] font-medium text-muted-foreground">BG</span>
          </div>
        </div>
      </div>

      {/* Transport Bar (Tabular Timecode) */}
      <div className="nle-surface flex h-10 shrink-0 items-center justify-between border-t border-border px-3.5">
        <div className="font-mono text-xs tabular-nums">
          <span className="font-bold text-capcut-cyan">{formatTimecode(playhead)}</span>
          <span className="mx-1 text-muted-foreground">/</span>
          <span className="text-muted-foreground">{formatTimecode(totalDuration)}</span>
        </div>

        <div className="flex items-center gap-1.5">
          <Button variant="ghost" size="icon" aria-label="Step back" onClick={() => onStep(-0.1)}>
            <SkipBack className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label={isPlaying ? "Pause" : "Play"}
            onClick={onTogglePlay}
            className="w-9 border-capcut-cyan/60 text-capcut-cyan"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </Button>
          <Button variant="ghost" size="icon" aria-label="Step forward" onClick={() => onStep(0.1)}>
            <SkipForward className="h-3.5 w-3.5" />
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant={bgDucked ? "amber" : "muted"} className="font-mono tabular-nums">
            {bgDucked ? `DUCKING BG ${Math.round(bgVolume * 100)}%` : bgMuted ? "BG MUTE" : "BG NORMAL"}
          </Badge>
          <Button variant="ghost" size="icon" aria-label={muted ? "Unmute" : "Mute"} onClick={onToggleMute}>
            {muted ? <VolumeX className="h-3.5 w-3.5 text-red-400" /> : <Volume2 className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>
    </section>
  );
};
