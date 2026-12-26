#!/usr/bin/env python3
"""Self-Test & Verification Demo for AI Drama Dubber Starter (M4U DUBBING Pro Architecture).

Verifies all 4 modular engines offline without requiring paid API keys:
  1. SRT parse / in-memory timecode_map[id] zero-drift rebuild
  2. Glossary injection, <thought> + trailing comma cleanup, 4-layer Khmer Gate, tens calque fix & repair loop
  3. Edge-TTS atempo duration fit (MAX 1.6x) & sample-accurate 44.1kHz 16-bit stereo PCM timeline
  4. FFmpeg 16kHz extract + 9:16 setsar=1 + sidechaincompress ducking + bt709 export command
  5. py_compile check across every .py file in the repository
"""

from __future__ import annotations

import importlib
import py_compile
import tempfile
import wave
from pathlib import Path
from typing import Any, Dict

from pipeline.config_loader import load_config, load_glossary
from pipeline.edge_tts_pipeline import (
    PCM_CHANNELS,
    PCM_SAMPLE_RATE,
    PCM_SAMPLE_WIDTH,
    assemble_sample_accurate_pcm,
    compute_atempo_factor,
)
from pipeline.khmer_gate import parse_llm_json, validate_khmer_line
from pipeline.srt_utils import build_llm_payload, parse_srt, rebuild_srt_zero_drift

mod_transcribe = importlib.import_module("pipeline.01_transcribe")
mod_translate = importlib.import_module("pipeline.02_translate")
mod_render = importlib.import_module("pipeline.04_render")

PROJECT_ROOT = Path(__file__).resolve().parent

SAMPLE_ZH_SRT = """1
00:00:01,000 --> 00:00:03,500
老板，这份合同三千万！

2
00:00:03,800 --> 00:00:06,200
陈总，林凡已经在外面等您了。
"""


def verify_srt_zero_drift() -> None:
    items, tc_map = parse_srt(SAMPLE_ZH_SRT)
    assert len(items) == 2, f"Expected 2 SRT items, got {len(items)}"
    assert tc_map[1] == {"start": "00:00:01,000", "end": "00:00:03,500"}
    assert tc_map[2] == {"start": "00:00:03,800", "end": "00:00:06,200"}

    # Ensure payload sent to AI contains ONLY id & text (no timecodes!)
    payload = build_llm_payload(items)
    assert payload == [
        {"id": 1, "text": "老板，这份合同三千万！"},
        {"id": 2, "text": "陈总，林凡已经在外面等您了。"},
    ]

    rebuilt = rebuild_srt_zero_drift(
        [
            {"id": 1, "text": "ថៅកែ កិច្ចសន្យានេះតម្លៃសាមសិបលាន!"},
            {"id": 2, "text": "ថៅកែ ចិន លីន ហ្វាន កំពុងរង់ចាំលោកនៅខាងក្រៅហើយ។"},
        ],
        tc_map,
    )
    re_items, re_tc_map = parse_srt(rebuilt)
    assert re_tc_map == tc_map, "Zero-drift check failed: timecodes changed!"
    assert len(re_items) == 2
    print("✓ SRT parse / zero-drift rebuild")


def verify_glossary_and_khmer_gate() -> None:
    glossary = load_glossary(PROJECT_ROOT / "series_glossary.json")
    items, _ = parse_srt(SAMPLE_ZH_SRT)
    sys_prompt, _ = mod_translate.build_translation_prompts(build_llm_payload(items), glossary)
    assert "លីន ហ្វាន" in sys_prompt and "ថៅកែ ចិន" in sys_prompt, "Glossary characters not injected!"
    assert "ហាមប្រើ «អញ»" in sys_prompt, "Pronoun register rules not injected!"

    # Test <thought> tag stripping + trailing comma cleanup
    noisy_llm = """<thought>Translating drama lines...</thought>
    [
      {"id": 1, "text": "ថៅកែ កិច្ចសន្យានេះ បីសិបលាន!",},
      {"id": 2, "text": "ថៅកែ ចិន លីន ហ្វាន នៅខាងក្រៅហើយ",},
    ]"""
    parsed = parse_llm_json(noisy_llm)
    assert len(parsed) == 2

    # Test 4-layer Khmer Validation Gate + Tens calque auto-fix (បីសិបលាន -> សាមសិបលាន)
    res_calque = validate_khmer_line("ថៅកែ កិច្ចសន្យានេះ បីសិបលាន!")
    assert res_calque.valid, f"Expected valid after tens auto-fix, got {res_calque.errors}"
    assert "សាមសិបលាន" in res_calque.fixed_text and "បីសិបលាន" not in res_calque.fixed_text

    # Test Layer 2 (No Thai) & Layer 3 (No leftover Chinese)
    assert not validate_khmer_line("សួស្តី สวัสดี").valid
    assert not validate_khmer_line("សួស្តី 老板").valid
    assert not validate_khmer_line("Hello world 123").valid

    # Test chunking + repair loop using a mock LLM (first pass returns Chinese on id=2, repair fixes it)
    call_counter = {"n": 0}

    def mock_llm(system_p: str, user_p: str, cfg: Dict[str, Any]) -> str:
        call_counter["n"] += 1
        if "REPAIR THESE LINES ONLY" in user_p:
            return '[{"id": 2, "text": "ថៅកែ ចិន លីន ហ្វាន កំពុងរង់ចាំលោកនៅខាងក្រៅហើយ។"}]'
        return (
            '<think>checking glossary</think>'
            '[{"id": 1, "text": "ថៅកែ កិច្ចសន្យានេះ បីសិបលាន!"}, '
            '{"id": 2, "text": "陈总 លីន ហ្វាន នៅខាងក្រៅ",}]'
        )

    import contextlib
    import io

    with contextlib.redirect_stdout(io.StringIO()):
        translated, stats = mod_translate.translate_items_with_gate(
            items, glossary, {"chunk_size": 25, "max_workers": 4, "repair_batch_size": 10}, llm_callable=mock_llm
        )
    assert stats["repair_rounds_used"] == 1
    assert stats["failed_after_repair"] == []
    assert "សាមសិបលាន" in translated[0]["text"]
    assert "陈总" not in translated[1]["text"]
    print("✓ Glossary inject & Khmer tens fix")


