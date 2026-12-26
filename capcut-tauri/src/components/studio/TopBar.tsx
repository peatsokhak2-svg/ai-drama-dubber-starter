import React from "react";
import { motion } from "framer-motion";
import { Download, FolderUp, Save, Sparkles, Upload, FolderKanban, BookOpen, Clapperboard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import type { LeftTabKey } from "@/lib/types";

interface TopBarProps {
  projectName: string;
  onProjectNameChange: (name: string) => void;
  activeTab: LeftTabKey;
  onSelectTab: (tab: LeftTabKey) => void;
  runtimeLabel: string;
  onImportVideo: () => void;
  onDownloadModels: () => void;
  onSaveProject: () => void;
  onOpenExport: () => void;
}

const MODES: { id: LeftTabKey; label: string; icon: React.ReactNode }[] = [
  { id: "media", label: "Editor", icon: <Clapperboard className="h-3.5 w-3.5" /> },
  { id: "aidrama", label: "AI Drama", icon: <Sparkles className="h-3.5 w-3.5" /> },
  { id: "batch", label: "Batch Folders", icon: <FolderKanban className="h-3.5 w-3.5" /> },
  { id: "glossary", label: "Glossary", icon: <BookOpen className="h-3.5 w-3.5" /> },
];

export const TopBar: React.FC<TopBarProps> = ({
  projectName,
  onProjectNameChange,
  activeTab,
  onSelectTab,
  runtimeLabel,
  onImportVideo,
  onDownloadModels,
  onSaveProject,
  onOpenExport,
}) => {
  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-capcut-bg1 px-3">
      <div className="flex items-center gap-2.5">
        <div className="flex items-center gap-2 font-extrabold tracking-tight text-sm">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-gradient-to-br from-capcut-cyan to-emerald-400 text-[#051015] shadow-[0_0_12px_rgba(0,212,255,0.4)]">
            <span className="text-xs font-black">C</span>
          </div>
          <span>
            CapCut <span className="text-capcut-cyan">×</span> AI Drama
          </span>
        </div>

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
          value={projectName}
          onChange={(e) => onProjectNameChange(e.target.value)}
          className="h-7 w-48 border-transparent bg-transparent text-xs font-semibold hover:bg-capcut-bg2 focus:border-capcut-cyan focus:bg-capcut-bg0"
        />
      </div>

      {/* Animated Framer Motion Workspace Switcher */}
      <div className="flex items-center rounded-lg border border-border bg-capcut-bg0 p-0.5">
        {MODES.map((m) => {
          const isActive = activeTab === m.id;
          return (
            <button
              key={m.id}
              onClick={() => onSelectTab(m.id)}
              className="relative flex items-center gap-1.5 rounded-md px-3 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer"
            >
              {isActive && (
                <motion.span
                  layoutId="topbar-mode-pill"
                  transition={{ type: "spring", stiffness: 380, damping: 32 }}
                  className="absolute inset-0 rounded-md bg-capcut-bg3 border border-border"
                />
              )}
              <span className={`relative z-10 flex items-center gap-1.5 ${isActive ? "text-capcut-cyan" : "text-muted-foreground hover:text-foreground"}`}>
                {m.icon}
                {m.label}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <Badge variant="emerald" className="hidden lg:inline-flex">
          ● {runtimeLabel}
        </Badge>
        <Button variant="default" size="sm" onClick={onOpenExport} className="px-4">
          <FolderUp className="h-3.5 w-3.5" /> Export
        </Button>
      </div>
    </header>
  );
};
