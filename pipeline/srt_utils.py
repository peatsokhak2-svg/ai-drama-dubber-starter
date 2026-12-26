"""Zero-drift SRT parsing, in-memory timecode_map[id], and SRT rebuilding.

Never send raw SRT timestamps to an LLM — AI models frequently corrupt or drift
timecodes, causing lip-sync and audio alignment failure. Instead:
  1. Parse SRT into SubtitleItem list and store exact timestamps in timecode_map[id].
  2. Send ONLY [{"id": 1, "text": "..."}] to the translation model.
  3. Rebuild the translated SRT strictly from timecode_map[id] -> guaranteed Zero Drift!
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Iterable, List, Tuple

TIMECODE_RE = re.compile(
    r"^\s*(\d{2}:\d{2}:\d{2}[,\.]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[,\.]\d{3})"
)


@dataclass
class SubtitleItem:
    id: int
    start: str
    end: str
    text: str

    @property
    def start_sec(self) -> float:
        return timecode_to_seconds(self.start)

    @property
    def end_sec(self) -> float:
        return timecode_to_seconds(self.end)

    @property
    def duration_sec(self) -> float:
        return max(0.0, self.end_sec - self.start_sec)


TimecodeMap = Dict[int, Dict[str, str]]


def normalize_timecode(tc: str) -> str:
    """Normalize SRT timecode separator to comma (HH:MM:SS,mmm)."""
    return tc.strip().replace(".", ",")


def timecode_to_seconds(tc: str) -> float:
    """Convert 'HH:MM:SS,mmm' to float seconds."""
    norm = normalize_timecode(tc)
    hms, ms = norm.split(",")
    hours, minutes, seconds = hms.split(":")
    return int(hours) * 3600 + int(minutes) * 60 + int(seconds) + int(ms) / 1000.0


def seconds_to_timecode(sec: float) -> str:
    """Convert float seconds to 'HH:MM:SS,mmm'."""
    total_ms = max(0, int(round(sec * 1000)))
    hours, rem = divmod(total_ms, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    seconds, ms = divmod(rem, 1000)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d},{ms:03d}"


def parse_srt(srt_text: str) -> Tuple[List[SubtitleItem], TimecodeMap]:
    """Parse SRT content into SubtitleItems and an immutable in-memory timecode_map[id]."""
    cleaned = srt_text.lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not cleaned:
        return [], {}

    blocks = re.split(r"\n\s*\n", cleaned)
    items: List[SubtitleItem] = []
    timecode_map: TimecodeMap = {}

    next_fallback_id = 1
    for block in blocks:
        lines = [ln.rstrip() for ln in block.splitlines() if ln.strip() != ""]
        if len(lines) < 2:
            continue

        tc_line_idx = 0
        item_id = next_fallback_id
        if lines[0].strip().isdigit():
            item_id = int(lines[0].strip())
            tc_line_idx = 1

        if tc_line_idx >= len(lines):
            continue

        match = TIMECODE_RE.match(lines[tc_line_idx])
        if not match:
            continue

        start_tc = normalize_timecode(match.group(1))
        end_tc = normalize_timecode(match.group(2))
        text = "\n".join(lines[tc_line_idx + 1 :]).strip()

        items.append(SubtitleItem(id=item_id, start=start_tc, end=end_tc, text=text))
        timecode_map[item_id] = {"start": start_tc, "end": end_tc}
        next_fallback_id = item_id + 1

    return items, timecode_map


def parse_srt_file(path: str | Path) -> Tuple[List[SubtitleItem], TimecodeMap]:
    """Read and parse an .srt file from disk."""
    content = Path(path).read_text(encoding="utf-8")
    return parse_srt(content)


def build_llm_payload(items: Iterable[SubtitleItem]) -> List[Dict[str, object]]:
    """Strip timecodes so the AI only sees [{"id": 1, "text": "..."}]."""
    return [{"id": item.id, "text": item.text} for item in items]


def rebuild_srt_zero_drift(
    translated_lines: Iterable[Dict[str, object]],
    timecode_map: TimecodeMap,
    fallback_items: Dict[int, str] | None = None,
) -> str:
    """Rebuild SRT strictly using the locked in-memory timecode_map[id]."""
    by_id: Dict[int, str] = {}
    for entry in translated_lines:
        raw_id = entry.get("id")
        if raw_id is None:
            continue
        line_id = int(raw_id)
        by_id[line_id] = str(entry.get("text", "")).strip()

    blocks: List[str] = []
    for line_id in sorted(timecode_map.keys()):
        tc = timecode_map[line_id]
        text = by_id.get(line_id)
        if text is None and fallback_items is not None:
            text = fallback_items.get(line_id, "")
        text = (text or "").strip()
        blocks.append(f"{line_id}\n{tc['start']} --> {tc['end']}\n{text}")

    return "\n\n".join(blocks) + ("\n" if blocks else "")


def write_srt_file(path: str | Path, srt_text: str) -> Path:
    """Write SRT file atomically using UTF-8 encoding."""
    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(out.suffix + ".part")
    tmp.write_text(srt_text, encoding="utf-8")
    tmp.replace(out)
    return out
