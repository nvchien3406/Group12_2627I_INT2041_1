from enum import Enum
import math
import numpy as np


class TouchpadState(str, Enum):
    IDLE = "IDLE"                  # Không có bàn tay
    HOVER = "HOVER"                # Bàn tay trong khung hình nhưng không chạm (nhấc tay)
    TOUCH_DOWN = "TOUCH_DOWN"      # Vừa chạm 2 ngón tay xuống Touchpad
    SCROLLING = "SCROLLING"        # 2 ngón tay đang trượt tiếp xúc trên Touchpad
    LIFT_OFF = "LIFT_OFF"          # Vừa nhấc 2 ngón tay lên (kích hoạt trượt quán tính)


class TouchpadFSM:
    """Module 2: Máy Trạng Thái Cử Chỉ (Gesture Finite State Machine).

    Mô phỏng chuẩn xác thao tác 2 ngón tay trên Precision Touchpad:
    - Đặt 2 ngón (Trỏ & Giữa) -> Touch Down & Scrolling.
    - Nhấc 2 ngón hoặc gập ngón -> Lift Off & Hover.
    - Hỗ trợ Hysteresis (ngưỡng đóng/ngưỡng ngắt) và Grace Holdover Buffer
      đảm bảo trải nghiệm lướt cực kỳ ổn định ở khoảng cách xa (1.5m - 2.5m).
    """

    def __init__(
        self,
        extension_ratio_enter: float = 1.20,
        extension_ratio_maintain: float = 1.06,
        curl_ratio: float = 1.15,
        max_holdover_frames: int = 5,
        holdover_seconds: float = 0.16,
        extension_ratio: float | None = None,
        finger_gap_enter: float = 1.15,
        finger_gap_maintain: float = 2.00,
    ):
        if extension_ratio is not None:
            self.extension_ratio_enter = float(extension_ratio)
        else:
            self.extension_ratio_enter = float(extension_ratio_enter)

        self.extension_ratio = self.extension_ratio_enter
        self.extension_ratio_maintain = float(extension_ratio_maintain)
        self.curl_ratio = float(curl_ratio)
        self.max_holdover_frames = int(max_holdover_frames)
        self.holdover_seconds = float(holdover_seconds)
        self.finger_gap_enter = float(finger_gap_enter)
        self.finger_gap_maintain = float(finger_gap_maintain)

        self.state = TouchpadState.IDLE
        self.touch_frames = 0
        self.release_frames = 0
        self.holdover_frames = 0
        self.last_contact_point = None
        self.last_touch_time = None

    def apply_calibration(
        self,
        extension_ratio_enter: float | None = None,
        extension_ratio_maintain: float | None = None,
        curl_ratio: float | None = None,
    ):
        """Cập nhật các ngưỡng tư thế 2 ngón từ hồ sơ hiệu chỉnh cá nhân."""
        if extension_ratio_enter is not None:
            val = float(np.clip(extension_ratio_enter, 1.10, 1.35))
            self.extension_ratio_enter = val
            self.extension_ratio = val
        if extension_ratio_maintain is not None:
            self.extension_ratio_maintain = float(
                np.clip(extension_ratio_maintain, 1.02, self.extension_ratio_enter - 0.05)
            )
        if curl_ratio is not None:
            self.curl_ratio = float(np.clip(curl_ratio, 1.08, 1.38))

    def reset(self):
        self.state = TouchpadState.IDLE
        self.touch_frames = 0
        self.release_frames = 0
        self.holdover_frames = 0
        self.last_contact_point = None
        self.last_touch_time = None

    @staticmethod
    def _dist2d(a: np.ndarray, b: np.ndarray, aspect: float = 1.0) -> float:
        return math.hypot((float(a[0]) - float(b[0])) * aspect, float(a[1]) - float(b[1]))

    def _two_finger_gap_metrics(
        self,
        landmarks: np.ndarray,
        aspect: float = 1.0,
    ) -> tuple[float, float]:
        """Measure lateral separation between Index (L8) and Middle (L12) perpendicular to finger axis."""
        knuckle_span = self._dist2d(landmarks[5], landmarks[9], aspect)
        palm_scale = max(
            self._dist2d(landmarks[0], landmarks[9], aspect),
            self._dist2d(landmarks[5], landmarks[17], aspect),
            0.05,
        )
        ref_gap = max(knuckle_span, 0.18 * palm_scale)

        # Combine Index and Middle shafts so single-finger blur/foreshortening preserves axis stability.
        ax = ((float(landmarks[8][0]) - float(landmarks[5][0])) + (float(landmarks[12][0]) - float(landmarks[9][0]))) * aspect
        ay = (float(landmarks[8][1]) - float(landmarks[5][1])) + (float(landmarks[12][1]) - float(landmarks[9][1]))
        an = math.hypot(ax, ay)
        if an < 1e-4:
            ax = (float(landmarks[9][0]) - float(landmarks[0][0])) * aspect
            ay = float(landmarks[9][1]) - float(landmarks[0][1])
            an = math.hypot(ax, ay)
        ux, uy = (0.0, -1.0) if an < 1e-4 else (ax / an, ay / an)

        wx = (float(landmarks[8][0]) - float(landmarks[12][0])) * aspect
        wy = float(landmarks[8][1]) - float(landmarks[12][1])
        d_perp = abs(wx * uy - wy * ux)
        return d_perp, ref_gap

    def analyze_fingers(
        self,
        landmarks: np.ndarray,
        ext_thresh: float | None = None,
        aspect: float = 1.0,
    ) -> dict[str, bool]:
        """Phân tích trạng thái duỗi/gập của các ngón tay so với cổ tay."""
        wrist = landmarks[0]
        threshold = ext_thresh if ext_thresh is not None else self.extension_ratio_enter

        # (Tên ngón, tip landmark, pip landmark)
        finger_indices = [
            ("index", 8, 6),
            ("middle", 12, 10),
            ("ring", 16, 14),
            ("pinky", 20, 18),
        ]

        states = {}
        for name, tip_idx, pip_idx in finger_indices:
            d_tip = self._dist2d(landmarks[tip_idx], wrist, aspect)
            d_pip = self._dist2d(landmarks[pip_idx], wrist, aspect)
            is_extended = d_tip > threshold * d_pip
            is_curled = d_tip < self.curl_ratio * d_pip
            states[f"{name}_extended"] = is_extended
            states[f"{name}_curled"] = is_curled

        return states

    def is_two_finger_touch_pose(
        self,
        landmarks: np.ndarray,
        is_maintaining: bool = False,
        aspect: float = 1.0,
    ) -> bool:
        """Kiểm tra tư thế 2 ngón.

        Khi bắt đầu chạm (Enter):
            Trỏ & Giữa duỗi thẳng (> ratio_enter), Nhẫn & Út gập (< curl_ratio).
        Khi đang duy trì chạm/cuộn (Maintain - Hysteresis chống ngắt nhịp):
            Hạ ngưỡng duỗi của Trỏ & Giữa (> ratio_maintain), chịu đựng nhòe 1 ngón
            trong khi vẩy nhanh, và chỉ hủy khi cả 4 ngón mở rộng hoàn toàn (xòe tay).
        """
        wrist = landmarks[0]
        d_idx_tip = self._dist2d(landmarks[8], wrist, aspect)
        d_idx_pip = self._dist2d(landmarks[6], wrist, aspect)
        d_mid_tip = self._dist2d(landmarks[12], wrist, aspect)
        d_mid_pip = self._dist2d(landmarks[10], wrist, aspect)
        d_perp, ref_gap = self._two_finger_gap_metrics(landmarks, aspect=aspect)

        if is_maintaining:
            if d_perp > self.finger_gap_maintain * ref_gap:
                return False

            d_ring_tip = self._dist2d(landmarks[16], wrist, aspect)
            d_ring_pip = self._dist2d(landmarks[14], wrist, aspect)
            d_pinky_tip = self._dist2d(landmarks[20], wrist, aspect)
            d_pinky_pip = self._dist2d(landmarks[18], wrist, aspect)
            all_four_open = (
                d_idx_tip > self.extension_ratio_enter * d_idx_pip
                and d_mid_tip > self.extension_ratio_enter * d_mid_pip
                and d_ring_tip > self.extension_ratio_enter * d_ring_pip
                and d_pinky_tip > self.extension_ratio_enter * d_pinky_pip
            )
            if all_four_open:
                return False

            both_extended = (
                d_idx_tip > self.extension_ratio_maintain * d_idx_pip
                and d_mid_tip > self.extension_ratio_maintain * d_mid_pip
            )
            partial_blur_ok = (
                (d_idx_tip > self.extension_ratio_maintain * d_idx_pip and d_mid_tip > 0.88 * d_mid_pip)
                or (d_mid_tip > self.extension_ratio_maintain * d_mid_pip and d_idx_tip > 0.88 * d_idx_pip)
            )
            return bool(both_extended or partial_blur_ok)

        idx_extended = d_idx_tip > self.extension_ratio_enter * d_idx_pip
        mid_extended = d_mid_tip > self.extension_ratio_enter * d_mid_pip
        if not (idx_extended and mid_extended):
            return False
        if d_perp > self.finger_gap_enter * ref_gap:
            return False

        f = self.analyze_fingers(landmarks, ext_thresh=self.extension_ratio_enter, aspect=aspect)
        return bool(f["ring_curled"] and f["pinky_curled"])

    def is_explicit_lift_pose(self, landmarks: np.ndarray, aspect: float = 1.0) -> bool:
        """Kiểm tra xem người dùng có chủ động gập cả 2 ngón hoặc xòe cả bàn tay hay không."""
        wrist = landmarks[0]
        d_idx_tip = self._dist2d(landmarks[8], wrist, aspect)
        d_idx_pip = self._dist2d(landmarks[6], wrist, aspect)
        d_mid_tip = self._dist2d(landmarks[12], wrist, aspect)
        d_mid_pip = self._dist2d(landmarks[10], wrist, aspect)

        both_curled = (d_idx_tip < 0.90 * d_idx_pip) and (d_mid_tip < 0.90 * d_mid_pip)
        if both_curled:
            return True

        d_ring_tip = self._dist2d(landmarks[16], wrist, aspect)
        d_ring_pip = self._dist2d(landmarks[14], wrist, aspect)
        d_pinky_tip = self._dist2d(landmarks[20], wrist, aspect)
        d_pinky_pip = self._dist2d(landmarks[18], wrist, aspect)
        all_four_open = (
            d_idx_tip > self.extension_ratio_enter * d_idx_pip
            and d_mid_tip > self.extension_ratio_enter * d_mid_pip
            and d_ring_tip > self.extension_ratio_enter * d_ring_pip
            and d_pinky_tip > self.extension_ratio_enter * d_pinky_pip
        )
        return all_four_open

    def update(
        self,
        landmarks: np.ndarray | None,
        timestamp_sec: float | None = None,
        aspect: float = 1.0,
    ) -> TouchpadState:
        """Cập nhật trạng thái cử chỉ từ frame hiện tại."""
        stale_cutoff = max(0.25, self.holdover_seconds + 0.09)
        if timestamp_sec is not None and self.last_touch_time is not None and (timestamp_sec - self.last_touch_time) > stale_cutoff:
            was_scrolling = self.state in (TouchpadState.SCROLLING, TouchpadState.TOUCH_DOWN)
            re_touching = (
                landmarks is not None
                and self.is_two_finger_touch_pose(landmarks, is_maintaining=False, aspect=aspect)
            )
            if was_scrolling and not re_touching:
                # Hand exited/opened past grace window: transition via LIFT_OFF so inertia glides instead of snapping to IDLE.
                self.holdover_frames = 0
                self.touch_frames = 0
                self.release_frames += 1
                self.last_touch_time = None
                self.last_contact_point = None
                self.state = TouchpadState.LIFT_OFF
                return self.state
            self.reset()

        grace = (
            self.holdover_frames < self.max_holdover_frames
            if timestamp_sec is None
            else (self.last_touch_time is not None and (timestamp_sec - self.last_touch_time) <= self.holdover_seconds)
        )

        if landmarks is None:
            if self.state in (TouchpadState.SCROLLING, TouchpadState.TOUCH_DOWN) and grace:
                self.holdover_frames += 1
                self.state = TouchpadState.SCROLLING
                return self.state

            self.holdover_frames = 0
            if self.state in (TouchpadState.SCROLLING, TouchpadState.TOUCH_DOWN):
                self.state = TouchpadState.LIFT_OFF
            else:
                self.state = TouchpadState.IDLE
            self.last_contact_point = None
            return self.state

        is_maintaining = self.state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING)
        is_touching = self.is_two_finger_touch_pose(landmarks, is_maintaining=is_maintaining, aspect=aspect)

        if is_touching:
            self.last_touch_time = timestamp_sec
            self.holdover_frames = 0
            self.release_frames = 0
            self.touch_frames += 1

            if self.state in (TouchpadState.IDLE, TouchpadState.HOVER, TouchpadState.LIFT_OFF):
                self.state = TouchpadState.TOUCH_DOWN
            else:
                self.state = TouchpadState.SCROLLING
        else:
            explicit_lift = self.is_explicit_lift_pose(landmarks, aspect=aspect)

            if not explicit_lift and self.state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING) and grace:
                self.holdover_frames += 1
                self.state = TouchpadState.SCROLLING
                return self.state

            self.holdover_frames = 0
            self.touch_frames = 0
            self.release_frames += 1

            if self.state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING):
                self.state = TouchpadState.LIFT_OFF
            else:
                self.state = TouchpadState.HOVER

        return self.state
