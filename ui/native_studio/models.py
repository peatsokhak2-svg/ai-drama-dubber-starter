"""Pure-Python Data Models & State Operations for Native PySide6 CapCut × AI Drama Studio.

Zero GUI dependency so all timeline edits (Split, Trim, Move, Duplicate, Undo/Redo,
Khmer Validation Gate, SRT/ASS/FFmpeg Project Export) are 100% unit-testable headless.
"""

from __future__ import annotations

import copy
import json
import uuid
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from pipeline.khmer_gate import validate_khmer_line
from pipeline.srt_utils import SubtitleItem, parse_srt_file, seconds_to_timecode, write_srt_file
from pipeline.subtitle_styler import build_ass_content, resolve_subtitle_style


@dataclass
class NativeVideoClip:
    id: str
    name: str
    src: str
    start: float = 0.0
    trim_start: float = 0.0
    trim_end: float = 6.0
    speed: float = 1.0
    scale: int = 100
    opacity: int = 100
    filter_preset: str = "none"
    brightness: float = 0.0
    contrast: float = 1.0
    saturation: float = 1.0

    @property
    def duration(self) -> float:
        return max(0.2, (self.trim_end - self.trim_start) / max(0.25, self.speed))

    @property
    def end(self) -> float:
        return self.start + self.duration


@dataclass
class NativeCaption:
    id: int
    start: float
    end: float
    text: str
    zh: str = ""
    voice: str = "km-KH-PisethNeural"
    atempo: float = 1.0

    @property
    def duration(self) -> float:
        return max(0.15, self.end - self.start)


@dataclass
class NativeFxClip:
    id: str
    label: str
    start: float
    end: float
    kind: str = "sticker"


@dataclass
class NativeStudioProject:
    name: str = "Ep01_SecretContract_KhmerDub"
    aspect_ratio: str = "9:16"
    fps: int = 30
    video_clips: List[NativeVideoClip] = field(default_factory=list)
    captions: List[NativeCaption] = field(default_factory=list)
    fx_clips: List[NativeFxClip] = field(default_factory=list)
    vo_wav: Optional[str] = None
    burn_subtitles: bool = True
    subtitle_preset: str = "m4u_drama"
    font_size: int = 58
    margin_v: int = 240
    bg_volume: float = 0.18
    vo_volume: float = 1.0
    ducking_enabled: bool = True
    ducking_threshold: float = 0.03
    ducking_ratio: float = 8.0
    ducking_attack: float = 20.0
    ducking_release: float = 250.0
    video_bitrate: str = "8000k"
    encoder: Optional[str] = None

    def total_duration(self) -> float:
        mx = 10.0
        for c in self.video_clips:
            mx = max(mx, c.end)
        for cap in self.captions:
            mx = max(mx, cap.end + 0.5)
        return mx

    def active_video_clip_at(self, t: float) -> Optional[NativeVideoClip]:
        for c in self.video_clips:
            if c.start <= t < c.end:
                return c
        return None

    def active_caption_at(self, t: float) -> Optional[NativeCaption]:
        for cap in self.captions:
            if cap.start <= t <= cap.end:
                return cap
        return None

    def to_exporter_dict(self) -> Dict[str, Any]:
        """Serialize to the exact schema consumed by pipeline/studio_exporter.py."""
        return {
            "name": self.name,
            "aspect_ratio": self.aspect_ratio,
            "fps": self.fps,
            "video_clips": [
                {
                    "id": c.id,
                    "src": c.src,
                    "trim_start": c.trim_start,
                    "trim_end": c.trim_end,
                    "timeline_start": c.start,
                    "speed": c.speed,
                    "filter_preset": c.filter_preset,
                    "brightness": c.brightness,
                    "contrast": c.contrast,
                    "saturation": c.saturation,
                }
                for c in sorted(self.video_clips, key=lambda x: x.start)
            ],
            "vo_wav": self.vo_wav,
            "captions": [asdict(cap) for cap in sorted(self.captions, key=lambda x: x.start)],
            "burn_subtitles": self.burn_subtitles,
            "subtitle_preset": self.subtitle_preset,
            "subtitle_overrides": {
                "font_size": self.font_size,
                "margin_v": self.margin_v,
            },
            "bg_volume": self.bg_volume,
            "vo_volume": self.vo_volume,
            "ducking_enabled": self.ducking_enabled,
            "ducking": {
                "threshold": self.ducking_threshold,
                "ratio": self.ducking_ratio,
                "attack": self.ducking_attack,
                "release": self.ducking_release,
            },
            "video_bitrate": self.video_bitrate,
            "audio_bitrate": "192k",
            "encoder": self.encoder,
        }


