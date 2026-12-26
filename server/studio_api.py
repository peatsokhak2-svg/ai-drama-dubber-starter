#!/usr/bin/env python3
"""CapCut + AI Drama Studio Backend API Server (Zero External Framework Dependencies).

Serves the CapCut-style Video Editor UI from ./capcut_studio/ and exposes REST APIs
bridging the 4 Modular AI Drama Engines + Timeline FFmpeg Exporter + Khmer Gate + Glossary.

Run locally on PC:
  python3 server/studio_api.py --port 8765
"""

from __future__ import annotations

import argparse
import importlib
import json
import mimetypes
import sys
import threading
import time
import traceback
import uuid
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, Optional
from urllib.parse import parse_qs, urlparse

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from pipeline.batch_runner import run_batch_folders, scan_folders
from pipeline.config_loader import load_config, load_glossary, resolve_project_path
from pipeline.khmer_gate import validate_khmer_line
from pipeline.srt_utils import SubtitleItem, parse_srt_file, seconds_to_timecode
from pipeline.studio_exporter import (
    FILTER_PRESETS_FFMPEG,
    TimelineProject,
    build_timeline_ffmpeg_command,
    export_timeline_project,
    write_project_ass,
)
from pipeline.subtitle_styler import SUBTITLE_PRESETS
from scripts.download_models import download_all_models, get_models_status

mod_transcribe = importlib.import_module("pipeline.01_transcribe")
mod_translate = importlib.import_module("pipeline.02_translate")
mod_tts = importlib.import_module("pipeline.03_tts")
mod_render = importlib.import_module("pipeline.04_render")
mod_orchestrator = importlib.import_module("pipeline.orchestrator")

STUDIO_DIR = PROJECT_ROOT / "capcut_studio"
CONFIG_PATH = PROJECT_ROOT / "config.json"
GLOSSARY_PATH = PROJECT_ROOT / "series_glossary.json"

JOBS: Dict[str, Dict[str, Any]] = {}
JOB_CANCEL_EVENTS: Dict[str, threading.Event] = {}
JOBS_LOCK = threading.Lock()


def _create_job(kind: str) -> str:
    job_id = uuid.uuid4().hex[:10]
    with JOBS_LOCK:
        JOBS[job_id] = {
            "id": job_id,
            "kind": kind,
            "status": "running",
            "percent": 0.0,
            "message": f"Starting {kind}...",
            "result": None,
            "error": None,
            "created_at": time.time(),
        }
        JOB_CANCEL_EVENTS[job_id] = threading.Event()
    return job_id


def _update_job(job_id: str, **fields: Any) -> None:
    with JOBS_LOCK:
        if job_id in JOBS:
            JOBS[job_id].update(fields)


def _run_background_job(job_id: str, kind: str, payload: Dict[str, Any]) -> None:
    try:
        if kind == "batch":
            cancel_ev = JOB_CANCEL_EVENTS.get(job_id)

            def _on_batch_progress(info: Dict[str, Any]) -> None:
                cur = info.get("current") or {}
                _update_job(
                    job_id,
                    percent=float(info.get("percent", 0.0)),
                    message=f"[{cur.get('index', '?')}/{info['summary']['total_episodes']}] {cur.get('folder', '')}/{cur.get('filename', '')} ({cur.get('status', '')})",
                    result=info["summary"],
                )

            summary = run_batch_folders(
                folders=payload.get("folders") or [],
                asr_mode=payload.get("asr_mode"),
                tts_voice=payload.get("voice"),
                tts_provider=payload.get("provider"),
                burn_subtitles=payload.get("burn_subtitles"),
                subtitle_preset=payload.get("subtitle_preset"),
                recursive=bool(payload.get("recursive", False)),
                skip_existing=bool(payload.get("skip_existing", True)),
                stop_on_error=bool(payload.get("stop_on_error", False)),
                cancel_event=cancel_ev,
                progress_callback=_on_batch_progress,
            )
            final_status = "cancelled" if summary.get("cancelled") else "done"
            _update_job(
                job_id,
                status=final_status,
                percent=100.0,
                message=f"Batch {final_status}: {summary['done']} done · {summary['skipped']} skipped · {summary['failed']} failed",
                result=summary,
            )
            return

        if kind == "models":
            res = download_all_models(force=bool(payload.get("force", False)))
            _update_job(job_id, status="done", percent=100.0, message="Models ready!", result=res)
            return

        if kind == "asr":
            srt_path = mod_transcribe.run_transcribe(
                input_media=payload["input_path"],
                mode_override=payload.get("asr_mode"),
            )
            items, _ = parse_srt_file(srt_path)
            captions = [
                {"id": it.id, "start": it.start_sec, "end": it.end_sec, "text": it.text}
                for it in items
            ]
            _update_job(
                job_id,
                status="done",
                percent=100.0,
                message=f"Transcribed {len(captions)} lines",
                result={"srt_path": str(srt_path), "captions": captions},
            )
            return

        if kind == "translate":
            srt_path, stats = mod_translate.run_translate(input_srt=payload["input_srt"])
            items, _ = parse_srt_file(srt_path)
            captions = [
                {"id": it.id, "start": it.start_sec, "end": it.end_sec, "text": it.text}
                for it in items
            ]
            _update_job(
                job_id,
                status="done",
                percent=100.0,
                message=f"Translated {len(captions)} Khmer lines (auto-fixes={stats['tens_auto_fixes']})",
                result={"srt_path": str(srt_path), "captions": captions, "stats": stats},
            )
            return

        if kind == "tts":
            wav_path = mod_tts.run_tts(
                input_srt=payload["input_srt"],
                voice_override=payload.get("voice"),
                provider_override=payload.get("provider"),
            )
            _update_job(
                job_id,
                status="done",
                percent=100.0,
                message=f"Generated 44.1kHz Khmer VO: {wav_path.name}",
                result={"vo_wav": str(wav_path)},
            )
            return

        if kind == "full":
            res = mod_orchestrator.run_full_pipeline(
                input_video=payload["input_path"],
                asr_mode=payload.get("asr_mode"),
                tts_voice=payload.get("voice"),
                tts_provider=payload.get("provider"),
                burn_subtitles=payload.get("burn_subtitles"),
                subtitle_preset=payload.get("subtitle_preset"),
                skip_render=bool(payload.get("skip_render", False)),
            )
            captions = []
            if res.get("khmer_srt") and Path(res["khmer_srt"]).exists():
                items, _ = parse_srt_file(res["khmer_srt"])
                captions = [
                    {"id": it.id, "start": it.start_sec, "end": it.end_sec, "text": it.text}
                    for it in items
                ]
            res_out: Dict[str, Any] = {**res, "captions": captions}
            _update_job(job_id, status="done", percent=100.0, message="Full 4-Engine Auto-Dub complete!", result=res_out)
            return

        if kind == "export_timeline":
            out_mp4 = export_timeline_project(
                project_data=payload["project"],
                output_mp4=payload.get("output_mp4"),
            )
            _update_job(
                job_id,
                status="done",
                percent=100.0,
                message=f"Exported {out_mp4.name}",
                result={"output_mp4": str(out_mp4)},
            )
            return

        raise ValueError(f"Unsupported job kind: {kind}")
    except Exception as err:
        _update_job(
            job_id,
            status="error",
            message=str(err),
            error=traceback.format_exc(),
        )


