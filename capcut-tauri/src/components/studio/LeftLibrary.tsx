import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BookOpen,
  Bot,
  Clapperboard,
  Download,
  FolderKanban,
  FolderPlus,
  Layers,
  Music,
  Palette,
  Play,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Type,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { secondsToSrtTC, validateKhmerLine } from "@/lib/khmerGate";
import type {
  BatchFolder,
  DuckingConfig,
  FilterPreset,
  KhmerCaption,
  LeftTabKey,
  MediaAsset,
  SeriesGlossary,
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
  // Stickers, FX, Trans, Filters
  activeEffect: string;
  onEffectChange: (fx: string) => void;
  activeTransition: string;
  onTransitionChange: (tr: string) => void;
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
  { id: "text", label: "Text", icon: <Type className="h-3.5 w-3.5" /> },
  { id: "stickers", label: "Stick", icon: <Sparkles className="h-3.5 w-3.5" /> },
  { id: "effects", label: "FX", icon: <Wand2 className="h-3.5 w-3.5" /> },
  { id: "transitions", label: "Trans", icon: <Layers className="h-3.5 w-3.5" /> },
  { id: "filters", label: "LUT", icon: <Palette className="h-3.5 w-3.5" /> },
  { id: "glossary", label: "Gloss", icon: <BookOpen className="h-3.5 w-3.5" /> },
];

