import React, { useEffect, useState } from "react";
import { Copy, Download, Rocket } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import type {
  AdBreakItem,
  AspectRatio,
  BlurConfig,
  DuckingConfig,
  LogoConfig,
  SponsorConfig,
  SubtitlePreset,
  VideoBorderConfig,
} from "@/lib/types";

interface ExportDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  projectName: string;
  aspectRatio: AspectRatio;
  subtitlePreset: SubtitlePreset;
  showSubtitles: boolean;
  bgVolume: number;
  voVolume: number;
  ducking: DuckingConfig;
  firstClipSrc: string;
  voWavPath: string;
  flipH: boolean;
  videoBorder: VideoBorderConfig;
  blurConfig: BlurConfig;
  logoConfig: LogoConfig;
  sponsorConfig: SponsorConfig;
  adBreaks: AdBreakItem[];
  onConfirmExport: (opts: { encoder: string; bitrate: string; subPreset: SubtitlePreset | "off" }) => void;
  onDownloadProjectJson: () => void;
  onCopyCmd: (cmd: string) => void;
}

export const ExportDialog: React.FC<ExportDialogProps> = ({
  open,
  onOpenChange,
  projectName,
  aspectRatio,
  subtitlePreset,
  showSubtitles,
  bgVolume,
  voVolume,
  ducking,
  firstClipSrc,
  voWavPath,
  flipH,
  videoBorder,
  blurConfig,
  logoConfig,
  sponsorConfig,
  adBreaks,
  onConfirmExport,
  onDownloadProjectJson,
  onCopyCmd,
}) => {
  const [encoder, setEncoder] = useState("");
  const [bitrate, setBitrate] = useState("8000k");
  const [subPreset, setSubPreset] = useState<SubtitlePreset | "off">(showSubtitles ? subtitlePreset : "off");

  useEffect(() => {
    setSubPreset(showSubtitles ? subtitlePreset : "off");
  }, [showSubtitles, subtitlePreset]);

  const dims = { "9:16": "1080:1920", "16:9": "1920:1080", "1:1": "1080:1080", "4:5": "1080:1350" }[aspectRatio];
  const enc = encoder || "h264_nvenc";

  const fxNotes: string[] = [];
  if (flipH) fxNotes.push("hflip");
  if (videoBorder.preset !== "none") fxNotes.push(`video_border=${videoBorder.preset}`);
  if (blurConfig.enabled) fxNotes.push(`blur=${blurConfig.style}`);
  if (logoConfig.enabled) fxNotes.push(`logo=${logoConfig.style}`);
  if (sponsorConfig.enabled) fxNotes.push(`sponsor=${sponsorConfig.style}`);
  if (adBreaks.length > 0) fxNotes.push(`ads_breaks=${adBreaks.length}`);

  const flipOp = flipH ? "hflip," : "";
  const borderOp =
    videoBorder.preset !== "none"
      ? `[0:v]${flipOp}split=2[bg][fg];[bg]scale=${dims}:force_original_aspect_ratio=increase,crop=${dims},gblur=sigma=${videoBorder.blurSigma}[bgo];[fg]scale=iw*${videoBorder.fgScale.toFixed(2)}:-2[fgo];[bgo][fgo]overlay=(W-w)/2:(H-h)/2`
      : `[0:v]${flipOp}scale=${dims}:force_original_aspect_ratio=increase,crop=${dims},setsar=1`;
  const sponsorFilter = sponsorConfig.enabled ? `,ass='build/${projectName}.sponsor.ass'` : "";
  const subFilter = subPreset !== "off" ? `,ass='build/${projectName}.${subPreset}.ass'` : "";
  const adsLine =
    adBreaks.length > 0
      ? `\n# + Ads Breaks Splicer (${adBreaks.map((a) => `${a.label}@${a.insertAtSec}s`).join(", ")})`
      : "";

  const ffmpegCmd = [
    `ffmpeg -y -i "${firstClipSrc}" -i "${voWavPath}"`,
    `  -filter_complex "${borderOp}${sponsorFilter}${subFilter}[vout];`,
    `  [0:a]volume=${bgVolume.toFixed(2)}[bg_base];[1:a]volume=${voVolume.toFixed(2)},asplit=2[vo_sc][vo_mix];`,
    `  [bg_base][vo_sc]sidechaincompress=threshold=${ducking.threshold}:ratio=${ducking.ratio}:attack=${ducking.attack}:release=${ducking.release}[bg_ducked];`,
    `  [bg_ducked][vo_mix]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]"`,
    `  -map "[vout]" -map "[aout]" -c:v ${enc} -b:v ${bitrate} -pix_fmt yuv420p`,
    `  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:a aac -b:a 192k -movflags +faststart "build/${projectName}.mp4"${adsLine}`,
  ].join(" \\\n");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Export Video · AI Drama × CapCut Studio</DialogTitle>
        </DialogHeader>

        {fxNotes.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1">
            {fxNotes.map((tag) => (
              <Badge key={tag} variant="default" className="font-mono text-[10px]">
                {tag}
              </Badge>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-[11px] text-muted-foreground">Title</span>
            <Input value={projectName} readOnly />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-muted-foreground">Hardware Encoder Probe</span>
            <select
              value={encoder}
              onChange={(e) => setEncoder(e.target.value)}
              className="h-7 w-full rounded-md border border-border bg-capcut-bg0 px-2 text-xs text-foreground"
            >
              <option value="">Auto (NVENC → QSV → AMF → libx264)</option>
              <option value="h264_nvenc">NVIDIA NVENC</option>
              <option value="h264_qsv">Intel QSV</option>
              <option value="h264_amf">AMD AMF</option>
              <option value="libx264">CPU libx264 (bt709)</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-muted-foreground">Bitrate &amp; Audio</span>
            <select
              value={bitrate}
              onChange={(e) => setBitrate(e.target.value)}
              className="h-7 w-full rounded-md border border-border bg-capcut-bg0 px-2 text-xs text-foreground"
            >
              <option value="8000k">8000k High · bt709 · AAC 192k +faststart</option>
              <option value="12000k">12000k Ultra · bt709 · AAC 192k</option>
              <option value="5000k">5000k Standard · bt709</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-muted-foreground">Khmer Karaoke / ASS Burn-In</span>
            <select
              value={subPreset}
              onChange={(e) => setSubPreset(e.target.value as SubtitlePreset | "off")}
              className="h-7 w-full rounded-md border border-border bg-capcut-bg0 px-2 text-xs text-foreground"
            >
              <option value="karaoke_gold_pop">Karaoke Gold Pop (Word-Sync)</option>
              <option value="karaoke_cyan_box">Karaoke Cyan Box (Word-Sync)</option>
              <option value="karaoke_emerald_glow">Karaoke Emerald Glow</option>
              <option value="karaoke_fire_red">Karaoke Fire Drama</option>
              <option value="hormozi_viral">Viral Pop Green</option>
              <option value="royal_purple">Royal Violet</option>
              <option value="m4u_drama">M4U Classic White</option>
              <option value="neon_amber">Neon Amber</option>
              <option value="tiktok_box">TikTok Box</option>
              <option value="cinema_clean">Cinema Clean</option>
              <option value="off">Off (No Burn-In)</option>
            </select>
          </label>
        </div>

        <div className="mt-3">
          <div className="mb-1 text-[11px] font-bold text-muted-foreground">Compiled FFmpeg Command</div>
          <pre className="nle-well max-h-36 overflow-auto rounded-lg border border-border p-2.5 font-mono text-[10.5px] text-emerald-300 whitespace-pre-wrap break-all">
            {ffmpegCmd}
          </pre>
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={() => onCopyCmd(ffmpegCmd)}>
            <Copy className="h-3.5 w-3.5" /> Copy FFmpeg
          </Button>
          <Button variant="secondary" size="sm" onClick={onDownloadProjectJson}>
            <Download className="h-3.5 w-3.5" /> .drama.json
          </Button>
          <Button variant="default" size="sm" onClick={() => onConfirmExport({ encoder, bitrate, subPreset })}>
            <Rocket className="h-3.5 w-3.5" /> Export .MP4
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
