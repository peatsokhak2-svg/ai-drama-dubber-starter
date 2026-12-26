"""100% Pure Native PySide6/Qt6 CapCut × AI Drama Studio Main Window (Zero Web / Zero Electron)."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional

from PySide6.QtCore import Qt
from PySide6.QtGui import QKeySequence, QShortcut
from PySide6.QtWidgets import (
    QApplication,
    QCheckBox,
    QComboBox,
    QDialog,
    QDoubleSpinBox,
    QFileDialog,
    QFormLayout,
    QFrame,
    QHBoxLayout,
    QHeaderView,
    QLabel,
    QLineEdit,
    QListWidget,
    QListWidgetItem,
    QMainWindow,
    QMessageBox,
    QPlainTextEdit,
    QProgressBar,
    QPushButton,
    QSlider,
    QSplitter,
    QTableWidget,
    QTableWidgetItem,
    QTabWidget,
    QVBoxLayout,
    QWidget,
)

from pipeline.batch_runner import scan_folders
from pipeline.config_loader import PROJECT_ROOT, load_glossary
from pipeline.khmer_gate import validate_khmer_line
from pipeline.srt_utils import seconds_to_timecode
from pipeline.studio_exporter import FILTER_PRESETS_FFMPEG, TimelineProject, build_timeline_ffmpeg_command
from pipeline.subtitle_styler import SUBTITLE_PRESETS
from ui.native_studio.models import NativeCaption, NativeFxClip, NativeStudioController, NativeVideoClip
from ui.native_studio.player_widget import CapCutNativePlayerWidget
from ui.native_studio.theme import CAPCUT_DARK_QSS
from ui.native_studio.timeline_widget import CapCutNativeTimelineWidget
from ui.native_studio.workers import BatchFolderWorker, PipelineWorker


def _probe_video_duration(path: Path) -> float:
    try:
        proc = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(path),
            ],
            capture_output=True,
            text=True,
            timeout=5,
        )
        val = float(proc.stdout.strip())
        if val > 0.2:
            return round(val, 2)
    except Exception:
        pass
    return 8.0


class NativeExportDialog(QDialog):
    """CapCut-style native Export Dialog with live compiled FFmpeg command preview."""

    def __init__(self, controller: NativeStudioController, parent: Optional[QWidget] = None) -> None:
        super().__init__(parent)
        self.controller = controller
        self.setWindowTitle("Export Video · CapCut × AI Drama Pro (Native Qt6)")
        self.resize(680, 470)

        lay = QVBoxLayout(self)
        form = QFormLayout()
        proj = controller.project

        self.title_edit = QLineEdit(proj.name)
        self.aspect_combo = QComboBox()
        self.aspect_combo.addItems(["9:16", "16:9", "1:1", "4:5"])
        self.aspect_combo.setCurrentText(proj.aspect_ratio)

        self.encoder_combo = QComboBox()
        self.encoder_combo.addItems(["Auto Probe (NVENC → QSV → AMF → libx264)", "h264_nvenc", "h264_qsv", "h264_amf", "libx264"])

        self.bitrate_combo = QComboBox()
        self.bitrate_combo.addItems(["8000k", "12000k", "5000k"])
        self.bitrate_combo.setCurrentText(proj.video_bitrate)

        self.sub_combo = QComboBox()
        self.sub_combo.addItems(["m4u_drama", "neon_amber", "tiktok_box", "cinema_clean", "off"])
        self.sub_combo.setCurrentText(proj.subtitle_preset if proj.burn_subtitles else "off")

        form.addRow("Project Title:", self.title_edit)
        form.addRow("Aspect Ratio (setsar=1):", self.aspect_combo)
        form.addRow("Hardware Encoder:", self.encoder_combo)
        form.addRow("Bitrate (bt709 +faststart):", self.bitrate_combo)
        form.addRow("Khmer ASS Burn-In:", self.sub_combo)
        lay.addLayout(form)

        lbl_cmd = QLabel("Compiled FFmpeg Command Preview:")
        lbl_cmd.setObjectName("sectionTitle")
        lay.addWidget(lbl_cmd)

        self.cmd_preview = QPlainTextEdit()
        self.cmd_preview.setReadOnly(True)
        self.cmd_preview.setMinimumHeight(130)
        lay.addWidget(self.cmd_preview)

        for w in (self.title_edit, self.aspect_combo, self.encoder_combo, self.bitrate_combo, self.sub_combo):
            if isinstance(w, QLineEdit):
                w.textChanged.connect(self._refresh_cmd)
            else:
                w.currentTextChanged.connect(self._refresh_cmd)

        btns = QHBoxLayout()
        btn_copy = QPushButton("Copy FFmpeg Cmd")
        btn_copy.clicked.connect(lambda: QApplication.clipboard().setText(self.cmd_preview.toPlainText()))
        btn_cancel = QPushButton("Cancel")
        btn_cancel.clicked.connect(self.reject)
        btn_go = QPushButton("🚀 Export .MP4")
        btn_go.setObjectName("exportBtn")
        btn_go.clicked.connect(self._on_accept)
        btns.addWidget(btn_copy)
        btns.addStretch()
        btns.addWidget(btn_cancel)
        btns.addWidget(btn_go)
        lay.addLayout(btns)

        self._refresh_cmd()

    def _apply_to_project(self) -> None:
        proj = self.controller.project
        proj.name = self.title_edit.text().strip() or proj.name
        proj.aspect_ratio = self.aspect_combo.currentText()
        enc = self.encoder_combo.currentText()
        proj.encoder = None if enc.startswith("Auto") else enc
        proj.video_bitrate = self.bitrate_combo.currentText()
        sub = self.sub_combo.currentText()
        proj.burn_subtitles = sub != "off"
        if sub != "off":
            proj.subtitle_preset = sub

    def _refresh_cmd(self) -> None:
        self._apply_to_project()
        try:
            tp = TimelineProject.from_dict(self.controller.project.to_exporter_dict())
            ass_preview = Path("build") / f"{tp.name}.{tp.subtitle_preset}.ass" if tp.burn_subtitles else None
            cmd = build_timeline_ffmpeg_command(tp, Path("build") / f"{tp.name}.mp4", ass_path=ass_preview)
            self.cmd_preview.setPlainText(" ".join(cmd))
        except Exception as err:
            self.cmd_preview.setPlainText(f"# Preview error: {err}")

    def _on_accept(self) -> None:
        self._apply_to_project()
        self.accept()


class CapCutNativeMainWindow(QMainWindow):
    """100% Pure PySide6/Qt6 CapCut × AI Drama Desktop Studio Window."""

    def __init__(self, initial_video: Optional[str] = None) -> None:
        super().__init__()
        self.setWindowTitle("CapCut × AI Drama Studio Pro — 100% Native PySide6/Qt6")
        self.resize(1460, 890)
        self.setMinimumSize(1120, 700)

        self.controller = NativeStudioController()
        self.glossary_path = PROJECT_ROOT / "series_glossary.json"
        self.glossary_data: Dict[str, Any] = load_glossary(self.glossary_path)
        self.media_files: List[Dict[str, Any]] = []
        self.batch_folders: List[str] = []
        self.active_worker: Optional[PipelineWorker] = None
        self.batch_worker: Optional[BatchFolderWorker] = None
        self._syncing_ui: bool = False

        self._build_ui()
        self._bind_shortcuts()
        self._load_glossary_table()

        if initial_video and Path(initial_video).is_file():
            self._import_video_paths([initial_video])

        self._refresh_all()

    # ===================== BUILD 4-PANE LAYOUT =====================
    def _build_ui(self) -> None:
        root = QWidget()
        self.setCentralWidget(root)
        outer = QVBoxLayout(root)
        outer.setContentsMargins(0, 0, 0, 0)
        outer.setSpacing(0)

        outer.addWidget(self._build_topbar())

        v_split = QSplitter(Qt.Orientation.Vertical)
        h_split = QSplitter(Qt.Orientation.Horizontal)

        # Left Pane: CapCut 7-Tab Tool Library
        left_frame = QFrame()
        left_frame.setObjectName("paneFrame")
        left_lay = QVBoxLayout(left_frame)
        left_lay.setContentsMargins(0, 0, 0, 0)
        self.left_tabs = QTabWidget()
        self.left_tabs.addTab(self._build_media_tab(), "🎬 Media")
        self.left_tabs.addTab(self._build_ai_tab(), "🤖 AI")
        self.left_tabs.addTab(self._build_batch_tab(), "📁 Batch")
        self.left_tabs.addTab(self._build_audio_tab(), "🎵 Audio")
        self.left_tabs.addTab(self._build_text_tab(), "𝐓 Text")
        self.left_tabs.addTab(self._build_lutfx_tab(), "🎨 LUT/FX")
        self.left_tabs.addTab(self._build_glossary_tab(), "📖 Gloss")
        left_lay.addWidget(self.left_tabs)

        # Center Pane: Native Qt6 Multimedia Video + Dual-Audio Player
        self.player = CapCutNativePlayerWidget(self.controller)
        self.player.playheadTicked.connect(self._on_player_ticked)

        # Right Pane: Context Inspector
        right_frame = QFrame()
        right_frame.setObjectName("paneFrame")
        right_lay = QVBoxLayout(right_frame)
        right_lay.setContentsMargins(0, 0, 0, 0)
        self.insp_tabs = QTabWidget()
        self.insp_tabs.addTab(self._build_insp_video_tab(), "Video")
        self.insp_tabs.addTab(self._build_insp_audio_tab(), "Audio")
        self.insp_tabs.addTab(self._build_insp_captions_tab(), "Captions")
        self.insp_tabs.addTab(self._build_insp_adjust_tab(), "Adjust")
        right_lay.addWidget(self.insp_tabs)

        h_split.addWidget(left_frame)
        h_split.addWidget(self.player)
        h_split.addWidget(right_frame)
        h_split.setSizes([355, 760, 335])

        # Bottom Dock: CapCut Timeline Toolbar + QPainter 5-Track Timeline
        bottom_dock = QWidget()
        b_lay = QVBoxLayout(bottom_dock)
        b_lay.setContentsMargins(0, 0, 0, 0)
        b_lay.setSpacing(0)
        b_lay.addWidget(self._build_timeline_toolbar())

        self.timeline = CapCutNativeTimelineWidget(self.controller)
        self.timeline.canvas.playheadChanged.connect(self._on_timeline_scrub)
        self.timeline.canvas.selectionChanged.connect(self._on_timeline_select)
        self.timeline.canvas.timelineEdited.connect(self._on_timeline_edited)
        b_lay.addWidget(self.timeline, 1)

        v_split.addWidget(h_split)
        v_split.addWidget(bottom_dock)
        v_split.setSizes([590, 260])

        outer.addWidget(v_split, 1)

        self.status_bar_lbl = QLabel("Ready · 100% Native PySide6/Qt6 CapCut × AI Drama Studio")
        self.statusBar().addWidget(self.status_bar_lbl)

    def _build_topbar(self) -> QFrame:
        bar = QFrame()
        bar.setObjectName("topBar")
        bar.setFixedHeight(46)
        lay = QHBoxLayout(bar)
        lay.setContentsMargins(12, 6, 12, 6)
        lay.setSpacing(8)

        brand = QLabel("🎬 CapCut × AI Drama  [Native Qt6]")
        brand.setObjectName("brandLabel")
        lay.addWidget(brand)

        btn_imp = QPushButton("+ Import Video")
        btn_imp.clicked.connect(self.on_import_video_dialog)
        btn_srt = QPushButton("+ Import SRT")
        btn_srt.clicked.connect(self.on_import_srt_dialog)
        btn_mod = QPushButton("⬇ Models")
        btn_mod.clicked.connect(lambda: self._start_pipeline_worker("models", {}))
        btn_save = QPushButton("Save Project")
        btn_save.clicked.connect(self.on_save_project)

        self.project_name_edit = QLineEdit(self.controller.project.name)
        self.project_name_edit.setFixedWidth(220)
        self.project_name_edit.textChanged.connect(lambda txt: setattr(self.controller.project, "name", txt.strip() or "drama"))

        lay.addWidget(btn_imp)
        lay.addWidget(btn_srt)
        lay.addWidget(btn_mod)
        lay.addWidget(btn_save)
        lay.addWidget(self.project_name_edit)
        lay.addStretch()

        btn_batch_jump = QPushButton("📁 Batch Folders")
        btn_batch_jump.clicked.connect(lambda: self.left_tabs.setCurrentIndex(2))
        lay.addWidget(btn_batch_jump)

        btn_export = QPushButton("Export .MP4")
        btn_export.setObjectName("exportBtn")
        btn_export.clicked.connect(self.on_open_export_dialog)
        lay.addWidget(btn_export)
        return bar

    # ===================== LEFT LIBRARY TABS =====================
    def _build_media_tab(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        top = QHBoxLayout()
        top.addWidget(QLabel("Project Media Bin"))
        top.addStretch()
        b_add = QPushButton("+ Import")
        b_add.clicked.connect(self.on_import_video_dialog)
        top.addWidget(b_add)
        lay.addLayout(top)

        self.media_list = QListWidget()
        self.media_list.itemDoubleClicked.connect(self._on_media_double_click)
        lay.addWidget(self.media_list, 1)

        hint = QLabel("Double-click a video to append to V1 Main Track.")
        hint.setObjectName("mutedLabel")
        lay.addWidget(hint)
        return w

    def _build_ai_tab(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        card = QFrame()
        card.setObjectName("cardBox")
        c_lay = QVBoxLayout(card)

        self.ai_asr_combo = QComboBox()
        self.ai_asr_combo.addItems(["auto", "local", "cloud"])
        self.ai_voice_combo = QComboBox()
        self.ai_voice_combo.addItems(["edge:km-KH-PisethNeural", "edge:km-KH-SreymomNeural", "gemini:Puck"])
        self.ai_sub_combo = QComboBox()
        self.ai_sub_combo.addItems(["m4u_drama", "neon_amber", "tiktok_box", "cinema_clean", "off"])

        c_lay.addWidget(QLabel("Engine 1 · ASR Mode (SenseVoice → Groq)"))
        c_lay.addWidget(self.ai_asr_combo)
        c_lay.addWidget(QLabel("Engine 3 · Khmer Voice (FREE Edge-TTS)"))
        c_lay.addWidget(self.ai_voice_combo)
        c_lay.addWidget(QLabel("Engine 4 · Subtitle Burn-In Preset"))
        c_lay.addWidget(self.ai_sub_combo)

        btn_full = QPushButton("⚡ 1-Click Auto-Dub (4 Engines)")
        btn_full.setObjectName("aiPrimaryBtn")
        btn_full.clicked.connect(self._on_run_full_autodub)
        c_lay.addWidget(btn_full)
        lay.addWidget(card)

        self.stage_bars: Dict[str, QProgressBar] = {}
        for key, label in (
            ("asr", "1. ASR Transcribe (16kHz + Silero VAD)"),
            ("translate", "2. Translate + Glossary + 4-Layer Gate"),
            ("tts", "3. Edge-TTS Queue + atempo (MAX 1.6x)"),
            ("render", "4. FFmpeg 9:16 + Sidechain Duck 18%"),
        ):
            row = QHBoxLayout()
            row.addWidget(QLabel(label))
            b = QPushButton("Run")
            b.setFixedWidth(54)
            b.clicked.connect(lambda _=False, k=key: self._on_run_single_stage(k))
            row.addWidget(b)
            lay.addLayout(row)
            bar = QProgressBar()
            bar.setRange(0, 100)
            bar.setValue(0)
            self.stage_bars[key] = bar
            lay.addWidget(bar)

        self.ai_log = QPlainTextEdit()
        self.ai_log.setReadOnly(True)
        self.ai_log.setPlainText("Ready · Import an episode video & click 1-Click Auto-Dub.")
        lay.addWidget(self.ai_log, 1)
        return w

    def _build_batch_tab(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)

        top = QHBoxLayout()
        top.addWidget(QLabel("Batch 1 / Multi-Folder Queue"))
        top.addStretch()
        b_add = QPushButton("+ Add Folder")
        b_add.clicked.connect(self._on_add_batch_folder)
        b_clr = QPushButton("Clear")
        b_clr.clicked.connect(self._on_clear_batch_folders)
        top.addWidget(b_add)
        top.addWidget(b_clr)
        lay.addLayout(top)

        self.batch_folder_list = QListWidget()
        self.batch_folder_list.setMaximumHeight(95)
        lay.addWidget(self.batch_folder_list)

        self.batch_skip_chk = QCheckBox("Auto-Skip ភាគរួចហើយ (RESUME ✓)")
        self.batch_skip_chk.setChecked(True)
        self.batch_rec_chk = QCheckBox("Scan Subfolders (Recursive)")
        lay.addWidget(self.batch_skip_chk)
        lay.addWidget(self.batch_rec_chk)

        btn_row = QHBoxLayout()
        self.btn_start_batch = QPushButton("🚀 1-Click Start Batch")
        self.btn_start_batch.setObjectName("aiPrimaryBtn")
        self.btn_start_batch.clicked.connect(self._on_start_batch)
        self.btn_stop_batch = QPushButton("Stop")
        self.btn_stop_batch.setObjectName("dangerBtn")
        self.btn_stop_batch.setEnabled(False)
        self.btn_stop_batch.clicked.connect(self._on_stop_batch)
        btn_row.addWidget(self.btn_start_batch, 1)
        btn_row.addWidget(self.btn_stop_batch)
        lay.addLayout(btn_row)

        self.batch_prog_bar = QProgressBar()
        self.batch_prog_bar.setRange(0, 100)
        lay.addWidget(self.batch_prog_bar)

        self.batch_table = QTableWidget(0, 3)
        self.batch_table.setHorizontalHeaderLabels(["Folder", "Episode", "Status"])
        self.batch_table.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        self.batch_table.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        self.batch_table.horizontalHeader().setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        lay.addWidget(self.batch_table, 1)
        return w

    def _build_audio_tab(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        b_vo = QPushButton("+ Load Khmer VO .WAV (Dual-Track Preview)")
        b_vo.setObjectName("aiPrimaryBtn")
        b_vo.clicked.connect(self._on_load_vo_wav)
        lay.addWidget(b_vo)

        self.vo_wav_lbl = QLabel("Khmer VO: (No .wav loaded yet)")
        self.vo_wav_lbl.setObjectName("mutedLabel")
        lay.addWidget(self.vo_wav_lbl)

        self.duck_formula_lbl = QLabel("sidechaincompress=threshold=0.03:ratio=8:attack=20:release=250")
        self.duck_formula_lbl.setWordWrap(True)
        self.duck_formula_lbl.setStyleSheet("background:#0d0e11; color:#f59e0b; padding:8px; border-radius:6px; font-family:Consolas;")
        lay.addWidget(self.duck_formula_lbl)
        lay.addStretch()
        return w

    def _build_text_tab(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)

        preset_row = QHBoxLayout()
        for preset in sorted(SUBTITLE_PRESETS.keys()):
            btn = QPushButton(preset)
            btn.clicked.connect(lambda _=False, p=preset: self._set_subtitle_preset(p))
            preset_row.addWidget(btn)
        lay.addLayout(preset_row)

        act_row = QHBoxLayout()
        b_add = QPushButton("+ Caption")
        b_add.clicked.connect(self._on_add_caption)
        b_fix = QPushButton("✓ Fix Tens")
        b_fix.clicked.connect(self._on_autofix_tens)
        b_srt = QPushButton("⬇ .SRT")
        b_srt.clicked.connect(self._on_export_srt)
        b_ass = QPushButton("⬇ .ASS")
        b_ass.clicked.connect(self._on_export_ass)
        for b in (b_add, b_fix, b_srt, b_ass):
            act_row.addWidget(b)
        lay.addLayout(act_row)

        self.caption_list = QListWidget()
        self.caption_list.itemClicked.connect(self._on_caption_list_clicked)
        lay.addWidget(self.caption_list, 1)
        return w

    def _build_lutfx_tab(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.addWidget(QLabel("Color LUT Filters (Exported via FFmpeg)"))
        for flt in sorted(FILTER_PRESETS_FFMPEG.keys()):
            b = QPushButton(f"🎨 {flt}")
            b.clicked.connect(lambda _=False, f=flt: self._apply_filter_to_selected(f))
            lay.addWidget(b)

        lay.addSpacing(10)
        lay.addWidget(QLabel("Drama Stickers (Add at Playhead)"))
        for sticker in ("ភាគ ០១", "ភាគបន្ត...", "រឿងភាគចិន និយាយខ្មែរ", "FULL HD 9:16"):
            b = QPushButton(f"✨ {sticker}")
            b.clicked.connect(lambda _=False, s=sticker: self._add_sticker(s))
            lay.addWidget(b)
        lay.addStretch()
        return w

    def _build_glossary_tab(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        hint = QLabel("Inject គ្រប់ភាគ · កូនចៅ → ថៅកែ: «ខ្ញុំ / ថៅកែ» (ហាម «អញ»!)")
        hint.setWordWrap(True)
        hint.setStyleSheet("color:#fcd34d; background:rgba(245,158,11,0.12); padding:6px; border-radius:6px;")
        lay.addWidget(hint)

        self.glossary_table = QTableWidget(0, 4)
        self.glossary_table.setHorizontalHeaderLabels(["中文", "ខ្មែរ", "M/F", "Role"])
        self.glossary_table.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Stretch)
        lay.addWidget(self.glossary_table, 1)

        row = QHBoxLayout()
        b_add = QPushButton("+ Character")
        b_add.clicked.connect(self._on_add_glossary_row)
        b_save = QPushButton("Save series_glossary.json")
        b_save.setObjectName("aiPrimaryBtn")
        b_save.clicked.connect(self._on_save_glossary)
        row.addWidget(b_add)
        row.addWidget(b_save)
        lay.addLayout(row)
        return w

    # ===================== RIGHT INSPECTOR TABS =====================
    def _build_insp_video_tab(self) -> QWidget:
        w = QWidget()
        form = QFormLayout(w)

        self.insp_speed = QDoubleSpinBox()
        self.insp_speed.setRange(0.25, 4.0)
        self.insp_speed.setSingleStep(0.05)
        self.insp_speed.setValue(1.0)
        self.insp_speed.valueChanged.connect(self._on_insp_video_changed)

        self.insp_scale = QSlider(Qt.Orientation.Horizontal)
        self.insp_scale.setRange(50, 200)
        self.insp_scale.setValue(100)
        self.insp_scale.valueChanged.connect(self._on_insp_video_changed)

        self.insp_opacity = QSlider(Qt.Orientation.Horizontal)
        self.insp_opacity.setRange(0, 100)
        self.insp_opacity.setValue(100)
        self.insp_opacity.valueChanged.connect(self._on_insp_video_changed)

        self.insp_filter = QComboBox()
        self.insp_filter.addItems(sorted(FILTER_PRESETS_FFMPEG.keys()))
        self.insp_filter.currentTextChanged.connect(self._on_insp_video_changed)

        form.addRow("Clip Speed (x):", self.insp_speed)
        form.addRow("Scale (%):", self.insp_scale)
        form.addRow("Opacity (%):", self.insp_opacity)
        form.addRow("Color LUT:", self.insp_filter)
        return w

    def _build_insp_audio_tab(self) -> QWidget:
        w = QWidget()
        form = QFormLayout(w)

        self.insp_vo_vol = QSlider(Qt.Orientation.Horizontal)
        self.insp_vo_vol.setRange(0, 200)
        self.insp_vo_vol.setValue(100)
        self.insp_vo_vol.valueChanged.connect(self._on_insp_audio_changed)

        self.insp_bg_vol = QSlider(Qt.Orientation.Horizontal)
        self.insp_bg_vol.setRange(0, 100)
        self.insp_bg_vol.setValue(18)
        self.insp_bg_vol.valueChanged.connect(self._on_insp_audio_changed)

        self.insp_duck_chk = QCheckBox("Enable Sidechain Ducking")
        self.insp_duck_chk.setChecked(True)
        self.insp_duck_chk.toggled.connect(self._on_insp_audio_changed)

        self.insp_thresh = QDoubleSpinBox()
        self.insp_thresh.setRange(0.01, 0.25)
        self.insp_thresh.setSingleStep(0.01)
        self.insp_thresh.setValue(0.03)
        self.insp_thresh.valueChanged.connect(self._on_insp_audio_changed)

        self.insp_ratio = QDoubleSpinBox()
        self.insp_ratio.setRange(2.0, 20.0)
        self.insp_ratio.setValue(8.0)
        self.insp_ratio.valueChanged.connect(self._on_insp_audio_changed)

        form.addRow("Khmer VO Vol (%):", self.insp_vo_vol)
        form.addRow("BG Duck Vol (%):", self.insp_bg_vol)
        form.addRow(self.insp_duck_chk)
        form.addRow("Threshold:", self.insp_thresh)
        form.addRow("Ratio:", self.insp_ratio)
        return w

    def _build_insp_captions_tab(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)

        top = QHBoxLayout()
        self.insp_locked_tc = QLabel("🔒 00:00:00,000 → 00:00:00,000")
        self.insp_locked_tc.setObjectName("timecodeLabel")
        self.insp_gate_lbl = QLabel("✓ PASS")
        top.addWidget(self.insp_locked_tc, 1)
        top.addWidget(self.insp_gate_lbl)
        lay.addLayout(top)

        self.insp_cap_edit = QPlainTextEdit()
        self.insp_cap_edit.setMaximumHeight(95)
        self.insp_cap_edit.textChanged.connect(self._on_insp_caption_edited)
        lay.addWidget(self.insp_cap_edit)

        b_fix = QPushButton("✓ Auto-Fix Khmer Tens (បីសិប→សាមសិប)")
        b_fix.clicked.connect(self._on_autofix_tens)
        lay.addWidget(b_fix)

        form = QFormLayout()
        self.insp_font_size = QSlider(Qt.Orientation.Horizontal)
        self.insp_font_size.setRange(28, 84)
        self.insp_font_size.setValue(58)
        self.insp_font_size.valueChanged.connect(self._on_insp_substyle_changed)

        self.insp_margin_v = QSlider(Qt.Orientation.Horizontal)
        self.insp_margin_v.setRange(40, 420)
        self.insp_margin_v.setValue(240)
        self.insp_margin_v.valueChanged.connect(self._on_insp_substyle_changed)

        form.addRow("ASS Font Size:", self.insp_font_size)
        form.addRow("Bottom MarginV:", self.insp_margin_v)
        lay.addLayout(form)
        lay.addStretch()
        return w

    def _build_insp_adjust_tab(self) -> QWidget:
        w = QWidget()
        form = QFormLayout(w)
        self.insp_bright = QSlider(Qt.Orientation.Horizontal)
        self.insp_bright.setRange(-40, 40)
        self.insp_bright.setValue(0)
        self.insp_bright.valueChanged.connect(self._on_insp_adjust_changed)

        self.insp_contrast = QSlider(Qt.Orientation.Horizontal)
        self.insp_contrast.setRange(50, 180)
        self.insp_contrast.setValue(100)
        self.insp_contrast.valueChanged.connect(self._on_insp_adjust_changed)

        self.insp_sat = QSlider(Qt.Orientation.Horizontal)
        self.insp_sat.setRange(0, 200)
        self.insp_sat.setValue(100)
        self.insp_sat.valueChanged.connect(self._on_insp_adjust_changed)

        form.addRow("Brightness:", self.insp_bright)
        form.addRow("Contrast:", self.insp_contrast)
        form.addRow("Saturation:", self.insp_sat)
        return w

    def _build_timeline_toolbar(self) -> QFrame:
        bar = QFrame()
        bar.setObjectName("timelineToolbar")
        bar.setFixedHeight(36)
        lay = QHBoxLayout(bar)
        lay.setContentsMargins(10, 3, 10, 3)
        lay.setSpacing(6)

        b_split = QPushButton("✂ Split (Ctrl+B)")
        b_split.clicked.connect(self.on_split_clip)
        b_del = QPushButton("🗑 Delete")
        b_del.clicked.connect(self.on_delete_selected)
        b_dup = QPushButton("⧉ Duplicate")
        b_dup.clicked.connect(self.on_duplicate_selected)
        b_undo = QPushButton("↶ Undo")
        b_undo.clicked.connect(self.on_undo)
        b_redo = QPushButton("↷ Redo")
        b_redo.clicked.connect(self.on_redo)

        for b in (b_split, b_del, b_dup, b_undo, b_redo):
            lay.addWidget(b)

        lay.addStretch()
        lay.addWidget(QLabel("Zoom:"))
        self.zoom_slider = QSlider(Qt.Orientation.Horizontal)
        self.zoom_slider.setRange(35, 180)
        self.zoom_slider.setValue(80)
        self.zoom_slider.setFixedWidth(120)
        self.zoom_slider.valueChanged.connect(lambda v: self.timeline.canvas.set_zoom(float(v)))
        lay.addWidget(self.zoom_slider)
        return bar

    # ===================== SHORTCUTS =====================
    def _bind_shortcuts(self) -> None:
        QShortcut(QKeySequence(Qt.Key.Key_Space), self, activated=self.player.toggle_play)
        QShortcut(QKeySequence("Ctrl+B"), self, activated=self.on_split_clip)
        QShortcut(QKeySequence("Ctrl+D"), self, activated=self.on_duplicate_selected)
        QShortcut(QKeySequence("Ctrl+Z"), self, activated=self.on_undo)
        QShortcut(QKeySequence("Ctrl+Y"), self, activated=self.on_redo)
        QShortcut(QKeySequence(Qt.Key.Key_Delete), self, activated=self.on_delete_selected)
        QShortcut(QKeySequence(Qt.Key.Key_Left), self, activated=lambda: self.player.seek(self.player.playhead_sec - 0.1))
        QShortcut(QKeySequence(Qt.Key.Key_Right), self, activated=lambda: self.player.seek(self.player.playhead_sec + 0.1))

    # ===================== SYNC & REFRESH =====================
    def _refresh_all(self) -> None:
        self.timeline.canvas.sync_width()
        self._refresh_caption_list()
        self._sync_inspector()
        self.player.refresh_frame()

    def _refresh_caption_list(self) -> None:
        self.caption_list.clear()
        for cap in sorted(self.controller.project.captions, key=lambda c: c.start):
            gate = validate_khmer_line(cap.text)
            icon = "🟢" if (gate.valid and not gate.fixes_applied) else ("🟡" if gate.valid else "🔴")
            item = QListWidgetItem(f"{icon} #{cap.id} [{seconds_to_timecode(cap.start)[3:8]}] {cap.text}")
            item.setData(Qt.ItemDataRole.UserRole, cap.id)
            self.caption_list.addItem(item)

    def _selected_video_clip(self) -> Optional[NativeVideoClip]:
        kind, item_id = self.timeline.canvas.selected
        if kind == "video":
            found = next((c for c in self.controller.project.video_clips if c.id == item_id), None)
            if found:
                return found
        return self.controller.project.video_clips[0] if self.controller.project.video_clips else None

    def _selected_caption(self) -> Optional[NativeCaption]:
        kind, item_id = self.timeline.canvas.selected
        if kind == "caption":
            found = next((c for c in self.controller.project.captions if c.id == item_id), None)
            if found:
                return found
        return self.controller.project.active_caption_at(self.player.playhead_sec) or (
            self.controller.project.captions[0] if self.controller.project.captions else None
        )

    def _sync_inspector(self) -> None:
        self._syncing_ui = True
        try:
            clip = self._selected_video_clip()
            if clip:
                self.insp_speed.setValue(clip.speed)
                self.insp_scale.setValue(clip.scale)
                self.insp_opacity.setValue(clip.opacity)
                self.insp_filter.setCurrentText(clip.filter_preset)
                self.insp_bright.setValue(int(clip.brightness * 100))
                self.insp_contrast.setValue(int(clip.contrast * 100))
                self.insp_sat.setValue(int(clip.saturation * 100))

            proj = self.controller.project
            self.insp_vo_vol.setValue(int(proj.vo_volume * 100))
            self.insp_bg_vol.setValue(int(proj.bg_volume * 100))
            self.insp_duck_chk.setChecked(proj.ducking_enabled)
            self.insp_thresh.setValue(proj.ducking_threshold)
            self.insp_ratio.setValue(proj.ducking_ratio)
            self.duck_formula_lbl.setText(
                f"sidechaincompress=threshold={proj.ducking_threshold:.2f}:ratio={proj.ducking_ratio:g}:"
                f"attack={proj.ducking_attack:g}:release={proj.ducking_release:g}"
            )

            cap = self._selected_caption()
            if cap:
                self.insp_locked_tc.setText(f"🔒 #{cap.id} · {seconds_to_timecode(cap.start)} → {seconds_to_timecode(cap.end)}")
                if self.insp_cap_edit.toPlainText() != cap.text:
                    self.insp_cap_edit.setPlainText(cap.text)
                gate = validate_khmer_line(cap.text)
                if gate.valid and not gate.fixes_applied:
                    self.insp_gate_lbl.setText("✓ PASS")
                    self.insp_gate_lbl.setStyleSheet("color:#10b981; font-weight:bold;")
                elif gate.valid:
                    self.insp_gate_lbl.setText("⚠ TENS CALQUE")
                    self.insp_gate_lbl.setStyleSheet("color:#f59e0b; font-weight:bold;")
                else:
                    self.insp_gate_lbl.setText("✗ FAILED")
                    self.insp_gate_lbl.setStyleSheet("color:#ef4444; font-weight:bold;")
        finally:
            self._syncing_ui = False

    # ===================== HANDLERS =====================
    def _on_player_ticked(self, sec: float) -> None:
        self.timeline.canvas.set_playhead(sec)

    def _on_timeline_scrub(self, sec: float) -> None:
        self.player.seek(sec)
        self._sync_inspector()

    def _on_timeline_select(self, kind: str, _item_id: Any) -> None:
        if kind == "caption":
            self.insp_tabs.setCurrentIndex(2)
        elif kind == "video":
            self.insp_tabs.setCurrentIndex(0)
        self._sync_inspector()

    def _on_timeline_edited(self) -> None:
        self.player.refresh_frame()
        self._sync_inspector()

    def on_import_video_dialog(self) -> None:
        files, _ = QFileDialog.getOpenFileNames(
            self, "Import Video Files", str(PROJECT_ROOT), "Videos (*.mp4 *.mkv *.mov *.avi *.webm)"
        )
        if files:
            self._import_video_paths(files)

    def _import_video_paths(self, paths: List[str]) -> None:
        # Replace sample placeholder clips on first real import
        if self.controller.project.video_clips and not Path(self.controller.project.video_clips[0].src).is_file():
            self.controller.project.video_clips.clear()

        for fp in paths:
            p = Path(fp)
            dur = _probe_video_duration(p)
            self.media_files.append({"path": str(p), "name": p.name, "duration": dur})
            self.media_list.addItem(f"🎬 {p.name} ({dur:.1f}s)")
            clip = self.controller.add_video_clip(p, duration_sec=dur)
            self.timeline.canvas.selected = ("video", clip.id)
        self.player.seek(0.0)
        self._refresh_all()
        self.status_bar_lbl.setText(f"Imported {len(paths)} video file(s) to V1 Main Track")

    def _on_media_double_click(self, item: QListWidgetItem) -> None:
        idx = self.media_list.row(item)
        if 0 <= idx < len(self.media_files):
            m = self.media_files[idx]
            clip = self.controller.add_video_clip(m["path"], duration_sec=m["duration"])
            self.timeline.canvas.selected = ("video", clip.id)
            self._refresh_all()

    def on_import_srt_dialog(self) -> None:
        path, _ = QFileDialog.getOpenFileName(self, "Import SRT Subtitle", str(PROJECT_ROOT), "Subtitles (*.srt)")
        if path:
            count = self.controller.load_srt(path)
            self._refresh_all()
            self.status_bar_lbl.setText(f"Loaded {count} Zero-Drift subtitles from {Path(path).name}")

    def on_save_project(self) -> None:
        path, _ = QFileDialog.getSaveFileName(
            self, "Save CapCut × AI Drama Project", str(PROJECT_ROOT / "build" / f"{self.controller.project.name}.drama.json"), "Drama Project (*.drama.json)"
        )
        if path:
            out = self.controller.save_project_json(path)
            self.status_bar_lbl.setText(f"✓ Saved project: {out.name}")

    def on_split_clip(self) -> None:
        right = self.controller.split_clip_at(self.player.playhead_sec)
        if right:
            self.timeline.canvas.selected = ("video", right.id)
            self._refresh_all()
            self.status_bar_lbl.setText(f"✂ Split clip at {self.player.playhead_sec:.2f}s")

    def on_delete_selected(self) -> None:
        kind, item_id = self.timeline.canvas.selected
        if self.controller.delete_item(kind, item_id):
            self._refresh_all()

    def on_duplicate_selected(self) -> None:
        kind, item_id = self.timeline.canvas.selected
        if kind == "video":
            dup = self.controller.duplicate_video_clip(str(item_id))
            if dup:
                self.timeline.canvas.selected = ("video", dup.id)
                self._refresh_all()

    def on_undo(self) -> None:
        if self.controller.undo():
            self._refresh_all()

    def on_redo(self) -> None:
        if self.controller.redo():
            self._refresh_all()

    def _on_load_vo_wav(self) -> None:
        path, _ = QFileDialog.getOpenFileName(self, "Load Khmer VO .WAV", str(PROJECT_ROOT), "Audio (*.wav *.mp3)")
        if path:
            self.controller.project.vo_wav = path
            self.player.load_vo_wav(path)
            self.vo_wav_lbl.setText(f"Khmer VO: {Path(path).name} (Dual-Track Active ✓)")
            self.status_bar_lbl.setText(f"🎙 Loaded Khmer VO: {Path(path).name}")

    def _set_subtitle_preset(self, preset: str) -> None:
        self.controller.project.subtitle_preset = preset
        self.ai_sub_combo.setCurrentText(preset)
        self.player.refresh_frame()

    def _on_add_caption(self) -> None:
        self.controller.snapshot()
        nxt_id = max((c.id for c in self.controller.project.captions), default=0) + 1
        cap = NativeCaption(
            id=nxt_id,
            start=round(self.player.playhead_sec, 2),
            end=round(self.player.playhead_sec + 2.5, 2),
            text="សួស្តី ថៅកែ ចិន!",
        )
        self.controller.project.captions.append(cap)
        self.timeline.canvas.selected = ("caption", cap.id)
        self.insp_tabs.setCurrentIndex(2)
        self._refresh_all()

    def _on_autofix_tens(self) -> None:
        count = self.controller.auto_fix_all_khmer_tens()
        self._refresh_all()
        self.status_bar_lbl.setText(f"✓ Applied {count} Khmer tens auto-fix(es)")

    def _on_export_srt(self) -> None:
        path, _ = QFileDialog.getSaveFileName(self, "Export Khmer .SRT", str(PROJECT_ROOT / "build" / f"{self.controller.project.name}.km.srt"), "Subtitles (*.srt)")
        if path:
            self.controller.export_srt(path)
            self.status_bar_lbl.setText(f"✓ Exported {Path(path).name}")

    def _on_export_ass(self) -> None:
        path, _ = QFileDialog.getSaveFileName(self, "Export Styled .ASS", str(PROJECT_ROOT / "build" / f"{self.controller.project.name}.ass"), "ASS Subtitles (*.ass)")
        if path:
            self.controller.export_ass(path)
            self.status_bar_lbl.setText(f"✓ Exported {Path(path).name}")

    def _on_caption_list_clicked(self, item: QListWidgetItem) -> None:
        cap_id = item.data(Qt.ItemDataRole.UserRole)
        cap = next((c for c in self.controller.project.captions if c.id == cap_id), None)
        if cap:
            self.timeline.canvas.selected = ("caption", cap.id)
            self.player.seek(cap.start + 0.05)
            self.insp_tabs.setCurrentIndex(2)
            self._sync_inspector()

    def _apply_filter_to_selected(self, flt: str) -> None:
        clip = self._selected_video_clip()
        if clip:
            clip.filter_preset = flt
            self._refresh_all()

    def _add_sticker(self, label: str) -> None:
        self.controller.snapshot()
        fx = NativeFxClip(
            id=f"fx_{len(self.controller.project.fx_clips) + 1}",
            label=label,
            start=round(self.player.playhead_sec, 2),
            end=round(self.player.playhead_sec + 3.5, 2),
        )
        self.controller.project.fx_clips.append(fx)
        self._refresh_all()

    def _on_insp_video_changed(self) -> None:
        if self._syncing_ui:
            return
        clip = self._selected_video_clip()
        if not clip:
            return
        clip.speed = self.insp_speed.value()
        clip.scale = self.insp_scale.value()
        clip.opacity = self.insp_opacity.value()
        clip.filter_preset = self.insp_filter.currentText()
        self.timeline.canvas.sync_width()
        self.player.refresh_frame()

    def _on_insp_audio_changed(self) -> None:
        if self._syncing_ui:
            return
        proj = self.controller.project
        proj.vo_volume = self.insp_vo_vol.value() / 100.0
        proj.bg_volume = self.insp_bg_vol.value() / 100.0
        proj.ducking_enabled = self.insp_duck_chk.isChecked()
        proj.ducking_threshold = self.insp_thresh.value()
        proj.ducking_ratio = self.insp_ratio.value()
        self._sync_inspector()
        self.timeline.canvas.update()
        self.player.refresh_frame()

    def _on_insp_caption_edited(self) -> None:
        if self._syncing_ui:
            return
        cap = self._selected_caption()
        if not cap:
            return
        cap.text = self.insp_cap_edit.toPlainText()
        self._refresh_caption_list()
        self._sync_inspector()
        self.timeline.canvas.update()
        self.player.refresh_frame()

    def _on_insp_substyle_changed(self) -> None:
        if self._syncing_ui:
            return
        self.controller.project.font_size = self.insp_font_size.value()
        self.controller.project.margin_v = self.insp_margin_v.value()
        self.player.refresh_frame()

    def _on_insp_adjust_changed(self) -> None:
        if self._syncing_ui:
            return
        clip = self._selected_video_clip()
        if not clip:
            return
        clip.brightness = self.insp_bright.value() / 100.0
        clip.contrast = self.insp_contrast.value() / 100.0
        clip.saturation = self.insp_sat.value() / 100.0
        self.player.refresh_frame()

    # ===================== GLOSSARY =====================
    def _load_glossary_table(self) -> None:
        chars = self.glossary_data.get("characters") or []
        self.glossary_table.setRowCount(len(chars))
        for r, ch in enumerate(chars):
            for c, key in enumerate(("zh", "km", "gender", "role")):
                self.glossary_table.setItem(r, c, QTableWidgetItem(str(ch.get(key, ""))))

    def _on_add_glossary_row(self) -> None:
        r = self.glossary_table.rowCount()
        self.glossary_table.insertRow(r)
        for c, val in enumerate(("", "", "M", "Supporting")):
            self.glossary_table.setItem(r, c, QTableWidgetItem(val))

    def _on_save_glossary(self) -> None:
        chars = []
        for r in range(self.glossary_table.rowCount()):
            zh = self.glossary_table.item(r, 0).text().strip() if self.glossary_table.item(r, 0) else ""
            km = self.glossary_table.item(r, 1).text().strip() if self.glossary_table.item(r, 1) else ""
            gender = self.glossary_table.item(r, 2).text().strip() if self.glossary_table.item(r, 2) else "M"
            role = self.glossary_table.item(r, 3).text().strip() if self.glossary_table.item(r, 3) else ""
            if zh or km:
                chars.append({"zh": zh, "km": km, "gender": gender or "M", "role": role})
        self.glossary_data["characters"] = chars
        self.glossary_path.write_text(json.dumps(self.glossary_data, ensure_ascii=False, indent=2), encoding="utf-8")
        self.status_bar_lbl.setText("✓ Saved series_glossary.json (Inject គ្រប់ភាគ!)")

    # ===================== 4-ENGINE WORKERS =====================
    def _start_pipeline_worker(self, kind: str, payload: Dict[str, Any]) -> None:
        if self.active_worker and self.active_worker.isRunning():
            QMessageBox.information(self, "Busy", "A pipeline engine job is already running.")
            return
        self.active_worker = PipelineWorker(kind, payload, self)
        self.active_worker.progress.connect(self._on_worker_progress)
        self.active_worker.completed.connect(self._on_worker_completed)
        self.active_worker.failed.connect(self._on_worker_failed)
        self.active_worker.start()

    def _on_worker_progress(self, stage: str, pct: float, msg: str) -> None:
        if stage in self.stage_bars:
            self.stage_bars[stage].setValue(int(pct))
        self.ai_log.appendPlainText(f"[{stage.upper()} {pct:.0f}%] {msg}")
        self.status_bar_lbl.setText(msg)

    def _on_worker_completed(self, data: Dict[str, Any]) -> None:
        self.ai_log.appendPlainText(f"✓ Completed: {data.get('kind')}")
        if data.get("khmer_srt") and Path(data["khmer_srt"]).is_file():
            self.controller.load_srt(data["khmer_srt"])
        elif data.get("srt_path") and Path(data["srt_path"]).is_file():
            self.controller.load_srt(data["srt_path"])
        if data.get("vo_wav") and Path(data["vo_wav"]).is_file():
            self.controller.project.vo_wav = data["vo_wav"]
            self.player.load_vo_wav(data["vo_wav"])
            self.vo_wav_lbl.setText(f"Khmer VO: {Path(data['vo_wav']).name}")
        self._refresh_all()
        if data.get("output_mp4"):
            QMessageBox.information(self, "Export Complete", f"Video exported successfully:\n{data['output_mp4']}")

    def _on_worker_failed(self, err: str) -> None:
        self.ai_log.appendPlainText(f"✗ Error:\n{err}")
        QMessageBox.warning(self, "Engine Error", err.splitlines()[0])

    def _on_run_full_autodub(self) -> None:
        clip = self._selected_video_clip()
        if not clip or not Path(clip.src).is_file():
            QMessageBox.information(self, "Import Video First", "សូម Import វីដេអូ (.mp4) ជាមុនសិន!")
            return
        provider, voice = self.ai_voice_combo.currentText().split(":", 1)
        sub = self.ai_sub_combo.currentText()
        self._start_pipeline_worker(
            "full",
            {
                "input_path": clip.src,
                "asr_mode": self.ai_asr_combo.currentText(),
                "provider": provider,
                "voice": voice,
                "burn_subtitles": sub != "off",
                "subtitle_preset": None if sub == "off" else sub,
            },
        )

    def _on_run_single_stage(self, stage: str) -> None:
        if stage == "render":
            self.on_open_export_dialog()
            return
        clip = self._selected_video_clip()
        if stage == "asr":
            if not clip or not Path(clip.src).is_file():
                QMessageBox.information(self, "Import Video", "សូម Import វីដេអូ (.mp4) ជាមុនសិន!")
                return
            self._start_pipeline_worker("asr", {"input_path": clip.src, "asr_mode": self.ai_asr_combo.currentText()})
            return
        srt_file, _ = QFileDialog.getOpenFileName(self, f"Select .SRT for {stage}", str(PROJECT_ROOT / "build"), "Subtitles (*.srt)")
        if not srt_file:
            return
        provider, voice = self.ai_voice_combo.currentText().split(":", 1)
        self._start_pipeline_worker(stage, {"input_srt": srt_file, "provider": provider, "voice": voice})

    def on_open_export_dialog(self) -> None:
        dlg = NativeExportDialog(self.controller, self)
        if dlg.exec() == QDialog.DialogCode.Accepted:
            clip = self._selected_video_clip()
            if not clip or not Path(clip.src).is_file():
                QMessageBox.information(self, "Demo Clips Only", "សូម Import វីដេអូ (.mp4) ពិតៗមុននឹង Export .MP4! (អ្នកអាច Copy FFmpeg Command ពីផ្ទាំង Export បាន)")
                return
            self._start_pipeline_worker("export_timeline", {"project": self.controller.project.to_exporter_dict()})

    # ===================== BATCH SINGLE / MULTI-FOLDER =====================
    def _on_add_batch_folder(self) -> None:
        folder = QFileDialog.getExistingDirectory(self, "Select Drama Series Folder (Repeat to add multiple folders)")
        if folder and folder not in self.batch_folders:
            self.batch_folders.append(folder)
            self._refresh_batch_scan()

    def _on_clear_batch_folders(self) -> None:
        self.batch_folders.clear()
        self.batch_folder_list.clear()
        self.batch_table.setRowCount(0)
        self.batch_prog_bar.setValue(0)

    def _refresh_batch_scan(self) -> None:
        scan = scan_folders(self.batch_folders, recursive=self.batch_rec_chk.isChecked())
        self.batch_folder_list.clear()
        for f in scan["folders"]:
            g_lbl = "✓ Custom Glossary" if f["has_custom_glossary"] else "Default Glossary"
            self.batch_folder_list.addItem(f"📁 {f['name']} · {f['episode_count']} ep(s) · {g_lbl}")

        eps = scan["episodes"]
        self.batch_table.setRowCount(len(eps))
        for r, ep in enumerate(eps):
            self.batch_table.setItem(r, 0, QTableWidgetItem(ep["folder_name"]))
            self.batch_table.setItem(r, 1, QTableWidgetItem(ep["filename"]))
            self.batch_table.setItem(r, 2, QTableWidgetItem("SKIPPED" if ep["already_done"] else "PENDING"))

    def _on_start_batch(self) -> None:
        if not self.batch_folders:
            QMessageBox.information(self, "No Folders", "សូមចុច + Add Folder ដើម្បីជ្រើសរើស ១ ឬ ច្រើន Folders ជាមុនសិន!")
            return
        self._refresh_batch_scan()
        provider, voice = self.ai_voice_combo.currentText().split(":", 1)
        sub = self.ai_sub_combo.currentText()

        self.batch_worker = BatchFolderWorker(
            folders=list(self.batch_folders),
            options={
                "asr_mode": self.ai_asr_combo.currentText(),
                "provider": provider,
                "voice": voice,
                "burn_subtitles": sub != "off",
                "subtitle_preset": None if sub == "off" else sub,
                "recursive": self.batch_rec_chk.isChecked(),
                "skip_existing": self.batch_skip_chk.isChecked(),
            },
            parent=self,
        )
        self.batch_worker.episodeUpdated.connect(self._on_batch_progress)
        self.batch_worker.completed.connect(self._on_batch_done)
        self.batch_worker.failed.connect(self._on_worker_failed)
        self.btn_start_batch.setEnabled(False)
        self.btn_stop_batch.setEnabled(True)
        self.batch_worker.start()

    def _on_stop_batch(self) -> None:
        if self.batch_worker:
            self.batch_worker.request_cancel()

    def _on_batch_progress(self, info: Dict[str, Any]) -> None:
        self.batch_prog_bar.setValue(int(info.get("percent", 0)))
        cur = info.get("current") or {}
        idx = int(cur.get("index", 1)) - 1
        if 0 <= idx < self.batch_table.rowCount():
            self.batch_table.setItem(idx, 2, QTableWidgetItem(str(cur.get("status", "")).upper()))
        self.status_bar_lbl.setText(f"Batch: {cur.get('folder', '')}/{cur.get('filename', '')} ({cur.get('status', '')})")

    def _on_batch_done(self, summary: Dict[str, Any]) -> None:
        self.btn_start_batch.setEnabled(True)
        self.btn_stop_batch.setEnabled(False)
        self.batch_prog_bar.setValue(100)
        msg = f"Batch Done: {summary['done']} done · {summary['skipped']} skipped · {summary['failed']} failed"
        self.status_bar_lbl.setText(msg)
        QMessageBox.information(self, "Batch Complete", msg)


def launch_native_studio(initial_video: Optional[str] = None) -> int:
    """Launch the 100% Native PySide6/Qt6 CapCut × AI Drama Desktop App."""
    import sys

    app = QApplication(sys.argv)
    app.setStyleSheet(CAPCUT_DARK_QSS)
    win = CapCutNativeMainWindow(initial_video=initial_video)
    win.show()
    return app.exec()
