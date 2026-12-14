"""Kiểm thử WebSocket Edge-AI đa người dùng, endpoint model và middleware Cloud Deploy."""
import os
from pathlib import Path
import tempfile
from uuid import uuid4

from fastapi.testclient import TestClient
from Backend.database import Database
from Backend.main import create_app


def _make_sample_landmarks(offset_y: float = 0.0) -> list[list[float]]:
    base = [
        [0.50, 0.72, 0.0],
        [0.44, 0.66, -0.02],
        [0.40, 0.58, -0.03],
        [0.38, 0.50, -0.04],
        [0.37, 0.43, -0.05],
        [0.46, 0.50, -0.01],
        [0.46, 0.40, -0.02],
        [0.46, 0.33, -0.03],
        [0.46, 0.27, -0.04],
        [0.50, 0.49, 0.0],
        [0.50, 0.39, -0.01],
        [0.50, 0.32, -0.02],
        [0.50, 0.26, -0.03],
        [0.54, 0.51, 0.01],
        [0.55, 0.59, 0.01],
        [0.54, 0.64, 0.01],
        [0.53, 0.68, 0.01],
        [0.58, 0.54, 0.02],
        [0.59, 0.61, 0.02],
        [0.58, 0.65, 0.02],
        [0.57, 0.69, 0.02],
    ]
    return [[round(p[0], 4), round(p[1] + offset_y, 4), round(p[2], 4)] for p in base]


def _drain_until_ack(ws, expected_req_id: int) -> tuple[dict, list[dict]]:
    events: list[dict] = []
    for _ in range(12):
        msg = ws.receive_json()
        if msg.get("type") == "ACK" and msg.get("req_id") == expected_req_id:
            return msg, events
        events.append(msg)
    raise AssertionError(f"Did not receive ACK for req_id={expected_req_id}")


def test_health_and_model_endpoint():
    with tempfile.TemporaryDirectory() as tmp:
        app = create_app(db=Database(Path(tmp) / "edge_health.db"))
        with TestClient(app) as client:
            health_res = client.get("/api/health")
            assert health_res.status_code == 200
            health = health_res.json()
            assert health["ok"] is True
            assert health["edge_camera_available"] is True
            assert health["default_camera_mode"] == "browser"
            assert health["active_edge_sessions"] == 0
            assert health["model_ready"] is True

            model_res = client.get("/api/models/hand_landmarker.task")
            assert model_res.status_code == 200
            assert "application/octet-stream" in model_res.headers.get("content-type", "")
            assert "public" in model_res.headers.get("cache-control", "")
            assert len(model_res.content) > 100000


def test_edge_ws_multi_user_isolation_and_controls():
    with tempfile.TemporaryDirectory() as tmp:
        app = create_app(db=Database(Path(tmp) / "edge_multi.db"))
        with TestClient(app) as client:
            with client.websocket_connect("/ws/edge-gesture") as ws_a:
                ready_a = ws_a.receive_json()
                assert ready_a["type"] == "READY"
                assert ready_a["status"]["engine"] == "browser"

                with client.websocket_connect("/ws/edge-gesture") as ws_b:
                    ready_b = ws_b.receive_json()
                    assert ready_b["type"] == "READY"
                    assert ready_a["session_id"] != ready_b["session_id"]
                    assert client.get("/api/health").json()["active_edge_sessions"] == 2

                    ws_a.send_json({"type": "set_handedness", "handedness": "left", "req_id": 1})
                    ack_a1, _ = _drain_until_ack(ws_a, 1)
                    assert ack_a1["status"]["preferences"]["handedness"] == "left"

                    ws_a.send_json({
                        "type": "set_interaction",
                        "mode": "note",
                        "context": "ctx-a",
                        "revision": 1,
                        "req_id": 2,
                    })
                    ack_a2, _ = _drain_until_ack(ws_a, 2)
                    assert ack_a2["status"]["interaction_mode"] == "note"
                    assert ack_a2["status"]["control_context"] == "ctx-a"

                    ws_a.send_json({"type": "set_lock", "locked": True, "req_id": 3})
                    ack_a3, lock_events = _drain_until_ack(ws_a, 3)
                    assert ack_a3["status"]["locked"] is True
                    assert any(e.get("type") == "META" and e.get("action") == "LOCK" for e in lock_events)

                    # Client B stays completely isolated in read mode, right hand, unlocked
                    ws_b.send_json({"type": "ping", "req_id": 99})
                    ack_b, _ = _drain_until_ack(ws_b, 99)
                    assert ack_b["status"]["interaction_mode"] == "read"
                    assert ack_b["status"]["preferences"]["handedness"] == "right"
                    assert ack_b["status"]["locked"] is False

            assert client.get("/api/health").json()["active_edge_sessions"] == 0


