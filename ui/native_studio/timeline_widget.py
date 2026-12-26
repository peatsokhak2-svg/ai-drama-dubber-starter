"""100% Native PySide6/Qt6 QPainter 5-Track CapCut Magnetic Timeline Widget.

Renders:
  - Interactive Time Ruler + draggable CapCut Cyan Playhead Needle (#00D4FF)
  - Track T  : Khmer SRT Captions (Zero-Drift locked, live 4-Layer Khmer Gate dot)
  - Track FX : Drama Stickers & Overlays
  - Track V1 : Main Video Clips (filmstrip notches, click select, drag move, left/right trim)
  - Track A1 : Khmer VO PCM Waveform (Piseth / Sreymom + atempo badge)
  - Track A2 : Original BG Audio Waveform with visual Sidechain Ducking dips (18%)
"""

from __future__ import annotations

from typing import Any, Optional, Tuple

from PySide6.QtCore import QPointF, QRectF, Qt, Signal
from PySide6.QtGui import QBrush, QColor, QFont, QLinearGradient, QMouseEvent, QPainter, QPen, QPolygonF
from PySide6.QtWidgets import QScrollArea, QWidget

from pipeline.khmer_gate import validate_khmer_line
from ui.native_studio.models import NativeStudioController, NativeVideoClip

HEADER_W = 128
RULER_H = 26
LANE_SPECS = [
    ("captions", "T", "Khmer SRT", 40, QColor("#7c3aed")),
    ("fx", "FX", "Stickers/FX", 36, QColor("#d97706")),
    ("video", "V1", "Main Video", 54, QColor("#00d4ff")),
    ("vo", "A1", "Khmer VO", 42, QColor("#10b981")),
    ("bg", "A2", "BG 18% Duck", 38, QColor("#6366f1")),
]


