"""Step 4: FFmpeg Render & Sidechain Ducking Engine.

Features from reference specification:
  - Hardware Encoder Probe: nvenc -> qsv -> amf -> libx264
  - Vertical 9:16 full-screen crop/scale with setsar=1 (ពេញអេក្រង់ 9:16 គ្មាន blur bar!)
  - Track 1: Original BG Audio (18% base + sidechain ducked)
  - Track 2: Khmer VO (100%)
  - Sidechain filter: sidechaincompress=threshold=0.03:ratio=8:attack=20:release=250
  - Export .mp4: 9:16, bt709, H.264 8000k, yuv420p, AAC 192k, +faststart
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional

from pipeline.config_loader import emit_progress, load_config, resolve_project_path
from pipeline.subtitle_styler import SUBTITLE_PRESETS, srt_to_styled_ass

DEFAULT_ENCODER_PRIORITY = ["h264_nvenc", "h264_qsv", "h264_amf", "libx264"]


def probe_video_encoder(priority: Optional[List[str]] = None) -> str:
    """Probe hardware H.264 encoders in order: h264_nvenc -> h264_qsv -> h264_amf -> libx264."""
    order = priority or DEFAULT_ENCODER_PRIORITY
    if not shutil.which("ffmpeg"):
        return "libx264"

    try:
        enc_list = subprocess.run(
            ["ffmpeg", "-hide_banner", "-encoders"],
            capture_output=True,
            text=True,
            timeout=5,
        ).stdout
    except Exception:
        return "libx264"

    for enc in order:
        if enc == "libx264":
            return "libx264"
        if enc not in enc_list:
            continue
        # Live dry-run probe to verify GPU driver actually initializes this encoder
        test_cmd = [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=128x128:d=0.1",
            "-c:v",
            enc,
            "-f",
            "null",
            "-",
        ]
        try:
            res = subprocess.run(test_cmd, capture_output=True, text=True, timeout=6)
            if res.returncode == 0:
                return enc
        except Exception:
            continue

    return "libx264"


def _escape_ffmpeg_sub_path(path: Path) -> str:
    """Escape file path for FFmpeg subtitles/ass filter across Windows/Linux."""
    s = str(path.resolve()).replace("\\", "/")
    s = s.replace(":", r"\:").replace("'", r"\'")
    return s


def build_filter_complex(
    ffmpeg_cfg: Dict[str, Any],
    subtitle_path: Optional[Path] = None,
) -> str:
    """Construct the exact 9:16 vertical setsar=1 video chain + sidechaincompress ducking graph."""
    width = int(ffmpeg_cfg.get("output_width", 1080))
    height = int(ffmpeg_cfg.get("output_height", 1920))
    bg_vol = float(ffmpeg_cfg.get("bg_volume", 0.18))
    vo_vol = float(ffmpeg_cfg.get("vo_volume", 1.0))

    duck = ffmpeg_cfg.get("ducking", {})
    threshold = duck.get("threshold", 0.03)
    ratio = duck.get("ratio", 8)
    attack = duck.get("attack", 20)
    release = duck.get("release", 250)

    # Full-screen 9:16 vertical crop with setsar=1 (no blur bars!)
    v_chain = (
        f"[0:v]scale={width}:{height}:force_original_aspect_ratio=increase,"
        f"crop={width}:{height},setsar=1"
    )
    if subtitle_path and ffmpeg_cfg.get("burn_subtitles", False):
        escaped = _escape_ffmpeg_sub_path(subtitle_path)
        if subtitle_path.suffix.lower() == ".ass":
            v_chain += f",ass='{escaped}'"
        else:
            style_cfg = ffmpeg_cfg.get("subtitle_style", {})
            font_name = style_cfg.get("font_name", "Khmer OS Battambang")
            v_chain += f",subtitles='{escaped}':force_style='FontName={font_name},FontSize=18,MarginV=48'"
    v_chain += "[vout]"

    # Track 1 (Original BG Audio 18% ducked) + Track 2 (Khmer VO 100%)
    a_chain = (
        f"[0:a]volume={bg_vol:.2f}[bg_base];"
        f"[1:a]volume={vo_vol:.2f},asplit=2[vo_sc][vo_mix];"
        f"[bg_base][vo_sc]sidechaincompress="
        f"threshold={threshold}:ratio={ratio}:attack={attack}:release={release}[bg_ducked];"
        f"[bg_ducked][vo_mix]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]"
    )

    return f"{v_chain};{a_chain}"


def build_render_command(
    input_video: str | Path,
    vo_wav: str | Path,
    output_mp4: str | Path,
    ffmpeg_cfg: Optional[Dict[str, Any]] = None,
    encoder: Optional[str] = None,
    subtitle_srt: Optional[Path] = None,
) -> List[str]:
    """Build the full FFmpeg command for 9:16 bt709 H.264 8000k + AAC 192k +faststart export."""
    cfg = ffmpeg_cfg or {}
    selected_encoder = encoder or probe_video_encoder(cfg.get("encoder_priority"))
    filter_complex = build_filter_complex(cfg, subtitle_path=subtitle_srt)

    v_bitrate = str(cfg.get("video_bitrate", "8000k"))
    a_bitrate = str(cfg.get("audio_bitrate", "192k"))
    pix_fmt = str(cfg.get("pix_fmt", "yuv420p"))
    colorspace = str(cfg.get("colorspace", "bt709"))
    faststart = bool(cfg.get("faststart", True))

    cmd: List[str] = [
        "ffmpeg",
        "-y",
        "-i",
        str(input_video),
        "-i",
        str(vo_wav),
        "-filter_complex",
        filter_complex,
        "-map",
        "[vout]",
        "-map",
        "[aout]",
        "-c:v",
        selected_encoder,
    ]

    if selected_encoder == "libx264":
        cmd.extend(["-preset", "medium"])
    elif selected_encoder == "h264_nvenc":
        cmd.extend(["-preset", "p5", "-rc", "vbr"])

    cmd.extend(
        [
            "-b:v",
            v_bitrate,
            "-pix_fmt",
            pix_fmt,
            "-colorspace",
            colorspace,
            "-color_primaries",
            colorspace,
            "-color_trc",
            colorspace,
            "-c:a",
            "aac",
            "-b:a",
            a_bitrate,
            "-ar",
            "44100",
        ]
    )

    if faststart:
        cmd.extend(["-movflags", "+faststart"])

    cmd.append(str(output_mp4))
    return cmd


def _probe_media_duration(path: Path) -> float:
    proc = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        capture_output=True,
        text=True,
    )
    try:
        return float(proc.stdout.strip())
    except ValueError:
        return 0.0


def run_render(
    input_video: str | Path,
    vo_wav: str | Path,
    output_mp4: Optional[str | Path] = None,
    config_path: Optional[Path] = None,
    subtitle_srt: Optional[str | Path] = None,
    encoder_override: Optional[str] = None,
    burn_subtitles: Optional[bool] = None,
    subtitle_preset: Optional[str] = None,
) -> Path:
    """Execute FFmpeg render with hardware encoder auto-probe, styled ASS burn-in, and live progress."""
    cfg = load_config(config_path)
    ffmpeg_cfg = dict(cfg.get("ffmpeg", {}))
    if burn_subtitles is not None:
        ffmpeg_cfg["burn_subtitles"] = burn_subtitles

    build_dir = resolve_project_path(cfg.get("project", {}).get("build_dir", "./build"))
    build_dir.mkdir(parents=True, exist_ok=True)

    video_path = Path(input_video).resolve()
    vo_path = Path(vo_wav).resolve()
    out_path = Path(output_mp4) if output_mp4 else build_dir / f"{video_path.stem}_khmer_9x16.mp4"
    out_path.parent.mkdir(parents=True, exist_ok=True)

    render_sub_path: Optional[Path] = None
    if subtitle_srt and ffmpeg_cfg.get("burn_subtitles", False):
        src_sub = Path(subtitle_srt).resolve()
        if src_sub.suffix.lower() == ".srt":
            style_cfg = dict(ffmpeg_cfg.get("subtitle_style") or {})
            preset_name = subtitle_preset or style_cfg.pop("preset", "m4u_drama")
            if subtitle_preset:
                # When user explicitly picks a preset, use its full styling rather than old overrides
                style_overrides = None
            else:
                style_overrides = style_cfg
            render_sub_path = srt_to_styled_ass(
                input_srt=src_sub,
                output_ass=build_dir / f"{src_sub.stem}.{preset_name}.ass",
                preset=preset_name,
                style_overrides=style_overrides,
                play_res_x=int(ffmpeg_cfg.get("output_width", 1080)),
                play_res_y=int(ffmpeg_cfg.get("output_height", 1920)),
            )
            emit_progress("render", 4.0, f"Generated styled Khmer ASS subtitles ({preset_name})")
        else:
            render_sub_path = src_sub

    encoder = encoder_override or probe_video_encoder(ffmpeg_cfg.get("encoder_priority"))
    emit_progress("render", 5.0, f"Selected encoder: {encoder} (9:16 bt709 + sidechain ducking)")

    cmd = build_render_command(
        input_video=video_path,
        vo_wav=vo_path,
        output_mp4=out_path,
        ffmpeg_cfg=ffmpeg_cfg,
        encoder=encoder,
        subtitle_srt=render_sub_path,
    )

    total_sec = _probe_media_duration(video_path)
    time_re = re.compile(r"time=(\d{2}):(\d{2}):(\d{2}\.\d+)")

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        universal_newlines=True,
    )
    stderr_lines: List[str] = []
    assert proc.stderr is not None
    for line in proc.stderr:
        stderr_lines.append(line)
        m = time_re.search(line)
        if m and total_sec > 0:
            cur = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
            pct = min(99.0, 5.0 + (cur / total_sec) * 94.0)
            emit_progress("render", pct, f"Exporting 9:16 .mp4 ({encoder}) — {cur:.1f}s / {total_sec:.1f}s")

    ret = proc.wait()
    if ret != 0:
        tail = "".join(stderr_lines[-20:])
        raise RuntimeError(f"FFmpeg render failed (exit {ret}):\n{tail}")

    emit_progress("render", 100.0, f"Exported dubbed 9:16 video to {out_path.name}", output=str(out_path))
    return out_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Step 4: FFmpeg 9:16 Render + Sidechain Ducking")
    parser.add_argument("input_video", help="Path to source video")
    parser.add_argument("vo_wav", help="Path to 44.1kHz Khmer VO .wav track")
    parser.add_argument("-o", "--output", help="Output .mp4 path")
    parser.add_argument("-c", "--config", help="Path to config.json")
    parser.add_argument("--srt", help="Optional Khmer .srt or .ass to burn into the video")
    parser.add_argument("--burn-subtitles", action="store_true", help="Enable styled Khmer subtitle burn-in")
    parser.add_argument(
        "--subtitle-preset",
        choices=sorted(SUBTITLE_PRESETS.keys()),
        help="Khmer ASS subtitle burn-in preset",
    )
    parser.add_argument("--encoder", help="Force encoder (h264_nvenc, h264_qsv, h264_amf, libx264)")
    args = parser.parse_args()

    out = run_render(
        input_video=args.input_video,
        vo_wav=args.vo_wav,
        output_mp4=args.output,
        config_path=Path(args.config) if args.config else None,
        subtitle_srt=args.srt,
        encoder_override=args.encoder,
        burn_subtitles=True if args.burn_subtitles else None,
        subtitle_preset=args.subtitle_preset,
    )
    print(json.dumps({"status": "ok", "mp4": str(out)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