def test_edge_ws_landmarks_and_calibration():
    with tempfile.TemporaryDirectory() as tmp:
        app = create_app(db=Database(Path(tmp) / "edge_landmarks.db"))
        with TestClient(app) as client:
            with client.websocket_connect("/ws/edge-gesture") as ws:
                ready = ws.receive_json()
                assert ready["type"] == "READY"

                # Send a valid 21-point hand alongside a malformed packet to test validation resilience
                ws.send_json({
                    "type": "landmarks",
                    "timestamp_ms": 1000,
                    "aspect": 640 / 480,
                    "processing_ms": 14.5,
                    "hands": [
                        {"handedness": "Right", "handedness_score": 0.96, "landmarks": _make_sample_landmarks(0.0)},
                        {"handedness": "Left", "landmarks": [[0.1, 0.2, 0.3]]},
                    ],
                })
                status_msg = None
                for _ in range(10):
                    msg = ws.receive_json()
                    if msg.get("type") == "STATUS":
                        status_msg = msg
                        break
                assert status_msg is not None
                assert status_msg["status"]["hand_count"] == 1
                assert status_msg["hud"]["interaction_mode"] == "read"
                assert "touchpad_state" in status_msg["hud"]

                ws.send_json({"type": "calibration_start", "req_id": 10})
                ack_cal, _ = _drain_until_ack(ws, 10)
                assert ack_cal["status"]["calibration"]["active"] is True

                ws.send_json({
                    "type": "landmarks",
                    "timestamp_ms": 1080,
                    "aspect": 640 / 480,
                    "processing_ms": 12.0,
                    "hands": [{"handedness": "Right", "handedness_score": 0.95, "landmarks": _make_sample_landmarks(-0.02)}],
                })
                cal_event = None
                for _ in range(10):
                    msg = ws.receive_json()
                    if msg.get("type") == "CALIBRATION":
                        cal_event = msg
                        break
                assert cal_event is not None and cal_event["active"] is True

                ws.send_json({"type": "calibration_cancel", "req_id": 11})
                ack_cancel, _ = _drain_until_ack(ws, 11)
                assert ack_cancel["status"]["calibration"]["active"] is False

                ws.send_json({"type": "calibration_reset", "req_id": 12})
                ack_reset, _ = _drain_until_ack(ws, 12)
                assert ack_reset["status"]["calibration"]["active"] is False

                # Kiểm tra flow control frame_seq & chặn vọng NOTE khi client bật local_note=True
                ws.send_json({"type": "set_interaction", "mode": "note", "context": "ctx-note", "revision": 1, "req_id": 13})
                ack_note, _ = _drain_until_ack(ws, 13)
                assert ack_note["status"]["interaction_mode"] == "note"

                ws.send_json({
                    "type": "landmarks",
                    "frame_seq": 77,
                    "local_note": True,
                    "timestamp_ms": 1150,
                    "aspect": 640 / 480,
                    "processing_ms": 18.0,
                    "hands": [{"handedness": "Right", "handedness_score": 0.96, "landmarks": _make_sample_landmarks(0.0)}],
                })
                ack_or_status = ws.receive_json()
                assert ack_or_status["type"] in ("STATUS", "FRAME_ACK")
                assert ack_or_status["frame_seq"] == 77


def test_cloud_deployment_middleware_and_origin_guard():
    prev_mode = os.environ.get("HMI_DEPLOYMENT_MODE")
    prev_render = os.environ.get("RENDER")
    try:
        os.environ["HMI_DEPLOYMENT_MODE"] = "cloud"
        os.environ.pop("RENDER", None)
        with tempfile.TemporaryDirectory() as tmp:
            app = create_app(db=Database(Path(tmp) / "edge_cloud.db"))
            with TestClient(app, base_url="http://gesture-slide.onrender.com") as client:
                health_res = client.get("/api/health")
                assert health_res.status_code == 200
                health = health_res.json()
                assert health["mode"] == "cloud-edge"
                assert health["local_camera_available"] is False

                reg_ok = client.post(
                    "/api/auth/register",
                    json={"username": f"cloud_{uuid4().hex[:8]}", "password": "Password123!"},
                    headers={
                        "X-Forwarded-Proto": "https",
                        "Origin": "https://gesture-slide.onrender.com",
                    },
                )
                assert reg_ok.status_code == 201

                reg_bad = client.post(
                    "/api/auth/register",
                    json={"username": f"evil_{uuid4().hex[:8]}", "password": "Password123!"},
                    headers={
                        "X-Forwarded-Proto": "https",
                        "Origin": "https://evil.example",
                    },
                )
                assert reg_bad.status_code == 403

                cam_start = client.post(
                    "/api/camera/start",
                    json={"client_id": str(uuid4()), "camera_index": 0},
                    headers={
                        "X-Forwarded-Proto": "https",
                        "Origin": "https://gesture-slide.onrender.com",
                    },
                )
                assert cam_start.status_code == 400
    finally:
        if prev_mode is None:
            os.environ.pop("HMI_DEPLOYMENT_MODE", None)
        else:
            os.environ["HMI_DEPLOYMENT_MODE"] = prev_mode
        if prev_render is not None:
            os.environ["RENDER"] = prev_render
