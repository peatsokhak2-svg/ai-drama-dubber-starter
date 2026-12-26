"""Step 3A & 3B: Microsoft Edge-TTS (FREE) Production Queue + Duration Fit + Sample-Accurate PCM.

Step 3A — Voices (0 API KEY, No 10/day Limit!):
  - Piseth  : km-KH-PisethNeural  (ប្រុស · FREE)
  - Sreymom : km-KH-SreymomNeural (ស្រី · FREE)
  - Gemini TTS (optional): e.g. Puck via Gemini API

Step 3B — Resilience & Timing Sync:
  - Bounded Worker Pool (1-6 workers)
  - Exponential Backoff + Jitter (429 safe, AUTO RETRY)
  - Atomic .part -> .wav + Manifest (RESUME ✓)
  - Duration Fit (FFmpeg atempo, MAX 1.6x)
  - Sample-Accurate PCM Timeline (44.1 kHz 16-bit Stereo)
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import os
import random
import struct
import subprocess
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from pipeline.config_loader import emit_progress
from pipeline.srt_utils import SubtitleItem

PCM_SAMPLE_RATE = 44100
PCM_CHANNELS = 2
PCM_SAMPLE_WIDTH = 2  # 16-bit signed LE
MAX_ATEMPO = 1.6

KHMER_VOICES = {
    "piseth": "km-KH-PisethNeural",
    "sreymom": "km-KH-SreymomNeural",
    "male": "km-KH-PisethNeural",
    "female": "km-KH-SreymomNeural",
}


@dataclass
class TTSLineJob:
    id: int
    text: str
    start_sec: float
    end_sec: float
    voice: str
    rate: str = "+10%"
    pitch: str = "+0Hz"

    @property
    def slot_duration(self) -> float:
        return max(0.15, self.end_sec - self.start_sec)

    @property
    def cache_key(self) -> str:
        raw = f"{self.voice}|{self.rate}|{self.pitch}|{self.text}".encode("utf-8")
        return hashlib.sha256(raw).hexdigest()[:16]


def resolve_voice_name(voice_spec: str) -> str:
    """Resolve friendly voice aliases (Piseth, Sreymom) to Microsoft Neural voice IDs."""
    key = (voice_spec or "km-KH-PisethNeural").strip()
    return KHMER_VOICES.get(key.lower(), key)


def compute_atempo_factor(raw_duration_sec: float, target_slot_sec: float, max_atempo: float = MAX_ATEMPO) -> float:
    """Compute atempo speed factor clamped to [1.0, max_atempo] (default MAX 1.6x)."""
    if raw_duration_sec <= 0 or target_slot_sec <= 0:
        return 1.0
    if raw_duration_sec <= target_slot_sec:
        return 1.0
    ratio = raw_duration_sec / target_slot_sec
    return round(min(ratio, max_atempo), 4)


def build_atempo_filter_chain(speed: float) -> str:
    """Build FFmpeg atempo filter string (safe for any speed > 0.5)."""
    if speed <= 1.001:
        return "anull"
    # FFmpeg atempo accepts [0.5, 2.0] per stage; MAX 1.6x fits in a single stage
    stages: List[str] = []
    remaining = speed
    while remaining > 2.0:
        stages.append("atempo=2.0")
        remaining /= 2.0
    stages.append(f"atempo={remaining:.4f}")
    return ",".join(stages)


def probe_audio_duration(audio_path: Path) -> float:
    """Return audio duration in seconds using wave (for WAV) or ffprobe (for MP3/other)."""
    if audio_path.suffix.lower() == ".wav":
        try:
            with wave.open(str(audio_path), "rb") as wf:
                frames = wf.getnframes()
                rate = wf.getframerate()
                if rate > 0:
                    return frames / float(rate)
        except wave.Error:
            pass

    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(audio_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0 or not proc.stdout.strip():
        raise RuntimeError(f"ffprobe failed on {audio_path}: {proc.stderr.strip()}")
    return float(proc.stdout.strip())


def convert_and_fit_to_pcm_wav(
    raw_audio_path: Path,
    final_wav_path: Path,
    target_slot_sec: float,
    max_atempo: float = MAX_ATEMPO,
    sample_rate: int = PCM_SAMPLE_RATE,
    channels: int = PCM_CHANNELS,
) -> Tuple[float, float, float]:
    """Decode raw TTS output, apply atempo fit (MAX 1.6x), and atomically write 44.1kHz 16-bit Stereo WAV.

    Returns (raw_duration_sec, applied_atempo, fitted_duration_sec).
    """
    raw_duration = probe_audio_duration(raw_audio_path)
    atempo = compute_atempo_factor(raw_duration, target_slot_sec, max_atempo=max_atempo)
    af_filter = build_atempo_filter_chain(atempo)

    part_wav = final_wav_path.with_suffix(".wav.part")
    final_wav_path.parent.mkdir(parents=True, exist_ok=True)

    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(raw_audio_path),
        "-af",
        af_filter,
        "-ar",
        str(sample_rate),
        "-ac",
        str(channels),
        "-acodec",
        "pcm_s16le",
        "-f",
        "wav",
        str(part_wav),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        if part_wav.exists():
            part_wav.unlink(missing_ok=True)
        raise RuntimeError(f"FFmpeg PCM/atempo conversion failed:\n{proc.stderr.strip()}")

    part_wav.replace(final_wav_path)
    fitted_duration = probe_audio_duration(final_wav_path)
    return raw_duration, atempo, fitted_duration


async def synthesize_edge_tts_raw(
    text: str,
    raw_mp3_part: Path,
    voice: str = "km-KH-PisethNeural",
    rate: str = "+10%",
    pitch: str = "+0Hz",
) -> None:
    """M4U Default: Microsoft Neural TTS (FREE — 0 API KEY, No 10/day Limit!)."""
    import edge_tts  # type: ignore

    communicate = edge_tts.Communicate(
        text,
        voice=resolve_voice_name(voice),
        rate=rate,
        pitch=pitch,
    )
    await communicate.save(str(raw_mp3_part))


async def synthesize_gemini_tts_raw(
    text: str,
    raw_wav_part: Path,
    voice: str = "Puck",
    model: Optional[str] = None,
) -> None:
    """Optional Step 3A provider: Gemini TTS (e.g. voice='Puck')."""
    import httpx  # type: ignore

    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is required when tts.provider == 'gemini'")
    tts_model = model or os.environ.get("GEMINI_TTS_MODEL", "gemini-2.5-flash-preview-tts")
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/{tts_model}:generateContent"
        f"?key={api_key}"
    )
    body = {
        "contents": [{"parts": [{"text": text}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}
            },
        },
    }
    async with httpx.AsyncClient(timeout=90.0) as client:
        resp = await client.post(url, json=body)
        resp.raise_for_status()
        data = resp.json()

    part = data["candidates"][0]["content"]["parts"][0]["inlineData"]
    pcm_bytes = base64.b64decode(part["data"])

    # Gemini TTS returns 24kHz 16-bit mono PCM; wrap into a valid WAV container
    with wave.open(str(raw_wav_part), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(24000)
        wf.writeframes(pcm_bytes)


class TTSManifest:
    """Atomic JSON manifest enabling instant RESUME after crashes or 429 interruptions."""

    def __init__(self, manifest_path: Path) -> None:
        self.path = manifest_path
        self.entries: Dict[str, Dict[str, Any]] = {}
        self.load()

    def load(self) -> None:
        if self.path.exists():
            try:
                data = json.loads(self.path.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    self.entries = data
            except json.JSONDecodeError:
                self.entries = {}

    def is_completed(self, line_id: int, cache_key: str) -> Optional[Path]:
        rec = self.entries.get(str(line_id))
        if not rec:
            return None
        if rec.get("status") == "done" and rec.get("cache_key") == cache_key:
            wav_p = Path(rec.get("wav_path", ""))
            if wav_p.exists() and wav_p.stat().st_size > 44:
                return wav_p
        return None

    def record(self, line_id: int, payload: Dict[str, Any]) -> None:
        self.entries[str(line_id)] = payload
        self.save()

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        part = self.path.with_suffix(".json.part")
        part.write_text(json.dumps(self.entries, ensure_ascii=False, indent=2), encoding="utf-8")
        part.replace(self.path)


class EdgeTTSProductionQueue:
    """Bounded worker pool (1-6 workers) + Backoff+Jitter (429 safe) + Atomic .part->.wav + Manifest."""

    def __init__(
        self,
        output_dir: Path,
        provider: str = "edge",
        max_workers: int = 4,
        max_retries: int = 5,
        base_backoff_sec: float = 1.0,
        max_atempo: float = MAX_ATEMPO,
        sample_rate: int = PCM_SAMPLE_RATE,
        channels: int = PCM_CHANNELS,
    ) -> None:
        self.output_dir = output_dir
        self.lines_dir = output_dir / "tts_lines"
        self.lines_dir.mkdir(parents=True, exist_ok=True)
        self.provider = provider.lower()
        self.max_workers = max(1, min(6, int(max_workers)))
        self.max_retries = max(1, int(max_retries))
        self.base_backoff_sec = float(base_backoff_sec)
        self.max_atempo = float(max_atempo)
        self.sample_rate = int(sample_rate)
        self.channels = int(channels)
        self.manifest = TTSManifest(output_dir / "tts_manifest.json")

    async def _synthesize_one(self, job: TTSLineJob) -> Path:
        cached = self.manifest.is_completed(job.id, job.cache_key)
        if cached is not None:
            return cached

        final_wav = self.lines_dir / f"line_{job.id:04d}.wav"
        raw_ext = ".wav" if self.provider == "gemini" else ".mp3"
        raw_part = self.lines_dir / f"line_{job.id:04d}.raw{raw_ext}.part"

        last_err: Optional[Exception] = None
        for attempt in range(1, self.max_retries + 1):
            try:
                if self.provider == "gemini":
                    await synthesize_gemini_tts_raw(job.text, raw_part, voice=job.voice)
                else:
                    await synthesize_edge_tts_raw(
                        text=job.text,
                        raw_mp3_part=raw_part,
                        voice=job.voice,
                        rate=job.rate,
                        pitch=job.pitch,
                    )

                raw_dur, atempo, fitted_dur = await asyncio.to_thread(
                    convert_and_fit_to_pcm_wav,
                    raw_part,
                    final_wav,
                    job.slot_duration,
                    self.max_atempo,
                    self.sample_rate,
                    self.channels,
                )
                raw_part.unlink(missing_ok=True)

                self.manifest.record(
                    job.id,
                    {
                        "id": job.id,
                        "status": "done",
                        "cache_key": job.cache_key,
                        "voice": job.voice,
                        "wav_path": str(final_wav),
                        "slot_duration": round(job.slot_duration, 3),
                        "raw_duration": round(raw_dur, 3),
                        "atempo": atempo,
                        "fitted_duration": round(fitted_dur, 3),
                    },
                )
                return final_wav
            except Exception as err:
                last_err = err
                raw_part.unlink(missing_ok=True)
                if attempt < self.max_retries:
                    # Exponential backoff + full jitter (429 rate-limit safe)
                    delay = self.base_backoff_sec * (2 ** (attempt - 1)) + random.uniform(0.15, 0.85)
                    await asyncio.sleep(delay)

        raise RuntimeError(f"TTS failed for line {job.id} after {self.max_retries} attempts: {last_err}")

    async def process_jobs(self, jobs: List[TTSLineJob]) -> Dict[int, Path]:
        """Run all TTS jobs through the bounded worker pool and return {line_id: wav_path}."""
        queue: asyncio.Queue[Optional[TTSLineJob]] = asyncio.Queue()
        for job in jobs:
            queue.put_nowait(job)
        for _ in range(self.max_workers):
            queue.put_nowait(None)

        results: Dict[int, Path] = {}
        completed = 0
        total = max(1, len(jobs))
        lock = asyncio.Lock()

        async def _worker() -> None:
            nonlocal completed
            while True:
                job = await queue.get()
                if job is None:
                    queue.task_done()
                    break
                try:
                    wav_path = await self._synthesize_one(job)
                    async with lock:
                        results[job.id] = wav_path
                        completed += 1
                        emit_progress(
                            "tts",
                            (completed / total) * 85.0,
                            f"Synthesized line {completed}/{total} ({job.voice})",
                        )
                finally:
                    queue.task_done()

        workers = [asyncio.create_task(_worker()) for _ in range(self.max_workers)]
        await asyncio.gather(*workers)
        return results


def assemble_sample_accurate_pcm(
    items: List[SubtitleItem],
    wav_by_id: Dict[int, Path],
    output_wav: Path,
    sample_rate: int = PCM_SAMPLE_RATE,
    channels: int = PCM_CHANNELS,
    total_duration_sec: Optional[float] = None,
) -> Path:
    """Assemble all fitted line WAVs onto a sample-accurate 44.1 kHz 16-bit Stereo PCM timeline."""
    bytes_per_frame = channels * PCM_SAMPLE_WIDTH

    # Determine timeline length in frames
    loaded_clips: List[Tuple[int, bytes]] = []
    max_end_frame = int(round((total_duration_sec or 0.0) * sample_rate))

    for item in sorted(items, key=lambda x: x.start_sec):
        wav_path = wav_by_id.get(item.id)
        if not wav_path or not wav_path.exists():
            continue
        with wave.open(str(wav_path), "rb") as wf:
            if wf.getframerate() != sample_rate or wf.getnchannels() != channels or wf.getsampwidth() != PCM_SAMPLE_WIDTH:
                raise ValueError(
                    f"Line {item.id} WAV format mismatch: expected {sample_rate}Hz {channels}ch 16-bit"
                )
            pcm_data = wf.readframes(wf.getnframes())
        start_frame = max(0, int(round(item.start_sec * sample_rate)))
        clip_frames = len(pcm_data) // bytes_per_frame
        end_frame = start_frame + clip_frames
        if end_frame > max_end_frame:
            max_end_frame = end_frame
        loaded_clips.append((start_frame, pcm_data))

    # Add 0.25s tail padding for clean fade-out
    total_frames = max(sample_rate // 4, max_end_frame + sample_rate // 4)
    timeline = bytearray(total_frames * bytes_per_frame)

    # Sample-accurate additive mix with int16 saturation clipping
    for start_frame, pcm_data in loaded_clips:
        byte_offset = start_frame * bytes_per_frame
        end_byte = byte_offset + len(pcm_data)
        existing = timeline[byte_offset:end_byte]

        if not any(existing):
            # Fast path: slot is pure silence -> direct slice copy
            timeline[byte_offset:end_byte] = pcm_data
        else:
            # Overlap path: sample-accurate int16 mixing with clamping
            count = len(pcm_data) // 2
            a_samples = struct.unpack(f"<{count}h", existing)
            b_samples = struct.unpack(f"<{count}h", pcm_data)
            mixed = [max(-32768, min(32767, a + b)) for a, b in zip(a_samples, b_samples)]
            timeline[byte_offset:end_byte] = struct.pack(f"<{count}h", *mixed)

    output_wav.parent.mkdir(parents=True, exist_ok=True)
    part_out = output_wav.with_suffix(".wav.part")
    with wave.open(str(part_out), "wb") as out_wf:
        out_wf.setnchannels(channels)
        out_wf.setsampwidth(PCM_SAMPLE_WIDTH)
        out_wf.setframerate(sample_rate)
        out_wf.writeframes(timeline)
    part_out.replace(output_wav)
    return output_wav
