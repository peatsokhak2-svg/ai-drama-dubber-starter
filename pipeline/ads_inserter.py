"""Ads Breaks Video Splicer Engine.

Inserts 1 or multiple advertisement video clips into any timestamp (pre-roll,
mid-roll, or post-roll) and optional max duration of a main video via FFmpeg
stream normalization + seamless `concat=n=...:v=1:a=1`.
"""

from __future__ import annotations

import argparse
import json
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from pipeline.config_loader import emit_progress


@dataclass
class AdBreak:
    ad_path: str
    insert_at_sec: float
    max_duration_sec: Optional[float] = None
    label: str = "Sponsor Ad"
    volume: float = 1.0

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "AdBreak":
        max_dur = data.get("max_duration_sec")
        return cls(
            ad_path=str(data.get("ad_path") or data.get("src") or "").strip(),
            insert_at_sec=max(0.0, float(data.get("insert_at_sec", data.get("at_sec", 0.0)))),
            max_duration_sec=float(max_dur) if max_dur not in (None, "", 0, 0.0) else None,
            label=str(data.get("label") or "Sponsor Ad"),
            volume=max(0.0, min(2.0, float(data.get("volume", 1.0)))),
        )


def _probe_duration(path: Path) -> float:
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
        return max(0.0, float(proc.stdout.strip()))
    except ValueError:
        return 0.0


def build_ads_splice_ffmpeg_cmd(
    main_video: str | Path,
    ad_breaks: List[AdBreak],
    output_mp4: str | Path,
    width: int = 1080,
    height: int = 1920,
    fps: int = 30,
    main_duration_sec: Optional[float] = None,
    encoder: str = "libx264",
    video_bitrate: str = "8000k",
    audio_bitrate: str = "192k",
) -> List[str]:
    """Build a single FFmpeg command that splices AdBreaks cleanly into main_video."""
    valid_ads = [ab for ab in ad_breaks if ab.ad_path]
    if not valid_ads:
        raise ValueError("At least one valid AdBreak with ad_path is required.")

    sorted_ads = sorted(valid_ads, key=lambda a: a.insert_at_sec)
    total_main = float(main_duration_sec) if main_duration_sec is not None else 0.0

    cmd: List[str] = ["ffmpeg", "-y", "-i", str(main_video)]
    for ab in sorted_ads:
        cmd.extend(["-i", ab.ad_path])

    fc_parts: List[str] = []
    concat_labels: List[str] = []
    seg_idx = 0
    cursor = 0.0

    def _emit_main_slice(start_t: float, end_t: Optional[float]) -> None:
        nonlocal seg_idx
        v_trim = f"trim=start={start_t:.3f}" if end_t is None else f"trim=start={start_t:.3f}:end={end_t:.3f}"
        a_trim = f"atrim=start={start_t:.3f}" if end_t is None else f"atrim=start={start_t:.3f}:end={end_t:.3f}"
        fc_parts.append(
            f"[0:v]{v_trim},setpts=PTS-STARTPTS,"
            f"scale={width}:{height}:force_original_aspect_ratio=increase,"
            f"crop={width}:{height},setsar=1,fps={fps},format=yuv420p[mv{seg_idx}]"
        )
        fc_parts.append(
            f"[0:a]{a_trim},asetpts=PTS-STARTPTS,"
            f"aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[ma{seg_idx}]"
        )
        concat_labels.append(f"[mv{seg_idx}][ma{seg_idx}]")
        seg_idx += 1

    for ad_i, ab in enumerate(sorted_ads, start=1):
        target_t = ab.insert_at_sec
        if total_main > 0:
            target_t = min(target_t, total_main)

        if target_t > cursor + 0.05:
            _emit_main_slice(cursor, target_t)
            cursor = target_t

        # Normalize ad clip (optional max_duration_sec trim)
        ad_v_ops = []
        ad_a_ops = []
        if ab.max_duration_sec and ab.max_duration_sec > 0.1:
            ad_v_ops.append(f"trim=start=0:duration={ab.max_duration_sec:.3f}")
            ad_a_ops.append(f"atrim=start=0:duration={ab.max_duration_sec:.3f}")
        ad_v_ops.extend(
            [
                "setpts=PTS-STARTPTS",
                f"scale={width}:{height}:force_original_aspect_ratio=increase",
                f"crop={width}:{height}",
                "setsar=1",
                f"fps={fps}",
                "format=yuv420p",
            ]
        )
        ad_a_ops.extend(
            [
                "asetpts=PTS-STARTPTS",
                f"volume={ab.volume:.2f}",
                "aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo",
            ]
        )
        fc_parts.append(f"[{ad_i}:v]{','.join(ad_v_ops)}[adv{ad_i}]")
        fc_parts.append(f"[{ad_i}:a]{','.join(ad_a_ops)}[ada{ad_i}]")
        concat_labels.append(f"[adv{ad_i}][ada{ad_i}]")

    # Remaining tail of main video after the final mid-roll ad
    if total_main <= 0 or cursor < total_main - 0.05:
        _emit_main_slice(cursor, None)

    fc_parts.append(f"{''.join(concat_labels)}concat=n={len(concat_labels)}:v=1:a=1[vout][aout]")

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
            video_bitrate,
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
            audio_bitrate,
            "-ar",
            "44100",
            "-movflags",
            "+faststart",
            str(output_mp4),
        ]
    )
    return cmd


