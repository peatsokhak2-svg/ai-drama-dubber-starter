"""Step 3 Entrypoint: Khmer SRT -> Edge-TTS (FREE) / Gemini TTS -> Sample-Accurate 44.1kHz Stereo WAV."""

from __future__ import annotations

import argparse
import asyncio
import json
from pathlib import Path
from typing import Any, Dict, List, Optional

from pipeline.config_loader import emit_progress, load_config, load_glossary, resolve_project_path
from pipeline.edge_tts_pipeline import (
    MAX_ATEMPO,
    PCM_CHANNELS,
    PCM_SAMPLE_RATE,
    EdgeTTSProductionQueue,
    TTSLineJob,
    assemble_sample_accurate_pcm,
    resolve_voice_name,
)
from pipeline.srt_utils import SubtitleItem, parse_srt_file


def pick_voice_for_line(
    item: SubtitleItem,
    tts_cfg: Dict[str, Any],
    glossary: Dict[str, Any],
    voice_override: Optional[str] = None,
) -> str:
    """Pick Piseth (Male), Sreymom (Female), or Gemini voice based on override or character gender."""
    provider = tts_cfg.get("provider", "edge").lower()
    if provider == "gemini":
        return voice_override or tts_cfg.get("gemini_voice", "Puck")

    if voice_override:
        return resolve_voice_name(voice_override)

    default_voice = resolve_voice_name(tts_cfg.get("default_voice", "km-KH-PisethNeural"))
    female_voice = resolve_voice_name(tts_cfg.get("female_voice", "km-KH-SreymomNeural"))
    male_voice = resolve_voice_name(tts_cfg.get("male_voice", "km-KH-PisethNeural"))

    # Optional speaker prefix convention in SRT: "[ស៊ូ ឈីង]: ..."
    for ch in glossary.get("characters") or []:
        km_name = ch.get("km", "")
        if km_name and (item.text.startswith(f"[{km_name}]") or item.text.startswith(f"{km_name}:")):
            return female_voice if str(ch.get("gender", "")).upper() == "F" else male_voice

    return default_voice


def run_tts(
    input_srt: str | Path,
    output_wav: Optional[str | Path] = None,
    config_path: Optional[Path] = None,
    glossary_path: Optional[Path] = None,
    voice_override: Optional[str] = None,
    provider_override: Optional[str] = None,
) -> Path:
    """Synthesize all lines in a Khmer SRT and assemble the master 44.1kHz stereo PCM track."""
    cfg = load_config(config_path)
    tts_cfg = dict(cfg.get("tts", {}))
    if provider_override:
        tts_cfg["provider"] = provider_override

    g_path = glossary_path or resolve_project_path(
        cfg.get("project", {}).get("glossary_path", "./series_glossary.json")
    )
    glossary = load_glossary(g_path)

    srt_path = Path(input_srt).resolve()
    items, _ = parse_srt_file(srt_path)
    if not items:
        raise ValueError(f"No subtitle entries found in {srt_path}")

    build_dir = resolve_project_path(cfg.get("project", {}).get("build_dir", "./build"))
    work_dir = build_dir / f"{srt_path.stem}_tts"
    out_wav = Path(output_wav) if output_wav else build_dir / f"{srt_path.stem}_vo_44k1.wav"

    rate = str(tts_cfg.get("rate", "+10%"))
    pitch = str(tts_cfg.get("pitch", "+0Hz"))
    jobs: List[TTSLineJob] = []
    for it in items:
        clean_text = it.text.replace("\n", " ").strip()
        if not clean_text:
            continue
        voice = pick_voice_for_line(it, tts_cfg, glossary, voice_override=voice_override)
        jobs.append(
            TTSLineJob(
                id=it.id,
                text=clean_text,
                start_sec=it.start_sec,
                end_sec=it.end_sec,
                voice=voice,
                rate=rate,
                pitch=pitch,
            )
        )

    queue = EdgeTTSProductionQueue(
        output_dir=work_dir,
        provider=str(tts_cfg.get("provider", "edge")),
        max_workers=int(tts_cfg.get("max_workers", 4)),
        max_retries=int(tts_cfg.get("max_retries", 5)),
        base_backoff_sec=float(tts_cfg.get("base_backoff_sec", 1.0)),
        max_atempo=float(tts_cfg.get("max_atempo", MAX_ATEMPO)),
        sample_rate=int(tts_cfg.get("pcm_sample_rate", PCM_SAMPLE_RATE)),
        channels=int(tts_cfg.get("pcm_channels", PCM_CHANNELS)),
    )

    emit_progress("tts", 2.0, f"Starting TTS queue ({len(jobs)} lines, workers={queue.max_workers}, provider={queue.provider})")
    wav_by_id = asyncio.run(queue.process_jobs(jobs))

    emit_progress("tts", 90.0, "Assembling sample-accurate 44.1 kHz 16-bit Stereo PCM timeline")
    assemble_sample_accurate_pcm(
        items=items,
        wav_by_id=wav_by_id,
        output_wav=out_wav,
        sample_rate=queue.sample_rate,
        channels=queue.channels,
    )
    emit_progress("tts", 100.0, f"Master Khmer VO saved to {out_wav.name}", output=str(out_wav))
    return out_wav


def main() -> None:
    parser = argparse.ArgumentParser(description="Step 3: Edge-TTS (FREE) + Duration Fit + 44.1kHz Stereo PCM")
    parser.add_argument("input_srt", help="Path to Khmer .srt file")
    parser.add_argument("-o", "--output", help="Output master .wav path")
    parser.add_argument("-c", "--config", help="Path to config.json")
    parser.add_argument("-g", "--glossary", help="Path to series_glossary.json")
    parser.add_argument("--voice", help="Override voice (Piseth, Sreymom, km-KH-PisethNeural, Puck, etc.)")
    parser.add_argument("--provider", choices=["edge", "gemini"], help="Override TTS provider")
    args = parser.parse_args()

    out = run_tts(
        input_srt=args.input_srt,
        output_wav=args.output,
        config_path=Path(args.config) if args.config else None,
        glossary_path=Path(args.glossary) if args.glossary else None,
        voice_override=args.voice,
        provider_override=args.provider,
    )
    print(json.dumps({"status": "ok", "wav": str(out)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
