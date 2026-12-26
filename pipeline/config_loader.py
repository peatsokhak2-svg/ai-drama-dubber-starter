"""Shared configuration, .env loading, and structured progress event helpers."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, Optional

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def load_env_file(env_path: Optional[Path] = None) -> None:
    """Load key=value pairs from .env without overriding already-set env vars."""
    path = Path(env_path) if env_path else PROJECT_ROOT / ".env"
    if not path.exists():
        return
    try:
        from dotenv import load_dotenv  # type: ignore

        load_dotenv(dotenv_path=path, override=False)
        return
    except ImportError:
        pass

    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


def load_config(config_path: Optional[Path] = None) -> Dict[str, Any]:
    """Load config.json from the project root or a custom path."""
    load_env_file()
    path = Path(config_path) if config_path else PROJECT_ROOT / "config.json"
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def load_glossary(glossary_path: Optional[Path] = None) -> Dict[str, Any]:
    """Load series_glossary.json (injected on every episode)."""
    path = Path(glossary_path) if glossary_path else PROJECT_ROOT / "series_glossary.json"
    if not path.exists():
        return {"characters": [], "pronoun_rules": [], "terms": {}}
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def resolve_project_path(rel_or_abs: str | Path, base_dir: Optional[Path] = None) -> Path:
    """Resolve a path relative to the project root unless already absolute."""
    p = Path(rel_or_abs)
    if p.is_absolute():
        return p
    return (base_dir or PROJECT_ROOT) / p


def emit_progress(stage: str, percent: float, message: str, **extra: Any) -> None:
    """Emit a structured JSON progress event on stdout for Electron / PySide6 shells."""
    payload: Dict[str, Any] = {
        "event": "progress",
        "stage": stage,
        "percent": round(max(0.0, min(100.0, percent)), 2),
        "message": message,
    }
    if extra:
        payload.update(extra)
    if os.environ.get("DUBBER_JSON_EVENTS") == "1":
        sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
        sys.stdout.flush()
    else:
        print(f"[{stage}] {percent:5.1f}% - {message}", flush=True)
