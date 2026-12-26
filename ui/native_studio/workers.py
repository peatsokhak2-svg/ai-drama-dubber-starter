"""Native Qt6 QThread Background Workers connecting PySide6 Studio to all 4 Python Engines + Batch Runner."""

from __future__ import annotations

import importlib
import threading
import traceback
from pathlib import Path
from typing import Any, Dict, List, Optional

from PySide6.QtCore import QThread, Signal

from pipeline.batch_runner import run_batch_folders
from pipeline.studio_exporter import export_timeline_project
from scripts.download_models import download_all_models

mod_transcribe = importlib.import_module("pipeline.01_transcribe")
mod_translate = importlib.import_module("pipeline.02_translate")
mod_tts = importlib.import_module("pipeline.03_tts")
mod_orchestrator = importlib.import_module("pipeline.orchestrator")


class PipelineWorker(QThread):
    """Runs any AI Drama Engine (asr, translate, tts, full, models, export_timeline) off the GUI thread."""

    progress = Signal(str, float, str)
    completed = Signal(dict)
    failed = Signal(str)

    def __init__(self, kind: str, payload: Dict[str, Any], parent: Optional[Any] = None) -> None:
        super().__init__(parent)
        self.kind = kind
        self.payload = payload

    def run(self) -> None:
        try:
            k = self.kind
            p = self.payload
            if k == "models":
                self.progress.emit("models", 15.0, "Downloading SenseVoice-Small ONNX & Silero VAD...")
                res = download_all_models(force=bool(p.get("force", False)))
                self.progress.emit("models", 100.0, "Offline ASR models ready!")
                self.completed.emit({"kind": k, "result": res})
                return

            if k == "asr":
                self.progress.emit("asr", 20.0, "Running Step 1 ASR (16kHz + VAD + SenseVoice/Groq)...")
                srt = mod_transcribe.run_transcribe(input_media=p["input_path"], mode_override=p.get("asr_mode"))
                self.progress.emit("asr", 100.0, f"Saved {srt.name}")
                self.completed.emit({"kind": k, "srt_path": str(srt)})
                return

            if k == "translate":
                self.progress.emit("translate", 20.0, "Running Step 2 Translate + Glossary + 4-Layer Khmer Gate...")
                srt, stats = mod_translate.run_translate(input_srt=p["input_srt"])
                self.progress.emit("translate", 100.0, f"Translated Khmer SRT (tens fixes={stats['tens_auto_fixes']})")
                self.completed.emit({"kind": k, "srt_path": str(srt), "stats": stats})
                return

            if k == "tts":
                self.progress.emit("tts", 20.0, "Running Step 3 Edge-TTS Queue + 44.1kHz Stereo PCM...")
                wav = mod_tts.run_tts(
                    input_srt=p["input_srt"],
                    voice_override=p.get("voice"),
                    provider_override=p.get("provider"),
                )
                self.progress.emit("tts", 100.0, f"Master VO ready: {wav.name}")
                self.completed.emit({"kind": k, "vo_wav": str(wav)})
                return

            if k == "full":
                self.progress.emit("asr", 15.0, "Running 1-Click Full 4-Engine Auto-Dub...")
                res = mod_orchestrator.run_full_pipeline(
                    input_video=p["input_path"],
                    asr_mode=p.get("asr_mode"),
                    tts_voice=p.get("voice"),
                    tts_provider=p.get("provider"),
                    burn_subtitles=p.get("burn_subtitles"),
                    subtitle_preset=p.get("subtitle_preset"),
                )
                for st in ("asr", "translate", "tts", "render"):
                    self.progress.emit(st, 100.0, "Done")
                self.completed.emit({"kind": k, **res})
                return

            if k == "export_timeline":
                self.progress.emit("render", 25.0, "Rendering CapCut Native Timeline via FFmpeg...")
                out_mp4 = export_timeline_project(
                    project_data=p["project"],
                    output_mp4=p.get("output_mp4"),
                )
                self.progress.emit("render", 100.0, f"Exported {out_mp4.name}")
                self.completed.emit({"kind": k, "output_mp4": str(out_mp4)})
                return

            raise ValueError(f"Unknown pipeline worker kind: {k}")
        except Exception as err:
            self.failed.emit(f"{err}\n\n{traceback.format_exc()}")


class BatchFolderWorker(QThread):
    """Runs 1-Click Single/Multi-Folder Batch Auto-Dubbing in background with live cancellation."""

    episodeUpdated = Signal(dict)
    completed = Signal(dict)
    failed = Signal(str)

    def __init__(self, folders: List[str], options: Dict[str, Any], parent: Optional[Any] = None) -> None:
        super().__init__(parent)
        self.folders = folders
        self.options = options
        self.cancel_event = threading.Event()

    def request_cancel(self) -> None:
        self.cancel_event.set()

    def run(self) -> None:
        try:
            o = self.options
            summary = run_batch_folders(
                folders=self.folders,
                asr_mode=o.get("asr_mode"),
                tts_voice=o.get("voice"),
                tts_provider=o.get("provider"),
                burn_subtitles=o.get("burn_subtitles"),
                subtitle_preset=o.get("subtitle_preset"),
                recursive=bool(o.get("recursive", False)),
                skip_existing=bool(o.get("skip_existing", True)),
                cancel_event=self.cancel_event,
                progress_callback=lambda info: self.episodeUpdated.emit(info),
            )
            self.completed.emit(summary)
        except Exception as err:
            self.failed.emit(f"{err}\n\n{traceback.format_exc()}")
