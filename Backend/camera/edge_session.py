"""Phiên xử lý cử chỉ thuần tọa độ 21 khớp tay cho kiến trúc Edge-AI (Browser WebGL -> WebSocket)."""
from __future__ import annotations

import math
import threading
import time
from uuid import uuid4

from .runtime import CameraRuntime


class EdgeLandmarkSession:
    """Phiên nhận diện cử chỉ độc lập cho từng người dùng trình duyệt (không dùng OpenCV/thread)."""

    def __init__(
        self,
        user_id: int | None = None,
        preferences: dict | None = None,
        session_id: str | None = None,
    ):
        self.session_id = session_id or str(uuid4())
        self.user_id = user_id
        self.created_at = time.monotonic()
        self._lock = threading.RLock()
        self._event_buffer: list[dict] = []

        self.runtime = CameraRuntime(source_factory=None, detector_factory=None)
        self.runtime.state = "running"
        self.runtime.add_gesture_listener(self._on_runtime_event)
        if preferences is not None:
            self.apply_preferences(preferences)
            cal_profile = preferences.get("calibration_profile") if isinstance(preferences, dict) else None
            if isinstance(cal_profile, dict):
                self.runtime.apply_calibration_profile(cal_profile)

    def _on_runtime_event(self, event: dict):
        self._event_buffer.append(event)

    def _drain_events(self) -> list[dict]:
        if not self._event_buffer:
            return []
        events = list(self._event_buffer)
        self._event_buffer.clear()
        return events

    @staticmethod
    def validate_hands(raw_hands) -> list[dict]:
        """Chuẩn hóa và lọc dữ liệu 21 khớp tay gửi từ trình duyệt để chống gói lỗi."""
        if not isinstance(raw_hands, list):
            return []
        clean_hands: list[dict] = []
        for idx, hand in enumerate(raw_hands[:2]):
            if not isinstance(hand, dict):
                continue
            raw_pts = hand.get("landmarks")
            if not isinstance(raw_pts, list) or len(raw_pts) != 21:
                continue
            pts: list[dict[str, float]] = []
            valid = True
            for pt in raw_pts:
                if isinstance(pt, (list, tuple)) and len(pt) >= 3:
                    x, y, z = pt[0], pt[1], pt[2]
                elif isinstance(pt, dict):
                    x, y, z = pt.get("x"), pt.get("y"), pt.get("z")
                else:
                    valid = False
                    break
                try:
                    fx, fy, fz = float(x), float(y), float(z)
                except (TypeError, ValueError):
                    valid = False
                    break
                if not (math.isfinite(fx) and math.isfinite(fy) and math.isfinite(fz)):
                    valid = False
                    break
                pts.append({"x": fx, "y": fy, "z": fz})
            if not valid:
                continue

            handedness = str(hand.get("handedness") or "Right").strip().lower()
            norm_hand = "Left" if handedness == "left" else "Right"
            try:
                score = float(hand.get("handedness_score", 1.0))
            except (TypeError, ValueError):
                score = 1.0
            if not math.isfinite(score):
                score = 1.0
            clean_hands.append({
                "index": idx,
                "handedness": norm_hand,
                "handedness_score": max(0.0, min(1.0, score)),
                "landmarks": pts,
            })
        return clean_hands

    def process_frame(
        self,
        raw_hands,
        timestamp_ms: float,
        aspect: float = 4.0 / 3.0,
        processing_ms: float = 0.0,
        *,
        include_snapshot: bool = True,
    ) -> tuple[list[dict], dict, dict | None]:
        """Chạy toàn bộ thuật toán cử chỉ trên 1 frame landmark từ trình duyệt."""
        with self._lock:
            clean_hands = self.validate_hands(raw_hands)
            try:
                ts_sec = max(0.0, float(timestamp_ms) / 1000.0)
            except (TypeError, ValueError):
                ts_sec = time.monotonic()
            try:
                res_aspect = float(aspect)
                if not math.isfinite(res_aspect) or res_aspect <= 0.1:
                    res_aspect = 4.0 / 3.0
            except (TypeError, ValueError):
                res_aspect = 4.0 / 3.0
            try:
                proc_ms = max(0.0, float(processing_ms))
            except (TypeError, ValueError):
                proc_ms = 0.0

            hud = self.runtime.process_external_landmarks(
                clean_hands,
                ts_sec,
                aspect=res_aspect,
                processing_ms=proc_ms,
            )
            events = self._drain_events()
            snap = self.snapshot() if include_snapshot else None
            return events, hud, snap

    def quick_state_sig(self) -> tuple:
        """Tạo khóa so sánh thay đổi trạng thái nhanh không tốn bộ nhớ."""
        with self._lock:
            rt = self.runtime
            meta = rt.last_meta_update
            return (
                rt.state,
                len(rt.hands),
                rt.interaction_mode,
                rt.locked,
                rt.touchpad_state.value,
                bool(rt.calibration.active),
                rt.calibration.step_index,
                meta.dwell_gesture if meta is not None else None,
                int(round(meta.dwell_progress * 10)) if (meta is not None and meta.dwell_gesture) else 0,
            )

    def apply_preferences(self, prefs: dict | None) -> tuple[dict, list[dict]]:
        with self._lock:
            self.runtime.apply_preferences(prefs)
            return self.snapshot(), self._drain_events()

    def set_handedness(self, handedness: str) -> tuple[dict, list[dict]]:
        with self._lock:
            merged = {**self.runtime.active_preferences, "handedness": handedness}
            self.runtime.apply_preferences(merged)
            return self.snapshot(), self._drain_events()

    def set_interaction(self, mode: str, context: str, revision: int) -> tuple[dict, list[dict]]:
        with self._lock:
            self.runtime.set_interaction(mode, context, revision)
            return self.snapshot(), self._drain_events()

    def set_locked(self, locked: bool) -> tuple[dict, list[dict]]:
        with self._lock:
            self.runtime.set_locked(bool(locked))
            return self.snapshot(), self._drain_events()

    def start_calibration(self) -> tuple[dict, list[dict]]:
        with self._lock:
            self.runtime.start_calibration()
            return self.snapshot(), self._drain_events()

    def cancel_calibration(self) -> tuple[dict, list[dict]]:
        with self._lock:
            self.runtime.cancel_calibration()
            return self.snapshot(), self._drain_events()

    def apply_calibration_profile(self, profile: dict) -> tuple[dict, list[dict]]:
        with self._lock:
            self.runtime.apply_calibration_profile(profile)
            return self.snapshot(), self._drain_events()

    def reset_calibration(self) -> tuple[dict, list[dict]]:
        with self._lock:
            self.runtime.reset_calibration()
            return self.snapshot(), self._drain_events()

    def snapshot(self, compact: bool = False) -> dict:
        with self._lock:
            snap = {"session_id": self.session_id, "engine": "browser", **self.runtime.snapshot()}
        if compact and snap.get("hands"):
            snap["hands"] = [
                {
                    "index": h.get("index", 0),
                    "handedness": h.get("handedness", "Right"),
                    "handedness_score": h.get("handedness_score", 1.0),
                    "landmark_count": len(h.get("landmarks") or []),
                }
                for h in snap["hands"]
            ]
        return snap

    def close(self):
        with self._lock:
            self.runtime.remove_gesture_listener(self._on_runtime_event)
            self.runtime.state = "stopped"
            self._event_buffer.clear()


