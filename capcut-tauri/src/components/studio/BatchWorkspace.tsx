import React, { useState } from "react";
import { motion } from "framer-motion";
import { FolderKanban, FolderPlus, Play, Square, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import type { BatchFolder, SubtitlePreset } from "@/lib/types";

interface BatchWorkspaceProps {
  batchFolders: BatchFolder[];
  batchRunning: boolean;
  batchSkipDone: boolean;
  batchRecursive: boolean;
  asrMode: string;
  ttsVoice: string;
  subtitlePreset: SubtitlePreset;
  burnSubtitles: boolean;
  onBatchSkipDoneChange: (v: boolean) => void;
  onBatchRecursiveChange: (v: boolean) => void;
  onAsrModeChange: (v: string) => void;
  onTtsVoiceChange: (v: string) => void;
  onSubtitlePresetChange: (v: SubtitlePreset) => void;
  onBurnSubtitlesChange: (v: boolean) => void;
  onPickBatchFolders: () => void;
  onAddBatchPath: (path: string) => void;
  onRemoveBatchFolder: (idx: number) => void;
  onStartBatch: () => void;
  onStopBatch: () => void;
}

export const BatchWorkspace: React.FC<BatchWorkspaceProps> = (props) => {
  const [manualPath, setManualPath] = useState("");
  const allEps = props.batchFolders.flatMap((f) => f.episodes);
  const finished = allEps.filter((e) => ["done", "skipped", "failed"].includes(e.status)).length;
  const pct = allEps.length ? Math.round((finished / allEps.length) * 100) : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-capcut-bg0 p-4">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-capcut-bg1 p-4"
        >
          <div>
            <div className="flex items-center gap-2 font-mono text-[11px] text-capcut-cyan">
              <FolderKanban className="h-3.5 w-3.5" /> // 1-CLICK SINGLE &amp; MULTI-FOLDER AUTO-DUB QUEUE
            </div>
            <h1 className="text-lg font-extrabold">
              ធ្វើម្តង ១ Folder ឬ ច្រើន Folders ព្រមគ្នា <span className="text-emerald-400">(RESUME ✓)</span>
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={props.onPickBatchFolders}>
              <FolderPlus className="h-3.5 w-3.5" /> + Add Folder(s)
            </Button>
            <Button
              variant="emerald"
              size="sm"
              disabled={props.batchRunning || !props.batchFolders.length}
              onClick={props.onStartBatch}
              className="px-4"
            >
              <Play className="h-3.5 w-3.5" /> 🚀 1-Click Start Batch
            </Button>
            <Button variant="destructive" size="sm" disabled={!props.batchRunning} onClick={props.onStopBatch}>
              <Square className="h-3.5 w-3.5" /> Stop
            </Button>
          </div>
        </motion.div>

        {/* Controls + Folders Grid */}
        <div className="grid gap-4 lg:grid-cols-[1fr_1.35fr]">
          <div className="space-y-3 rounded-xl border border-border bg-capcut-bg1 p-4">
            <div className="text-xs font-bold">Drama Folders ({props.batchFolders.length})</div>
            <div className="flex gap-1.5">
              <Input
                value={manualPath}
                onChange={(e) => setManualPath(e.target.value)}
                placeholder="/path/to/Drama_Series_Folder ..."
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  if (!manualPath.trim()) return;
                  props.onAddBatchPath(manualPath.trim());
                  setManualPath("");
                }}
              >
                Add Path
              </Button>
            </div>

            <div className="space-y-2">
              {props.batchFolders.map((f, idx) => (
                <div key={f.folder} className="flex items-center justify-between rounded-lg border border-border bg-capcut-bg2 px-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold">📁 {f.name}</div>
                    <div className="text-[10.5px] text-muted-foreground">
                      {f.episodes.length} ep(s) · {f.hasCustomGlossary ? "✓ Custom series_glossary.json" : "Default Glossary"}
                    </div>
                  </div>
                  <button onClick={() => props.onRemoveBatchFolder(idx)} className="text-red-400 hover:text-red-300">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="space-y-2.5 rounded-lg border border-border bg-capcut-bg0 p-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-muted-foreground">ASR Mode</span>
                  <select
                    value={props.asrMode}
                    onChange={(e) => props.onAsrModeChange(e.target.value)}
                    className="h-7 w-full rounded border border-border bg-capcut-bg2 px-2 text-xs"
                  >
                    <option value="auto">Smart Auto</option>
                    <option value="local">Local SenseVoice</option>
                    <option value="cloud">Groq Cloud</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-muted-foreground">Khmer Voice</span>
                  <select
                    value={props.ttsVoice}
                    onChange={(e) => props.onTtsVoiceChange(e.target.value)}
                    className="h-7 w-full rounded border border-border bg-capcut-bg2 px-2 text-xs"
                  >
                    <option value="edge:km-KH-PisethNeural">Piseth (ប្រុស)</option>
                    <option value="edge:km-KH-SreymomNeural">Sreymom (ស្រី)</option>
                    <option value="gemini:Puck">Gemini Puck</option>
                  </select>
                </label>
              </div>

              <div className="flex items-center justify-between">
                <span>Burn-In Khmer ASS Subtitles ({props.subtitlePreset})</span>
                <Switch checked={props.burnSubtitles} onCheckedChange={props.onBurnSubtitlesChange} />
              </div>
              <div className="flex items-center justify-between">
                <span>Auto-Skip ភាគរួចហើយ (RESUME ✓)</span>
                <Switch checked={props.batchSkipDone} onCheckedChange={props.onBatchSkipDoneChange} />
              </div>
              <div className="flex items-center justify-between">
                <span>Scan Subfolders (Recursive)</span>
                <Switch checked={props.batchRecursive} onCheckedChange={props.onBatchRecursiveChange} />
              </div>
            </div>
          </div>

          {/* Live Episode Queue Table */}
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-capcut-bg1 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">
                Episode Queue · {finished} / {allEps.length} Completed
              </span>
              <Badge variant="default">{pct}%</Badge>
            </div>
            <Progress value={pct} />

            <div className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
              {allEps.map((ep, idx) => (
                <div key={`${ep.folder}-${ep.filename}-${idx}`} className="flex items-center justify-between rounded-lg border border-border bg-capcut-bg0 px-3 py-2 text-xs">
                  <div className="truncate">
                    <span className="mr-2 font-mono text-muted-foreground">#{idx + 1}</span>
                    <span className="font-semibold text-slate-300">{ep.folder}/</span>
                    <span className="font-bold text-foreground">{ep.filename}</span>
                  </div>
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
          </div>
        </div>
      </div>
    </div>
  );
};
