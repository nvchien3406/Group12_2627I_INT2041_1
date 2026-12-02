from fastapi.testclient import TestClient
from Backend.camera.runtime import CameraRuntime
from Backend.main import create_app
from Backend.service import CameraService
from tests.backend.helpers import FakeSource, start, wait_state


class MockHandDetector:
    def __init__(self, num_hands):
        pass

    def detect(self, frame, timestamp_ms):
        return []

    def close(self):
        pass


def test_websocket_gesture_push():
    runtime = CameraRuntime(FakeSource, MockHandDetector)
    service = CameraService(runtime)
    with TestClient(create_app(service)) as client:
        session = start(client)
        wait_state(client, session, "running")

        with client.websocket_connect(f"/ws/gesture/{session}") as websocket:
            # Mô phỏng runtime phát sinh sự kiện gesture
            runtime._dispatch_gesture_event("SWIPE_RIGHT", 1.5, 1)
            data = websocket.receive_json()
            assert data["gesture"] == "SWIPE_RIGHT"
            assert data["sequence"] == 1

        client.post(f"/api/camera/{session}/stop")
