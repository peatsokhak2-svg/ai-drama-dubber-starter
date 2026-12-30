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
    effects_cfg: Optional[Dict[str, Any]] = None,
    logo_input_idx: Optional[int] = None,
    sponsor_ass_path: Optional[Path] = None,
) -> str:
    """Construct the 9:16 vertical setsar=1 video + effects chain + sidechaincompress ducking graph."""
    from pipeline.video_effects import (
        build_blur_filter_chain,
        build_logo_overlay_chain,
        build_transform_and_border_chain,
    )

    width = int(ffmpeg_cfg.get("output_width", 1080))
    height = int(ffmpeg_cfg.get("output_height", 1920))
    bg_vol = float(ffmpeg_cfg.get("bg_volume", 0.18))
    vo_vol = float(ffmpeg_cfg.get("vo_volume", 1.0))

    duck = ffmpeg_cfg.get("ducking", {})
    threshold = duck.get("threshold", 0.03)
    ratio = duck.get("ratio", 8)
    attack = duck.get("attack", 20)
    release = duck.get("release", 250)

    v_stages: List[str] = []
    cur_label = "[0:v]"

    # 1. Flip H/V + Custom Crop + Full-screen 9:16 OR Video-as-Border Frame
    fx = effects_cfg or {}
    has_custom_transform = bool(
        fx.get("flip_h")
        or fx.get("flip_v")
        or (fx.get("crop") or {}).get("enabled")
        or str((fx.get("video_border") or {}).get("preset", "none")).lower() != "none"
    )
    if has_custom_transform:
        v_stages.extend(build_transform_and_border_chain(cur_label, "[v_base]", width, height, fx))
        cur_label = "[v_base]"
    else:
        v_stages.append(
            f"[0:v]scale={width}:{height}:force_original_aspect_ratio=increase,"
            f"crop={width}:{height},setsar=1[v_base]"
        )
        cur_label = "[v_base]"

    # 2. Stylish Blur / Hardsub Cover (8 presets)
    blur_cfg = fx.get("blur") or {}
    if blur_cfg.get("enabled"):
        v_stages.extend(build_blur_filter_chain(cur_label, "[v_blur]", width, height, blur_cfg))
        cur_label = "[v_blur]"

    # 3. Animated Logo PNG/WebP Overlay (6 presets)
    logo_cfg = fx.get("logo") or {}
    if logo_input_idx is not None and logo_cfg.get("enabled"):
        v_stages.extend(build_logo_overlay_chain(cur_label, logo_input_idx, "[v_logo]", width, height, logo_cfg))
        cur_label = "[v_logo]"

    # 4. Sponsors Lower-Third ASS + Optional Animated Text Logo (HarfBuzz Khmer safe)
    if sponsor_ass_path:
        esc_sp = _escape_ffmpeg_sub_path(sponsor_ass_path)
        v_stages.append(f"{cur_label}ass='{esc_sp}'[v_sponsor]")
        cur_label = "[v_sponsor]"

    # 5. Burn-in Khmer Subtitles / Karaoke ASS
    if subtitle_path and ffmpeg_cfg.get("burn_subtitles", False):
        escaped = _escape_ffmpeg_sub_path(subtitle_path)
        if subtitle_path.suffix.lower() == ".ass":
            sub_op = f"ass='{escaped}'"
        else:
            style_cfg = ffmpeg_cfg.get("subtitle_style", {})
            font_name = style_cfg.get("font_name", "Khmer OS Battambang")
            sub_op = f"subtitles='{escaped}':force_style='FontName={font_name},FontSize=18,MarginV=48'"
        if v_stages and v_stages[-1].endswith(cur_label):
            v_stages[-1] = v_stages[-1][: -len(cur_label)] + f",{sub_op}[vout]"
        else:
            v_stages.append(f"{cur_label}{sub_op}[vout]")
    else:
        # Rename last stage output to [vout] directly without an extra null filter when simple
        if v_stages[-1].endswith(cur_label):
            v_stages[-1] = v_stages[-1][: -len(cur_label)] + "[vout]"
        else:
            v_stages.append(f"{cur_label}null[vout]")

    # Track 1 (Original BG Audio 18% ducked) + Track 2 (Khmer VO 100%)
    a_chain = (
        f"[0:a]volume={bg_vol:.2f}[bg_base];"
        f"[1:a]volume={vo_vol:.2f},asplit=2[vo_sc][vo_mix];"
        f"[bg_base][vo_sc]sidechaincompress="
        f"threshold={threshold}:ratio={ratio}:attack={attack}:release={release}[bg_ducked];"
        f"[bg_ducked][vo_mix]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]"
    )

    return f"{';'.join(v_stages)};{a_chain}"


