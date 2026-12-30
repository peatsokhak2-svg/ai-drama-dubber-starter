#!/usr/bin/env python3
"""Auto-Downloader for Local Offline ASR Models (Step 1A).

Downloads and extracts:
  1. SenseVoice-Small ONNX (sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17)
     -> ./models/sensevoice/{model.int8.onnx, model.onnx, tokens.txt}
  2. Silero VAD ONNX (silero_vad.onnx, WINDOW_SIZE=512)
     -> ./models/silero_vad.onnx

Features:
  - Atomic .part download (never leaves corrupted partial files)
  - Auto-skip when models are already installed (use --force to re-download)
  - Emits JSON progress events when DUBBER_JSON_EVENTS=1 (for Electron / PySide6 UI)
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
import tarfile
import urllib.request
from pathlib import Path
from typing import Dict, Optional

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from pipeline.config_loader import emit_progress, load_config, resolve_project_path

SENSEVOICE_ARCHIVE_NAME = "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17.tar.bz2"
SENSEVOICE_ARCHIVE_URL = (
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/"
    f"{SENSEVOICE_ARCHIVE_NAME}"
)
PARAFORMER_ZH_ARCHIVE_NAME = "sherpa-onnx-paraformer-zh-2023-09-14.tar.bz2"
PARAFORMER_ZH_ARCHIVE_URL = (
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/"
    f"{PARAFORMER_ZH_ARCHIVE_NAME}"
)
SILERO_VAD_URL = (
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx"
)

REQUIRED_SENSEVOICE_FILES = ("tokens.txt", "model.int8.onnx")


def download_file_atomic(
    url: str,
    dest_path: Path,
    stage_label: str,
    pct_start: float = 0.0,
    pct_end: float = 100.0,
    timeout: float = 60.0,
) -> Path:
    """Download a URL atomically to dest_path via .part temporary file with progress."""
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    part_path = dest_path.with_suffix(dest_path.suffix + ".part")

    req = urllib.request.Request(url, headers={"User-Agent": "ai-drama-dubber-starter/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            total_size = int(resp.headers.get("Content-Length") or 0)
            downloaded = 0
            last_emitted_pct = -1.0

            with part_path.open("wb") as out_fh:
                while True:
                    chunk = resp.read(256 * 1024)
                    if not chunk:
                        break
                    out_fh.write(chunk)
                    downloaded += len(chunk)
                    if total_size > 0:
                        frac = min(1.0, downloaded / total_size)
                        pct = pct_start + frac * (pct_end - pct_start)
                        if pct - last_emitted_pct >= 2.0 or frac >= 1.0:
                            last_emitted_pct = pct
                            mb_done = downloaded / (1024 * 1024)
                            mb_tot = total_size / (1024 * 1024)
                            emit_progress(
                                stage_label,
                                pct,
                                f"Downloading {dest_path.name}: {mb_done:.1f} / {mb_tot:.1f} MB",
                            )
        part_path.replace(dest_path)
        return dest_path
    except Exception:
        part_path.unlink(missing_ok=True)
        raise


def is_sensevoice_installed(model_dir: Path) -> bool:
    """Return True if SenseVoice tokens.txt and at least one ONNX model exist."""
    if not (model_dir / "tokens.txt").exists():
        return False
    return (model_dir / "model.int8.onnx").exists() or (model_dir / "model.onnx").exists()


def extract_sensevoice_archive(archive_path: Path, target_dir: Path) -> None:
    """Safely extract SenseVoice tar.bz2 contents directly into target_dir."""
    target_dir.mkdir(parents=True, exist_ok=True)
    with tarfile.open(archive_path, "r:bz2") as tf:
        for member in tf.getmembers():
            if not member.isfile():
                continue
            filename = Path(member.name).name
            if not filename or filename.startswith("."):
                continue
            out_file = target_dir / filename
            part_file = out_file.with_suffix(out_file.suffix + ".part")
            src = tf.extractfile(member)
            if src is None:
                continue
            with src, part_file.open("wb") as dst:
                shutil.copyfileobj(src, dst)
            part_file.replace(out_file)


def get_models_status(config_path: Optional[Path] = None) -> Dict[str, object]:
    """Inspect local model installation status for CLI / Desktop UI."""
    cfg = load_config(config_path)
    asr_cfg = cfg.get("asr", {})
    sv_dir = resolve_project_path(asr_cfg.get("local_model_dir", "./models/sensevoice"))
    pf_dir = resolve_project_path(asr_cfg.get("paraformer_model_dir", "./models/paraformer_zh"))
    vad_path = resolve_project_path(asr_cfg.get("silero_vad_model", "./models/silero_vad.onnx"))

    return {
        "sensevoice_dir": str(sv_dir),
        "sensevoice_installed": is_sensevoice_installed(sv_dir),
        "has_int8_cpu_model": (sv_dir / "model.int8.onnx").exists(),
        "has_fp32_cuda_model": (sv_dir / "model.onnx").exists(),
        "paraformer_dir": str(pf_dir),
        "paraformer_installed": is_sensevoice_installed(pf_dir),
        "silero_vad_path": str(vad_path),
        "silero_vad_installed": vad_path.exists() and vad_path.stat().st_size > 100_000,
    }


def download_all_models(
    config_path: Optional[Path] = None,
    force: bool = False,
    skip_sensevoice: bool = False,
    skip_vad: bool = False,
    include_paraformer: bool = True,
) -> Dict[str, object]:
    """Download Silero VAD, SenseVoice-Small ONNX, and Paraformer-zh int8 ONNX into ./models/."""
    cfg = load_config(config_path)
    asr_cfg = cfg.get("asr", {})
    sv_dir = resolve_project_path(asr_cfg.get("local_model_dir", "./models/sensevoice"))
    pf_dir = resolve_project_path(asr_cfg.get("paraformer_model_dir", "./models/paraformer_zh"))
    vad_path = resolve_project_path(asr_cfg.get("silero_vad_model", "./models/silero_vad.onnx"))

    # 1. Silero VAD (~2 MB)
    if not skip_vad:
        if vad_path.exists() and vad_path.stat().st_size > 100_000 and not force:
            emit_progress("models", 12.0, f"Silero VAD already installed: {vad_path.name}")
        else:
            emit_progress("models", 5.0, "Downloading Silero VAD ONNX model...")
            download_file_atomic(SILERO_VAD_URL, vad_path, "models", pct_start=5.0, pct_end=12.0)
            emit_progress("models", 12.0, f"Installed Silero VAD -> {vad_path}")

    # 2. Paraformer-zh int8 ONNX (Optimized for 8GB RAM / Intel i5 CPU zero-word-drop Chinese ASR)
    if include_paraformer:
        if is_sensevoice_installed(pf_dir) and not force:
            emit_progress("models", 50.0, f"Paraformer-zh already installed in {pf_dir}")
        else:
            archive_path = pf_dir.parent / PARAFORMER_ZH_ARCHIVE_NAME
            emit_progress("models", 15.0, f"Downloading Paraformer-zh ({PARAFORMER_ZH_ARCHIVE_NAME})...")
            download_file_atomic(
                PARAFORMER_ZH_ARCHIVE_URL,
                archive_path,
                "models",
                pct_start=15.0,
                pct_end=48.0,
                timeout=300.0,
            )
            emit_progress("models", 50.0, "Extracting Paraformer-zh ONNX files...")
            extract_sensevoice_archive(archive_path, pf_dir)
            archive_path.unlink(missing_ok=True)
            emit_progress("models", 54.0, f"Installed Paraformer-zh -> {pf_dir}")

    # 3. SenseVoice-Small ONNX (~230 MB compressed)
    if not skip_sensevoice:
        if is_sensevoice_installed(sv_dir) and not force:
            emit_progress("models", 95.0, f"SenseVoice-Small already installed in {sv_dir}")
        else:
            archive_path = sv_dir.parent / SENSEVOICE_ARCHIVE_NAME
            emit_progress("models", 56.0, f"Downloading SenseVoice-Small ({SENSEVOICE_ARCHIVE_NAME})...")
            download_file_atomic(
                SENSEVOICE_ARCHIVE_URL,
                archive_path,
                "models",
                pct_start=56.0,
                pct_end=90.0,
                timeout=300.0,
            )
            emit_progress("models", 92.0, "Extracting SenseVoice ONNX model files...")
            extract_sensevoice_archive(archive_path, sv_dir)
            archive_path.unlink(missing_ok=True)
            emit_progress("models", 98.0, f"Installed SenseVoice-Small -> {sv_dir}")

    status = get_models_status(config_path)
    emit_progress("models", 100.0, "Offline ASR models ready (Paraformer-zh + SenseVoice + Silero VAD)!", status=status)
    return status


def main() -> None:
    parser = argparse.ArgumentParser(description="Download Paraformer-zh + SenseVoice-Small ONNX + Silero VAD models")
    parser.add_argument("-c", "--config", help="Path to config.json")
    parser.add_argument("--force", action="store_true", help="Re-download even if files exist")
    parser.add_argument("--status", action="store_true", help="Print installed model status and exit")
    parser.add_argument("--vad-only", action="store_true", help="Download only silero_vad.onnx")
    parser.add_argument("--sensevoice-only", action="store_true", help="Download only SenseVoice ONNX")
    parser.add_argument("--paraformer-only", action="store_true", help="Download only Paraformer-zh ONNX (8GB RAM i5)")
    args = parser.parse_args()

    cfg_path = Path(args.config) if args.config else None
    if args.status:
        print(json.dumps(get_models_status(cfg_path), ensure_ascii=False, indent=2))
        return

    res = download_all_models(
        config_path=cfg_path,
        force=args.force,
        skip_sensevoice=args.vad_only or args.paraformer_only,
        skip_vad=args.sensevoice_only or args.paraformer_only,
        include_paraformer=not (args.vad_only or args.sensevoice_only),
    )
    print(json.dumps({"status": "ok", **res}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
