import React, { useRef } from "react";
import {
  Copy,
  Eye,
  EyeOff,
  Magnet,
  Megaphone,
  MessageSquareText,
  Mic,
  Redo2,
  Scissors,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { validateKhmerLine } from "@/lib/khmerGate";
import type { AdBreakItem, DuckingConfig, FxClip, KhmerCaption, SelectionState, VideoClip } from "@/lib/types";

interface TimelineDockProps {
  videoClips: VideoClip[];
  captions: KhmerCaption[];
  fxClips: FxClip[];
  adBreaks: AdBreakItem[];
  playhead: number;
  totalDuration: number;
  pixelsPerSec: number;
  selected: SelectionState | null;
  ducking: DuckingConfig;
  bgVolume: number;
  snapEnabled: boolean;
  trackHidden: { captions: boolean; fx: boolean; video: boolean };
  trackMuted: { vo: boolean; bg: boolean };
  onPlayheadChange: (t: number) => void;
  onSelect: (sel: SelectionState) => void;
  onZoomChange: (px: number) => void;
  onToggleSnap: () => void;
  onToggleTrackHidden: (k: "captions" | "fx" | "video") => void;
  onToggleTrackMuted: (k: "vo" | "bg") => void;
  onSplit: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onAutoCaptions: () => void;
  onAutoVoice: () => void;
  onOpenAdsTab: () => void;
  onUpdateClipDrag: (id: string, patch: Partial<VideoClip>, pushUndo?: boolean) => void;
}

export function clipDur(c: VideoClip): number {
  return Math.max(0.2, (c.trimEnd - c.trimStart) / (c.speed || 1));
}

export const TimelineDock: React.FC<TimelineDockProps> = ({
  videoClips,
  captions,
  fxClips,
  adBreaks,
  playhead,
  totalDuration,
  pixelsPerSec,
  selected,
  ducking,
  bgVolume,
  snapEnabled,
  trackHidden,
  trackMuted,
  onPlayheadChange,
  onSelect,
  onZoomChange,
  onToggleSnap,
  onToggleTrackHidden,
  onToggleTrackMuted,
  onSplit,
  onDelete,
  onDuplicate,
  onUndo,
  onRedo,
  onAutoCaptions,
  onAutoVoice,
  onOpenAdsTab,
  onUpdateClipDrag,
}) => {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dur = totalDuration + 2;
  const canvasWidth = Math.max(960, Math.ceil(dur * pixelsPerSec));
  const tickStep = pixelsPerSec >= 85 ? 1 : 2;
  const ticks = Array.from({ length: Math.ceil(dur) + 1 }, (_, i) => i);

  const scrubFromClientX = (clientX: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.max(0, clientX - rect.left);
    onPlayheadChange(Math.min(totalDuration, x / pixelsPerSec));
  };

  const startScrub = (e: React.MouseEvent) => {
    scrubFromClientX(e.clientX);
    const onMove = (ev: MouseEvent) => scrubFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startDragClip = (e: React.MouseEvent, clip: VideoClip, mode: "move" | "trimL" | "trimR") => {
    e.stopPropagation();
    onSelect({ type: "video", id: clip.id });
    const startX = e.clientX;
    const origStart = clip.start;
    const origL = clip.trimStart;
    const origR = clip.trimEnd;
    let pushed = false;

    const onMove = (ev: MouseEvent) => {
      const dt = (ev.clientX - startX) / pixelsPerSec;
      const first = !pushed;
      pushed = true;
      if (mode === "move") {
        let next = Math.max(0, origStart + dt);
        if (snapEnabled && Math.abs(next - playhead) < 0.2) next = playhead;
        onUpdateClipDrag(clip.id, { start: Math.round(next * 20) / 20 }, first);
      } else if (mode === "trimR") {
        onUpdateClipDrag(clip.id, { trimEnd: Math.max(origL + 0.3, origR + dt * clip.speed) }, first);
      } else {
        const clamped = Math.max(0, Math.min(origR - 0.3, origL + dt * clip.speed));
        onUpdateClipDrag(
          clip.id,
          { trimStart: clamped, start: Math.max(0, origStart + (clamped - origL) / clip.speed) },
          first
        );
      }
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const bgTotal = Math.max(10, totalDuration - 0.5);
  const barCount = Math.min(110, Math.max(28, Math.floor(bgTotal * 6)));

  return (
    <section className="flex h-[272px] shrink-0 flex-col border-t border-border bg-capcut-bg1">
      {/* CapCut Timeline Toolbar */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border px-2.5">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="xs" onClick={onSplit} title="Split Clip (Ctrl+B)">
            <Scissors className="h-3.5 w-3.5" /> Split
          </Button>
          <Button variant="ghost" size="xs" onClick={onDelete} title="Delete (Del)">
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </Button>
          <Button variant="ghost" size="xs" onClick={onDuplicate} title="Duplicate (Ctrl+D)">
            <Copy className="h-3.5 w-3.5" /> Duplicate
          </Button>
          <span className="mx-1 h-4 w-px bg-border" />
          <Button variant="ghost" size="icon" onClick={onUndo} title="Undo (Ctrl+Z)">
            <Undo2 className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" onClick={onRedo} title="Redo (Ctrl+Y)">
            <Redo2 className="h-3.5 w-3.5" />
          </Button>
          <span className="mx-1 h-4 w-px bg-border" />
          <Button variant="outline" size="xs" onClick={onAutoCaptions} className="border-emerald-500/40 bg-emerald-500/10 text-emerald-300">
            <MessageSquareText className="h-3 w-3" /> Auto Captions
          </Button>
          <Button variant="outline" size="xs" onClick={onAutoVoice} className="border-amber-500/40 bg-amber-500/10 text-amber-300">
            <Mic className="h-3 w-3" /> Edge-TTS Dub
          </Button>
          <Button variant="outline" size="xs" onClick={onOpenAdsTab} className="border-rose-500/40 bg-rose-500/10 text-rose-300">
            <Megaphone className="h-3 w-3" /> + Ad Break ({adBreaks.length})
          </Button>
        </div>

        <div className="flex items-center gap-1.5">
          <Button variant={snapEnabled ? "outline" : "ghost"} size="icon" onClick={onToggleSnap} title="Magnet Snap">
            <Magnet className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" onClick={() => onZoomChange(Math.max(35, pixelsPerSec - 15))}>
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <div className="w-24">
            <Slider value={[pixelsPerSec]} min={35} max={160} onValueChange={([v]) => onZoomChange(v)} />
          </div>
          <Button variant="ghost" size="icon" onClick={() => onZoomChange(Math.min(160, pixelsPerSec + 15))}>
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Multi-Track Area */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Track Headers */}
        <div className="flex w-32 shrink-0 flex-col border-r border-border bg-capcut-bg1">
          <div className="flex h-[26px] items-center border-b border-border px-2.5 text-[10px] font-bold tracking-wider text-muted-foreground">
            TRACKS
          </div>
          <TrackHeader badge="T" color="bg-violet-500/20 text-violet-300" label="Khmer SRT" hidden={trackHidden.captions} onToggle={() => onToggleTrackHidden("captions")} />
          <TrackHeader badge="FX" color="bg-amber-500/20 text-amber-300" label="Stickers/FX" hidden={trackHidden.fx} onToggle={() => onToggleTrackHidden("fx")} />
          <TrackHeader badge="V1" color="bg-capcut-cyan/20 text-capcut-cyan" label="Main Video" tall hidden={trackHidden.video} onToggle={() => onToggleTrackHidden("video")} />
          <TrackHeader badge="A1" color="bg-emerald-500/20 text-emerald-300" label="Khmer VO" audio muted={trackMuted.vo} onToggle={() => onToggleTrackMuted("vo")} />
          <TrackHeader badge="A2" color="bg-indigo-500/20 text-indigo-300" label="BG 18% Duck" audio muted={trackMuted.bg} onToggle={() => onToggleTrackMuted("bg")} />
        </div>

        {/* Scrollable Track Lanes */}
        <div className="relative flex-1 overflow-x-auto overflow-y-hidden bg-capcut-bg0">
          <div ref={canvasRef} style={{ width: canvasWidth }} className="relative h-full">
            {/* Time Ruler */}
            <div onMouseDown={startScrub} className="relative h-[26px] border-b border-border bg-capcut-bg1 cursor-pointer">
              {ticks.map((s) => (
                <React.Fragment key={s}>
                  <div
                    style={{ left: s * pixelsPerSec }}
                    className={`absolute bottom-0 w-px ${s % tickStep === 0 ? "h-3 bg-slate-500" : "h-1.5 bg-slate-700"}`}
                  />
                  {s % tickStep === 0 && (
                    <span style={{ left: s * pixelsPerSec + 3 }} className="absolute top-0.5 font-mono text-[9.5px] tabular-nums text-muted-foreground">
                      {String(Math.floor(s / 60)).padStart(2, "0")}:{String(s % 60).padStart(2, "0")}
                    </span>
                  )}
                </React.Fragment>
              ))}
            </div>

            {/* Lane T: Khmer Captions */}
            <div className={`relative h-[40px] border-b border-border/60 ${trackHidden.captions ? "opacity-30" : ""}`}>
              {captions.map((cap) => {
                const g = validateKhmerLine(cap.text);
                const dot = g.valid && !g.fixesApplied.length ? "bg-emerald-400" : g.valid ? "bg-amber-400" : "bg-red-400";
                const isSel = selected?.type === "caption" && selected.id === cap.id;
                return (
                  <div
                    key={cap.id}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      onSelect({ type: "caption", id: cap.id });
                      onPlayheadChange(cap.start + 0.05);
                    }}
                    style={{ left: cap.start * pixelsPerSec, width: Math.max(26, (cap.end - cap.start) * pixelsPerSec) }}
                    className={`absolute bottom-1 top-1 flex flex-col justify-center overflow-hidden rounded-md border bg-gradient-to-r from-[#432874] to-[#2e1d54] px-2 cursor-pointer ${
                      isSel ? "border-capcut-cyan shadow-[0_0_12px_rgba(0,212,255,0.35)] z-10" : "border-violet-500/60"
                    }`}
                  >
                    <div className="flex items-center gap-1 truncate text-[10.5px] font-bold">
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
                      <span className="truncate">{cap.text}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Lane FX: Stickers */}
            <div className={`relative h-[38px] border-b border-border/60 ${trackHidden.fx ? "opacity-30" : ""}`}>
              {fxClips.map((fx) => {
                const isSel = selected?.type === "fx" && selected.id === fx.id;
                return (
                  <div
                    key={fx.id}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      onSelect({ type: "fx", id: fx.id });
                    }}
                    style={{ left: fx.start * pixelsPerSec, width: Math.max(28, (fx.end - fx.start) * pixelsPerSec) }}
                    className={`absolute bottom-1 top-1 flex items-center overflow-hidden rounded-md border bg-gradient-to-r from-[#6b3c0b] to-[#472709] px-2 text-[10.5px] font-bold text-amber-100 cursor-pointer ${
                      isSel ? "border-capcut-cyan z-10" : "border-amber-500/60"
                    }`}
                  >
                    ✨ {fx.label}
                  </div>
                );
              })}
            </div>

            {/* Lane V1: Main Video Clips (Draggable Move + Left/Right Trim) */}
            <div className={`relative h-[52px] border-b border-border/60 bg-white/[0.015] ${trackHidden.video ? "opacity-30" : ""}`}>
              {videoClips.map((clip) => {
                const d = clipDur(clip);
                const isSel = selected?.type === "video" && selected.id === clip.id;
                return (
                  <div
                    key={clip.id}
                    onMouseDown={(e) => startDragClip(e, clip, "move")}
                    style={{ left: clip.start * pixelsPerSec, width: Math.max(30, d * pixelsPerSec) }}
                    className={`absolute bottom-1 top-1 flex flex-col justify-center overflow-hidden rounded-md border bg-gradient-to-r from-[#1b365d] to-[#15243e] px-2.5 cursor-grab active:cursor-grabbing ${
                      isSel ? "border-capcut-cyan shadow-[0_0_14px_rgba(0,212,255,0.35)] z-10" : "border-sky-600/50"
                    }`}
                  >
                    <div
                      onMouseDown={(e) => startDragClip(e, clip, "trimL")}
                      className={`absolute bottom-0 left-0 top-0 w-1.5 cursor-ew-resize ${isSel ? "bg-capcut-cyan" : "hover:bg-capcut-cyan/60"}`}
                    />
                    <div className="truncate text-[11px] font-bold">
                      🎬 {clip.name} {clip.flipH ? "⇄" : ""}
                    </div>
                    <div className="truncate font-mono text-[9.5px] tabular-nums text-sky-200/75">
                      {d.toFixed(2)}s · {clip.speed.toFixed(2)}x · {clip.filterPreset}
                    </div>
                    <div
                      onMouseDown={(e) => startDragClip(e, clip, "trimR")}
                      className={`absolute bottom-0 right-0 top-0 w-1.5 cursor-ew-resize ${isSel ? "bg-capcut-cyan" : "hover:bg-capcut-cyan/60"}`}
                    />
                  </div>
                );
              })}
            </div>

            {/* Lane A1: Khmer VO PCM */}
            <div className={`relative h-[40px] border-b border-border/60 ${trackMuted.vo ? "opacity-30" : ""}`}>
              {captions.map((cap) => {
                const voiceShort = cap.voice.includes("Sreymom") ? "Sreymom" : cap.voice.includes("Puck") ? "Puck" : "Piseth";
                return (
                  <div
                    key={cap.id}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      onSelect({ type: "caption", id: cap.id });
                    }}
                    style={{ left: cap.start * pixelsPerSec, width: Math.max(26, (cap.end - cap.start) * pixelsPerSec) }}
                    className="absolute bottom-1 top-1 flex items-center overflow-hidden rounded-md border border-emerald-500/60 bg-gradient-to-r from-[#0b4f3a] to-[#083829] px-2 cursor-pointer"
                  >
                    <span className="truncate font-mono text-[10px] font-bold tabular-nums text-emerald-100">
                      🎙 {voiceShort} · {cap.atempo.toFixed(2)}x
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Lane A2: Original BG Audio with Visual Sidechain Ducking Dips */}
            <div className={`relative h-[38px] ${trackMuted.bg ? "opacity-30" : ""}`}>
              <div
                style={{ left: 0, width: bgTotal * pixelsPerSec }}
                className="absolute bottom-1 top-1 flex items-center overflow-hidden rounded-md border border-indigo-500/60 bg-gradient-to-r from-[#272b66] to-[#1b1e4a] px-2"
              >
                <div className="pointer-events-none absolute inset-1 flex items-center gap-0.5 opacity-45">
                  {Array.from({ length: barCount }, (_, i) => {
                    const t = (i / barCount) * bgTotal;
                    const ducked = ducking.enabled && captions.some((c) => t >= c.start && t <= c.end);
                    const h = ducked ? 16 + (i % 10) : 46 + ((i * 23) % 44);
                    return <i key={i} style={{ height: `${h}%` }} className="flex-1 rounded-sm bg-indigo-300" />;
                  })}
                </div>
                <span className="relative z-10 truncate text-[10.5px] font-bold text-indigo-100">
                  🎵 Original BG Audio ({Math.round(bgVolume * 100)}% {ducking.enabled ? "Sidechain Ducked" : "Flat"})
                </span>
              </div>
            </div>

            {/* Rose Ads Breaks Vertical Splice Markers */}
            {adBreaks.map((ad) => (
              <div
                key={ad.id}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  onPlayheadChange(ad.insertAtSec);
                  onOpenAdsTab();
                }}
                style={{ transform: `translate3d(${ad.insertAtSec * pixelsPerSec}px, 0, 0)` }}
                className="absolute bottom-0 top-0 z-15 cursor-pointer"
                title={`Ad Break: ${ad.label} @ ${ad.insertAtSec.toFixed(1)}s`}
              >
                <div className=" -translate-x-1/2 rounded-b bg-rose-500 px-1.5 py-0.5 font-mono text-[8.5px] font-black text-white shadow">
                  AD
                </div>
                <div className="h-full w-[1.5px] bg-rose-500/80" />
              </div>
            ))}

            {/* Signature GPU-Accelerated CapCut Cyan Playhead Needle */}
            <div
              style={{ transform: `translate3d(${playhead * pixelsPerSec}px, 0, 0)` }}
              className="pointer-events-none absolute bottom-0 left-0 top-0 z-20 will-change-transform"
            >
              <div
                onMouseDown={startScrub}
                className="pointer-events-auto h-3.5 w-3 -translate-x-1.5 cursor-ew-resize bg-capcut-cyan [clip-path:polygon(0_0,100%_0,100%_60%,50%_100%,0_60%)]"
              />
              <div className="h-full w-[1.5px] bg-capcut-cyan shadow-[0_0_8px_rgba(0,212,255,0.85)]" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

interface TrackHeaderProps {
  badge: string;
  color: string;
  label: string;
  tall?: boolean;
  audio?: boolean;
  hidden?: boolean;
  muted?: boolean;
  onToggle: () => void;
}

const TrackHeader: React.FC<TrackHeaderProps> = ({ badge, color, label, tall, audio, hidden, muted, onToggle }) => (
  <div className={`flex items-center gap-1.5 border-b border-border/60 px-2 text-[11px] ${tall ? "h-[52px] bg-capcut-cyan/[0.04]" : audio ? "h-[39px]" : "h-[39px]"}`}>
    <span className={`inline-flex h-4 w-6 items-center justify-center rounded text-[9.5px] font-extrabold ${color}`}>{badge}</span>
    <span className="flex-1 truncate text-slate-300">{label}</span>
    <button onClick={onToggle} className="text-muted-foreground hover:text-foreground">
      {audio ? (
        muted ? <VolumeX className="h-3.5 w-3.5 text-red-400" /> : <Volume2 className="h-3.5 w-3.5" />
      ) : hidden ? (
        <EyeOff className="h-3.5 w-3.5 opacity-45" />
      ) : (
        <Eye className="h-3.5 w-3.5" />
      )}
    </button>
  </div>
);
