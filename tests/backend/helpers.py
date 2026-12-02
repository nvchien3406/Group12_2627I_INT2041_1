"""Nguồn ảnh giả và helper API; không mở webcam vật lý."""
import time
from uuid import uuid4
import numpy as np
from Backend.camera.runtime import CameraRuntime
from Backend.service import CameraService


class FakeSource:
    opened = 0
    closed = 0

    def __init__(self, config):
        self.config = config

    def open(self):
        type(self).opened += 1

    def read(self):
        time.sleep(0.015)
        return np.zeros((120, 160, 3), dtype=np.uint8)

    def close(self):
        type(self).closed += 1


class FakeDetector:
    def __init__(self, num_hands):
        pass

    def detect(self, frame, timestamp_ms):
        return []

    def close(self):
        pass


def make_service(**kwargs):
    return CameraService(CameraRuntime(FakeSource, FakeDetector), **kwargs)


def wait_state(client, session, state, timeout=4):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = client.get(f"/api/camera/{session}/status").json()
        if result["state"] == state:
            return result
        time.sleep(0.03)
    raise AssertionError(result)


def start(client, owner=None):
    result = client.post("/api/camera/start", json={"client_id": owner or str(uuid4()), "camera_index": 0})
    assert result.status_code == 200
    return result.json()["session_id"]
