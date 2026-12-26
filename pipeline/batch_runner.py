"""Batch Single-Folder & Multi-Folder 1-Click Auto-Dubbing Engine.

Processes 1 folder or multiple drama series folders unattended:
  - Natural episode sorting (ep1, ep2, ..., ep10 — never ep1, ep10, ep2)
  - Per-folder series_glossary.json auto-detection (no character cross-contamination)
  - Atomic batch_manifest.json + Auto-Skip already rendered episodes (RESUME safe)
  - Clean output layout: <folder>/output_khmer/<episode>_khmer_9x16.mp4
  - Error isolation: logs any failed episode and continues the remaining queue
  - Structured JSON progress events for CapCut Studio / Electron UI
"""

from __future__ import annotations

import argparse
import importlib
import json
import re
import threading
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence

from pipeline.config_loader import emit_progress, load_config

mod_orchestrator = importlib.import_module("pipeline.orchestrator")

VIDEO_EXTENSIONS = {".mp4", ".mkv", ".mov", ".avi", ".webm", ".m4v", ".ts"}
NATURAL_SPLIT_RE = re.compile(r"(\d+)")


def natural_sort_key(path: Path) -> List[Any]:
    """Sort filenames naturally so ep2 comes before ep10."""
    parts = NATURAL_SPLIT_RE.split(path.name.lower())
    return [int(p) if p.isdigit() else p for p in parts]


@dataclass
class BatchEpisodeItem:
    folder: str
    folder_name: str
    video_path: str
    filename: str
    output_mp4: str
    glossary_path: Optional[str]
    has_custom_glossary: bool
    already_done: bool


def scan_folders(
    folders: Sequence[str | Path],
    recursive: bool = False,
    output_subdir: str = "output_khmer",
    output_root: Optional[str | Path] = None,
) -> Dict[str, Any]:
    """Scan 1 or more folders for drama episodes and per-folder glossaries."""
    folder_summaries: List[Dict[str, Any]] = []
    episodes: List[BatchEpisodeItem] = []

    for raw_folder in folders:
        folder_path = Path(raw_folder).expanduser().resolve()
        if not folder_path.exists() or not folder_path.is_dir():
            folder_summaries.append(
                {
                    "folder": str(folder_path),
                    "name": folder_path.name or str(raw_folder),
                    "exists": False,
                    "episode_count": 0,
                    "done_count": 0,
                    "has_custom_glossary": False,
                }
            )
            continue

        local_glossary = folder_path / "series_glossary.json"
        has_custom_glossary = local_glossary.is_file()

        out_dir = (
            Path(output_root).expanduser().resolve() / folder_path.name
            if output_root
            else folder_path / output_subdir
        )

        iterator = folder_path.rglob("*") if recursive else folder_path.iterdir()
        found_videos: List[Path] = []
        for p in iterator:
            if not p.is_file():
                continue
            if p.suffix.lower() not in VIDEO_EXTENSIONS:
                continue
            # Never re-process already rendered output_khmer directory or *_khmer_9x16.mp4
            if output_subdir in p.parts or p.stem.endswith("_khmer_9x16"):
                continue
            found_videos.append(p)

        found_videos.sort(key=natural_sort_key)

        done_in_folder = 0
        for vid in found_videos:
            target_mp4 = out_dir / f"{vid.stem}_khmer_9x16.mp4"
            already_done = target_mp4.is_file() and target_mp4.stat().st_size > 1024
            if already_done:
                done_in_folder += 1
            episodes.append(
                BatchEpisodeItem(
                    folder=str(folder_path),
                    folder_name=folder_path.name,
                    video_path=str(vid),
                    filename=vid.name,
                    output_mp4=str(target_mp4),
                    glossary_path=str(local_glossary) if has_custom_glossary else None,
                    has_custom_glossary=has_custom_glossary,
                    already_done=already_done,
                )
            )

        folder_summaries.append(
            {
                "folder": str(folder_path),
                "name": folder_path.name,
                "exists": True,
                "episode_count": len(found_videos),
                "done_count": done_in_folder,
                "has_custom_glossary": has_custom_glossary,
                "output_dir": str(out_dir),
            }
        )

    return {
        "folders": folder_summaries,
        "episodes": [asdict(ep) for ep in episodes],
        "total_folders": len(folder_summaries),
        "total_episodes": len(episodes),
        "already_done": sum(1 for ep in episodes if ep.already_done),
    }