export const LeftLibrary: React.FC<LeftLibraryProps> = (props) => {
  const [manualFolder, setManualFolder] = useState("");
  const allBatchEps = props.batchFolders.flatMap((f) => f.episodes);
  const finishedBatch = allBatchEps.filter((e) => ["done", "skipped", "failed"].includes(e.status)).length;
  const batchPct = allBatchEps.length ? Math.round((finishedBatch / allBatchEps.length) * 100) : 0;

  return (
    <aside className="flex min-h-0 flex-col border-r border-border bg-capcut-bg1">
      {/* 5x2 CapCut Icon Tab Grid */}
      <nav className="grid grid-cols-5 gap-0.5 border-b border-border bg-capcut-bg0 p-1">
        {TABS.map((t) => {
          const active = props.activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => props.onTabChange(t.id)}
              className={`relative flex flex-col items-center gap-0.5 rounded-md py-1.5 text-[9.5px] font-semibold transition-colors cursor-pointer ${
                active ? "bg-capcut-cyan/10 text-capcut-cyan" : "text-muted-foreground hover:bg-capcut-bg2 hover:text-foreground"
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
              {active && (
                <motion.span
                  layoutId="left-tab-indicator"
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
          <motion.div
            key={props.activeTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
            className="flex flex-col gap-2.5"
          >
            {/* ==================== MEDIA ==================== */}
            {props.activeTab === "media" && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">Project Media</span>
                  <div className="flex gap-1">
                    <Button variant="outline" size="xs" onClick={props.onImportVideo}>
                      <Plus className="h-3 w-3" /> Import
                    </Button>
                    <Button variant="secondary" size="xs" onClick={props.onImportSrt}>
                      + SRT
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {props.mediaBin.map((m) => (
                    <motion.div
                      key={m.id}
                      whileHover={{ scale: 1.02 }}
                      className="group relative overflow-hidden rounded-lg border border-border bg-capcut-bg2 hover:border-capcut-cyan cursor-pointer"
                      onDoubleClick={() => props.onAddMediaToTimeline(m)}
                    >
                      <div
                        className="relative flex h-16 items-center justify-center text-xl"
                        style={{ background: `linear-gradient(135deg, ${m.color}, #0d111d)` }}
                      >
                        🎬
                        <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1 py-0.5 font-mono text-[9.5px]">
                          {m.duration.toFixed(1)}s
                        </span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            props.onAddMediaToTimeline(m);
                          }}
                          className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-capcut-cyan text-[#061018] font-black shadow"
                          title="Add to V1 Main Track"
                        >
                          +
                        </button>
                      </div>
                      <div className="truncate px-2 py-1 text-[10.5px]">{m.name}</div>
                    </motion.div>
                  ))}
                </div>
              </>
            )}

            {/* ==================== AI DRAMA 4-ENGINE ==================== */}
            {props.activeTab === "aidrama" && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">M4U 4-Engine AI Dubbing</span>
                  <Badge variant="emerald">1-Click</Badge>
                </div>

                <div className="space-y-2 rounded-lg border border-border bg-capcut-bg2 p-2.5 text-[11px]">
                  <label className="block space-y-1">
                    <span className="text-muted-foreground">Engine 1 · ASR Mode</span>
                    <select
                      value={props.asrMode}
                      onChange={(e) => props.onAsrModeChange(e.target.value)}
                      className="h-7 w-full rounded-md border border-border bg-capcut-bg0 px-2 text-[11px]"
                    >
                      <option value="auto">Smart Auto (SenseVoice → Groq)</option>
                      <option value="local">Local Offline (SenseVoice + VAD)</option>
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

                  <label className="block space-y-1">
                    <span className="text-muted-foreground">Engine 4 · Subtitle Burn-In</span>
                    <select
                      value={props.subtitlePreset}
                      onChange={(e) => props.onSubtitlePresetChange(e.target.value as SubtitlePreset)}
                      className="h-7 w-full rounded-md border border-border bg-capcut-bg0 px-2 text-[11px]"
                    >
                      <option value="m4u_drama">M4U Drama (Bold White + Outline)</option>
                      <option value="neon_amber">Neon Amber (Gold Highlight)</option>
                      <option value="tiktok_box">TikTok Box (Dark Pill BG)</option>
                      <option value="cinema_clean">Cinema Clean</option>
                    </select>
                  </label>

                  <Button variant="emerald" className="w-full" onClick={() => props.onRunEngine("full")}>
                    ⚡ 1-Click Auto-Dub (ចាំយកវីដេអូ)
                  </Button>
                </div>

                {[
                  ["asr", "1. ASR Transcribe (16kHz + VAD)"],
                  ["translate", "2. Translate + Glossary + Khmer Gate"],
                  ["tts", "3. Edge-TTS Queue + atempo (1.6x)"],
                  ["render", "4. FFmpeg 9:16 + Sidechain Duck 18%"],
                ].map(([key, lbl]) => (
                  <div key={key} className="space-y-1.5 rounded-lg border border-border bg-capcut-bg2 p-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span>{lbl}</span>
                      <Button variant="secondary" size="xs" onClick={() => props.onRunEngine(key)}>
                        {key === "render" ? "Export" : "Run"}
                      </Button>
                    </div>
                    <Progress value={props.engineProgress[key] ?? 0} />
                  </div>
                ))}

                <pre className="max-h-24 overflow-y-auto rounded-lg border border-border bg-capcut-bg0 p-2 font-mono text-[10px] text-slate-300 whitespace-pre-wrap">
                  {props.aiLogs.join("\n")}
                </pre>
              </>
            )}

            {/* ==================== BATCH MULTI-FOLDER ==================== */}
            {props.activeTab === "batch" && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">Batch 1 / Multi-Folder</span>
                  <Button variant="outline" size="xs" onClick={props.onPickBatchFolders}>
                    <FolderPlus className="h-3 w-3" /> Add Folder(s)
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
                    <div key={f.folder} className="flex items-center justify-between rounded-lg border border-border bg-capcut-bg2 px-2.5 py-1.5">
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-bold">📁 {f.name}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {f.episodes.length} ep(s) · {f.hasCustomGlossary ? "✓ Custom Glossary" : "Default Glossary"}
                        </div>
                      </div>
                      <button onClick={() => props.onRemoveBatchFolder(idx)} className="text-red-400 hover:text-red-300">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="space-y-2 rounded-lg border border-border bg-capcut-bg2 p-2.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span>Auto-Skip ភាគរួចហើយ (RESUME ✓)</span>
                    <Switch checked={props.batchSkipDone} onCheckedChange={props.onBatchSkipDoneChange} />
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Scan Subfolders (Recursive)</span>
                    <Switch checked={props.batchRecursive} onCheckedChange={props.onBatchRecursiveChange} />
                  </div>
                  <div className="flex gap-1.5">
                    <Button variant="emerald" size="sm" className="flex-1" disabled={props.batchRunning || !props.batchFolders.length} onClick={props.onStartBatch}>
                      <Play className="h-3 w-3" /> 1-Click Start Batch
                    </Button>
                    <Button variant="destructive" size="sm" disabled={!props.batchRunning} onClick={props.onStopBatch}>
                      <Square className="h-3 w-3" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5 rounded-lg border border-border bg-capcut-bg2 p-2">
                  <div className="flex justify-between text-[10.5px]">
                    <span>
                      {props.batchRunning ? "Running" : "Queue"} · {finishedBatch}/{allBatchEps.length} eps ({props.batchFolders.length} folders)
                    </span>
                    <strong className="text-capcut-cyan">{batchPct}%</strong>
                  </div>
                  <Progress value={batchPct} />
                </div>

                <div className="space-y-1">
                  {allBatchEps.map((ep, i) => (
                    <div key={`${ep.folder}-${ep.filename}-${i}`} className="flex items-center justify-between rounded border border-border bg-capcut-bg0 px-2 py-1 text-[10.5px]">
                      <span className="truncate">
                        {i + 1}. {ep.folder}/{ep.filename}
                      </span>
                      <Badge
                        variant={
                          ep.status === "done"
                            ? "emerald"
                            : ep.status === "running"
                            ? "default"
                            : ep.status === "skipped"
                            ? "amber"
                            : ep.status === "failed"
                            ? "destructive"
                            : "muted"
                        }
                      >
                        {ep.status.toUpperCase()}
                      </Badge>
                    </div>
                  ))}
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
                <div className="space-y-1.5 rounded-lg border border-border bg-capcut-bg2 p-2.5 text-[11px]">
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

            {/* ==================== TEXT & KHMER SUBTITLES ==================== */}
            {props.activeTab === "text" && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">Khmer ASS Presets</span>
                  <Button variant="outline" size="xs" onClick={props.onAddCaption}>
                    + Caption
                  </Button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ["m4u_drama", "M4U Drama", "text-white font-extrabold"],
                      ["neon_amber", "Neon Amber", "text-amber-300 font-extrabold"],
                      ["tiktok_box", "TikTok Box", "bg-[#0a0f1e] px-1.5 rounded text-white font-bold"],
                      ["cinema_clean", "Cinema Clean", "text-slate-200 font-medium"],
                    ] as const
                  ).map(([id, title, cls]) => (
                    <button
                      key={id}
                      onClick={() => props.onSubtitlePresetChange(id)}
                      className={`flex flex-col items-center gap-1 rounded-lg border p-2 text-[10.5px] cursor-pointer ${
                        props.subtitlePreset === id ? "border-capcut-cyan bg-capcut-cyan/10 text-capcut-cyan" : "border-border bg-capcut-bg2 text-muted-foreground"
                      }`}
                    >
                      <span className={`text-xs ${cls}`}>សាមសិបលាន!</span>
                      <span>{title}</span>
                    </button>
                  ))}
                </div>

                <div className="flex gap-1">
                  <Button variant="emerald" size="xs" className="flex-1" onClick={props.onAutoFixTens}>
                    ✓ Fix Khmer Tens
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
                        className={`rounded-lg border p-2 cursor-pointer ${
                          props.selectedCaptionId === cap.id ? "border-capcut-cyan bg-capcut-cyan/10" : "border-border bg-capcut-bg2"
                        }`}
                      >
                        <div className="mb-0.5 flex items-center justify-between font-mono text-[10px] text-muted-foreground">
                          <span>
                            #{cap.id} · {secondsToSrtTC(cap.start).slice(3, 8)} → {secondsToSrtTC(cap.end).slice(3, 8)}
                          </span>
                          <Badge variant={g.valid && !g.fixesApplied.length ? "emerald" : g.valid ? "amber" : "destructive"}>
                            {g.valid && !g.fixesApplied.length ? "✓ PASS" : g.valid ? "⚠ TENS" : "✗ FIX"}
                          </Badge>
                        </div>
                        <div className="text-xs">{cap.text}</div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* ==================== STICKERS ==================== */}
            {props.activeTab === "stickers" && (
              <div className="grid grid-cols-2 gap-1.5">
                {["ភាគ ០១", "ភាគបន្ត...", "រឿងភាគចិន និយាយខ្មែរ", "FULL HD 9:16", "កុំភ្លេច Follow ❤️", "ថៅកែធំ VS លេខា"].map((st) => (
                  <Button key={st} variant="secondary" size="sm" onClick={() => props.onAddSticker(st)}>
                    ✨ {st}
                  </Button>
                ))}
              </div>
            )}

            {/* ==================== EFFECTS ==================== */}
            {props.activeTab === "effects" && (
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  ["none", "🚫 None"],
                  ["vignette", "🌑 Vignette"],
                  ["glow", "✨ Dream Glow"],
                  ["blur_bg", "💧 Soft Focus"],
                ].map(([k, lbl]) => (
                  <Button key={k} variant={props.activeEffect === k ? "outline" : "secondary"} size="sm" onClick={() => props.onEffectChange(k)}>
                    {lbl}
                  </Button>
                ))}
              </div>
            )}

            {/* ==================== TRANSITIONS ==================== */}
            {props.activeTab === "transitions" && (
              <div className="grid grid-cols-2 gap-1.5">
                {["none", "dissolve", "dip_black", "whip_pan", "zoom_in", "glitch"].map((tr) => (
                  <Button key={tr} variant={props.activeTransition === tr ? "outline" : "secondary"} size="sm" onClick={() => props.onTransitionChange(tr)}>
                    {tr}
                  </Button>
                ))}
              </div>
            )}

            {/* ==================== LUT FILTERS ==================== */}
            {props.activeTab === "filters" && (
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
                <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-2 text-[10.5px] text-amber-200">
                  Inject គ្រប់ភាគ · កូនចៅ → ថៅកែ: «ខ្ញុំ / ថៅកែ» (ហាម «អញ»!)
                </div>
                <div className="space-y-1.5">
                  {props.glossary.characters.map((ch, idx) => (
                    <div key={idx} className="grid grid-cols-[1fr_1fr_44px_22px] items-center gap-1 rounded-md border border-border bg-capcut-bg2 p-1.5">
                      <Input value={ch.zh} onChange={(e) => props.onUpdateGlossaryChar(idx, "zh", e.target.value)} placeholder="中文" />
                      <Input value={ch.km} onChange={(e) => props.onUpdateGlossaryChar(idx, "km", e.target.value)} placeholder="ខ្មែរ" />
                      <select
                        value={ch.gender}
                        onChange={(e) => props.onUpdateGlossaryChar(idx, "gender", e.target.value)}
                        className="h-7 rounded border border-border bg-capcut-bg0 px-1 text-[11px]"
                      >
                        <option value="M">M</option>
                        <option value="F">F</option>
                      </select>
                      <button onClick={() => props.onDeleteGlossaryChar(idx)} className="text-red-400">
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
