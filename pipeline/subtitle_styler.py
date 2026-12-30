r"""Khmer Vertical 9:16 Subtitle Burn-In & Mouth-Synced Karaoke Styler (SRT -> Styled ASS).

Generates broadcast-quality Advanced SubStation Alpha (.ass) subtitles calibrated
for 1080x1920 vertical short dramas (TikTok / Reels / YouTube Shorts) with HarfBuzz
Khmer Unicode shaping and mouth-synced word-by-word karaoke highlighting (\kf).

10 Built-in Presets:
  1. karaoke_gold_pop    : White -> Gold (#FACC15) mouth-synced word highlight + pop bounce
  2. karaoke_cyan_box    : White -> Electric Cyan (#22D3EE) highlight inside dark pill box
  3. karaoke_emerald_glow: White -> Emerald Mint (#34D399) glowing karaoke highlight
  4. karaoke_fire_red    : Crisp Cream -> Fiery Rose/Gold (#FB7185) intense action drama highlight
  5. hormozi_viral       : Bold TikTok/Reels viral Neon Green (#4ADE80) high-impact karaoke
  6. royal_purple        : Violet (#C084FC) luxury romance glow highlight
  7. m4u_drama           : Classic M4U bold white with thick dark outline + drop shadow
  8. neon_amber          : Golden amber (#FBBF24) with deep navy outline
  9. tiktok_box          : White text inside semi-transparent dark box (BorderStyle=3)
 10. cinema_clean        : Crisp white with subtle outline and lower-third placement
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

from pipeline.srt_utils import SubtitleItem, parse_srt_file, timecode_to_seconds


@dataclass
class SubtitleStyle:
    name: str = "karaoke_gold_pop"
    font_name: str = "Khmer OS Battambang"
    font_size: int = 58
    primary_color: str = "#FFFFFF"
    highlight_color: str = "#FACC15"  # Highlighted word color during karaoke sweep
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
    karaoke_word_sync: bool = False
    pop_animation: bool = False


SUBTITLE_PRESETS: Dict[str, SubtitleStyle] = {
    "karaoke_gold_pop": SubtitleStyle(
        name="karaoke_gold_pop",
        font_name="Khmer OS Battambang",
        font_size=60,
        primary_color="#FFFFFF",
        highlight_color="#FACC15",
        outline_color="#090D1A",
        back_color="#000000",
        back_opacity=0.60,
        bold=True,
        border_style=1,
        outline=5.0,
        shadow=3.0,
        alignment=2,
        margin_v=245,
        karaoke_word_sync=True,
        pop_animation=True,
    ),
    "karaoke_cyan_box": SubtitleStyle(
        name="karaoke_cyan_box",
        font_name="Khmer OS Battambang",
        font_size=56,
        primary_color="#E2E8F0",
        highlight_color="#22D3EE",
        outline_color="#0B1120",
        back_color="#0B1120",
        back_opacity=0.76,
        bold=True,
        border_style=3,
        outline=14.0,
        shadow=0.0,
        alignment=2,
        margin_v=250,
        karaoke_word_sync=True,
        pop_animation=True,
    ),
    "karaoke_emerald_glow": SubtitleStyle(
        name="karaoke_emerald_glow",
        font_name="Khmer OS Battambang",
        font_size=58,
        primary_color="#F8FAFC",
        highlight_color="#34D399",
        outline_color="#064E3B",
        back_color="#022C22",
        back_opacity=0.65,
        bold=True,
        border_style=1,
        outline=4.8,
        shadow=3.0,
        alignment=2,
        margin_v=245,
        karaoke_word_sync=True,
        pop_animation=True,
    ),
    "karaoke_fire_red": SubtitleStyle(
        name="karaoke_fire_red",
        font_name="Khmer OS Battambang",
        font_size=62,
        primary_color="#FFF7ED",
        highlight_color="#FB7185",
        outline_color="#4C0519",
        back_color="#1F040C",
        back_opacity=0.70,
        bold=True,
        border_style=1,
        outline=5.2,
        shadow=3.2,
        alignment=2,
        margin_v=245,
        karaoke_word_sync=True,
        pop_animation=True,
    ),
    "hormozi_viral": SubtitleStyle(
        name="hormozi_viral",
        font_name="Khmer OS Battambang",
        font_size=64,
        primary_color="#FFFFFF",
        highlight_color="#4ADE80",
        outline_color="#000000",
        back_color="#000000",
        back_opacity=0.80,
        bold=True,
        border_style=1,
        outline=6.0,
        shadow=3.5,
        alignment=2,
        margin_v=280,
        karaoke_word_sync=True,
        pop_animation=True,
    ),
    "royal_purple": SubtitleStyle(
        name="royal_purple",
        font_name="Khmer OS Battambang",
        font_size=58,
        primary_color="#FAF5FF",
        highlight_color="#C084FC",
        outline_color="#2E1065",
        back_color="#1E1B4B",
        back_opacity=0.65,
        bold=True,
        border_style=1,
        outline=4.8,
        shadow=2.8,
        alignment=2,
        margin_v=240,
        karaoke_word_sync=True,
        pop_animation=False,
    ),
    "m4u_drama": SubtitleStyle(
        name="m4u_drama",
        font_name="Khmer OS Battambang",
        font_size=58,
        primary_color="#FFFFFF",
        highlight_color="#FFFFFF",
        outline_color="#090D1A",
        back_color="#000000",
        back_opacity=0.55,
        bold=True,
        border_style=1,
        outline=4.5,
        shadow=2.5,
        alignment=2,
        margin_v=240,
        karaoke_word_sync=False,
        pop_animation=False,
    ),
    "neon_amber": SubtitleStyle(
        name="neon_amber",
        font_name="Khmer OS Battambang",
        font_size=60,
        primary_color="#FBBF24",
        highlight_color="#FDE047",
        outline_color="#090D1A",
        back_color="#000000",
        back_opacity=0.60,
        bold=True,
        border_style=1,
        outline=4.8,
        shadow=3.0,
        alignment=2,
        margin_v=240,
        karaoke_word_sync=False,
        pop_animation=False,
    ),
    "tiktok_box": SubtitleStyle(
        name="tiktok_box",
        font_name="Khmer OS Battambang",
        font_size=54,
        primary_color="#FFFFFF",
        highlight_color="#38BDF8",
        outline_color="#0A0F1E",
        back_color="#0A0F1E",
        back_opacity=0.72,
        bold=True,
        border_style=3,
        outline=14.0,
        shadow=0.0,
        alignment=2,
        margin_v=250,
        karaoke_word_sync=False,
        pop_animation=False,
    ),
    "cinema_clean": SubtitleStyle(
        name="cinema_clean",
        font_name="Noto Sans Khmer",
        font_size=52,
        primary_color="#F8FAFC",
        highlight_color="#F8FAFC",
        outline_color="#111827",
        back_color="#000000",
        back_opacity=0.45,
        bold=False,
        border_style=1,
        outline=2.5,
        shadow=2.0,
        alignment=2,
        margin_v=160,
        karaoke_word_sync=False,
        pop_animation=False,
    ),
}

# Khmer orthographic syllable cluster: base consonant + optional coeng+subscript + dependent vowels/signs
_KHMER_CLUSTER_RE = re.compile(
    r"[\u1780-\u17B3](?:\u17D2[\u1780-\u17B3])*[\u17B4-\u17D1\u17D3\u17DD]*|[^\s\u200b]+"
)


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
    preset_key = (preset or "karaoke_gold_pop").strip().lower()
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


def split_khmer_karaoke_tokens(text: str) -> List[str]:
    """Split a Khmer/multilingual subtitle line into mouth-synced karaoke tokens.

    Preserves spaces/ZWSP when present; when Khmer text has no spaces, groups
    2 orthographic consonant-clusters per beat so coeng subscripts are never split.
    """
    cleaned = text.strip()
    if not cleaned:
        return []

    # First check explicit spaces or zero-width spaces
    raw_words = [w for w in re.split(r"([\s\u200b]+)", cleaned) if w]
    non_space_words = [w for w in raw_words if w.strip() and w != "\u200b"]

    if len(non_space_words) >= 3:
        # Attach trailing space to preceding token so ASS spacing stays exact
        tokens: List[str] = []
        for piece in raw_words:
            if piece.strip() == "" or piece == "\u200b":
                if tokens:
                    tokens[-1] += piece
            else:
                tokens.append(piece)
        return tokens

    # No/few spaces (typical Khmer prose): segment into safe Khmer syllable clusters (2 clusters/beat)
    tokens = []
    for piece in raw_words:
        if piece.strip() == "" or piece == "\u200b":
            if tokens:
                tokens[-1] += piece
            continue
        clusters = _KHMER_CLUSTER_RE.findall(piece)
        if len(clusters) <= 2:
            tokens.append(piece)
        else:
            step = 2
            for i in range(0, len(clusters), step):
                tokens.append("".join(clusters[i : i + step]))
    return tokens or [cleaned]


def format_karaoke_ass_line(
    text: str,
    duration_sec: float,
    style: SubtitleStyle,
) -> str:
    """Build ASS line with mouth-synced \\kf karaoke timing + optional entrance pop."""
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if not lines:
        return ""

    total_cs = max(20, int(round(max(0.2, duration_sec) * 100)))
    line_tokens = [split_khmer_karaoke_tokens(ln) for ln in lines]
    all_tokens = [tok for group in line_tokens for tok in group]
    if not all_tokens:
        return escape_ass_text(text)

    # Distribute centiseconds proportionally to token visible character weight
    weights = [max(1, len(tok.strip())) for tok in all_tokens]
    total_weight = sum(weights)
    allocated: List[int] = []
    remaining_cs = total_cs
    for idx, w in enumerate(weights):
        if idx == len(weights) - 1:
            cs = max(4, remaining_cs)
        else:
            cs = max(4, int(round((w / total_weight) * total_cs)))
            cs = min(cs, max(4, remaining_cs - 4 * (len(weights) - 1 - idx)))
        allocated.append(cs)
        remaining_cs -= cs

    # Entrance pop animation tag (fast elastic pop 92% -> 104% -> 100%)
    prefix = ""
    if style.pop_animation:
        prefix = r"{\fscx94\fscy94\t(0,90,\fscx105\fscy105)\t(90,190,\fscx100\fscy100)}"

    ass_lines: List[str] = []
    cursor = 0
    for group in line_tokens:
        parts: List[str] = []
        for tok in group:
            cs = allocated[cursor]
            cursor += 1
            safe_tok = tok.replace("{", r"\{").replace("}", r"\}")
            parts.append(f"{{\\kf{cs}}}{safe_tok}")
        ass_lines.append("".join(parts))

    return prefix + r"\N".join(ass_lines)


def build_ass_content(
    items: List[SubtitleItem],
    style: SubtitleStyle,
    play_res_x: int = 1080,
    play_res_y: int = 1920,
) -> str:
    """Render SubtitleItem list into a complete .ass document (with optional Karaoke \\kf)."""
    if style.karaoke_word_sync:
        # In ASS karaoke: PrimaryColour = highlighted/spoken color, SecondaryColour = upcoming base color
        primary = hex_to_ass_color(style.highlight_color, opacity=1.0)
        secondary = hex_to_ass_color(style.primary_color, opacity=1.0)
    else:
        primary = hex_to_ass_color(style.primary_color, opacity=1.0)
        secondary = hex_to_ass_color(style.highlight_color or style.primary_color, opacity=1.0)

    if style.border_style == 3:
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
            "Title: AI Drama Dubber Khmer Karaoke Subtitles",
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
        s_sec = timecode_to_seconds(it.start)
        e_sec = timecode_to_seconds(it.end)
        start_ass = seconds_to_ass_time(s_sec)
        end_ass = seconds_to_ass_time(e_sec)
        if style.karaoke_word_sync:
            text_ass = format_karaoke_ass_line(it.text, max(0.2, e_sec - s_sec), style)
        else:
            text_ass = escape_ass_text(it.text)
            if style.pop_animation and text_ass:
                text_ass = r"{\fscx95\fscy95\t(0,110,\fscx100\fscy100)}" + text_ass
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
