"""Step 1A & 1B: Transcribe (ASR + Chinese OCR -> SRT) Engine.

Step 1A — Low-RAM 8GB / Intel i5 Zero-Word-Drop Local ASR:
  - FFmpeg Audio Extract: -vn -ac 1 -ar 16000 -acodec pcm_s16le
  - Silero VAD Gate (WINDOW_SIZE=512) + Zero-Word-Drop Overlapping Pad & Merge:
      * Pre-pad +0.18s & Post-pad +0.22s so first/last syllables are NEVER clipped
      * Merge micro-gaps < 0.30s; split > 12.0s with 0.40s overlap
      * Periodic gc.collect() + capped threads (<=4) for smooth 8GB RAM / i5 CPU laptops
  - Paraformer-zh (sherpa-onnx-paraformer-zh-2023-09-14 int8 ONNX, ~220MB RAM)
  - SenseVoice-Small (ONNX via sherpa-onnx):
      * CPU: model.int8.onnx
      * GPU: model.onnx (fp32 CUDA)
  - Auto CUDA Fallback: Register cublas / cudnn / ort DLLs -> fallback to CPU if no GPU

Step 1B — Local vs Cloud vs Chinese Hardsub OCR (Smart Auto & Hybrid):
  - mode: "auto" | "paraformer" | "local" | "cloud" | "ocr" | "hybrid"
  - Chinese Hardsub OCR: scan burned-in Chinese text -> Auto-Translate to Khmer SRT
  - Cloud API: Groq Whisper (whisper-large-v3-turbo, ~30x real-time)
"""

from __future__ import annotations

import argparse
import gc
import json
import math
import os
import shutil
import struct
import subprocess
import sys
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from pipeline.config_loader import emit_progress, load_config, resolve_project_path
from pipeline.srt_utils import SubtitleItem, seconds_to_timecode, write_srt_file

WINDOW_SIZE = 512


def build_audio_extract_cmd(input_media: str | Path, output_wav: str | Path) -> List[str]:
    """Build exact FFmpeg 16kHz mono PCM extraction command (Step 1A)."""
    return [
        "ffmpeg",
        "-y",
        "-i",
        str(input_media),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-acodec",
        "pcm_s16le",
        str(output_wav),
    ]


def extract_audio_16k(input_media: str | Path, output_wav: str | Path) -> Path:
    """Extract 16kHz mono 16-bit PCM WAV from a video/audio file via FFmpeg."""
    out_path = Path(output_wav)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = build_audio_extract_cmd(input_media, out_path)
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"FFmpeg audio extract failed:\n{result.stderr.strip()}")
    return out_path


def register_cuda_dlls() -> List[str]:
    """Register cublas / cudnn / onnxruntime DLL search paths on Windows/Linux."""
    registered: List[str] = []
    candidate_dirs: List[Path] = []

    # Check common Python site-packages nvidia/{cublas,cudnn,cuda_runtime}/bin|lib
    for sp in sys.path:
        sp_path = Path(sp)
        if not sp_path.exists():
            continue
        for sub in (
            "nvidia/cublas/bin",
            "nvidia/cublas/lib",
            "nvidia/cudnn/bin",
            "nvidia/cudnn/lib",
            "nvidia/cuda_runtime/bin",
            "nvidia/cuda_runtime/lib",
            "onnxruntime/capi",
            "sherpa_onnx/lib",
        ):
            cand = sp_path / sub
            if cand.is_dir():
                candidate_dirs.append(cand)

    # Check CUDA_PATH environment variable
    cuda_path = os.environ.get("CUDA_PATH")
    if cuda_path:
        for sub in ("bin", "lib64", "lib/x64"):
            cand = Path(cuda_path) / sub
            if cand.is_dir():
                candidate_dirs.append(cand)

    seen = set()
    for d in candidate_dirs:
        d_str = str(d.resolve())
        if d_str in seen:
            continue
        seen.add(d_str)
        if hasattr(os, "add_dll_directory"):
            try:
                os.add_dll_directory(d_str)
                registered.append(d_str)
            except OSError:
                pass
        else:
            current_ld = os.environ.get("LD_LIBRARY_PATH", "")
            if d_str not in current_ld.split(":"):
                os.environ["LD_LIBRARY_PATH"] = f"{d_str}:{current_ld}" if current_ld else d_str
            registered.append(d_str)

    return registered


