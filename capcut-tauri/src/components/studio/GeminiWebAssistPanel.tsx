import React, { useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  applyPastedChunkWithKhmerGate,
  buildRepairPromptForIds,
  buildWebAssistChunks,
} from "@/lib/webAssist";
import type { KhmerCaption, SeriesGlossary } from "@/lib/types";

interface GeminiWebAssistPanelProps {
  captions: KhmerCaption[];
  glossary: SeriesGlossary;
  onApplyCaptionUpdates: (updates: Record<number, string>, summaryMsg: string) => void;
  onDownloadZeroDriftSrt: () => void;
  onNotify: (msg: string) => void;
}

export const GeminiWebAssistPanel: React.FC<GeminiWebAssistPanelProps> = ({
  captions,
  glossary,
  onApplyCaptionUpdates,
  onDownloadZeroDriftSrt,
  onNotify,
}) => {
  const [chunkSize, setChunkSize] = useState<number>(30);
  const [activeChunkIdx, setActiveChunkIdx] = useState<number>(0);
  const [pastedText, setPastedText] = useState<string>("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [chunkStatus, setChunkStatus] = useState<
    Record<number, { status: "done" | "needs_repair"; failedIds: number[]; tensFixed: number; matched: number }>
  >({});
  const [lastError, setLastError] = useState<string | null>(null);

  const chunks = useMemo(
    () => buildWebAssistChunks(captions, glossary, chunkSize),
    [captions, glossary, chunkSize]
  );

  const safeIdx = Math.min(activeChunkIdx, Math.max(0, chunks.length - 1));
  const currentChunk = chunks[safeIdx];

  const doneCount = chunks.filter((c) => chunkStatus[c.index]?.status === "done").length;
  const pct = chunks.length ? Math.round((doneCount / chunks.length) * 100) : 0;

  const allFailedIds = useMemo(() => {
    const ids = new Set<number>();
    Object.values(chunkStatus).forEach((st) => st.failedIds.forEach((id) => ids.add(id)));
    return Array.from(ids).sort((a, b) => a - b);
  }, [chunkStatus]);

  const copyText = async (text: string, tag: string, toastMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(tag);
      onNotify(toastMsg);
      setTimeout(() => setCopiedKey((cur) => (cur === tag ? null : cur)), 1800);
    } catch {
      onNotify("Copy failed — select and press Ctrl+C manually");
    }
  };

  const handleApplyPaste = () => {
    if (!currentChunk || !pastedText.trim()) {
      setLastError("សូម Paste ចម្លើយ JSON ពី Gemini Web មុនចុច Apply!");
      return;
    }
    setLastError(null);
    try {
      const res = applyPastedChunkWithKhmerGate(currentChunk, pastedText);
      const status: "done" | "needs_repair" = res.failedIds.length === 0 ? "done" : "needs_repair";
      setChunkStatus((prev) => ({
        ...prev,
        [currentChunk.index]: {
          status,
          failedIds: res.failedIds,
          tensFixed: res.tensAutoFixes,
          matched: res.matched,
        },
      }));
      const msg =
        status === "done"
          ? `Chunk ${currentChunk.index + 1} PASS (${res.matched}/${res.expected} lines · Auto-Fixed tens: ${res.tensAutoFixes})`
          : `Chunk ${currentChunk.index + 1}: ${res.failedIds.length} line(s) need Repair (${res.failedIds.join(", ")})`;
      onApplyCaptionUpdates(res.updates, msg);
      setPastedText("");

      // Auto-advance to the next unfinished chunk for fast workflow
      if (status === "done" && safeIdx + 1 < chunks.length) {
        setActiveChunkIdx(safeIdx + 1);
      }
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    }
  };

  const loadSampleGeminiReply = () => {
    if (!currentChunk) return;
    const sampleItems = currentChunk.ids.map((id) => {
      const cap = captions.find((c) => c.id === id);
      return { id, text: cap?.text || "ថៅកែ កិច្ចសន្យានេះតម្លៃបីសិបលាន!" };
    });
    const simulatedReply = `<thought>Checking series_glossary.json and keeping natural spoken Khmer...</thought>\n\`\`\`json\n${JSON.stringify(sampleItems, null, 2)}\n\`\`\``;
    setPastedText(simulatedReply);
    setLastError(null);
  };

  const handleCopyRepairPrompt = () => {
    const prompt = buildRepairPromptForIds(captions, allFailedIds, glossary, 2);
    if (!prompt) return;
    copyText(prompt, "repair", `Copied Repair Prompt for ${Math.min(10, allFailedIds.length)} failed line(s)`);
  };

  return (
    <div className="nle-well space-y-3 rounded-xl border border-emerald-500/30 p-3.5">
      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="emerald">0 API KEY · 0 GMAIL LOCK</Badge>
          <span className="text-xs font-bold text-foreground">
            Gemini Web 1-Click Copy/Paste Assist
          </span>
          <span className="font-mono text-[10.5px] tabular-nums text-muted-foreground">
            {doneCount}/{chunks.length} chunks done · {captions.length} lines
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span>Chunk:</span>
            <select
              aria-label="Lines per chunk"
              value={chunkSize}
              onChange={(e) => {
                setChunkSize(Number(e.target.value));
                setActiveChunkIdx(0);
              }}
              className="h-6 rounded border border-border bg-capcut-bg1 px-1.5 font-mono text-[11px] tabular-nums text-foreground"
            >
              <option value={25}>25 ឃ្លា</option>
              <option value={30}>30 ឃ្លា</option>
              <option value={40}>40 ឃ្លា</option>
            </select>
          </label>
          <Button variant="secondary" size="xs" onClick={onDownloadZeroDriftSrt}>
            <Download className="h-3 w-3" /> Export Zero-Drift .km.srt
          </Button>
        </div>
      </div>

      <Progress value={pct} />

      {/* Chunk Selector Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {chunks.map((ch) => {
          const st = chunkStatus[ch.index];
          const isCur = ch.index === safeIdx;
          const rangeLbl = ch.ids.length ? `#${ch.ids[0]}–${ch.ids[ch.ids.length - 1]}` : "Empty";
          return (
            <button
              key={ch.index}
              type="button"
              onClick={() => {
                setActiveChunkIdx(ch.index);
                setLastError(null);
              }}
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold tabular-nums transition-colors duration-150 active:scale-[0.97] cursor-pointer ${
                isCur
                  ? "border-capcut-cyan bg-capcut-cyan/15 text-capcut-cyan"
                  : st?.status === "done"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : st?.status === "needs_repair"
                  ? "border-amber-500/50 bg-amber-500/10 text-amber-300"
                  : "border-border bg-capcut-bg2 text-muted-foreground hover:border-white/20"
              }`}
            >
              <span>Chunk {ch.index + 1}</span>
              <span className="font-mono text-[10px] opacity-80">{rangeLbl}</span>
              {st?.status === "done" && <CheckCircle2 className="h-3 w-3 text-emerald-400" />}
            </button>
          );
        })}
      </div>

      {/* 2-Step Copy Prompt <-> Paste Reply Workspace */}
      {currentChunk && (
        <div className="grid gap-3 lg:grid-cols-2">
          {/* STEP 1: Copy Glossary-Injected Prompt -> Open gemini.google.com */}
          <div className="nle-card flex flex-col gap-2 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-capcut-cyan">
                1. Copy Prompt (Chunk {currentChunk.index + 1} + Glossary)
              </span>
              <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                {currentChunk.ids.length} lines · Timecode Locked
              </span>
            </div>

            <pre className="nle-well max-h-44 flex-1 overflow-y-auto rounded-md border border-border p-2 font-mono text-[10px] leading-relaxed text-slate-300 whitespace-pre-wrap">
              {currentChunk.prompt}
            </pre>

            <div className="flex flex-wrap gap-1.5">
              <Button
                variant="default"
                size="sm"
                className="flex-1"
                onClick={() =>
                  copyText(
                    currentChunk.prompt,
                    `chunk_${currentChunk.index}`,
                    `Copied Chunk ${currentChunk.index + 1} Prompt! Paste into gemini.google.com`
                  )
                }
              >
                {copiedKey === `chunk_${currentChunk.index}` ? (
                  <>
                    <Check className="h-3.5 w-3.5" /> Copied Prompt
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" /> Copy Chunk Prompt
                  </>
                )}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => window.open("https://gemini.google.com/app", "_blank", "noopener,noreferrer")}
              >
                <ExternalLink className="h-3.5 w-3.5" /> Open Gemini Web
              </Button>
            </div>
          </div>

          {/* STEP 2: Paste Reply -> Strip <thought> + 4-Layer Khmer Gate + Zero-Drift Rebuild */}
          <div className="nle-card flex flex-col gap-2 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-emerald-300">
                2. Paste ចម្លើយពី Gemini Web → 4-Layer Khmer Gate
              </span>
              <div className="flex gap-1">
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={async () => {
                    try {
                      const clip = await navigator.clipboard.readText();
                      if (clip) setPastedText(clip);
                    } catch {
                      onNotify("Press Ctrl+V inside the box to paste");
                    }
                  }}
                >
                  <ClipboardPaste className="h-3 w-3" /> Paste
                </Button>
                <Button variant="ghost" size="xs" onClick={loadSampleGeminiReply}>
                  <Sparkles className="h-3 w-3" /> Sample
                </Button>
              </div>
            </div>

            <textarea
              rows={7}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder='Paste ចម្លើយទាំងអស់ពី Gemini Web ទីនេះ (ទោះមាន <thought> ឬ ```json ក៏កម្មវិធីសម្អាតស្វ័យប្រវត្តិ)...'
              className="nle-well flex-1 rounded-md border border-border p-2 font-mono text-[10.5px] text-slate-100 placeholder:text-muted-foreground outline-none focus:border-capcut-cyan"
            />

            {lastError && (
              <div className="rounded-md border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[10.5px] text-red-200">
                {lastError}
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              <Button variant="emerald" size="sm" className="flex-1" onClick={handleApplyPaste}>
                <ShieldCheck className="h-3.5 w-3.5" /> Apply + 4-Layer Khmer Gate
              </Button>
              {allFailedIds.length > 0 && (
                <Button variant="outline" size="sm" onClick={handleCopyRepairPrompt}>
                  <Wrench className="h-3.5 w-3.5" /> Copy Repair ({allFailedIds.length})
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
        <span>
          សុវត្ថិភាព 100%៖ អ្នកប្រើ Gemini Web ដោយដៃក្នុង Browser ធម្មតា (គ្មាន Bot/Scraper) → Gmail មិនជាប់ Lock · Timecode ត្រូវបានចាក់សោ (Zero Drift) ស្វ័យប្រវត្តិ។
        </span>
      </div>
    </div>
  );
};
