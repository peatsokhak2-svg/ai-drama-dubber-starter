import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  AudioWaveform,
  BookOpen,
  CheckCircle2,
  Clapperboard,
  Cpu,
  Download,
  FileVideo,
  Film,
  KeyRound,
  Languages,
  Lock,
  Mic,
  Play,
  Plus,
  ScanText,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { GeminiWebAssistPanel } from "@/components/studio/GeminiWebAssistPanel";
import { secondsToSrtTC, validateKhmerLine } from "@/lib/khmerGate";
import { PANEL_TRANSITION, SPRING_SNAPPY } from "@/lib/motion";
import type { ModelsStatusInfo } from "@/lib/tauriBridge";
import type {
  DuckingConfig,
  GeminiPoolProfile,
  KhmerCaption,
  SeriesGlossary,
  SubtitlePreset,
} from "@/lib/types";

interface AIDramaWorkspaceProps {
  sourceVideoPath: string;
  onSourceVideoPathChange: (p: string) => void;
  onPickVideo: () => void;
  asrMode: string;
  onAsrModeChange: (m: string) => void;
  ttsVoice: string;
  onTtsVoiceChange: (v: string) => void;
  subtitlePreset: SubtitlePreset;
  onSubtitlePresetChange: (p: SubtitlePreset) => void;
  karaokeWordSync: boolean;
  onKaraokeWordSyncChange: (v: boolean) => void;
  burnSubtitles: boolean;
  onBurnSubtitlesChange: (v: boolean) => void;
  bgVolume: number;
  ducking: DuckingConfig;
  captions: KhmerCaption[];
  onUpdateCaptionText: (id: number, text: string) => void;
  onApplyCaptionUpdates: (updates: Record<number, string>, summaryMsg: string) => void;
  onDownloadZeroDriftSrt: () => void;
  onNotify: (msg: string) => void;
  onAutoFixTens: () => void;
  glossary: SeriesGlossary;
  onUpdateGlossaryChar: (idx: number, field: "zh" | "km" | "gender" | "role", value: string) => void;
  onAddGlossaryChar: () => void;
  onDeleteGlossaryChar: (idx: number) => void;
  onSaveGlossary: () => void;
  geminiPool: GeminiPoolProfile[];
  onAddGeminiProfile: (label: string, rawKey: string, rpmLimit: number) => void;
  onRemoveGeminiProfile: (id: string) => void;
  onToggleGeminiPause: (id: string) => void;
  engineProgress: Record<string, number>;
  aiLogs: string[];
  modelsStatus: ModelsStatusInfo | null;
  onRunEngine: (stage: string) => void;
  onOpenCapCut: () => void;
  onOpenExport: () => void;
}

type EngineTab = "asr" | "translate" | "tts" | "render";

const VAD_BARS = [38, 62, 12, 10, 10, 12, 74, 52, 44, 82, 60, 34, 70, 10, 10, 12, 10, 68, 76, 48, 64, 54, 42, 12, 10, 10];
const DUCK_VO_BARS = [70, 92, 62, 85, 96, 54, 72, 64, 88, 98, 45, 58, 76, 62, 48, 30, 52, 66, 78, 84, 58, 64, 42, 68, 74, 52];

const PRESET_CHIPS: { id: SubtitlePreset; label: string }[] = [
  { id: "karaoke_gold_pop", label: "Karaoke Gold Pop" },
  { id: "karaoke_cyan_box", label: "Karaoke Cyan Box" },
  { id: "karaoke_emerald_glow", label: "Emerald Glow" },
  { id: "karaoke_fire_red", label: "Fire Drama" },
  { id: "hormozi_viral", label: "Viral Pop" },
  { id: "royal_purple", label: "Royal Violet" },
  { id: "m4u_drama", label: "M4U Classic" },
  { id: "neon_amber", label: "Neon Amber" },
  { id: "tiktok_box", label: "TikTok Box" },
  { id: "cinema_clean", label: "Cinema Clean" },
];