class NativeStudioController:
    """Undo/Redo-capable state controller for the Native PySide6 CapCut Studio."""

    def __init__(self, project: Optional[NativeStudioProject] = None) -> None:
        self.project: NativeStudioProject = project or self.create_sample_project()
        self.undo_stack: List[NativeStudioProject] = []
        self.redo_stack: List[NativeStudioProject] = []

    @staticmethod
    def create_sample_project() -> NativeStudioProject:
        return NativeStudioProject(
            name="Ep01_SecretContract_KhmerDub",
            video_clips=[
                NativeVideoClip(id="v_1", name="Scene 1 · Boardroom", src="Ep01_Scene1.mp4", start=0.0, trim_start=0.0, trim_end=6.0, filter_preset="teal_orange"),
                NativeVideoClip(id="v_2", name="Scene 2 · 30M Contract", src="Ep01_Scene2.mp4", start=6.0, trim_start=0.0, trim_end=5.5, filter_preset="teal_orange"),
                NativeVideoClip(id="v_3", name="Scene 3 · Cliffhanger", src="Ep01_Scene3.mp4", start=11.5, trim_start=0.0, trim_end=4.5, filter_preset="warm_romance"),
            ],
            captions=[
                NativeCaption(id=1, start=0.8, end=3.4, zh="老板，这份合同三千万！", text="ថៅកែ កិច្ចសន្យានេះតម្លៃបីសិបលាន!", voice="km-KH-PisethNeural", atempo=1.18),
                NativeCaption(id=2, start=3.8, end=6.4, zh="陈总，林凡已经在外面等您了。", text="ថៅកែ ចិន លីន ហ្វាន កំពុងរង់ចាំលោកនៅខាងក្រៅហើយ។", voice="km-KH-SreymomNeural", atempo=1.24),
                NativeCaption(id=3, start=6.8, end=9.8, zh="告诉他，没有我的允许不准进来！", text="ប្រាប់គេទៅ គ្មានការអនុញ្ញាតពីខ្ញុំ ហាមចូលដាច់ខាត!", voice="km-KH-PisethNeural", atempo=1.05),
                NativeCaption(id=4, start=10.4, end=14.2, zh="可是苏晴小姐说，这是最后一次机会。", text="ប៉ុន្តែអ្នកនាង ស៊ូ ឈីង និយាយថា នេះជាឱកាសចុងក្រោយហើយ។", voice="km-KH-SreymomNeural", atempo=1.12),
            ],
            fx_clips=[
                NativeFxClip(id="fx_1", label="ភាគ ០១", start=0.2, end=4.5),
                NativeFxClip(id="fx_2", label="ភាគបន្ត...", start=12.2, end=15.8),
            ],
        )

    def snapshot(self) -> None:
        self.undo_stack.append(copy.deepcopy(self.project))
        if len(self.undo_stack) > 40:
            self.undo_stack.pop(0)
        self.redo_stack.clear()

    def undo(self) -> bool:
        if not self.undo_stack:
            return False
        self.redo_stack.append(copy.deepcopy(self.project))
        self.project = self.undo_stack.pop()
        return True

    def redo(self) -> bool:
        if not self.redo_stack:
            return False
        self.undo_stack.append(copy.deepcopy(self.project))
        self.project = self.redo_stack.pop()
        return True

    def add_video_clip(self, file_path: str | Path, duration_sec: float = 8.0) -> NativeVideoClip:
        self.snapshot()
        p = Path(file_path)
        start = max((c.end for c in self.project.video_clips), default=0.0)
        clip = NativeVideoClip(
            id=f"v_{uuid.uuid4().hex[:6]}",
            name=p.stem,
            src=str(p),
            start=round(start, 3),
            trim_start=0.0,
            trim_end=max(0.5, duration_sec),
        )
        self.project.video_clips.append(clip)
        return clip

    def split_clip_at(self, playhead_sec: float) -> Optional[NativeVideoClip]:
        """Split whichever V1 clip spans playhead_sec (CapCut Ctrl+B)."""
        target = None
        for c in self.project.video_clips:
            if c.start + 0.15 < playhead_sec < c.end - 0.15:
                target = c
                break
        if target is None:
            return None

        self.snapshot()
        # Re-find target in current project after snapshot
        split_src_offset = (playhead_sec - target.start) * target.speed
        split_trim_point = target.trim_start + split_src_offset
        right = NativeVideoClip(
            id=f"v_{uuid.uuid4().hex[:6]}",
            name=f"{target.name} (2)",
            src=target.src,
            start=round(playhead_sec, 3),
            trim_start=round(split_trim_point, 3),
            trim_end=target.trim_end,
            speed=target.speed,
            scale=target.scale,
            opacity=target.opacity,
            filter_preset=target.filter_preset,
            brightness=target.brightness,
            contrast=target.contrast,
            saturation=target.saturation,
        )
        target.trim_end = round(split_trim_point, 3)
        self.project.video_clips.append(right)
        self.project.video_clips.sort(key=lambda c: c.start)
        return right

    def delete_item(self, kind: str, item_id: Any) -> bool:
        self.snapshot()
        if kind == "video":
            before = len(self.project.video_clips)
            self.project.video_clips = [c for c in self.project.video_clips if c.id != item_id]
            return len(self.project.video_clips) != before
        if kind == "caption":
            before = len(self.project.captions)
            self.project.captions = [c for c in self.project.captions if c.id != item_id]
            return len(self.project.captions) != before
        if kind == "fx":
            before = len(self.project.fx_clips)
            self.project.fx_clips = [f for f in self.project.fx_clips if f.id != item_id]
            return len(self.project.fx_clips) != before
        return False

    def duplicate_video_clip(self, clip_id: str) -> Optional[NativeVideoClip]:
        src = next((c for c in self.project.video_clips if c.id == clip_id), None)
        if src is None:
            return None
        self.snapshot()
        dup = copy.deepcopy(src)
        dup.id = f"v_{uuid.uuid4().hex[:6]}"
        dup.name = f"{src.name} Copy"
        dup.start = round(src.end, 3)
        self.project.video_clips.append(dup)
        self.project.video_clips.sort(key=lambda c: c.start)
        return dup

    def load_srt(self, srt_path: str | Path) -> int:
        items, _ = parse_srt_file(srt_path)
        self.snapshot()
        self.project.captions = [
            NativeCaption(id=it.id, start=it.start_sec, end=it.end_sec, text=it.text)
            for it in items
        ]
        return len(self.project.captions)

    def auto_fix_all_khmer_tens(self) -> int:
        self.snapshot()
        fixes = 0
        for cap in self.project.captions:
            res = validate_khmer_line(cap.text)
            if res.fixes_applied:
                cap.text = res.fixed_text
                fixes += len(res.fixes_applied)
        return fixes

    def export_srt(self, out_path: str | Path) -> Path:
        blocks = []
        for idx, cap in enumerate(sorted(self.project.captions, key=lambda c: c.start), start=1):
            blocks.append(f"{idx}\n{seconds_to_timecode(cap.start)} --> {seconds_to_timecode(cap.end)}\n{cap.text}")
        return write_srt_file(out_path, "\n\n".join(blocks) + ("\n" if blocks else ""))

    def export_ass(self, out_path: str | Path) -> Path:
        items = [
            SubtitleItem(
                id=cap.id,
                start=seconds_to_timecode(cap.start),
                end=seconds_to_timecode(cap.end),
                text=cap.text,
            )
            for cap in sorted(self.project.captions, key=lambda c: c.start)
        ]
        style = resolve_subtitle_style(
            preset=self.project.subtitle_preset,
            overrides={"font_size": self.project.font_size, "margin_v": self.project.margin_v},
        )
        ass_text = build_ass_content(items, style)
        out = Path(out_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(ass_text, encoding="utf-8")
        return out

    def save_project_json(self, out_path: str | Path) -> Path:
        out = Path(out_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(self.project.to_exporter_dict(), ensure_ascii=False, indent=2), encoding="utf-8")
        return out