class TimelineCanvas(QWidget):
    """High-DPI QPainter multi-track timeline canvas."""

    playheadChanged = Signal(float)
    selectionChanged = Signal(str, object)
    timelineEdited = Signal()

    def __init__(self, controller: NativeStudioController, parent: Optional[QWidget] = None) -> None:
        super().__init__(parent)
        self.controller = controller
        self.pixels_per_sec: float = 80.0
        self.playhead_sec: float = 1.2
        self.selected: Tuple[str, Any] = ("video", "v_1")
        self.snap_enabled: bool = True

        self._drag_mode: Optional[str] = None  # "scrub" | "move_v" | "trim_l" | "trim_r"
        self._drag_clip: Optional[NativeVideoClip] = None
        self._drag_start_x: float = 0.0
        self._drag_orig_start: float = 0.0
        self._drag_orig_trim_l: float = 0.0
        self._drag_orig_trim_r: float = 0.0

        self.setMouseTracking(True)
        total_h = RULER_H + sum(s[3] for s in LANE_SPECS) + 10
        self.setMinimumHeight(total_h)
        self.sync_width()

    def sync_width(self) -> None:
        dur = self.controller.project.total_duration() + 4.0
        w = int(HEADER_W + dur * self.pixels_per_sec)
        self.setMinimumWidth(max(920, w))
        self.update()

    def set_zoom(self, px_per_sec: float) -> None:
        self.pixels_per_sec = max(35.0, min(180.0, px_per_sec))
        self.sync_width()

    def set_playhead(self, sec: float) -> None:
        self.playhead_sec = max(0.0, min(self.controller.project.total_duration(), sec))
        self.update()

    def _time_to_x(self, sec: float) -> float:
        return HEADER_W + sec * self.pixels_per_sec

    def _x_to_time(self, x: float) -> float:
        return max(0.0, (x - HEADER_W) / self.pixels_per_sec)

    def _lane_y_bounds(self, lane_key: str) -> Tuple[int, int]:
        y = RULER_H
        for key, _, _, h, _ in LANE_SPECS:
            if key == lane_key:
                return y, y + h
            y += h
        return RULER_H, RULER_H + 40

    def paintEvent(self, _event: Any) -> None:
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        w = self.width()
        h = self.height()
        proj = self.controller.project

        # Background
        p.fillRect(0, 0, w, h, QColor("#0d0e11"))

        # Ruler background
        p.fillRect(0, 0, w, RULER_H, QColor("#141519"))
        p.setPen(QPen(QColor("#2a2d38"), 1))
        p.drawLine(0, RULER_H, w, RULER_H)

        # Ruler ticks & time labels
        max_sec = int(proj.total_duration() + 5)
        step = 1 if self.pixels_per_sec >= 75 else 2
        font_mono = QFont("Consolas", 8)
        p.setFont(font_mono)
        for s in range(0, max_sec + 1):
            x = self._time_to_x(float(s))
            if x > w:
                break
            is_major = (s % step == 0)
            p.setPen(QPen(QColor("#646e8a" if is_major else "#323747"), 1))
            tick_h = 12 if is_major else 6
            p.drawLine(int(x), RULER_H - tick_h, int(x), RULER_H)
            if is_major:
                p.setPen(QColor("#939bb0"))
                p.drawText(int(x) + 3, 12, f"{s // 60:02d}:{s % 60:02d}")

        # Draw lanes & track headers
        y = RULER_H
        for key, badge, title, lh, badge_col in LANE_SPECS:
            if key == "video":
                p.fillRect(HEADER_W, y, w - HEADER_W, lh, QColor("#11141c"))
            p.setPen(QPen(QColor("#222530"), 1))
            p.drawLine(0, y + lh, w, y + lh)
            y += lh

        # Draw clips on each lane
        self._draw_captions_lane(p)
        self._draw_fx_lane(p)
        self._draw_video_lane(p)
        self._draw_vo_lane(p)
        self._draw_bg_lane(p)

        # Draw left sticky track headers on top so clips never bleed into headers
        p.fillRect(0, 0, HEADER_W, h, QColor("#141519"))
        p.setPen(QPen(QColor("#2a2d38"), 1))
        p.drawLine(HEADER_W, 0, HEADER_W, h)
        p.setPen(QColor("#8089a0"))
        p.setFont(QFont("Segoe UI", 8, QFont.Weight.Bold))
        p.drawText(10, 17, "TRACKS")

        y = RULER_H
        for key, badge, title, lh, badge_col in LANE_SPECS:
            if key == "video":
                p.fillRect(0, y, HEADER_W, lh, QColor(0, 212, 255, 16))
            p.setPen(QPen(QColor("#222530"), 1))
            p.drawLine(0, y + lh, HEADER_W, y + lh)

            # Badge pill
            badge_rect = QRectF(8, y + (lh - 18) / 2, 24, 18)
            p.setBrush(QColor(badge_col.red(), badge_col.green(), badge_col.blue(), 55))
            p.setPen(Qt.PenStyle.NoPen)
            p.drawRoundedRect(badge_rect, 4, 4)
            p.setPen(badge_col)
            p.setFont(QFont("Segoe UI", 8, QFont.Weight.Bold))
            p.drawText(badge_rect, Qt.AlignmentFlag.AlignCenter, badge)

            # Track title
            p.setPen(QColor("#cfd6e8"))
            p.setFont(QFont("Segoe UI", 9))
            p.drawText(QRectF(38, y, HEADER_W - 42, lh), Qt.AlignmentFlag.AlignVCenter, title)
            y += lh

        # Draw Cyan Playhead Needle (#00D4FF)
        px = self._time_to_x(self.playhead_sec)
        if px >= HEADER_W:
            cyan = QColor("#00d4ff")
            p.setBrush(cyan)
            p.setPen(Qt.PenStyle.NoPen)
            head_poly = QPolygonF(
                [
                    QPointF(px - 6, 0),
                    QPointF(px + 6, 0),
                    QPointF(px + 6, 10),
                    QPointF(px, 17),
                    QPointF(px - 6, 10),
                ]
            )
            p.drawPolygon(head_poly)
            p.setPen(QPen(cyan, 1.8))
            p.drawLine(int(px), 15, int(px), h)

        p.end()

    def _draw_captions_lane(self, p: QPainter) -> None:
        y1, y2 = self._lane_y_bounds("captions")
        for cap in self.controller.project.captions:
            x1 = self._time_to_x(cap.start)
            cw = max(24.0, cap.duration * self.pixels_per_sec)
            rect = QRectF(x1, y1 + 4, cw, (y2 - y1) - 8)
            is_sel = self.selected == ("caption", cap.id)

            grad = QLinearGradient(rect.topLeft(), rect.bottomRight())
            grad.setColorAt(0, QColor("#432874"))
            grad.setColorAt(1, QColor("#2e1d54"))
            p.setBrush(QBrush(grad))
            p.setPen(QPen(QColor("#00d4ff" if is_sel else "#7c3aed"), 2.0 if is_sel else 1.2))
            p.drawRoundedRect(rect, 5, 5)

            # 4-Layer Khmer Gate status dot
            gate = validate_khmer_line(cap.text)
            dot_col = QColor("#10b981") if (gate.valid and not gate.fixes_applied) else (QColor("#f59e0b") if gate.valid else QColor("#ef4444"))
            p.setBrush(dot_col)
            p.setPen(Qt.PenStyle.NoPen)
            p.drawEllipse(QPointF(rect.left() + 9, rect.center().y()), 3.5, 3.5)

            p.setPen(QColor("#f3f5fa"))
            p.setFont(QFont("Khmer OS Battambang", 9))
            p.drawText(rect.adjusted(17, 0, -6, 0), Qt.AlignmentFlag.AlignVCenter, cap.text)

    def _draw_fx_lane(self, p: QPainter) -> None:
        y1, y2 = self._lane_y_bounds("fx")
        for fx in self.controller.project.fx_clips:
            x1 = self._time_to_x(fx.start)
            cw = max(28.0, (fx.end - fx.start) * self.pixels_per_sec)
            rect = QRectF(x1, y1 + 4, cw, (y2 - y1) - 8)
            is_sel = self.selected == ("fx", fx.id)
            p.setBrush(QColor("#6b3c0b"))
            p.setPen(QPen(QColor("#00d4ff" if is_sel else "#d97706"), 2.0 if is_sel else 1.2))
            p.drawRoundedRect(rect, 5, 5)
            p.setPen(QColor("#fef3c7"))
            p.setFont(QFont("Khmer OS Battambang", 9, QFont.Weight.Bold))
            p.drawText(rect.adjusted(8, 0, -6, 0), Qt.AlignmentFlag.AlignVCenter, f"✨ {fx.label}")

    def _draw_video_lane(self, p: QPainter) -> None:
        y1, y2 = self._lane_y_bounds("video")
        for clip in self.controller.project.video_clips:
            x1 = self._time_to_x(clip.start)
            cw = max(28.0, clip.duration * self.pixels_per_sec)
            rect = QRectF(x1, y1 + 4, cw, (y2 - y1) - 8)
            is_sel = self.selected == ("video", clip.id)

            grad = QLinearGradient(rect.topLeft(), rect.bottomRight())
            grad.setColorAt(0, QColor("#1b365d"))
            grad.setColorAt(1, QColor("#14233d"))
            p.setBrush(QBrush(grad))
            p.setPen(QPen(QColor("#00d4ff" if is_sel else "#2f558c"), 2.2 if is_sel else 1.2))
            p.drawRoundedRect(rect, 6, 6)

            # Filmstrip divider ticks
            p.setPen(QPen(QColor(255, 255, 255, 18), 1))
            tx = rect.left() + 36
            while tx < rect.right() - 10:
                p.drawLine(int(tx), int(rect.top() + 3), int(tx), int(rect.bottom() - 3))
                tx += 36

            # Selected trim handles
            if is_sel:
                p.setBrush(QColor("#00d4ff"))
                p.setPen(Qt.PenStyle.NoPen)
                p.drawRoundedRect(QRectF(rect.left(), rect.top(), 6, rect.height()), 3, 3)
                p.drawRoundedRect(QRectF(rect.right() - 6, rect.top(), 6, rect.height()), 3, 3)

            p.setPen(QColor("#f3f5fa"))
            p.setFont(QFont("Segoe UI", 9, QFont.Weight.Bold))
            p.drawText(rect.adjusted(10, 4, -8, -18), Qt.AlignmentFlag.AlignVCenter, f"🎬 {clip.name}")
            p.setPen(QColor("#9ec5fe"))
            p.setFont(QFont("Consolas", 8))
            p.drawText(
                rect.adjusted(10, 22, -8, -4),
                Qt.AlignmentFlag.AlignVCenter,
                f"{clip.duration:.2f}s · {clip.speed:.2f}x · {clip.filter_preset}",
            )

    def _draw_vo_lane(self, p: QPainter) -> None:
        y1, y2 = self._lane_y_bounds("vo")
        for cap in self.controller.project.captions:
            x1 = self._time_to_x(cap.start)
            cw = max(24.0, cap.duration * self.pixels_per_sec)
            rect = QRectF(x1, y1 + 4, cw, (y2 - y1) - 8)
            p.setBrush(QColor("#0b4f3a"))
            p.setPen(QPen(QColor("#10b981"), 1.2))
            p.drawRoundedRect(rect, 5, 5)

            # Procedural PCM waveform bars
            p.setPen(Qt.PenStyle.NoPen)
            p.setBrush(QColor(110, 231, 183, 110))
            bx = rect.left() + 6
            i = 0
            cy = rect.center().y()
            while bx < rect.right() - 6:
                amp = 4 + ((cap.id * 17 + i * 29) % 11)
                p.drawRect(QRectF(bx, cy - amp, 2.5, amp * 2))
                bx += 5
                i += 1

            voice_short = "Sreymom" if "Sreymom" in cap.voice else ("Puck" if "Puck" in cap.voice else "Piseth")
            p.setPen(QColor("#ecfdf5"))
            p.setFont(QFont("Consolas", 8, QFont.Weight.Bold))
            p.drawText(rect.adjusted(7, 0, -6, 0), Qt.AlignmentFlag.AlignVCenter, f"🎙 {voice_short} ({cap.atempo:.2f}x)")

    def _draw_bg_lane(self, p: QPainter) -> None:
        y1, y2 = self._lane_y_bounds("bg")
        proj = self.controller.project
        tot = max(10.0, proj.total_duration() - 0.5)
        rect = QRectF(self._time_to_x(0.0), y1 + 4, tot * self.pixels_per_sec, (y2 - y1) - 8)
        p.setBrush(QColor("#232659"))
        p.setPen(QPen(QColor("#6366f1"), 1.2))
        p.drawRoundedRect(rect, 5, 5)

        # Draw BG waveform with visual sidechain ducking dips under active Khmer captions
        p.setPen(Qt.PenStyle.NoPen)
        cy = rect.center().y()
        bx = rect.left() + 6
        i = 0
        while bx < rect.right() - 6:
            t = self._x_to_time(bx)
            ducked = proj.ducking_enabled and (proj.active_caption_at(t) is not None)
            amp = 3 + (i % 3) if ducked else 6 + ((i * 19) % 8)
            p.setBrush(QColor(165, 180, 252, 75 if ducked else 160))
            p.drawRect(QRectF(bx, cy - amp, 3, amp * 2))
            bx += 6
            i += 1

        p.setPen(QColor("#e0e7ff"))
        p.setFont(QFont("Segoe UI", 8, QFont.Weight.Bold))
        duck_lbl = f"{int(proj.bg_volume * 100)}% Sidechain Ducked" if proj.ducking_enabled else "Flat BG Audio"
        p.drawText(rect.adjusted(8, 0, -6, 0), Qt.AlignmentFlag.AlignVCenter, f"🎵 Original BG Audio ({duck_lbl})")

    # ===================== MOUSE INTERACTION =====================
    def mousePressEvent(self, ev: QMouseEvent) -> None:
        pos = ev.position()
        x, y = pos.x(), pos.y()
        if x < HEADER_W:
            return

        # Clicking on Ruler scrubs playhead
        if y <= RULER_H:
            self._drag_mode = "scrub"
            self._update_playhead_from_x(x)
            return

        # Hit-test Captions lane
        cy1, cy2 = self._lane_y_bounds("captions")
        if cy1 <= y <= cy2:
            for cap in self.controller.project.captions:
                rx1 = self._time_to_x(cap.start)
                rx2 = rx1 + max(24.0, cap.duration * self.pixels_per_sec)
                if rx1 <= x <= rx2:
                    self.selected = ("caption", cap.id)
                    self.selectionChanged.emit("caption", cap.id)
                    self.set_playhead(cap.start + 0.05)
                    self.playheadChanged.emit(self.playhead_sec)
                    return

        # Hit-test FX lane
        fy1, fy2 = self._lane_y_bounds("fx")
        if fy1 <= y <= fy2:
            for fx in self.controller.project.fx_clips:
                rx1 = self._time_to_x(fx.start)
                rx2 = rx1 + max(28.0, (fx.end - fx.start) * self.pixels_per_sec)
                if rx1 <= x <= rx2:
                    self.selected = ("fx", fx.id)
                    self.selectionChanged.emit("fx", fx.id)
                    self.update()
                    return

        # Hit-test Main Video (V1) lane (move or left/right trim)
        vy1, vy2 = self._lane_y_bounds("video")
        if vy1 <= y <= vy2:
            for clip in self.controller.project.video_clips:
                rx1 = self._time_to_x(clip.start)
                rx2 = rx1 + max(28.0, clip.duration * self.pixels_per_sec)
                if rx1 <= x <= rx2:
                    self.selected = ("video", clip.id)
                    self.selectionChanged.emit("video", clip.id)
                    self.controller.snapshot()
                    self._drag_clip = clip
                    self._drag_start_x = x
                    self._drag_orig_start = clip.start
                    self._drag_orig_trim_l = clip.trim_start
                    self._drag_orig_trim_r = clip.trim_end
                    if x - rx1 <= 9:
                        self._drag_mode = "trim_l"
                    elif rx2 - x <= 9:
                        self._drag_mode = "trim_r"
                    else:
                        self._drag_mode = "move_v"
                    self.update()
                    return

        # Otherwise scrub playhead
        self._drag_mode = "scrub"
        self._update_playhead_from_x(x)

    def mouseMoveEvent(self, ev: QMouseEvent) -> None:
        pos = ev.position()
        x, y = pos.x(), pos.y()

        if self._drag_mode == "scrub":
            self._update_playhead_from_x(x)
            return

        if self._drag_clip is not None:
            dt = (x - self._drag_start_x) / self.pixels_per_sec
            c = self._drag_clip
            if self._drag_mode == "move_v":
                nxt = max(0.0, self._drag_orig_start + dt)
                if self.snap_enabled and abs(nxt - self.playhead_sec) < 0.2:
                    nxt = self.playhead_sec
                c.start = round(nxt, 3)
            elif self._drag_mode == "trim_r":
                c.trim_end = round(max(self._drag_orig_trim_l + 0.3, self._drag_orig_trim_r + dt * c.speed), 3)
            elif self._drag_mode == "trim_l":
                clamped = max(0.0, min(self._drag_orig_trim_r - 0.3, self._drag_orig_trim_l + dt * c.speed))
                c.trim_start = round(clamped, 3)
                c.start = round(max(0.0, self._drag_orig_start + (clamped - self._drag_orig_trim_l) / c.speed), 3)
            self.sync_width()
            self.timelineEdited.emit()
            return

        # Hover cursor hint on video clip edges
        vy1, vy2 = self._lane_y_bounds("video")
        if vy1 <= y <= vy2 and x >= HEADER_W:
            for clip in self.controller.project.video_clips:
                rx1 = self._time_to_x(clip.start)
                rx2 = rx1 + max(28.0, clip.duration * self.pixels_per_sec)
                if abs(x - rx1) <= 8 or abs(x - rx2) <= 8:
                    self.setCursor(Qt.CursorShape.SizeHorCursor)
                    return
        self.setCursor(Qt.CursorShape.ArrowCursor)

    def mouseReleaseEvent(self, _ev: QMouseEvent) -> None:
        self._drag_mode = None
        self._drag_clip = None

    def _update_playhead_from_x(self, x: float) -> None:
        t = min(self.controller.project.total_duration(), self._x_to_time(x))
        self.playhead_sec = round(t, 3)
        self.playheadChanged.emit(self.playhead_sec)
        self.update()


class CapCutNativeTimelineWidget(QScrollArea):
    """Scrollable container wrapping the QPainter multi-track TimelineCanvas."""

    def __init__(self, controller: NativeStudioController, parent: Optional[QWidget] = None) -> None:
        super().__init__(parent)
        self.canvas = TimelineCanvas(controller, self)
        self.setWidget(self.canvas)
        self.setWidgetResizable(True)
        self.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAsNeeded)
        self.setVerticalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAsNeeded)
        self.setFrameShape(QScrollArea.Shape.NoFrame)
