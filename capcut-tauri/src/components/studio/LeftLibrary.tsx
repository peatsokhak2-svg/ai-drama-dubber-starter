import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BookOpen,
  Bot,
  Clapperboard,
  Download,
  Droplets,
  FolderKanban,
  FolderPlus,
  Megaphone,
  Music,
  Palette,
  Play,
  Plus,
  ScanText,
  Sparkles,
  Square,
  Trash2,
  Type,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { secondsToSrtTC, validateKhmerLine } from "@/lib/khmerGate";
import { PANEL_TRANSITION, SPRING_SNAPPY } from "@/lib/motion";
import type {
  AdBreakItem,
  BatchFolder,
  BlurConfig,
  BlurStyle,
  DuckingConfig,
  FilterPreset,
  KhmerCaption,
  LeftTabKey,
  LogoAnimationStyle,
  LogoConfig,
  LogoPosition,
  MediaAsset,
  SeriesGlossary,
  SponsorConfig,
  SponsorStyle,
  SubtitlePreset,
} from "@/lib/types";

interface LeftLibraryProps {
  activeTab: LeftTabKey;
  onTabChange: (t: LeftTabKey) => void;
  mediaBin: MediaAsset[];
  onImportVideo: () => void;
  onImportSrt: () => void;
  onAddMediaToTimeline: (m: MediaAsset) => void;
  // AI Drama 4-Engine
  asrMode: string;
  onAsrModeChange: (v: string) => void;
  ttsVoice: string;
  onTtsVoiceChange: (v: string) => void;
  subtitlePreset: SubtitlePreset;
  onSubtitlePresetChange: (v: SubtitlePreset) => void;
  karaokeWordSync: boolean;
  onKaraokeWordSyncChange: (v: boolean) => void;
  engineProgress: Record<string, number>;
  aiLogs: string[];
  onRunEngine: (stage: string) => void;
  // Batch Single / Multi-Folder
  batchFolders: BatchFolder[];
  batchRunning: boolean;
  batchSkipDone: boolean;
  batchRecursive: boolean;
  onBatchSkipDoneChange: (v: boolean) => void;
  onBatchRecursiveChange: (v: boolean) => void;
  onPickBatchFolders: () => void;
  onAddBatchPath: (path: string) => void;
  onRemoveBatchFolder: (idx: number) => void;
  onStartBatch: () => void;
  onStopBatch: () => void;
  // Audio
  voWavLabel: string;
  onLoadVoWav: () => void;
  bgVolume: number;
  ducking: DuckingConfig;
  // Text & Captions
  captions: KhmerCaption[];
  selectedCaptionId: number | null;
  onSelectCaption: (cap: KhmerCaption) => void;
  onAddCaption: () => void;
  onAutoFixTens: () => void;
  onDownloadSrt: () => void;
  onDownloadAss: () => void;
  // Blur Styles (8 presets)
  blurConfig: BlurConfig;
  onBlurConfigChange: (patch: Partial<BlurConfig>) => void;
  // Brand: Animated Logo (6 styles) + Sponsors Lower-Third (5 styles)
  logoConfig: LogoConfig;
  onLogoConfigChange: (patch: Partial<LogoConfig>) => void;
  onPickLogoImage: () => void;
  sponsorConfig: SponsorConfig;
  onSponsorConfigChange: (patch: Partial<SponsorConfig>) => void;
  // Ads Breaks Splicer
  playhead: number;
  adBreaks: AdBreakItem[];
  onAddAdBreak: (ad: Omit<AdBreakItem, "id">) => void;
  onPickAdVideo: () => void;
  onRemoveAdBreak: (id: string) => void;
  onJumpToTime: (t: number) => void;
  // Filters & Effects
  activeEffect: string;
  onEffectChange: (fx: string) => void;
  activeFilter: FilterPreset;
  onFilterChange: (flt: FilterPreset) => void;
  onAddSticker: (label: string) => void;
  // Glossary
  glossary: SeriesGlossary;
  onUpdateGlossaryChar: (idx: number, field: "zh" | "km" | "gender", value: string) => void;
  onAddGlossaryChar: () => void;
  onDeleteGlossaryChar: (idx: number) => void;
  onSaveGlossary: () => void;
}