def detect_cuda_provider(prefer_cuda: bool = True) -> Tuple[str, str]:
    """Auto CUDA fallback: returns (provider, model_filename).

    GPU available -> ("cuda", "model.onnx") [fp32 CUDA]
    No GPU        -> ("cpu", "model.int8.onnx") [int8 CPU]
    """
    if not prefer_cuda:
        return "cpu", "model.int8.onnx"

    register_cuda_dlls()

    try:
        import onnxruntime as ort  # type: ignore

        providers = ort.get_available_providers()
        if "CUDAExecutionProvider" in providers:
            return "cuda", "model.onnx"
    except Exception:
        pass

    # Secondary check via nvidia-smi in case onnxruntime isn't imported directly
    if shutil.which("nvidia-smi"):
        try:
            probe = subprocess.run(["nvidia-smi", "-L"], capture_output=True, text=True, timeout=3)
            if probe.returncode == 0 and "GPU" in probe.stdout:
                try:
                    import sherpa_onnx  # noqa: F401  # type: ignore

                    return "cuda", "model.onnx"
                except Exception:
                    pass
        except Exception:
            pass

    return "cpu", "model.int8.onnx"


def read_wav_mono_float32(wav_path: str | Path) -> Tuple[List[float], int]:
    """Read 16-bit PCM mono WAV as normalized float32 samples [-1.0, 1.0]."""
    with wave.open(str(wav_path), "rb") as wf:
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        sample_rate = wf.getframerate()
        nframes = wf.getnframes()
        raw = wf.readframes(nframes)

    if sampwidth != 2:
        raise ValueError(f"Expected 16-bit PCM WAV, got {sampwidth * 8}-bit")

    total_samples = len(raw) // 2
    ints = struct.unpack(f"<{total_samples}h", raw)
    if channels > 1:
        ints = ints[::channels]

    samples = [s / 32768.0 for s in ints]
    return samples, sample_rate


def segment_speech_energy_vad(
    samples: List[float],
    sample_rate: int = 16000,
    window_size: int = WINDOW_SIZE,
    energy_threshold: float = 0.015,
    min_speech_sec: float = 0.25,
    min_silence_sec: float = 0.35,
) -> List[Tuple[float, float, List[float]]]:
    """Lightweight fallback energy VAD using WINDOW_SIZE=512 frames."""
    segments: List[Tuple[float, float, List[float]]] = []
    frame_sec = window_size / float(sample_rate)
    min_silence_frames = max(1, int(min_silence_sec / frame_sec))
    min_speech_frames = max(1, int(min_speech_sec / frame_sec))

    in_speech = False
    start_idx = 0
    silence_count = 0

    for idx in range(0, len(samples), window_size):
        chunk = samples[idx : idx + window_size]
        if not chunk:
            break
        rms = math.sqrt(sum(x * x for x in chunk) / len(chunk))
        is_voice = rms >= energy_threshold

        if is_voice:
            if not in_speech:
                in_speech = True
                start_idx = idx
            silence_count = 0
        elif in_speech:
            silence_count += 1
            if silence_count >= min_silence_frames:
                end_idx = max(start_idx, idx - silence_count * window_size)
                if (end_idx - start_idx) >= min_speech_frames * window_size:
                    segments.append(
                        (start_idx / sample_rate, end_idx / sample_rate, samples[start_idx:end_idx])
                    )
                in_speech = False
                silence_count = 0

    if in_speech and (len(samples) - start_idx) >= min_speech_frames * window_size:
        segments.append(
            (start_idx / sample_rate, len(samples) / sample_rate, samples[start_idx:])
        )

    return segments


