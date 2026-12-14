"""Meta-state controller (LOCKED <-> READ <-> HIGHLIGHT) with dwell-confirmed disjoint gestures."""
from dataclasses import dataclass
from enum import Enum
import numpy as np


class MetaState(str, Enum):
    LOCKED = "LOCKED"
    READ = "READ"
    HIGHLIGHT = "HIGHLIGHT"


@dataclass
class MetaUpdate:
    state: MetaState
    locked: bool
    interaction_mode: str  # "read" | "note"
    changed: bool
    action: str | None     # "LOCK" | "UNLOCK" | "MODE_TO_HIGHLIGHT" | "MODE_TO_READ" | "VOICE_TRIGGER" | None
    dwell_gesture: str | None  # "FIST" | "THUMBS_UP" | "VOICE_CALL" | None
    dwell_progress: float  # 0.0 .. 1.0


class MetaControlFSM:
    """Điều phối chuyển trạng thái & kích hoạt giọng nói bằng cử chỉ hình học tách biệt.

    - Nắm đấm (FIST_HOLD, 0.7s): Chỉ chuyển READ <-> LOCKED.
    - Giơ ngón cái (THUMBS_UP_HOLD, 0.6s): Đổi qua lại READ <-> HIGHLIGHT (note).
    - Giơ Cái & Út kiểu Gọi (VOICE_CALL_HOLD, 0.5s): Mở 1 lượt nghe giọng nói (hoặc nói lại từ đầu).
    """

    def __init__(
        self,
        mode_dwell_seconds: float = 0.60,
        lock_dwell_seconds: float = 0.70,
        voice_dwell_seconds: float = 0.50,
        cooldown_seconds: float = 0.3,
        max_hand_speed: float = 0.85,
    ):
        self.mode_dwell_seconds = float(mode_dwell_seconds)
        self.lock_dwell_seconds = float(lock_dwell_seconds)
        self.voice_dwell_seconds = float(voice_dwell_seconds)
        self.cooldown_seconds = float(cooldown_seconds)
        self.max_hand_speed = float(max_hand_speed)
        self.reset()

    def reset(self):
        self.state = MetaState.READ
        self._active_mode = MetaState.READ
        self.cooldown_until = 0.0
        self._waiting_for_open = False
        self._open_since = None
        self._open_hold_since = None
        self._open_seen_until = -1.0
        self._clear_dwell()
        self._last_center = None
        self._last_time = None

    def _clear_dwell(self):
        self._pending_gesture = None
        self._pending_center = None
        self._last_match = None
        self._held_seconds = 0.0
        self._pending_duration = None

    def _dwell_progress(self):
        if self._pending_duration is not None:
            duration = self._pending_duration
        elif self._pending_gesture == "FIST":
            duration = self.lock_dwell_seconds
        elif self._pending_gesture == "VOICE_CALL":
            duration = self.voice_dwell_seconds
        else:
            duration = self.mode_dwell_seconds
        return min(1.0, self._held_seconds / max(duration, 1e-4))

    @property
    def waiting_for_open(self):
        return self._waiting_for_open

    @property
    def locked(self) -> bool:
        return self.state == MetaState.LOCKED

    @property
    def interaction_mode(self) -> str:
        return "note" if self._active_mode == MetaState.HIGHLIGHT else "read"

    def sync_external_mode(self, mode: str):
        """Đồng bộ khi người dùng bấm nút Đọc/Highlight trên giao diện web."""
        target = MetaState.HIGHLIGHT if mode == "note" else MetaState.READ
        self._active_mode = target
        if self.state != MetaState.LOCKED:
            self.state = target
        self._clear_dwell()

    def set_locked(self, locked: bool):
        """Đồng bộ khi người dùng bật/tắt khóa thủ công từ UI/API."""
        if locked:
            self.state = MetaState.LOCKED
        else:
            self.state = self._active_mode
        self._clear_dwell()

    @staticmethod
    def _metric_and_palm(landmarks: np.ndarray, aspect: float = 1.0) -> tuple[np.ndarray, float] | None:
        coords = np.asarray(landmarks, dtype=float)
        if coords.shape != (21, 3) or not np.isfinite(coords).all():
            return None
        metric = coords[:, :2] * np.array([aspect, 1.0], dtype=float)
        d09 = float(np.linalg.norm(metric[9] - metric[0]))
        d517 = float(np.linalg.norm(metric[17] - metric[5]))
        palm = max(d09, d517, 0.03)
        return metric, palm

    @staticmethod
    def is_four_fingers_curled(metric: np.ndarray, curl_thresh: float = 1.06) -> bool:
        wrist = metric[0]
        for tip_idx, pip_idx in ((8, 6), (12, 10), (16, 14), (20, 18)):
            d_tip = float(np.linalg.norm(metric[tip_idx] - wrist))
            d_pip = float(np.linalg.norm(metric[pip_idx] - wrist))
            if d_tip >= curl_thresh * d_pip:
                return False
        return True

    @classmethod
    def is_thumbs_up_pose(cls, landmarks: np.ndarray, aspect: float = 1.0) -> bool:
        """Giơ ngón cái rõ ràng (4 ngón còn lại gập chặt, ngón cái dựng lên và xa ngón trỏ)."""
        parsed = cls._metric_and_palm(landmarks, aspect)
        if parsed is None:
            return False
        metric, palm = parsed
        if not cls.is_four_fingers_curled(metric, curl_thresh=1.08):
            return False
        # Require a straight, upward thumb extending beyond the folded knuckles.
        # A thumb lying across a rotated fist can otherwise appear above the index MCP.
        proximal = metric[3] - metric[2]
        distal = metric[4] - metric[3]
        lengths = np.linalg.norm(proximal) * np.linalg.norm(distal)
        straight = lengths > 1e-6 and np.dot(proximal, distal) > 0.55 * lengths
        extension = metric[4] - metric[2]
        # A tilted thumb can still clearly protrude from the closed hand.
        protrudes = np.linalg.norm(metric[4] - metric[9]) > 0.72 * palm
        upright = -extension[1] > max(0.25 * palm, 0.42 * np.linalg.norm(extension))
        above_knuckles = metric[4, 1] < np.median(metric[[6, 10, 14, 18], 1]) - 0.12 * palm
        far_from_index = float(np.linalg.norm(metric[4] - metric[8])) > 0.45 * palm
        return bool(straight and protrudes and upright and above_knuckles and far_from_index)

    @classmethod
    def is_voice_call_pose(cls, landmarks: np.ndarray, aspect: float = 1.0) -> bool:
        """Giơ ngón Cái & Út kiểu Gọi (🤙 Shaka), 3 ngón giữa gập chặt để xác nhận mở micro."""
        parsed = cls._metric_and_palm(landmarks, aspect)
        if parsed is None:
            return False
        metric, palm = parsed
        wrist = metric[0]
        # 3 ngón trỏ, giữa phải gập chặt; ngón nhẫn mềm nhẹ theo gân bàn tay khi duỗi ngón út
        for tip_idx, pip_idx, curl_lim in ((8, 6, 1.08), (12, 10, 1.08), (16, 14, 1.15)):
            d_tip = float(np.linalg.norm(metric[tip_idx] - wrist))
            d_pip = float(np.linalg.norm(metric[pip_idx] - wrist))
            if d_tip >= curl_lim * d_pip:
                return False
        # Ngón út phải duỗi rõ rệt (chịu phối cảnh nghiêng 3/4 khi đưa tay kiểu nghe điện thoại)
        pinky_tip_w = float(np.linalg.norm(metric[20] - wrist))
        pinky_pip_w = float(np.linalg.norm(metric[18] - wrist))
        pinky_spread = float(np.linalg.norm(metric[20] - metric[17]))
        if not (pinky_tip_w > 1.13 * pinky_pip_w and pinky_spread > 0.35 * palm):
            return False
        # Ngón cái xòe rõ bất biến theo góc xoay bàn tay
        thumb_away_mcp = float(np.linalg.norm(metric[4] - metric[5])) > 0.42 * palm
        thumb_away_idx = float(np.linalg.norm(metric[4] - metric[8])) > 0.45 * palm
        thumb_span = float(np.linalg.norm(metric[4] - metric[17])) > 1.15 * float(np.linalg.norm(metric[2] - metric[17]))
        return bool(thumb_away_mcp and thumb_away_idx and thumb_span)

    @staticmethod
    def hand_vertical_angle_deg(metric: np.ndarray) -> float:
        """Trả về góc vector cổ tay -> tâm lòng bàn tay so với phương ngang (độ, +90° là dựng thẳng lên)."""
        palm_center = 0.5 * (metric[9] + 0.5 * (metric[5] + metric[17]))
        dx = float(palm_center[0] - metric[0, 0])
        dy = float(-(palm_center[1] - metric[0, 1]))
        return float(np.degrees(np.arctan2(dy, dx)))

    @staticmethod
    def is_open_hand_metric(metric: np.ndarray, palm: float) -> bool:
        """Nhận diện bàn tay đang xòe mở rõ ràng (>= 3 ngón duỗi và ngón cái tách khỏi ngón trỏ)."""
        tips = np.linalg.norm(metric[[8, 12, 16, 20]] - metric[0], axis=1)
        joints = np.linalg.norm(metric[[6, 10, 14, 18]] - metric[0], axis=1)
        return bool(
            np.count_nonzero(tips > 1.14 * joints) >= 3
            and float(np.linalg.norm(metric[4] - metric[8])) > 0.42 * palm
        )

    @classmethod
    def is_fist_pose(cls, landmarks: np.ndarray, aspect: float = 1.0) -> bool:
        """Nắm đấm tự nhiên (góc mềm 30°–150°, chấp nhận cổ tay nghiêng thoải mái khi xòe tay rồi nắm lại)."""
        parsed = cls._metric_and_palm(landmarks, aspect)
        if parsed is None:
            return False
        metric, palm = parsed
        angle_deg = cls.hand_vertical_angle_deg(metric)
        if not (30.0 <= angle_deg <= 150.0):
            return False
        if cls.is_thumbs_up_pose(landmarks, aspect) or cls.is_voice_call_pose(landmarks, aspect):
            return False
        if not cls.is_four_fingers_curled(metric, curl_thresh=1.00):
            return False
        # Test the bend at each PIP in 3D. MediaPipe depth uses image-width units.
        points = np.asarray(landmarks) * [aspect, 1.0, aspect]
        # Reserve actual tip contact for pinch; the folded joints distinguish
        # a closed fist from two extended fingers moving towards one another.
        if np.linalg.norm(points[4] - points[8]) < 0.10 * palm:
            return False
        pips = np.array([6, 10, 14, 18])
        proximal = points[pips - 1] - points[pips]
        distal = points[pips + 2] - points[pips]
        lengths = np.linalg.norm(proximal, axis=1) * np.linalg.norm(distal, axis=1)
        bent = (lengths > 1e-6) & (np.sum(proximal * distal, axis=1) > -0.26 * lengths)
        if np.count_nonzero(bent) < 3:
            return False
        # Soft natural thumb fold: accepts thumb across fingers or resting cleanly beside index knuckle.
        d_thumb_mid = float(np.linalg.norm(metric[4] - metric[9]))
        d_thumb_idx_mcp = float(np.linalg.norm(metric[4] - metric[5]))
        d_thumb_pinky = float(np.linalg.norm(metric[4] - metric[17]))
        d_thumb_mcp_pinky = float(np.linalg.norm(metric[2] - metric[17]))
        thumb_folded = (
            d_thumb_mid < 0.92 * palm
            and (d_thumb_pinky < 1.12 * d_thumb_mcp_pinky or d_thumb_idx_mcp < 0.65 * palm)
        )
        return bool(thumb_folded)

    def _snapshot_update(
        self,
        changed: bool = False,
        action: str | None = None,
        dwell_gesture: str | None = None,
        dwell_progress: float = 0.0,
    ) -> MetaUpdate:
        return MetaUpdate(
            state=self.state,
            locked=self.locked,
            interaction_mode=self.interaction_mode,
            changed=changed,
            action=action,
            dwell_gesture=dwell_gesture,
            dwell_progress=float(np.clip(dwell_progress, 0.0, 1.0)),
        )

    def update(
        self,
        landmarks: np.ndarray | None,
        timestamp_sec: float,
        aspect: float = 1.0,
        suppress: bool = False,
        suppress_lock: bool = False,
    ) -> MetaUpdate:
        ts = float(timestamp_sec)
        if suppress or landmarks is None:
            self._open_since = None
            self._clear_dwell()
            if landmarks is None:
                self._last_center = None
                self._last_time = None
            return self._snapshot_update()

        parsed = self._metric_and_palm(landmarks, aspect)
        if parsed is None:
            self._open_since = None
            self._clear_dwell()
            return self._snapshot_update()
        metric, palm = parsed
        center = (metric[0] + metric[9]) * 0.5

        speed = 0.0
        previous_time = self._last_time
        if self._last_center is not None and previous_time is not None:
            dt = ts - previous_time
            if 0.0 < dt <= 0.25:
                displacement = float(np.linalg.norm(center - self._last_center)) / palm
                speed = max(0.0, displacement - 0.06) / dt
            else:
                self._clear_dwell()
                self._open_since = None
        self._last_center = center
        self._last_time = ts

        is_open = self.is_open_hand_metric(metric, palm)
        if is_open:
            if self._open_hold_since is None:
                self._open_hold_since = ts
            elif ts - self._open_hold_since >= 0.09:
                self._open_seen_until = ts + 2.5
        else:
            self._open_hold_since = None

        if self._waiting_for_open:
            if is_open:
                if self._open_since is None:
                    self._open_since = ts
                elif ts - self._open_since >= 0.12:
                    self._waiting_for_open = False
                    self._open_since = None
            else:
                self._open_since = None
            return self._snapshot_update()
        if ts < self.cooldown_until:
            self._clear_dwell()
            return self._snapshot_update()

        moved_during_hold = (self._pending_center is not None
                             and np.linalg.norm(center - self._pending_center) > 0.35 * palm)
        if speed > self.max_hand_speed or moved_during_hold:
            self._clear_dwell()
            return self._snapshot_update()

        candidate = None
        if (
            not suppress_lock
            and self.state in (MetaState.READ, MetaState.LOCKED)
            and self.is_fist_pose(landmarks, aspect=aspect)
        ):
            candidate = "FIST"
        elif self.state != MetaState.LOCKED and self.is_thumbs_up_pose(landmarks, aspect=aspect):
            candidate = "THUMBS_UP"
        elif self.state != MetaState.LOCKED and self.is_voice_call_pose(landmarks, aspect=aspect):
            candidate = "VOICE_CALL"

        if candidate is None:
            if self._last_match is not None and ts - self._last_match <= 0.12:
                return self._snapshot_update(dwell_gesture=self._pending_gesture, dwell_progress=self._dwell_progress())
            self._clear_dwell()
            return self._snapshot_update()

        missed_frame = self._last_match != previous_time
        if (candidate != self._pending_gesture
                or (missed_frame and ts - self._last_match > 0.12)):
            self._pending_gesture = candidate
            self._held_seconds = 0.0
            self._pending_center = center.copy()
            if candidate == "FIST":
                # Xòe tay rồi nắm đấm ngay -> phản hồi nhanh mềm mại (~0.45s); nắm tĩnh từ đầu giữ lock_dwell_seconds
                self._pending_duration = min(self.lock_dwell_seconds, 0.45) if ts <= self._open_seen_until else self.lock_dwell_seconds
            elif candidate == "VOICE_CALL":
                self._pending_duration = self.voice_dwell_seconds
            else:
                self._pending_duration = self.mode_dwell_seconds
        elif not missed_frame:
            self._held_seconds += ts - self._last_match
        self._last_match = ts

        progress = self._dwell_progress()
        if progress >= 1.0:
            self.cooldown_until = ts + self.cooldown_seconds
            self._clear_dwell()
            self._waiting_for_open = True
            if candidate == "FIST":
                self._active_mode = MetaState.READ
                if self.state == MetaState.LOCKED:
                    self.state = self._active_mode
                    return self._snapshot_update(changed=True, action="UNLOCK")
                self.state = MetaState.LOCKED
                return self._snapshot_update(changed=True, action="LOCK")
            if candidate == "VOICE_CALL":
                return self._snapshot_update(changed=True, action="VOICE_TRIGGER")
            # THUMBS_UP toggles READ <-> HIGHLIGHT
            if self._active_mode == MetaState.READ:
                self._active_mode = MetaState.HIGHLIGHT
                self.state = MetaState.HIGHLIGHT
                return self._snapshot_update(changed=True, action="MODE_TO_HIGHLIGHT")
            self._active_mode = MetaState.READ
            self.state = MetaState.READ
            return self._snapshot_update(changed=True, action="MODE_TO_READ")

        return self._snapshot_update(dwell_gesture=candidate, dwell_progress=progress)
