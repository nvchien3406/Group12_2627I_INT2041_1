"""Index-finger pointer and scale-normalized thumb/index pinch for Highlight/Note mode."""
from collections import deque
import numpy as np
from .filters.one_euro import OneEuroFilter3D


class NoteEngine:
    def __init__(self, pinch_on=0.28, pinch_off=0.45, confirm_seconds=0.035, line_stabilize=True):
        self.pinch_on = float(pinch_on)
        self.pinch_off = float(pinch_off)
        self.confirm_seconds = float(confirm_seconds)
        self.line_stabilize = bool(line_stabilize)
        self.filter = OneEuroFilter3D(min_cutoff=5.0, beta=1.0)
        self.stroke_id = 0
        self.reset()

    def apply_calibration(self, pinch_on=None, pinch_off=None):
        """Áp dụng ngưỡng chụm cá nhân hóa an toàn."""
        if pinch_on is not None:
            self.pinch_on = float(np.clip(pinch_on, 0.18, 0.38))
        if pinch_off is not None:
            self.pinch_off = float(np.clip(pinch_off, max(0.28, self.pinch_on + 0.08), 0.60))
        elif self.pinch_off < self.pinch_on + 0.08:
            self.pinch_off = float(np.clip(self.pinch_on + 0.12, 0.28, 0.60))

    def reset(self):
        self.filter.reset()
        self.armed = False  # Require an open pinch after entry, tracking loss or mode change.
        self.drawing = False
        self.candidate_at = None
        self.candidate_point = None
        self.offset = np.zeros(2)
        self.last_time = None
        self.stroke_origin = None
        self.line_y = None
        self.line_locked = False
        self._recent_y = deque(maxlen=6)

    def _clear_stroke_state(self):
        self.drawing = False
        self.candidate_at = None
        self.offset[:] = 0
        self.stroke_origin = None
        self.line_y = None
        self.line_locked = False
        self._recent_y.clear()

    def update(self, landmarks, timestamp, aspect=1.0):
        if self.last_time is not None and timestamp - self.last_time > 0.25:
            self.reset()
        if landmarks is None:
            self.reset()
            return {
                "state": "lost",
                "x": None,
                "y": None,
                "stroke_id": None,
                "pinch_ratio": None,
                "armed": False,
                "line_locked": False,
            }
        coords = np.asarray(landmarks, dtype=float)
        if coords.shape != (21, 3) or not np.isfinite(coords).all():
            return self.update(None, timestamp, aspect)
        self.last_time = timestamp
        metric = coords[:, :2] * [aspect, 1]
        palm = max(np.linalg.norm(metric[9] - metric[0]), np.linalg.norm(metric[17] - metric[5]), 0.03)
        pinch = float(np.linalg.norm(metric[4] - metric[8]) / palm)
        point = self.filter.filter(coords[8:9], timestamp)[0, :2].astype(float)

        if pinch >= self.pinch_off:
            self.armed = True
            self._clear_stroke_state()
        elif not self.drawing:
            if pinch <= self.pinch_on and self.armed:
                if self.candidate_at is None:
                    self.candidate_at = timestamp
                    self.candidate_point = point.copy()
                if timestamp - self.candidate_at >= self.confirm_seconds:
                    self.drawing = True
                    self.stroke_id += 1
                    # Start at the aimed point, not the shifted tip after pinching.
                    self.offset = self.candidate_point - point
                    self.stroke_origin = None
                    self.line_y = None
                    self.line_locked = False
                    self._recent_y.clear()
            else:
                self.candidate_at = None

        if self.drawing:
            point = point + self.offset
            if self.stroke_origin is None:
                self.stroke_origin = point.copy()
                self.line_y = float(point[1])
                self._recent_y.append(self.line_y)
            elif self.line_stabilize:
                self._recent_y.append(float(point[1]))
                dx = abs(float(point[0]) - float(self.stroke_origin[0]))
                dy = abs(float(point[1]) - float(self.stroke_origin[1]))
                dy_recent = abs(float(point[1]) - float(self.line_y))

                if not self.line_locked:
                    if dx >= 0.025 and (dy / (dx + 1e-6)) < 0.22:
                        self.line_locked = True
                        self.line_y = float(np.median(list(self._recent_y)))
                if self.line_locked:
                    if dy_recent > 0.038:
                        self.line_locked = False
                        self.line_y = float(point[1])
                    else:
                        stabilized_y = 0.85 * float(self.line_y) + 0.15 * float(point[1])
                        point[1] = stabilized_y
                        self.line_y = stabilized_y
                else:
                    self.line_y = float(point[1])
        elif self.candidate_at is not None:
            point = self.candidate_point

        # A comfortable camera interaction area maps to the visible PDF area.
        pointer = (point - 0.10) / 0.80
        if np.any(pointer < 0) or np.any(pointer > 1):
            return self.update(None, timestamp, aspect)
        return {
            "state": "draw" if self.drawing else "hover",
            "x": float(pointer[0]),
            "y": float(pointer[1]),
            "stroke_id": self.stroke_id if self.drawing else None,
            "pinch_ratio": pinch,
            "armed": bool(self.armed),
            "line_locked": bool(self.line_locked),
        }