def verify_tts_sync_and_pcm() -> None:
    # Slide 8 example: SRT Slot 2.50s vs Raw VO 3.10s -> 1.24x; 5.00s -> clamped MAX 1.6x
    assert compute_atempo_factor(3.10, 2.50) == 1.24
    assert compute_atempo_factor(5.00, 2.50) == 1.6
    assert compute_atempo_factor(2.00, 2.50) == 1.0

    # Verify sample-accurate 44.1kHz 16-bit stereo PCM assembly
    items, _ = parse_srt(SAMPLE_ZH_SRT)
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        wav_by_id = {}
        for it in items:
            p = tmp_dir / f"line_{it.id}.wav"
            with wave.open(str(p), "wb") as wf:
                wf.setnchannels(PCM_CHANNELS)
                wf.setsampwidth(PCM_SAMPLE_WIDTH)
                wf.setframerate(PCM_SAMPLE_RATE)
                # Write 0.5s of silence/PCM frames
                wf.writeframes(b"\x01\x00\x01\x00" * (PCM_SAMPLE_RATE // 2))
            wav_by_id[it.id] = p

        master = tmp_dir / "master_44k1.wav"
        assemble_sample_accurate_pcm(items, wav_by_id, master)
        with wave.open(str(master), "rb") as wf:
            assert wf.getframerate() == 44100
            assert wf.getnchannels() == 2
            assert wf.getsampwidth() == 2
            assert wf.getnframes() >= int(4.3 * 44100)


def verify_ffmpeg_commands() -> None:
    cfg = load_config(PROJECT_ROOT / "config.json")

    # Step 1A 16kHz PCM extract command
    ext_cmd = mod_transcribe.build_audio_extract_cmd("ep01.mp4", "build/ep01_16k.wav")
    ext_str = " ".join(ext_cmd)
    assert "-vn -ac 1 -ar 16000 -acodec pcm_s16le" in ext_str

    # Step 4 9:16 setsar=1 + sidechaincompress + bt709 + 8000k + AAC 192k + +faststart
    render_cmd = mod_render.build_render_command(
        input_video="ep01.mp4",
        vo_wav="build/ep01_vo_44k1.wav",
        output_mp4="build/ep01_khmer_9x16.mp4",
        ffmpeg_cfg=cfg["ffmpeg"],
        encoder="libx264",
    )
    render_str = " ".join(render_cmd)
    assert "setsar=1" in render_str
    assert "sidechaincompress=threshold=0.03:ratio=8:attack=20:release=250" in render_str
    assert "-colorspace bt709" in render_str
    assert "-b:v 8000k" in render_str
    assert "-pix_fmt yuv420p" in render_str
    assert "-b:a 192k" in render_str
    assert "+faststart" in render_str
    print("✓ FFmpeg sidechaincompress cmd")


def verify_all_py_compile() -> None:
    py_files = [
        p
        for p in sorted(PROJECT_ROOT.rglob("*.py"))
        if ".venv" not in p.parts and "venv" not in p.parts and "__pycache__" not in p.parts
    ]
    assert py_files, "No Python files found!"
    for py_file in py_files:
        py_compile.compile(str(py_file), doraise=True)


def main() -> None:
    verify_srt_zero_drift()
    verify_glossary_and_khmer_gate()
    verify_tts_sync_and_pcm()
    verify_ffmpeg_commands()
    verify_all_py_compile()
    print("DEMO_OK · ALL_PY_COMPILE_OK")


if __name__ == "__main__":
    main()