const TABS: { id: LeftTabKey; label: string; icon: React.ReactNode }[] = [
  { id: "media", label: "Media", icon: <Clapperboard className="h-3.5 w-3.5" /> },
  { id: "aidrama", label: "AI", icon: <Bot className="h-3.5 w-3.5" /> },
  { id: "batch", label: "Batch", icon: <FolderKanban className="h-3.5 w-3.5" /> },
  { id: "audio", label: "Audio", icon: <Music className="h-3.5 w-3.5" /> },
  { id: "text", label: "Subs", icon: <Type className="h-3.5 w-3.5" /> },
  { id: "blur", label: "Blur", icon: <Droplets className="h-3.5 w-3.5" /> },
  { id: "brand", label: "Brand", icon: <Sparkles className="h-3.5 w-3.5" /> },
  { id: "ads", label: "Ads", icon: <Megaphone className="h-3.5 w-3.5" /> },
  { id: "filters", label: "LUT", icon: <Palette className="h-3.5 w-3.5" /> },
  { id: "glossary", label: "Gloss", icon: <BookOpen className="h-3.5 w-3.5" /> },
];

const SUBTITLE_OPTIONS: { id: SubtitlePreset; title: string; sampleCls: string; tag?: string }[] = [
  { id: "karaoke_gold_pop", title: "Karaoke Gold", sampleCls: "text-yellow-300 font-black", tag: "SYNC" },
  { id: "karaoke_cyan_box", title: "Cyan Pill", sampleCls: "bg-[#08101f] px-1.5 rounded text-cyan-300 font-bold", tag: "SYNC" },
  { id: "karaoke_emerald_glow", title: "Emerald Glow", sampleCls: "text-emerald-300 font-extrabold", tag: "SYNC" },
  { id: "karaoke_fire_red", title: "Fire Drama", sampleCls: "text-rose-400 font-extrabold", tag: "SYNC" },
  { id: "hormozi_viral", title: "Viral Pop", sampleCls: "text-green-400 font-black", tag: "SYNC" },
  { id: "royal_purple", title: "Royal Violet", sampleCls: "text-purple-300 font-extrabold", tag: "SYNC" },
  { id: "m4u_drama", title: "M4U Classic", sampleCls: "text-white font-extrabold" },
  { id: "neon_amber", title: "Neon Amber", sampleCls: "text-amber-300 font-extrabold" },
  { id: "tiktok_box", title: "TikTok Box", sampleCls: "bg-[#0a0f1e] px-1.5 rounded text-white font-bold" },
  { id: "cinema_clean", title: "Cinema Clean", sampleCls: "text-slate-200 font-medium" },
];

const BLUR_OPTIONS: { id: BlurStyle; label: string; desc: string }[] = [
  { id: "frosted_glass", label: "Frosted Glass", desc: "កញ្ចក់ព្រិលស្អាត" },
  { id: "gaussian_clean", label: "Gaussian Clean", desc: "ព្រិលរលោងធម្មជាតិ" },
  { id: "mosaic_pixel", label: "Mosaic Pixel", desc: "ការ៉េភីកសែល" },
  { id: "cinematic_bokeh", label: "Cinema Bokeh", desc: "ព្រិលបែបកុន" },
  { id: "gradient_shadow", label: "Dark Shadow", desc: "ព្រិលងងឹតជួយអក្សរខ្មែរ" },
  { id: "neon_frosted", label: "Neon Cyan Frost", desc: "កញ្ចក់ព្រិលគែមពន្លឺ" },
  { id: "motion_streak", label: "Motion Streak", desc: "ព្រិលអូសផ្តេក" },
  { id: "dual_zone_blur", label: "Dual Top+Bottom", desc: "បាំងលើ និងក្រោម" },
];

const LOGO_ANIM_OPTIONS: { id: LogoAnimationStyle; label: string }[] = [
  { id: "float_bob", label: "Float Bob" },
  { id: "pulse_glow", label: "Pulse Glow" },
  { id: "slide_bounce", label: "Slide Bounce" },
  { id: "spin_3d", label: "3D Shimmer" },
  { id: "corner_orbit", label: "Orbit Anti-Reup" },
  { id: "typewriter_shine", label: "Glossy Shine" },
];

const SPONSOR_OPTIONS: { id: SponsorStyle; label: string; accent: string }[] = [
  { id: "glass_cyan_ribbon", label: "Glass Cyan Ribbon", accent: "bg-cyan-400" },
  { id: "luxury_gold_card", label: "Luxury VIP Gold", accent: "bg-amber-400" },
  { id: "breaking_news_ticker", label: "Drama Promo Ticker", accent: "bg-rose-500" },
  { id: "neon_cyber_pill", label: "Neon Cyber Pill", accent: "bg-violet-400" },
  { id: "minimal_clean_bar", label: "Minimal Studio Bar", accent: "bg-emerald-400" },
];