export const AIDramaWorkspace: React.FC<AIDramaWorkspaceProps> = ({
  sourceVideoPath,
  onSourceVideoPathChange,
  onPickVideo,
  asrMode,
  onAsrModeChange,
  ttsVoice,
  onTtsVoiceChange,
  subtitlePreset,
  onSubtitlePresetChange,
  karaokeWordSync,
  onKaraokeWordSyncChange,
  burnSubtitles,
  onBurnSubtitlesChange,
  bgVolume,
  ducking,
  captions,
  onUpdateCaptionText,
  onApplyCaptionUpdates,
  onDownloadZeroDriftSrt,
  onNotify,
  onAutoFixTens,
  glossary,
  onUpdateGlossaryChar,
  onAddGlossaryChar,
  onDeleteGlossaryChar,
  onSaveGlossary,
  geminiPool,
  onAddGeminiProfile,
  onRemoveGeminiProfile,
  onToggleGeminiPause,
  engineProgress,
  aiLogs,
  modelsStatus,
  onRunEngine,
  onOpenCapCut,
  onOpenExport,
}) => {
  const [selectedEngine, setSelectedEngine] = useState<EngineTab>("translate");
  const [translateMode, setTranslateMode] = useState<"web_assist" | "api_pool">("web_assist");
  const [newKeyLabel, setNewKeyLabel] = useState("");
  const [newKeySecret, setNewKeySecret] = useState("");
  const [newKeyRpm, setNewKeyRpm] = useState("10");

  const gateStats = captions.reduce(
    (acc, cap) => {
      const g = validateKhmerLine(cap.text);
      if (g.valid && !g.fixesApplied.length) acc.pass += 1;
      else if (g.valid) acc.tens += 1;
      else acc.fail += 1;
      return acc;
    },
    { pass: 0, tens: 0, fail: 0 }
  );

  const healthyKeys = geminiPool.filter((k) => k.status === "healthy").length;

  const engineCards: {
    id: EngineTab;
    num: string;
    title: string;
    pill: string;
    badgeVar: "emerald" | "violet" | "amber" | "default";
    icon: React.ReactNode;
  }[] = [
    { id: "asr", num: "01", title: "Paraformer 8GB + OCR", pill: asrMode.toUpperCase(), badgeVar: "emerald", icon: <AudioWaveform className="h-4 w-4" /> },
    {
      id: "translate",
      num: "02",
      title: translateMode === "web_assist" ? "Gemini Web (0 API)" : "Gemini Pool + Glossary",
      pill: translateMode === "web_assist" ? "0 LOCK" : `${healthyKeys}/${geminiPool.length} Keys`,
      badgeVar: "violet",
      icon: <Languages className="h-4 w-4" />,
    },
    { id: "tts", num: "03", title: "Edge-TTS (FREE) + PCM", pill: ttsVoice.includes("Sreymom") ? "Sreymom" : ttsVoice.includes("Puck") ? "Puck" : "Piseth", badgeVar: "amber", icon: <Mic className="h-4 w-4" /> },
    { id: "render", num: "04", title: "Render + FX + Ads", pill: "9:16", badgeVar: "default", icon: <Film className="h-4 w-4" /> },
  ];

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-capcut-bg0 p-4">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3.5">
        {/* ==================== ACTION-FIRST HEADER BAR (NO AI SLOP) ==================== */}
        <div className="nle-surface flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3.5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-bold tracking-[-0.02em] text-foreground">
                កម្មវិធីបកប្រែ និងបញ្ចូលសំឡេងរឿង <span className="text-capcut-cyan">AI Drama Pro</span>
              </h1>
              <Badge variant={modelsStatus?.sensevoice_installed ? "emerald" : "muted"}>
                {modelsStatus?.sensevoice_installed ? "Local ONNX Ready" : "Paraformer / Cloud Auto"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              8GB RAM / i5 Zero-Word-Drop ASR · Chinese OCR → Khmer · Multi-Key Gemini Guard · CapCut FX &amp; Ads Splicer
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="secondary" size="sm" onClick={() => onRunEngine("models")}>
              <Download className="h-3.5 w-3.5" /> Models (Paraformer/VAD)
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onRunEngine("ocr")}>
              <ScanText className="h-3.5 w-3.5 text-capcut-cyan" /> OCR ចិន→ខ្មែរ
            </Button>
            <Button variant="outline" size="sm" onClick={onOpenCapCut}>
              <Clapperboard className="h-3.5 w-3.5" /> CapCut Editor
            </Button>
            <Button variant="emerald" size="sm" onClick={() => onRunEngine("full")} className="px-3.5">
              <Zap className="h-3.5 w-3.5" /> 1-Click Auto-Dub
            </Button>
          </div>
        </div>

        {/* ==================== SOURCE EPISODE BAR ==================== */}
        <div className="nle-card flex flex-wrap items-center gap-2.5 rounded-xl border border-border px-3 py-2.5">
          <FileVideo className="h-4 w-4 shrink-0 text-capcut-cyan" />
          <Input
            aria-label="Source drama episode path"
            value={sourceVideoPath}
            onChange={(e) => onSourceVideoPathChange(e.target.value)}
            placeholder="ជ្រើសរើសវីដេអូរឿងភាគ (.mp4 / .mkv / .mov) ដើម្បីចាប់ផ្តើម 4-Engine Pipeline..."
            className="h-8 flex-1"
          />
          <Button variant="secondary" size="sm" onClick={onPickVideo}>
            ជ្រើសរើសវីដេអូ
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onRunEngine("demo")}>
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Self-Test
          </Button>
        </div>

        {/* ==================== 4 MODULAR ENGINE STEPPER (affectUI TRACE STYLE) ==================== */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {engineCards.map((eng) => {
            const active = selectedEngine === eng.id;
            const pct = engineProgress[eng.id] ?? 0;
            return (
              <button
                key={eng.id}
                type="button"
                onClick={() => setSelectedEngine(eng.id)}
                className={`nle-card relative flex flex-col gap-2 rounded-xl border p-3 text-left transition-[border-color,background-color,transform] duration-150 ease-out active:scale-[0.99] cursor-pointer ${
                  active
                    ? "border-capcut-cyan/75 bg-[#161c29]"
                    : "border-border hover:border-white/20"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="engine-active-bar"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-x-4 top-0 h-[2px] rounded-b-full bg-capcut-cyan"
                  />
                )}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold">
                    <span className={active ? "text-capcut-cyan" : "text-muted-foreground"}>{eng.icon}</span>
                    <span className="truncate">
                      {eng.num}. {eng.title}
                    </span>
                  </div>
                  <Badge variant={eng.badgeVar} className="shrink-0 tabular-nums">
                    {eng.pill}
                  </Badge>
                </div>
                <Progress value={pct} />
                <div className="flex items-center justify-between text-[10.5px] tabular-nums text-muted-foreground">
                  <span>{pct >= 100 ? "Completed" : pct > 0 ? `Running ${Math.round(pct)}%` : "Ready"}</span>
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (eng.id === "render") onOpenExport();
                      else onRunEngine(eng.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation();
                        if (eng.id === "render") onOpenExport();
                        else onRunEngine(eng.id);
                      }
                    }}
                    className="rounded border border-border bg-capcut-bg0 px-2 py-0.5 font-semibold text-capcut-cyan hover:border-capcut-cyan"
                  >
                    {eng.id === "render" ? "Export" : "Run"}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* ==================== ACTIVE ENGINE DEEP STUDIO VIEW ==================== */}
        <AnimatePresence mode="wait">
          <motion.div
            key={selectedEngine}
            {...PANEL_TRANSITION}
            className="nle-surface rounded-xl border border-border p-4"
          >
            {/* ---------- ENGINE 1: 8GB RAM i5 PARAFORMER-ZH + ZERO-WORD-DROP VAD + CHINESE OCR ---------- */}
            {selectedEngine === "asr" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold">
                      ជំហាន ១ · 8GB RAM / i5 Zero-Word-Drop ASR (Paraformer-zh) + Chinese OCR → Khmer
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Pre-pad +0.18s / Post-pad +0.22s overlap VAD · ~220MB RAM int8 ONNX · Scan អក្សរចិនលើវីដេអូចេញខ្មែរស្វ័យប្រវត្តិ
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => onRunEngine("ocr")}>
                      <ScanText className="h-3.5 w-3.5" /> Run Chinese OCR → Khmer
                    </Button>
                    <Button variant="default" size="sm" onClick={() => onRunEngine("asr")}>
                      <Play className="h-3.5 w-3.5" /> Run Step 1 ({asrMode})
                    </Button>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <div className="nle-well space-y-2 rounded-lg border border-border p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-amber-300">8GB RAM / Intel i5 Zero-Word-Drop Guard</span>
                      <Badge variant="emerald">~220MB RAM</Badge>
                    </div>
                    <code className="block rounded bg-capcut-bg1 p-2 font-mono text-[10.5px] text-emerald-300">
                      pre_pad=+0.18s · post_pad=+0.22s · merge_gap=0.30s · overlap=0.40s · threads&lt;=4
                    </code>
                    <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <Cpu className="h-3.5 w-3.5 shrink-0 text-capcut-cyan" />
                      Paraformer-zh int8 ONNX + gc.collect() មិនកាត់ពាក្យដើម/ចុង និងរត់រលូនលើ Laptop i5 RAM 8GB
                    </div>
                  </div>

                  <div className="nle-well space-y-2 rounded-lg border border-border p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-emerald-300">Silero VAD Overlapping Gate</span>
                      <Badge variant="muted">WINDOW_SIZE=512</Badge>
                    </div>
                    <div className="flex h-11 items-end gap-1 pt-1">
                      {VAD_BARS.map((h, i) => (
                        <div
                          key={i}
                          style={{ height: `${h}%` }}
                          className={`flex-1 rounded-sm ${h > 20 ? "bg-emerald-400/90" : "bg-slate-700/50"}`}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* 5 Mode Cards: Paraformer, OCR->Khmer, Hybrid, Smart Auto, Cloud */}
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                  {[
                    {
                      id: "paraformer",
                      tag: "8GB i5 BEST",
                      title: "Paraformer-zh",
                      desc: "Offline int8 ONNX (~220MB RAM), មិនបាត់ពាក្យចិន លឿនលើ CPU i5",
                    },
                    {
                      id: "ocr",
                      tag: "HARDSUB OCR",
                      title: "Chinese OCR → ខ្មែរ",
                      desc: "RapidOCR ស្កេនអក្សរចិនបាតអេក្រង់ រួចបកប្រែជា .km.srt ស្វ័យប្រវត្តិ",
                    },
                    {
                      id: "hybrid",
                      tag: "ZERO-MISS",
                      title: "Hybrid ASR + OCR",
                      desc: "រួមបញ្ចូលសម្លេង Paraformer + អក្សរចិន OCR កុំអោយបាត់សូម្បី១ឃ្លា",
                    },
                    {
                      id: "auto",
                      tag: "SMART AUTO",
                      title: "Auto Fallback",
                      desc: "Paraformer-zh → SenseVoice → Groq Whisper Cloud ស្វ័យប្រវត្តិ",
                    },
                    {
                      id: "cloud",
                      tag: "CLOUD 30×",
                      title: "Groq Whisper",
                      desc: "whisper-large-v3-turbo · 0 RAM PC (ត្រូវការ GROQ_API_KEY)",
                    },
                  ].map((opt) => {
                    const selected = asrMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onAsrModeChange(opt.id)}
                        className={`flex flex-col gap-1.5 rounded-xl border p-3 text-left transition-[border-color,background-color,transform] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                          selected
                            ? "border-capcut-cyan bg-capcut-cyan/10"
                            : "border-border bg-capcut-bg2 hover:border-white/20"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <Badge variant={selected ? "default" : "muted"}>{opt.tag}</Badge>
                          {selected && <CheckCircle2 className="h-3.5 w-3.5 text-capcut-cyan" />}
                        </div>
                        <div className="text-xs font-bold text-foreground">{opt.title}</div>
                        <p className="text-[10.5px] leading-relaxed text-muted-foreground">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ---------- ENGINE 2: GEMINI WEB ASSIST (0 API KEY) / API KEY POOL + ZERO-DRIFT SRT + GLOSSARY ---------- */}
            {selectedEngine === "translate" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold">
                      ជំហាន ២ · Gemini Web Assist (0 API Key · 0 Lock) + 4-Layer Khmer Gate
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      1-Click Copy Chunk Prompt (+ Glossary) → បិទភ្ជាប់លើ gemini.google.com ដោយដៃ → Paste មកវិញ → Zero-Drift .km.srt
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className="nle-well flex items-center rounded-lg border border-border p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setTranslateMode("web_assist")}
                        className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                          translateMode === "web_assist"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Gemini Web (0 API Key)
                      </button>
                      <button
                        type="button"
                        onClick={() => setTranslateMode("api_pool")}
                        className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                          translateMode === "api_pool"
                            ? "bg-capcut-cyan/15 text-capcut-cyan"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        API Key Pool ({healthyKeys})
                      </button>
                    </div>
                    <Button variant="emerald" size="xs" onClick={onAutoFixTens}>
                      <Sparkles className="h-3 w-3" /> Auto-Fix Tens ({gateStats.tens})
                    </Button>
                    {translateMode === "api_pool" && (
                      <Button variant="default" size="xs" onClick={() => onRunEngine("translate")}>
                        <Play className="h-3 w-3" /> Run API Auto
                      </Button>
                    )}
                  </div>
                </div>

                {translateMode === "web_assist" ? (
                  <GeminiWebAssistPanel
                    captions={captions}
                    glossary={glossary}
                    onApplyCaptionUpdates={onApplyCaptionUpdates}
                    onDownloadZeroDriftSrt={onDownloadZeroDriftSrt}
                    onNotify={onNotify}
                  />
                ) : (
                  /* Optional Official Multi-Key Gemini API Pool Panel */
                  <div className="nle-well space-y-2.5 rounded-xl border border-border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                        <KeyRound className="h-3.5 w-3.5 text-capcut-cyan" />
                        <span>Gemini Multi-Account API Key Pool</span>
                        <Badge variant="emerald" className="tabular-nums">
                          {healthyKeys}/{geminiPool.length} Healthy
                        </Badge>
                      </div>
                      <span className="flex items-center gap-1 text-[10.5px] text-emerald-300">
                        <ShieldCheck className="h-3.5 w-3.5" /> Official AI Studio API · Anti-Ban Pacing (2s+ jitter)
                      </span>
                    </div>

                    <div className="grid gap-2 md:grid-cols-3">
                      {geminiPool.map((prof) => (
                        <div
                          key={prof.id}
                          className="nle-card flex flex-col gap-1.5 rounded-lg border border-border p-2.5 text-[11px]"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate font-semibold text-foreground">{prof.label}</span>
                            <Badge
                              variant={
                                prof.status === "healthy"
                                  ? "emerald"
                                  : prof.status === "cooldown"
                                  ? "amber"
                                  : "destructive"
                              }
                            >
                              {prof.status === "healthy"
                                ? "SAFE"
                                : prof.status === "cooldown"
                                ? `WAIT ${prof.cooldownSec}s`
                                : "PAUSED"}
                            </Badge>
                          </div>
                          <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-muted-foreground">
                            <span>{prof.keyMasked}</span>
                            <span>
                              RPM {prof.rpmUsed}/{prof.rpmLimit} · Day {prof.dailyUsed}/{prof.rpdLimit}
                            </span>
                          </div>
                          <div className="flex items-center justify-end gap-1 pt-0.5">
                            <Button variant="ghost" size="xs" onClick={() => onToggleGeminiPause(prof.id)}>
                              {prof.status === "paused" ? "Resume" : "Pause"}
                            </Button>
                            <Button
                              variant="ghost"
                              size="xs"
                              aria-label={`Remove ${prof.label}`}
                              onClick={() => onRemoveGeminiProfile(prof.id)}
                              className="text-red-400 hover:text-red-300"
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Add new Gemini API Key Profile */}
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[1fr_1.4fr_80px_auto]">
                      <Input
                        value={newKeyLabel}
                        onChange={(e) => setNewKeyLabel(e.target.value)}
                        placeholder="Label (e.g. Gmail Account #4)"
                      />
                      <Input
                        type="password"
                        value={newKeySecret}
                        onChange={(e) => setNewKeySecret(e.target.value)}
                        placeholder="AIza... (Google AI Studio Key)"
                      />
                      <Input
                        type="number"
                        min={1}
                        max={30}
                        value={newKeyRpm}
                        onChange={(e) => setNewKeyRpm(e.target.value)}
                        placeholder="RPM"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          if (!newKeySecret.trim()) return;
                          onAddGeminiProfile(
                            newKeyLabel.trim() || `Account #${geminiPool.length + 1}`,
                            newKeySecret.trim(),
                            Math.max(1, Math.min(30, Number(newKeyRpm) || 10))
                          );
                          setNewKeyLabel("");
                          setNewKeySecret("");
                        }}
                      >
                        <Plus className="h-3.5 w-3.5" /> Add Key
                      </Button>
                    </div>

                    <div className="flex items-start gap-1.5 rounded-md border border-amber-500/25 bg-amber-500/[0.06] px-2.5 py-1.5 text-[10.5px] text-amber-200/90">
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span>
                        ជម្រើស API ផ្លូវការ៖ បង្វិល Google AI Studio API Key ដោយមាន RPM/RPD pacing + 401/403 Circuit Breaker ។
                      </span>
                    </div>
                  </div>
                )}

                {/* Live SRT + Glossary Grid */}
                <div className="grid gap-3 lg:grid-cols-[1.35fr_1fr]">
                  <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                    {captions.map((cap) => {
                      const g = validateKhmerLine(cap.text);
                      return (
                        <div key={cap.id} className="nle-well rounded-lg border border-border p-2.5">
                          <div className="mb-1 flex items-center justify-between font-mono text-[10.5px] tabular-nums">
                            <span className="flex items-center gap-1 text-capcut-cyan">
                              <Lock className="h-3 w-3" /> #{cap.id} · {secondsToSrtTC(cap.start)} → {secondsToSrtTC(cap.end)}
                            </span>
                            <Badge variant={g.valid && !g.fixesApplied.length ? "emerald" : g.valid ? "amber" : "destructive"}>
                              {g.valid && !g.fixesApplied.length ? "GATE PASS" : g.valid ? g.fixesApplied[0] : "REPAIR"}
                            </Badge>
                          </div>
                          {cap.zh && <div className="mb-1 text-[11px] text-muted-foreground">ZH: {cap.zh}</div>}
                          <Input value={cap.text} onChange={(e) => onUpdateCaptionText(cap.id, e.target.value)} />
                        </div>
                      );
                    })}
                  </div>

                  <div className="nle-well flex flex-col gap-2 rounded-xl border border-border p-3">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                        <BookOpen className="h-3.5 w-3.5 text-violet-400" /> series_glossary.json
                      </span>
                      <Button variant="outline" size="xs" onClick={onAddGlossaryChar}>
                        <Plus className="h-3 w-3" /> Character
                      </Button>
                    </div>
                    <div className="max-h-48 space-y-1.5 overflow-y-auto">
                      {glossary.characters.map((ch, idx) => (
                        <div key={idx} className="grid grid-cols-[1fr_1fr_46px_74px_22px] items-center gap-1 rounded-md border border-border bg-capcut-bg2 p-1.5">
                          <Input value={ch.zh} onChange={(e) => onUpdateGlossaryChar(idx, "zh", e.target.value)} placeholder="中文" />
                          <Input value={ch.km} onChange={(e) => onUpdateGlossaryChar(idx, "km", e.target.value)} placeholder="ខ្មែរ" />
                          <select
                            aria-label="Character gender"
                            value={ch.gender}
                            onChange={(e) => onUpdateGlossaryChar(idx, "gender", e.target.value)}
                            className="h-7 rounded border border-border bg-capcut-bg0 px-1 text-[11px]"
                          >
                            <option value="M">M</option>
                            <option value="F">F</option>
                          </select>
                          <Input value={ch.role} onChange={(e) => onUpdateGlossaryChar(idx, "role", e.target.value)} placeholder="Role" />
                          <button type="button" aria-label="Delete character" onClick={() => onDeleteGlossaryChar(idx)} className="text-red-400 hover:text-red-300">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <Button variant="emerald" size="sm" onClick={onSaveGlossary} className="mt-auto w-full">
                      Save series_glossary.json
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* ---------- ENGINE 3: MICROSOFT EDGE-TTS (FREE) + QUEUE + ATEMPO PCM ---------- */}
            {selectedEngine === "tts" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold">ជំហាន ៣ · Microsoft Edge-TTS (FREE) + Production Queue + PCM Sync</h2>
                    <p className="text-xs text-muted-foreground">
                      0 API KEY · No 10/day Limit · Bounded 1–6 Workers · atempo MAX 1.6x · 44.1 kHz 16-bit Stereo PCM
                    </p>
                  </div>
                  <Button variant="default" size="sm" onClick={() => onRunEngine("tts")}>
                    <Play className="h-3.5 w-3.5" /> Run Step 3 (Edge-TTS)
                  </Button>
                </div>

                <div className="grid gap-2.5 md:grid-cols-3">
                  {[
                    { id: "edge:km-KH-PisethNeural", name: "Piseth", sub: "ប្រុស · FREE · km-KH-PisethNeural", color: "emerald" as const },
                    { id: "edge:km-KH-SreymomNeural", name: "Sreymom", sub: "ស្រី · FREE · km-KH-SreymomNeural", color: "violet" as const },
                    { id: "gemini:Puck", name: "Gemini TTS (Puck)", sub: "ជម្រើសបន្ថែម · Gemini API", color: "amber" as const },
                  ].map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => onTtsVoiceChange(v.id)}
                      className={`flex flex-col items-center gap-1.5 rounded-xl border p-3.5 transition-[border-color,background-color,transform] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                        ttsVoice === v.id ? "border-capcut-cyan bg-capcut-cyan/10" : "border-border bg-capcut-bg2 hover:border-white/20"
                      }`}
                    >
                      <Badge variant={v.color}>{v.name}</Badge>
                      <span className="text-xs text-muted-foreground">{v.sub}</span>
                    </button>
                  ))}
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <div className="nle-well space-y-2 rounded-xl border border-border p-3.5 text-xs">
                    <div className="font-bold text-slate-200">Production Queue (edge_tts_pipeline.py)</div>
                    <div className="flex items-center justify-between rounded-md border border-border bg-capcut-bg2 px-3 py-2">
                      <span>Bounded Worker Pool</span>
                      <Badge variant="violet">1–6 workers</Badge>
                    </div>
                    <div className="flex items-center justify-between rounded-md border border-border bg-capcut-bg2 px-3 py-2">
                      <span>Backoff + Jitter (429 safe)</span>
                      <Badge variant="amber">AUTO RETRY</Badge>
                    </div>
                    <div className="flex items-center justify-between rounded-md border border-border bg-capcut-bg2 px-3 py-2">
                      <span>Atomic .part → .wav + Manifest</span>
                      <Badge variant="emerald">RESUME</Badge>
                    </div>
                  </div>

                  <div className="nle-well space-y-2.5 rounded-xl border border-border p-3.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-amber-300">Duration Fit (FFmpeg atempo)</span>
                      <Badge variant="amber">MAX 1.6x</Badge>
                    </div>
                    <div className="space-y-1 tabular-nums">
                      <div className="flex justify-between font-mono text-[11px] text-muted-foreground">
                        <span>SRT Slot: 2.50s</span>
                        <span>100%</span>
                      </div>
                      <div className="h-2.5 w-3/4 rounded-full border border-emerald-500/50 bg-emerald-500/15" />
                    </div>
                    <div className="space-y-1 tabular-nums">
                      <div className="flex justify-between font-mono text-[11px] text-amber-300">
                        <span>Raw VO: 3.10s → 1.24x fit</span>
                        <span>44.1kHz Stereo</span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-400" />
                    </div>
                    <code className="block rounded bg-capcut-bg1 p-2 font-mono text-[10.5px] text-slate-300">
                      edge_tts.Communicate(text, voice=&quot;{ttsVoice.split(":")[1]}&quot;, rate=&quot;+10%&quot;)
                    </code>
                  </div>
                </div>
              </div>
            )}

            {/* ---------- ENGINE 4: FFMPEG RENDER + KARAOKE ASS + SIDECHAIN DUCKING ---------- */}
            {selectedEngine === "render" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold">ជំហាន ៤ · FFmpeg Render + Karaoke ASS + FX + Ads Splicer</h2>
                    <p className="text-xs text-muted-foreground">
                      nvenc → qsv → amf → libx264 · Video-as-Border · 8 Blur Styles · Animated Logo · Sponsors Lower-Third · Ads Breaks
                    </p>
                  </div>
                  <Button variant="default" size="sm" onClick={onOpenExport}>
                    <Film className="h-3.5 w-3.5" /> Open Export .MP4 Dialog
                  </Button>
                </div>

                <div className="nle-well space-y-2.5 rounded-xl border border-border p-3.5">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="font-semibold text-indigo-300">Track 1 · Original BG Audio</span>
                    <Badge variant="amber">{Math.round(bgVolume * 100)}% DUCK</Badge>
                  </div>
                  <div className="flex h-6 items-center gap-1">
                    {DUCK_VO_BARS.map((v, i) => (
                      <div key={i} style={{ height: `${v > 55 ? 24 : 72}%` }} className="flex-1 rounded-sm bg-indigo-400/70" />
                    ))}
                  </div>
                  <div className="flex items-center justify-between pt-1 text-xs">
                    <span className="font-semibold text-amber-300">Track 2 · Khmer VO ({ttsVoice.split(":")[1]})</span>
                    <Badge variant="emerald">100%</Badge>
                  </div>
                  <div className="flex h-8 items-end gap-1">
                    {DUCK_VO_BARS.map((v, i) => (
                      <div key={i} style={{ height: `${v}%` }} className="flex-1 rounded-sm bg-amber-400" />
                    ))}
                  </div>
                  <code className="block rounded-md border border-border bg-capcut-bg1 p-2 font-mono text-[10.5px] text-amber-300">
                    sidechaincompress=threshold={ducking.threshold}:ratio={ducking.ratio}:attack={ducking.attack}:release={ducking.release}
                  </code>
                </div>

                {/* 10 Khmer Subtitle & Karaoke ASS Presets */}
                <div className="nle-card space-y-2.5 rounded-xl border border-border p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-capcut-cyan" />
                      <span className="font-bold">Burn-In Khmer ASS Subtitles</span>
                      <Switch checked={burnSubtitles} onCheckedChange={onBurnSubtitlesChange} />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-muted-foreground">Mouth-Synced Word Karaoke (\kf)</span>
                      <Switch checked={karaokeWordSync} onCheckedChange={onKaraokeWordSyncChange} />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {PRESET_CHIPS.map((p) => (
                      <Button
                        key={p.id}
                        variant={subtitlePreset === p.id ? "outline" : "secondary"}
                        size="xs"
                        disabled={!burnSubtitles}
                        onClick={() => onSubtitlePresetChange(p.id)}
                      >
                        {p.label}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        {/* ==================== LIVE AGENT / ENGINE EXECUTION TRACE ==================== */}
        <div className="nle-card rounded-xl border border-border p-3">
          <div className="mb-1.5 flex items-center justify-between font-mono text-[10.5px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Terminal className="h-3.5 w-3.5 text-capcut-cyan" /> LIVE ENGINE TRACE
            </span>
            <span className="tabular-nums">{aiLogs.length} events</span>
          </div>
          <pre className="nle-well max-h-24 overflow-y-auto rounded-lg border border-border p-2.5 font-mono text-[10.5px] text-slate-300 whitespace-pre-wrap">
            {aiLogs.join("\n")}
          </pre>
        </div>
      </div>
    </main>
  );
};
