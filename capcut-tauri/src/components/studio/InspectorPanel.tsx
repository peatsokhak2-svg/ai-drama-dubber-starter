import React from "react";
import { Crop, FlipHorizontal2, FlipVertical2, Frame, Lock, RotateCcw, Sparkles, Volume2 } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { secondsToSrtTC, validateKhmerLine } from "@/lib/khmerGate";
import type {
  DuckingConfig,
  InspectorTabKey,
  KhmerCaption,
  VideoBorderConfig,
  VideoBorderPreset,
  VideoClip,
} from "@/lib/types";

interface InspectorPanelProps {
  activeTab: InspectorTabKey;
  onTabChange: (t: InspectorTabKey) => void;
  selectedClip?: VideoClip;
  onUpdateClip: (patch: Partial<VideoClip>) => void;
  videoBorder: VideoBorderConfig;
  onVideoBorderChange: (patch: Partial<VideoBorderConfig>) => void;
  selectedCaption?: KhmerCaption;
  onUpdateCaptionText: (text: string) => void;
  onAutoFixTens: () => void;
  onRegenVoice: () => void;
  karaokeWordSync: boolean;
  onKaraokeWordSyncChange: (v: boolean) => void;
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

const BORDER_OPTIONS: { id: VideoBorderPreset; label: string }[] = [
  { id: "none", label: "Full-Screen (No Border)" },
  { id: "soft_mirror_blur", label: "Live Video Blur Border" },
  { id: "dark_ambient_glow", label: "Dark Ambient Glow" },
  { id: "double_frame_gold", label: "VIP Gold Video Frame" },
  { id: "cinema_letterbox_video", label: "Cinema Video Border" },
];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  activeTab,
  onTabChange,
  selectedClip,
  onUpdateClip,
  videoBorder,
  onVideoBorderChange,
  selectedCaption,
  onUpdateCaptionText,
  onAutoFixTens,
  onRegenVoice,
  karaokeWordSync,
  onKaraokeWordSyncChange,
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
    <aside className="nle-surface flex min-h-0 flex-col border-l border-border" aria-label="Clip and audio inspector">
      <Tabs value={activeTab} onValueChange={(v) => onTabChange(v as InspectorTabKey)} className="flex min-h-0 flex-1 flex-col">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="video">Video</TabsTrigger>
          <TabsTrigger value="audio">Audio</TabsTrigger>
          <TabsTrigger value="captions">Captions</TabsTrigger>
          <TabsTrigger value="adjust">Adjust</TabsTrigger>
        </TabsList>

