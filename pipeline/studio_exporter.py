"""CapCut Timeline-to-FFmpeg Exporter integrated with AI Drama Dubber 4-Engine Pipeline.

Translates a CapCut Studio multi-track timeline JSON project into a production
FFmpeg render command supporting:
  - Multi-clip trim, split, speed (setpts / atempo), and concat
  - Aspect ratios: 9:16 (1080x1920 setsar=1, no blur bar), 16:9, 1:1, 4:5
  - Color adjustments (brightness, contrast, saturation) + drama filter LUT presets
  - Styled Khmer ASS subtitle burn-in (m4u_drama, neon_amber, tiktok_box, cinema_clean)
  - Sidechain ducking (Original BG Audio 18% + Khmer VO 44.1kHz PCM 100%)
  - Auto hardware encoder probe: h264_nvenc -> h264_qsv -> h264_amf -> libx264 (bt709 +faststart)
"""

from __future__ import annotations

import importlib
import json
import subprocess
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from pipeline.config_loader import emit_progress, load_config, resolve_project_path
from pipeline.edge_tts_pipeline import build_atempo_filter_chain
from pipeline.srt_utils import SubtitleItem, seconds_to_timecode
from pipeline.subtitle_styler import build_ass_content, resolve_subtitle_style

mod_render = importlib.import_module("pipeline.04_render")

ASPECT_DIMENSIONS: Dict[str, Tuple[int, int]] = {
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "1:1": (1080, 1080),
    "4:5": (1080, 1350),
}

FILTER_PRESETS_FFMPEG: Dict[str, str] = {
    "none": "",
    "teal_orange": "colorbalance=rs=.06:gs=-.02:bs=-.08:rh=.05:bh=-.04,eq=contrast=1.08:saturation=1.18",
    "warm_romance": "colorbalance=rs=.08:gs=.03:bs=-.05,eq=brightness=0.03:saturation=1.12",
    "cold_thriller": "colorbalance=rs=-.06:gs=-.01:bs=.09,eq=contrast=1.14:saturation=0.82",
    "high_contrast": "eq=contrast=1.22:saturation=1.15:brightness=-0.02",
    "bw_noir": "hue=s=0,eq=contrast=1.25",
}


@dataclass
class TimelineClip:
    id: str
    src: str
    trim_start: float = 0.0
    trim_end: float = 5.0
    timeline_start: float = 0.0
    speed: float = 1.0
    volume: float = 1.0
    filter_preset: str = "none"
    brightness: float = 0.0   # -0.5 .. 0.5
    contrast: float = 1.0     # 0.5 .. 2.0
    saturation: float = 1.0   # 0.0 .. 2.0
    flip_h: bool = False
    flip_v: bool = False
    crop: Dict[str, Any] = field(default_factory=dict)


@dataclass
class TimelineProject:
    name: str = "Untitled AI Drama"
    aspect_ratio: str = "9:16"
    fps: int = 30
    video_clips: List[TimelineClip] = field(default_factory=list)
    vo_wav: Optional[str] = None
    captions: List[Dict[str, Any]] = field(default_factory=list)
    burn_subtitles: bool = True
    subtitle_preset: str = "karaoke_gold_pop"
    subtitle_overrides: Dict[str, Any] = field(default_factory=dict)
    video_effects: Dict[str, Any] = field(default_factory=dict)
    ad_breaks: List[Dict[str, Any]] = field(default_factory=list)
    bg_volume: float = 0.18
    vo_volume: float = 1.0
    ducking_enabled: bool = True
    ducking_threshold: float = 0.03
    ducking_ratio: float = 8.0
    ducking_attack: float = 20.0
    ducking_release: float = 250.0
    video_bitrate: str = "8000k"
    audio_bitrate: str = "192k"
    encoder: Optional[str] = None

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "TimelineProject":
        clips = [
            TimelineClip(
                id=str(c.get("id", f"clip_{i}")),
                src=str(c.get("src", "")),
                trim_start=float(c.get("trim_start", c.get("in", 0.0))),
                trim_end=float(c.get("trim_end", c.get("out", 5.0))),
                timeline_start=float(c.get("timeline_start", c.get("start", 0.0))),
                speed=max(0.25, min(4.0, float(c.get("speed", 1.0)))),
                volume=max(0.0, min(2.0, float(c.get("volume", 1.0)))),
                filter_preset=str(c.get("filter_preset", "none")),
                brightness=float(c.get("brightness", 0.0)),
                contrast=float(c.get("contrast", 1.0)),
                saturation=float(c.get("saturation", 1.0)),
                flip_h=bool(c.get("flip_h", c.get("flipH", False))),
                flip_v=bool(c.get("flip_v", c.get("flipV", False))),
                crop=dict(c.get("crop") or {}),
            )
            for i, c in enumerate(data.get("video_clips") or [])
            if c.get("src")
        ]
        duck = data.get("ducking") or {}
        fx = dict(data.get("video_effects") or {})
        for k in ("blur", "logo", "sponsor", "video_border", "flip_h", "flip_v", "crop"):
            if k in data and k not in fx:
                fx[k] = data[k]
        return cls(
            name=str(data.get("name", "Untitled AI Drama")),
            aspect_ratio=str(data.get("aspect_ratio", "9:16")),
            fps=int(data.get("fps", 30)),
            video_clips=clips,
            vo_wav=data.get("vo_wav") or None,
            captions=list(data.get("captions") or []),
            burn_subtitles=bool(data.get("burn_subtitles", True)),
            subtitle_preset=str(data.get("subtitle_preset", "karaoke_gold_pop")),
            subtitle_overrides=dict(data.get("subtitle_overrides") or {}),
            video_effects=fx,
            ad_breaks=list(data.get("ad_breaks") or data.get("ads_breaks") or []),
            bg_volume=float(data.get("bg_volume", 0.18)),
            vo_volume=float(data.get("vo_volume", 1.0)),
            ducking_enabled=bool(data.get("ducking_enabled", True)),
            ducking_threshold=float(duck.get("threshold", data.get("ducking_threshold", 0.03))),
            ducking_ratio=float(duck.get("ratio", data.get("ducking_ratio", 8.0))),
            ducking_attack=float(duck.get("attack", data.get("ducking_attack", 20.0))),
            ducking_release=float(duck.get("release", data.get("ducking_release", 250.0))),
            video_bitrate=str(data.get("video_bitrate", "8000k")),
            audio_bitrate=str(data.get("audio_bitrate", "192k")),
            encoder=data.get("encoder") or None,
        )


