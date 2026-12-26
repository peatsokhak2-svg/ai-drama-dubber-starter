"""CapCut Desktop Pro Obsidian Dark QSS Theme for 100% Native PySide6/Qt6."""

CAPCUT_DARK_QSS = """
QMainWindow, QDialog, QWidget {
    background-color: #0d0e11;
    color: #f3f5fa;
    font-family: "Khmer OS Battambang", "Noto Sans Khmer", "Segoe UI", "Inter", sans-serif;
    font-size: 12px;
}

QSplitter::handle {
    background-color: #23262f;
}
QSplitter::handle:horizontal { width: 2px; }
QSplitter::handle:vertical { height: 2px; }

QFrame#topBar {
    background-color: #141519;
    border-bottom: 1px solid #2a2d38;
}
QFrame#paneFrame {
    background-color: #141519;
    border: 1px solid #23262f;
}
QFrame#playerStageFrame {
    background-color: #090a0d;
    border: 1px solid #23262f;
}
QFrame#timelineToolbar {
    background-color: #141519;
    border-top: 1px solid #2a2d38;
    border-bottom: 1px solid #2a2d38;
}
QFrame#cardBox {
    background-color: #1b1d23;
    border: 1px solid #2a2d38;
    border-radius: 8px;
}

QLabel#brandLabel {
    font-size: 14px;
    font-weight: 800;
    color: #00d4ff;
}
QLabel#sectionTitle {
    font-size: 12px;
    font-weight: 700;
    color: #e2e8f0;
}
QLabel#mutedLabel {
    color: #939bb0;
    font-size: 11px;
}
QLabel#timecodeLabel {
    font-family: "JetBrains Mono", "Consolas", monospace;
    font-size: 13px;
    font-weight: 700;
    color: #00d4ff;
}
QLabel#duckBadge {
    font-family: "JetBrains Mono", "Consolas", monospace;
    font-size: 11px;
    padding: 3px 8px;
    border-radius: 5px;
    background-color: #1b1d23;
    border: 1px solid #2a2d38;
    color: #939bb0;
}
QLabel#duckBadge[ducking="true"] {
    background-color: rgba(245, 158, 11, 0.18);
    border-color: #f59e0b;
    color: #fcd34d;
}

QTabWidget::pane {
    border: none;
    background-color: #141519;
}
QTabBar::tab {
    background-color: #0d0e11;
    color: #939bb0;
    padding: 7px 9px;
    border: none;
    border-bottom: 2px solid transparent;
    font-weight: 600;
    font-size: 11px;
}
QTabBar::tab:hover {
    color: #f3f5fa;
    background-color: #1b1d23;
}
QTabBar::tab:selected {
    color: #00d4ff;
    border-bottom: 2px solid #00d4ff;
    background-color: #141519;
}

QPushButton {
    background-color: #1b1d23;
    color: #f3f5fa;
    border: 1px solid #2f3340;
    border-radius: 6px;
    padding: 5px 10px;
    font-weight: 600;
}
QPushButton:hover {
    border-color: #00d4ff;
    color: #00d4ff;
}
QPushButton:disabled {
    opacity: 0.45;
    color: #5e667a;
    border-color: #23262f;
}
QPushButton#exportBtn {
    background-color: #00d4ff;
    color: #061018;
    border: none;
    border-radius: 7px;
    padding: 6px 16px;
    font-weight: 800;
}
QPushButton#exportBtn:hover {
    background-color: #33e0ff;
    color: #061018;
}
QPushButton#aiPrimaryBtn {
    background-color: #10b981;
    color: #04130e;
    border: none;
    border-radius: 7px;
    padding: 8px 12px;
    font-weight: 800;
}
QPushButton#aiPrimaryBtn:hover {
    background-color: #34d399;
    color: #04130e;
}
QPushButton#dangerBtn {
    background-color: rgba(239, 68, 68, 0.16);
    border: 1px solid #ef4444;
    color: #fca5a5;
}
QPushButton#playBtn {
    background-color: #23262f;
    border: 1px solid #00d4ff;
    color: #00d4ff;
    min-width: 42px;
    font-size: 14px;
}

QLineEdit, QPlainTextEdit, QTextEdit, QComboBox, QSpinBox, QDoubleSpinBox {
    background-color: #0d0e11;
    color: #f3f5fa;
    border: 1px solid #2f3340;
    border-radius: 6px;
    padding: 5px 8px;
}
QLineEdit:focus, QPlainTextEdit:focus, QTextEdit:focus, QComboBox:focus {
    border-color: #00d4ff;
}

QListWidget, QTableWidget {
    background-color: #0d0e11;
    alternate-background-color: #141519;
    border: 1px solid #2a2d38;
    border-radius: 6px;
    gridline-color: #23262f;
}
QHeaderView::section {
    background-color: #1b1d23;
    color: #939bb0;
    padding: 5px;
    border: none;
    border-bottom: 1px solid #2a2d38;
    font-weight: 700;
    font-size: 11px;
}

QProgressBar {
    background-color: #0d0e11;
    border: 1px solid #2a2d38;
    border-radius: 4px;
    text-align: center;
    height: 12px;
    font-size: 10px;
}
QProgressBar::chunk {
    background-color: qlineargradient(x1:0, y1:0, x2:1, y2:0, stop:0 #00d4ff, stop:1 #10b981);
    border-radius: 3px;
}

QSlider::groove:horizontal {
    height: 4px;
    background: #2a2d38;
    border-radius: 2px;
}
QSlider::handle:horizontal {
    background: #00d4ff;
    width: 12px;
    height: 12px;
    margin: -4px 0;
    border-radius: 6px;
}
QSlider::sub-page:horizontal {
    background: #00d4ff;
    border-radius: 2px;
}

QCheckBox::indicator {
    width: 15px;
    height: 15px;
    border-radius: 4px;
    border: 1px solid #3a3f4f;
    background-color: #0d0e11;
}
QCheckBox::indicator:checked {
    background-color: #00d4ff;
    border-color: #00d4ff;
}

QScrollBar:vertical, QScrollBar:horizontal {
    background: #0d0e11;
    width: 8px;
    height: 8px;
}
QScrollBar::handle:vertical, QScrollBar::handle:horizontal {
    background: #2f3340;
    border-radius: 4px;
}
"""
