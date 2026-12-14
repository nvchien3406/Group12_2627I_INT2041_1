try:
    import cv2
except ImportError:
    cv2 = None
import numpy as np
from .fsm import TouchpadState
from .geometry import TouchpadBox


class HUDVisualizer:
    """Module 4: Giao Diện Phản Hồi Trực Quan (Live Camera HUD).

    Hỗ trợ đồng bộ chế độ READ (Touchpad), HIGHLIGHT (Note), LOCKED,
    vòng tiến trình Dwell Hold (FIST / THUMBS_UP) và thanh hiệu chỉnh 5s.
    """

    COLOR_HOVER = (235, 206, 135)       # Cyan / Sky Blue (BGR)
    COLOR_ACTIVE = (70, 225, 120)       # Emerald Green
    COLOR_INERTIA = (240, 120, 210)     # Magenta / Violet
    COLOR_COAST = (0, 195, 255)         # Amber Gold (occlusion coasting)
    COLOR_LOCKED = (0, 175, 255)        # Deep Amber (safe lock)
    COLOR_HIGHLIGHT = (0, 230, 255)     # Bright Yellow-Gold
    COLOR_VOICE = (240, 140, 255)       # Bright Violet-Magenta
    COLOR_IDLE = (140, 145, 140)        # Muted Gray
    COLOR_WRIST = (0, 215, 255)         # Golden Amber

    def __init__(self):
        self.gauge_history = 0.0

    def draw_hud(
        self,
        frame: np.ndarray,
        box: TouchpadBox | None,
        state: TouchpadState,
        contact_point: np.ndarray | None,
        scroll_velocity: float,
        is_inertia: bool,
        fps: float = 0.0,
        is_coasting: bool = False,
        gain_multiplier: float = 1.0,
    ) -> np.ndarray:
        """Giữ nguyên API cho run_touchpad.py: vẽ HUD chế độ READ."""
        return self.draw_mode_hud(
            frame=frame,
            interaction_mode="read",
            locked=False,
            box=box,
            state=state,
            contact_point=contact_point,
            scroll_velocity=scroll_velocity,
            is_inertia=is_inertia,
            is_coasting=is_coasting,
            fps=fps,
            gain_multiplier=gain_multiplier,
        )

    def draw_mode_hud(
        self,
        frame: np.ndarray,
        interaction_mode: str,
        locked: bool,
        box: TouchpadBox | None,
        state: TouchpadState,
        contact_point: np.ndarray | None,
        scroll_velocity: float,
        is_inertia: bool,
        is_coasting: bool = False,
        fps: float = 0.0,
        note_sample: dict | None = None,
        dwell_gesture: str | None = None,
        dwell_progress: float = 0.0,
        hand_center: tuple[float, float] | None = None,
        gain_multiplier: float = 1.0,
        calibration_status: dict | None = None,
        in_place: bool = False,
    ) -> np.ndarray:
        """Vẽ HUD chuẩn xác theo chế độ hiện hành (LOCKED / HIGHLIGHT / READ / CALIBRATION)."""
        if cv2 is None or frame is None:
            return frame
        canvas = frame if in_place else frame.copy()
        h, w = canvas.shape[:2]

        if calibration_status and calibration_status.get("active"):
            self._draw_calibration_banner(canvas, calibration_status, w, h)
            return canvas

        if locked:
            cv2.rectangle(canvas, (3, 3), (w - 4, h - 4), self.COLOR_LOCKED, 4, cv2.LINE_AA)
            self._draw_status_pill(
                canvas,
                "LOCKED (SAFE)",
                "Open hand, then hold FIST (0.7s) to unlock",
                self.COLOR_LOCKED,
            )
        elif interaction_mode == "note":
            self._draw_highlight_zone(canvas, note_sample, w, h)
            line_locked = bool(note_sample and note_sample.get("line_locked"))
            if not note_sample or note_sample.get("state") == "lost":
                title = "HIGHLIGHT: WAITING HAND"
                color = self.COLOR_IDLE
            elif not note_sample.get("armed", True):
                title = "HIGHLIGHT: OPEN PINCH"
                color = self.COLOR_COAST
            elif note_sample.get("state") == "draw":
                title = "HIGHLIGHT: DRAWING"
                color = self.COLOR_HIGHLIGHT
            else:
                title = "HIGHLIGHT: HOVER"
                color = self.COLOR_HOVER
            sub = "LineLock: ON | ThumbsUp=Read" if line_locked else "ThumbsUp (0.6s)=Read | Fist=Lock"
            self._draw_status_pill(canvas, title, sub, color)
        else:
            self._draw_read_touchpad(canvas, box, state, contact_point, is_inertia, is_coasting, w, h)
            self._draw_velocity_gauge(canvas, scroll_velocity, is_inertia, is_coasting, w, h)
            if is_coasting:
                title, color = "SCROLL: COASTING", self.COLOR_COAST
            elif is_inertia:
                title, color = "SCROLL: INERTIA", self.COLOR_INERTIA
            elif state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING):
                title, color = "SCROLL: 2-FINGER", self.COLOR_ACTIVE
            elif state == TouchpadState.HOVER:
                title, color = "SCROLL: HOVER", self.COLOR_HOVER
            else:
                title, color = "SCROLL: STANDBY", self.COLOR_IDLE
            self._draw_status_pill(canvas, title, f"FPS:{fps:.0f} | Gain x{gain_multiplier:.2f}", color)

        if dwell_gesture and dwell_progress > 0.0:
            self._draw_dwell_ring(canvas, dwell_gesture, dwell_progress, interaction_mode, locked, hand_center, w, h)

        return canvas

    def _draw_read_touchpad(
        self,
        canvas: np.ndarray,
        box: TouchpadBox | None,
        state: TouchpadState,
        contact_point: np.ndarray | None,
        is_inertia: bool,
        is_coasting: bool,
        w: int,
        h: int,
    ):
        if box is not None:
            px_min, py_min, px_max, py_max = box.to_pixel(w, h)
            if is_coasting:
                box_color = self.COLOR_COAST
            elif is_inertia:
                box_color = self.COLOR_INERTIA
            elif state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING):
                box_color = self.COLOR_ACTIVE
            elif state == TouchpadState.HOVER:
                box_color = self.COLOR_HOVER
            else:
                box_color = self.COLOR_IDLE

            thickness = 2 if state == TouchpadState.HOVER else 3
            cv2.rectangle(canvas, (px_min, py_min), (px_max, py_max), box_color, thickness, cv2.LINE_AA)
            corner_len = min(22, max(8, int((px_max - px_min) * 0.2)))
            for (x0, y0, dx, dy) in (
                (px_min, py_min, corner_len, corner_len),
                (px_max, py_min, -corner_len, corner_len),
                (px_min, py_max, corner_len, -corner_len),
                (px_max, py_max, -corner_len, -corner_len),
            ):
                cv2.line(canvas, (x0, y0), (x0 + dx, y0), box_color, 4, cv2.LINE_AA)
                cv2.line(canvas, (x0, y0), (x0, y0 + dy), box_color, 4, cv2.LINE_AA)

            cv2.putText(
                canvas,
                "TOUCHPAD",
                (px_min + 6, max(py_min - 8, 18)),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.45,
                box_color,
                1,
                cv2.LINE_AA,
            )

            wx = int(np.clip(box.wrist_x * w, 0, w - 1))
            wy = int(np.clip(box.wrist_y * h, 0, h - 1))
            cv2.circle(canvas, (wx, wy), 6, self.COLOR_WRIST, -1, cv2.LINE_AA)
            cv2.circle(canvas, (wx, wy), 10, (255, 255, 255), 1, cv2.LINE_AA)

        # Dual-shape color-blind-safe contact reticle (no red-on-green clash)
        if contact_point is not None and state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING):
            cx = int(np.clip(contact_point[0] * w, 0, w - 1))
            cy = int(np.clip(contact_point[1] * h, 0, h - 1))
            cv2.circle(canvas, (cx, cy), 12, self.COLOR_ACTIVE, 2, cv2.LINE_AA)
            cv2.rectangle(canvas, (cx - 4, cy - 4), (cx + 4, cy + 4), (255, 255, 255), -1, cv2.LINE_AA)
            cv2.rectangle(canvas, (cx - 4, cy - 4), (cx + 4, cy + 4), (20, 35, 25), 1, cv2.LINE_AA)

    def _draw_highlight_zone(self, canvas: np.ndarray, note_sample: dict | None, w: int, h: int):
        x0, y0 = int(w * 0.10), int(h * 0.10)
        x1, y1 = int(w * 0.90), int(h * 0.90)
        color = self.COLOR_HIGHLIGHT
        cv2.rectangle(canvas, (x0, y0), (x1, y1), (75, 130, 145), 1, cv2.LINE_AA)
        clen = 22
        for (px, py, dx, dy) in (
            (x0, y0, clen, clen),
            (x1, y0, -clen, clen),
            (x0, y1, clen, -clen),
            (x1, y1, -clen, -clen),
        ):
            cv2.line(canvas, (px, py), (px + dx, py), color, 3, cv2.LINE_AA)
            cv2.line(canvas, (px, py), (px, py + dy), color, 3, cv2.LINE_AA)

        cv2.putText(
            canvas,
            "HIGHLIGHT ZONE [0.10..0.90]",
            (x0 + 8, max(y0 - 7, 18)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.44,
            color,
            1,
            cv2.LINE_AA,
        )

        if note_sample and note_sample.get("x") is not None and note_sample.get("y") is not None:
            nx = 0.10 + float(note_sample["x"]) * 0.80
            ny = 0.10 + float(note_sample["y"]) * 0.80
            cx = int(np.clip(nx * w, 0, w - 1))
            cy = int(np.clip(ny * h, 0, h - 1))
            if note_sample.get("state") == "draw":
                cv2.circle(canvas, (cx, cy), 10, self.COLOR_HIGHLIGHT, -1, cv2.LINE_AA)
                cv2.circle(canvas, (cx, cy), 13, (255, 255, 255), 2, cv2.LINE_AA)
            elif not note_sample.get("armed", True):
                cv2.circle(canvas, (cx, cy), 11, self.COLOR_COAST, 2, cv2.LINE_AA)
                cv2.line(canvas, (cx - 5, cy - 5), (cx + 5, cy + 5), self.COLOR_COAST, 2, cv2.LINE_AA)
            else:
                cv2.circle(canvas, (cx, cy), 10, self.COLOR_HIGHLIGHT, 2, cv2.LINE_AA)
                cv2.circle(canvas, (cx, cy), 3, (255, 255, 255), -1, cv2.LINE_AA)

    def _draw_dwell_ring(
        self,
        canvas: np.ndarray,
        dwell_gesture: str,
        dwell_progress: float,
        interaction_mode: str,
        locked: bool,
        hand_center: tuple[float, float] | None,
        w: int,
        h: int,
    ):
        if hand_center is not None:
            cx = int(np.clip(hand_center[0] * w, 58, max(59, w - 58)))
            cy = int(np.clip(hand_center[1] * h, 58, max(59, h - 58)))
        else:
            cx, cy = w // 2, h // 2

        if dwell_gesture == "FIST":
            color = self.COLOR_ACTIVE if locked else self.COLOR_LOCKED
            label = "UNLOCKING" if locked else "LOCKING"
        elif dwell_gesture == "VOICE_CALL":
            color = self.COLOR_VOICE
            label = "VOICE MIC"
        else:
            color = self.COLOR_HOVER if interaction_mode == "note" else self.COLOR_HIGHLIGHT
            label = "-> READ" if interaction_mode == "note" else "-> HIGHLIGHT"

        cv2.circle(canvas, (cx, cy), 34, (30, 36, 32), 6, cv2.LINE_AA)
        end_angle = int(round(-90 + 360.0 * float(np.clip(dwell_progress, 0.0, 1.0))))
        cv2.ellipse(canvas, (cx, cy), (34, 34), 0.0, -90.0, float(end_angle), color, 5, cv2.LINE_AA)

        pct = int(round(dwell_progress * 100))
        cv2.putText(canvas, f"{label} {pct}%", (max(10, cx - 56), min(h - 14, cy + 54)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.48, color, 2, cv2.LINE_AA)

    def _draw_calibration_banner(self, canvas: np.ndarray, status: dict, w: int, h: int):
        x0, x1 = max(14, w // 2 - 220), min(w - 14, w // 2 + 220)
        y0, y1 = 14, 86
        overlay = canvas.copy()
        cv2.rectangle(overlay, (x0, y0), (x1, y1), (18, 26, 22), -1)
        cv2.addWeighted(overlay, 0.82, canvas, 0.18, 0, canvas)
        cv2.rectangle(canvas, (x0, y0), (x1, y1), self.COLOR_HIGHLIGHT, 1, cv2.LINE_AA)

        step = status.get("step_index", 1)
        total = status.get("total_steps", 3)
        key = status.get("step_key", "pose").upper()
        progress = float(np.clip(status.get("step_progress", 0.0), 0.0, 1.0))
        detected = bool(status.get("hand_detected", False))

        cv2.putText(canvas, f"CALIBRATION {step}/{total}: {key}", (x0 + 14, y0 + 26),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.50, self.COLOR_HIGHLIGHT, 1, cv2.LINE_AA)
        hint = "Hold steady..." if detected else "Show hand in frame..."
        cv2.putText(canvas, hint, (x0 + 14, y0 + 46), cv2.FONT_HERSHEY_SIMPLEX, 0.40, (215, 228, 220), 1, cv2.LINE_AA)

        bar_x0, bar_x1 = x0 + 14, x1 - 14
        bar_y0, bar_y1 = y0 + 56, y0 + 68
        cv2.rectangle(canvas, (bar_x0, bar_y0), (bar_x1, bar_y1), (60, 75, 65), -1)
        fill_x = bar_x0 + int((bar_x1 - bar_x0) * progress)
        if fill_x > bar_x0:
            cv2.rectangle(canvas, (bar_x0, bar_y0), (fill_x, bar_y1), self.COLOR_ACTIVE, -1)

    def _draw_velocity_gauge(self, canvas: np.ndarray, velocity: float, is_inertia: bool, is_coasting: bool, w: int, h: int):
        """Vẽ thanh đo vận tốc cuộn dọc theo mép phải."""
        gauge_x = w - 38
        gauge_w = 14
        gauge_h = int(h * 0.45)
        gauge_y = (h - gauge_h) // 2
        center_y = gauge_y + gauge_h // 2

        self.gauge_history = 0.65 * self.gauge_history + 0.35 * velocity

        overlay = canvas.copy()
        cv2.rectangle(overlay, (gauge_x - 10, gauge_y - 18), (w - 6, gauge_y + gauge_h + 18), (20, 25, 20), -1)
        cv2.addWeighted(overlay, 0.6, canvas, 0.4, 0, canvas)

        cv2.line(canvas, (gauge_x - 4, center_y), (gauge_x + gauge_w + 4, center_y), (200, 200, 200), 1, cv2.LINE_AA)

        max_vel = 160.0
        val = np.clip(self.gauge_history / max_vel, -1.0, 1.0)
        bar_len = int(val * (gauge_h // 2))

        if is_coasting:
            bar_color = self.COLOR_COAST
        elif is_inertia:
            bar_color = self.COLOR_INERTIA
        else:
            bar_color = self.COLOR_ACTIVE

        if abs(bar_len) > 2:
            if bar_len > 0:
                cv2.rectangle(canvas, (gauge_x, center_y), (gauge_x + gauge_w, center_y + bar_len), bar_color, -1)
            else:
                cv2.rectangle(canvas, (gauge_x, center_y + bar_len), (gauge_x + gauge_w, center_y), bar_color, -1)

        cv2.putText(canvas, "UP", (gauge_x - 3, gauge_y - 5), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (180, 230, 180), 1, cv2.LINE_AA)
        cv2.putText(canvas, "DN", (gauge_x - 3, gauge_y + gauge_h + 13), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (180, 230, 180), 1, cv2.LINE_AA)

    def _draw_status_pill(self, canvas: np.ndarray, title: str, subtitle: str, status_color: tuple[int, int, int]):
        overlay = canvas.copy()
        cv2.rectangle(overlay, (14, 14), (295, 66), (18, 22, 18), -1)
        cv2.addWeighted(overlay, 0.75, canvas, 0.25, 0, canvas)
        cv2.rectangle(canvas, (14, 14), (295, 66), (70, 85, 70), 1, cv2.LINE_AA)

        cv2.circle(canvas, (30, 33), 6, status_color, -1, cv2.LINE_AA)
        cv2.putText(canvas, title, (44, 38), cv2.FONT_HERSHEY_SIMPLEX, 0.45, status_color, 1, cv2.LINE_AA)
        cv2.putText(canvas, subtitle, (24, 57), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (190, 205, 195), 1, cv2.LINE_AA)