def write_project_ass(project: TimelineProject, output_ass: Path) -> Optional[Path]:
    """Generate a styled Khmer Karaoke .ass file from the CapCut timeline captions track."""
    if not project.captions or not project.burn_subtitles:
        return None

    width, height = ASPECT_DIMENSIONS.get(project.aspect_ratio, (1080, 1920))
    items: List[SubtitleItem] = []
    for idx, cap in enumerate(sorted(project.captions, key=lambda c: float(c.get("start", 0.0))), start=1):
        text = str(cap.get("text", "")).strip()
        if not text:
            continue
        start_sec = float(cap.get("start", 0.0))
        end_sec = float(cap.get("end", start_sec + 2.0))
        items.append(
            SubtitleItem(
                id=int(cap.get("id", idx)),
                start=seconds_to_timecode(start_sec),
                end=seconds_to_timecode(end_sec),
                text=text,
            )
        )

    if not items:
        return None

    style = resolve_subtitle_style(
        preset=project.subtitle_preset,
        overrides=project.subtitle_overrides or None,
    )
    ass_text = build_ass_content(items, style, play_res_x=width, play_res_y=height)
    output_ass.parent.mkdir(parents=True, exist_ok=True)
    part = output_ass.with_suffix(".ass.part")
    part.write_text(ass_text, encoding="utf-8")
    part.replace(output_ass)
    return output_ass


