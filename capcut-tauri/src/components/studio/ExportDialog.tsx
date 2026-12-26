import React, { useState } from "react";
import { Copy, Download, Rocket } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AspectRatio, DuckingConfig, SubtitlePreset } from "@/lib/types";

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
  onConfirmExport,
  onDownloadProjectJson,
  onCopyCmd,
}) => {
  const [encoder, setEncoder] = useState("");
  const [bitrate, setBitrate] = useState("8000k");
  const [subPreset, setSubPreset] = useState<SubtitlePreset | "off">(showSubtitles ? subtitlePreset : "off");

  const dims = { "9:16": "1080:1920", "16:9": "1920:1080", "1:1": "1080:1080", "4:5": "1080:1350" }[aspectRatio];
  const enc = encoder || "h264_nvenc";
  const subFilter = subPreset !== "off" ? `,ass='build/${projectName}.${subPreset}.ass'` : "";
  const ffmpegCmd = [
    `ffmpeg -y -i "${firstClipSrc}" -i "${voWavPath}"`,
    `  -filter_complex "[0:v]scale=${dims}:force_original_aspect_ratio=increase,crop=${dims},setsar=1${subFilter}[vout];`,
    `  [0:a]volume=${bgVolume.toFixed(2)}[bg_base];[1:a]volume=${voVolume.toFixed(2)},asplit=2[vo_sc][vo_mix];`,
    `  [bg_base][vo_sc]sidechaincompress=threshold=${ducking.threshold}:ratio=${ducking.ratio}:attack=${ducking.attack}:release=${ducking.release}[bg_ducked];`,
    `  [bg_ducked][vo_mix]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]"`,
    `  -map "[vout]" -map "[aout]" -c:v ${enc} -b:v ${bitrate} -pix_fmt yuv420p`,
    `  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:a aac -b:a 192k -movflags +faststart "build/${projectName}.mp4"`,
  ].join(" \\\n");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Export Video · CapCut × AI Drama Pro (Tauri v2)</DialogTitle>
        </DialogHeader>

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
            <span className="text-[11px] text-muted-foreground">Khmer ASS Burn-In</span>
            <select
              value={subPreset}
              onChange={(e) => setSubPreset(e.target.value as SubtitlePreset | "off")}
              className="h-7 w-full rounded-md border border-border bg-capcut-bg0 px-2 text-xs text-foreground"
            >
              <option value="m4u_drama">M4U Drama (Bold White + Outline)</option>
              <option value="neon_amber">Neon Amber (Gold Highlight)</option>
              <option value="tiktok_box">TikTok Box (Dark Pill BG)</option>
              <option value="cinema_clean">Cinema Clean</option>
              <option value="off">Off (No Burn-In)</option>
            </select>
          </label>
        </div>

        <div className="mt-3">
          <div className="mb-1 text-[11px] font-bold text-muted-foreground">Compiled FFmpeg Command</div>
          <pre className="max-h-36 overflow-auto rounded-lg border border-border bg-capcut-bg0 p-2.5 font-mono text-[10.5px] text-emerald-300 whitespace-pre-wrap break-all">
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
