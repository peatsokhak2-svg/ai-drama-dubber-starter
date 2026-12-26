"""Desktop Shell Layer 2: Companion Editor UI (PySide6).

Features:
  - Interactive Zero-Drift SRT Subtitle Editor (locked timecodes, editable Khmer text)
  - Live Strict 4-Layer Khmer Validation Gate indicator per line (Khmer Unicode, No Thai, No CJK, Tens Auto-Fix)
  - One-click "Auto-Fix Khmer Tens" button (e.g. បីសិបលាន -> សាមសិបលាន)
  - Live series_glossary.json editor (Characters, Gender, Role, Pronoun Rules)
  - Direct Edge-TTS (Piseth / Sreymom) voice synthesis trigger
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Dict, List, Optional

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from pipeline.config_loader import load_glossary
from pipeline.khmer_gate import validate_khmer_line
from pipeline.srt_utils import SubtitleItem, TimecodeMap, parse_srt_file, rebuild_srt_zero_drift, write_srt_file
from pipeline.subtitle_styler import SUBTITLE_PRESETS, srt_to_styled_ass

DARK_QSS = """
QMainWindow, QWidget {
    background-color: #090e1c;
    color: #eef2ff;
    font-family: "Khmer OS Battambang", "Noto Sans Khmer", "Segoe UI", sans-serif;
    font-size: 13px;
}
QTableWidget {
    background-color: #0e1528;
    alternate-background-color: #111a31;
    gridline-color: #223055;
    border: 1px solid #243359;
    border-radius: 8px;
}
QHeaderView::section {
    background-color: #141e38;
    color: #f59e0b;
    padding: 6px;
    border: none;
    font-weight: bold;
}
QPushButton {
    background-color: #1a2747;
    color: #eef2ff;
    border: 1px solid #33487a;
    border-radius: 8px;
    padding: 7px 14px;
    font-weight: 600;
}
QPushButton:hover {
    border-color: #10b981;
    color: #6ee7b7;
}
QPushButton#primaryBtn {
    background-color: #059669;
    border-color: #10b981;
    color: #ffffff;
}
QPlainTextEdit, QComboBox {
    background-color: #0a1020;
    border: 1px solid #2b3c69;
    border-radius: 8px;
    padding: 6px;
}
QLabel#titleLabel {
    font-size: 18px;
    font-weight: 800;
    color: #f59e0b;
}
"""


def launch_editor(initial_srt: Optional[str] = None) -> int:
    """Launch the PySide6 Companion Editor GUI."""
    try:
        from PySide6.QtCore import Qt
        from PySide6.QtGui import QColor
        from PySide6.QtWidgets import (
            QApplication,
            QComboBox,
            QFileDialog,
            QHBoxLayout,
            QHeaderView,
            QLabel,
            QMainWindow,
            QMessageBox,
            QPlainTextEdit,
            QPushButton,
            QSplitter,
            QTableWidget,
            QTableWidgetItem,
            QVBoxLayout,
            QWidget,
        )
    except ImportError:
        print("PySide6 is not installed. Run: pip install PySide6", file=sys.stderr)
        return 1

    class CompanionEditorWindow(QMainWindow):
        def __init__(self, srt_file: Optional[str] = None) -> None:
            super().__init__()
            self.setWindowTitle("M4U Companion Editor UI (PySide6) — Zero-Drift Khmer Subtitle & Glossary")
            self.resize(1220, 760)
            self.current_srt_path: Optional[Path] = Path(srt_file) if srt_file else None
            self.timecode_map: TimecodeMap = {}
            self.glossary_path = PROJECT_ROOT / "series_glossary.json"

            self._build_ui()
            self._load_glossary_into_ui()
            if self.current_srt_path and self.current_srt_path.exists():
                self.load_srt(self.current_srt_path)

        def _build_ui(self) -> None:
            root = QWidget()
            self.setCentralWidget(root)
            layout = QVBoxLayout(root)
            layout.setSpacing(10)

            # Top toolbar
            top = QHBoxLayout()
            title = QLabel("🎨 Companion Editor UI · Zero-Drift SRT & Khmer Gate")
            title.setObjectName("titleLabel")
            top.addWidget(title)
            top.addStretch()

            btn_open = QPushButton("Open .SRT")
            btn_open.clicked.connect(self.on_open_srt)
            btn_fix = QPushButton("Auto-Fix Khmer Tens")
            btn_fix.clicked.connect(self.on_auto_fix_all)
            btn_export_ass = QPushButton("Export Styled .ASS")
            btn_export_ass.clicked.connect(self.on_export_ass)
            btn_save = QPushButton("Save Zero-Drift .SRT")
            btn_save.setObjectName("primaryBtn")
            btn_save.clicked.connect(self.on_save_srt)

            self.voice_combo = QComboBox()
            self.voice_combo.addItems([
                "km-KH-PisethNeural (ប្រុស · FREE)",
                "km-KH-SreymomNeural (ស្រី · FREE)",
            ])

            self.preset_combo = QComboBox()
            self.preset_combo.addItems(sorted(SUBTITLE_PRESETS.keys()))

            top.addWidget(self.voice_combo)
            top.addWidget(self.preset_combo)
            top.addWidget(btn_open)
            top.addWidget(btn_fix)
            top.addWidget(btn_export_ass)
            top.addWidget(btn_save)
            layout.addLayout(top)

            # Main splitter: Left SRT Table, Right Glossary JSON Editor
            splitter = QSplitter(Qt.Orientation.Horizontal)

            self.table = QTableWidget(0, 5)
            self.table.setAlternatingRowColors(True)
            self.table.setHorizontalHeaderLabels(["ID", "Start (Locked)", "End (Locked)", "Khmer Dialogue", "Khmer Gate"])
            header = self.table.horizontalHeader()
            header.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
            header.setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
            header.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
            header.setSectionResizeMode(3, QHeaderView.ResizeMode.Stretch)
            header.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
            self.table.itemChanged.connect(self.on_cell_changed)
            splitter.addWidget(self.table)

            right_panel = QWidget()
            r_layout = QVBoxLayout(right_panel)
            r_layout.addWidget(QLabel("📖 series_glossary.json (Inject គ្រប់ភាគ!)"))
            self.glossary_edit = QPlainTextEdit()
            r_layout.addWidget(self.glossary_edit)
            btn_save_glossary = QPushButton("Save series_glossary.json")
            btn_save_glossary.clicked.connect(self.on_save_glossary)
            r_layout.addWidget(btn_save_glossary)
            splitter.addWidget(right_panel)
            splitter.setSizes([820, 380])

            layout.addWidget(splitter)

            self.status_label = QLabel("Ready — Open a .srt file to edit subtitles with Zero-Drift timecode lock.")
            layout.addWidget(self.status_label)

        def _load_glossary_into_ui(self) -> None:
            data = load_glossary(self.glossary_path)
            self.glossary_edit.setPlainText(json.dumps(data, ensure_ascii=False, indent=2))

        def on_save_glossary(self) -> None:
            try:
                parsed = json.loads(self.glossary_edit.toPlainText())
                self.glossary_path.write_text(json.dumps(parsed, ensure_ascii=False, indent=2), encoding="utf-8")
                self.status_label.setText(f"✓ Saved {self.glossary_path.name}")
            except Exception as err:
                QMessageBox.critical(self, "Invalid JSON", str(err))

        def on_open_srt(self) -> None:
            file_path, _ = QFileDialog.getOpenFileName(self, "Open SRT Subtitle", str(PROJECT_ROOT), "Subtitles (*.srt)")
            if file_path:
                self.load_srt(Path(file_path))

        def load_srt(self, path: Path) -> None:
            items, tc_map = parse_srt_file(path)
            self.current_srt_path = path
            self.timecode_map = tc_map
            self.table.blockSignals(True)
            self.table.setRowCount(len(items))
            for row, it in enumerate(items):
                self._populate_row(row, it)
            self.table.blockSignals(False)
            self.status_label.setText(f"Loaded {len(items)} locked timecode lines from {path.name}")

        def _populate_row(self, row: int, it: SubtitleItem) -> None:
            for col, val in enumerate((str(it.id), it.start, it.end)):
                cell = QTableWidgetItem(val)
                cell.setFlags(cell.flags() & ~Qt.ItemFlag.ItemIsEditable)
                self.table.setItem(row, col, cell)

            text_cell = QTableWidgetItem(it.text)
            self.table.setItem(row, 3, text_cell)
            self._update_gate_cell(row, it.text)

        def _update_gate_cell(self, row: int, text: str) -> None:
            res = validate_khmer_line(text)
            if res.valid and not res.fixes_applied:
                badge = QTableWidgetItem("✓ PASS")
                badge.setForeground(QColor("#10b981"))
            elif res.valid and res.fixes_applied:
                badge = QTableWidgetItem("⚠ TENS CALQUE")
                badge.setForeground(QColor("#f59e0b"))
            else:
                badge = QTableWidgetItem("✗ " + ", ".join(e.split(" ")[0] for e in res.errors))
                badge.setForeground(QColor("#ef4444"))
            badge.setFlags(badge.flags() & ~Qt.ItemFlag.ItemIsEditable)
            self.table.setItem(row, 4, badge)

        def on_cell_changed(self, item: QTableWidgetItem) -> None:
            if item.column() == 3:
                self.table.blockSignals(True)
                self._update_gate_cell(item.row(), item.text())
                self.table.blockSignals(False)

        def on_auto_fix_all(self) -> None:
            fixes_count = 0
            self.table.blockSignals(True)
            for row in range(self.table.rowCount()):
                cell = self.table.item(row, 3)
                if not cell:
                    continue
                res = validate_khmer_line(cell.text())
                if res.fixes_applied:
                    cell.setText(res.fixed_text)
                    fixes_count += len(res.fixes_applied)
                self._update_gate_cell(row, cell.text())
            self.table.blockSignals(False)
            self.status_label.setText(f"✓ Applied {fixes_count} Khmer tens auto-fix(es).")

        def on_save_srt(self) -> None:
            if not self.timecode_map:
                return
            out_path = self.current_srt_path
            if out_path is None:
                chosen, _ = QFileDialog.getSaveFileName(self, "Save Zero-Drift SRT", str(PROJECT_ROOT), "Subtitles (*.srt)")
                if not chosen:
                    return
                out_path = Path(chosen)

            lines: List[Dict[str, object]] = []
            for row in range(self.table.rowCount()):
                id_cell = self.table.item(row, 0)
                txt_cell = self.table.item(row, 3)
                if id_cell and txt_cell:
                    lines.append({"id": int(id_cell.text()), "text": txt_cell.text()})

            srt_out = rebuild_srt_zero_drift(lines, self.timecode_map)
            write_srt_file(out_path, srt_out)
            self.current_srt_path = out_path
            self.status_label.setText(f"✓ Saved Zero-Drift SRT to {out_path.name}")

        def on_export_ass(self) -> None:
            if not self.timecode_map:
                QMessageBox.information(self, "No SRT Loaded", "Please open a .srt file first.")
                return
            self.on_save_srt()
            if not self.current_srt_path or not self.current_srt_path.exists():
                return
            preset = self.preset_combo.currentText()
            ass_path = srt_to_styled_ass(
                input_srt=self.current_srt_path,
                output_ass=self.current_srt_path.with_suffix(f".{preset}.ass"),
                preset=preset,
            )
            self.status_label.setText(f"✓ Exported styled 9:16 ASS ({preset}) -> {ass_path.name}")

    app = QApplication(sys.argv)
    app.setStyleSheet(DARK_QSS)
    win = CompanionEditorWindow(initial_srt)
    win.show()
    return app.exec()


if __name__ == "__main__":
    sys.exit(launch_editor(sys.argv[1] if len(sys.argv) > 1 else None))
