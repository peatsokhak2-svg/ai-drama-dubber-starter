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
  Languages,
  Lock,
  Mic,
  Play,
  Plus,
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
import { secondsToSrtTC, validateKhmerLine } from "@/lib/khmerGate";
import type { ModelsStatusInfo } from "@/lib/tauriBridge";
import type { DuckingConfig, KhmerCaption, SeriesGlossary, SubtitlePreset } from "@/lib/types";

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
  burnSubtitles: boolean;
  onBurnSubtitlesChange: (v: boolean) => void;
  bgVolume: number;
  ducking: DuckingConfig;
  captions: KhmerCaption[];
  onUpdateCaptionText: (id: number, text: string) => void;
  onAutoFixTens: () => void;
  glossary: SeriesGlossary;
  onUpdateGlossaryChar: (idx: number, field: "zh" | "km" | "gender" | "role", value: string) => void;
  onAddGlossaryChar: () => void;
  onDeleteGlossaryChar: (idx: number) => void;
  onSaveGlossary: () => void;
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
  burnSubtitles,
  onBurnSubtitlesChange,
  bgVolume,
  ducking,
  captions,
  onUpdateCaptionText,
  onAutoFixTens,
  glossary,
  onUpdateGlossaryChar,
  onAddGlossaryChar,
  onDeleteGlossaryChar,
  onSaveGlossary,
  engineProgress,
  aiLogs,
  modelsStatus,
  onRunEngine,
  onOpenCapCut,
  onOpenExport,
}) => {
  const [selectedEngine, setSelectedEngine] = useState<EngineTab>("asr");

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

  const engineCards: { id: EngineTab; num: string; title: string; pill: string; badgeVar: "emerald" | "violet" | "amber" | "default"; icon: React.ReactNode }[] = [
    { id: "asr", num: "01", title: "Transcribe (ASR → SRT)", pill: "16kHz", badgeVar: "emerald", icon: <AudioWaveform className="h-4 w-4" /> },
    { id: "translate", num: "02", title: "Translate + Glossary", pill: "JSON", badgeVar: "violet", icon: <Languages className="h-4 w-4" /> },
    { id: "tts", num: "03", title: "Edge-TTS (FREE) + PCM", pill: ttsVoice.includes("Sreymom") ? "Sreymom" : ttsVoice.includes("Puck") ? "Puck" : "Piseth", badgeVar: "amber", icon: <Mic className="h-4 w-4" /> },
    { id: "render", num: "04", title: "FFmpeg Render + Duck", pill: "9:16", badgeVar: "default", icon: <Film className="h-4 w-4" /> },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[radial-gradient(ellipse_at_top_right,_rgba(56,189,248,0.08),_transparent_45%),radial-gradient(ellipse_at_bottom_left,_rgba(139,92,246,0.08),_transparent_50%)] bg-capcut-bg0 p-4">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
        {/* ==================== HERO ACTION BAR ==================== */}
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-capcut-bg1/95 p-4 shadow-xl"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-mono text-[11px] text-emerald-400">
              <span>// M4U DUBBING PRO ARCHITECTURE · TAURI v2 + REACT + FRAMER MOTION</span>
              <Badge variant={modelsStatus?.sensevoice_installed ? "emerald" : "amber"}>
                {modelsStatus?.sensevoice_installed ? "✓ SenseVoice Ready" : "Models Optional / Cloud Auto"}
              </Badge>
            </div>
            <h1 className="text-lg font-extrabold tracking-tight">
              កម្មវិធីបកប្រែ និងបញ្ចូលសំឡេងរឿង <span className="text-amber-400">AI Drama Pro</span>
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => onRunEngine("models")}>
              <Download className="h-3.5 w-3.5" /> Download SenseVoice + VAD
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onRunEngine("demo")}>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Self-Test
            </Button>
            <Button variant="outline" size="sm" onClick={onOpenCapCut}>
              <Clapperboard className="h-3.5 w-3.5" /> Open in CapCut Editor
            </Button>
            <Button variant="emerald" size="sm" onClick={() => onRunEngine("full")} className="px-4 shadow-[0_0_20px_rgba(16,185,129,0.28)]">
              <Zap className="h-3.5 w-3.5" /> 1-Click Auto-Dub (4 Engines)
            </Button>
          </div>
        </motion.div>

        {/* ==================== SOURCE EPISODE BAR ==================== */}
        <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-border bg-capcut-bg1 p-3">
          <FileVideo className="h-4 w-4 shrink-0 text-capcut-cyan" />
          <Input
            value={sourceVideoPath}
            onChange={(e) => onSourceVideoPathChange(e.target.value)}
            placeholder="ជ្រើសរើសវីដេអូរឿងភាគ (.mp4 / .mkv / .mov) ដើម្បីចាប់ផ្តើម 4-Engine Pipeline..."
            className="h-8 flex-1"
          />
          <Button variant="secondary" size="sm" onClick={onPickVideo}>
            ជ្រើសរើសវីដេអូ
          </Button>
        </div>

        {/* ==================== 4 MODULAR ENGINE SELECTOR STRIP ==================== */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {engineCards.map((eng) => {
            const active = selectedEngine === eng.id;
            const pct = engineProgress[eng.id] ?? 0;
            return (
              <motion.button
                key={eng.id}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.99 }}
                onClick={() => setSelectedEngine(eng.id)}
                className={`relative flex flex-col gap-2 rounded-xl border p-3 text-left transition-all cursor-pointer ${
                  active
                    ? "border-capcut-cyan bg-capcut-bg2 shadow-[0_0_24px_rgba(0,212,255,0.14)]"
                    : "border-border bg-capcut-bg1 hover:border-border/80"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <span className={active ? "text-capcut-cyan" : "text-muted-foreground"}>{eng.icon}</span>
                    <span>
                      {eng.num}. {eng.title}
                    </span>
                  </div>
                  <Badge variant={eng.badgeVar}>{eng.pill}</Badge>
                </div>
                <Progress value={pct} />
                <div className="flex items-center justify-between text-[10.5px] text-muted-foreground">
                  <span>{pct >= 100 ? "✓ Completed" : pct > 0 ? `Running ${Math.round(pct)}%` : "Ready"}</span>
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      if (eng.id === "render") onOpenExport();
                      else onRunEngine(eng.id);
                    }}
                    className="rounded border border-border bg-capcut-bg0 px-2 py-0.5 font-semibold text-capcut-cyan hover:border-capcut-cyan"
                  >
                    {eng.id === "render" ? "Export" : "Run"}
                  </span>
                </div>
              </motion.button>
            );
          })}
        </div>

        {/* ==================== ACTIVE ENGINE DEEP STUDIO VIEW ==================== */}
        <AnimatePresence mode="wait">
          <motion.div
            key={selectedEngine}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="rounded-xl border border-border bg-capcut-bg1 p-4 shadow-xl"
          >
            {/* ---------- ENGINE 1: SENSEVOICE + SILERO VAD + GROQ SMART AUTO ---------- */}
            {selectedEngine === "asr" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-extrabold">ជំហាន ១A &amp; ១B · Local SenseVoice + Silero VAD vs Cloud Groq Whisper</h2>
                    <p className="text-xs text-muted-foreground">Smart Auto Mode: LOCAL FIRST → FALLBACK CLOUD → .SRT ✓</p>
                  </div>
                  <Button variant="default" size="sm" onClick={() => onRunEngine("asr")}>
                    <Play className="h-3.5 w-3.5" /> Run Step 1 (ASR)
                  </Button>
                </div>

                {/* FFmpeg Extract + Silero VAD Gate Visualizer */}
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-2 rounded-lg border border-amber-500/35 bg-capcut-bg0 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-amber-400">FFmpeg Audio Extract</span>
                      <Badge variant="amber">16kHz Mono PCM</Badge>
                    </div>
                    <code className="block rounded bg-capcut-bg1 p-2 font-mono text-[11px] text-emerald-300">
                      ffmpeg -i input.mp4 -vn -ac 1 -ar 16000 -acodec pcm_s16le audio_16k.wav
                    </code>
                    <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <Cpu className="h-3.5 w-3.5 text-capcut-cyan" />
                      Auto CUDA Fallback: Register cublas / cudnn / ort DLLs → បើអត់ GPU fallback CPU ✓
                    </div>
                  </div>

                  <div className="space-y-2 rounded-lg border border-emerald-500/35 bg-capcut-bg0 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-300">Silero VAD Gate · កាត់ចាប់តែផ្នែកនិយាយពិត</span>
                      <Badge variant="emerald">WINDOW_SIZE=512</Badge>
                    </div>
                    <div className="flex h-12 items-end gap-1 pt-2">
                      {VAD_BARS.map((h, i) => (
                        <motion.div
                          key={i}
                          initial={{ scaleY: 0.2 }}
                          animate={{ scaleY: 1 }}
                          transition={{ delay: i * 0.015, type: "spring", stiffness: 260 }}
                          style={{ height: `${h}%`, originY: 1 }}
                          className={`flex-1 rounded-sm ${h > 20 ? "bg-emerald-400" : "bg-slate-700/60"}`}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Mode Picker Cards: Local vs Cloud vs Auto */}
                <div className="grid gap-3 md:grid-cols-3">
                  {[
                    {
                      id: "auto",
                      tag: "RECOMMENDED",
                      title: "Smart Auto Mode",
                      desc: "LOCAL FIRST (SenseVoice ONNX) → FALLBACK CLOUD (Groq whisper-large-v3-turbo)",
                      points: ["✓ ឥតគិតថ្លៃជាអាទិភាព", "✓ មិនជាប់គាំងបើអត់ Model", "✓ ចេញ .SRT ស្វ័យប្រវត្តិ"],
                    },
                    {
                      id: "local",
                      tag: "LOCAL OFFLINE",
                      title: "SenseVoice-Small (ONNX)",
                      desc: "sherpa-onnx · CPU: model.int8.onnx · GPU: fp32 CUDA",
                      points: ["✓ ឥតគិតថ្លៃ 100%", "✓ Private / Offline", "⚠ Model ~200MB+"],
                    },
                    {
                      id: "cloud",
                      tag: "CLOUD API",
                      title: "Groq Whisper Turbo",
                      desc: "whisper-large-v3-turbo · ~30× Real-time speed",
                      points: ["⚡ លឿន ~30× Real-time", "✓ 0 VRAM PC", "⚠ ត្រូវការ GROQ_API_KEY"],
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      onClick={() => onAsrModeChange(opt.id)}
                      className={`flex flex-col gap-2 rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                        asrMode === opt.id
                          ? "border-capcut-cyan bg-capcut-cyan/10"
                          : "border-border bg-capcut-bg2 hover:border-border/80"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <Badge variant={asrMode === opt.id ? "default" : "muted"}>{opt.tag}</Badge>
                        {asrMode === opt.id && <CheckCircle2 className="h-4 w-4 text-capcut-cyan" />}
                      </div>
                      <div className="text-sm font-bold">{opt.title}</div>
                      <p className="text-[11px] text-muted-foreground">{opt.desc}</p>
                      <ul className="space-y-0.5 text-[11px] text-slate-300">
                        {opt.points.map((pt) => (
                          <li key={pt}>{pt}</li>
                        ))}
                      </ul>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* ---------- ENGINE 2: ZERO-DRIFT TRANSLATE + GLOSSARY + 4-LAYER KHMER GATE ---------- */}
            {selectedEngine === "translate" && (
              <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-extrabold">ជំហាន ២A &amp; ២B · Zero-Drift Timecode Map + Strict 4-Layer Khmer Gate</h2>
                      <p className="text-xs text-muted-foreground">
                        ThreadPoolExecutor(4) · chunk_size=25 · Repair ≤ 10 lines/req + context 1–2 ឃ្លា
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      <Button variant="emerald" size="xs" onClick={onAutoFixTens}>
                        <Sparkles className="h-3 w-3" /> Auto-Fix Tens ({gateStats.tens})
                      </Button>
                      <Button variant="default" size="xs" onClick={() => onRunEngine("translate")}>
                        <Play className="h-3 w-3" /> Run Step 2
                      </Button>
                    </div>
                  </div>

                  {/* 4-Layer Gate Summary Pills */}
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[10.5px]">
                      <div className="font-bold text-emerald-300">1. Unicode ខ្មែរ</div>
                      <div className="font-mono text-[10px] text-muted-foreground">U+1780-17FF</div>
                    </div>
                    <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-[10.5px]">
                      <div className="font-bold text-red-300">2. ហាមអក្សរថៃ</div>
                      <div className="font-mono text-[10px] text-muted-foreground">U+0E00-0E7F</div>
                    </div>
                    <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[10.5px]">
                      <div className="font-bold text-amber-300">3. គ្មានចិនសេសសល់</div>
                      <div className="font-mono text-[10px] text-muted-foreground">U+4E00-9FFF</div>
                    </div>
                    <div className="rounded-lg border border-violet-500/35 bg-violet-500/10 px-2.5 py-1.5 text-[10.5px]">
                      <div className="font-bold text-violet-300">4. កែលេខខ្មែរ</div>
                      <div className="text-[10px] text-muted-foreground">បីសិប→សាមសិប ✓</div>
                    </div>
                  </div>

                  {/* Live Zero-Drift Subtitle Table */}
                  <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                    {captions.map((cap) => {
                      const g = validateKhmerLine(cap.text);
                      return (
                        <div key={cap.id} className="rounded-lg border border-border bg-capcut-bg0 p-2.5">
                          <div className="mb-1 flex items-center justify-between font-mono text-[10.5px]">
                            <span className="flex items-center gap-1 text-capcut-cyan">
                              <Lock className="h-3 w-3" /> timecode_map[{cap.id}]: {secondsToSrtTC(cap.start)} → {secondsToSrtTC(cap.end)}
                            </span>
                            <Badge variant={g.valid && !g.fixesApplied.length ? "emerald" : g.valid ? "amber" : "destructive"}>
                              {g.valid && !g.fixesApplied.length ? "✓ GATE PASS" : g.valid ? `⚠ ${g.fixesApplied[0]}` : "✗ REPAIR NEEDED"}
                            </Badge>
                          </div>
                          {cap.zh && <div className="mb-1 text-[11px] text-muted-foreground">ZH: {cap.zh}</div>}
                          <Input value={cap.text} onChange={(e) => onUpdateCaptionText(cap.id, e.target.value)} />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Live series_glossary.json Panel */}
                <div className="flex flex-col gap-2.5 rounded-xl border border-violet-500/35 bg-capcut-bg0 p-3">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-violet-300">
                      <BookOpen className="h-3.5 w-3.5" /> series_glossary.json (Inject គ្រប់ភាគ!)
                    </span>
                    <Button variant="outline" size="xs" onClick={onAddGlossaryChar}>
                      <Plus className="h-3 w-3" /> Character
                    </Button>
                  </div>
                  <div className="rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                    កូនចៅ → ថៅកែ: «ខ្ញុំ / ថៅកែ» (ហាម «អញ»!)
                  </div>
                  <div className="max-h-56 space-y-1.5 overflow-y-auto">
                    {glossary.characters.map((ch, idx) => (
                      <div key={idx} className="grid grid-cols-[1fr_1fr_48px_78px_22px] items-center gap-1 rounded-md border border-border bg-capcut-bg2 p-1.5">
                        <Input value={ch.zh} onChange={(e) => onUpdateGlossaryChar(idx, "zh", e.target.value)} placeholder="中文" />
                        <Input value={ch.km} onChange={(e) => onUpdateGlossaryChar(idx, "km", e.target.value)} placeholder="ខ្មែរ" />
                        <select
                          value={ch.gender}
                          onChange={(e) => onUpdateGlossaryChar(idx, "gender", e.target.value)}
                          className="h-7 rounded border border-border bg-capcut-bg0 px-1 text-[11px]"
                        >
                          <option value="M">M</option>
                          <option value="F">F</option>
                        </select>
                        <Input value={ch.role} onChange={(e) => onUpdateGlossaryChar(idx, "role", e.target.value)} placeholder="Role" />
                        <button onClick={() => onDeleteGlossaryChar(idx)} className="text-red-400">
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
            )}

            {/* ---------- ENGINE 3: MICROSOFT EDGE-TTS (FREE) + QUEUE + ATEMPO PCM ---------- */}
            {selectedEngine === "tts" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-extrabold">ជំហាន ៣A &amp; ៣B · Microsoft Edge-TTS (FREE) + Production Queue + PCM Sync</h2>
                    <p className="text-xs text-muted-foreground">edge-tts · 0 API KEY · No 10/day Limit · Sample-Accurate 44.1 kHz 16-bit Stereo</p>
                  </div>
                  <Button variant="default" size="sm" onClick={() => onRunEngine("tts")}>
                    <Play className="h-3.5 w-3.5" /> Run Step 3 (Edge-TTS)
                  </Button>
                </div>

                {/* 3 Voice Cards matching Slide 7 */}
                <div className="grid gap-3 md:grid-cols-3">
                  {[
                    { id: "edge:km-KH-PisethNeural", name: "Piseth", sub: "ប្រុស · FREE · km-KH-PisethNeural", color: "emerald" as const },
                    { id: "edge:km-KH-SreymomNeural", name: "Sreymom", sub: "ស្រី · FREE · km-KH-SreymomNeural", color: "violet" as const },
                    { id: "gemini:Puck", name: "Gemini TTS (Puck)", sub: "ជម្រើសបន្ថែម · Gemini API", color: "amber" as const },
                  ].map((v) => (
                    <button
                      key={v.id}
                      onClick={() => onTtsVoiceChange(v.id)}
                      className={`flex flex-col items-center gap-1.5 rounded-xl border p-4 transition-all cursor-pointer ${
                        ttsVoice === v.id ? "border-capcut-cyan bg-capcut-cyan/10" : "border-border bg-capcut-bg2 hover:border-border/80"
                      }`}
                    >
                      <Badge variant={v.color}>{v.name}</Badge>
                      <span className="text-xs text-muted-foreground">{v.sub}</span>
                    </button>
                  ))}
                </div>

                {/* Queue Resilience & Duration Fit (atempo MAX 1.6x) matching Slide 8 */}
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-2 rounded-xl border border-border bg-capcut-bg0 p-3.5 text-xs">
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
                      <Badge variant="emerald">RESUME ✓</Badge>
                    </div>
                  </div>

                  <div className="space-y-3 rounded-xl border border-amber-500/35 bg-capcut-bg0 p-3.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-amber-300">Duration Fit (FFmpeg atempo)</span>
                      <Badge variant="amber">MAX 1.6x</Badge>
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between font-mono text-[11px] text-muted-foreground">
                        <span>SRT Slot: 2.50s (target)</span>
                        <span>100%</span>
                      </div>
                      <div className="h-3 w-3/4 rounded-full border border-emerald-500/50 bg-emerald-500/15" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between font-mono text-[11px] text-amber-300">
                        <span>Raw VO: 3.10s → fitting 1.24x</span>
                        <span>Sample-Accurate PCM</span>
                      </div>
                      <div className="h-3 w-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-400" />
                    </div>
                    <code className="block rounded bg-capcut-bg1 p-2 font-mono text-[10.5px] text-slate-300">
                      edge_tts.Communicate(text, voice="{ttsVoice.split(":")[1]}", rate="+10%", pitch="+0Hz")
                    </code>
                  </div>
                </div>
              </div>
            )}

            {/* ---------- ENGINE 4: FFMPEG RENDER & SIDECHAIN DUCKING ---------- */}
            {selectedEngine === "render" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-extrabold">ជំហាន ៤ · FFmpeg Render &amp; Sidechain Ducking (9:16 bt709)</h2>
                    <p className="text-xs text-muted-foreground">Probe: nvenc → qsv → amf → libx264 · Vertical setsar=1 · ពេញអេក្រង់ 9:16 គ្មាន blur bar!</p>
                  </div>
                  <Button variant="default" size="sm" onClick={onOpenExport}>
                    <Film className="h-3.5 w-3.5" /> Open Export .MP4 Dialog
                  </Button>
                </div>

                {/* Track 1 BG 18% Duck + Track 2 Khmer VO 100% */}
                <div className="space-y-2.5 rounded-xl border border-border bg-capcut-bg0 p-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-indigo-300">Track 1 · Original BG Audio</span>
                    <Badge variant="amber">{Math.round(bgVolume * 100)}% DUCK</Badge>
                  </div>
                  <div className="flex h-7 items-center gap-1">
                    {DUCK_VO_BARS.map((v, i) => (
                      <div
                        key={i}
                        style={{ height: `${v > 55 ? 24 : 72}%` }}
                        className="flex-1 rounded-sm bg-indigo-400/70"
                      />
                    ))}
                  </div>

                  <div className="flex items-center justify-between pt-2 text-xs">
                    <span className="font-bold text-amber-300">Track 2 · Khmer VO ({ttsVoice.split(":")[1]})</span>
                    <Badge variant="emerald">100%</Badge>
                  </div>
                  <div className="flex h-9 items-end gap-1">
                    {DUCK_VO_BARS.map((v, i) => (
                      <div key={i} style={{ height: `${v}%` }} className="flex-1 rounded-sm bg-amber-400" />
                    ))}
                  </div>

                  <code className="block rounded-md border border-border bg-capcut-bg1 p-2 font-mono text-[11px] text-amber-300">
                    sidechaincompress=threshold={ducking.threshold}:ratio={ducking.ratio}:attack={ducking.attack}:release={ducking.release}
                  </code>
                </div>

                {/* Khmer ASS Burn-In Options */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-capcut-bg2 p-3 text-xs">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-capcut-cyan" />
                    <span className="font-bold">Burn-In Khmer ASS Subtitles (.ass)</span>
                    <Switch checked={burnSubtitles} onCheckedChange={onBurnSubtitlesChange} />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(["m4u_drama", "neon_amber", "tiktok_box", "cinema_clean"] as const).map((p) => (
                      <Button
                        key={p}
                        variant={subtitlePreset === p ? "outline" : "secondary"}
                        size="xs"
                        disabled={!burnSubtitles}
                        onClick={() => onSubtitlePresetChange(p)}
                      >
                        {p}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        {/* ==================== LIVE EXECUTION CONSOLE ==================== */}
        <div className="rounded-xl border border-border bg-capcut-bg1 p-3">
          <div className="mb-1.5 flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
            <Terminal className="h-3.5 w-3.5 text-capcut-cyan" /> LIVE RUST TAURI / PYTHON ENGINE LOG
          </div>
          <pre className="max-h-28 overflow-y-auto rounded-lg border border-border bg-capcut-bg0 p-2.5 font-mono text-[11px] text-slate-300 whitespace-pre-wrap">
            {aiLogs.join("\n")}
          </pre>
        </div>
      </div>
    </div>
  );
};
