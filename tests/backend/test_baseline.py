"""Test hợp đồng và vòng đời; không cần webcam hay mở camera của người dùng."""
from uuid import uuid4
from fastapi.testclient import TestClient
from Backend.camera.runtime import CameraRuntime
from Backend.main import create_app
from Backend.service import CameraService
from tests.backend.helpers import FakeSource, FakeDetector, make_service, wait_state, start


def test_start_stop_releases_camera_and_produces_jpeg():
    service = make_service()
    with TestClient(create_app(service)) as client:
        before = FakeSource.closed
        session = start(client)
        result = wait_state(client, session, "running")
        assert result["hand_count"] == 0
        sequence, jpeg, state = service.runtime.wait_frame(0)
        assert sequence > 0 and jpeg.startswith(b"\xff\xd8")
        assert client.post(f"/api/camera/{session}/stop").status_code == 200
        assert not service.runtime.is_alive()
        assert FakeSource.closed == before + 1


def test_owner_start_is_idempotent_and_second_tab_is_rejected():
    with TestClient(create_app(make_service())) as client:
        owner = str(uuid4())
        session = start(client, owner)
        wait_state(client, session, "running")
        assert start(client, owner) == session
        response = client.post("/api/camera/start", json={"client_id": str(uuid4())})
        assert response.status_code == 409


def test_old_session_cannot_stop_new_camera():
    with TestClient(create_app(make_service())) as client:
        old = start(client)
        wait_state(client, old, "running")
        client.post(f"/api/camera/{old}/stop")
        new = start(client)
        wait_state(client, new, "running")
        assert new != old
        assert client.post(f"/api/camera/{old}/stop").status_code == 404
        assert client.get(f"/api/camera/{new}/status").json()["state"] == "running"


def test_missing_heartbeat_stops_camera():
    service = make_service(lease_seconds=0.1)
    with TestClient(create_app(service)) as client:
        session = start(client)
        wait_state(client, session, "running")
        wait_state(client, session, "stopped")
        assert not service.runtime.is_alive()


def test_capture_failure_returns_error_and_releases_source():
    class BrokenSource(FakeSource):
        def read(self):
            raise RuntimeError("test camera unplugged")
    service = CameraService(CameraRuntime(BrokenSource, FakeDetector))
    with TestClient(create_app(service)) as client:
        session = start(client)
        result = wait_state(client, session, "error")
        assert "unplugged" in result["error"]
        assert BrokenSource.closed > 0


def test_cross_origin_start_is_rejected_and_assets_are_local():
    with TestClient(create_app(make_service())) as client:
        response = client.post("/api/camera/start", json={"client_id": str(uuid4())}, headers={"Origin": "https://another.example"})
        assert response.status_code == 403
        assert client.get("/").status_code == 200
        response = client.get("/static/vendor/pdfjs/build/pdf.worker.mjs")
        assert response.status_code == 200
        assert "javascript" in response.headers["content-type"]


def test_shutdown_stops_an_active_camera():
    service = make_service()
    with TestClient(create_app(service)) as client:
        session = start(client)
        wait_state(client, session, "running")
    assert not service.runtime.is_alive()
