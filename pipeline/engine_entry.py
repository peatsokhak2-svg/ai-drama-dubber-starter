#!/usr/bin/env python3
"""Unified Native Sidecar Entrypoint compiled to C/Machine Code via Nuitka.

Compiled into `ai-drama-engine.exe` (zero readable .py/.pyc shipped to end users)
and spawned by the hardened Tauri v2 Rust backend after SHA-256 integrity verification.

Subcommands:
  asr | translate | tts | render | full | batch | models | export-timeline | demo
"""

from __future__ import annotations

import importlib
import json
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

# Explicit static imports so Nuitka bundles every modular engine into C++ machine code
from pipeline import (  # noqa: F401
    ads_inserter,
    batch_runner,
    config_loader,
    edge_tts_pipeline,
    gemini_account_pool,
    gemini_web_assist,
    khmer_gate,
    ocr_scanner,
    orchestrator,
    srt_utils,
    studio_exporter,
    subtitle_styler,
    video_effects,
)
from scripts import download_models  # noqa: F401

mod_01 = importlib.import_module("pipeline.01_transcribe")
mod_02 = importlib.import_module("pipeline.02_translate")
mod_03 = importlib.import_module("pipeline.03_tts")
mod_04 = importlib.import_module("pipeline.04_render")


def main() -> int:
    if len(sys.argv) < 2:
        print(
            "Usage: ai-drama-engine <asr|ocr|translate|web-assist|tts|render|ads|full|batch|models|export-timeline|demo> [args...]",
            file=sys.stderr,
        )
        return 2

    cmd = sys.argv[1].lower()
    rest = sys.argv[2:]
    sys.argv = [f"ai-drama-engine-{cmd}", *rest]

    if cmd == "asr":
        mod_01.main()
    elif cmd == "ocr":
        ocr_scanner.main()
    elif cmd == "translate":
        mod_02.main()
    elif cmd == "web-assist":
        gemini_web_assist.main()
    elif cmd == "tts":
        mod_03.main()
    elif cmd == "render":
        mod_04.main()
    elif cmd == "ads":
        ads_inserter.main()
    elif cmd == "full":
        orchestrator.main()
    elif cmd == "batch":
        batch_runner.main()
    elif cmd == "models":
        download_models.main()
    elif cmd == "export-timeline":
        if not rest:
            raise SystemExit("Missing project JSON path")
        data = json.loads(Path(rest[0]).read_text(encoding="utf-8"))
        out = studio_exporter.export_timeline_project(data)
        print(
            json.dumps(
                {
                    "event": "progress",
                    "stage": "render",
                    "percent": 100.0,
                    "message": f"Exported {out.name}",
                    "output": str(out),
                },
                ensure_ascii=False,
            ),
            flush=True,
        )
    elif cmd == "demo":
        import run_demo

        run_demo.main()
    else:
        print(f"Unknown engine command: {cmd}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
