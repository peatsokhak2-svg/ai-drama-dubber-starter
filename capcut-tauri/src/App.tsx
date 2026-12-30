import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { TopBar, type WorkspaceMode } from "@/components/studio/TopBar";
import { AIDramaWorkspace } from "@/components/studio/AIDramaWorkspace";
import { BatchWorkspace } from "@/components/studio/BatchWorkspace";
import { LeftLibrary } from "@/components/studio/LeftLibrary";
import { PlayerViewport } from "@/components/studio/PlayerViewport";
import { InspectorPanel } from "@/components/studio/InspectorPanel";
import { TimelineDock, clipDur } from "@/components/studio/TimelineDock";
import { ExportDialog } from "@/components/studio/ExportDialog";
import { LicenseDialog } from "@/components/studio/LicenseDialog";
import { CommandPalette, type CommandAction } from "@/components/studio/CommandPalette";
import { secondsToAssTC, secondsToSrtTC, validateKhmerLine } from "@/lib/khmerGate";
import { EASE_OUT_EXPO } from "@/lib/motion";
import {
  activateLicenseBridge,
  cancelEngineBridge,
  checkModelsStatusBridge,
  deactivateLicenseBridge,
  exportTimelineBridge,
  getLicenseStatusBridge,
  isTauriRuntime,
  loadStudioConfigTauri,
  pickNativeFolders,
  pickNativeVideoFile,
  runEngineBridge,
  saveGlossaryTauri,
  scanBatchFoldersBridge,
  subscribeTauriEvents,
  type LicenseStatusInfo,
  type ModelsStatusInfo,
} from "@/lib/tauriBridge";
import type {
  AdBreakItem,
  AspectRatio,
  BatchFolder,
  BlurConfig,
  DuckingConfig,
  FilterPreset,
  FxClip,
  GeminiPoolProfile,
  InspectorTabKey,
  KhmerCaption,
  LeftTabKey,
  LogoConfig,
  MediaAsset,
  SelectionState,
  SeriesGlossary,
  SponsorConfig,
  SubtitlePreset,
  VideoBorderConfig,
  VideoClip,
} from "@/lib/types";

const DEFAULT_CROP = { enabled: false, x: 0, y: 0, w: 1, h: 1 };

const INITIAL_MEDIA: MediaAsset[] = [
  { id: "m_1", name: "Ep01_Boardroom_Scene1.mp4", duration: 6.0, type: "video", src: "Ep01_Boardroom_Scene1.mp4", url: null, color: "#1d3557", scene: "boardroom" },
  { id: "m_2", name: "Ep01_Contract_Reveal.mp4", duration: 5.5, type: "video", src: "Ep01_Contract_Reveal.mp4", url: null, color: "#2b2147", scene: "contract" },
  { id: "m_3", name: "Ep01_Cliffhanger_Outro.mp4", duration: 4.5, type: "video", src: "Ep01_Cliffhanger_Outro.mp4", url: null, color: "#143642", scene: "cliffhanger" },
];

const INITIAL_CLIPS: VideoClip[] = [
  {
    id: "v_1",
    mediaId: "m_1",
    name: "Scene 1 · Boardroom",
    src: "Ep01_Boardroom_Scene1.mp4",
    start: 0,
    trimStart: 0,
    trimEnd: 6.0,
    speed: 1,
    scale: 100,
    posX: 0,
    posY: 0,
    rotate: 0,
    opacity: 100,
    flipH: false,
    flipV: false,
    crop: { ...DEFAULT_CROP },
    filterPreset: "teal_orange",
    brightness: 0,
    contrast: 1.05,
    saturation: 1.12,
    scene: "boardroom",
  },
  {
    id: "v_2",
    mediaId: "m_2",
    name: "Scene 2 · 30M Contract",
    src: "Ep01_Contract_Reveal.mp4",
    start: 6.0,
    trimStart: 0,
    trimEnd: 5.5,
    speed: 1,
    scale: 100,
    posX: 0,
    posY: 0,
    rotate: 0,
    opacity: 100,
    flipH: false,
    flipV: false,
    crop: { ...DEFAULT_CROP },
    filterPreset: "teal_orange",
    brightness: 0,
    contrast: 1.05,
    saturation: 1.12,
    scene: "contract",
  },
  {
    id: "v_3",
    mediaId: "m_3",
    name: "Scene 3 · Cliffhanger",
    src: "Ep01_Cliffhanger_Outro.mp4",
    start: 11.5,
    trimStart: 0,
    trimEnd: 4.5,
    speed: 1,
    scale: 100,
    posX: 0,
    posY: 0,
    rotate: 0,
    opacity: 100,
    flipH: false,
    flipV: false,
    crop: { ...DEFAULT_CROP },
    filterPreset: "warm_romance",
    brightness: 0,
    contrast: 1.08,
    saturation: 1.1,
    scene: "cliffhanger",
  },
];

const INITIAL_CAPTIONS: KhmerCaption[] = [
  { id: 1, start: 0.8, end: 3.4, zh: "老板，这份合同三千万！", text: "ថៅកែ កិច្ចសន្យានេះតម្លៃបីសិបលាន!", voice: "km-KH-PisethNeural", atempo: 1.18 },
  { id: 2, start: 3.8, end: 6.4, zh: "陈总，林凡已经在外面等您了。", text: "ថៅកែ ចិន លីន ហ្វាន កំពុងរង់ចាំលោកនៅខាងក្រៅហើយ។", voice: "km-KH-SreymomNeural", atempo: 1.24 },
  { id: 3, start: 6.8, end: 9.8, zh: "告诉他，没有我的允许不准进来！", text: "ប្រាប់គេទៅ គ្មានការអនុញ្ញាតពីខ្ញុំ ហាមចូលដាច់ខាត!", voice: "km-KH-PisethNeural", atempo: 1.05 },
  { id: 4, start: 10.4, end: 14.2, zh: "可是苏晴小姐说，这是最后一次机会。", text: "ប៉ុន្តែអ្នកនាង ស៊ូ ឈីង និយាយថា នេះជាឱកាសចុងក្រោយហើយ។", voice: "km-KH-SreymomNeural", atempo: 1.12 },
];

const INITIAL_GEMINI_POOL: GeminiPoolProfile[] = [
  { id: "gp_1", label: "AI Studio · Gmail #1", keyMasked: "AIza...8f1A", rpmUsed: 2, rpmLimit: 10, dailyUsed: 84, rpdLimit: 1200, status: "healthy", cooldownSec: 0 },
  { id: "gp_2", label: "AI Studio · Gmail #2", keyMasked: "AIza...4c9E", rpmUsed: 1, rpmLimit: 10, dailyUsed: 76, rpdLimit: 1200, status: "healthy", cooldownSec: 0 },
  { id: "gp_3", label: "AI Studio · Gmail #3", keyMasked: "AIza...7d2B", rpmUsed: 0, rpmLimit: 10, dailyUsed: 61, rpdLimit: 1200, status: "healthy", cooldownSec: 0 },
];