class StudioRequestHandler(BaseHTTPRequestHandler):
    server_version = "AIDramaCapCutStudio/1.0"

    def log_message(self, fmt: str, *args: Any) -> None:
        # Quiet clean access logging
        pass

    def _send_json(self, data: Any, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw) if raw.strip() else {}

    def do_OPTIONS(self) -> None:
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/health":
            self._send_json({"ok": True, "studio": "CapCut + AI Drama Pro"})
            return

        if path == "/api/bootstrap":
            self._send_json(
                {
                    "config": load_config(CONFIG_PATH),
                    "glossary": load_glossary(GLOSSARY_PATH),
                    "models": get_models_status(CONFIG_PATH),
                    "subtitle_presets": sorted(SUBTITLE_PRESETS.keys()),
                    "filter_presets": sorted(FILTER_PRESETS_FFMPEG.keys()),
                }
            )
            return

        if path.startswith("/api/jobs/"):
            job_id = path.split("/api/jobs/", 1)[1].strip("/")
            with JOBS_LOCK:
                job = JOBS.get(job_id)
            if not job:
                self._send_json({"error": "Job not found"}, status=HTTPStatus.NOT_FOUND)
                return
            self._send_json(job)
            return

        if path == "/api/projects":
            cfg = load_config(CONFIG_PATH)
            proj_dir = resolve_project_path(cfg.get("project", {}).get("build_dir", "./build")) / "projects"
            proj_dir.mkdir(parents=True, exist_ok=True)
            files = sorted([p.name for p in proj_dir.glob("*.drama.json")])
            self._send_json({"projects": files})
            return

        if path == "/api/media/stream":
            qs = parse_qs(parsed.query)
            raw_p = (qs.get("path") or [""])[0]
            media_p = Path(raw_p).expanduser().resolve() if raw_p else None
            if not media_p or not media_p.is_file():
                self._send_json({"error": "Media file not found"}, status=HTTPStatus.NOT_FOUND)
                return
            ctype, _ = mimetypes.guess_type(str(media_p))
            file_size = media_p.stat().st_size
            range_hdr = self.headers.get("Range")
            if range_hdr and range_hdr.startswith("bytes="):
                spec = range_hdr.replace("bytes=", "").split(",")[0]
                start_s, _, end_s = spec.partition("-")
                start = int(start_s) if start_s else 0
                end = int(end_s) if end_s else file_size - 1
                end = min(end, file_size - 1)
                length = max(0, end - start + 1)
                self.send_response(HTTPStatus.PARTIAL_CONTENT)
                self.send_header("Content-Type", ctype or "application/octet-stream")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
                self.send_header("Content-Length", str(length))
                self.end_headers()
                with media_p.open("rb") as fh:
                    fh.seek(start)
                    self.wfile.write(fh.read(length))
            else:
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", ctype or "application/octet-stream")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Length", str(file_size))
                self.end_headers()
                self.wfile.write(media_p.read_bytes())
            return

        # Serve static CapCut Studio UI files
        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        file_path = (STUDIO_DIR / rel).resolve()
        if not str(file_path).startswith(str(STUDIO_DIR.resolve())) or not file_path.is_file():
            self._send_json({"error": "Not found"}, status=HTTPStatus.NOT_FOUND)
            return

        ctype, _ = mimetypes.guess_type(str(file_path))
        data = file_path.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", f"{ctype or 'application/octet-stream'}; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        try:
            body = self._read_json_body()
        except Exception as err:
            self._send_json({"error": f"Invalid JSON: {err}"}, status=HTTPStatus.BAD_REQUEST)
            return

        if path == "/api/batch/scan":
            folders = body.get("folders") or []
            res = scan_folders(folders=folders, recursive=bool(body.get("recursive", False)))
            self._send_json(res)
            return

        if path == "/api/batch/run":
            folders = body.get("folders") or []
            if not folders:
                self._send_json({"error": "No folders provided"}, status=HTTPStatus.BAD_REQUEST)
                return
            job_id = _create_job("batch")
            t = threading.Thread(target=_run_background_job, args=(job_id, "batch", body), daemon=True)
            t.start()
            self._send_json({"ok": True, "job_id": job_id})
            return

        if path.startswith("/api/batch/cancel/"):
            job_id = path.split("/api/batch/cancel/", 1)[1].strip("/")
            ev = JOB_CANCEL_EVENTS.get(job_id)
            if ev:
                ev.set()
                self._send_json({"ok": True, "cancelled": job_id})
                return
            self._send_json({"error": "Job not found"}, status=HTTPStatus.NOT_FOUND)
            return

        if path == "/api/config":
            if "config" in body:
                CONFIG_PATH.write_text(json.dumps(body["config"], ensure_ascii=False, indent=2), encoding="utf-8")
            if "glossary" in body:
                GLOSSARY_PATH.write_text(json.dumps(body["glossary"], ensure_ascii=False, indent=2), encoding="utf-8")
            self._send_json({"ok": True})
            return

        if path == "/api/khmer-gate/validate":
            lines = body.get("lines") or []
            results = []
            for entry in lines:
                text = str(entry.get("text", ""))
                res = validate_khmer_line(text)
                results.append(
                    {
                        "id": entry.get("id"),
                        "valid": res.valid,
                        "fixed_text": res.fixed_text,
                        "errors": res.errors,
                        "fixes_applied": res.fixes_applied,
                    }
                )
            self._send_json({"results": results})
            return

        if path == "/api/export/command":
            # Dry-run: compile exact FFmpeg command + optional ASS file preview
            try:
                proj = TimelineProject.from_dict(body.get("project") or body)
                build_dir = resolve_project_path(load_config(CONFIG_PATH).get("project", {}).get("build_dir", "./build"))
                ass_path = write_project_ass(proj, build_dir / "preview_export.ass")
                cmd = build_timeline_ffmpeg_command(proj, build_dir / "preview_export.mp4", ass_path=ass_path)
                self._send_json({"ok": True, "command": " ".join(cmd), "args": cmd, "ass_path": str(ass_path) if ass_path else None})
            except Exception as err:
                self._send_json({"error": str(err)}, status=HTTPStatus.BAD_REQUEST)
            return

        if path == "/api/projects/save":
            cfg = load_config(CONFIG_PATH)
            proj_dir = resolve_project_path(cfg.get("project", {}).get("build_dir", "./build")) / "projects"
            proj_dir.mkdir(parents=True, exist_ok=True)
            name = str(body.get("name", "untitled")).strip()
            safe = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in name) or "untitled"
            out_file = proj_dir / f"{safe}.drama.json"
            out_file.write_text(json.dumps(body, ensure_ascii=False, indent=2), encoding="utf-8")
            self._send_json({"ok": True, "path": str(out_file)})
            return

        if path == "/api/pipeline/run":
            kind = str(body.get("kind", "")).strip()
            if not kind:
                self._send_json({"error": "Missing 'kind'"}, status=HTTPStatus.BAD_REQUEST)
                return
            job_id = _create_job(kind)
            t = threading.Thread(target=_run_background_job, args=(job_id, kind, body), daemon=True)
            t.start()
            self._send_json({"ok": True, "job_id": job_id})
            return

        self._send_json({"error": "Unknown API endpoint"}, status=HTTPStatus.NOT_FOUND)


def start_server(host: str = "127.0.0.1", port: int = 8765) -> ThreadingHTTPServer:
    """Create and bind the Studio HTTP server."""
    return ThreadingHTTPServer((host, port), StudioRequestHandler)


def main() -> None:
    parser = argparse.ArgumentParser(description="CapCut + AI Drama Studio Local API Server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()

    srv = start_server(args.host, args.port)
    print(f"🎬 CapCut + AI Drama Studio running at http://{args.host}:{args.port}", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