def build_render_command(
    input_video: str | Path,
    vo_wav: str | Path,
    output_mp4: str | Path,
    ffmpeg_cfg: Optional[Dict[str, Any]] = None,
    encoder: Optional[str] = None,
    subtitle_srt: Optional[Path] = None,
    effects_cfg: Optional[Dict[str, Any]] = None,
    sponsor_ass_path: Optional[Path] = None,
) -> List[str]:
    """Build the full FFmpeg command for 9:16 bt709 H.264 8000k + AAC 192k +faststart export."""
    cfg = ffmpeg_cfg or {}
    fx = effects_cfg or {}
    selected_encoder = encoder or probe_video_encoder(cfg.get("encoder_priority"))

    logo_cfg = fx.get("logo") or {}
    logo_path_str = str(logo_cfg.get("image_path") or "").strip() if logo_cfg.get("enabled") else ""
    logo_input_idx: Optional[int] = 2 if logo_path_str else None

    filter_complex = build_filter_complex(
        cfg,
        subtitle_path=subtitle_srt,
        effects_cfg=fx,
        logo_input_idx=logo_input_idx,
        sponsor_ass_path=sponsor_ass_path,
    )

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
    ]
    if logo_path_str:
        cmd.extend(["-loop", "1", "-i", logo_path_str])

    cmd.extend(
        [
            "-filter_complex",
            filter_complex,
            "-map",
            "[vout]",
            "-map",
            "[aout]",
            "-c:v",
            selected_encoder,
        ]
    )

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
    effects_override: Optional[Dict[str, Any]] = None,
    ad_breaks_override: Optional[List[Dict[str, Any]]] = None,
) -> Path:
    """Execute FFmpeg render with hardware encoder auto-probe, video effects, Karaoke ASS, and Ads Breaks."""
    from pipeline.ads_inserter import AdBreak, run_insert_ads
    from pipeline.video_effects import write_sponsor_overlay_ass

    cfg = load_config(config_path)
    ffmpeg_cfg = dict(cfg.get("ffmpeg", {}))
    if burn_subtitles is not None:
        ffmpeg_cfg["burn_subtitles"] = burn_subtitles

    effects_cfg = dict(cfg.get("video_effects") or {})
    if effects_override:
        effects_cfg.update(effects_override)

    ad_breaks_raw = ad_breaks_override if ad_breaks_override is not None else (cfg.get("ads_breaks") or [])
    ad_breaks = [AdBreak.from_dict(a) for a in ad_breaks_raw if isinstance(a, dict) and (a.get("ad_path") or a.get("src"))]

    build_dir = resolve_project_path(cfg.get("project", {}).get("build_dir", "./build"))
    build_dir.mkdir(parents=True, exist_ok=True)

    video_path = Path(input_video).resolve()
    vo_path = Path(vo_wav).resolve()
    out_path = Path(output_mp4) if output_mp4 else build_dir / f"{video_path.stem}_khmer_9x16.mp4"
    out_path.parent.mkdir(parents=True, exist_ok=True)

    width = int(ffmpeg_cfg.get("output_width", 1080))
    height = int(ffmpeg_cfg.get("output_height", 1920))
    total_sec = _probe_media_duration(video_path)

    render_sub_path: Optional[Path] = None
    if subtitle_srt and ffmpeg_cfg.get("burn_subtitles", False):
        src_sub = Path(subtitle_srt).resolve()
        if src_sub.suffix.lower() == ".srt":
            style_cfg = dict(ffmpeg_cfg.get("subtitle_style") or {})
            preset_name = subtitle_preset or style_cfg.pop("preset", "karaoke_gold_pop")
            style_overrides = None if subtitle_preset else style_cfg
            render_sub_path = srt_to_styled_ass(
                input_srt=src_sub,
                output_ass=build_dir / f"{src_sub.stem}.{preset_name}.ass",
                preset=preset_name,
                style_overrides=style_overrides,
                play_res_x=width,
                play_res_y=height,
            )
            emit_progress("render", 4.0, f"Generated styled Khmer ASS subtitles ({preset_name})")
        else:
            render_sub_path = src_sub

    sponsor_ass_path = write_sponsor_overlay_ass(
        sponsor_cfg=effects_cfg.get("sponsor") or {},
        output_ass=build_dir / f"{video_path.stem}.sponsor.ass",
        total_duration_sec=total_sec if total_sec > 0 else 60.0,
        play_res_x=width,
        play_res_y=height,
        logo_text_badge=effects_cfg.get("logo") or {},
    )

    encoder = encoder_override or probe_video_encoder(ffmpeg_cfg.get("encoder_priority"))
    emit_progress("render", 5.0, f"Selected encoder: {encoder} (9:16 bt709 + effects + sidechain ducking)")

    render_target = build_dir / f"{video_path.stem}.pre_ads.mp4" if ad_breaks else out_path
    cmd = build_render_command(
        input_video=video_path,
        vo_wav=vo_path,
        output_mp4=render_target,
        ffmpeg_cfg=ffmpeg_cfg,
        encoder=encoder,
        subtitle_srt=render_sub_path,
        effects_cfg=effects_cfg,
        sponsor_ass_path=sponsor_ass_path,
    )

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
            cap_pct = 85.0 if ad_breaks else 99.0
            pct = min(cap_pct, 5.0 + (cur / total_sec) * (cap_pct - 5.0))
            emit_progress("render", pct, f"Exporting 9:16 .mp4 ({encoder}) — {cur:.1f}s / {total_sec:.1f}s")

    ret = proc.wait()
    if ret != 0:
        tail = "".join(stderr_lines[-20:])
        raise RuntimeError(f"FFmpeg render failed (exit {ret}):\n{tail}")

    if ad_breaks:
        run_insert_ads(
            main_video=render_target,
            ad_breaks=ad_breaks,
            output_mp4=out_path,
            width=width,
            height=height,
            encoder=encoder,
            video_bitrate=str(ffmpeg_cfg.get("video_bitrate", "8000k")),
            audio_bitrate=str(ffmpeg_cfg.get("audio_bitrate", "192k")),
        )
        try:
            render_target.unlink(missing_ok=True)
        except OSError:
            pass
        return out_path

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
