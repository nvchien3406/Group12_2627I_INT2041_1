from enum import Enum
import numpy as np
from .kinematics import HandKinematics
from .pose import PoseGate


class GestureAction(str, Enum):
    NONE = "NONE"
    SWIPE_LEFT = "SWIPE_LEFT"    # Quẹt sang trái (x giảm)
    SWIPE_RIGHT = "SWIPE_RIGHT"  # Quẹt sang phải (x tăng)


class GestureFSMState(str, Enum):
    IDLE = "IDLE"
    STEADY = "STEADY"
    SWIPING = "SWIPING"
    COOLDOWN = "COOLDOWN"


class GestureFSM:
    """Máy trạng thái hữu hạn (FSM) phân loại cử chỉ vuốt chuyển slide nhẹ nhàng, ít mỏi tay.

    - Thoải mái & tự nhiên: Chấp nhận cả thao tác dừng nhẹ rồi quẹt lẫn đưa tay lên lướt liền mạch.
    - Không kích hoạt khi rút tay/hạ tay (Zero Exit Trigger): Chặn rớt tay theo phương dọc và tốc độ chậm.
    - Kháng nhòe chuyển động: Chịu được gián đoạn ngắn hoặc nhòe ngón tay giữa cú quẹt trên webcam 20-30 FPS.
    """

    def __init__(
        self,
        min_dx_norm: float = 0.58,      # Biên độ nhẹ (~9-10cm), lướt thoải mái không mỏi vai
        min_vx_norm: float = 1.85,      # Vận tốc phất cổ tay tự nhiên (vẫn chặn khua tay chậm)
        cooldown_seconds: float = 0.45, # Khóa chống dội gọn 450ms để lật nhiều slide liên tiếp mượt
        max_lost_frames: int = 5        # Chịu nhòe/mất khung tối đa ~180ms khi quẹt nhanh
    ):
        self.min_dx_norm = min_dx_norm
        self.min_vx_norm = min_vx_norm
        self.cooldown_seconds = cooldown_seconds
        self.max_lost_frames = max_lost_frames
        self.lost_seconds = max(0.18, max_lost_frames / 30.0)

        self.state = GestureFSMState.IDLE
        self.kinematics = HandKinematics()
        self.cooldown_until = 0.0
        self.last_action = GestureAction.NONE
        self.lost_frames = 0
        self.steady_frames = 0
        self.steady_since = None
        self.last_valid_time = None

    def reset(self):
        self.state = GestureFSMState.IDLE
        self.kinematics.reset()
        self.cooldown_until = 0.0
        self.last_action = GestureAction.NONE
        self.lost_frames = 0
        self.steady_frames = 0
        self.steady_since = None
        self.last_valid_time = None

    def update(self, smooth_landmarks: np.ndarray | None, timestamp_sec: float) -> GestureAction:
        """Đánh giá frame hiện tại và trả về cử chỉ kích hoạt (nếu có)."""
        # 1. Trạng thái Cooldown
        if timestamp_sec < self.cooldown_until:
            self.state = GestureFSMState.COOLDOWN
            return GestureAction.NONE

        if self.last_valid_time is not None and timestamp_sec - self.last_valid_time > 0.25:
            self.reset()

        is_valid_posture = (
            smooth_landmarks is not None and PoseGate.is_valid_gesture_posture(smooth_landmarks)
        )

        # 2. Xử lý khi mất dấu hoặc nhòe tư thế tạm thời giữa cú quẹt
        if not is_valid_posture:
            pointing_down = (
                smooth_landmarks is not None
                and float(np.mean([smooth_landmarks[8, 1], smooth_landmarks[12, 1], smooth_landmarks[16, 1]]))
                > float(smooth_landmarks[0, 1]) + 0.08
            )
            if (
                not pointing_down
                and self.state in (GestureFSMState.STEADY, GestureFSMState.SWIPING)
                and self.last_valid_time is not None
                and timestamp_sec - self.last_valid_time <= self.lost_seconds
            ):
                self.lost_frames += 1
                return GestureAction.NONE

            # Nếu đã mất dấu quá giới hạn hoặc buông tay -> Reset về IDLE
            self.state = GestureFSMState.IDLE
            self.kinematics.reset()
            self.lost_frames = 0
            self.steady_frames = 0
            self.steady_since = None
            return GestureAction.NONE

        # 3. Bàn tay hiện diện hợp lệ
        self.lost_frames = 0
        self.last_valid_time = timestamp_sec
        previous = self.kinematics.history[-1] if self.kinematics.history else None
        self.kinematics.update(smooth_landmarks, timestamp_sec)
        newest = self.kinematics.history[-1]

        # Measure stability from actual adjacent samples, not an unavailable swipe velocity.
        if previous is None:
            self.steady_since = timestamp_sec
            self.state = GestureFSMState.IDLE
            return GestureAction.NONE
        elapsed = timestamp_sec - previous.timestamp
        if elapsed <= 0:
            return GestureAction.NONE
        speed = np.hypot(newest.center_x - previous.center_x, newest.center_y - previous.center_y) / newest.palm_size / elapsed
        if speed < 1.9:
            if self.steady_since is None:
                self.steady_since = previous.timestamp
            if timestamp_sec - self.steady_since >= 0.045 and self.state != GestureFSMState.SWIPING:
                self.state = GestureFSMState.STEADY
        else:
            self.steady_since = None
            self.steady_frames = 0
            if self.state == GestureFSMState.STEADY:
                self.state = GestureFSMState.SWIPING
                # Exclude the stationary lead-in from swipe speed/distance.
                self.kinematics.reset()
                self.kinematics.history.extend((previous, newest))

        # Kiểm tra nếu tay đang hạ mạnh xuống dưới (rút tay khỏi khung hình)
        if len(self.kinematics.history) >= 2:
            oldest = self.kinematics.history[0]
            newest = self.kinematics.history[-1]
            dy_down = (newest.center_y - oldest.center_y) / newest.palm_size
            if dy_down > 0.42:
                self.state = GestureFSMState.IDLE
                self.kinematics.reset()
                self.steady_frames = 0
                self.steady_since = None
                return GestureAction.NONE

        dx_norm, vx_norm, dt, is_valid_swipe = self.kinematics.analyze_swipe()

        # 4. Đánh giá điều kiện kích hoạt cử chỉ (Swipe Trigger)
        if self.state in (GestureFSMState.STEADY, GestureFSMState.SWIPING):
            if (
                is_valid_swipe
                and vx_norm is not None
                and abs(dx_norm) >= self.min_dx_norm
                and abs(vx_norm) >= self.min_vx_norm
            ):
                action = GestureAction.SWIPE_RIGHT if dx_norm > 0 else GestureAction.SWIPE_LEFT

                # Kích hoạt thành công -> Vào COOLDOWN và reset lịch sử
                self.state = GestureFSMState.COOLDOWN
                self.cooldown_until = timestamp_sec + self.cooldown_seconds
                self.last_action = action
                self.kinematics.reset()
                self.lost_frames = 0
                self.steady_frames = 0
                return action

        return GestureAction.NONE