        <div className="flex-1 overflow-y-auto p-3">
          {/* VIDEO TAB: Flip H/V + Custom Crop + Video-as-Border Frame + Transform */}
          <TabsContent value="video" className="space-y-3">
            {selectedClip ? (
              <>
                {/* Flip Left/Right & Vertical */}
                <div className="nle-card space-y-2 rounded-lg border border-border p-3">
                  <div className="text-xs font-bold text-slate-200">Mirror &amp; Flip</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button
                      variant={selectedClip.flipH ? "outline" : "secondary"}
                      size="sm"
                      onClick={() => onUpdateClip({ flipH: !selectedClip.flipH })}
                    >
                      <FlipHorizontal2 className="h-3.5 w-3.5" /> Flip L / R
                    </Button>
                    <Button
                      variant={selectedClip.flipV ? "outline" : "secondary"}
                      size="sm"
                      onClick={() => onUpdateClip({ flipV: !selectedClip.flipV })}
                    >
                      <FlipVertical2 className="h-3.5 w-3.5" /> Flip Up / Dn
                    </Button>
                  </div>
                </div>

                {/* Video-as-Border Frame ("ធ្វើគែមវីដេអូផ្ទាល់") */}
                <div className="nle-card space-y-2.5 rounded-lg border border-border p-3">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                      <Frame className="h-3.5 w-3.5 text-capcut-cyan" /> Video-as-Border Frame
                    </span>
                    <Badge variant={videoBorder.preset !== "none" ? "default" : "muted"}>
                      {videoBorder.preset === "none" ? "OFF" : "LIVE"}
                    </Badge>
                  </div>
                  <select
                    aria-label="Video border frame preset"
                    value={videoBorder.preset}
                    onChange={(e) => onVideoBorderChange({ preset: e.target.value as VideoBorderPreset })}
                    className="h-7 w-full rounded border border-border bg-capcut-bg0 px-2 text-[11px]"
                  >
                    {BORDER_OPTIONS.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                  {videoBorder.preset !== "none" && (
                    <>
                      <SliderField
                        label="FG Scale"
                        value={Math.round(videoBorder.fgScale * 100)}
                        min={60}
                        max={95}
                        suffix="%"
                        onChange={(v) => onVideoBorderChange({ fgScale: v / 100 })}
                      />
                      <SliderField
                        label="Border Blur"
                        value={videoBorder.blurSigma}
                        min={8}
                        max={48}
                        onChange={(v) => onVideoBorderChange({ blurSigma: v })}
                      />
                    </>
                  )}
                </div>

                {/* Custom Crop ROI */}
                <div className="nle-card space-y-2.5 rounded-lg border border-border p-3">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                      <Crop className="h-3.5 w-3.5 text-amber-400" /> Custom Crop
                    </span>
                    <Switch
                      checked={Boolean(selectedClip.crop?.enabled)}
                      onCheckedChange={(enabled) =>
                        onUpdateClip({
                          crop: { ...(selectedClip.crop ?? { x: 0, y: 0, w: 1, h: 1 }), enabled },
                        })
                      }
                    />
                  </div>
                  {selectedClip.crop?.enabled && (
                    <>
                      <SliderField
                        label="Crop X"
                        value={Math.round(selectedClip.crop.x * 100)}
                        min={0}
                        max={50}
                        suffix="%"
                        onChange={(v) => onUpdateClip({ crop: { ...selectedClip.crop, x: v / 100 } })}
                      />
                      <SliderField
                        label="Crop Y"
                        value={Math.round(selectedClip.crop.y * 100)}
                        min={0}
                        max={50}
                        suffix="%"
                        onChange={(v) => onUpdateClip({ crop: { ...selectedClip.crop, y: v / 100 } })}
                      />
                      <SliderField
                        label="Crop W"
                        value={Math.round(selectedClip.crop.w * 100)}
                        min={40}
                        max={100}
                        suffix="%"
                        onChange={(v) => onUpdateClip({ crop: { ...selectedClip.crop, w: v / 100 } })}
                      />
                      <SliderField
                        label="Crop H"
                        value={Math.round(selectedClip.crop.h * 100)}
                        min={40}
                        max={100}
                        suffix="%"
                        onChange={(v) => onUpdateClip({ crop: { ...selectedClip.crop, h: v / 100 } })}
                      />
                    </>
                  )}
                </div>

                {/* Transform & Speed */}
                <div className="nle-card space-y-2.5 rounded-lg border border-border p-3">
                  <div className="text-xs font-bold text-slate-200">Transform &amp; Speed</div>
                  <SliderField label="Scale" value={selectedClip.scale} min={50} max={200} suffix="%" onChange={(v) => onUpdateClip({ scale: v })} />
                  <SliderField label="Pos X" value={selectedClip.posX} min={-250} max={250} onChange={(v) => onUpdateClip({ posX: v })} />
                  <SliderField label="Pos Y" value={selectedClip.posY} min={-250} max={250} onChange={(v) => onUpdateClip({ posY: v })} />
                  <SliderField label="Rotate" value={selectedClip.rotate} min={-180} max={180} suffix="°" onChange={(v) => onUpdateClip({ rotate: v })} />
                  <SliderField label="Opacity" value={selectedClip.opacity} min={0} max={100} suffix="%" onChange={(v) => onUpdateClip({ opacity: v })} />
                  <SliderField
                    label="Speed"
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
                    onClick={() =>
                      onUpdateClip({
                        scale: 100,
                        posX: 0,
                        posY: 0,
                        rotate: 0,
                        opacity: 100,
                        speed: 1,
                        flipH: false,
                        flipV: false,
                        crop: { enabled: false, x: 0, y: 0, w: 1, h: 1 },
                      })
                    }
                  >
                    <RotateCcw className="h-3 w-3" /> Reset Transform
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Select a video clip on V1 to inspect properties.</p>
            )}
          </TabsContent>

          {/* AUDIO & SIDECHAIN DUCKING TAB */}
          <TabsContent value="audio" className="space-y-3">
            <div className="nle-card space-y-3 rounded-lg border border-border p-3">
              <div className="text-xs font-bold text-slate-200">Dual-Track Mixer</div>
              <SliderField label="Khmer VO" value={Math.round(voVolume * 100)} min={0} max={200} suffix="%" onChange={(v) => onVoVolumeChange(v / 100)} />
              <SliderField label="BG Audio" value={Math.round(bgVolume * 100)} min={0} max={100} suffix="%" onChange={(v) => onBgVolumeChange(v / 100)} />
            </div>

            <div className="nle-card space-y-3 rounded-lg border border-border p-3">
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

          {/* KHMER CAPTIONS & KARAOKE GATE TAB */}
          <TabsContent value="captions" className="space-y-3">
            {selectedCaption && gate ? (
              <div className="nle-card space-y-2.5 rounded-lg border border-border p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-200">Zero-Drift Caption</span>
                  <Badge variant={gate.valid && !gate.fixesApplied.length ? "emerald" : gate.valid ? "amber" : "destructive"}>
                    {gate.valid && !gate.fixesApplied.length ? "PASS" : gate.valid ? "TENS CALQUE" : "FAILED"}
                  </Badge>
                </div>

                <div className="nle-well flex items-center gap-1.5 rounded px-2 py-1 font-mono text-[10.5px] tabular-nums text-capcut-cyan">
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
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Click a Khmer caption block on Track T to edit.</p>
            )}

            <div className="nle-card space-y-3 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-200">Karaoke Word Sync</span>
                <Switch checked={karaokeWordSync} onCheckedChange={onKaraokeWordSyncChange} />
              </div>
              <SliderField label="Font Size" value={fontSize} min={28} max={84} suffix="px" onChange={onFontSizeChange} />
              <SliderField label="MarginV" value={marginV} min={40} max={420} suffix="px" onChange={onMarginVChange} />
            </div>
          </TabsContent>

          {/* COLOR ADJUSTMENT TAB */}
          <TabsContent value="adjust" className="space-y-3">
            {selectedClip && (
              <div className="nle-card space-y-3 rounded-lg border border-border p-3">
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
  <div className="grid grid-cols-[68px_1fr_44px] items-center gap-2 text-[11px] tabular-nums">
    <span className="text-muted-foreground">{label}</span>
    <Slider value={[value]} min={min} max={max} step={step} onValueChange={([v]) => onChange(v)} />
    <span className="text-right font-mono text-[10.5px] text-foreground">{display ?? `${value}${suffix}`}</span>
  </div>
);