def segment_speech_silero_vad(
    samples: List[float],
    sample_rate: int,
    vad_model_path: Path,
    window_size: int = WINDOW_SIZE,
    threshold: float = 0.5,
    min_silence_duration: float = 0.35,
    min_speech_duration: float = 0.25,
) -> List[Tuple[float, float, List[float]]]:
    """Run Silero VAD Gate (WINDOW_SIZE=512) via sherpa-onnx to extract speech segments."""
    import sherpa_onnx  # type: ignore

    vad_config = sherpa_onnx.VadModelConfig()
    vad_config.silero_vad.model = str(vad_model_path)
    vad_config.silero_vad.threshold = threshold
    vad_config.silero_vad.min_silence_duration = min_silence_duration
    vad_config.silero_vad.min_speech_duration = min_speech_duration
    vad_config.silero_vad.window_size = window_size
    vad_config.sample_rate = sample_rate

    vad = sherpa_onnx.VoiceActivityDetector(vad_config, buffer_size_in_seconds=60)
    segments: List[Tuple[float, float, List[float]]] = []

    for idx in range(0, len(samples), window_size):
        chunk = samples[idx : idx + window_size]
        if len(chunk) < window_size:
            chunk = chunk + [0.0] * (window_size - len(chunk))
        vad.accept_waveform(chunk)
        while not vad.empty():
            seg = vad.front
            seg_samples = list(seg.samples)
            start_sec = seg.start / float(sample_rate)
            end_sec = start_sec + len(seg_samples) / float(sample_rate)
            segments.append((start_sec, end_sec, seg_samples))
            vad.pop()

    vad.flush()
    while not vad.empty():
        seg = vad.front
        seg_samples = list(seg.samples)
        start_sec = seg.start / float(sample_rate)
        end_sec = start_sec + len(seg_samples) / float(sample_rate)
        segments.append((start_sec, end_sec, seg_samples))
        vad.pop()

    return segments


def pad_and_merge_vad_segments(
    segments: List[Tuple[float, float, List[float]]],
    full_samples: List[float],
    sample_rate: int = 16000,
    pre_pad_sec: float = 0.18,
    post_pad_sec: float = 0.22,
    merge_gap_sec: float = 0.30,
    max_seg_sec: float = 12.0,
    overlap_sec: float = 0.40,
) -> List[Tuple[float, float, List[float]]]:
    """Zero-Word-Drop segment post-processing for 8GB RAM / Intel i5 CPUs.

    1. Adds pre_pad_sec (+0.18s) and post_pad_sec (+0.22s) so leading/trailing syllables
       are never clipped by aggressive VAD gates.
    2. Merges neighboring speech chunks separated by < merge_gap_sec (0.30s) up to max_seg_sec.
    3. Splits long monologues (> max_seg_sec) with overlap_sec (0.40s) so words on boundaries
       are never dropped and peak ONNX RAM stays flat (~220MB).
    """
    if not segments or not full_samples:
        return []

    total_dur = len(full_samples) / float(sample_rate)
    padded_spans: List[Tuple[float, float]] = []
    for start_sec, end_sec, _ in sorted(segments, key=lambda x: x[0]):
        s = max(0.0, float(start_sec) - max(0.0, pre_pad_sec))
        e = min(total_dur, float(end_sec) + max(0.0, post_pad_sec))
        if e - s < 0.05:
            continue
        if padded_spans and (s - padded_spans[-1][1]) <= merge_gap_sec:
            prev_s, prev_e = padded_spans[-1]
            if (e - prev_s) <= max_seg_sec:
                padded_spans[-1] = (prev_s, max(prev_e, e))
                continue
        padded_spans.append((s, e))

    # Split overly long spans with overlapping boundaries to prevent word-drops and RAM spikes
    final_spans: List[Tuple[float, float]] = []
    safe_max = max(2.0, float(max_seg_sec))
    safe_overlap = min(safe_max * 0.25, max(0.0, float(overlap_sec)))
    for s, e in padded_spans:
        if (e - s) <= safe_max:
            final_spans.append((s, e))
        else:
            cursor = s
            while cursor < e:
                win_end = min(e, cursor + safe_max)
                final_spans.append((cursor, win_end))
                if win_end >= e:
                    break
                cursor = max(cursor + 0.5, win_end - safe_overlap)

    result: List[Tuple[float, float, List[float]]] = []
    for s, e in final_spans:
        i0 = max(0, min(len(full_samples), int(round(s * sample_rate))))
        i1 = max(i0 + 1, min(len(full_samples), int(round(e * sample_rate))))
        result.append((s, e, full_samples[i0:i1]))
    return result