def build_timeline_ffmpeg_command(
    project: TimelineProject,
    output_mp4: str | Path,
    ass_path: Optional[Path] = None,
    sponsor_ass_path: Optional[Path] = None,
) -> List[str]:
    """Compile multi-clip CapCut timeline + video effects + AI Drama VO + Karaoke ASS into FFmpeg."""
    from pipeline.video_effects import (
        build_blur_filter_chain,
        build_logo_overlay_chain,
        build_transform_and_border_chain,
    )

    if not project.video_clips:
        raise ValueError("Timeline has no video clips to export.")

    width, height = ASPECT_DIMENSIONS.get(project.aspect_ratio, (1080, 1920))
    encoder = project.encoder or mod_render.probe_video_encoder()

    # Deduplicate input media sources
    unique_sources: List[str] = []
    src_to_idx: Dict[str, int] = {}
    for clip in project.video_clips:
        if clip.src not in src_to_idx:
            src_to_idx[clip.src] = len(unique_sources)
            unique_sources.append(clip.src)

    cmd: List[str] = ["ffmpeg", "-y"]
    for src in unique_sources:
        cmd.extend(["-i", src])

    vo_input_idx: Optional[int] = None
    if project.vo_wav:
        vo_input_idx = len(unique_sources)
        cmd.extend(["-i", project.vo_wav])

    logo_cfg = (project.video_effects or {}).get("logo") or {}
    logo_path_str = str(logo_cfg.get("image_path") or "").strip() if logo_cfg.get("enabled") else ""
    logo_input_idx: Optional[int] = None
    if logo_path_str:
        logo_input_idx = len(unique_sources) + (1 if vo_input_idx is not None else 0)
        cmd.extend(["-loop", "1", "-i", logo_path_str])

    fc_parts: List[str] = []
    concat_inputs: List[str] = []
    proj_fx = project.video_effects or {}

    ordered_clips = sorted(project.video_clips, key=lambda c: c.timeline_start)
    for idx, clip in enumerate(ordered_clips):
        in_i = src_to_idx[clip.src]
        dur = max(0.05, clip.trim_end - clip.trim_start)

        v_ops = [
            f"trim=start={clip.trim_start:.3f}:duration={dur:.3f}",
            f"setpts=(PTS-STARTPTS)/{clip.speed:.4f}",
        ]
        if clip.flip_h or proj_fx.get("flip_h"):
            v_ops.append("hflip")
        if clip.flip_v or proj_fx.get("flip_v"):
            v_ops.append("vflip")

        clip_crop = clip.crop if (clip.crop and clip.crop.get("enabled")) else (proj_fx.get("crop") or {})
        if clip_crop.get("enabled"):
            cx = max(0.0, min(0.90, float(clip_crop.get("x", 0.0))))
            cy = max(0.0, min(0.90, float(clip_crop.get("y", 0.0))))
            cw = max(0.10, min(1.0 - cx, float(clip_crop.get("w", 1.0))))
            ch = max(0.10, min(1.0 - cy, float(clip_crop.get("h", 1.0))))
            v_ops.append(
                f"crop=w=trunc(iw*{cw:.4f}/2)*2:h=trunc(ih*{ch:.4f}/2)*2:"
                f"x=trunc(iw*{cx:.4f}/2)*2:y=trunc(ih*{cy:.4f}/2)*2"
            )

        v_ops.extend(
            [
                f"scale={width}:{height}:force_original_aspect_ratio=increase",
                f"crop={width}:{height}",
                "setsar=1",
                f"fps={project.fps}",
            ]
        )
        if (
            abs(clip.brightness) > 0.001
            or abs(clip.contrast - 1.0) > 0.001
            or abs(clip.saturation - 1.0) > 0.001
        ):
            v_ops.append(
                f"eq=brightness={clip.brightness:.3f}:contrast={clip.contrast:.3f}:saturation={clip.saturation:.3f}"
            )
        preset_expr = FILTER_PRESETS_FFMPEG.get(clip.filter_preset, "")
        if preset_expr:
            v_ops.append(preset_expr)

        fc_parts.append(f"[{in_i}:v]{','.join(v_ops)}[v{idx}]")

        a_ops = [
            f"atrim=start={clip.trim_start:.3f}:duration={dur:.3f}",
            "asetpts=PTS-STARTPTS",
            build_atempo_filter_chain(clip.speed) if abs(clip.speed - 1.0) > 0.001 else "anull",
            f"volume={clip.volume:.2f}",
            "aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo",
        ]
        fc_parts.append(f"[{in_i}:a]{','.join(a_ops)}[a{idx}]")
        concat_inputs.append(f"[v{idx}][a{idx}]")

    if len(ordered_clips) == 1:
        v_cur = "[v0]"
        a_concat_label = "[a0]"
    else:
        fc_parts.append(
            f"{''.join(concat_inputs)}concat=n={len(ordered_clips)}:v=1:a=1[vcat][acat]"
        )
        v_cur = "[vcat]"
        a_concat_label = "[acat]"

    # Video-as-Border Frame (if enabled at project level)
    border_cfg = proj_fx.get("video_border") or {}
    if str(border_cfg.get("preset", "none")).lower() != "none":
        fc_parts.extend(
            build_transform_and_border_chain(v_cur, "[v_border]", width, height, {"video_border": border_cfg})
        )
        v_cur = "[v_border]"

    # Stylish Blur / Hardsub Cover
    blur_cfg = proj_fx.get("blur") or {}
    if blur_cfg.get("enabled"):
        fc_parts.extend(build_blur_filter_chain(v_cur, "[v_blur]", width, height, blur_cfg))
        v_cur = "[v_blur]"

    # Animated Logo PNG/WebP Overlay
    if logo_input_idx is not None:
        fc_parts.extend(build_logo_overlay_chain(v_cur, logo_input_idx, "[v_logo]", width, height, logo_cfg))
        v_cur = "[v_logo]"

    # Sponsors Lower-Third ASS
    if sponsor_ass_path:
        esc_sp = mod_render._escape_ffmpeg_sub_path(sponsor_ass_path)
        fc_parts.append(f"{v_cur}ass='{esc_sp}'[v_sponsor]")
        v_cur = "[v_sponsor]"

    # Burn-in styled Khmer Karaoke ASS subtitles
    if ass_path and project.burn_subtitles:
        escaped_ass = mod_render._escape_ffmpeg_sub_path(ass_path)
        fc_parts.append(f"{v_cur}ass='{escaped_ass}'[vout]")
    else:
        fc_parts.append(f"{v_cur}null[vout]")

    # Mix Original BG Audio + AI Drama Khmer VO with Sidechain Ducking
    if vo_input_idx is not None:
        fc_parts.append(f"{a_concat_label}volume={project.bg_volume:.2f}[bg_base]")
        fc_parts.append(f"[{vo_input_idx}:a]volume={project.vo_volume:.2f},asplit=2[vo_sc][vo_mix]")
        if project.ducking_enabled:
            fc_parts.append(
                f"[bg_base][vo_sc]sidechaincompress="
                f"threshold={project.ducking_threshold}:ratio={project.ducking_ratio:g}:"
                f"attack={project.ducking_attack:g}:release={project.ducking_release:g}[bg_ducked]"
            )
            fc_parts.append(
                "[bg_ducked][vo_mix]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]"
            )
        else:
            fc_parts.append(
                "[bg_base][vo_mix]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]"
            )
    else:
        fc_parts.append(f"{a_concat_label}anull[aout]")

    cmd.extend(
        [
            "-filter_complex",
            ";".join(fc_parts),
            "-map",
            "[vout]",
            "-map",
            "[aout]",
            "-c:v",
            encoder,
        ]
    )

    if encoder == "libx264":
        cmd.extend(["-preset", "medium"])
    elif encoder == "h264_nvenc":
        cmd.extend(["-preset", "p5", "-rc", "vbr"])

    cmd.extend(
        [
            "-b:v",
            project.video_bitrate,
            "-pix_fmt",
            "yuv420p",
            "-colorspace",
            "bt709",
            "-color_primaries",
            "bt709",
            "-color_trc",
            "bt709",
            "-c:a",
            "aac",
            "-b:a",
            project.audio_bitrate,
            "-ar",
            "44100",
            "-movflags",
            "+faststart",
            str(output_mp4),
        ]
    )
    return cmd