def _save_manifest_atomic(manifest_path: Path, data: Dict[str, Any]) -> None:
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    part = manifest_path.with_suffix(".json.part")
    part.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    part.replace(manifest_path)


def run_batch_folders(
    folders: Sequence[str | Path],
    config_path: Optional[Path] = None,
    asr_mode: Optional[str] = None,
    tts_voice: Optional[str] = None,
    tts_provider: Optional[str] = None,
    burn_subtitles: Optional[bool] = None,
    subtitle_preset: Optional[str] = None,
    recursive: bool = False,
    skip_existing: bool = True,
    stop_on_error: bool = False,
    output_subdir: str = "output_khmer",
    output_root: Optional[str | Path] = None,
    cancel_event: Optional[threading.Event] = None,
    progress_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
    episode_runner: Optional[Callable[..., Dict[str, str]]] = None,
) -> Dict[str, Any]:
    """Run the full 4-Engine AI Drama pipeline across 1 or multiple folders automatically."""
    cfg = load_config(config_path)
    scan = scan_folders(
        folders=folders,
        recursive=recursive,
        output_subdir=output_subdir,
        output_root=output_root,
    )
    episodes = scan["episodes"]
    total = len(episodes)

    summary: Dict[str, Any] = {
        "started_at": time.time(),
        "total_folders": scan["total_folders"],
        "total_episodes": total,
        "done": 0,
        "skipped": 0,
        "failed": 0,
        "cancelled": False,
        "items": [],
    }

    if total == 0:
        emit_progress("batch", 100.0, "No video files found in selected folder(s).", summary=summary)
        return summary

    runner = episode_runner or mod_orchestrator.run_full_pipeline

    # Determine manifest path inside build/
    build_dir = Path(cfg.get("project", {}).get("build_dir", "./build"))
    if not build_dir.is_absolute():
        build_dir = Path(__file__).resolve().parent.parent / build_dir
    manifest_path = build_dir / "batch_manifest.json"

    for idx, ep in enumerate(episodes, start=1):
        if cancel_event and cancel_event.is_set():
            summary["cancelled"] = True
            emit_progress("batch", (idx - 1) / total * 100.0, "Batch queue cancelled by user.")
            break

        vid_path = Path(ep["video_path"])
        target_mp4 = Path(ep["output_mp4"])
        ep_record: Dict[str, Any] = {
            "index": idx,
            "folder": ep["folder_name"],
            "filename": ep["filename"],
            "video_path": ep["video_path"],
            "output_mp4": str(target_mp4),
            "status": "running",
            "error": None,
        }

        if skip_existing and target_mp4.is_file() and target_mp4.stat().st_size > 1024:
            ep_record["status"] = "skipped"
            summary["skipped"] += 1
            summary["items"].append(ep_record)
            pct = (idx / total) * 100.0
            emit_progress("batch", pct, f"⏭ [{idx}/{total}] Skipped (already done): {ep['folder_name']}/{ep['filename']}")
            if progress_callback:
                progress_callback({"percent": pct, "current": ep_record, "summary": summary})
            _save_manifest_atomic(manifest_path, summary)
            continue

        pct_start = ((idx - 1) / total) * 100.0
        emit_progress(
            "batch",
            pct_start,
            f"▶ [{idx}/{total}] Dubbing {ep['folder_name']}/{ep['filename']}...",
            episode_index=idx,
            total_episodes=total,
        )
        if progress_callback:
            progress_callback({"percent": pct_start, "current": ep_record, "summary": summary})

        try:
            target_mp4.parent.mkdir(parents=True, exist_ok=True)
            glossary_arg = Path(ep["glossary_path"]) if ep["glossary_path"] else None

            res = runner(
                input_video=vid_path,
                config_path=config_path,
                glossary_path=glossary_arg,
                asr_mode=asr_mode,
                tts_voice=tts_voice,
                tts_provider=tts_provider,
                burn_subtitles=burn_subtitles,
                subtitle_preset=subtitle_preset,
                skip_render=False,
            )

            # Move/copy rendered MP4 from build_dir into <folder>/output_khmer/<stem>_khmer_9x16.mp4
            produced = Path(res["output_mp4"]) if res.get("output_mp4") else None
            if produced and produced.exists() and produced.resolve() != target_mp4.resolve():
                produced.replace(target_mp4)

            ep_record["status"] = "done"
            ep_record["result"] = res
            summary["done"] += 1
        except Exception as err:
            ep_record["status"] = "failed"
            ep_record["error"] = str(err)
            summary["failed"] += 1
            emit_progress("batch", (idx / total) * 100.0, f"✗ [{idx}/{total}] Failed {ep['filename']}: {err}")
            if stop_on_error:
                summary["items"].append(ep_record)
                _save_manifest_atomic(manifest_path, summary)
                break

        summary["items"].append(ep_record)
        pct_done = (idx / total) * 100.0
        _save_manifest_atomic(manifest_path, summary)
        if progress_callback:
            progress_callback({"percent": pct_done, "current": ep_record, "summary": summary})

    summary["finished_at"] = time.time()
    _save_manifest_atomic(manifest_path, summary)
    emit_progress(
        "batch",
        100.0,
        f"Batch complete: {summary['done']} done · {summary['skipped']} skipped · {summary['failed']} failed",
        summary=summary,
    )
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Batch Single-Folder & Multi-Folder 1-Click AI Drama Auto-Dubber"
    )
    parser.add_argument("folders", nargs="+", help="One or more folders containing drama episodes")
    parser.add_argument("-c", "--config", help="Path to config.json")
    parser.add_argument("--asr-mode", choices=["auto", "local", "cloud"])
    parser.add_argument("--voice", help="TTS voice (Piseth, Sreymom, Puck, etc.)")
    parser.add_argument("--tts-provider", choices=["edge", "gemini"])
    parser.add_argument("--burn-subtitles", action="store_true", help="Burn styled Khmer ASS subtitles")
    parser.add_argument("--subtitle-preset", help="Khmer ASS preset (m4u_drama, neon_amber, tiktok_box, cinema_clean)")
    parser.add_argument("--recursive", action="store_true", help="Scan subfolders recursively")
    parser.add_argument("--force", action="store_true", help="Re-process episodes even if output already exists")
    parser.add_argument("--stop-on-error", action="store_true", help="Stop entire batch if an episode fails")
    parser.add_argument("--output-root", help="Optional centralized output directory")
    parser.add_argument("--scan-only", action="store_true", help="List detected folders/episodes without running")
    args = parser.parse_args()

    if args.scan_only:
        print(json.dumps(scan_folders(args.folders, recursive=args.recursive, output_root=args.output_root), ensure_ascii=False, indent=2))
        return

    res = run_batch_folders(
        folders=args.folders,
        config_path=Path(args.config) if args.config else None,
        asr_mode=args.asr_mode,
        tts_voice=args.voice,
        tts_provider=args.tts_provider,
        burn_subtitles=True if args.burn_subtitles else None,
        subtitle_preset=args.subtitle_preset,
        recursive=args.recursive,
        skip_existing=not args.force,
        stop_on_error=args.stop_on_error,
        output_root=args.output_root,
    )
    print(json.dumps({"status": "ok", **res}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