class EdgeSessionRegistry:
    """Quản lý đồng thời nhiều phiên WebSocket Edge-AI theo từng người dùng."""

    def __init__(self):
        self._lock = threading.RLock()
        self._sessions: dict[str, EdgeLandmarkSession] = {}

    def register(self, session: EdgeLandmarkSession):
        with self._lock:
            self._sessions[session.session_id] = session

    def unregister(self, session_id: str):
        with self._lock:
            session = self._sessions.pop(session_id, None)
        if session is not None:
            session.close()

    def active_count(self) -> int:
        with self._lock:
            return len(self._sessions)

    def apply_preferences_for_user(self, user_id: int, preferences: dict) -> int:
        with self._lock:
            targets = [s for s in self._sessions.values() if s.user_id == user_id]
        for session in targets:
            session.apply_preferences(preferences)
        return len(targets)

    def apply_calibration_for_user(self, user_id: int, profile: dict | None, *, clear: bool = False) -> int:
        with self._lock:
            targets = [s for s in self._sessions.values() if s.user_id == user_id]
        for session in targets:
            if clear or profile is None:
                session.reset_calibration()
            else:
                session.apply_calibration_profile(profile)
        return len(targets)

    def reset_preferences_for_user(self, user_id: int) -> int:
        with self._lock:
            targets = [s for s in self._sessions.values() if s.user_id == user_id]
        for session in targets:
            session.reset_calibration()
            session.apply_preferences(None)
        return len(targets)