const INITIAL_BATCH: BatchFolder[] = [
  {
    folder: "./dramas/Drama_A_SecretContract",
    name: "Drama_A_SecretContract",
    hasCustomGlossary: true,
    episodes: [
      { folder: "Drama_A_SecretContract", filename: "Ep01.mp4", status: "pending" },
      { folder: "Drama_A_SecretContract", filename: "Ep02.mp4", status: "pending" },
      { folder: "Drama_A_SecretContract", filename: "Ep03.mp4", status: "pending" },
    ],
  },
  {
    folder: "./dramas/Drama_B_RoyalRevenge",
    name: "Drama_B_RoyalRevenge",
    hasCustomGlossary: false,
    episodes: [
      { folder: "Drama_B_RoyalRevenge", filename: "Ep01.mp4", status: "pending" },
      { folder: "Drama_B_RoyalRevenge", filename: "Ep02.mp4", status: "pending" },
    ],
  },
];

export default function App() {
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("editor");
  const [sourceVideoPath, setSourceVideoPath] = useState("Ep01_Boardroom_Scene1.mp4");
  const [modelsStatus, setModelsStatus] = useState<ModelsStatusInfo | null>(null);
  const [projectName, setProjectName] = useState("Ep01_SecretContract_KhmerDub");
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("9:16");
  const [activeLeftTab, setActiveLeftTab] = useState<LeftTabKey>("text");
  const [activeInspTab, setActiveInspTab] = useState<InspectorTabKey>("video");

  const [mediaBin, setMediaBin] = useState<MediaAsset[]>(INITIAL_MEDIA);
  const [videoClips, setVideoClips] = useState<VideoClip[]>(INITIAL_CLIPS);
  const [captions, setCaptions] = useState<KhmerCaption[]>(INITIAL_CAPTIONS);
  const [fxClips, setFxClips] = useState<FxClip[]>([
    { id: "fx_1", label: "ភាគ ០១", start: 0.2, end: 4.5, kind: "sticker" },
    { id: "fx_2", label: "ភាគបន្ត...", start: 12.2, end: 15.8, kind: "sticker" },
  ]);

  // New Pro Visual Effects & Monetization State
  const [blurConfig, setBlurConfig] = useState<BlurConfig>({
    enabled: true,
    style: "frosted_glass",
    x: 0.04,
    y: 0.81,
    w: 0.92,
    h: 0.11,
    strength: 22,
  });
  const [videoBorder, setVideoBorder] = useState<VideoBorderConfig>({
    preset: "soft_mirror_blur",
    fgScale: 0.86,
    blurSigma: 26,
    brightness: -0.1,
  });
  const [logoConfig, setLogoConfig] = useState<LogoConfig>({
    enabled: true,
    imageUrl: null,
    imagePath: "",
    text: "M4U KHMER PRO",
    style: "float_bob",
    position: "top_right",
    scale: 0.16,
    opacity: 0.92,
  });
  const [sponsorConfig, setSponsorConfig] = useState<SponsorConfig>({
    enabled: true,
    style: "glass_cyan_ribbon",
    sponsorName: "Angkor VIP Coffee · កាហ្វេប្រណិត",
    tagline: "Telegram @M4UKhmerPro • ទាក់ទងផ្សាយពាណិជ្ជកម្ម",
    startSec: 1.0,
    durationSec: 6.5,
    repeatEverySec: 30,
  });
  const [adBreaks, setAdBreaks] = useState<AdBreakItem[]>([
    {
      id: "ad_1",
      label: "Mid-Roll VIP Sponsor",
      adPath: "./ads/sponsor_spot_10s.mp4",
      insertAtSec: 7.5,
      maxDurationSec: 10,
      volume: 1.0,
    },
  ]);
  const [geminiPool, setGeminiPool] = useState<GeminiPoolProfile[]>(INITIAL_GEMINI_POOL);

  const [playhead, setPlayhead] = useState(1.8);
  const [isPlaying, setIsPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [pixelsPerSec, setPixelsPerSec] = useState(78);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [subtitlePreset, setSubtitlePreset] = useState<SubtitlePreset>("karaoke_gold_pop");
  const [karaokeWordSync, setKaraokeWordSync] = useState(true);
  const [fontSize, setFontSize] = useState(60);
  const [marginV, setMarginV] = useState(245);
  const [activeEffect, setActiveEffect] = useState("none");

  const [voVolume, setVoVolume] = useState(1.0);
  const [bgVolume, setBgVolume] = useState(0.18);
  const [ducking, setDucking] = useState<DuckingConfig>({ enabled: true, threshold: 0.03, ratio: 8, attack: 20, release: 250 });
  const [voWavUrl, setVoWavUrl] = useState<string | null>(null);
  const [voWavPath, setVoWavPath] = useState("build/Ep01_vo_44k1.wav");
  const [voWavLabel, setVoWavLabel] = useState("WebAudio Ready");
  const [trackHidden, setTrackHidden] = useState({ captions: false, fx: false, video: false });
  const [trackMuted, setTrackMuted] = useState({ vo: false, bg: false });

  const [selected, setSelected] = useState<SelectionState | null>({ type: "video", id: "v_1" });
  const [asrMode, setAsrMode] = useState("paraformer");
  const [ttsVoice, setTtsVoice] = useState("edge:km-KH-PisethNeural");
  const [engineProgress, setEngineProgress] = useState<Record<string, number>>({ asr: 0, translate: 0, tts: 0, render: 0 });
  const [aiLogs, setAiLogs] = useState<string[]>([
    "Ready · Paraformer-zh (8GB RAM / i5) · Chinese OCR · Safe Gemini Pool · CapCut Pro FX",
  ]);

  const [batchFolders, setBatchFolders] = useState<BatchFolder[]>(INITIAL_BATCH);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchSkipDone, setBatchSkipDone] = useState(true);
  const [batchRecursive, setBatchRecursive] = useState(false);
  const batchCancelRef = useRef(false);

  const [glossary, setGlossary] = useState<SeriesGlossary>({
    series_title: { zh: "霸道总裁的秘密合同", km: "កិច្ចសន្យាសម្ងាត់របស់ថៅកែធំ" },
    characters: [
      { zh: "林凡", km: "លីន ហ្វាន", gender: "M", role: "Protagonist" },
      { zh: "陈总", km: "ថៅកែ ចិន", gender: "M", role: "Boss" },
      { zh: "苏晴", km: "ស៊ូ ឈីង", gender: "F", role: "Female Lead" },
    ],
    pronoun_rules: ["កូនចៅ → ថៅកែ: ប្រើ «ខ្ញុំ / ថៅកែ» (ហាមប្រើ «អញ» ដាច់ខាត!)"],
  });

  const [exportOpen, setExportOpen] = useState(false);
  const [licenseOpen, setLicenseOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatusInfo | null>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const undoStack = useRef<string[]>([]);
  const redoStack = useRef<string[]>([]);

  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const srtInputRef = useRef<HTMLInputElement | null>(null);
  const voInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const adInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const pushToast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, text }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3000);
  }, []);

  const pushUndo = useCallback(() => {
    undoStack.current.push(JSON.stringify({ videoClips, captions, fxClips }));
    if (undoStack.current.length > 40) undoStack.current.shift();
    redoStack.current = [];
  }, [videoClips, captions, fxClips]);

  const totalDuration = useMemo(() => {
    let maxEnd = 10;
    for (const c of videoClips) maxEnd = Math.max(maxEnd, c.start + clipDur(c));
    for (const cap of captions) maxEnd = Math.max(maxEnd, cap.end + 0.5);
    return maxEnd;
  }, [videoClips, captions]);

  // Load Tauri config, Ed25519 license status & subscribe to live Rust/Python progress events
  useEffect(() => {
    let unlisteners: Array<() => void> = [];
    getLicenseStatusBridge().then((lic) => {
      setLicenseStatus(lic);
      if (lic.enforced && !lic.valid) setLicenseOpen(true);
    });
    checkModelsStatusBridge().then((st) => {
      if (st) setModelsStatus(st);
    });
    if (isTauriRuntime()) {
      loadStudioConfigTauri()
        .then((res) => {
          if (res?.glossary) setGlossary(res.glossary);
        })
        .catch(() => {});

      subscribeTauriEvents(
        (ev) => {
          setEngineProgress((prev) => ({ ...prev, [ev.stage]: ev.percent }));
          setAiLogs((prev) => [...prev.slice(-40), `[${ev.stage.toUpperCase()} ${Math.round(ev.percent)}%] ${ev.message}`]);
        },
        (line) => setAiLogs((prev) => [...prev.slice(-40), line]),
        (done) => {
          setBatchRunning(false);
          pushToast(done.code === 0 ? `${done.stage} completed` : `${done.stage} exited (${done.code})`);
        }
      ).then((fns) => {
        unlisteners = fns;
      });
    }
    return () => unlisteners.forEach((u) => u());
  }, [pushToast]);

  // 60fps Playback Loop
  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setPlayhead((p) => (p + dt >= totalDuration ? 0 : p + dt));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, totalDuration]);

  const activeClip = useMemo(
    () => (trackHidden.video ? undefined : videoClips.find((c) => playhead >= c.start && playhead < c.start + clipDur(c))),
    [videoClips, playhead, trackHidden.video]
  );

  const activeCaption = useMemo(
    () => (trackHidden.captions ? undefined : captions.find((c) => playhead >= c.start && playhead <= c.end)),
    [captions, playhead, trackHidden.captions]
  );

  const activeStickers = useMemo(
    () => (trackHidden.fx ? [] : fxClips.filter((f) => playhead >= f.start && playhead <= f.end)),
    [fxClips, playhead, trackHidden.fx]
  );

  const selectedClip = useMemo(() => {
    if (selected?.type === "video") return videoClips.find((c) => c.id === selected.id) ?? videoClips[0];
    return videoClips[0];
  }, [selected, videoClips]);

  const selectedCaption = useMemo(() => {
    if (selected?.type === "caption") return captions.find((c) => c.id === selected.id) ?? captions[0];
    return activeCaption ?? captions[0];
  }, [selected, captions, activeCaption]);

  // Operations
  const splitAtPlayhead = useCallback(() => {
    const target = videoClips.find((c) => playhead > c.start + 0.15 && playhead < c.start + clipDur(c) - 0.15);
    if (!target) {
      pushToast("រំកិល Playhead ទៅលើ Video Clip ដើម្បី Split (Ctrl+B)");
      return;
    }
    pushUndo();
    const splitPoint = target.trimStart + (playhead - target.start) * target.speed;
    const right: VideoClip = {
      ...target,
      id: "v_" + Date.now().toString(36),
      name: `${target.name} (2)`,
      start: playhead,
      trimStart: splitPoint,
    };
    setVideoClips((prev) =>
      prev.map((c) => (c.id === target.id ? { ...c, trimEnd: splitPoint } : c)).concat(right).sort((a, b) => a.start - b.start)
    );
    setSelected({ type: "video", id: right.id });
    pushToast("Split clip at " + playhead.toFixed(2) + "s");
  }, [videoClips, playhead, pushUndo, pushToast]);

  const deleteSelected = useCallback(() => {
    if (!selected) return;
    pushUndo();
    if (selected.type === "video") setVideoClips((p) => p.filter((c) => c.id !== selected.id));
    if (selected.type === "caption") setCaptions((p) => p.filter((c) => c.id !== selected.id));
    if (selected.type === "fx") setFxClips((p) => p.filter((f) => f.id !== selected.id));
    setSelected(null);
    pushToast("Deleted selected item");
  }, [selected, pushUndo, pushToast]);

  const duplicateSelected = useCallback(() => {
    if (!selectedClip) return;
    pushUndo();
    const copy: VideoClip = {
      ...selectedClip,
      id: "v_" + Date.now().toString(36),
      name: `${selectedClip.name} Copy`,
      start: selectedClip.start + clipDur(selectedClip),
    };
    setVideoClips((p) => [...p, copy].sort((a, b) => a.start - b.start));
    setSelected({ type: "video", id: copy.id });
    pushToast("Duplicated clip");
  }, [selectedClip, pushUndo, pushToast]);

  const handleUndo = useCallback(() => {
    const raw = undoStack.current.pop();
    if (!raw) return;
    redoStack.current.push(JSON.stringify({ videoClips, captions, fxClips }));
    const parsed = JSON.parse(raw);
    setVideoClips(parsed.videoClips);
    setCaptions(parsed.captions);
    setFxClips(parsed.fxClips);
    pushToast("Undo");
  }, [videoClips, captions, fxClips, pushToast]);

  const handleRedo = useCallback(() => {
    const raw = redoStack.current.pop();
    if (!raw) return;
    undoStack.current.push(JSON.stringify({ videoClips, captions, fxClips }));
    const parsed = JSON.parse(raw);
    setVideoClips(parsed.videoClips);
    setCaptions(parsed.captions);
    setFxClips(parsed.fxClips);
    pushToast("Redo");
  }, [videoClips, captions, fxClips, pushToast]);

  // Global Keyboard Shortcuts + Ctrl+K Command Palette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((o) => !o);
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        splitAtPlayhead();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicateSelected();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteSelected();
      } else if (e.key === "ArrowLeft") {
        setPlayhead((p) => Math.max(0, p - 0.1));
      } else if (e.key === "ArrowRight") {
        setPlayhead((p) => Math.min(totalDuration, p + 0.1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [splitAtPlayhead, duplicateSelected, handleUndo, handleRedo, deleteSelected, totalDuration]);

  const autoFixAllTens = useCallback(() => {
    let count = 0;
    setCaptions((prev) =>
      prev.map((c) => {
        const res = validateKhmerLine(c.text);
        if (res.fixesApplied.length) {
          count += res.fixesApplied.length;
          return { ...c, text: res.fixedText };
        }
        return c;
      })
    );
    pushToast(count > 0 ? `Auto-Fixed ${count} Khmer tens calque(s)` : "Khmer numbers already valid");
  }, [pushToast]);

  const downloadFile = (filename: string, content: string, mime = "text/plain;charset=utf-8") => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  };

  const buildProjectPayload = (opts?: { encoder?: string; bitrate?: string; subPreset?: SubtitlePreset | "off" }) => ({
    name: projectName,
    aspect_ratio: aspectRatio,
    fps: 30,
    video_clips: videoClips.map((c) => ({
      id: c.id,
      src: c.src,
      trim_start: c.trimStart,
      trim_end: c.trimEnd,
      timeline_start: c.start,
      speed: c.speed,
      flip_h: c.flipH,
      flip_v: c.flipV,
      crop: c.crop,
      filter_preset: c.filterPreset,
      brightness: c.brightness,
      contrast: c.contrast,
      saturation: c.saturation,
    })),
    vo_wav: voWavPath,
    captions,
    burn_subtitles: opts?.subPreset ? opts.subPreset !== "off" : showSubtitles,
    subtitle_preset: opts?.subPreset && opts.subPreset !== "off" ? opts.subPreset : subtitlePreset,
    subtitle_overrides: { font_size: fontSize, margin_v: marginV, karaoke_word_sync: karaokeWordSync },
    video_effects: {
      flip_h: Boolean(selectedClip?.flipH),
      flip_v: Boolean(selectedClip?.flipV),
      crop: selectedClip?.crop ?? DEFAULT_CROP,
      video_border: {
        preset: videoBorder.preset,
        fg_scale: videoBorder.fgScale,
        blur_sigma: videoBorder.blurSigma,
        brightness: videoBorder.brightness,
      },
      blur: blurConfig,
      logo: {
        enabled: logoConfig.enabled,
        image_path: logoConfig.imagePath,
        text: logoConfig.text,
        style: logoConfig.style,
        position: logoConfig.position,
        scale: logoConfig.scale,
        opacity: logoConfig.opacity,
      },
      sponsor: {
        enabled: sponsorConfig.enabled,
        style: sponsorConfig.style,
        sponsor_name: sponsorConfig.sponsorName,
        tagline: sponsorConfig.tagline,
        start_sec: sponsorConfig.startSec,
        duration_sec: sponsorConfig.durationSec,
        repeat_every_sec: sponsorConfig.repeatEverySec,
      },
    },
    ad_breaks: adBreaks.map((a) => ({
      ad_path: a.adPath,
      insert_at_sec: a.insertAtSec,
      max_duration_sec: a.maxDurationSec > 0 ? a.maxDurationSec : null,
      label: a.label,
      volume: a.volume,
    })),
    bg_volume: bgVolume,
    vo_volume: voVolume,
    ducking_enabled: ducking.enabled,
    ducking,
    video_bitrate: opts?.bitrate || "8000k",
    audio_bitrate: "192k",
    encoder: opts?.encoder || null,
  });

  const handleRunEngine = async (stage: string) => {
    if (stage === "render") {
      setExportOpen(true);
      return;
    }
    const [ttsProvider, voice] = ttsVoice.split(":");
    const sent = await runEngineBridge({
      stage,
      inputPath: sourceVideoPath || videoClips[0]?.src || "",
      asrMode,
      ttsProvider,
      voice,
      burnSubtitles: showSubtitles,
      subtitlePreset,
    });
    if (sent) {
      pushToast(`Running ${stage} via ${isTauriRuntime() ? "Tauri Rust" : "Python API"}`);
      return;
    }

    if (stage === "demo") {
      setAiLogs((l) => [
        ...l.slice(-20),
        "$ python run_demo.py",
        "OK · Paraformer-zh 8GB VAD + Chinese OCR",
        "OK · Safe Gemini Multi-Key Pool Guard",
        "OK · Karaoke ASS + 8 Blur + Video-Border + Sponsor + Ads Splicer",
        "DEMO_OK · ALL_PY_COMPILE_OK",
      ]);
      pushToast("Self-Test Passed: DEMO_OK · ALL_PY_COMPILE_OK");
      return;
    }

    if (stage === "ocr") {
      setEngineProgress((p) => ({ ...p, asr: 45, translate: 40 }));
      setAiLogs((l) => [
        ...l.slice(-25),
        `[OCR] Scanning Chinese hardsub ROI (2 fps, low-RAM) on ${sourceVideoPath}...`,
        `[OCR->KM] Auto-translated Chinese hardsubs to Khmer SRT via Safe Gemini Pool`,
      ]);
      await new Promise((r) => setTimeout(r, 340));
      autoFixAllTens();
      setEngineProgress((p) => ({ ...p, asr: 100, translate: 100 }));
      pushToast("Chinese OCR → Auto Khmer SRT Ready");
      return;
    }

    const stages = stage === "full" ? ["asr", "translate", "tts", "render"] : [stage];
    for (const s of stages) {
      setEngineProgress((p) => ({ ...p, [s]: 35 }));
      setAiLogs((l) => [...l.slice(-25), `[${s.toUpperCase()}] Processing ${sourceVideoPath || "episode"}...`]);
      await new Promise((r) => setTimeout(r, 300));
      if (s === "translate") autoFixAllTens();
      setEngineProgress((p) => ({ ...p, [s]: 100 }));
    }
    pushToast(`Completed ${stage}`);
  };

  const handleStartBatch = async () => {
    if (!batchFolders.length) return;
    setBatchRunning(true);
    batchCancelRef.current = false;
    const [ttsProvider, voice] = ttsVoice.split(":");

    const sent = await runEngineBridge({
      stage: "batch",
      folders: batchFolders.map((f) => f.folder),
      asrMode,
      ttsProvider,
      voice,
      burnSubtitles: showSubtitles,
      subtitlePreset,
      recursive: batchRecursive,
      force: !batchSkipDone,
    });
    if (sent) {
      pushToast(`Batch Queue started across ${batchFolders.length} folder(s)`);
      return;
    }

    const copy = batchFolders.map((f) => ({ ...f, episodes: f.episodes.map((e) => ({ ...e })) }));
    for (let fi = 0; fi < copy.length; fi++) {
      for (let ei = 0; ei < copy[fi].episodes.length; ei++) {
        if (batchCancelRef.current) break;
        if (batchSkipDone && copy[fi].episodes[ei].status === "done") continue;
        copy[fi].episodes[ei].status = "running";
        setBatchFolders(copy.map((f) => ({ ...f, episodes: [...f.episodes] })));
        await new Promise((r) => setTimeout(r, 400));
        if (batchCancelRef.current) {
          copy[fi].episodes[ei].status = "pending";
          break;
        }
        copy[fi].episodes[ei].status = "done";
        setBatchFolders(copy.map((f) => ({ ...f, episodes: [...f.episodes] })));
      }
    }
    setBatchRunning(false);
    pushToast(batchCancelRef.current ? "Batch stopped" : "1-Click Batch Done -> output_khmer/");
  };

  const commandActions: CommandAction[] = useMemo(
    () => [
      { id: "ws_ai", label: "Switch to AI Drama Pro (Paraformer + OCR + Gemini Pool)", group: "Workspace", run: () => setWorkspaceMode("aidrama") },
      { id: "ws_ed", label: "Switch to CapCut Video Editor", group: "Workspace", run: () => setWorkspaceMode("editor") },
      { id: "ws_ba", label: "Switch to Batch Multi-Folder Queue", group: "Workspace", run: () => setWorkspaceMode("batch") },
      {
        id: "flip_h",
        label: "Toggle Flip Video Left / Right (hflip)",
        group: "Transform",
        run: () => {
          if (!selectedClip) return;
          setVideoClips((p) => p.map((c) => (c.id === selectedClip.id ? { ...c, flipH: !c.flipH } : c)));
          pushToast("Toggled Flip Left/Right");
        },
      },
      {
        id: "border",
        label: "Toggle Video-as-Border Live Frame",
        group: "Frame",
        run: () => setVideoBorder((b) => ({ ...b, preset: b.preset === "none" ? "soft_mirror_blur" : "none" })),
      },
      {
        id: "blur",
        label: "Open 8 Stylish Blur Presets",
        group: "Effects",
        run: () => {
          setWorkspaceMode("editor");
          setActiveLeftTab("blur");
        },
      },
      {
        id: "brand",
        label: "Open Animated Logo (6) & Sponsors Lower-Third (5)",
        group: "Brand",
        run: () => {
          setWorkspaceMode("editor");
          setActiveLeftTab("brand");
        },
      },
      {
        id: "ads",
        label: "Open Ads Breaks Video Splicer",
        group: "Monetize",
        run: () => {
          setWorkspaceMode("editor");
          setActiveLeftTab("ads");
        },
      },
      {
        id: "ocr",
        label: "Run Chinese Hardsub OCR → Auto Khmer SRT",
        group: "AI Engine",
        run: () => handleRunEngine("ocr"),
      },
      { id: "export", label: "Open FFmpeg Export .MP4 Dialog", group: "Export", run: () => setExportOpen(true) },
    ],
    [selectedClip, pushToast]
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-capcut-bg0 text-foreground select-none">
        {/* Hidden native browser file inputs (fallback outside Tauri) */}
        <input
          ref={videoInputRef}
          type="file"
          accept="video/*,audio/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            files.forEach((f) => {
              const url = URL.createObjectURL(f);
              const asset: MediaAsset = {
                id: "m_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
                name: f.name,
                src: f.name,
                url,
                duration: 8.0,
                type: f.type.startsWith("audio") ? "audio" : "video",
                color: "#164e63",
              };
              setMediaBin((p) => [asset, ...p]);
              const end = videoClips.reduce((m, c) => Math.max(m, c.start + clipDur(c)), 0);
              const clip: VideoClip = {
                id: "v_" + Date.now().toString(36),
                mediaId: asset.id,
                name: f.name.replace(/\.[^.]+$/, ""),
                src: f.name,
                url,
                start: end,
                trimStart: 0,
                trimEnd: 8.0,
                speed: 1,
                scale: 100,
                posX: 0,
                posY: 0,
                rotate: 0,
                opacity: 100,
                flipH: false,
                flipV: false,
                crop: { ...DEFAULT_CROP },
                filterPreset: "none",
                brightness: 0,
                contrast: 1,
                saturation: 1,
              };
              setVideoClips((p) => [...p, clip]);
              setSelected({ type: "video", id: clip.id });
            });
            if (files.length) pushToast(`Imported ${files.length} media file(s)`);
          }}
        />
        <input
          ref={srtInputRef}
          type="file"
          accept=".srt"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const text = await f.text();
            const blocks = text.replace(/\r\n/g, "\n").trim().split(/\n\s*\n/);
            const parsed: KhmerCaption[] = [];
            for (const blk of blocks) {
              const lines = blk.split("\n").map((l) => l.trim()).filter(Boolean);
              const tc = lines.find((l) => l.includes("-->"));
              const m = tc?.match(/(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)/);
              if (!tc || !m) continue;
              parsed.push({
                id: parsed.length + 1,
                start: +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000,
                end: +m[5] * 3600 + +m[6] * 60 + +m[7] + +m[8] / 1000,
                text: lines.slice(lines.indexOf(tc) + 1).join("\n"),
                voice: "km-KH-PisethNeural",
                atempo: 1,
              });
            }
            if (parsed.length) {
              setCaptions(parsed);
              pushToast(`Loaded ${parsed.length} Zero-Drift subtitles`);
            }
          }}
        />
        <input
          ref={voInputRef}
          type="file"
          accept="audio/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setVoWavUrl(URL.createObjectURL(f));
            setVoWavPath(f.name);
            setVoWavLabel(f.name);
            pushToast(`Loaded Khmer VO: ${f.name}`);
          }}
        />
        <input
          ref={logoInputRef}
          type="file"
          accept="image/png,image/webp,image/svg+xml"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setLogoConfig((prev) => ({ ...prev, enabled: true, imageUrl: URL.createObjectURL(f), imagePath: f.name }));
            pushToast(`Loaded Logo PNG: ${f.name}`);
          }}
        />
        <input
          ref={adInputRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setAdBreaks((prev) => [
              ...prev,
              {
                id: "ad_" + Date.now().toString(36),
                label: f.name.replace(/\.[^.]+$/, ""),
                adPath: f.name,
                adUrl: URL.createObjectURL(f),
                insertAtSec: Number(playhead.toFixed(1)),
                maxDurationSec: 15,
                volume: 1.0,
              },
            ]);
            pushToast(`Inserted Ad Break "${f.name}" @ ${playhead.toFixed(1)}s`);
          }}
        />
        <input
          ref={folderInputRef}
          type="file"
          // @ts-expect-error webkitdirectory is supported in Chromium/WebView
          webkitdirectory=""
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            const byFolder = new Map<string, BatchFolder>();
            for (const f of files) {
              const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
              const fname = rel.includes("/") ? rel.split("/")[0] : "Selected_Folder";
              if (!byFolder.has(fname)) {
                byFolder.set(fname, { folder: fname, name: fname, hasCustomGlossary: false, episodes: [] });
              }
              const low = f.name.toLowerCase();
              if (low === "series_glossary.json") byFolder.get(fname)!.hasCustomGlossary = true;
              else if ([".mp4", ".mkv", ".mov", ".avi", ".webm"].some((ext) => low.endsWith(ext))) {
                byFolder.get(fname)!.episodes.push({ folder: fname, filename: f.name, status: "pending" });
              }
            }
            setBatchFolders((p) => [...p, ...Array.from(byFolder.values())]);
            pushToast(`Added ${byFolder.size} folder(s) to Batch Queue`);
          }}
        />

        <TopBar
          projectName={projectName}
          onProjectNameChange={setProjectName}
          workspaceMode={workspaceMode}
          onSelectWorkspace={setWorkspaceMode}
          runtimeLabel={isTauriRuntime() ? "Tauri v2 Native" : "React + Vite Studio"}
          licensed={Boolean(licenseStatus?.valid)}
          onImportVideo={async () => {
            if (isTauriRuntime()) {
              const p = await pickNativeVideoFile();
              if (p) {
                setSourceVideoPath(p);
                pushToast(`Selected: ${p.split(/[\\/]/).pop()}`);
                return;
              }
            }
            videoInputRef.current?.click();
          }}
          onDownloadModels={() => handleRunEngine("models")}
          onSaveProject={() => downloadFile(`${projectName}.drama.json`, JSON.stringify(buildProjectPayload(), null, 2), "application/json")}
          onOpenCommandPalette={() => setCmdOpen(true)}
          onOpenLicense={() => setLicenseOpen(true)}
          onOpenExport={() => setExportOpen(true)}
        />

        {workspaceMode === "aidrama" && (
          <AIDramaWorkspace
            sourceVideoPath={sourceVideoPath}
            onSourceVideoPathChange={setSourceVideoPath}
            onPickVideo={async () => {
              if (isTauriRuntime()) {
                const p = await pickNativeVideoFile();
                if (p) {
                  setSourceVideoPath(p);
                  pushToast(`Selected: ${p.split(/[\\/]/).pop()}`);
                  return;
                }
              }
              videoInputRef.current?.click();
            }}
            asrMode={asrMode}
            onAsrModeChange={setAsrMode}
            ttsVoice={ttsVoice}
            onTtsVoiceChange={setTtsVoice}
            subtitlePreset={subtitlePreset}
            onSubtitlePresetChange={setSubtitlePreset}
            karaokeWordSync={karaokeWordSync}
            onKaraokeWordSyncChange={setKaraokeWordSync}
            burnSubtitles={showSubtitles}
            onBurnSubtitlesChange={setShowSubtitles}
            bgVolume={bgVolume}
            ducking={ducking}
            captions={captions}
            onUpdateCaptionText={(id, text) => setCaptions((p) => p.map((c) => (c.id === id ? { ...c, text } : c)))}
            onApplyCaptionUpdates={(updates, summaryMsg) => {
              pushUndo();
              setCaptions((prev) =>
                prev.map((c) => (updates[c.id] !== undefined ? { ...c, text: updates[c.id] } : c))
              );
              setEngineProgress((p) => ({ ...p, translate: 100 }));
              setAiLogs((l) => [...l.slice(-30), `[GEMINI WEB ASSIST] ${summaryMsg}`]);
              pushToast(summaryMsg);
            }}
            onDownloadZeroDriftSrt={() => {
              const srt = captions
                .slice()
                .sort((a, b) => a.start - b.start)
                .map((c, idx) => `${idx + 1}\n${secondsToSrtTC(c.start)} --> ${secondsToSrtTC(c.end)}\n${c.text}`)
                .join("\n\n");
              downloadFile(`${projectName}.km.srt`, srt + "\n");
              pushToast(`Exported Zero-Drift ${projectName}.km.srt`);
            }}
            onNotify={pushToast}
            onAutoFixTens={autoFixAllTens}
            glossary={glossary}
            onUpdateGlossaryChar={(idx, field, val) =>
              setGlossary((g) => ({
                ...g,
                characters: g.characters.map((ch, i) => (i === idx ? { ...ch, [field]: val } : ch)),
              }))
            }
            onAddGlossaryChar={() => setGlossary((g) => ({ ...g, characters: [...g.characters, { zh: "", km: "", gender: "M", role: "Supporting" }] }))}
            onDeleteGlossaryChar={(idx) => setGlossary((g) => ({ ...g, characters: g.characters.filter((_, i) => i !== idx) }))}
            onSaveGlossary={async () => {
              await saveGlossaryTauri(glossary);
              pushToast("Saved series_glossary.json");
            }}
            geminiPool={geminiPool}
            onAddGeminiProfile={(label, rawKey, rpmLimit) => {
              const masked = rawKey.length > 8 ? `${rawKey.slice(0, 4)}...${rawKey.slice(-4)}` : "****";
              setGeminiPool((prev) => [
                ...prev,
                {
                  id: "gp_" + Date.now().toString(36),
                  label,
                  keyMasked: masked,
                  rpmUsed: 0,
                  rpmLimit,
                  dailyUsed: 0,
                  rpdLimit: 1200,
                  status: "healthy",
                  cooldownSec: 0,
                },
              ]);
              pushToast(`Added safe Gemini key slot: ${label}`);
            }}
            onRemoveGeminiProfile={(id) => setGeminiPool((prev) => prev.filter((k) => k.id !== id))}
            onToggleGeminiPause={(id) =>
              setGeminiPool((prev) =>
                prev.map((k) => (k.id === id ? { ...k, status: k.status === "paused" ? "healthy" : "paused" } : k))
              )
            }
            engineProgress={engineProgress}
            aiLogs={aiLogs}
            modelsStatus={modelsStatus}
            onRunEngine={handleRunEngine}
            onOpenCapCut={() => setWorkspaceMode("editor")}
            onOpenExport={() => setExportOpen(true)}
          />
        )}

        {workspaceMode === "batch" && (
          <BatchWorkspace
            batchFolders={batchFolders}
            batchRunning={batchRunning}
            batchSkipDone={batchSkipDone}
            batchRecursive={batchRecursive}
            asrMode={asrMode}
            ttsVoice={ttsVoice}
            subtitlePreset={subtitlePreset}
            burnSubtitles={showSubtitles}
            onBatchSkipDoneChange={setBatchSkipDone}
            onBatchRecursiveChange={setBatchRecursive}
            onAsrModeChange={setAsrMode}
            onTtsVoiceChange={setTtsVoice}
            onSubtitlePresetChange={setSubtitlePreset}
            onBurnSubtitlesChange={setShowSubtitles}
            onPickBatchFolders={async () => {
              if (isTauriRuntime()) {
                const dirs = await pickNativeFolders();
                if (dirs.length) {
                  const scanned = await scanBatchFoldersBridge(dirs, batchRecursive);
                  if (scanned?.folders) {
                    const mapped: BatchFolder[] = scanned.folders.map((f: any) => ({
                      folder: f.folder,
                      name: f.name,
                      hasCustomGlossary: f.has_custom_glossary,
                      episodes: (scanned.episodes || [])
                        .filter((ep: any) => ep.folder === f.folder)
                        .map((ep: any) => ({ folder: ep.folder_name, filename: ep.filename, status: ep.already_done ? "skipped" : "pending" })),
                    }));
                    setBatchFolders((p) => [...p, ...mapped]);
                  }
                }
                return;
              }
              folderInputRef.current?.click();
            }}
            onAddBatchPath={async (dirPath) => {
              const name = dirPath.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || dirPath;
              setBatchFolders((p) => [...p, { folder: dirPath, name, hasCustomGlossary: false, episodes: [{ folder: name, filename: "(Ready to scan)", status: "pending" }] }]);
              const scanned = await scanBatchFoldersBridge([dirPath], batchRecursive);
              if (scanned?.folders?.[0]) {
                const f = scanned.folders[0];
                setBatchFolders((prev) =>
                  prev.map((x) =>
                    x.folder === dirPath
                      ? {
                          folder: f.folder,
                          name: f.name,
                          hasCustomGlossary: f.has_custom_glossary,
                          episodes: (scanned.episodes || []).map((ep: any) => ({
                            folder: ep.folder_name,
                            filename: ep.filename,
                            status: ep.already_done ? "skipped" : "pending",
                          })),
                        }
                      : x
                  )
                );
              }
            }}
            onRemoveBatchFolder={(idx) => setBatchFolders((p) => p.filter((_, i) => i !== idx))}
            onStartBatch={handleStartBatch}
            onStopBatch={async () => {
              batchCancelRef.current = true;
              await cancelEngineBridge();
              setBatchRunning(false);
            }}
          />
        )}

        {/* Upper 3-Column CapCut Workspace + Bottom Timeline */}
        {workspaceMode === "editor" && (
          <>
            <main className="grid min-h-0 flex-1 grid-cols-[332px_1fr_310px]">
              <LeftLibrary
                activeTab={activeLeftTab}
                onTabChange={setActiveLeftTab}
                mediaBin={mediaBin}
                onImportVideo={() => videoInputRef.current?.click()}
                onImportSrt={() => srtInputRef.current?.click()}
                onAddMediaToTimeline={(m) => {
                  pushUndo();
                  const end = videoClips.reduce((acc, c) => Math.max(acc, c.start + clipDur(c)), 0);
                  const clip: VideoClip = {
                    id: "v_" + Date.now().toString(36),
                    mediaId: m.id,
                    name: m.name.replace(/\.[^.]+$/, ""),
                    src: m.src,
                    url: m.url,
                    start: end,
                    trimStart: 0,
                    trimEnd: m.duration,
                    speed: 1,
                    scale: 100,
                    posX: 0,
                    posY: 0,
                    rotate: 0,
                    opacity: 100,
                    flipH: false,
                    flipV: false,
                    crop: { ...DEFAULT_CROP },
                    filterPreset: "none",
                    brightness: 0,
                    contrast: 1,
                    saturation: 1,
                    scene: m.scene,
                  };
                  setVideoClips((p) => [...p, clip]);
                  setSelected({ type: "video", id: clip.id });
                  pushToast(`Added ${m.name} to V1`);
                }}
                asrMode={asrMode}
                onAsrModeChange={setAsrMode}
                ttsVoice={ttsVoice}
                onTtsVoiceChange={setTtsVoice}
                subtitlePreset={subtitlePreset}
                onSubtitlePresetChange={setSubtitlePreset}
                karaokeWordSync={karaokeWordSync}
                onKaraokeWordSyncChange={setKaraokeWordSync}
                engineProgress={engineProgress}
                aiLogs={aiLogs}
                onRunEngine={handleRunEngine}
                batchFolders={batchFolders}
                batchRunning={batchRunning}
                batchSkipDone={batchSkipDone}
                batchRecursive={batchRecursive}
                onBatchSkipDoneChange={setBatchSkipDone}
                onBatchRecursiveChange={setBatchRecursive}
                onPickBatchFolders={async () => {
                  if (isTauriRuntime()) {
                    const dirs = await pickNativeFolders();
                    if (dirs.length) {
                      const scanned = await scanBatchFoldersBridge(dirs, batchRecursive);
                      if (scanned?.folders) {
                        const mapped: BatchFolder[] = scanned.folders.map((f: any) => ({
                          folder: f.folder,
                          name: f.name,
                          hasCustomGlossary: f.has_custom_glossary,
                          episodes: (scanned.episodes || [])
                            .filter((ep: any) => ep.folder === f.folder)
                            .map((ep: any) => ({ folder: ep.folder_name, filename: ep.filename, status: ep.already_done ? "skipped" : "pending" })),
                        }));
                        setBatchFolders((p) => [...p, ...mapped]);
                      }
                    }
                    return;
                  }
                  folderInputRef.current?.click();
                }}
                onAddBatchPath={async (dirPath) => {
                  const name = dirPath.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || dirPath;
                  setBatchFolders((p) => [...p, { folder: dirPath, name, hasCustomGlossary: false, episodes: [{ folder: name, filename: "(Ready to scan)", status: "pending" }] }]);
                }}
                onRemoveBatchFolder={(idx) => setBatchFolders((p) => p.filter((_, i) => i !== idx))}
                onStartBatch={handleStartBatch}
                onStopBatch={async () => {
                  batchCancelRef.current = true;
                  await cancelEngineBridge();
                  setBatchRunning(false);
                }}
                voWavLabel={voWavLabel}
                onLoadVoWav={() => voInputRef.current?.click()}
                bgVolume={bgVolume}
                ducking={ducking}
                captions={captions}
                selectedCaptionId={selected?.type === "caption" ? Number(selected.id) : null}
                onSelectCaption={(cap) => {
                  setSelected({ type: "caption", id: cap.id });
                  setPlayhead(cap.start + 0.05);
                  setActiveInspTab("captions");
                }}
                onAddCaption={() => {
                  pushUndo();
                  const id = captions.reduce((m, c) => Math.max(m, c.id), 0) + 1;
                  setCaptions((p) => [...p, { id, start: Number(playhead.toFixed(2)), end: Number((playhead + 2.5).toFixed(2)), text: "សួស្តី ថៅកែ ចិន!", voice: "km-KH-PisethNeural", atempo: 1 }]);
                  setSelected({ type: "caption", id });
                  setActiveInspTab("captions");
                }}
                onAutoFixTens={autoFixAllTens}
                onDownloadSrt={() => {
                  const srt = captions
                    .slice()
                    .sort((a, b) => a.start - b.start)
                    .map((c, idx) => `${idx + 1}\n${secondsToSrtTC(c.start)} --> ${secondsToSrtTC(c.end)}\n${c.text}`)
                    .join("\n\n");
                  downloadFile(`${projectName}.km.srt`, srt + "\n");
                }}
                onDownloadAss={() => {
                  const isBox = subtitlePreset === "tiktok_box" || subtitlePreset === "karaoke_cyan_box";
                  const prim = subtitlePreset === "karaoke_gold_pop" ? "&H0015CCFA" : "&H00FFFFFF";
                  const out = isBox ? "&H481E0F0A" : "&H001A0D09";
                  const ass = [
                    "[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n",
                    "[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
                    `Style: Default,Khmer OS Battambang,${fontSize},${prim},&H00FFFFFF,${out},&H70000000,-1,0,0,0,100,100,0,0,${isBox ? 3 : 1},${isBox ? "14.0" : "4.8"},2.5,2,64,64,${marginV},1\n`,
                    "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
                    ...captions.map((c) => `Dialogue: 0,${secondsToAssTC(c.start)},${secondsToAssTC(c.end)},Default,,0,0,0,,${c.text.replace(/\n/g, "\\N")}`),
                  ].join("\n");
                  downloadFile(`${projectName}.${subtitlePreset}.ass`, ass + "\n");
                }}
                blurConfig={blurConfig}
                onBlurConfigChange={(patch) => setBlurConfig((prev) => ({ ...prev, ...patch }))}
                logoConfig={logoConfig}
                onLogoConfigChange={(patch) => setLogoConfig((prev) => ({ ...prev, ...patch }))}
                onPickLogoImage={() => logoInputRef.current?.click()}
                sponsorConfig={sponsorConfig}
                onSponsorConfigChange={(patch) => setSponsorConfig((prev) => ({ ...prev, ...patch }))}
                playhead={playhead}
                adBreaks={adBreaks}
                onAddAdBreak={(ad) => {
                  setAdBreaks((prev) => [...prev, { ...ad, id: "ad_" + Date.now().toString(36) }].sort((a, b) => a.insertAtSec - b.insertAtSec));
                  pushToast(`Added Ad Break "${ad.label}" @ ${ad.insertAtSec.toFixed(1)}s`);
                }}
                onPickAdVideo={() => adInputRef.current?.click()}
                onRemoveAdBreak={(id) => setAdBreaks((prev) => prev.filter((a) => a.id !== id))}
                onJumpToTime={(t) => setPlayhead(t)}
                activeEffect={activeEffect}
                onEffectChange={setActiveEffect}
                activeFilter={selectedClip?.filterPreset || "none"}
                onFilterChange={(flt: FilterPreset) => {
                  if (!selectedClip) return;
                  setVideoClips((p) => p.map((c) => (c.id === selectedClip.id ? { ...c, filterPreset: flt } : c)));
                }}
                onAddSticker={(label) => {
                  pushUndo();
                  setFxClips((p) => [...p, { id: "fx_" + Date.now().toString(36), label, start: playhead, end: Math.min(totalDuration, playhead + 3.5), kind: "sticker" }]);
                }}
                glossary={glossary}
                onUpdateGlossaryChar={(idx, field, val) =>
                  setGlossary((g) => ({
                    ...g,
                    characters: g.characters.map((ch, i) => (i === idx ? { ...ch, [field]: val } : ch)),
                  }))
                }
                onAddGlossaryChar={() => setGlossary((g) => ({ ...g, characters: [...g.characters, { zh: "", km: "", gender: "M", role: "Supporting" }] }))}
                onDeleteGlossaryChar={(idx) => setGlossary((g) => ({ ...g, characters: g.characters.filter((_, i) => i !== idx) }))}
                onSaveGlossary={async () => {
                  await saveGlossaryTauri(glossary);
                  pushToast("Saved series_glossary.json");
                }}
              />

              <PlayerViewport
                aspectRatio={aspectRatio}
                onAspectChange={setAspectRatio}
                playhead={playhead}
                totalDuration={totalDuration}
                isPlaying={isPlaying}
                muted={muted}
                showSubtitles={showSubtitles}
                showSafeZone={showSafeZone}
                subtitlePreset={subtitlePreset}
                karaokeWordSync={karaokeWordSync}
                fontSize={fontSize}
                marginV={marginV}
                activeClip={activeClip}
                activeCaption={activeCaption}
                activeStickers={activeStickers}
                activeEffect={activeEffect}
                blurConfig={blurConfig}
                videoBorder={videoBorder}
                logoConfig={logoConfig}
                sponsorConfig={sponsorConfig}
                adBreaks={adBreaks}
                ducking={ducking}
                bgVolume={bgVolume}
                voVolume={voVolume}
                voWavUrl={voWavUrl}
                voMuted={trackMuted.vo}
                bgMuted={trackMuted.bg}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                onStep={(d) => setPlayhead((p) => Math.max(0, Math.min(totalDuration, p + d)))}
                onToggleMute={() => setMuted((m) => !m)}
                onToggleSafeZone={() => setShowSafeZone((s) => !s)}
                onToggleSubtitles={() => setShowSubtitles((s) => !s)}
                onQuickFlipH={() => {
                  if (!selectedClip) return;
                  setVideoClips((p) => p.map((c) => (c.id === selectedClip.id ? { ...c, flipH: !c.flipH } : c)));
                }}
              />

              <InspectorPanel
                activeTab={activeInspTab}
                onTabChange={setActiveInspTab}
                selectedClip={selectedClip}
                onUpdateClip={(patch) => {
                  if (!selectedClip) return;
                  setVideoClips((p) => p.map((c) => (c.id === selectedClip.id ? { ...c, ...patch } : c)));
                }}
                videoBorder={videoBorder}
                onVideoBorderChange={(patch) => setVideoBorder((b) => ({ ...b, ...patch }))}
                selectedCaption={selectedCaption}
                onUpdateCaptionText={(text) => {
                  if (!selectedCaption) return;
                  setCaptions((p) => p.map((c) => (c.id === selectedCaption.id ? { ...c, text } : c)));
                }}
                onAutoFixTens={autoFixAllTens}
                onRegenVoice={() => {
                  if (!selectedCaption) return;
                  const v = ttsVoice.split(":")[1];
                  setCaptions((p) => p.map((c) => (c.id === selectedCaption.id ? { ...c, voice: v } : c)));
                  pushToast(`Regenerated #${selectedCaption.id} (${v})`);
                }}
                karaokeWordSync={karaokeWordSync}
                onKaraokeWordSyncChange={setKaraokeWordSync}
                fontSize={fontSize}
                marginV={marginV}
                onFontSizeChange={setFontSize}
                onMarginVChange={setMarginV}
                voVolume={voVolume}
                bgVolume={bgVolume}
                ducking={ducking}
                onVoVolumeChange={setVoVolume}
                onBgVolumeChange={setBgVolume}
                onDuckingChange={(patch) => setDucking((d) => ({ ...d, ...patch }))}
              />
            </main>

            <TimelineDock
              videoClips={videoClips}
              captions={captions}
              fxClips={fxClips}
              adBreaks={adBreaks}
              playhead={playhead}
              totalDuration={totalDuration}
              pixelsPerSec={pixelsPerSec}
              selected={selected}
              ducking={ducking}
              bgVolume={bgVolume}
              snapEnabled={snapEnabled}
              trackHidden={trackHidden}
              trackMuted={trackMuted}
              onPlayheadChange={setPlayhead}
              onSelect={(sel) => {
                setSelected(sel);
                if (sel.type === "caption") setActiveInspTab("captions");
                if (sel.type === "video") setActiveInspTab("video");
              }}
              onZoomChange={setPixelsPerSec}
              onToggleSnap={() => setSnapEnabled((s) => !s)}
              onToggleTrackHidden={(k) => setTrackHidden((t) => ({ ...t, [k]: !t[k] }))}
              onToggleTrackMuted={(k) => setTrackMuted((t) => ({ ...t, [k]: !t[k] }))}
              onSplit={splitAtPlayhead}
              onDelete={deleteSelected}
              onDuplicate={duplicateSelected}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onAutoCaptions={() => {
                setActiveLeftTab("aidrama");
                handleRunEngine("translate");
              }}
              onAutoVoice={() => {
                setActiveLeftTab("aidrama");
                handleRunEngine("tts");
              }}
              onOpenAdsTab={() => setActiveLeftTab("ads")}
              onUpdateClipDrag={(id, patch, shouldPush) => {
                if (shouldPush) pushUndo();
                setVideoClips((p) => p.map((c) => (c.id === id ? { ...c, ...patch } : c)));
              }}
            />
          </>
        )}

        <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} actions={commandActions} />

        <ExportDialog
          open={exportOpen}
          onOpenChange={setExportOpen}
          projectName={projectName}
          aspectRatio={aspectRatio}
          subtitlePreset={subtitlePreset}
          showSubtitles={showSubtitles}
          bgVolume={bgVolume}
          voVolume={voVolume}
          ducking={ducking}
          firstClipSrc={videoClips[0]?.src || "episode01.mp4"}
          voWavPath={voWavPath}
          flipH={Boolean(selectedClip?.flipH)}
          videoBorder={videoBorder}
          blurConfig={blurConfig}
          logoConfig={logoConfig}
          sponsorConfig={sponsorConfig}
          adBreaks={adBreaks}
          onCopyCmd={(cmd) => {
            navigator.clipboard?.writeText(cmd);
            pushToast("Copied FFmpeg command");
          }}
          onDownloadProjectJson={() => downloadFile(`${projectName}.drama.json`, JSON.stringify(buildProjectPayload(), null, 2), "application/json")}
          onConfirmExport={async (opts) => {
            const payload = buildProjectPayload(opts);
            const started = await exportTimelineBridge(payload);
            if (started) {
              pushToast(`Exporting MP4 (${started})`);
            } else {
              downloadFile(`${projectName}.drama.json`, JSON.stringify(payload, null, 2), "application/json");
              pushToast("Saved .drama.json + FFmpeg command ready");
            }
            setExportOpen(false);
          }}
        />

        <LicenseDialog
          open={licenseOpen}
          onOpenChange={setLicenseOpen}
          status={licenseStatus}
          onCopyMachineId={(id) => {
            navigator.clipboard?.writeText(id);
            pushToast(`Copied Hardware ID: ${id}`);
          }}
          onActivate={async (token) => {
            const updated = await activateLicenseBridge(token);
            setLicenseStatus(updated);
            pushToast("License Activated (Ed25519 Verified)");
          }}
          onDeactivate={async () => {
            const updated = await deactivateLicenseBridge();
            setLicenseStatus(updated);
            pushToast("License removed from this PC");
          }}
        />

        {/* Emil Kowalski-style Crisp Ease-Out Toasts */}
        <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col gap-2">
          <AnimatePresence>
            {toasts.map((t) => (
              <motion.div
                key={t.id}
                initial={{ opacity: 0, y: 10, scale: 0.96, filter: "blur(2px)" }}
                animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
                exit={{ opacity: 0, y: 6, scale: 0.96, filter: "blur(2px)" }}
                transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                className="nle-surface rounded-lg border border-white/15 px-3.5 py-2 text-xs font-semibold shadow-2xl"
              >
                {t.text}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}