def _run_vad_zero_word_drop(
    samples: List[float],
    sample_rate: int,
    asr_cfg: Dict[str, Any],
) -> List[Tuple[float, float, List[float]]]:
    """Run Silero VAD (or energy VAD fallback) followed by Zero-Word-Drop padding."""
    vad_model_path = resolve_project_path(asr_cfg.get("silero_vad_model", "./models/silero_vad.onnx"))
    window_size = int(asr_cfg.get("vad_window_size", WINDOW_SIZE))

    if vad_model_path.exists():
        emit_progress("asr", 38.0, f"Running Silero VAD Gate (WINDOW_SIZE={window_size}, zero-word-drop)")
        raw_segments = segment_speech_silero_vad(
            samples=samples,
            sample_rate=sample_rate,
            vad_model_path=vad_model_path,
            window_size=window_size,
            threshold=float(asr_cfg.get("vad_threshold", 0.42)),
            min_silence_duration=float(asr_cfg.get("vad_min_silence_duration", 0.30)),
            min_speech_duration=float(asr_cfg.get("vad_min_speech_duration", 0.20)),
        )
    else:
        emit_progress("asr", 38.0, "silero_vad.onnx missing; using energy VAD fallback")
        raw_segments = segment_speech_energy_vad(
            samples=samples,
            sample_rate=sample_rate,
            window_size=window_size,
            energy_threshold=0.012,
            min_speech_sec=float(asr_cfg.get("vad_min_speech_duration", 0.20)),
            min_silence_sec=float(asr_cfg.get("vad_min_silence_duration", 0.30)),
        )

    return pad_and_merge_vad_segments(
        segments=raw_segments,
        full_samples=samples,
        sample_rate=sample_rate,
        pre_pad_sec=float(asr_cfg.get("vad_pre_pad_sec", 0.18)),
        post_pad_sec=float(asr_cfg.get("vad_post_pad_sec", 0.22)),
        merge_gap_sec=float(asr_cfg.get("vad_merge_gap_sec", 0.30)),
        max_seg_sec=float(asr_cfg.get("vad_max_seg_sec", 12.0)),
        overlap_sec=float(asr_cfg.get("vad_overlap_sec", 0.40)),
    )


