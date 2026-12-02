import time
import numpy as np
from .fsm import TouchpadFSM, TouchpadState
from .geometry import TouchpadGeometry, TouchpadBox
from .hud import HUDVisualizer
from .physics import KinematicsEngine
from .scroller import OSScroller


class VirtualTouchpadPipeline:
    """Đường ống tổng hợp Virtual Touchpad điều khiển cuộn PDF.

    Kết nối toàn diện:
    Camera Frame -> MediaPipe Landmarks -> Geometry Engine -> FSM -> Kinematics -> OS Scroller & Live HUD.
    """

    def __init__(self, enable_scrolling: bool = True):
        self.geometry = TouchpadGeometry()
        self.fsm = TouchpadFSM()
        self.physics = KinematicsEngine()
        self.scroller = OSScroller(enabled=enable_scrolling)
        self.hud = HUDVisualizer()

        self.last_frame_time = None
        self.fps = 0.0

    def reset(self):
        self.fsm.reset()
        self.physics.reset()
        self.scroller.reset()
        self.last_frame_time = None
        self.fps = 0.0

    def process_frame(
        self,
        frame: np.ndarray,
        landmarks: np.ndarray | None,
        timestamp_sec: float | None = None,
        render_hud: bool = True,
    ) -> tuple[np.ndarray, TouchpadState, float]:
        """Xử lý từng khung hình: tính toán chuyển động, cuộn hệ thống và vẽ HUD.

        Args:
            frame: Ảnh webcam BGR (đã lật gương).
            landmarks: Mảng tọa độ 21 khớp (21, 3) hoặc None nếu không thấy bàn tay.
            timestamp_sec: Timestamp chính xác (giây).
            render_hud: Có vẽ giao diện HUD lên frame hay không.

        Returns:
            tuple[np.ndarray, TouchpadState, float]: (annotated_frame, current_state, scroll_delta)
        """
        now = time.perf_counter() if timestamp_sec is None else timestamp_sec
        dt = now - self.last_frame_time if self.last_frame_time is not None else 0.0
        instant_fps = 1.0 / dt if dt > 0 else 0.0
        self.fps = 0.85 * self.fps + 0.15 * instant_fps if self.fps > 0 else instant_fps
        self.last_frame_time = now

        box: TouchpadBox | None = None
        contact_point: np.ndarray | None = None

        if landmarks is not None:
            # 1. Tính toán hình học Touchpad neo cổ tay
            box = self.geometry.compute_box(landmarks)
            contact_point = self.geometry.get_touch_contact_point(landmarks)

        # 2. Cập nhật máy trạng thái cử chỉ
        state = self.fsm.update(landmarks, now)
        if self.fsm.holdover_frames:
            contact_point = None

        # 3. Tính toán động học, khử nhiễu, gia tốc, chuẩn hóa khoảng cách và quán tính
        palm_height = box.palm_height if box is not None else None
        scroll_delta = self.physics.process(
            contact_point=contact_point,
            state=state,
            timestamp_sec=now,
            palm_height=palm_height,
        )

        # 4. Bắn tín hiệu cuộn chuẩn của hệ điều hành
        self.scroller.scroll(scroll_delta)

        # 5. Vẽ Live HUD
        annotated = frame
        if render_hud:
            annotated = self.hud.draw_hud(
                frame=frame,
                box=box,
                state=state,
                contact_point=contact_point,
                scroll_velocity=scroll_delta,
                is_inertia=self.physics.is_in_inertia,
                fps=self.fps,
            )

        return annotated, state, scroll_delta
