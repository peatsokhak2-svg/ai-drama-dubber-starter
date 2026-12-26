import React from "react";
import { Lock, RotateCcw, Sparkles, Volume2 } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { secondsToSrtTC, validateKhmerLine } from "@/lib/khmerGate";
import type { DuckingConfig, InspectorTabKey, KhmerCaption, VideoClip } from "@/lib/types";

interface InspectorPanelProps {
  activeTab: InspectorTabKey;
  onTabChange: (t: InspectorTabKey) => void;
  selectedClip?: VideoClip;
  onUpdateClip: (patch: Partial<VideoClip>) => void;
  selectedCaption?: KhmerCaption;
  onUpdateCaptionText: (text: string) => void;
  onAutoFixTens: () => void;
  onRegenVoice: () => void;
  fontSize: number;
  marginV: number;
  onFontSizeChange: (v: number) => void;
  onMarginVChange: (v: number) => void;
  voVolume: number;
  bgVolume: number;
  ducking: DuckingConfig;
  onVoVolumeChange: (v: number) => void;
  onBgVolumeChange: (v: number) => void;
  onDuckingChange: (patch: Partial<DuckingConfig>) => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  activeTab,
  onTabChange,
  selectedClip,
  onUpdateClip,
  selectedCaption,
  onUpdateCaptionText,
  onAutoFixTens,
  onRegenVoice,
  fontSize,
  marginV,
  onFontSizeChange,
  onMarginVChange,
  voVolume,
  bgVolume,
  ducking,
  onVoVolumeChange,
  onBgVolumeChange,
  onDuckingChange,
}) => {
  const gate = selectedCaption ? validateKhmerLine(selectedCaption.text) : null;

  return (
    <aside className="flex min-h-0 flex-col border-l border-border bg-capcut-bg1">
      <Tabs value={activeTab} onValueChange={(v) => onTabChange(v as InspectorTabKey)} className="flex min-h-0 flex-1 flex-col">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="video">Video</TabsTrigger>
          <TabsTrigger value="audio">Audio</TabsTrigger>
          <TabsTrigger value="captions">Captions</TabsTrigger>
          <TabsTrigger value="adjust">Adjust</TabsTrigger>
        </TabsList>

        <div className="flex-1 overflow-y-auto p-3">
          {/* VIDEO TAB */}
          <TabsContent value="video" className="space-y-3">
            {selectedClip ? (
              <>
                <div className="space-y-3 rounded-lg border border-border bg-capcut-bg2 p-3">
                  <div className="text-xs font-bold text-slate-200">Transform &amp; Crop (setsar=1)</div>
                  <SliderField label="Scale" value={selectedClip.scale} min={50} max={200} suffix="%" onChange={(v) => onUpdateClip({ scale: v })} />
                  <SliderField label="Position X" value={selectedClip.posX} min={-250} max={250} onChange={(v) => onUpdateClip({ posX: v })} />
                  <SliderField label="Position Y" value={selectedClip.posY} min={-250} max={250} onChange={(v) => onUpdateClip({ posY: v })} />
                  <SliderField label="Rotation" value={selectedClip.rotate} min={-180} max={180} suffix="°" onChange={(v) => onUpdateClip({ rotate: v })} />
                  <SliderField label="Opacity" value={selectedClip.opacity} min={0} max={100} suffix="%" onChange={(v) => onUpdateClip({ opacity: v })} />
                </div>

                <div className="space-y-3 rounded-lg border border-border bg-capcut-bg2 p-3">
                  <div className="text-xs font-bold text-slate-200">Speed</div>
                  <SliderField
                    label="Clip Speed"
                    value={Math.round(selectedClip.speed * 100)}
                    min={50}
                    max={200}
                    step={5}
                    display={`${selectedClip.speed.toFixed(2)}x`}
                    onChange={(v) => onUpdateClip({ speed: v / 100 })}
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    onClick={() => onUpdateClip({ scale: 100, posX: 0, posY: 0, rotate: 0, opacity: 100, speed: 1 })}
                  >
                    <RotateCcw className="h-3 w-3" /> Reset Video Transform
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Select a video clip on V1 to inspect properties.</p>
            )}
          </TabsContent>

          {/* AUDIO & SIDECHAIN DUCKING TAB */}
          <TabsContent value="audio" className="space-y-3">
            <div className="space-y-3 rounded-lg border border-border bg-capcut-bg2 p-3">
              <div className="text-xs font-bold text-slate-200">Dual-Track Mixer</div>
              <SliderField label="Khmer VO" value={Math.round(voVolume * 100)} min={0} max={200} suffix="%" onChange={(v) => onVoVolumeChange(v / 100)} />
              <SliderField label="BG Audio" value={Math.round(bgVolume * 100)} min={0} max={100} suffix="%" onChange={(v) => onBgVolumeChange(v / 100)} />
            </div>

            <div className="space-y-3 rounded-lg border border-border bg-capcut-bg2 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-200">Sidechain Ducking</span>
                <Switch checked={ducking.enabled} onCheckedChange={(c) => onDuckingChange({ enabled: c })} />
              </div>
              <SliderField
                label="Threshold"
                value={Math.round(ducking.threshold * 100)}
                min={1}
                max={20}
                display={ducking.threshold.toFixed(2)}
                onChange={(v) => onDuckingChange({ threshold: v / 100 })}
              />
              <SliderField label="Ratio" value={ducking.ratio} min={2} max={20} suffix=":1" onChange={(v) => onDuckingChange({ ratio: v })} />
              <SliderField label="Attack" value={ducking.attack} min={5} max={100} step={5} suffix="ms" onChange={(v) => onDuckingChange({ attack: v })} />
              <SliderField label="Release" value={ducking.release} min={50} max={600} step={25} suffix="ms" onChange={(v) => onDuckingChange({ release: v })} />
            </div>
          </TabsContent>

          {/* KHMER CAPTIONS & 4-LAYER GATE TAB */}
          <TabsContent value="captions" className="space-y-3">
            {selectedCaption && gate ? (
              <div className="space-y-2.5 rounded-lg border border-border bg-capcut-bg2 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-200">Zero-Drift Caption</span>
                  <Badge variant={gate.valid && !gate.fixesApplied.length ? "emerald" : gate.valid ? "amber" : "destructive"}>
                    {gate.valid && !gate.fixesApplied.length ? "✓ PASS" : gate.valid ? "⚠ TENS CALQUE" : "✗ FAILED"}
                  </Badge>
                </div>

                <div className="flex items-center gap-1.5 rounded bg-capcut-bg0 px-2 py-1 font-mono text-[10.5px] text-capcut-cyan">
                  <Lock className="h-3 w-3 shrink-0" />
                  #{selectedCaption.id} · {secondsToSrtTC(selectedCaption.start)} → {secondsToSrtTC(selectedCaption.end)}
                </div>

                <textarea
                  rows={3}
                  value={selectedCaption.text}
                  onChange={(e) => onUpdateCaptionText(e.target.value)}
                  className="w-full rounded-md border border-border bg-capcut-bg0 p-2 text-xs text-foreground outline-none focus:border-capcut-cyan"
                />

                <div className="grid grid-cols-2 gap-1.5">
                  <Button variant="emerald" size="xs" onClick={onAutoFixTens}>
                    <Sparkles className="h-3 w-3" /> Fix Tens
                  </Button>
                  <Button variant="secondary" size="xs" onClick={onRegenVoice}>
                    <Volume2 className="h-3 w-3" /> Regen VO
                  </Button>
                </div>

                <p className="text-[10.5px] text-muted-foreground">
                  {gate.valid && !gate.fixesApplied.length
                    ? "Layer 1–4 OK · Khmer Unicode · No Thai · No CJK"
                    : gate.valid
                    ? `Auto-Fix ready: ${gate.fixesApplied.join(", ")}`
                    : gate.errors.join(" · ")}
                </p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Click a Khmer caption block on Track T to edit.</p>
            )}

            <div className="space-y-3 rounded-lg border border-border bg-capcut-bg2 p-3">
              <div className="text-xs font-bold text-slate-200">Khmer ASS Burn-In Style</div>
              <SliderField label="Font Size" value={fontSize} min={28} max={84} suffix="px" onChange={onFontSizeChange} />
              <SliderField label="MarginV" value={marginV} min={40} max={420} suffix="px" onChange={onMarginVChange} />
            </div>
          </TabsContent>

          {/* COLOR ADJUSTMENT TAB */}
          <TabsContent value="adjust" className="space-y-3">
            {selectedClip && (
              <div className="space-y-3 rounded-lg border border-border bg-capcut-bg2 p-3">
                <div className="text-xs font-bold text-slate-200">Color Grading (FFmpeg eq)</div>
                <SliderField
                  label="Brightness"
                  value={Math.round(selectedClip.brightness * 100)}
                  min={-40}
                  max={40}
                  display={selectedClip.brightness.toFixed(2)}
                  onChange={(v) => onUpdateClip({ brightness: v / 100 })}
                />
                <SliderField
                  label="Contrast"
                  value={Math.round(selectedClip.contrast * 100)}
                  min={50}
                  max={180}
                  display={selectedClip.contrast.toFixed(2)}
                  onChange={(v) => onUpdateClip({ contrast: v / 100 })}
                />
                <SliderField
                  label="Saturation"
                  value={Math.round(selectedClip.saturation * 100)}
                  min={0}
                  max={200}
                  display={selectedClip.saturation.toFixed(2)}
                  onChange={(v) => onUpdateClip({ saturation: v / 100 })}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={() => onUpdateClip({ brightness: 0, contrast: 1, saturation: 1, filterPreset: "none" })}
                >
                  <RotateCcw className="h-3 w-3" /> Reset Color
                </Button>
              </div>
            )}
          </TabsContent>
        </div>
      </Tabs>
    </aside>
  );
};

interface SliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  display?: string;
  onChange: (val: number) => void;
}

const SliderField: React.FC<SliderFieldProps> = ({ label, value, min, max, step = 1, suffix = "", display, onChange }) => (
  <div className="grid grid-cols-[72px_1fr_44px] items-center gap-2 text-[11px]">
    <span className="text-muted-foreground">{label}</span>
    <Slider value={[value]} min={min} max={max} step={step} onValueChange={([v]) => onChange(v)} />
    <span className="text-right font-mono text-[10.5px] text-foreground">{display ?? `${value}${suffix}`}</span>
  </div>
);
