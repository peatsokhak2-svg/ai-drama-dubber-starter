#!/usr/bin/env python3
"""One-command launcher for the 100% Native PySide6/Qt6 CapCut × AI Drama Desktop Studio.

Usage on PC:
  python run_studio.py
  python run_studio.py path/to/episode01.mp4
"""

from __future__ import annotations

import sys

from ui.capcut_native_studio import main

if __name__ == "__main__":
    sys.exit(main())
