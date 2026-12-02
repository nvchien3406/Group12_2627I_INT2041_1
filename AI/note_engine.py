"""Index-finger pointer and scale-normalized thumb/index pinch for Note mode."""
import numpy as np
from .filters.one_euro import OneEuroFilter3D


class NoteEngine:
    def __init__(self, pinch_on=0.28, pinch_off=0.45, confirm_seconds=0.035):
        self.pinch_on = pinch_on
        self.pinch_off = pinch_off
        self.confirm_seconds = confirm_seconds
        self.filter = OneEuroFilter3D(min_cutoff=5.0, beta=1.0)
        self.stroke_id = 0
        self.reset()

    def reset(self):
        self.filter.reset()
        self.armed = False  # Require an open pinch after entry, tracking loss or mode change.
        self.drawing = False
        self.candidate_at = None
        self.candidate_point = None
        self.offset = np.zeros(2)
        self.last_time = None

    def update(self, landmarks, timestamp, aspect=1.0):
        if self.last_time is not None and timestamp - self.last_time > 0.25:
            self.reset()
        if landmarks is None:
            self.reset()
            return {'state': 'lost', 'x': None, 'y': None, 'stroke_id': None}
        coords = np.asarray(landmarks, dtype=float)
        if coords.shape != (21, 3) or not np.isfinite(coords).all():
            return self.update(None, timestamp, aspect)
        self.last_time = timestamp
        metric = coords[:, :2] * [aspect, 1]
        palm = max(np.linalg.norm(metric[9] - metric[0]), np.linalg.norm(metric[17] - metric[5]), .03)
        pinch = np.linalg.norm(metric[4] - metric[8]) / palm
        point = self.filter.filter(coords[8:9], timestamp)[0, :2].astype(float)
        if pinch >= self.pinch_off:
            self.armed = True
            self.drawing = False
            self.candidate_at = None
            self.offset[:] = 0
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
            else:
                self.candidate_at = None
        if self.drawing:
            point += self.offset
        elif self.candidate_at is not None:
            point = self.candidate_point
        # A comfortable camera interaction area maps to the visible PDF area.
        pointer = (point - .10) / .80
        if np.any(pointer < 0) or np.any(pointer > 1):
            return self.update(None, timestamp, aspect)
        return {'state': 'draw' if self.drawing else 'hover',
                'x': float(pointer[0]), 'y': float(pointer[1]),
                'stroke_id': self.stroke_id if self.drawing else None}