def _resolve_cpu_threads(asr_cfg: Dict[str, Any]) -> int:
    """Cap CPU threads for smooth 8GB RAM / Intel i5 responsiveness."""
    low_ram = bool(asr_cfg.get("low_ram_i5_mode", True))
    max_t = int(asr_cfg.get("max_cpu_threads", 4))
    detected = os.cpu_count() or 4
    if low_ram:
        return max(1, min(max_t, max(2, detected // 2)))
    return max(1, min(max_t, detected))


def transcribe_local_paraformer_zh(
    wav_path: Path,
    asr_cfg: Dict[str, Any],
) -> List[SubtitleItem]:
    """8GB RAM / Intel i5 Optimized Chinese ASR via Paraformer-zh int8 ONNX (~220MB RAM).

    Paraformer-zh non-autoregressive architecture provides near-zero word drop on Mandarin
    dialogue and runs faster than real-time even on an Intel Core i5 CPU without a GPU.
    """
    import sherpa_onnx  # type: ignore

    model_dir = resolve_project_path(asr_cfg.get("paraformer_model_dir", "./models/paraformer-zh"))
    tokens_path = model_dir / "tokens.txt"
    if not tokens_path.exists():
        raise FileNotFoundError(
            f"Paraformer-zh tokens.txt not found in {model_dir}. "
            "Run: python scripts/download_models.py --paraformer-only"
        )

    low_ram = bool(asr_cfg.get("low_ram_i5_mode", True))
    prefer_cuda = bool(asr_cfg.get("prefer_cuda", True)) and not low_ram
    provider, preferred_model = detect_cuda_provider(prefer_cuda)
    if low_ram:
        preferred_model = "model.int8.onnx"
        provider = "cpu"

    model_file = model_dir / preferred_model
    if not model_file.exists():
        alt_name = "model.onnx" if preferred_model == "model.int8.onnx" else "model.int8.onnx"
        alt_file = model_dir / alt_name
        if not alt_file.exists():
            raise FileNotFoundError(f"Paraformer model not found in {model_dir}")
        model_file = alt_file
        if alt_name == "model.int8.onnx":
            provider = "cpu"

    num_threads = _resolve_cpu_threads(asr_cfg)
    emit_progress(
        "asr",
        18.0,
        f"Loading Paraformer-zh ({model_file.name}, provider={provider}, threads={num_threads}, 8GB-RAM safe)",
    )

    try:
        recognizer = sherpa_onnx.OfflineRecognizer.from_paraformer(
            paraformer=str(model_file),
            tokens=str(tokens_path),
            num_threads=num_threads,
            provider=provider,
        )
    except Exception as cuda_err:
        if provider == "cuda":
            emit_progress("asr", 22.0, f"Paraformer CUDA fallback ({cuda_err}); using CPU int8")
            cpu_model = model_dir / "model.int8.onnx"
            recognizer = sherpa_onnx.OfflineRecognizer.from_paraformer(
                paraformer=str(cpu_model if cpu_model.exists() else model_file),
                tokens=str(tokens_path),
                num_threads=num_threads,
                provider="cpu",
            )
        else:
            raise

    samples, sample_rate = read_wav_mono_float32(wav_path)
    segments = _run_vad_zero_word_drop(samples, sample_rate, asr_cfg)

    items: List[SubtitleItem] = []
    total = max(1, len(segments))
    for idx, (start_sec, end_sec, seg_samples) in enumerate(segments, start=1):
        stream = recognizer.create_stream()
        stream.accept_waveform(sample_rate, seg_samples)
        recognizer.decode_stream(stream)
        text = str(stream.result.text).strip()
        if text:
            # Deduplicate exact boundary repeat from overlap windows
            if items and items[-1].text == text:
                items[-1].end = seconds_to_timecode(end_sec)
            else:
                items.append(
                    SubtitleItem(
                        id=len(items) + 1,
                        start=seconds_to_timecode(start_sec),
                        end=seconds_to_timecode(end_sec),
                        text=text,
                    )
                )
        if idx % 20 == 0:
            gc.collect()
        emit_progress("asr", 42.0 + (idx / total) * 53.0, f"Paraformer-zh segment {idx}/{total}")

    gc.collect()
    return items


def transcribe_local_sensevoice(
    wav_path: Path,
    asr_cfg: Dict[str, Any],
) -> List[SubtitleItem]:
    """Step 1A: Local SenseVoice-Small ONNX + Zero-Word-Drop Silero VAD Gate (100% free, offline)."""
    import sherpa_onnx  # type: ignore

    model_dir = resolve_project_path(asr_cfg.get("local_model_dir", "./models/sensevoice"))
    tokens_path = model_dir / "tokens.txt"
    if not tokens_path.exists():
        raise FileNotFoundError(
            f"SenseVoice tokens.txt not found in {model_dir}. "
            "Download sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17 into ./models/sensevoice/"
        )

    low_ram = bool(asr_cfg.get("low_ram_i5_mode", True))
    provider, preferred_model = detect_cuda_provider(bool(asr_cfg.get("prefer_cuda", True)))
    if low_ram and provider == "cpu":
        preferred_model = "model.int8.onnx"

    model_file = model_dir / preferred_model
    if not model_file.exists():
        alt_name = "model.int8.onnx" if preferred_model == "model.onnx" else "model.onnx"
        alt_file = model_dir / alt_name
        if not alt_file.exists():
            raise FileNotFoundError(
                f"Neither {preferred_model} nor {alt_name} found in {model_dir}"
            )
        model_file = alt_file
        if alt_name == "model.int8.onnx":
            provider = "cpu"

    num_threads = _resolve_cpu_threads(asr_cfg)
    emit_progress("asr", 20.0, f"Loading SenseVoice-Small ({model_file.name}, provider={provider}, threads={num_threads})")

    try:
        recognizer = sherpa_onnx.OfflineRecognizer.from_sense_voice(
            model=str(model_file),
            tokens=str(tokens_path),
            num_threads=num_threads,
            use_itn=True,
            language=asr_cfg.get("language", "auto"),
            provider=provider,
        )
    except Exception as cuda_err:
        if provider == "cuda":
            emit_progress("asr", 25.0, f"CUDA init failed ({cuda_err}); falling back to CPU")
            cpu_model = model_dir / "model.int8.onnx"
            if not cpu_model.exists():
                cpu_model = model_file
            recognizer = sherpa_onnx.OfflineRecognizer.from_sense_voice(
                model=str(cpu_model),
                tokens=str(tokens_path),
                num_threads=num_threads,
                use_itn=True,
                language=asr_cfg.get("language", "auto"),
                provider="cpu",
            )
        else:
            raise

    samples, sample_rate = read_wav_mono_float32(wav_path)
    segments = _run_vad_zero_word_drop(samples, sample_rate, asr_cfg)

    items: List[SubtitleItem] = []
    total = max(1, len(segments))
    for idx, (start_sec, end_sec, seg_samples) in enumerate(segments, start=1):
        stream = recognizer.create_stream()
        stream.accept_waveform(sample_rate, seg_samples)
        recognizer.decode_stream(stream)
        text = stream.result.text.strip()
        if text:
            if items and items[-1].text == text:
                items[-1].end = seconds_to_timecode(end_sec)
            else:
                items.append(
                    SubtitleItem(
                        id=len(items) + 1,
                        start=seconds_to_timecode(start_sec),
                        end=seconds_to_timecode(end_sec),
                        text=text,
                    )
                )
        if idx % 20 == 0:
            gc.collect()
        emit_progress("asr", 40.0 + (idx / total) * 55.0, f"Transcribed segment {idx}/{total}")

    gc.collect()
    return items


def transcribe_cloud_groq(
    wav_path: Path,
    asr_cfg: Dict[str, Any],
) -> List[SubtitleItem]:
    """Step 1B: Cloud API Groq Whisper (whisper-large-v3-turbo, ~30x Real-time)."""
    api_key = os.environ.get("GROQ_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError(
            "GROQ_API_KEY is not set in .env or environment. "
            "Required for Groq Whisper cloud transcription."
        )

    cloud_model = asr_cfg.get("cloud_model", "whisper-large-v3-turbo")
    language = asr_cfg.get("language", "zh")
    emit_progress("asr", 35.0, f"Uploading 16kHz audio to Groq Whisper ({cloud_model})")

    url = "https://api.groq.com/openai/v1/audio/transcriptions"
    headers = {"Authorization": f"Bearer {api_key}"}

    try:
        import httpx  # type: ignore

        with wav_path.open("rb") as audio_fh:
            files = {"file": (wav_path.name, audio_fh, "audio/wav")}
            data = {
                "model": cloud_model,
                "response_format": "verbose_json",
                "timestamp_granularities[]": "segment",
            }
            if language and language != "auto":
                data["language"] = language
            response = httpx.post(url, headers=headers, data=data, files=files, timeout=180.0)
            response.raise_for_status()
            payload = response.json()
    except ImportError as exc:
        raise RuntimeError("httpx is required for Groq Whisper API. Run: pip install httpx") from exc

    segments = payload.get("segments") or []
    items: List[SubtitleItem] = []
    for seg in segments:
        text = str(seg.get("text", "")).strip()
        if not text:
            continue
        start_sec = float(seg.get("start", 0.0))
        end_sec = float(seg.get("end", start_sec + 1.0))
        items.append(
            SubtitleItem(
                id=len(items) + 1,
                start=seconds_to_timecode(start_sec),
                end=seconds_to_timecode(end_sec),
                text=text,
            )
        )

    if not items and payload.get("text"):
        items.append(
            SubtitleItem(
                id=1,
                start=seconds_to_timecode(0.0),
                end=seconds_to_timecode(5.0),
                text=str(payload["text"]).strip(),
            )
        )

    emit_progress("asr", 95.0, f"Groq Whisper returned {len(items)} subtitle segments")
    return items


def items_to_srt(items: List[SubtitleItem]) -> str:
    """Serialize SubtitleItem list to standard SRT format."""
    blocks = [f"{it.id}\n{it.start} --> {it.end}\n{it.text}" for it in items]
    return "\n\n".join(blocks) + ("\n" if blocks else "")


def run_transcribe(
    input_media: str | Path,
    output_srt: Optional[str | Path] = None,
    config_path: Optional[Path] = None,
    mode_override: Optional[str] = None,
    auto_translate_khmer: bool = False,
) -> Path:
    """Smart Auto Mode: Paraformer-zh (8GB i5) -> SenseVoice -> Groq Cloud (+ OCR / Hybrid)."""
    cfg = load_config(config_path)
    asr_cfg = cfg.get("asr", {})
    build_dir = resolve_project_path(cfg.get("project", {}).get("build_dir", "./build"))
    build_dir.mkdir(parents=True, exist_ok=True)

    media_path = Path(input_media).resolve()
    stem = media_path.stem
    wav_path = build_dir / f"{stem}_16k.wav"
    srt_path = Path(output_srt) if output_srt else build_dir / f"{stem}.source.srt"

    mode = (mode_override or asr_cfg.get("mode", "auto")).lower()
    fallback_to_cloud = bool(asr_cfg.get("fallback_to_cloud", True))

    if mode == "ocr":
        from pipeline.ocr_scanner import run_ocr_scan

        res = run_ocr_scan(
            video_path=media_path,
            output_zh_srt=srt_path,
            auto_translate_khmer=auto_translate_khmer,
            config_path=config_path,
        )
        return Path(res.get("khmer_srt") or res["zh_srt"])

    emit_progress("asr", 5.0, f"Extracting 16kHz mono PCM audio from {media_path.name}")
    extract_audio_16k(media_path, wav_path)

    items: List[SubtitleItem]
    if mode == "cloud":
        items = transcribe_cloud_groq(wav_path, asr_cfg)
    elif mode == "paraformer":
        items = transcribe_local_paraformer_zh(wav_path, asr_cfg)
    elif mode == "local":
        items = transcribe_local_sensevoice(wav_path, asr_cfg)
    elif mode == "hybrid":
        # Run best local ASR first, then fuse burned-in Chinese OCR captions so zero lines are dropped
        try:
            asr_items = transcribe_local_paraformer_zh(wav_path, asr_cfg)
        except Exception:
            try:
                asr_items = transcribe_local_sensevoice(wav_path, asr_cfg)
            except Exception:
                asr_items = transcribe_cloud_groq(wav_path, asr_cfg) if fallback_to_cloud else []

        from pipeline.ocr_scanner import fuse_asr_and_ocr_subtitles, run_ocr_scan
        from pipeline.srt_utils import parse_srt_file

        ocr_tmp = build_dir / f"{stem}.ocr.zh.srt"
        try:
            run_ocr_scan(
                video_path=media_path,
                output_zh_srt=ocr_tmp,
                auto_translate_khmer=False,
                config_path=config_path,
            )
            ocr_items, _ = parse_srt_file(ocr_tmp)
        except Exception as ocr_err:
            emit_progress("asr", 88.0, f"OCR fusion skipped ({ocr_err}); keeping ASR cues")
            ocr_items = []
        items = fuse_asr_and_ocr_subtitles(asr_items, ocr_items)
    else:
        # Smart Auto Mode: Paraformer-zh (8GB i5) -> SenseVoice -> Groq Cloud
        lang = str(asr_cfg.get("language", "zh")).lower()
        paraformer_dir = resolve_project_path(asr_cfg.get("paraformer_model_dir", "./models/paraformer-zh"))
        items = []
        local_error: Optional[Exception] = None

        if lang in ("zh", "auto") and (paraformer_dir / "tokens.txt").exists():
            try:
                items = transcribe_local_paraformer_zh(wav_path, asr_cfg)
            except Exception as err:
                local_error = err

        if not items:
            try:
                items = transcribe_local_sensevoice(wav_path, asr_cfg)
            except Exception as err:
                local_error = err
                if not fallback_to_cloud:
                    raise
                emit_progress(
                    "asr",
                    30.0,
                    f"Local ASR unavailable ({local_error}); falling back to Groq Whisper Cloud",
                )
                items = transcribe_cloud_groq(wav_path, asr_cfg)

    write_srt_file(srt_path, items_to_srt(items))
    emit_progress("asr", 100.0, f"Saved {len(items)} segments to {srt_path.name}", output=str(srt_path))

    if auto_translate_khmer:
        import importlib

        translate_mod = importlib.import_module("pipeline.02_translate")
        km_srt = srt_path.with_name(f"{stem}.km.srt")
        translate_mod.run_translate(srt_path, km_srt, config_path=config_path)
        return km_srt

    return srt_path


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Step 1: Transcribe (Paraformer-zh 8GB i5 / SenseVoice + VAD / Chinese OCR / Groq Whisper)"
    )
    parser.add_argument("input_media", help="Path to input video/audio file")
    parser.add_argument("-o", "--output", help="Output .srt file path")
    parser.add_argument("-c", "--config", help="Path to config.json")
    parser.add_argument(
        "--mode",
        choices=["auto", "paraformer", "local", "cloud", "ocr", "hybrid"],
        help="Override ASR/OCR mode",
    )
    parser.add_argument(
        "--auto-khmer",
        action="store_true",
        help="Automatically translate extracted Chinese SRT into Khmer SRT",
    )
    args = parser.parse_args()

    out = run_transcribe(
        input_media=args.input_media,
        output_srt=args.output,
        config_path=Path(args.config) if args.config else None,
        mode_override=args.mode,
        auto_translate_khmer=args.auto_khmer,
    )
    print(json.dumps({"status": "ok", "srt": str(out)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
