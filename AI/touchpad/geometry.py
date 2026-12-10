from dataclasses import dataclass
import math
import numpy as np


@dataclass
class TouchpadBox:
    x_min: float
    y_min: float
    x_max: float
    y_max: float
    wrist_x: float
    wrist_y: float
    palm_height: float
    width: float
    height: float

    def to_pixel(self, frame_width: int, frame_height: int) -> tuple[int, int, int, int]:
        """Chuyển đổi tọa độ chuẩn hóa [0, 1] sang pixel (x_min, y_min, x_max, y_max)."""
        px_min = int(np.clip(self.x_min * frame_width, 0, frame_width - 1))
        py_min = int(np.clip(self.y_min * frame_height, 0, frame_height - 1))
        px_max = int(np.clip(self.x_max * frame_width, 0, frame_width - 1))
        py_max = int(np.clip(self.y_max * frame_height, 0, frame_height - 1))
        return px_min, py_min, px_max, py_max


class TouchpadGeometry:
    """Module 1: Hình học Bounding Box Neo Cổ Tay (Wrist-Anchored Box).

    Tạo một mặt phẳng Touchpad ảo ổn định trong không gian 3D lấy gốc tọa độ tại cổ tay (Landmark 0)
    và tỷ lệ giải phẫu chống co hụt theo góc nghiêng bàn tay (Aspect & Tilt-Resistant Palm Scale).
    """

    def __init__(self, width_ratio: float = 2.4, height_ratio: float = 2.0):
        self.width_ratio = width_ratio
        self.height_ratio = height_ratio

    def compute_box(self, landmarks: np.ndarray, aspect: float = 1.0) -> TouchpadBox:
        """Tính toán Touchpad Bounding Box từ mảng 21 landmarks (shape: (21, 3))."""
        wrist = landmarks[0]        # Landmark 0: Wrist
        index_mcp = landmarks[5]    # Landmark 5: Index MCP
        middle_mcp = landmarks[9]   # Landmark 9: Middle MCP
        pinky_mcp = landmarks[17]   # Landmark 17: Pinky MCP

        xw, yw = float(wrist[0]), float(wrist[1])
        xm, ym = float(middle_mcp[0]), float(middle_mcp[1])

        # Chống co hụt 2D khi bàn tay hơi nghiêng: lấy max(chiều dọc cổ tay->MCP9, chiều ngang MCP5->MCP17).
        d_vert = math.hypot((xm - xw) * aspect, ym - yw)
        d_horiz = math.hypot(
            (float(pinky_mcp[0]) - float(index_mcp[0])) * aspect,
            float(pinky_mcp[1]) - float(index_mcp[1]),
        )
        palm_height = max(d_vert, d_horiz, 0.05)

        box_width = self.width_ratio * palm_height
        box_height = self.height_ratio * palm_height

        # Ngang: Căn giữa theo trục cổ tay
        x_min = xw - box_width * 0.5
        x_max = xw + box_width * 0.5

        # Dọc: Neo tại cổ tay, vươn lên phía các ngón tay
        y_max = yw + box_height * 0.15
        y_min = y_max - box_height

        return TouchpadBox(
            x_min=float(x_min),
            y_min=float(y_min),
            x_max=float(x_max),
            y_max=float(y_max),
            wrist_x=xw,
            wrist_y=yw,
            palm_height=float(palm_height),
            width=float(box_width),
            height=float(box_height),
        )

    @staticmethod
    def get_touch_contact_point(landmarks: np.ndarray) -> np.ndarray:
        """Tính tọa độ tiếp xúc 2 ngón (ưu tiên đầu ngón L8/L12 kèm neo ổn định khớp PIP L6/L10)."""
        tip_mid = (landmarks[8] + landmarks[12]) * 0.5
        pip_mid = (landmarks[6] + landmarks[10]) * 0.5
        return tip_mid * 0.70 + pip_mid * 0.30
