import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Command, Search } from "lucide-react";
import { EASE_OUT_EXPO } from "@/lib/motion";

export interface CommandAction {
  id: string;
  label: string;
  group: string;
  shortcut?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  actions: CommandAction[];
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, onOpenChange, actions }) => {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((a) => `${a.label} ${a.group}`.toLowerCase().includes(q));
  }, [actions, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      onOpenChange(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === "Enter" && filtered[activeIdx]) {
      e.preventDefault();
      filtered[activeIdx].run();
      onOpenChange(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Quick Studio Command Palette"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14, ease: EASE_OUT_EXPO }}
          onClick={() => onOpenChange(false)}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-[12vh] backdrop-blur-[4px]"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -4 }}
            transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleKeyDown}
            className="nle-surface w-full max-w-lg overflow-hidden rounded-xl border border-white/10 shadow-2xl"
          >
            <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-2.5">
              <Search className="h-4 w-4 text-muted-foreground" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type a command (Paraformer, OCR, Karaoke, Blur, Flip, Border, Sponsor, Ads)..."
                className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <kbd className="rounded border border-border bg-capcut-bg0 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                ESC
              </kbd>
            </div>

            <div className="max-h-72 overflow-y-auto p-1.5">
              {filtered.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-muted-foreground">No matching studio action.</div>
              ) : (
                filtered.map((act, idx) => (
                  <button
                    key={act.id}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => {
                      act.run();
                      onOpenChange(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors duration-100 cursor-pointer ${
                      idx === activeIdx
                        ? "bg-capcut-cyan/15 text-capcut-cyan"
                        : "text-slate-200 hover:bg-white/[0.04]"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Command className="h-3 w-3 opacity-60" />
                      <span className="font-medium">{act.label}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="text-[10px] text-muted-foreground">{act.group}</span>
                      {act.shortcut && (
                        <kbd className="rounded border border-border bg-capcut-bg0 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300">
                          {act.shortcut}
                        </kbd>
                      )}
                    </span>
                  </button>
                ))
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
