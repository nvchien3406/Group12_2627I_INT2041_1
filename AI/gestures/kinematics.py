from collections import deque
from dataclasses import dataclass
import numpy as np


@dataclass
class KinematicSample:
    timestamp: float
    center_x: float
    center_y: float
    palm_size: float


class HandKinematics:
    """Theo dõi lịch sử chuyển động và trích xuất các đặc trưng động học chuẩn hóa (Scale-Invariant)."""

    def __init__(self, window_seconds: float = 0.55, max_samples: int = 45):
        self.window_seconds = window_seconds
        self.history: deque[KinematicSample] = deque(maxlen=max_samples)

    def reset(self):
        self.history.clear()

    @staticmethod
    def get_palm_metrics(landmarks: np.ndarray) -> tuple[float, float, float]:
        """Tính tâm bàn tay (center_x, center_y) và chiều dài chuẩn hóa L_palm."""
        wrist = landmarks[0]
        middle_mcp = landmarks[9]

        center_x = float((wrist[0] + middle_mcp[0]) * 0.5)
        center_y = float((wrist[1] + middle_mcp[1]) * 0.5)

        palm_size = float(np.linalg.norm(middle_mcp[:2] - wrist[:2]))
        palm_size = max(palm_size, 0.05)  # Tránh chia cho 0 hoặc giá trị quá nhỏ

        return center_x, center_y, palm_size

    def update(self, landmarks: np.ndarray, timestamp_sec: float) -> KinematicSample:
        """Cập nhật tọa độ mới vào chuỗi lịch sử và dọn dẹp các mẫu quá hạn."""
        center_x, center_y, palm_size = self.get_palm_metrics(landmarks)
        sample = KinematicSample(timestamp_sec, center_x, center_y, palm_size)
        self.history.append(sample)

        # Giữ lại các mẫu trong cửa sổ thời gian window_seconds
        cutoff = timestamp_sec - self.window_seconds
        while self.history and self.history[0].timestamp < cutoff:
            self.history.popleft()

        return sample

    def _evaluate_span(self, samples: list[KinematicSample], start_idx: int) -> tuple[float, float | None, float, bool]:
        oldest = samples[start_idx]
        newest = samples[-1]
        dt = newest.timestamp - oldest.timestamp
        if dt < 0.045 or dt > self.window_seconds:
            return 0.0, None, dt, False

        dx = newest.center_x - oldest.center_x
        dy = newest.center_y - oldest.center_y
        avg_palm = (newest.palm_size + oldest.palm_size) * 0.5

        dx_norm = dx / avg_palm
        dy_norm = dy / avg_palm
        vx_norm = dx_norm / dt

        abs_dx = abs(dx)
        abs_dy = abs(dy)

        # 1. Phương ngang chiếm ưu thế tự nhiên: |dx| >= 1.25 * |dy| (chịu vòng cung cổ tay nhẹ ~38°)
        if abs_dx < 0.03 or (abs_dx < 1.25 * abs_dy):
            return dx_norm, vx_norm, dt, False

        # 2. Loại bỏ động tác hạ tay xuống bàn nhưng cho phép đường lướt tay cong nhẹ tự nhiên
        if dy_norm > 0.42:
            return dx_norm, vx_norm, dt, False

        # 3. Tính đơn điệu mềm mại: chịu rung nhẹ của MediaPipe ở đầu/cuối cú quẹt
        steps = [samples[i + 1].center_x - samples[i].center_x for i in range(start_idx, len(samples) - 1)]
        if not steps:
            return dx_norm, vx_norm, dt, False

        reverse_steps = sum(1 for s in steps if (s < -0.008 if dx > 0 else s > 0.008))
        if reverse_steps / len(steps) > 0.32:
            return dx_norm, vx_norm, dt, False

        return dx_norm, vx_norm, dt, True

    def analyze_swipe(self) -> tuple[float, float | None, float, bool]:
        """Phân tích chuyển động lướt (Swipe) trong cửa sổ thời gian gần nhất.

        Tự quét cửa sổ con tốt nhất kết thúc tại frame hiện tại để đoạn dừng nghỉ
        trước cú quẹt không làm giảm vận tốc hoặc hỏng tính đơn điệu.
        """
        if len(self.history) < 2:
            return 0.0, None, 0.0, False

        samples = list(self.history)
        best_valid: tuple[float, float | None, float, bool] | None = None
        fallback = self._evaluate_span(samples, 0)

        for start_idx in range(len(samples) - 1):
            cand = self._evaluate_span(samples, start_idx)
            if cand[3] and cand[1] is not None:
                if best_valid is None:
                    best_valid = cand
                else:
                    score_cand = abs(cand[0]) * 0.65 + min(abs(cand[1]), 6.0) * 0.25
                    score_best = abs(best_valid[0]) * 0.65 + min(abs(best_valid[1] or 0.0), 6.0) * 0.25
                    if score_cand > score_best:
                        best_valid = cand

        return best_valid if best_valid is not None else fallback
