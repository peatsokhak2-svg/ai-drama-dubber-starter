"""Advanced FFmpeg Video Effects Engine for AI Drama Pro & CapCut Studio.

Implements all broadcast-ready visual transforms & overlays:
  1. Flip Left/Right (hflip) & Vertical (vflip)
  2. Custom Crop (normalized 0..1 ROI)
  3. Video-as-Border Frame (5 presets): uses the actual video itself blurred/styled
     as the 9:16 border frame around the centered sharp video (`split[fg][bg]`)
  4. 8 Stylish Blur / Hardsub-Cover Presets:
     gaussian_clean, frosted_glass, mosaic_pixel, cinematic_bokeh,
     gradient_shadow, neon_frosted, motion_streak, dual_zone_blur
  5. 6 Animated Logo Overlay Presets:
     float_bob, pulse_glow, slide_bounce, spin_3d, corner_orbit, typewriter_shine
  6. 5 Stylish Sponsors Lower-Third Presets (rendered via ASS/HarfBuzz so Khmer
     Unicode subscripts and vowels shape 100% cleanly in FFmpeg!)
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from pipeline.subtitle_styler import escape_ass_text, hex_to_ass_color, seconds_to_ass_time


BLUR_STYLE_PRESETS: Dict[str, Dict[str, Any]] = {
    "gaussian_clean": {
        "label": "Gaussian Clean",
        "description": "Clean smooth boxblur over Chinese hardsub band",
    },
    "frosted_glass": {
        "label": "Frosted Glass",
        "description": "Translucent frosted glass blur + cool glass sheen & border",
    },
    "mosaic_pixel": {
        "label": "Mosaic Pixel",
        "description": "Crisp censored mosaic tile pixelation",
    },
    "cinematic_bokeh": {
        "label": "Cinematic Bokeh",
        "description": "Deep dreamy Gaussian bokeh with warm film lift",
    },
    "gradient_shadow": {
        "label": "Dark Shadow Bar",
        "description": "Blurred & darkened cinema ribbon so Khmer subs pop",
    },
    "neon_frosted": {
        "label": "Neon Cyan Frost",
        "description": "Frosted blur accented by a sleek glowing cyan neon trim",
    },
    "motion_streak": {
        "label": "Motion Streak",
        "description": "Sleek horizontal directional motion blur sweep",
    },
    "dual_zone_blur": {
        "label": "Dual-Zone (Top + Bottom)",
        "description": "Covers both bottom Chinese subtitles & top logo/watermark simultaneously",
    },
}

VIDEO_BORDER_PRESETS: Dict[str, Dict[str, Any]] = {
    "none": {
        "label": "Full-Screen (No Border)",
        "fg_scale": 1.0,
        "blur_sigma": 0,
        "brightness": 0.0,
        "saturation": 1.0,
        "frame_color": None,
    },
    "soft_mirror_blur": {
        "label": "Live Video Blur Border",
        "fg_scale": 0.84,
        "blur_sigma": 26,
        "brightness": -0.08,
        "saturation": 1.15,
        "frame_color": "white@0.28",
    },
    "dark_ambient_glow": {
        "label": "Dark Ambient Video Glow",
        "fg_scale": 0.82,
        "blur_sigma": 32,
        "brightness": -0.22,
        "saturation": 1.30,
        "frame_color": "0x22D3EE@0.45",
    },
    "double_frame_gold": {
        "label": "VIP Gold Video Frame",
        "fg_scale": 0.80,
        "blur_sigma": 24,
        "brightness": -0.14,
        "saturation": 1.10,
        "frame_color": "0xFACC15@0.85",
    },
    "cinema_letterbox_video": {
        "label": "Cinema Video Border",
        "fg_scale": 0.90,
        "blur_sigma": 20,
        "brightness": -0.26,
        "saturation": 0.85,
        "frame_color": "white@0.18",
    },
}

LOGO_ANIMATION_PRESETS: Dict[str, Dict[str, str]] = {
    "float_bob": {"label": "Float Bob", "description": "Smooth floating vertical wave"},
    "pulse_glow": {"label": "Pulse Breathe", "description": "Rhythmic gentle opacity/glow pulse"},
    "slide_bounce": {"label": "Slide Bounce", "description": "Elastic slide-in from screen edge + gentle sway"},
    "spin_3d": {"label": "3D Shimmer Spin", "description": "Periodic sleek 3D shimmer tilt rotation"},
    "corner_orbit": {"label": "Anti-Reupload Orbit", "description": "Slowly glides across safe margins"},
    "typewriter_shine": {"label": "Glossy Shine Sweep", "description": "Periodic glossy brightness sheen sweep"},
}

SPONSOR_STYLE_PRESETS: Dict[str, Dict[str, Any]] = {
    "glass_cyan_ribbon": {
        "label": "Glass Cyan Ribbon",
        "bg_hex": "#0B1120",
        "bg_opacity": 0.86,
        "accent_hex": "#22D3EE",
        "title_hex": "#FFFFFF",
        "tagline_hex": "#BAE6FD",
        "badge_text": "SPONSOR",
    },
    "luxury_gold_card": {
        "label": "Luxury VIP Gold",
        "bg_hex": "#18130A",
        "bg_opacity": 0.90,
        "accent_hex": "#FACC15",
        "title_hex": "#FEF08A",
        "tagline_hex": "#F8FAFC",
        "badge_text": "VIP PARTNER",
    },
    "breaking_news_ticker": {
        "label": "Drama Promo Ticker",
        "bg_hex": "#1E0910",
        "bg_opacity": 0.90,
        "accent_hex": "#FB7185",
        "title_hex": "#FFFFFF",
        "tagline_hex": "#FDE68A",
        "badge_text": "HOT PROMO",
    },
    "neon_cyber_pill": {
        "label": "Neon Cyber Pill",
        "bg_hex": "#140D2B",
        "bg_opacity": 0.88,
        "accent_hex": "#C084FC",
        "title_hex": "#F5D0FE",
        "tagline_hex": "#67E8F9",
        "badge_text": "OFFICIAL",
    },
    "minimal_clean_bar": {
        "label": "Minimal Studio Bar",
        "bg_hex": "#090D16",
        "bg_opacity": 0.78,
        "accent_hex": "#34D399",
        "title_hex": "#F8FAFC",
        "tagline_hex": "#CBD5E1",
        "badge_text": "PRESENTED BY",
    },
}


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, float(val)))


def build_transform_and_border_chain(
    in_label: str,
    out_label: str,
    width: int,
    height: int,
    effects_cfg: Optional[Dict[str, Any]] = None,
) -> List[str]:
    """Build FFmpeg filtergraph stages for Flip H/V, Custom Crop, and Video-as-Border Frame.

    When `video_border.preset` != 'none', splits the source video (`split[fg][bg]`) so the
    actual video (blurred & color-styled) forms the live 9:16 border frame around the sharp
    centered foreground video!
    """
    cfg = effects_cfg or {}
    pre_ops: List[str] = []

    # 1. Flip Left/Right (hflip) and Vertical (vflip)
    if cfg.get("flip_h"):
        pre_ops.append("hflip")
    if cfg.get("flip_v"):
        pre_ops.append("vflip")

    # 2. Custom Crop (normalized 0..1)
    crop_cfg = cfg.get("crop") or {}
    if crop_cfg.get("enabled"):
        cx = _clamp(crop_cfg.get("x", 0.0), 0.0, 0.90)
        cy = _clamp(crop_cfg.get("y", 0.0), 0.0, 0.90)
        cw = _clamp(crop_cfg.get("w", 1.0), 0.10, 1.0 - cx)
        ch = _clamp(crop_cfg.get("h", 1.0), 0.10, 1.0 - cy)
        pre_ops.append(
            f"crop=w=trunc(iw*{cw:.4f}/2)*2:h=trunc(ih*{ch:.4f}/2)*2:"
            f"x=trunc(iw*{cx:.4f}/2)*2:y=trunc(ih*{cy:.4f}/2)*2"
        )

    border_cfg = cfg.get("video_border") or {}
    preset_name = str(border_cfg.get("preset", "none")).strip().lower()
    preset = VIDEO_BORDER_PRESETS.get(preset_name, VIDEO_BORDER_PRESETS["none"])

    if preset_name == "none" or preset["blur_sigma"] <= 0:
        # Standard full-screen crop/scale
        ops = pre_ops + [
            f"scale={width}:{height}:force_original_aspect_ratio=increase",
            f"crop={width}:{height}",
            "setsar=1",
        ]
        return [f"{in_label}{','.join(ops)}{out_label}"]

    # Video-as-Border Frame: use the actual video itself as the animated blurred border!
    fg_scale = _clamp(border_cfg.get("fg_scale", preset["fg_scale"]), 0.55, 0.96)
    blur_sigma = max(4, min(60, int(border_cfg.get("blur_sigma", preset["blur_sigma"]))))
    brightness = _clamp(border_cfg.get("brightness", preset["brightness"]), -0.5, 0.4)
    saturation = _clamp(border_cfg.get("saturation", preset["saturation"]), 0.2, 2.0)

    fg_w = max(64, int(round(width * fg_scale / 2.0)) * 2)
    fg_h = max(64, int(round(height * fg_scale / 2.0)) * 2)

    stages: List[str] = []
    if pre_ops:
        stages.append(f"{in_label}{','.join(pre_ops)},split=2[vbd_bg_in][vbd_fg_in]")
    else:
        stages.append(f"{in_label}split=2[vbd_bg_in][vbd_fg_in]")

    # Live blurred background border made directly from the source video
    stages.append(
        f"[vbd_bg_in]scale={width}:{height}:force_original_aspect_ratio=increase,"
        f"crop={width}:{height},setsar=1,"
        f"gblur=sigma={blur_sigma},eq=brightness={brightness:.2f}:saturation={saturation:.2f}[vbd_bg]"
    )

    # Sharp centered foreground video (with optional sleek frame border)
    fg_chain = (
        f"[vbd_fg_in]scale={fg_w}:{fg_h}:force_original_aspect_ratio=decrease,setsar=1"
    )
    frame_color = preset.get("frame_color")
    if frame_color:
        fg_chain += f",drawbox=x=0:y=0:w=iw:h=ih:color={frame_color}:t=4"
    fg_chain += "[vbd_fg]"
    stages.append(fg_chain)

    stages.append(f"[vbd_bg][vbd_fg]overlay=(W-w)/2:(H-h)/2:shortest=1{out_label}")
    return stages


def build_blur_filter_chain(
    in_label: str,
    out_label: str,
    width: int,
    height: int,
    blur_cfg: Optional[Dict[str, Any]] = None,
) -> List[str]:
    """Build FFmpeg filtergraph stages for any of the 8 stylish Blur / Hardsub-cover presets."""
    cfg = blur_cfg or {}
    if not cfg.get("enabled"):
        return [f"{in_label}null{out_label}"]

    style = str(cfg.get("style", "frosted_glass")).strip().lower()
    if style not in BLUR_STYLE_PRESETS:
        style = "frosted_glass"

    rx = _clamp(cfg.get("x", 0.04), 0.0, 0.95)
    ry = _clamp(cfg.get("y", 0.78), 0.0, 0.95)
    rw = _clamp(cfg.get("w", 0.92), 0.05, 1.0 - rx)
    rh = _clamp(cfg.get("h", 0.16), 0.04, 1.0 - ry)
    strength = max(4, min(60, int(cfg.get("strength", 24))))

    bx = max(0, int(round(width * rx / 2.0)) * 2)
    by = max(0, int(round(height * ry / 2.0)) * 2)
    bw = max(16, min(width - bx, int(round(width * rw / 2.0)) * 2))
    bh = max(16, min(height - by, int(round(height * rh / 2.0)) * 2))

    def _style_roi_filter(tag: str) -> str:
        if style == "gaussian_clean":
            return f"boxblur={max(4, strength // 2)}:2"
        if style == "frosted_glass":
            return (
                f"gblur=sigma={strength},eq=brightness=0.06:contrast=0.92:saturation=0.85,"
                f"drawbox=x=0:y=0:w=iw:h=ih:color=white@0.22:t=2"
            )
        if style == "mosaic_pixel":
            block = max(8, min(28, strength))
            return (
                f"scale=max(2\\,iw/{block}):max(2\\,ih/{block}):flags=area,"
                f"scale={bw}:{bh}:flags=neighbor"
            )
        if style == "cinematic_bokeh":
            return f"gblur=sigma={min(60, int(strength * 1.4))},eq=contrast=1.08:saturation=1.25"
        if style == "gradient_shadow":
            return (
                f"gblur=sigma={strength},eq=brightness=-0.28:contrast=1.06,"
                f"drawbox=x=0:y=0:w=iw:h=2:color=white@0.18:t=fill"
            )
        if style == "neon_frosted":
            return (
                f"gblur=sigma={strength},eq=brightness=-0.10:saturation=1.18,"
                f"drawbox=x=0:y=0:w=iw:h=ih:color=0x22D3EE@0.85:t=3"
            )
        if style == "motion_streak":
            return f"avgblur=sizeX={min(40, strength + 8)}:sizeY=3,eq=brightness=-0.06"
        # dual_zone_blur uses frosted blur for each zone
        return f"gblur=sigma={strength},eq=brightness=-0.08:saturation=0.9"

    if style == "dual_zone_blur":
        top_h = max(32, int(round(height * 0.09 / 2.0)) * 2)
        top_y = max(0, int(round(height * 0.03 / 2.0)) * 2)
        return [
            f"{in_label}split=3[bl_base][bl_bot_src][bl_top_src]",
            f"[bl_bot_src]crop={bw}:{bh}:{bx}:{by},{_style_roi_filter('bot')}[bl_bot]",
            f"[bl_top_src]crop={bw}:{top_h}:{bx}:{top_y},{_style_roi_filter('top')}[bl_top]",
            f"[bl_base][bl_bot]overlay={bx}:{by}[bl_mid]",
            f"[bl_mid][bl_top]overlay={bx}:{top_y}{out_label}",
        ]

    return [
        f"{in_label}split=2[bl_base][bl_roi_src]",
        f"[bl_roi_src]crop={bw}:{bh}:{bx}:{by},{_style_roi_filter('main')}[bl_roi]",
        f"[bl_base][bl_roi]overlay={bx}:{by}{out_label}",
    ]


def build_logo_overlay_chain(
    base_label: str,
    logo_input_idx: int,
    out_label: str,
    width: int,
    height: int,
    logo_cfg: Optional[Dict[str, Any]] = None,
) -> List[str]:
    """Build FFmpeg animated logo overlay chain (6 animation styles) for PNG/WebP logo."""
    cfg = logo_cfg or {}
    style = str(cfg.get("style", "float_bob")).strip().lower()
    if style not in LOGO_ANIMATION_PRESETS:
        style = "float_bob"

    pos = str(cfg.get("position", "top_right")).strip().lower()
    scale_ratio = _clamp(cfg.get("scale", 0.16), 0.05, 0.45)
    opacity = _clamp(cfg.get("opacity", 0.92), 0.10, 1.0)
    logo_w = max(32, int(round(width * scale_ratio / 2.0)) * 2)
    pad = max(24, int(round(width * 0.035)))

    pos_map = {
        "top_left": (f"{pad}", f"{pad}"),
        "top_right": (f"W-w-{pad}", f"{pad}"),
        "bottom_left": (f"{pad}", f"H-h-{pad * 4}"),
        "bottom_right": (f"W-w-{pad}", f"H-h-{pad * 4}"),
        "center_top": ("(W-w)/2", f"{pad}"),
    }
    base_x, base_y = pos_map.get(pos, pos_map["top_right"])

    logo_ops = [f"scale={logo_w}:-1", "format=rgba"]
    if opacity < 0.99:
        logo_ops.append(f"colorchannelmixer=aa={opacity:.2f}")

    if style == "float_bob":
        x_expr = base_x
        y_expr = f"{base_y}+10*sin(2*PI*t/2.6)"
    elif style == "pulse_glow":
        logo_ops.append(f"geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*(0.78+0.22*sin(2*PI*t/1.8))'")
        x_expr = base_x
        y_expr = base_y
    elif style == "slide_bounce":
        x_expr = f"if(lt(t,0.9),W-((W-({base_x}))*sin(PI*t/1.8)),({base_x})+6*sin(2*PI*t/3.2))"
        y_expr = base_y
    elif style == "spin_3d":
        logo_ops.append("rotate='0.14*sin(2*PI*t/3.0)':c=none:ow=rotw(iw):oh=roth(ih)")
        x_expr = base_x
        y_expr = f"{base_y}+5*cos(2*PI*t/3.0)"
    elif style == "corner_orbit":
        x_expr = f"{pad}+(W-w-{pad * 2})*(0.5+0.5*sin(2*PI*t/14.0))"
        y_expr = f"{pad}+18*sin(2*PI*t/3.5)"
    else:  # typewriter_shine
        logo_ops.append("eq=brightness='0.18*max(0,sin(2*PI*t/2.4))'")
        x_expr = base_x
        y_expr = base_y

    return [
        f"[{logo_input_idx}:v]{','.join(logo_ops)}[logo_fx]",
        f"{base_label}[logo_fx]overlay=x='{x_expr}':y='{y_expr}':shortest=1{out_label}",
    ]


def build_sponsor_lower_third_ass(
    sponsor_cfg: Dict[str, Any],
    total_duration_sec: float = 60.0,
    play_res_x: int = 1080,
    play_res_y: int = 1920,
    logo_text_badge: Optional[Dict[str, Any]] = None,
) -> str:
    """Generate an ASS overlay file for stylish Sponsors Lower-Third (+ optional text logo badge).

    Using ASS (libass + HarfBuzz) guarantees 100% crisp Khmer Unicode shaping for sponsor
    names and Khmer call-to-action taglines, plus smooth \\move slide-in and \\fad transitions.
    """
    style_key = str(sponsor_cfg.get("style", "glass_cyan_ribbon")).strip().lower()
    preset = SPONSOR_STYLE_PRESETS.get(style_key, SPONSOR_STYLE_PRESETS["glass_cyan_ribbon"])

    sponsor_name = escape_ass_text(str(sponsor_cfg.get("sponsor_name", "VIP Sponsor")).strip() or "VIP Sponsor")
    tagline = escape_ass_text(str(sponsor_cfg.get("tagline", "")).strip())
    badge_text = escape_ass_text(str(sponsor_cfg.get("badge_text") or preset["badge_text"]))

    start_sec = max(0.0, float(sponsor_cfg.get("start_sec", 4.0)))
    dur_sec = max(1.5, float(sponsor_cfg.get("duration_sec", 7.0)))
    repeat_every = float(sponsor_cfg.get("repeat_every_sec", 45.0))
    total_dur = max(start_sec + dur_sec, float(total_duration_sec))

    bg_color = hex_to_ass_color(preset["bg_hex"], opacity=float(preset["bg_opacity"]))
    accent_color = hex_to_ass_color(preset["accent_hex"], opacity=1.0)
    title_color = hex_to_ass_color(preset["title_hex"], opacity=1.0)
    tagline_color = hex_to_ass_color(preset["tagline_hex"], opacity=1.0)
    outline_dark = hex_to_ass_color("#050814", opacity=0.9)

    box_w = int(round(play_res_x * 0.78))
    box_h = 138
    margin_x = int(round(play_res_x * 0.05))
    # Lower-third sits neatly above safe subtitle zone (around 68% down on 9:16)
    base_y = int(round(play_res_y * 0.67))
    start_x_off = -box_w - 40

    header = "\n".join(
        [
            "[Script Info]",
            "ScriptType: v4.00+",
            "WrapStyle: 2",
            "ScaledBorderAndShadow: yes",
            f"PlayResX: {play_res_x}",
            f"PlayResY: {play_res_y}",
            "Title: AI Drama Pro Sponsors Lower-Third & Animated Badge",
            "",
            "[V4+ Styles]",
            (
                "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, "
                "OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, "
                "ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
                "Alignment, MarginL, MarginR, MarginV, Encoding"
            ),
            f"Style: SponsorBg,Arial,20,{bg_color},{bg_color},{accent_color},&H00000000,0,0,0,0,100,100,0,0,1,2,0,7,0,0,0,1",
            f"Style: SponsorAccent,Arial,20,{accent_color},{accent_color},{accent_color},&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1",
            f"Style: SponsorBadge,Arial,22,{bg_color},{bg_color},{accent_color},&H00000000,-1,0,0,0,100,100,1,0,1,0,0,7,0,0,0,1",
            f"Style: SponsorTitle,Khmer OS Battambang,38,{title_color},{title_color},{outline_dark},&H80000000,-1,0,0,0,100,100,0,0,1,2,1,7,0,0,0,1",
            f"Style: SponsorTag,Khmer OS Battambang,26,{tagline_color},{tagline_color},{outline_dark},&H80000000,0,0,0,0,100,100,0,0,1,1.5,1,7,0,0,0,1",
            f"Style: LogoBadge,Khmer OS Battambang,30,{title_color},{accent_color},{outline_dark},&H64000000,-1,0,0,0,100,100,0,0,1,2.5,2,9,40,40,48,1",
            "",
            "[Events]",
            "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
        ]
    )

    events: List[str] = []

    if sponsor_cfg.get("enabled", True):
        occurrences: List[Tuple[float, float]] = []
        cursor = start_sec
        while cursor < total_dur:
            occurrences.append((cursor, min(total_dur, cursor + dur_sec)))
            if repeat_every <= 0:
                break
            cursor += repeat_every
            if len(occurrences) >= 24:
                break

        # ASS vector drawing for background card & left accent bar
        bg_draw = f"m 0 0 l {box_w} 0 l {box_w} {box_h} l 0 {box_h}"
        accent_draw = f"m 0 0 l 12 0 l 12 {box_h} l 0 {box_h}"
        pill_draw = "m 0 0 l 165 0 l 165 30 l 0 30"

        for s_t, e_t in occurrences:
            s_ass = seconds_to_ass_time(s_t)
            e_ass = seconds_to_ass_time(e_t)
            anim_bg = f"{{\\an7\\move({start_x_off},{base_y},{margin_x},{base_y},0,420)\\fad(280,380)\\p1}}{bg_draw}{{\\p0}}"
            anim_acc = f"{{\\an7\\move({start_x_off},{base_y},{margin_x},{base_y},0,420)\\fad(280,380)\\p1}}{accent_draw}{{\\p0}}"
            anim_pill = f"{{\\an7\\move({start_x_off + 28},{base_y + 14},{margin_x + 28},{base_y + 14},0,460)\\fad(300,380)\\p1}}{pill_draw}{{\\p0}}"
            anim_badge = f"{{\\an7\\move({start_x_off + 38},{base_y + 17},{margin_x + 38},{base_y + 17},0,460)\\fad(300,380)}}{badge_text}"
            anim_title = f"{{\\an7\\move({start_x_off + 28},{base_y + 48},{margin_x + 28},{base_y + 48},0,500)\\fad(320,380)}}{sponsor_name}"

            events.append(f"Dialogue: 10,{s_ass},{e_ass},SponsorBg,,0,0,0,,{anim_bg}")
            events.append(f"Dialogue: 11,{s_ass},{e_ass},SponsorAccent,,0,0,0,,{anim_acc}")
            events.append(f"Dialogue: 12,{s_ass},{e_ass},SponsorAccent,,0,0,0,,{anim_pill}")
            events.append(f"Dialogue: 13,{s_ass},{e_ass},SponsorBadge,,0,0,0,,{anim_badge}")
            events.append(f"Dialogue: 14,{s_ass},{e_ass},SponsorTitle,,0,0,0,,{anim_title}")
            if tagline:
                anim_tag = f"{{\\an7\\move({start_x_off + 28},{base_y + 94},{margin_x + 28},{base_y + 94},0,540)\\fad(340,380)}}{tagline}"
                events.append(f"Dialogue: 14,{s_ass},{e_ass},SponsorTag,,0,0,0,,{anim_tag}")

    # Optional animated text logo watermark when user enables logo without a PNG file
    if logo_text_badge and logo_text_badge.get("enabled") and not logo_text_badge.get("image_path"):
        l_text = escape_ass_text(str(logo_text_badge.get("text", "M4U KHMER PRO")).strip())
        if l_text:
            s_ass = seconds_to_ass_time(0.0)
            e_ass = seconds_to_ass_time(total_dur)
            events.append(
                f"Dialogue: 15,{s_ass},{e_ass},LogoBadge,,0,0,0,,{{\\fad(400,400)\\t(0,600,\\fscx104\\fscy104)\\t(600,1200,\\fscx100\\fscy100)}}{l_text}"
            )

    return header + "\n" + "\n".join(events) + "\n"


def write_sponsor_overlay_ass(
    sponsor_cfg: Dict[str, Any],
    output_ass: Path,
    total_duration_sec: float = 60.0,
    play_res_x: int = 1080,
    play_res_y: int = 1920,
    logo_text_badge: Optional[Dict[str, Any]] = None,
) -> Optional[Path]:
    """Write Sponsor Lower-Third / Text-Logo ASS overlay to disk if enabled."""
    has_sponsor = bool(sponsor_cfg and sponsor_cfg.get("enabled"))
    has_text_logo = bool(logo_text_badge and logo_text_badge.get("enabled") and not logo_text_badge.get("image_path"))
    if not has_sponsor and not has_text_logo:
        return None

    content = build_sponsor_lower_third_ass(
        sponsor_cfg=sponsor_cfg or {"enabled": False},
        total_duration_sec=total_duration_sec,
        play_res_x=play_res_x,
        play_res_y=play_res_y,
        logo_text_badge=logo_text_badge,
    )
    output_ass.parent.mkdir(parents=True, exist_ok=True)
    part = output_ass.with_suffix(".ass.part")
    part.write_text(content, encoding="utf-8")
    part.replace(output_ass)
    return output_ass
