import React from "react";
import { motion } from "framer-motion";
import { Clapperboard, Command, Download, FolderKanban, FolderUp, KeyRound, Save, Sparkles, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { SPRING_SNAPPY } from "@/lib/motion";

export type WorkspaceMode = "aidrama" | "editor" | "batch";

interface TopBarProps {
  projectName: string;
  onProjectNameChange: (name: string) => void;
  workspaceMode: WorkspaceMode;
  onSelectWorkspace: (mode: WorkspaceMode) => void;
  runtimeLabel: string;
  licensed: boolean;
  onImportVideo: () => void;
  onDownloadModels: () => void;
  onSaveProject: () => void;
  onOpenCommandPalette: () => void;
  onOpenLicense: () => void;
  onOpenExport: () => void;
}

const MODES: { id: WorkspaceMode; label: string; icon: React.ReactNode }[] = [
  { id: "aidrama", label: "AI Drama Pro", icon: <Sparkles className="h-3.5 w-3.5" /> },
  { id: "editor", label: "CapCut Editor", icon: <Clapperboard className="h-3.5 w-3.5" /> },
  { id: "batch", label: "Batch Folders", icon: <FolderKanban className="h-3.5 w-3.5" /> },
];

export const TopBar: React.FC<TopBarProps> = ({
  projectName,
  onProjectNameChange,
  workspaceMode,
  onSelectWorkspace,
  runtimeLabel,
  licensed,
  onImportVideo,
  onDownloadModels,
  onSaveProject,
  onOpenCommandPalette,
  onOpenLicense,
  onOpenExport,
}) => {
  return (
    <header className="nle-surface flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border px-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex shrink-0 items-center gap-2 font-bold tracking-[-0.02em] text-sm">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-capcut-cyan/40 bg-capcut-cyan/15 text-capcut-cyan">
            <span className="text-[11px] font-black tracking-tight">AI</span>
          </div>
          <span className="hidden sm:inline text-foreground">
            Drama <span className="text-capcut-cyan">Studio</span>
          </span>
        </div>

        <span className="hidden md:block h-4 w-px bg-border" aria-hidden="true" />

        <div className="hidden md:flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={onImportVideo}>
            <Upload className="h-3.5 w-3.5" /> Import
          </Button>
          <Button variant="ghost" size="sm" onClick={onSaveProject}>
            <Save className="h-3.5 w-3.5" /> Save
          </Button>
          <Button variant="ghost" size="sm" onClick={onDownloadModels}>
            <Download className="h-3.5 w-3.5" /> Models
          </Button>
        </div>

        <Input
          aria-label="Project name"
          value={projectName}
          onChange={(e) => onProjectNameChange(e.target.value)}
          className="h-7 w-40 lg:w-48 border-transparent bg-transparent text-xs font-medium hover:bg-white/[0.04] focus:border-capcut-cyan focus:bg-capcut-bg0"
        />
      </div>

      {/* Tactile Framer Motion Workspace Switcher */}
      <nav aria-label="Workspace switcher" className="nle-well flex items-center rounded-lg border border-border p-0.5">
        {MODES.map((m) => {
          const isActive = workspaceMode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              aria-current={isActive ? "page" : undefined}
              onClick={() => onSelectWorkspace(m.id)}
              className="relative flex items-center gap-1.5 rounded-md px-3 py-1 text-[11.5px] font-semibold transition-colors duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-capcut-cyan cursor-pointer"
            >
              {isActive && (
                <motion.span
                  layoutId="topbar-workspace-pill"
                  transition={SPRING_SNAPPY}
                  className="absolute inset-0 rounded-md border border-white/10 bg-[#1b1f2c] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                />
              )}
              <span
                className={`relative z-10 flex items-center gap-1.5 ${
                  isActive ? "text-capcut-cyan" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {m.icon}
                <span>{m.label}</span>
              </span>
            </button>
          );
        })}
      </nav>

      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          variant="secondary"
          size="sm"
          onClick={onOpenCommandPalette}
          className="hidden lg:inline-flex gap-1.5 text-muted-foreground"
          title="Quick Command Palette (Ctrl+K)"
        >
          <Command className="h-3 w-3" />
          <span className="text-[10.5px]">Actions</span>
          <kbd className="rounded border border-border bg-capcut-bg0 px-1 font-mono text-[9.5px] text-slate-400">⌘K</kbd>
        </Button>

        <Button
          variant={licensed ? "ghost" : "outline"}
          size="sm"
          onClick={onOpenLicense}
          title="Ed25519 Hardware License"
        >
          <KeyRound className={`h-3.5 w-3.5 ${licensed ? "text-emerald-400" : "text-amber-400"}`} />
          <span>{licensed ? "Pro" : "Activate"}</span>
        </Button>

        <Badge variant="emerald" className="hidden xl:inline-flex tabular-nums">
          {runtimeLabel}
        </Badge>

        <Button variant="default" size="sm" onClick={onOpenExport} className="px-3.5">
          <FolderUp className="h-3.5 w-3.5" /> Export
        </Button>
      </div>
    </header>
  );
};
