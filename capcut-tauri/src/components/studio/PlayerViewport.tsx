import React, { useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Pause, Play, SkipBack, SkipForward, Volume2, VolumeX, Shield, Captions } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatTimecode } from "@/lib/khmerGate";
import type { AspectRatio, DuckingConfig, FxClip, KhmerCaption, SubtitlePreset, VideoClip } from "@/lib/types";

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
  fontSize: number;
  marginV: number;
  activeClip?: VideoClip;
  activeCaption?: KhmerCaption;
  activeStickers: FxClip[];
  activeEffect: string;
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
  fontSize,
  marginV,
  activeClip,
  activeCaption,
  activeStickers,
  activeEffect,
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
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const voAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<{ ctx: AudioContext; bgGain: GainNode; voGain: GainNode } | null>(null);

  const voActive = Boolean(activeCaption) && !voMuted;
  const bgDucked = voActive && ducking.enabled;
  const voLevel = voActive ? (isPlaying ? 68 + Math.abs(Math.sin(playhead * 19)) * 26 : 74) : 6;
  const bgLevel = bgMuted || muted ? 2 : bgDucked ? Math.round(bgVolume * 100) : 72;

  // WebAudio Dual-Track Sidechain Ducking Mixer
  useEffect(() => {
    const vEl = videoRef.current;
    const aEl = voAudioRef.current;
    if (!vEl || !aEl) return;

    if (isPlaying && !audioCtxRef.current) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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

  // Draw frame onto canvas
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
      ctx.filter = buildCssFilter(activeClip, activeEffect);
      ctx.globalAlpha = activeClip.opacity / 100;
      ctx.translate(W / 2 + activeClip.posX, H / 2 + activeClip.posY);
      ctx.rotate((activeClip.rotate * Math.PI) / 180);
      const sc = activeClip.scale / 100;
      ctx.scale(sc, sc);
      ctx.translate(-W / 2, -H / 2);

      const vEl = videoRef.current;
      if (activeClip.url && vEl && vEl.readyState >= 2) {
        const vw = vEl.videoWidth || W;
        const vh = vEl.videoHeight || H;
        const cover = Math.max(W / vw, H / vh);
        ctx.drawImage(vEl, (W - vw * cover) / 2, (H - vh * cover) / 2, vw * cover, vh * cover);
      } else {
        const grad = ctx.createLinearGradient(0, 0, W, H);
        if (activeClip.scene === "contract") {
          grad.addColorStop(0, "#1c1236");
          grad.addColorStop(0.55, "#2c1b4e");
          grad.addColorStop(1, "#0d0f1c");
        } else if (activeClip.scene === "cliffhanger") {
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
          rg.addColorStop(0, i % 2 === 0 ? "rgba(0, 212, 255, 0.22)" : "rgba(245, 158, 11, 0.2)");
          rg.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = rg;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = "rgba(8, 12, 24, 0.55)";
        ctx.beginPath();
        ctx.ellipse(W * 0.5, H * 0.44, W * 0.14, W * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.roundRect(W * 0.24, H * 0.56, W * 0.52, H * 0.34, 48);
        ctx.fill();

        ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
        ctx.beginPath();
        ctx.roundRect(18, H - 56, W - 36, 36, 8);
        ctx.fill();
        ctx.fillStyle = "#94a3b8";
        ctx.font = "600 13px ui-monospace, monospace";
        ctx.fillText(`🎬 ${activeClip.name} · ${aspectRatio} setsar=1`, 30, H - 33);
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
  }, [playhead, aspectRatio, activeClip, activeEffect]);

  const subtitleStyleClass: Record<SubtitlePreset, string> = {
    m4u_drama: "text-white font-extrabold [text-shadow:_-2px_-2px_0_#090d1a,_2px_-2px_0_#090d1a,_-2px_2px_0_#090d1a,_2px_2px_0_#090d1a,_0_3px_8px_rgba(0,0,0,0.85)]",
    neon_amber: "text-amber-300 font-extrabold [text-shadow:_-2px_-2px_0_#090d1a,_2px_2px_0_#090d1a,_0_0_12px_rgba(245,158,11,0.55)]",
    tiktok_box: "text-white font-bold bg-[#0a0f1e]/80 px-2.5 py-1 rounded-md shadow-lg",
    cinema_clean: "text-slate-50 font-semibold [text-shadow:0_2px_6px_rgba(0,0,0,0.9)]",
  };

  const ratioClass: Record<AspectRatio, string> = {
    "9:16": "aspect-[9/16] h-full",
    "16:9": "aspect-video w-[min(92%,640px)]",
    "1:1": "aspect-square h-full",
    "4:5": "aspect-[4/5] h-full",
  };

  return (
    <section className="flex min-h-0 flex-col bg-[#08090c]">
      {/* Player Topbar */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border bg-capcut-bg1 px-3">
        <span className="text-xs font-bold text-muted-foreground">Player</span>
        <div className="flex items-center gap-1.5">
          <select
            value={aspectRatio}
            onChange={(e) => onAspectChange(e.target.value as AspectRatio)}
            className="h-6 rounded border border-border bg-capcut-bg2 px-2 text-[11px] text-foreground outline-none focus:border-capcut-cyan"
          >
            <option value="9:16">9:16 (1080×1920)</option>
            <option value="16:9">16:9 (1920×1080)</option>
            <option value="1:1">1:1 (1080×1080)</option>
            <option value="4:5">4:5 (1080×1350)</option>
          </select>
          <Button variant={showSafeZone ? "outline" : "ghost"} size="xs" onClick={onToggleSafeZone}>
            <Shield className="h-3 w-3" /> Safe Zone
          </Button>
          <Button variant={showSubtitles ? "outline" : "ghost"} size="xs" onClick={onToggleSubtitles}>
            <Captions className="h-3 w-3" /> CC ខ្មែរ
          </Button>
        </div>
      </div>

      {/* Center Stage + Live Sidechain Ducking Meters */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center gap-4 overflow-hidden p-3">
        <div className={`relative overflow-hidden rounded-md border border-[#2b2f3d] bg-black shadow-2xl ${ratioClass[aspectRatio]}`}>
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

          {/* Stickers */}
          <div className="pointer-events-none absolute left-3 right-3 top-3 flex flex-wrap gap-1.5">
            <AnimatePresence>
              {activeStickers.map((st) => (
                <motion.div
                  key={st.id}
                  initial={{ opacity: 0, scale: 0.85, y: -6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.85 }}
                  className="rounded-md bg-gradient-to-r from-amber-500 to-rose-500 px-2 py-0.5 text-[11px] font-extrabold text-white shadow-md"
                >
                  {st.label}
                </motion.div>
              ))}
            </AnimatePresence>
          </div>

          {/* Live Khmer ASS-Styled Subtitle Overlay */}
          <AnimatePresence mode="wait">
            {showSubtitles && activeCaption && (
              <motion.div
                key={activeCaption.id + activeCaption.text}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.12 }}
                style={{
                  bottom: `${Math.round((marginV / 1920) * 100)}%`,
                  fontSize: `${Math.round(fontSize * 0.27)}px`,
                }}
                className={`pointer-events-none absolute inset-x-[7%] text-center leading-snug ${subtitleStyleClass[subtitlePreset]}`}
              >
                {activeCaption.text}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Framer Motion Audio Ducking Meters */}
        <div className="flex h-36 items-end gap-2 rounded-lg border border-border bg-capcut-bg1 px-2 py-2.5">
          <div className="flex h-full flex-col items-center gap-1">
            <div className="flex w-2 flex-1 items-end overflow-hidden rounded-full bg-capcut-bg0">
              <motion.div
                animate={{ height: `${voLevel}%` }}
                transition={{ duration: 0.08 }}
                className="w-full rounded-full bg-gradient-to-t from-amber-500 to-yellow-300"
              />
            </div>
            <span className="text-[9px] text-muted-foreground">VO</span>
          </div>
          <div className="flex h-full flex-col items-center gap-1">
            <div className="flex w-2 flex-1 items-end overflow-hidden rounded-full bg-capcut-bg0">
              <motion.div
                animate={{ height: `${bgLevel}%` }}
                transition={{ duration: 0.1 }}
                className="w-full rounded-full bg-gradient-to-t from-indigo-500 to-capcut-cyan"
              />
            </div>
            <span className="text-[9px] text-muted-foreground">BG</span>
          </div>
        </div>
      </div>

      {/* Transport Bar */}
      <div className="flex h-10 shrink-0 items-center justify-between border-t border-border bg-capcut-bg1 px-3.5">
        <div className="font-mono text-xs">
          <span className="font-bold text-capcut-cyan">{formatTimecode(playhead)}</span>
          <span className="mx-1 text-muted-foreground">/</span>
          <span className="text-muted-foreground">{formatTimecode(totalDuration)}</span>
        </div>

        <div className="flex items-center gap-1.5">
          <Button variant="ghost" size="icon" onClick={() => onStep(-0.1)}>
            <SkipBack className="h-3.5 w-3.5" />
          </Button>
          <Button variant="outline" size="icon" onClick={onTogglePlay} className="w-9 border-capcut-cyan/60 text-capcut-cyan">
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </Button>
          <Button variant="ghost" size="icon" onClick={() => onStep(0.1)}>
            <SkipForward className="h-3.5 w-3.5" />
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant={bgDucked ? "amber" : "muted"} className="font-mono">
            {bgDucked ? `DUCKING BG ${Math.round(bgVolume * 100)}%` : bgMuted ? "BG MUTE" : "BG NORMAL"}
          </Badge>
          <Button variant="ghost" size="icon" onClick={onToggleMute}>
            {muted ? <VolumeX className="h-3.5 w-3.5 text-red-400" /> : <Volume2 className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>
    </section>
  );
};
