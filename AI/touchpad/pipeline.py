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
        frame: np.ndarray | None,
        landmarks: np.ndarray | None,
        timestamp_sec: float | None = None,
        render_hud: bool = True,
        aspect: float | None = None,
    ) -> tuple[np.ndarray | None, TouchpadState, float]:
        """Xử lý từng khung hình: tính toán chuyển động, cuộn hệ thống và vẽ HUD."""
        now = time.perf_counter() if timestamp_sec is None else timestamp_sec
        dt = now - self.last_frame_time if self.last_frame_time is not None else 0.0
        instant_fps = 1.0 / dt if dt > 0 else 0.0
        self.fps = 0.85 * self.fps + 0.15 * instant_fps if self.fps > 0 else instant_fps
        self.last_frame_time = now

        resolved_aspect = (
            float(aspect)
            if (aspect is not None and aspect > 0)
            else ((frame.shape[1] / max(frame.shape[0], 1)) if frame is not None and frame.ndim >= 2 else 1.0)
        )
        box: TouchpadBox | None = None
        contact_point: np.ndarray | None = None

        if landmarks is not None:
            box = self.geometry.compute_box(landmarks, aspect=resolved_aspect)
            contact_point = self.geometry.get_touch_contact_point(landmarks)

        state = self.fsm.update(landmarks, now, aspect=resolved_aspect)
        if self.fsm.holdover_frames:
            contact_point = None

        palm_height = box.palm_height if box is not None else None
        scroll_delta = self.physics.process(
            contact_point=contact_point,
            state=state,
            timestamp_sec=now,
            palm_height=palm_height,
        )

        self.scroller.scroll(scroll_delta)

        annotated = frame
        if render_hud and frame is not None:
            annotated = self.hud.draw_hud(
                frame=frame,
                box=box,
                state=state,
                contact_point=contact_point,
                scroll_velocity=scroll_delta,
                is_inertia=self.physics.is_in_inertia,
                fps=self.fps,
                is_coasting=self.physics.is_coasting,
                gain_multiplier=self.physics.gain_multiplier,
            )

        return annotated, state, scroll_delta
