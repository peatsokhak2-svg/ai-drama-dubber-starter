"""Khmer Vertical 9:16 Subtitle Burn-In Styler (SRT -> Styled ASS).

Generates broadcast-quality Advanced SubStation Alpha (.ass) subtitles calibrated
for 1080x1920 vertical short dramas (TikTok / Reels / YouTube Shorts) with safe
bottom margins and Khmer Unicode font rendering.

Built-in presets:
  - m4u_drama    : Bold white with thick dark outline + drop shadow (default)
  - neon_amber   : Golden amber (#FBBF24) with deep navy outline
  - tiktok_box   : White text inside semi-transparent dark box (BorderStyle=3)
  - cinema_clean : Crisp white with subtle outline and lower-third placement
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

from pipeline.srt_utils import SubtitleItem, parse_srt_file, timecode_to_seconds


@dataclass
class SubtitleStyle:
    name: str = "m4u_drama"
    font_name: str = "Khmer OS Battambang"
    font_size: int = 58
    primary_color: str = "#FFFFFF"
    outline_color: str = "#090D1A"
    back_color: str = "#000000"
    back_opacity: float = 0.65  # 0.0 (transparent) .. 1.0 (opaque)
    bold: bool = True
    border_style: int = 1       # 1 = Outline + Shadow, 3 = Opaque Box
    outline: float = 4.5
    shadow: float = 2.5
    alignment: int = 2          # 2 = Bottom Center (numpad layout)
    margin_l: int = 64
    margin_r: int = 64
    margin_v: int = 240         # Safe zone above TikTok/Reels controls


SUBTITLE_PRESETS: Dict[str, SubtitleStyle] = {
    "m4u_drama": SubtitleStyle(
        name="m4u_drama",
        font_name="Khmer OS Battambang",
        font_size=58,
        primary_color="#FFFFFF",
        outline_color="#090D1A",
        back_color="#000000",
        back_opacity=0.55,
        bold=True,
        border_style=1,
        outline=4.5,
        shadow=2.5,
        alignment=2,
        margin_v=240,
    ),
    "neon_amber": SubtitleStyle(
        name="neon_amber",
        font_name="Khmer OS Battambang",
        font_size=60,
        primary_color="#FBBF24",
        outline_color="#090D1A",
        back_color="#000000",
        back_opacity=0.60,
        bold=True,
        border_style=1,
        outline=4.8,
        shadow=3.0,
        alignment=2,
        margin_v=240,
    ),
    "tiktok_box": SubtitleStyle(
        name="tiktok_box",
        font_name="Khmer OS Battambang",
        font_size=54,
        primary_color="#FFFFFF",
        outline_color="#0A0F1E",
        back_color="#0A0F1E",
        back_opacity=0.72,
        bold=True,
        border_style=3,
        outline=14.0,
        shadow=0.0,
        alignment=2,
        margin_v=250,
    ),
    "cinema_clean": SubtitleStyle(
        name="cinema_clean",
        font_name="Noto Sans Khmer",
        font_size=52,
        primary_color="#F8FAFC",
        outline_color="#111827",
        back_color="#000000",
        back_opacity=0.45,
        bold=False,
        border_style=1,
        outline=2.5,
        shadow=2.0,
        alignment=2,
        margin_v=160,
    ),
}


def hex_to_ass_color(hex_rgb: str, opacity: float = 1.0) -> str:
    """Convert '#RRGGBB' + opacity (0..1) into ASS '&HAABBGGRR' format."""
    cleaned = hex_rgb.strip().lstrip("#")
    if len(cleaned) != 6:
        raise ValueError(f"Expected #RRGGBB hex color, got '{hex_rgb}'")
    r = cleaned[0:2].upper()
    g = cleaned[2:4].upper()
    b = cleaned[4:6].upper()
    # In ASS, alpha 00 = fully opaque, FF = fully transparent
    alpha_int = max(0, min(255, int(round((1.0 - max(0.0, min(1.0, opacity))) * 255))))
    return f"&H{alpha_int:02X}{b}{g}{r}"


def seconds_to_ass_time(sec: float) -> str:
    """Convert float seconds to ASS timestamp 'H:MM:SS.cc' (centiseconds)."""
    total_cs = max(0, int(round(sec * 100)))
    hours, rem = divmod(total_cs, 360_000)
    minutes, rem = divmod(rem, 6_000)
    seconds, cs = divmod(rem, 100)
    return f"{hours}:{minutes:02d}:{seconds:02d}.{cs:02d}"


def resolve_subtitle_style(
    preset: Optional[str] = None,
    overrides: Optional[Dict[str, Any]] = None,
) -> SubtitleStyle:
    """Resolve a named preset and apply optional config.json overrides."""
    preset_key = (preset or "m4u_drama").strip().lower()
    base = SUBTITLE_PRESETS.get(preset_key, SUBTITLE_PRESETS["m4u_drama"])
    merged = asdict(base)
    if overrides:
        for k, v in overrides.items():
            if k in merged and v is not None:
                merged[k] = v
    return SubtitleStyle(**merged)


def escape_ass_text(text: str) -> str:
    """Escape braces and convert newlines to ASS hard breaks (\\N)."""
    cleaned = text.replace("{", r"\{").replace("}", r"\}")
    lines = [ln.strip() for ln in cleaned.splitlines() if ln.strip()]
    return r"\N".join(lines)


def build_ass_content(
    items: List[SubtitleItem],
    style: SubtitleStyle,
    play_res_x: int = 1080,
    play_res_y: int = 1920,
) -> str:
    """Render SubtitleItem list into a complete .ass document."""
    primary = hex_to_ass_color(style.primary_color, opacity=1.0)
    secondary = hex_to_ass_color(style.primary_color, opacity=1.0)
    if style.border_style == 3:
        # In BorderStyle=3, OutlineColour controls the opaque box fill color & alpha
        outline = hex_to_ass_color(style.back_color, opacity=style.back_opacity)
        back = hex_to_ass_color(style.back_color, opacity=style.back_opacity)
    else:
        outline = hex_to_ass_color(style.outline_color, opacity=1.0)
        back = hex_to_ass_color(style.back_color, opacity=style.back_opacity)

    bold_flag = -1 if style.bold else 0

    header = "\n".join(
        [
            "[Script Info]",
            "ScriptType: v4.00+",
            "WrapStyle: 0",
            "ScaledBorderAndShadow: yes",
            f"PlayResX: {play_res_x}",
            f"PlayResY: {play_res_y}",
            "Title: AI Drama Dubber Khmer Subtitles",
            "",
            "[V4+ Styles]",
            (
                "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, "
                "OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, "
                "ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
                "Alignment, MarginL, MarginR, MarginV, Encoding"
            ),
            (
                f"Style: Default,{style.font_name},{style.font_size},"
                f"{primary},{secondary},{outline},{back},"
                f"{bold_flag},0,0,0,100,100,0,0,"
                f"{style.border_style},{style.outline:.1f},{style.shadow:.1f},"
                f"{style.alignment},{style.margin_l},{style.margin_r},{style.margin_v},1"
            ),
            "",
            "[Events]",
            "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
        ]
    )

    events: List[str] = []
    for it in items:
        start_ass = seconds_to_ass_time(timecode_to_seconds(it.start))
        end_ass = seconds_to_ass_time(timecode_to_seconds(it.end))
        text_ass = escape_ass_text(it.text)
        if text_ass:
            events.append(f"Dialogue: 0,{start_ass},{end_ass},Default,,0,0,0,,{text_ass}")

    return header + "\n" + "\n".join(events) + "\n"


def srt_to_styled_ass(
    input_srt: str | Path,
    output_ass: Optional[str | Path] = None,
    preset: Optional[str] = None,
    style_overrides: Optional[Dict[str, Any]] = None,
    play_res_x: int = 1080,
    play_res_y: int = 1920,
) -> Path:
    """Convert an .srt file into a styled .ass subtitle file ready for FFmpeg burn-in."""
    srt_path = Path(input_srt).resolve()
    items, _ = parse_srt_file(srt_path)
    style = resolve_subtitle_style(preset=preset, overrides=style_overrides)
    ass_text = build_ass_content(items, style, play_res_x=play_res_x, play_res_y=play_res_y)

    out_path = Path(output_ass) if output_ass else srt_path.with_suffix(".ass")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    part = out_path.with_suffix(".ass.part")
    part.write_text(ass_text, encoding="utf-8")
    part.replace(out_path)
    return out_path