def export_timeline_project(
    project_data: Dict[str, Any],
    output_mp4: Optional[str | Path] = None,
    config_path: Optional[Path] = None,
) -> Path:
    """Export a CapCut Studio Timeline JSON project to a final rendered .mp4 file (+ Ads Breaks)."""
    from pipeline.ads_inserter import AdBreak, run_insert_ads
    from pipeline.video_effects import write_sponsor_overlay_ass

    cfg = load_config(config_path)
    build_dir = resolve_project_path(cfg.get("project", {}).get("build_dir", "./build"))
    build_dir.mkdir(parents=True, exist_ok=True)

    project = TimelineProject.from_dict(project_data)
    safe_name = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in project.name).strip("_") or "drama_export"
    out_path = Path(output_mp4) if output_mp4 else build_dir / f"{safe_name}_{project.aspect_ratio.replace(':', 'x')}.mp4"
    out_path.parent.mkdir(parents=True, exist_ok=True)

    width, height = ASPECT_DIMENSIONS.get(project.aspect_ratio, (1080, 1920))
    total_dur = sum(max(0.1, (c.trim_end - c.trim_start) / c.speed) for c in project.video_clips) or 60.0

    ass_path = write_project_ass(project, build_dir / f"{safe_name}.styled.ass")
    sponsor_ass_path = write_sponsor_overlay_ass(
        sponsor_cfg=(project.video_effects or {}).get("sponsor") or {},
        output_ass=build_dir / f"{safe_name}.sponsor.ass",
        total_duration_sec=total_dur,
        play_res_x=width,
        play_res_y=height,
        logo_text_badge=(project.video_effects or {}).get("logo") or {},
    )

    ad_breaks = [AdBreak.from_dict(a) for a in project.ad_breaks if isinstance(a, dict) and (a.get("ad_path") or a.get("src"))]
    render_target = build_dir / f"{safe_name}.pre_ads.mp4" if ad_breaks else out_path

    cmd = build_timeline_ffmpeg_command(
        project,
        render_target,
        ass_path=ass_path,
        sponsor_ass_path=sponsor_ass_path,
    )

    emit_progress("render", 10.0, f"Exporting CapCut timeline ({len(project.video_clips)} clips, {project.aspect_ratio})")
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"Timeline FFmpeg export failed:\n{proc.stderr[-1500:]}")

    if ad_breaks:
        run_insert_ads(
            main_video=render_target,
            ad_breaks=ad_breaks,
            output_mp4=out_path,
            width=width,
            height=height,
            fps=project.fps,
            encoder=project.encoder or mod_render.probe_video_encoder(),
            video_bitrate=project.video_bitrate,
            audio_bitrate=project.audio_bitrate,
        )
        try:
            render_target.unlink(missing_ok=True)
        except OSError:
            pass
        return out_path

    emit_progress("render", 100.0, f"Exported {out_path.name}", output=str(out_path))
    return out_path
