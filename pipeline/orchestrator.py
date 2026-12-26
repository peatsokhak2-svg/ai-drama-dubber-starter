"""End-to-End 4-Engine Pipeline Orchestrator (01 Transcribe -> 02 Translate -> 03 TTS -> 04 Render).

Used by both CLI and the Electron / PySide6 Dual-Layer Desktop Shell.
"""

from __future__ import annotations

import argparse
import importlib
import json
from pathlib import Path
from typing import Dict, Optional

from pipeline.config_loader import emit_progress, load_config, resolve_project_path
from pipeline.subtitle_styler import SUBTITLE_PRESETS

mod_transcribe = importlib.import_module("pipeline.01_transcribe")
mod_translate = importlib.import_module("pipeline.02_translate")
mod_tts = importlib.import_module("pipeline.03_tts")
mod_render = importlib.import_module("pipeline.04_render")


def run_full_pipeline(
    input_video: str | Path,
    config_path: Optional[Path] = None,
    glossary_path: Optional[Path] = None,
    asr_mode: Optional[str] = None,
    tts_voice: Optional[str] = None,
    tts_provider: Optional[str] = None,
    burn_subtitles: Optional[bool] = None,
    subtitle_preset: Optional[str] = None,
    skip_render: bool = False,
) -> Dict[str, str]:
    """Run all 4 modular engines in sequence for an episode video."""
    cfg = load_config(config_path)
    build_dir = resolve_project_path(cfg.get("project", {}).get("build_dir", "./build"))
    build_dir.mkdir(parents=True, exist_ok=True)

    video = Path(input_video).resolve()
    stem = video.stem

    emit_progress("pipeline", 0.0, f"Starting 4-Engine dubbing pipeline for {video.name}")

    # Engine 1: Transcribe (ASR -> SRT)
    source_srt = mod_transcribe.run_transcribe(
        input_media=video,
        output_srt=build_dir / f"{stem}.source.srt",
        config_path=config_path,
        mode_override=asr_mode,
    )

    # Engine 2: Translate + Glossary + Khmer Validation Gate
    khmer_srt, translate_stats = mod_translate.run_translate(
        input_srt=source_srt,
        output_srt=build_dir / f"{stem}.km.srt",
        config_path=config_path,
        glossary_path=glossary_path,
    )

    # Engine 3: Edge-TTS (FREE) + Duration Fit + 44.1kHz Stereo PCM
    vo_wav = mod_tts.run_tts(
        input_srt=khmer_srt,
        output_wav=build_dir / f"{stem}_vo_44k1.wav",
        config_path=config_path,
        glossary_path=glossary_path,
        voice_override=tts_voice,
        provider_override=tts_provider,
    )

    result: Dict[str, str] = {
        "source_srt": str(source_srt),
        "khmer_srt": str(khmer_srt),
        "vo_wav": str(vo_wav),
        "tens_auto_fixes": str(translate_stats.get("tens_auto_fixes", 0)),
    }

    # Engine 4: FFmpeg Render + Sidechain Ducking (9:16 bt709 + Optional Styled ASS Burn-In)
    if not skip_render:
        out_mp4 = mod_render.run_render(
            input_video=video,
            vo_wav=vo_wav,
            output_mp4=build_dir / f"{stem}_khmer_9x16.mp4",
            config_path=config_path,
            subtitle_srt=khmer_srt,
            burn_subtitles=burn_subtitles,
            subtitle_preset=subtitle_preset,
        )
        result["output_mp4"] = str(out_mp4)

    emit_progress("pipeline", 100.0, "All 4 dubbing engines completed!", result=result)
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description="AI Drama Dubber — Full 4-Engine Pipeline")
    parser.add_argument("input_video", help="Path to source drama episode video (.mp4/.mkv)")
    parser.add_argument("-c", "--config", help="Path to config.json")
    parser.add_argument("-g", "--glossary", help="Path to series_glossary.json")
    parser.add_argument("--asr-mode", choices=["auto", "local", "cloud"])
    parser.add_argument("--voice", help="TTS voice (Piseth, Sreymom, Puck, etc.)")
    parser.add_argument("--tts-provider", choices=["edge", "gemini"])
    parser.add_argument("--burn-subtitles", action="store_true", help="Burn styled Khmer ASS subtitles onto 9:16 video")
    parser.add_argument("--subtitle-preset", choices=sorted(SUBTITLE_PRESETS.keys()), help="Subtitle burn-in preset")
    parser.add_argument("--skip-render", action="store_true", help="Stop after generating VO WAV")
    args = parser.parse_args()

    res = run_full_pipeline(
        input_video=args.input_video,
        config_path=Path(args.config) if args.config else None,
        glossary_path=Path(args.glossary) if args.glossary else None,
        asr_mode=args.asr_mode,
        tts_voice=args.voice,
        tts_provider=args.tts_provider,
        burn_subtitles=True if args.burn_subtitles else None,
        subtitle_preset=args.subtitle_preset,
        skip_render=args.skip_render,
    )
    print(json.dumps({"status": "ok", **res}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
