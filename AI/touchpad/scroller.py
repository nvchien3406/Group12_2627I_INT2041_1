import ctypes
import os
import sys

# Hằng số chuẩn Windows API cho Mouse Wheel
MOUSEEVENTF_WHEEL = 0x0800
WHEEL_DELTA = 120


class OSScroller:
    """Bộ điều khiển Cuộn Hệ Điều Hành (OS Scroll Injection).

    Sử dụng Windows API ctypes.windll.user32.mouse_event với bộ tích lũy phần thập phân (accumulator)
    để cuộn mượt mà trên mọi trình đọc PDF và trình duyệt (Adobe Acrobat, Foxit Reader, Edge, Chrome).
    """

    def __init__(self, multiplier: float = 1.0, enabled: bool = True):
        self.multiplier = multiplier
        self.enabled = enabled
        self.accumulator = 0.0
        self.is_windows = os.name == "nt" and sys.platform.startswith("win")

    def scroll(self, scroll_delta: float) -> int:
        """Đẩy tín hiệu cuộn chuẩn của hệ điều hành.

        Args:
            scroll_delta: Giá trị cuộn tính từ KinematicsEngine.

        Returns:
            int: Số ticks WHEEL_DELTA thực tế đã gửi đến OS trong lần gọi này.
        """
        if not self.enabled or abs(scroll_delta) < 1e-5:
            return 0

        # Tích lũy độ cuộn vi mô (Sub-pixel accumulator) để không bị mất các bước dịch chuyển nhỏ
        self.accumulator += scroll_delta * self.multiplier
        ticks = int(self.accumulator)

        if ticks != 0:
            self.accumulator -= ticks
            if self.is_windows:
                try:
                    # Windows mouse_event: dwData dương cuộn lên, dwData âm cuộn xuống
                    ctypes.windll.user32.mouse_event(MOUSEEVENTF_WHEEL, 0, 0, ticks, 0)
                except Exception:
                    pass
            return ticks

        return 0

    def reset(self):
        self.accumulator = 0.0
