from dataclasses import dataclass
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
    và tỷ lệ giải phẫu từ cổ tay đến khớp gốc ngón giữa (Landmark 9).
    """

    def __init__(self, width_ratio: float = 2.4, height_ratio: float = 2.0):
        self.width_ratio = width_ratio
        self.height_ratio = height_ratio

    def compute_box(self, landmarks: np.ndarray) -> TouchpadBox:
        """Tính toán Touchpad Bounding Box từ mảng 21 landmarks (shape: (21, 3))."""
        wrist = landmarks[0]       # Landmark 0: Wrist
        middle_mcp = landmarks[9]  # Landmark 9: Middle MCP

        xw, yw = float(wrist[0]), float(wrist[1])
        xm, ym = float(middle_mcp[0]), float(middle_mcp[1])

        # Palm Height H_palm = khoảng cách bất biến Cổ tay -> Gốc ngón giữa
        dx = xm - xw
        dy = ym - yw
        palm_height = float(np.sqrt(dx * dx + dy * dy))
        palm_height = max(palm_height, 0.05)  # Tránh suy biến khi tay quá xa hoặc lỗi landmark

        box_width = self.width_ratio * palm_height
        box_height = self.height_ratio * palm_height

        # Bounding Box bao quanh vùng thao tác:
        # Ngang: Căn giữa theo trục cổ tay
        x_min = xw - box_width * 0.5
        x_max = xw + box_width * 0.5

        # Dọc: Neo tại cổ tay, vươn lên phía các ngón tay (y hướng lên trên là y nhỏ hơn trong ảnh)
        # Cho phép một khoảng đệm 10% bên dưới cổ tay và 90% phía trên các ngón
        y_max = yw + box_height * 0.15
        y_min = y_max - box_height

        return TouchpadBox(
            x_min=float(x_min),
            y_min=float(y_min),
            x_max=float(x_max),
            y_max=float(y_max),
            wrist_x=xw,
            wrist_y=yw,
            palm_height=palm_height,
            width=box_width,
            height=box_height,
        )

    @staticmethod
    def get_touch_contact_point(landmarks: np.ndarray) -> np.ndarray:
        """Tính tọa độ trung điểm của 2 đầu ngón tay tương tác (Ngón trỏ L8 & Ngón giữa L12)."""
        index_tip = landmarks[8]
        middle_tip = landmarks[12]
        return (index_tip + middle_tip) * 0.5
