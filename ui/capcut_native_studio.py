#!/usr/bin/env python3
"""Entrypoint for the 100% Pure Native PySide6/Qt6 CapCut × AI Drama Desktop Studio (No Web / No Electron)."""

from __future__ import annotations

import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))


def main() -> int:
    try:
        from ui.native_studio.main_window import launch_native_studio
    except ImportError as err:
        print(
            f"PySide6 is required for the 100% Native Desktop Studio ({err}).\n"
            "Install it with: pip install -r requirements.txt",
            file=sys.stderr,
        )
        return 1

    initial_video = sys.argv[1] if len(sys.argv) > 1 else None
    return launch_native_studio(initial_video=initial_video)


if __name__ == "__main__":
    sys.exit(main())
