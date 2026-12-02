import time
import numpy as np
import pytest
from Backend.camera.runtime import CameraRuntime
from tests.touchpad.test_touchpad import create_mock_hand


class MockTouchpadSource:
    def __init__(self, config):
        self.config = config
        self.frame_count = 0

    def open(self):
        pass

    def read(self):
        time.sleep(0.015)
        self.frame_count += 1
        return np.zeros((480, 640, 3), dtype=np.uint8)

    def close(self):
        pass


class MockTouchpadDetector:
    def __init__(self, num_hands=1):
        self.step = 0

    def detect(self, frame, timestamp_ms):
        self.step += 1
        # Giả lập bàn tay di chuyển 2 ngón tay lên trên (y giảm từ 0.55 về 0.45)
        curr_y = max(0.40, 0.55 - self.step * 0.015)
        hand_landmarks = create_mock_hand(
            wrist=(0.5, curr_y),
            index_extended=True,
            middle_extended=True,
            ring_curled=True,
            pinky_curled=True,
        )
        return [{
            "index": 0,
            "handedness": "Right",
            "handedness_score": 0.99,
            "landmarks": [{"x": float(p[0]), "y": float(p[1]), "z": float(p[2])} for p in hand_landmarks]
        }]

    def close(self):
        pass


def test_camera_runtime_touchpad_scroll_event_dispatch():
    runtime = CameraRuntime(
        source_factory=MockTouchpadSource,
        detector_factory=MockTouchpadDetector,
    )
    assert runtime.touchpad_scroller.enabled is False

    dispatched_events = []
    runtime.add_gesture_listener(lambda ev: dispatched_events.append(ev))

    from Backend.camera.source import CameraConfig
    runtime.start(CameraConfig())

    # Chờ runtime xử lý một vài frame và lấy frame JPEG hợp lệ
    deadline = time.monotonic() + 3.0
    while time.monotonic() < deadline and len(dispatched_events) < 2:
        time.sleep(0.05)

    seq, jpeg, state = runtime.wait_frame(0)
    assert seq > 0
    assert jpeg is not None and jpeg.startswith(b"\xff\xd8")

    runtime.stop()

    # Kiểm tra có sự kiện SCROLL được phát đi
    scroll_events = [ev for ev in dispatched_events if ev.get("type") == "SCROLL"]
    assert len(scroll_events) > 0, f"Phải có ít nhất 1 sự kiện SCROLL, thực tế: {dispatched_events}"
    assert any(ev['scroll_delta'] != 0 for ev in scroll_events)
    sequences = [ev['sequence'] for ev in scroll_events]
    assert sequences == sorted(set(sequences))

    first_scroll = scroll_events[0]
    assert "scroll_delta" in first_scroll
    assert "state" in first_scroll
    assert first_scroll["state"] in ("TOUCH_DOWN", "SCROLLING")
