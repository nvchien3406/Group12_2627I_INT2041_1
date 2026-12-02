import cv2
import numpy as np
from .fsm import TouchpadState
from .geometry import TouchpadBox


class HUDVisualizer:
    """Module 4: Giao Diện Phản Hồi Trực Quan (Live Camera HUD).

    Hiển thị trực quan ngay trên luồng camera:
    - Bounding Box Touchpad neo cổ tay đổi màu theo trạng thái (Cyan -> Neon Green -> Purple).
    - Điểm neo cổ tay và trục định hướng bàn tay.
    - Điểm tiếp xúc 2 ngón tay (Index & Middle).
    - Thước đo vận tốc cuộn (Velocity Gauge) ở cạnh phải màn hình.
    - Huy hiệu trạng thái thời gian thực và thông số FPS.
    """

    COLOR_HOVER = (235, 206, 135)       # Cyan / Sky Blue (BGR)
    COLOR_ACTIVE = (50, 255, 50)        # Neon Green
    COLOR_INERTIA = (255, 105, 180)     # Neon Pink / Purple
    COLOR_IDLE = (120, 120, 120)        # Muted Gray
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
    ) -> np.ndarray:
        """Vẽ toàn bộ giao diện Touchpad HUD lên frame ảnh."""
        canvas = frame.copy()
        h, w = canvas.shape[:2]

        # 1. Vẽ Touchpad Bounding Box neo cổ tay
        if box is not None:
            px_min, py_min, px_max, py_max = box.to_pixel(w, h)

            if is_inertia:
                box_color = self.COLOR_INERTIA
                state_text = "INERTIA FLICK"
            elif state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING):
                box_color = self.COLOR_ACTIVE
                state_text = "TOUCH ACTIVE (2-FINGER SCROLL)"
            elif state == TouchpadState.HOVER:
                box_color = self.COLOR_HOVER
                state_text = "TOUCHPAD HOVER (READY)"
            else:
                box_color = self.COLOR_IDLE
                state_text = "IDLE"

            # Vẽ khung Touchpad ảo (bo góc hiện đại bằng các nét góc)
            thickness = 2 if state == TouchpadState.HOVER else 3
            cv2.rectangle(canvas, (px_min, py_min), (px_max, py_max), box_color, thickness, cv2.LINE_AA)

            # Vẽ 4 góc định vị công nghệ cao (Corner brackets)
            corner_len = min(24, int((px_max - px_min) * 0.2))
            # Góc trên trái
            cv2.line(canvas, (px_min, py_min), (px_min + corner_len, py_min), box_color, 4, cv2.LINE_AA)
            cv2.line(canvas, (px_min, py_min), (px_min, py_min + corner_len), box_color, 4, cv2.LINE_AA)
            # Góc trên phải
            cv2.line(canvas, (px_max, py_min), (px_max - corner_len, py_min), box_color, 4, cv2.LINE_AA)
            cv2.line(canvas, (px_max, py_min), (px_max, py_min + corner_len), box_color, 4, cv2.LINE_AA)
            # Góc dưới trái
            cv2.line(canvas, (px_min, py_max), (px_min + corner_len, py_max), box_color, 4, cv2.LINE_AA)
            cv2.line(canvas, (px_min, py_max), (px_min, py_max - corner_len), box_color, 4, cv2.LINE_AA)
            # Góc dưới phải
            cv2.line(canvas, (px_max, py_max), (px_max - corner_len, py_max), box_color, 4, cv2.LINE_AA)
            cv2.line(canvas, (px_max, py_max), (px_max, py_max - corner_len), box_color, 4, cv2.LINE_AA)

            # Nhãn "VIRTUAL TOUCHPAD" trên đỉnh box
            cv2.putText(
                canvas,
                "VIRTUAL TOUCHPAD",
                (px_min + 6, max(py_min - 8, 20)),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.45,
                box_color,
                1,
                cv2.LINE_AA,
            )

            # 2. Vẽ điểm neo Cổ tay (Wrist Anchor)
            wx = int(np.clip(box.wrist_x * w, 0, w - 1))
            wy = int(np.clip(box.wrist_y * h, 0, h - 1))
            cv2.circle(canvas, (wx, wy), 7, self.COLOR_WRIST, -1, cv2.LINE_AA)
            cv2.circle(canvas, (wx, wy), 11, (255, 255, 255), 1, cv2.LINE_AA)
            cv2.putText(
                canvas,
                "ANCHOR",
                (wx - 26, min(wy + 22, h - 10)),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.38,
                self.COLOR_WRIST,
                1,
                cv2.LINE_AA,
            )

        # 3. Vẽ điểm tiếp xúc 2 ngón tay (Fingertip Contact Point)
        if contact_point is not None and state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING):
            cx = int(np.clip(contact_point[0] * w, 0, w - 1))
            cy = int(np.clip(contact_point[1] * h, 0, h - 1))
            # Vòng tròn tiếp xúc với hiệu ứng tâm ngắm
            cv2.circle(canvas, (cx, cy), 9, (255, 255, 255), -1, cv2.LINE_AA)
            cv2.circle(canvas, (cx, cy), 14, self.COLOR_ACTIVE, 2, cv2.LINE_AA)
            cv2.circle(canvas, (cx, cy), 4, (0, 0, 255), -1, cv2.LINE_AA)

        # 4. Thước đo vận tốc cuộn (Vertical Velocity Gauge) ở cạnh phải
        self._draw_velocity_gauge(canvas, scroll_velocity, is_inertia, w, h)

        # 5. Thanh thông tin trạng thái & FPS ở góc trên trái
        self._draw_top_bar(canvas, state, is_inertia, fps)

        return canvas

    def _draw_velocity_gauge(self, canvas: np.ndarray, velocity: float, is_inertia: bool, w: int, h: int):
        """Vẽ thanh đo vận tốc cuộn dọc theo mép phải."""
        gauge_x = w - 42
        gauge_w = 16
        gauge_h = int(h * 0.45)
        gauge_y = (h - gauge_h) // 2
        center_y = gauge_y + gauge_h // 2

        # Làm mịn chỉ số hiển thị của gauge
        self.gauge_history = 0.65 * self.gauge_history + 0.35 * velocity

        # Nền của thước đo (bán trong suốt)
        overlay = canvas.copy()
        cv2.rectangle(overlay, (gauge_x - 12, gauge_y - 20), (w - 6, gauge_y + gauge_h + 20), (20, 25, 20), -1)
        cv2.addWeighted(overlay, 0.6, canvas, 0.4, 0, canvas)

        # Vạch giữa (Zero line)
        cv2.line(canvas, (gauge_x - 4, center_y), (gauge_x + gauge_w + 4, center_y), (200, 200, 200), 1, cv2.LINE_AA)

        # Chiều cao thanh năng lượng dựa trên vận tốc
        max_vel = 120.0
        val = np.clip(self.gauge_history / max_vel, -1.0, 1.0)
        bar_len = int(val * (gauge_h // 2))

        # Hướng cuộn tự nhiên:
        # velocity < 0: ngón tay đẩy lên -> cuộn xuống dưới trang (SCROLL DOWN)
        # velocity > 0: ngón tay kéo xuống -> cuộn lên trên trang (SCROLL UP)
        bar_color = self.COLOR_INERTIA if is_inertia else self.COLOR_ACTIVE

        if abs(bar_len) > 2:
            if bar_len > 0:
                cv2.rectangle(canvas, (gauge_x, center_y), (gauge_x + gauge_w, center_y + bar_len), bar_color, -1)
            else:
                cv2.rectangle(canvas, (gauge_x, center_y + bar_len), (gauge_x + gauge_w, center_y), bar_color, -1)

        # Nhãn UP / DOWN
        cv2.putText(canvas, "UP", (gauge_x - 3, gauge_y - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (180, 230, 180), 1, cv2.LINE_AA)
        cv2.putText(canvas, "DN", (gauge_x - 3, gauge_y + gauge_h + 14), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (180, 230, 180), 1, cv2.LINE_AA)

    def _draw_top_bar(self, canvas: np.ndarray, state: TouchpadState, is_inertia: bool, fps: float):
        """Vẽ thanh trạng thái phía trên bên trái."""
        overlay = canvas.copy()
        cv2.rectangle(overlay, (14, 14), (320, 72), (18, 22, 18), -1)
        cv2.addWeighted(overlay, 0.75, canvas, 0.25, 0, canvas)
        cv2.rectangle(canvas, (14, 14), (320, 72), (70, 85, 70), 1, cv2.LINE_AA)

        # Trạng thái hiện tại
        if is_inertia:
            status_text = "INERTIA FLICKING"
            status_color = self.COLOR_INERTIA
        elif state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING):
            status_text = "TOUCHPAD: 2-FINGER ACTIVE"
            status_color = self.COLOR_ACTIVE
        elif state == TouchpadState.HOVER:
            status_text = "TOUCHPAD: HOVERING"
            status_color = self.COLOR_HOVER
        else:
            status_text = "TOUCHPAD: STANDBY"
            status_color = self.COLOR_IDLE

        cv2.circle(canvas, (32, 36), 6, status_color, -1, cv2.LINE_AA)
        cv2.putText(canvas, status_text, (46, 41), cv2.FONT_HERSHEY_SIMPLEX, 0.46, status_color, 1, cv2.LINE_AA)

        # Chỉ số FPS và hướng dẫn
        info_text = f"FPS: {fps:.1f} | 2-Finger Up=Scroll Down, Down=Scroll Up"
        cv2.putText(canvas, info_text, (26, 62), cv2.FONT_HERSHEY_SIMPLEX, 0.36, (170, 185, 170), 1, cv2.LINE_AA)