def run_insert_ads(
    main_video: str | Path,
    ad_breaks: List[AdBreak],
    output_mp4: str | Path,
    width: int = 1080,
    height: int = 1920,
    fps: int = 30,
    encoder: str = "libx264",
    video_bitrate: str = "8000k",
    audio_bitrate: str = "192k",
) -> Path:
    """Splice one or more AdBreaks into main_video and write output_mp4."""
    main_path = Path(main_video).resolve()
    out_path = Path(output_mp4).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    main_dur = _probe_duration(main_path)
    cmd = build_ads_splice_ffmpeg_cmd(
        main_video=main_path,
        ad_breaks=ad_breaks,
        output_mp4=out_path,
        width=width,
        height=height,
        fps=fps,
        main_duration_sec=main_dur if main_dur > 0 else None,
        encoder=encoder,
        video_bitrate=video_bitrate,
        audio_bitrate=audio_bitrate,
    )
    emit_progress("render", 88.0, f"Splicing {len(ad_breaks)} Ads Break(s) into {out_path.name}")
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg Ads Breaks splice failed:\n{proc.stderr[-1500:]}")
    emit_progress("render", 100.0, f"Spliced {len(ad_breaks)} ad(s) -> {out_path.name}", output=str(out_path))
    return out_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Splice Ads Breaks video clips into a main video")
    parser.add_argument("main_video", help="Path to main rendered video")
    parser.add_argument("-o", "--output", required=True, help="Output .mp4 path")
    parser.add_argument(
        "--ad",
        action="append",
        required=True,
        help="Ad break spec as '<ad_video_path>@<insert_at_sec>[@<max_dur_sec>]'",
    )
    parser.add_argument("--width", type=int, default=1080)
    parser.add_argument("--height", type=int, default=1920)
    parser.add_argument("--fps", type=int, default=30)
    parser.add_argument("--encoder", default="libx264")
    args = parser.parse_args()

    breaks: List[AdBreak] = []
    for spec in args.ad:
        parts = spec.split("@")
        if len(parts) < 2:
            raise SystemExit(f"Invalid --ad spec '{spec}'. Use path@seconds[@max_duration]")
        breaks.append(
            AdBreak(
                ad_path=parts[0],
                insert_at_sec=float(parts[1]),
                max_duration_sec=float(parts[2]) if len(parts) >= 3 and parts[2] else None,
            )
        )

    out = run_insert_ads(
        main_video=args.main_video,
        ad_breaks=breaks,
        output_mp4=args.output,
        width=args.width,
        height=args.height,
        fps=args.fps,
        encoder=args.encoder,
    )
    print(json.dumps({"status": "ok", "mp4": str(out), "ads_count": len(breaks)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
