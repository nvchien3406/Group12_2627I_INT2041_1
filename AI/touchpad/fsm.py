from enum import Enum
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
        max_holdover_frames: int = 3,
        extension_ratio: float | None = None,
    ):
        if extension_ratio is not None:
            self.extension_ratio_enter = extension_ratio
        else:
            self.extension_ratio_enter = extension_ratio_enter

        self.extension_ratio = self.extension_ratio_enter
        self.extension_ratio_maintain = extension_ratio_maintain
        self.curl_ratio = curl_ratio
        self.max_holdover_frames = max_holdover_frames

        self.state = TouchpadState.IDLE
        self.touch_frames = 0
        self.release_frames = 0
        self.holdover_frames = 0
        self.last_contact_point = None
        self.last_touch_time = None

    def reset(self):
        self.state = TouchpadState.IDLE
        self.touch_frames = 0
        self.release_frames = 0
        self.holdover_frames = 0
        self.last_contact_point = None
        self.last_touch_time = None

    def analyze_fingers(self, landmarks: np.ndarray, ext_thresh: float | None = None) -> dict[str, bool]:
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
            d_tip = float(np.linalg.norm(landmarks[tip_idx][:2] - wrist[:2]))
            d_pip = float(np.linalg.norm(landmarks[pip_idx][:2] - wrist[:2]))
            is_extended = d_tip > threshold * d_pip
            is_curled = d_tip < self.curl_ratio * d_pip
            states[f"{name}_extended"] = is_extended
            states[f"{name}_curled"] = is_curled

        return states

    def is_two_finger_touch_pose(self, landmarks: np.ndarray, is_maintaining: bool = False) -> bool:
        """Kiểm tra tư thế 2 ngón.

        Khi bắt đầu chạm (Enter):
            Yêu cầu khắt khe: Trỏ & Giữa duỗi thẳng (> ratio_enter), Nhẫn & Út gập (< curl_ratio).
        Khi đang duy trì chạm/cuộn (Maintain - Hysteresis chống ngắt nhịp):
            Hạ ngưỡng duỗi của Trỏ & Giữa (> ratio_maintain) và không bắt buộc gập khắt khe
            nhẫn/út trừ khi cả 4 ngón đều mở rộng hoàn toàn (tư thế xòe tay).
        """
        wrist = landmarks[0]
        ratio_thresh = self.extension_ratio_maintain if is_maintaining else self.extension_ratio_enter

        d_idx_tip = float(np.linalg.norm(landmarks[8][:2] - wrist[:2]))
        d_idx_pip = float(np.linalg.norm(landmarks[6][:2] - wrist[:2]))
        d_mid_tip = float(np.linalg.norm(landmarks[12][:2] - wrist[:2]))
        d_mid_pip = float(np.linalg.norm(landmarks[10][:2] - wrist[:2]))

        idx_extended = d_idx_tip > ratio_thresh * d_idx_pip
        mid_extended = d_mid_tip > ratio_thresh * d_mid_pip

        if not (idx_extended and mid_extended):
            return False

        if is_maintaining:
            # Ở trạng thái duy trì: chỉ hủy nếu người dùng xòe cả bàn tay (mở cả 4 ngón)
            d_ring_tip = float(np.linalg.norm(landmarks[16][:2] - wrist[:2]))
            d_ring_pip = float(np.linalg.norm(landmarks[14][:2] - wrist[:2]))
            d_pinky_tip = float(np.linalg.norm(landmarks[20][:2] - wrist[:2]))
            d_pinky_pip = float(np.linalg.norm(landmarks[18][:2] - wrist[:2]))
            all_four_open = (
                d_ring_tip > self.extension_ratio_enter * d_ring_pip
                and d_pinky_tip > self.extension_ratio_enter * d_pinky_pip
            )
            return not all_four_open

        # Khi bắt đầu chạm: ngón nhẫn và ngón út phải gập
        f = self.analyze_fingers(landmarks, ext_thresh=self.extension_ratio_enter)
        return bool(f["ring_curled"] and f["pinky_curled"])

    def is_explicit_lift_pose(self, landmarks: np.ndarray) -> bool:
        """Kiểm tra xem người dùng có chủ động gập cả 2 ngón hoặc xòe cả bàn tay hay không."""
        wrist = landmarks[0]
        d_idx_tip = float(np.linalg.norm(landmarks[8][:2] - wrist[:2]))
        d_idx_pip = float(np.linalg.norm(landmarks[6][:2] - wrist[:2]))
        d_mid_tip = float(np.linalg.norm(landmarks[12][:2] - wrist[:2]))
        d_mid_pip = float(np.linalg.norm(landmarks[10][:2] - wrist[:2]))

        both_curled = (d_idx_tip < 1.02 * d_idx_pip) and (d_mid_tip < 1.02 * d_mid_pip)
        if both_curled:
            return True

        d_ring_tip = float(np.linalg.norm(landmarks[16][:2] - wrist[:2]))
        d_ring_pip = float(np.linalg.norm(landmarks[14][:2] - wrist[:2]))
        d_pinky_tip = float(np.linalg.norm(landmarks[20][:2] - wrist[:2]))
        d_pinky_pip = float(np.linalg.norm(landmarks[18][:2] - wrist[:2]))
        all_four_open = (
            d_idx_tip > self.extension_ratio_enter * d_idx_pip
            and d_mid_tip > self.extension_ratio_enter * d_mid_pip
            and d_ring_tip > self.extension_ratio_enter * d_ring_pip
            and d_pinky_tip > self.extension_ratio_enter * d_pinky_pip
        )
        return all_four_open

    def update(self, landmarks: np.ndarray | None, timestamp_sec: float | None = None) -> TouchpadState:
        """Cập nhật trạng thái cử chỉ từ frame hiện tại."""
        grace = (self.holdover_frames < self.max_holdover_frames if timestamp_sec is None
                 else self.last_touch_time is not None and timestamp_sec - self.last_touch_time <= 0.10)
        if timestamp_sec is not None and self.last_touch_time is not None and timestamp_sec - self.last_touch_time > 0.2:
            self.reset()
            grace = False
        if landmarks is None:
            # Nếu đang cuộn mà mất frame tạm thời (ví dụ mờ camera khi lướt nhanh)
            if self.state == TouchpadState.SCROLLING and grace:
                self.holdover_frames += 1
                return self.state

            self.holdover_frames = 0
            if self.state in (TouchpadState.SCROLLING, TouchpadState.TOUCH_DOWN):
                self.state = TouchpadState.LIFT_OFF
            else:
                self.state = TouchpadState.IDLE
            self.last_contact_point = None
            return self.state

        is_maintaining = self.state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING)
        is_touching = self.is_two_finger_touch_pose(landmarks, is_maintaining=is_maintaining)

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
            # Kiểm tra xem người dùng chủ động gập ngón/xòe tay hay chỉ là rớt frame vi mô
            explicit_lift = self.is_explicit_lift_pose(landmarks)

            if not explicit_lift and self.state == TouchpadState.SCROLLING and grace:
                self.holdover_frames += 1
                # Duy trì SCROLLING trong khung ân hạn grace period
                return self.state

            self.holdover_frames = 0
            self.touch_frames = 0
            self.release_frames += 1

            if self.state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING):
                self.state = TouchpadState.LIFT_OFF
            else:
                self.state = TouchpadState.HOVER

        return self.state