export const LeftLibrary: React.FC<LeftLibraryProps> = (props) => {
  const [manualFolder, setManualFolder] = useState("");
  const [adLabel, setAdLabel] = useState("Sponsor Mid-Roll Ad");
  const [adPath, setAdPath] = useState("./ads/sponsor_spot_10s.mp4");
  const [adAtSec, setAdAtSec] = useState("8.0");
  const [adMaxDur, setAdMaxDur] = useState("10");

  const allBatchEps = props.batchFolders.flatMap((f) => f.episodes);
  const finishedBatch = allBatchEps.filter((e) => ["done", "skipped", "failed"].includes(e.status)).length;
  const batchPct = allBatchEps.length ? Math.round((finishedBatch / allBatchEps.length) * 100) : 0;

  return (
    <aside className="nle-surface flex min-h-0 flex-col border-r border-border" aria-label="Studio assets and effects">
      {/* 5x2 CapCut Icon Tab Grid */}
      <nav aria-label="Library categories" className="grid grid-cols-5 gap-0.5 border-b border-border bg-capcut-bg0 p-1">
        {TABS.map((t) => {
          const active = props.activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => props.onTabChange(t.id)}
              className={`relative flex flex-col items-center gap-0.5 rounded-md py-1.5 text-[9.5px] font-semibold transition-colors duration-150 ease-out active:scale-[0.97] cursor-pointer ${
                active ? "bg-capcut-cyan/10 text-capcut-cyan" : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground"
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
              {active && (
                <motion.span
                  layoutId="left-tab-indicator"
                  transition={SPRING_SNAPPY}
                  className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-capcut-cyan"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Animated Tab Body */}
      <div className="flex-1 overflow-y-auto p-2.5">
        <AnimatePresence mode="wait">
          <motion.div key={props.activeTab} {...PANEL_TRANSITION} className="flex flex-col gap-2.5">
            {/* ==================== MEDIA ==================== */}
            {props.activeTab === "media" && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">Project Media</span>
                  <div className="flex gap-1">
                    <Button variant="outline" size="xs" onClick={props.onImportVideo}>
                      <Plus className="h-3 w-3" /> Video
                    </Button>
                    <Button variant="secondary" size="xs" onClick={props.onImportSrt}>
                      + SRT
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {props.mediaBin.map((m) => (
                    <div
                      key={m.id}
                      className="nle-card group relative overflow-hidden rounded-lg border border-border transition-[border-color,transform] duration-150 ease-out hover:border-capcut-cyan active:scale-[0.98] cursor-pointer"
                      onDoubleClick={() => props.onAddMediaToTimeline(m)}
                    >
                      <div
                        className="relative flex h-16 items-center justify-center text-lg"
                        style={{ background: `linear-gradient(135deg, ${m.color}, #0b0e16)` }}
                      >
                        🎬
                        <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 py-0.5 font-mono text-[9.5px] tabular-nums">
                          {m.duration.toFixed(1)}s
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            props.onAddMediaToTimeline(m);
                          }}
                          className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-capcut-cyan text-[#041016] font-black shadow active:scale-95"
                          title="Add to V1 Main Track"
                        >
                          +
                        </button>
                      </div>
                      <div className="truncate px-2 py-1 text-[10.5px] text-slate-200">{m.name}</div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* ==================== AI DRAMA 4-ENGINE ==================== */}
            {props.activeTab === "aidrama" && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">AI Drama 4-Engine</span>
                  <Badge variant="emerald">8GB i5 Ready</Badge>
                </div>

                <div className="nle-card space-y-2 rounded-lg border border-border p-2.5 text-[11px]">
                  <label className="block space-y-1">
                    <span className="text-muted-foreground">Engine 1 · ASR / OCR Mode</span>
                    <select
                      value={props.asrMode}
                      onChange={(e) => props.onAsrModeChange(e.target.value)}
                      className="h-7 w-full rounded-md border border-border bg-capcut-bg0 px-2 text-[11px]"
                    >
                      <option value="paraformer">Paraformer-zh (8GB i5 Zero-Word-Drop)</option>
                      <option value="ocr">Chinese OCR → Auto Khmer</option>
                      <option value="hybrid">Hybrid (Paraformer + OCR Fusion)</option>
                      <option value="auto">Smart Auto (Paraformer → Groq)</option>
                      <option value="cloud">Cloud API (Groq Whisper ~30x)</option>
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-muted-foreground">Engine 3 · Khmer Voice (FREE)</span>
                    <select
                      value={props.ttsVoice}
                      onChange={(e) => props.onTtsVoiceChange(e.target.value)}
                      className="h-7 w-full rounded-md border border-border bg-capcut-bg0 px-2 text-[11px]"
                    >
                      <option value="edge:km-KH-PisethNeural">Edge-TTS · Piseth (ប្រុស · FREE)</option>
                      <option value="edge:km-KH-SreymomNeural">Edge-TTS · Sreymom (ស្រី · FREE)</option>
                      <option value="gemini:Puck">Gemini TTS · Puck (Optional)</option>
                    </select>
                  </label>

                  <div className="flex gap-1.5">
                    <Button variant="emerald" size="sm" className="flex-1" onClick={() => props.onRunEngine("full")}>
                      ⚡ 1-Click Auto-Dub
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => props.onRunEngine("ocr")} title="Scan Chinese OCR to Khmer">
                      <ScanText className="h-3.5 w-3.5" /> OCR
                    </Button>
                  </div>
                </div>

                {[
                  ["asr", "1. Paraformer 8GB + VAD"],
                  ["translate", "2. Gemini Pool + Khmer Gate"],
                  ["tts", "3. Edge-TTS + atempo 1.6x"],
                  ["render", "4. Render + FX + Ads"],
                ].map(([key, lbl]) => (
                  <div key={key} className="nle-card space-y-1.5 rounded-lg border border-border p-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span>{lbl}</span>
                      <Button variant="secondary" size="xs" onClick={() => props.onRunEngine(key)}>
                        {key === "render" ? "Export" : "Run"}
                      </Button>
                    </div>
                    <Progress value={props.engineProgress[key] ?? 0} />
                  </div>
                ))}
              </>
            )}

            {/* ==================== BATCH MULTI-FOLDER ==================== */}
            {props.activeTab === "batch" && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">Batch 1 / Multi-Folder</span>
                  <Button variant="outline" size="xs" onClick={props.onPickBatchFolders}>
                    <FolderPlus className="h-3 w-3" /> Add
                  </Button>
                </div>

                <div className="flex gap-1">
                  <Input
                    value={manualFolder}
                    onChange={(e) => setManualFolder(e.target.value)}
                    placeholder="/path/to/Drama_Folder_A ..."
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      if (!manualFolder.trim()) return;
                      props.onAddBatchPath(manualFolder.trim());
                      setManualFolder("");
                    }}
                  >
                    Add
                  </Button>
                </div>

                <div className="space-y-1.5">
                  {props.batchFolders.map((f, idx) => (
                    <div key={f.folder} className="nle-card flex items-center justify-between rounded-lg border border-border px-2.5 py-1.5">
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-semibold">📁 {f.name}</div>
                        <div className="text-[10px] tabular-nums text-muted-foreground">
                          {f.episodes.length} ep(s) · {f.hasCustomGlossary ? "Custom Glossary" : "Default Glossary"}
                        </div>
                      </div>
                      <button type="button" onClick={() => props.onRemoveBatchFolder(idx)} className="text-red-400 hover:text-red-300">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="nle-card space-y-2 rounded-lg border border-border p-2.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span>Auto-Skip ភាគរួចហើយ</span>
                    <Switch checked={props.batchSkipDone} onCheckedChange={props.onBatchSkipDoneChange} />
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Scan Subfolders</span>
                    <Switch checked={props.batchRecursive} onCheckedChange={props.onBatchRecursiveChange} />
                  </div>
                  <div className="flex gap-1.5">
                    <Button variant="emerald" size="sm" className="flex-1" disabled={props.batchRunning || !props.batchFolders.length} onClick={props.onStartBatch}>
                      <Play className="h-3 w-3" /> Start Batch
                    </Button>
                    <Button variant="destructive" size="sm" disabled={!props.batchRunning} onClick={props.onStopBatch}>
                      <Square className="h-3 w-3" />
                    </Button>
                  </div>
                </div>

                <div className="nle-card space-y-1.5 rounded-lg border border-border p-2 tabular-nums">
                  <div className="flex justify-between text-[10.5px]">
                    <span>
                      {finishedBatch}/{allBatchEps.length} eps ({props.batchFolders.length} folders)
                    </span>
                    <strong className="text-capcut-cyan">{batchPct}%</strong>
                  </div>
                  <Progress value={batchPct} />
                </div>
              </>
            )}

            {/* ==================== AUDIO ==================== */}
            {props.activeTab === "audio" && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">Dual-Track Audio Preview</span>
                  <Button variant="outline" size="xs" onClick={props.onLoadVoWav}>
                    + VO .WAV
                  </Button>
                </div>
                <div className="nle-card space-y-1.5 rounded-lg border border-border p-2.5 text-[11px] tabular-nums">
                  <div className="flex justify-between">
                    <span>Track 1 · Original BG</span>
                    <strong className="text-amber-300">{Math.round(props.bgVolume * 100)}% DUCK</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Track 2 · Khmer VO</span>
                    <strong className="text-emerald-300">{props.voWavLabel}</strong>
                  </div>
                  <code className="block break-all rounded bg-capcut-bg0 p-1.5 font-mono text-[10px] text-amber-300">
                    sidechaincompress=threshold={props.ducking.threshold}:ratio={props.ducking.ratio}:attack={props.ducking.attack}:release={props.ducking.release}
                  </code>
                </div>
              </>
            )}

            {/* ==================== TEXT & 10 KHMER KARAOKE SUBTITLE STYLES ==================== */}
            {props.activeTab === "text" && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">Khmer Karaoke &amp; ASS (10)</span>
                  <Button variant="outline" size="xs" onClick={props.onAddCaption}>
                    + Caption
                  </Button>
                </div>

                <div className="nle-card flex items-center justify-between rounded-lg border border-border px-2.5 py-2 text-[11px]">
                  <span className="font-semibold text-amber-300">Mouth-Sync Word Highlight</span>
                  <Switch checked={props.karaokeWordSync} onCheckedChange={props.onKaraokeWordSyncChange} />
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {SUBTITLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => props.onSubtitlePresetChange(opt.id)}
                      className={`relative flex flex-col items-center gap-1 rounded-lg border p-2 text-[10px] transition-[border-color,background-color,transform] duration-150 ease-out active:scale-[0.97] cursor-pointer ${
                        props.subtitlePreset === opt.id
                          ? "border-capcut-cyan bg-capcut-cyan/10 text-capcut-cyan"
                          : "border-border bg-capcut-bg2 text-muted-foreground hover:border-white/20"
                      }`}
                    >
                      {opt.tag && (
                        <span className="absolute right-1 top-1 rounded bg-amber-400/20 px-1 text-[8px] font-bold text-amber-300">
                          {opt.tag}
                        </span>
                      )}
                      <span className={`text-[11px] ${opt.sampleCls}`}>សាមសិបលាន!</span>
                      <span className="truncate font-medium">{opt.title}</span>
                    </button>
                  ))}
                </div>

                <div className="flex gap-1">
                  <Button variant="emerald" size="xs" className="flex-1" onClick={props.onAutoFixTens}>
                    Fix Tens
                  </Button>
                  <Button variant="secondary" size="xs" onClick={props.onDownloadSrt}>
                    <Download className="h-3 w-3" /> .SRT
                  </Button>
                  <Button variant="secondary" size="xs" onClick={props.onDownloadAss}>
                    <Download className="h-3 w-3" /> .ASS
                  </Button>
                </div>

                <div className="space-y-1.5">
                  {props.captions.map((cap) => {
                    const g = validateKhmerLine(cap.text);
                    return (
                      <div
                        key={cap.id}
                        onClick={() => props.onSelectCaption(cap)}
                        className={`rounded-lg border p-2 cursor-pointer transition-colors duration-150 ${
                          props.selectedCaptionId === cap.id
                            ? "border-capcut-cyan bg-capcut-cyan/10"
                            : "border-border bg-capcut-bg2 hover:border-white/20"
                        }`}
                      >
                        <div className="mb-0.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-muted-foreground">
                          <span>
                            #{cap.id} · {secondsToSrtTC(cap.start).slice(3, 8)} → {secondsToSrtTC(cap.end).slice(3, 8)}
                          </span>
                          <Badge variant={g.valid && !g.fixesApplied.length ? "emerald" : g.valid ? "amber" : "destructive"}>
                            {g.valid && !g.fixesApplied.length ? "PASS" : g.valid ? "TENS" : "FIX"}
                          </Badge>
                        </div>
                        <div className="text-xs text-slate-100">{cap.text}</div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* ==================== 8 STYLISH BLUR PRESETS ==================== */}
            {props.activeTab === "blur" && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">Stylish Blur Cover (8)</span>
                  <Switch
                    checked={props.blurConfig.enabled}
                    onCheckedChange={(v) => props.onBlurConfigChange({ enabled: v })}
                  />
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {BLUR_OPTIONS.map((opt) => {
                    const active = props.blurConfig.style === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => props.onBlurConfigChange({ enabled: true, style: opt.id })}
                        className={`flex flex-col gap-0.5 rounded-lg border p-2 text-left transition-[border-color,background-color,transform] duration-150 ease-out active:scale-[0.97] cursor-pointer ${
                          active
                            ? "border-capcut-cyan bg-capcut-cyan/10 text-capcut-cyan"
                            : "border-border bg-capcut-bg2 text-slate-200 hover:border-white/20"
                        }`}
                      >
                        <span className="text-[11px] font-bold">{opt.label}</span>
                        <span className="text-[9.5px] text-muted-foreground">{opt.desc}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="nle-card space-y-2.5 rounded-lg border border-border p-2.5 text-[11px] tabular-nums">
                  <div className="font-semibold text-slate-200">Blur Zone Position &amp; Strength</div>
                  <MiniSlider label="Pos Y" value={Math.round(props.blurConfig.y * 100)} min={0} max={92} suffix="%" onChange={(v) => props.onBlurConfigChange({ y: v / 100 })} />
                  <MiniSlider label="Height" value={Math.round(props.blurConfig.h * 100)} min={5} max={45} suffix="%" onChange={(v) => props.onBlurConfigChange({ h: v / 100 })} />
                  <MiniSlider label="Pos X" value={Math.round(props.blurConfig.x * 100)} min={0} max={80} suffix="%" onChange={(v) => props.onBlurConfigChange({ x: v / 100 })} />
                  <MiniSlider label="Width" value={Math.round(props.blurConfig.w * 100)} min={15} max={100} suffix="%" onChange={(v) => props.onBlurConfigChange({ w: v / 100 })} />
                  <MiniSlider label="Strength" value={props.blurConfig.strength} min={6} max={50} onChange={(v) => props.onBlurConfigChange({ strength: v })} />
                </div>
              </>
            )}

            {/* ==================== BRAND: ANIMATED LOGO (6) + SPONSORS LOWER-THIRD (5) ==================== */}
            {props.activeTab === "brand" && (
              <>
                {/* Animated Logo Overlay */}
                <div className="nle-card space-y-2 rounded-lg border border-border p-2.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-100">Animated Logo (6 Styles)</span>
                    <Switch
                      checked={props.logoConfig.enabled}
                      onCheckedChange={(v) => props.onLogoConfigChange({ enabled: v })}
                    />
                  </div>
                  <div className="flex gap-1">
                    <Input
                      value={props.logoConfig.text}
                      onChange={(e) => props.onLogoConfigChange({ text: e.target.value })}
                      placeholder="Channel badge text..."
                    />
                    <Button variant="outline" size="xs" onClick={props.onPickLogoImage} title="Upload PNG/WebP Logo">
                      <Upload className="h-3 w-3" /> PNG
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {LOGO_ANIM_OPTIONS.map((opt) => (
                      <Button
                        key={opt.id}
                        variant={props.logoConfig.style === opt.id ? "outline" : "secondary"}
                        size="xs"
                        onClick={() => props.onLogoConfigChange({ enabled: true, style: opt.id })}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>
                  <select
                    aria-label="Logo corner position"
                    value={props.logoConfig.position}
                    onChange={(e) => props.onLogoConfigChange({ position: e.target.value as LogoPosition })}
                    className="h-7 w-full rounded border border-border bg-capcut-bg0 px-2 text-[11px]"
                  >
                    <option value="top_right">Top Right</option>
                    <option value="top_left">Top Left</option>
                    <option value="center_top">Center Top</option>
                    <option value="bottom_left">Bottom Left</option>
                    <option value="bottom_right">Bottom Right</option>
                  </select>
                  <MiniSlider label="Opacity" value={Math.round(props.logoConfig.opacity * 100)} min={20} max={100} suffix="%" onChange={(v) => props.onLogoConfigChange({ opacity: v / 100 })} />
                </div>

                {/* Sponsors Lower-Third */}
                <div className="nle-card space-y-2 rounded-lg border border-border p-2.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-amber-300">Sponsors Lower-Third (5)</span>
                    <Switch
                      checked={props.sponsorConfig.enabled}
                      onCheckedChange={(v) => props.onSponsorConfigChange({ enabled: v })}
                    />
                  </div>
                  <Input
                    value={props.sponsorConfig.sponsorName}
                    onChange={(e) => props.onSponsorConfigChange({ sponsorName: e.target.value })}
                    placeholder="Sponsor Name (e.g. Angkor VIP Coffee)"
                  />
                  <Input
                    value={props.sponsorConfig.tagline}
                    onChange={(e) => props.onSponsorConfigChange({ tagline: e.target.value })}
                    placeholder="Khmer CTA / Telegram / Phone..."
                  />
                  <div className="space-y-1">
                    {SPONSOR_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => props.onSponsorConfigChange({ enabled: true, style: opt.id })}
                        className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[10.5px] font-semibold transition-colors duration-150 cursor-pointer ${
                          props.sponsorConfig.style === opt.id
                            ? "border-capcut-cyan bg-capcut-cyan/10 text-capcut-cyan"
                            : "border-border bg-capcut-bg0 text-slate-200 hover:border-white/20"
                        }`}
                      >
                        <span className={`h-2.5 w-2.5 rounded-full ${opt.accent}`} />
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-1 tabular-nums">
                    <label className="space-y-0.5 text-[9.5px] text-muted-foreground">
                      <span>Start (s)</span>
                      <Input
                        type="number"
                        step="0.5"
                        value={props.sponsorConfig.startSec}
                        onChange={(e) => props.onSponsorConfigChange({ startSec: Math.max(0, Number(e.target.value) || 0) })}
                      />
                    </label>
                    <label className="space-y-0.5 text-[9.5px] text-muted-foreground">
                      <span>Show (s)</span>
                      <Input
                        type="number"
                        step="0.5"
                        value={props.sponsorConfig.durationSec}
                        onChange={(e) => props.onSponsorConfigChange({ durationSec: Math.max(1, Number(e.target.value) || 5) })}
                      />
                    </label>
                    <label className="space-y-0.5 text-[9.5px] text-muted-foreground">
                      <span>Repeat (s)</span>
                      <Input
                        type="number"
                        step="5"
                        value={props.sponsorConfig.repeatEverySec}
                        onChange={(e) => props.onSponsorConfigChange({ repeatEverySec: Math.max(0, Number(e.target.value) || 0) })}
                      />
                    </label>
                  </div>
                </div>
              </>
            )}

            {/* ==================== ADS BREAKS SPLICER ==================== */}
            {props.activeTab === "ads" && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">Ads Breaks Splicer</span>
                  <Button variant="outline" size="xs" onClick={props.onPickAdVideo}>
                    <Upload className="h-3 w-3" /> Pick Ad .MP4
                  </Button>
                </div>

                <div className="nle-card space-y-2 rounded-lg border border-border p-2.5 text-[11px]">
                  <Input value={adLabel} onChange={(e) => setAdLabel(e.target.value)} placeholder="Ad Label (e.g. Mid-Roll Spot)" />
                  <Input value={adPath} onChange={(e) => setAdPath(e.target.value)} placeholder="Ad video path (.mp4)" />
                  <div className="grid grid-cols-2 gap-1.5 tabular-nums">
                    <label className="space-y-0.5 text-[10px] text-muted-foreground">
                      <span>Insert At (sec)</span>
                      <Input type="number" step="0.5" value={adAtSec} onChange={(e) => setAdAtSec(e.target.value)} />
                    </label>
                    <label className="space-y-0.5 text-[10px] text-muted-foreground">
                      <span>Max Duration (s)</span>
                      <Input type="number" step="1" value={adMaxDur} onChange={(e) => setAdMaxDur(e.target.value)} />
                    </label>
                  </div>
                  <div className="flex gap-1">
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => setAdAtSec(props.playhead.toFixed(1))}
                      title="Use current playhead time"
                    >
                      @ Playhead ({props.playhead.toFixed(1)}s)
                    </Button>
                    <Button
                      variant="default"
                      size="xs"
                      className="flex-1"
                      onClick={() => {
                        if (!adPath.trim()) return;
                        props.onAddAdBreak({
                          label: adLabel.trim() || "Sponsor Ad",
                          adPath: adPath.trim(),
                          insertAtSec: Math.max(0, Number(adAtSec) || 0),
                          maxDurationSec: Math.max(0, Number(adMaxDur) || 0),
                          volume: 1.0,
                        });
                      }}
                    >
                      <Plus className="h-3 w-3" /> Insert Ad Break
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  {props.adBreaks.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border p-3 text-center text-[11px] text-muted-foreground">
                      No Ad Breaks yet. Add Pre-roll (0s), Mid-roll, or Post-roll ad clips above.
                    </p>
                  ) : (
                    props.adBreaks.map((ad) => (
                      <div
                        key={ad.id}
                        onClick={() => props.onJumpToTime(ad.insertAtSec)}
                        className="nle-card flex items-center justify-between gap-2 rounded-lg border border-rose-500/35 px-2.5 py-2 cursor-pointer hover:border-rose-400"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-rose-200">
                            <Megaphone className="h-3 w-3 text-rose-400" />
                            <span className="truncate">{ad.label}</span>
                          </div>
                          <div className="truncate font-mono text-[9.5px] tabular-nums text-muted-foreground">
                            @ {ad.insertAtSec.toFixed(1)}s · {ad.maxDurationSec > 0 ? `${ad.maxDurationSec}s cap` : "Full"} · {ad.adPath}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${ad.label}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            props.onRemoveAdBreak(ad.id);
                          }}
                          className="text-red-400 hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}

            {/* ==================== LUT FILTERS + QUICK STICKERS ==================== */}
            {props.activeTab === "filters" && (
              <>
                <div className="text-xs font-bold">Drama LUT Filters</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ["none", "Original"],
                      ["teal_orange", "Teal & Orange"],
                      ["warm_romance", "Warm Romance"],
                      ["cold_thriller", "Cold Thriller"],
                      ["high_contrast", "High Contrast"],
                      ["bw_noir", "B&W Noir"],
                    ] as const
                  ).map(([k, lbl]) => (
                    <Button key={k} variant={props.activeFilter === k ? "outline" : "secondary"} size="sm" onClick={() => props.onFilterChange(k)}>
                      {lbl}
                    </Button>
                  ))}
                </div>

                <div className="pt-1 text-xs font-bold">Lens FX</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    ["none", "None"],
                    ["vignette", "Vignette"],
                    ["glow", "Dream Glow"],
                    ["blur_bg", "Soft Focus"],
                  ].map(([k, lbl]) => (
                    <Button key={k} variant={props.activeEffect === k ? "outline" : "secondary"} size="sm" onClick={() => props.onEffectChange(k)}>
                      {lbl}
                    </Button>
                  ))}
                </div>

                <div className="pt-1 text-xs font-bold">Khmer Drama Badges</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {["ភាគ ០១", "ភាគបន្ត...", "រឿងភាគចិន និយាយខ្មែរ", "FULL HD 9:16"].map((st) => (
                    <Button key={st} variant="secondary" size="xs" onClick={() => props.onAddSticker(st)}>
                      + {st}
                    </Button>
                  ))}
                </div>
              </>
            )}

            {/* ==================== GLOSSARY ==================== */}
            {props.activeTab === "glossary" && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">series_glossary.json</span>
                  <Button variant="outline" size="xs" onClick={props.onAddGlossaryChar}>
                    + Character
                  </Button>
                </div>
                <div className="space-y-1.5">
                  {props.glossary.characters.map((ch, idx) => (
                    <div key={idx} className="grid grid-cols-[1fr_1fr_44px_22px] items-center gap-1 rounded-md border border-border bg-capcut-bg2 p-1.5">
                      <Input value={ch.zh} onChange={(e) => props.onUpdateGlossaryChar(idx, "zh", e.target.value)} placeholder="中文" />
                      <Input value={ch.km} onChange={(e) => props.onUpdateGlossaryChar(idx, "km", e.target.value)} placeholder="ខ្មែរ" />
                      <select
                        aria-label="Gender"
                        value={ch.gender}
                        onChange={(e) => props.onUpdateGlossaryChar(idx, "gender", e.target.value)}
                        className="h-7 rounded border border-border bg-capcut-bg0 px-1 text-[11px]"
                      >
                        <option value="M">M</option>
                        <option value="F">F</option>
                      </select>
                      <button type="button" onClick={() => props.onDeleteGlossaryChar(idx)} className="text-red-400">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <Button variant="emerald" size="sm" className="w-full" onClick={props.onSaveGlossary}>
                  Save series_glossary.json
                </Button>
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </aside>
  );
};

interface MiniSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  suffix?: string;
  onChange: (val: number) => void;
}

const MiniSlider: React.FC<MiniSliderProps> = ({ label, value, min, max, suffix = "", onChange }) => (
  <div className="grid grid-cols-[54px_1fr_36px] items-center gap-2 text-[10.5px] tabular-nums">
    <span className="text-muted-foreground">{label}</span>
    <Slider value={[value]} min={min} max={max} onValueChange={([v]) => onChange(v)} />
    <span className="text-right font-mono text-[10px] text-foreground">
      {value}
      {suffix}
    </span>
  </div>
);
