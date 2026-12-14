"""Kiểm thử Module 3 (Preferences + CameraRuntime) và Module 4 (Document Notes).

Chạy được cả bằng `pytest` lẫn trực tiếp bằng:
    .\\.venv\\Scripts\\python.exe -m tests.backend.test_preferences_and_notes
"""
import asyncio
from http.cookies import SimpleCookie
import hashlib
import json
import math
from pathlib import Path
import tempfile
import time
from uuid import uuid4

import numpy as np

from Backend.camera.runtime import CameraRuntime
from Backend.camera.source import CameraConfig
from Backend.database import DEFAULT_PREFERENCES, Database
from Backend.main import create_app
from tests.ai.helpers import create_dummy_hand
from tests.backend.helpers import FakeDetector, FakeSource, make_service


class _ASGIResponse:
    def __init__(self, status_code: int, headers: list[tuple[bytes, bytes]], body: bytes):
        self.status_code = status_code
        self.raw_headers = headers
        self.headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in headers}
        self.body = body

    def json(self):
        return json.loads(self.body.decode("utf-8"))


class _ASGISession:
    """Client ASGI tối giản dùng chuẩn thư viện Python, không phụ thuộc httpx."""

    def __init__(self, app):
        self.app = app
        self.cookies: dict[str, str] = {}
        self._lifespan_in: asyncio.Queue | None = None
        self._lifespan_out: asyncio.Queue | None = None
        self._lifespan_task: asyncio.Task | None = None

    async def __aenter__(self):
        self._lifespan_in = asyncio.Queue()
        self._lifespan_out = asyncio.Queue()
        scope = {"type": "lifespan", "asgi": {"version": "3.0"}}
        self._lifespan_task = asyncio.create_task(
            self.app(scope, self._lifespan_in.get, self._lifespan_out.put)
        )
        await self._lifespan_in.put({"type": "lifespan.startup"})
        msg = await self._lifespan_out.get()
        assert msg["type"] == "lifespan.startup.complete", msg
        return self

    async def __aexit__(self, exc_type, exc, tb):
        if self._lifespan_in and self._lifespan_out and self._lifespan_task:
            await self._lifespan_in.put({"type": "lifespan.shutdown"})
            msg = await self._lifespan_out.get()
            assert msg["type"] == "lifespan.shutdown.complete", msg
            await self._lifespan_task

    async def request(
        self,
        method: str,
        path: str,
        json_body=None,
        raw_body: bytes | None = None,
        headers: dict | None = None,
    ) -> _ASGIResponse:
        body = b""
        req_headers = [(b"host", b"testserver")]
        if raw_body is not None:
            body = raw_body
            if not any(k.lower() == "content-type" for k in (headers or {})):
                req_headers.append((b"content-type", b"application/octet-stream"))
            req_headers.append((b"content-length", str(len(body)).encode("ascii")))
        elif json_body is not None:
            body = json.dumps(json_body).encode("utf-8")
            req_headers.append((b"content-type", b"application/json"))
            req_headers.append((b"content-length", str(len(body)).encode("ascii")))
        if self.cookies:
            cookie_header = "; ".join(f"{k}={v}" for k, v in self.cookies.items())
            req_headers.append((b"cookie", cookie_header.encode("latin-1")))
        for k, v in (headers or {}).items():
            req_headers.append((k.lower().encode("latin-1"), str(v).encode("latin-1")))

        sent = False
        response_done = asyncio.Event()

        async def receive():
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": body, "more_body": False}
            await response_done.wait()
            return {"type": "http.disconnect"}

        status_code = 500
        resp_headers: list[tuple[bytes, bytes]] = []
        chunks: list[bytes] = []

        async def send(message):
            nonlocal status_code, resp_headers
            if message["type"] == "http.response.start":
                status_code = message["status"]
                resp_headers = list(message.get("headers", []))
            elif message["type"] == "http.response.body":
                chunks.append(message.get("body", b""))
                if not message.get("more_body", False):
                    response_done.set()

        raw_path, _, query = path.partition("?")
        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": method.upper(),
            "scheme": "http",
            "path": raw_path,
            "raw_path": raw_path.encode("latin-1"),
            "query_string": query.encode("latin-1"),
            "headers": req_headers,
            "client": ("127.0.0.1", 12345),
            "server": ("testserver", 80),
        }
        await self.app(scope, receive, send)

        for k, v in resp_headers:
            if k.lower() == b"set-cookie":
                jar = SimpleCookie()
                jar.load(v.decode("latin-1"))
                for name, morsel in jar.items():
                    max_age = morsel["max-age"]
                    if morsel.value == "" or (max_age != "" and int(max_age) <= 0):
                        self.cookies.pop(name, None)
                    else:
                        self.cookies[name] = morsel.value

        return _ASGIResponse(status_code, resp_headers, b"".join(chunks))

    async def get(self, path: str, headers: dict | None = None):
        return await self.request("GET", path, headers=headers)

    async def post(self, path: str, json_body=None, raw_body: bytes | None = None, headers: dict | None = None):
        return await self.request("POST", path, json_body=json_body, raw_body=raw_body, headers=headers)

    async def put(self, path: str, json_body=None, headers: dict | None = None):
        return await self.request("PUT", path, json_body=json_body, headers=headers)

    async def patch(self, path: str, json_body=None, headers: dict | None = None):
        return await self.request("PATCH", path, json_body=json_body, headers=headers)

    async def delete(self, path: str, headers: dict | None = None):
        return await self.request("DELETE", path, headers=headers)


async def _register_and_login(client: _ASGISession, username: str, password: str = "secret123"):
    reg = await client.post("/api/auth/register", {"username": username, "password": password})
    assert reg.status_code == 201, reg.body
    login = await client.post("/api/auth/login", {"username": username, "password": password})
    assert login.status_code == 200, login.body
    return login.json()["user"]


async def _wait_state(client: _ASGISession, session: str, state: str, timeout: float = 4.0):
    deadline = time.monotonic() + timeout
    result = None
    while time.monotonic() < deadline:
        result = (await client.get(f"/api/camera/{session}/status")).json()
        if result["state"] == state:
            return result
        await asyncio.sleep(0.03)
    raise AssertionError(result)


def _hand(x: float, label: str):
    return {
        "handedness": label,
        "handedness_score": 0.99,
        "landmarks": [dict(zip(("x", "y", "z"), p)) for p in create_dummy_hand(x, 0.5)],
    }


def test_preferences_api_guest_user_validation_and_csrf():
    async def scenario():
        with tempfile.TemporaryDirectory() as tmp:
            db = Database(Path(tmp) / "prefs.db")
            app = create_app(make_service(), db=db)
            async with _ASGISession(app) as client:
                # Khách chưa đăng nhập đọc được mặc định nhưng không được ghi/reset
                guest = await client.get("/api/me/preferences")
                assert guest.status_code == 200
                assert guest.json()["user_id"] is None
                for key, value in DEFAULT_PREFERENCES.items():
                    assert guest.json()[key] == value

                assert (await client.put("/api/me/preferences", {"scroll_gain": 2200})).status_code == 401
                assert (await client.post("/api/me/preferences/reset")).status_code == 401

                user = await _register_and_login(client, "baonv")

                # Cập nhật một phần cấu hình
                updated = await client.put(
                    "/api/me/preferences",
                    {"handedness": "LEFT", "scroll_gain": 2200, "pinch_on": 0.22},
                )
                assert updated.status_code == 200
                data = updated.json()
                assert data["user_id"] == user["id"]
                assert data["handedness"] == "left"
                assert math.isclose(data["scroll_gain"], 2200.0)
                assert math.isclose(data["pinch_on"], 0.22)
                assert math.isclose(data["swipe_min_dx"], DEFAULT_PREFERENCES["swipe_min_dx"])

                # Đọc lại từ DB
                fetched = (await client.get("/api/me/preferences")).json()
                assert fetched["handedness"] == "left"
                assert math.isclose(fetched["scroll_gain"], 2200.0)

                # Kiểm tra chặn tham số vượt ngưỡng / sai kiểu
                assert (await client.put("/api/me/preferences", {"handedness": "middle"})).status_code == 400
                assert (await client.put("/api/me/preferences", {"scroll_gain": 99999})).status_code == 400
                assert (await client.put("/api/me/preferences", {"pinch_on": 0.05})).status_code == 400
                assert (await client.put("/api/me/preferences", {"swipe_min_dx": 3.0})).status_code == 400

                # Chặn PUT cross-origin (CSRF)
                cross = await client.put(
                    "/api/me/preferences",
                    {"scroll_gain": 2500},
                    headers={"Origin": "https://evil.example"},
                )
                assert cross.status_code == 403

                # Reset về mặc định
                reset = await client.post("/api/me/preferences/reset")
                assert reset.status_code == 200
                for key, value in DEFAULT_PREFERENCES.items():
                    assert reset.json()[key] == value

    asyncio.run(scenario())


def test_preferences_apply_to_camera_runtime_and_hot_reload():
    async def scenario():
        with tempfile.TemporaryDirectory() as tmp:
            db = Database(Path(tmp) / "runtime_prefs.db")
            service = make_service()
            app = create_app(service, db=db)
            async with _ASGISession(app) as client:
                await _register_and_login(client, "quang")
                res = await client.put(
                    "/api/me/preferences",
                    {
                        "handedness": "left",
                        "scroll_gain": 4500.0,
                        "scroll_deadzone": 0.003,
                        "swipe_min_dx": 1.25,
                        "pinch_on": 0.20,
                    },
                )
                assert res.status_code == 200

                started = await client.post(
                    "/api/camera/start",
                    {"client_id": str(uuid4()), "camera_index": 0},
                )
                assert started.status_code == 200
                session = started.json()["session_id"]
                status = await _wait_state(client, session, "running")
                assert status["preferences"]["handedness"] == "left"
                assert math.isclose(status["preferences"]["scroll_gain"], 4500.0)

                rt = service.runtime
                assert rt.active_preferences["handedness"] == "left"
                assert math.isclose(rt.touchpad_physics.gain, 4500.0)
                assert math.isclose(rt.touchpad_physics.deadzone, 0.003)
                assert math.isclose(rt.gesture_fsm.min_dx_norm, 1.25)
                assert math.isclose(rt.note_engine.pinch_on, 0.20)
                assert math.isclose(rt.note_engine.pinch_off, 0.37)

                # Cập nhật nóng ngay khi camera đang chạy
                hot = await client.put(
                    "/api/me/preferences",
                    {"handedness": "right", "scroll_gain": 1800.0},
                )
                assert hot.status_code == 200
                assert rt.active_preferences["handedness"] == "right"
                assert math.isclose(rt.touchpad_physics.gain, 1800.0)

                # Reset nóng ngay khi camera đang chạy
                reset = await client.post("/api/me/preferences/reset")
                assert reset.status_code == 200
                assert rt.active_preferences["handedness"] == DEFAULT_PREFERENCES["handedness"]
                assert math.isclose(rt.touchpad_physics.gain, DEFAULT_PREFERENCES["scroll_gain"])

                # Đổi lại rồi đăng xuất -> cấu hình runtime phải trả về mặc định
                assert (await client.put("/api/me/preferences", {"handedness": "left"})).status_code == 200
                assert rt.active_preferences["handedness"] == "left"
                assert (await client.post("/api/auth/logout")).status_code == 200
                assert rt.active_preferences["handedness"] == DEFAULT_PREFERENCES["handedness"]

                assert (await client.post(f"/api/camera/{session}/stop")).status_code == 200

    asyncio.run(scenario())


def test_camera_runtime_filters_preferred_handedness():
    rt = CameraRuntime()
    frame = np.zeros((120, 160, 3), dtype=np.uint8)
    right, left = _hand(0.3, "Right"), _hand(0.7, "Left")

    # Chỉ có tay phải khi cấu hình tay trái -> bỏ qua hoàn toàn (ẩn cả preview & metric)
    rt.apply_preferences({"handedness": "left"})
    assert rt._process_input([right], 0.0, frame) is None
    assert rt._last_visible_hands == []
    assert rt.snapshot()["hands"] == []

    # Có cả hai tay -> chỉ chọn duy nhất tay trái, loại bỏ hoàn toàn tay còn lại
    selected = rt._process_input([right, left], 0.033, frame)
    assert selected is not None
    assert math.isclose(float(selected[0, 0]), 0.7, abs_tol=1e-5)
    assert len(rt._last_visible_hands) == 1
    assert rt._last_visible_hands[0]["handedness"] == "Left"

    # Đổi sang ưu tiên tay phải -> chỉ bám đúng tay phải
    rt.apply_preferences({"handedness": "right"})
    selected = rt._process_input([right, left], 0.066, frame)
    assert selected is not None
    assert math.isclose(float(selected[0, 0]), 0.3, abs_tol=1e-5)
    assert len(rt._last_visible_hands) == 1
    assert rt._last_visible_hands[0]["handedness"] == "Right"


def test_slow_driver_close_stops_without_false_error():
    class SlowCloseSource(FakeSource):
        def close(self):
            time.sleep(2.2)
            super().close()

    runtime = CameraRuntime(SlowCloseSource, FakeDetector)
    runtime.start(CameraConfig())
    deadline = time.monotonic() + 4.0
    while time.monotonic() < deadline:
        if runtime.snapshot()["state"] == "running":
            break
        time.sleep(0.03)
    assert runtime.snapshot()["state"] == "running"

    stopped = runtime.stop()
    snap = runtime.snapshot()
    assert stopped is True
    assert snap["state"] == "stopped"
    assert snap["error"] is None


def test_notes_api_crud_validation_csrf_and_user_isolation():
    async def scenario():
        with tempfile.TemporaryDirectory() as tmp:
            db = Database(Path(tmp) / "notes.db")
            app = create_app(make_service(), db=db)

            async with _ASGISession(app) as client_a:
                client_b = _ASGISession(app)

                # Khách chưa đăng nhập bị từ chối toàn bộ API ghi chú
                assert (await client_a.get("/api/me/documents")).status_code == 401
                assert (await client_a.get("/api/me/notes/doc-1")).status_code == 401
                assert (await client_a.put("/api/me/notes/doc-1", {"pages": {}})).status_code == 401
                assert (await client_a.delete("/api/me/notes/doc-1")).status_code == 401

                await _register_and_login(client_a, "alice")
                await _register_and_login(client_b, "bob")

                # Tài liệu chưa từng lưu trả về exists=False
                empty = await client_a.get("/api/me/notes/doc-1")
                assert empty.status_code == 200
                assert empty.json()["exists"] is False
                assert empty.json()["pages"] == {}

                # Lưu ghi chú hợp lệ cho doc-1
                payload_1 = {
                    "document_name": "Bai_giang_HCI.pdf",
                    "last_page": 2,
                    "pages": {
                        "1": [{"color": "#E53935", "width": 2.5, "points": [[10, 20], [30.5, 40.5]]}],
                        "2": [{"color": "#1e88e5", "width": 4, "points": [[100, 120]]}],
                    },
                }
                saved = await client_a.put("/api/me/notes/doc-1", payload_1)
                assert saved.status_code == 200
                body = saved.json()
                assert body["exists"] is True
                assert body["document_name"] == "Bai_giang_HCI.pdf"
                assert body["last_page"] == 2
                assert body["pages"]["1"][0]["color"] == "#e53935"

                # Đọc lại đúng dữ liệu đã lưu
                loaded = (await client_a.get("/api/me/notes/doc-1")).json()
                assert loaded["exists"] is True
                assert loaded["pages"] == body["pages"]

                # Lưu & tải lại nét Highlight + Ghi chú chữ (text sticky note) giữ nguyên tool/alpha/text
                rich_saved = await client_a.put(
                    "/api/me/notes/doc-rich",
                    {
                        "document_name": "Rich.pdf",
                        "last_page": 1,
                        "pages": {
                            "1": [
                                {"tool": "highlight", "color": "#ffe600", "width": 16, "alpha": 0.42, "points": [[10, 20], [80, 20]]},
                                {"tool": "text", "text": "Ôn kỹ chương 4", "color": "#fff59d", "width": 14, "alpha": 0.96, "points": [[120, 480]]},
                            ]
                        },
                    },
                )
                assert rich_saved.status_code == 200
                rich_loaded = (await client_a.get("/api/me/notes/doc-rich")).json()
                assert rich_loaded["pages"]["1"][0]["tool"] == "highlight"
                assert math.isclose(rich_loaded["pages"]["1"][0]["alpha"], 0.42)
                assert rich_loaded["pages"]["1"][1]["tool"] == "text"
                assert rich_loaded["pages"]["1"][1]["text"] == "Ôn kỹ chương 4"
                assert (await client_a.delete("/api/me/notes/doc-rich")).status_code == 200

                # Lưu tài liệu thứ hai và kiểm tra danh sách xếp mới nhất lên đầu
                await asyncio.sleep(0.01)
                saved_2 = await client_a.put(
                    "/api/me/notes/doc-2",
                    {
                        "document_name": "De_BTL.pdf",
                        "last_page": 1,
                        "pages": {"1": [{"color": "#00aa00", "width": 2, "points": [[5, 5]]}]},
                    },
                )
                assert saved_2.status_code == 200
                docs = (await client_a.get("/api/me/documents")).json()["documents"]
                assert [d["document_id"] for d in docs] == ["doc-2", "doc-1"]

                # Cô lập dữ liệu giữa user A và user B
                assert (await client_b.get("/api/me/documents")).json()["documents"] == []
                assert (await client_b.get("/api/me/notes/doc-1")).json()["exists"] is False

                # Kiểm tra các payload lỗi bị từ chối với 400
                assert (await client_a.put("/api/me/notes/bad!id", {"pages": {}})).status_code == 400
                assert (
                    await client_a.put(
                        "/api/me/notes/doc-1",
                        {"pages": {"0": [{"color": "#112233", "width": 2, "points": [[1, 1]]}]}},
                    )
                ).status_code == 400
                assert (
                    await client_a.put(
                        "/api/me/notes/doc-1",
                        {"pages": {"1": [{"color": "red", "width": 2, "points": [[1, 1]]}]}},
                    )
                ).status_code == 400
                assert (
                    await client_a.put(
                        "/api/me/notes/doc-1",
                        {"pages": {"1": [{"color": "#112233", "width": 0, "points": [[1, 1]]}]}},
                    )
                ).status_code == 400
                assert (
                    await client_a.put(
                        "/api/me/notes/doc-1",
                        {"pages": {"1": [{"color": "#112233", "width": 2, "points": []}]}},
                    )
                ).status_code == 400

                # Chặn PUT/DELETE cross-origin
                assert (
                    await client_a.put(
                        "/api/me/notes/doc-1",
                        {"pages": {}},
                        headers={"Origin": "https://evil.example"},
                    )
                ).status_code == 403
                assert (
                    await client_a.delete(
                        "/api/me/notes/doc-1",
                        headers={"Origin": "https://evil.example"},
                    )
                ).status_code == 403

                # Xóa ghi chú doc-1
                deleted = await client_a.delete("/api/me/notes/doc-1")
                assert deleted.status_code == 200
                assert deleted.json() == {"deleted": True, "document_id": "doc-1"}
                assert (await client_a.get("/api/me/notes/doc-1")).json()["exists"] is False
                remaining = (await client_a.get("/api/me/documents")).json()["documents"]
                assert [d["document_id"] for d in remaining] == ["doc-2"]

    asyncio.run(scenario())


def test_document_library_upload_download_progress_delete_and_isolation():
    async def scenario():
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            db = Database(tmp_path / "library.db")
            app = create_app(make_service(), db=db)

            pdf_bytes = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"
            doc_id = hashlib.sha256(pdf_bytes).hexdigest()

            async with _ASGISession(app) as client_a:
                client_b = _ASGISession(app)

                # Khách chưa đăng nhập bị từ chối toàn bộ API kho tài liệu
                assert (
                    await client_a.post(
                        "/api/me/documents?name=test.pdf&page_count=5",
                        raw_body=pdf_bytes,
                        headers={"Content-Type": "application/pdf"},
                    )
                ).status_code == 401
                assert (await client_a.get(f"/api/me/documents/{doc_id}/file")).status_code == 401
                assert (await client_a.patch(f"/api/me/documents/{doc_id}", {"last_page": 2})).status_code == 401
                assert (await client_a.delete(f"/api/me/documents/{doc_id}")).status_code == 401

                user_a = await _register_and_login(client_a, "minh")
                await _register_and_login(client_b, "lan")

                # Từ chối file rỗng hoặc không phải PDF (%PDF-)
                assert (
                    await client_a.post(
                        "/api/me/documents?name=empty.pdf",
                        raw_body=b"",
                        headers={"Content-Type": "application/pdf"},
                    )
                ).status_code == 400
                assert (
                    await client_a.post(
                        "/api/me/documents?name=fake.pdf",
                        raw_body=b"NOT-A-PDF-FILE",
                        headers={"Content-Type": "application/pdf"},
                    )
                ).status_code == 400

                # Tải PDF hợp lệ lên kho của user A (chưa hề viết Note nào)
                uploaded = await client_a.post(
                    "/api/me/documents?name=..%2FBai_giang_HCI&page_count=12",
                    raw_body=pdf_bytes,
                    headers={"Content-Type": "application/pdf"},
                )
                assert uploaded.status_code == 201, uploaded.body
                meta = uploaded.json()
                assert meta["document_id"] == doc_id
                assert meta["document_name"] == "Bai_giang_HCI.pdf"
                assert meta["file_size"] == len(pdf_bytes)
                assert meta["page_count"] == 12
                assert meta["last_page"] == 1
                assert meta["has_file"] is True
                assert meta["has_notes"] is False

                stored_file = tmp_path / "uploads" / f"user_{user_a['id']}" / f"{doc_id}.pdf"
                assert stored_file.is_file() and stored_file.read_bytes() == pdf_bytes

                # Xuất hiện ngay trong GET /api/me/documents dù chưa có ghi chú
                listed = (await client_a.get("/api/me/documents")).json()["documents"]
                assert len(listed) == 1
                assert listed[0]["document_id"] == doc_id
                assert listed[0]["has_file"] is True
                assert listed[0]["has_notes"] is False

                # Tải file gốc về để trình chiếu lại -> đúng từng byte & content-type
                downloaded = await client_a.get(f"/api/me/documents/{doc_id}/file")
                assert downloaded.status_code == 200
                assert downloaded.headers.get("content-type", "").startswith("application/pdf")
                assert downloaded.body == pdf_bytes

                # Cập nhật tiến độ trang đang đọc dở
                progressed = await client_a.patch(
                    f"/api/me/documents/{doc_id}",
                    {"last_page": 7, "page_count": 12},
                )
                assert progressed.status_code == 200
                assert progressed.json()["last_page"] == 7

                # Gắn thêm ghi chú vào đúng tài liệu này -> danh sách báo has_notes=True
                assert (
                    await client_a.put(
                        f"/api/me/notes/{doc_id}",
                        {
                            "document_name": "Bai_giang_HCI.pdf",
                            "last_page": 8,
                            "pages": {"8": [{"color": "#e53935", "width": 2, "points": [[10, 20]]}]},
                        },
                    )
                ).status_code == 200
                listed_with_notes = (await client_a.get("/api/me/documents")).json()["documents"]
                assert listed_with_notes[0]["has_file"] is True
                assert listed_with_notes[0]["has_notes"] is True
                assert listed_with_notes[0]["last_page"] == 8

                # Upload trùng nội dung cập nhật tên mới mà không nhân đôi bản ghi
                reuploaded = await client_a.post(
                    "/api/me/documents?name=Slide_cuoi_ky.pdf&page_count=12",
                    raw_body=pdf_bytes,
                    headers={"Content-Type": "application/pdf"},
                )
                assert reuploaded.status_code == 201
                assert reuploaded.json()["document_name"] == "Slide_cuoi_ky.pdf"
                assert reuploaded.json()["has_notes"] is True
                assert len((await client_a.get("/api/me/documents")).json()["documents"]) == 1

                # Cô lập dữ liệu giữa user A và user B
                assert (await client_b.get("/api/me/documents")).json()["documents"] == []
                assert (await client_b.get(f"/api/me/documents/{doc_id}/file")).status_code == 404
                assert (await client_b.patch(f"/api/me/documents/{doc_id}", {"last_page": 3})).status_code == 404
                del_by_b = await client_b.delete(f"/api/me/documents/{doc_id}")
                assert del_by_b.status_code == 200 and del_by_b.json()["deleted"] is False
                assert stored_file.is_file()

                # Chặn CSRF trên POST/PATCH/DELETE kho tài liệu
                assert (
                    await client_a.post(
                        "/api/me/documents?name=csrf.pdf",
                        raw_body=pdf_bytes,
                        headers={"Content-Type": "application/pdf", "Origin": "https://evil.example"},
                    )
                ).status_code == 403
                assert (
                    await client_a.patch(
                        f"/api/me/documents/{doc_id}",
                        {"last_page": 2},
                        headers={"Origin": "https://evil.example"},
                    )
                ).status_code == 403
                assert (
                    await client_a.delete(
                        f"/api/me/documents/{doc_id}",
                        headers={"Origin": "https://evil.example"},
                    )
                ).status_code == 403

                # Xóa tài liệu khỏi kho -> mất cả file đĩa, user_documents lẫn document_notes
                deleted_doc = await client_a.delete(f"/api/me/documents/{doc_id}")
                assert deleted_doc.status_code == 200
                assert deleted_doc.json() == {"deleted": True, "document_id": doc_id}
                assert not stored_file.exists()
                assert (await client_a.get("/api/me/documents")).json()["documents"] == []
                assert (await client_a.get(f"/api/me/documents/{doc_id}/file")).status_code == 404
                assert (await client_a.get(f"/api/me/notes/{doc_id}")).json()["exists"] is False

    asyncio.run(scenario())


def test_cache_headers_and_calibration_preserves_custom_pinch_preference():
    async def scenario():
        with tempfile.TemporaryDirectory() as tmp:
            db = Database(Path(tmp) / "cache_prefs.db")
            service = make_service()
            app = create_app(service, db=db)
            async with _ASGISession(app) as client:
                home = await client.get("/")
                assert home.status_code == 200
                assert home.headers.get("cache-control") == "no-store"

                app_js = await client.get("/static/app.js")
                assert app_js.status_code == 200
                assert app_js.headers.get("cache-control") == "no-cache"

                await _register_and_login(client, "cal_pref_user")
                res = await client.put("/api/me/preferences", {"pinch_on": 0.20})
                assert res.status_code == 200

                started = await client.post(
                    "/api/camera/start",
                    {"client_id": str(uuid4()), "camera_index": 0},
                )
                assert started.status_code == 200
                session = started.json()["session_id"]
                await _wait_state(client, session, "running")

                rt = service.runtime
                assert math.isclose(rt.note_engine.pinch_on, 0.20)

                cal_apply = await client.post(
                    f"/api/camera/{session}/calibration/profile",
                    {"gain_multiplier": 1.2, "calibrated": True},
                )
                assert cal_apply.status_code == 200
                assert math.isclose(rt.touchpad_physics.gain_multiplier, 1.2)
                assert math.isclose(rt.note_engine.pinch_on, 0.20)

                cal_reset = await client.post(f"/api/camera/{session}/calibration/reset")
                assert cal_reset.status_code == 200
                assert math.isclose(rt.touchpad_physics.gain_multiplier, 1.0)
                assert math.isclose(rt.note_engine.pinch_on, 0.20)

                assert (await client.post(f"/api/camera/{session}/stop")).status_code == 200

    asyncio.run(scenario())


def test_extended_preferences_presets_calibration_sync_and_guest_session():
    async def scenario():
        with tempfile.TemporaryDirectory() as tmp:
            db = Database(Path(tmp) / "ext_prefs.db")
            service = make_service()
            app = create_app(service, db=db)
            async with _ASGISession(app) as client:
                # 1. Khách dùng thử vẫn áp dụng được cấu hình cử chỉ theo phiên camera
                started_guest = await client.post("/api/camera/start", {"client_id": str(uuid4()), "camera_index": 0})
                assert started_guest.status_code == 200
                guest_session = started_guest.json()["session_id"]
                await _wait_state(client, guest_session, "running")

                guest_pref = await client.post(
                    f"/api/camera/{guest_session}/preferences",
                    {"handedness": "left", "preset": "far_stage"},
                )
                assert guest_pref.status_code == 200
                assert service.runtime.active_preferences["handedness"] == "left"
                assert math.isclose(service.runtime.touchpad_physics.gain, 4400.0)
                assert (await client.post(f"/api/camera/{guest_session}/stop")).status_code == 200

                # 2. Tài khoản lưu preset, âm thanh, theme, vị trí tóm tắt và calibration_profile
                await _register_and_login(client, "user_ext")
                res = await client.put(
                    "/api/me/preferences",
                    {
                        "preset": "steady_hand",
                        "sound_enabled": False,
                        "theme": "light",
                        "summary_dock": "bottom",
                        "calibration_profile": {"gain_multiplier": 1.35, "calibrated": True, "reference_palm_height": 0.18},
                    },
                )
                assert res.status_code == 200
                body = res.json()
                assert body["preset"] == "steady_hand"
                assert body["sound_enabled"] is False
                assert body["theme"] == "light"
                assert body["summary_dock"] == "bottom"
                assert math.isclose(body["scroll_gain"], 2200.0)
                assert body["calibration_profile"]["calibrated"] is True

                # Khi bật camera với tài khoản này, calibration_profile từ SQLite tự động nạp vào runtime
                started_user = await client.post("/api/camera/start", {"client_id": str(uuid4()), "camera_index": 0})
                user_session = started_user.json()["session_id"]
                await _wait_state(client, user_session, "running")
                assert math.isclose(service.runtime.touchpad_physics.gain_multiplier, 1.35)
                assert service.runtime.calibration_profile.calibrated is True

                # Đăng xuất phải reset cả preferences lẫn calibration_profile của runtime
                assert (await client.post("/api/auth/logout")).status_code == 200
                assert math.isclose(service.runtime.touchpad_physics.gain_multiplier, 1.0)
                assert service.runtime.calibration_profile.calibrated is False
                assert (await client.post(f"/api/camera/{user_session}/stop")).status_code == 200

    asyncio.run(scenario())


def test_summaries_api_crud_validation_and_user_isolation():
    async def scenario():
        with tempfile.TemporaryDirectory() as tmp:
            db = Database(Path(tmp) / "summaries.db")
            app = create_app(make_service(), db=db)
            async with _ASGISession(app) as client_a, _ASGISession(app) as client_b:
                doc_id = "doc-summary-01"
                assert (await client_a.get(f"/api/me/summaries/{doc_id}")).status_code == 401

                await _register_and_login(client_a, "sum_a")
                await _register_and_login(client_b, "sum_b")

                saved = await client_a.put(
                    f"/api/me/summaries/{doc_id}/3",
                    {"bullets": ["Ý chính 1", "Ý chính 2"], "provider": "local", "latency_ms": 12.4},
                )
                assert saved.status_code == 200
                assert saved.json()["entry"]["page"] == 3

                res_a = (await client_a.get(f"/api/me/summaries/{doc_id}")).json()
                assert res_a["count"] == 1 and res_a["pages"]["3"]["bullets"] == ["Ý chính 1", "Ý chính 2"]

                # User B không nhìn thấy tóm tắt của User A
                res_b = (await client_b.get(f"/api/me/summaries/{doc_id}")).json()
                assert res_b["count"] == 0 and res_b["pages"] == {}

                # Xóa trang 3 và xóa toàn bộ
                assert (await client_a.delete(f"/api/me/summaries/{doc_id}/3")).json()["deleted"] is True
                assert (await client_a.get(f"/api/me/summaries/{doc_id}")).json()["count"] == 0
                await client_a.put(f"/api/me/summaries/{doc_id}/1", {"bullets": ["Ý 1"]})
                assert (await client_a.delete(f"/api/me/summaries/{doc_id}")).json()["deleted_count"] == 1

    asyncio.run(scenario())


def test_study_telemetry_api_and_csv_exports():
    async def scenario():
        with tempfile.TemporaryDirectory() as tmp:
            db = Database(Path(tmp) / "study.db")
            service = make_service()
            app = create_app(service, db=db)
            async with _ASGISession(app) as client:
                # Kiểm tra _dispatch_event tự gắn emitted_at_ms phục vụ đo ws_latency_ms
                dispatched: list[dict] = []
                service.runtime.add_gesture_listener(dispatched.append)
                service.runtime._dispatch_event({"type": "GESTURE", "gesture": "SWIPE_RIGHT"})
                assert dispatched and isinstance(dispatched[-1].get("emitted_at_ms"), float)

                rejected = await client.post(
                    "/api/study/sessions",
                    {"participant_id": "P00", "condition": "gesture_calibrated", "consent_confirmed": False},
                )
                assert rejected.status_code == 400

                started = await client.post(
                    "/api/study/sessions",
                    {"participant_id": "P01", "condition": "gesture_calibrated", "consent_confirmed": True, "notes": "Demo run"},
                )
                assert started.status_code == 201
                study_id = started.json()["id"]
                assert started.json()["consent_confirmed"] is True

                batch = await client.post(
                    f"/api/study/sessions/{study_id}/events",
                    {
                        "events": [
                            {"event_type": "task_start", "elapsed_ms": 100, "task_name": "T1_scroll"},
                            {"event_type": "task_end", "elapsed_ms": 5100, "task_name": "T1_scroll"},
                            {"event_type": "task_start", "elapsed_ms": 5500, "task_name": "T2_swipe"},
                            {"event_type": "gesture", "elapsed_ms": 6200, "task_name": "T2_swipe", "latency_ms": 28.0},
                            {"event_type": "task_fail", "elapsed_ms": 6500, "task_name": "T2_swipe", "detail": "Hết giờ"},
                            {"event_type": "voice", "elapsed_ms": 7000, "task_name": "T4_voice", "latency_ms": 110.0},
                            {"event_type": "voice_miss", "elapsed_ms": 7400, "task_name": "T4_voice", "detail": "unknown"},
                            {"event_type": "camera_sample", "elapsed_ms": 8000, "fps": 29.8, "processing_ms": 18.2, "gain_multiplier": 1.12},
                            {"event_type": "task_start", "elapsed_ms": 9000, "task_name": "T6_midas_touch"},
                            {"event_type": "false_trigger", "elapsed_ms": 12000, "task_name": "T6_midas_touch", "detail": "Nhận nhầm"},
                            {"event_type": "task_end", "elapsed_ms": 39000, "task_name": "T6_midas_touch"},
                            {"event_type": "observed_error", "elapsed_ms": 40000, "detail": "bỏ sót quẹt"},
                        ]
                    },
                )
                assert batch.status_code == 200 and batch.json()["recorded"] == 12

                # 10 câu SUS (toàn 5 cho câu lẻ, toàn 1 cho câu chẵn -> điểm SUS = 100.0)
                sus_answers = [5, 1, 5, 1, 5, 1, 5, 1, 5, 1]
                finished = await client.post(
                    f"/api/study/sessions/{study_id}/finish",
                    {
                        "completed_tasks": 5,
                        "total_tasks": 6,
                        "sus_answers": sus_answers,
                        "active_duration_sec": 41.25,
                        "fatigue_score": 2,
                        "notes": "Rất mượt",
                    },
                )
                assert finished.status_code == 200
                summary = finished.json()
                assert math.isclose(summary["duration_sec"], 41.25)
                assert math.isclose(summary["core_duration_sec"], 6.0)
                assert summary["failed_tasks"] == 1
                assert math.isclose(summary["completion_rate"], 83.3)
                assert math.isclose(summary["sus_score"], 100.0)
                assert summary["fatigue_score"] == 2
                assert summary["consent_confirmed"] is True
                assert summary["gesture_count"] == 1
                assert summary["voice_count"] == 1 and summary["voice_miss_count"] == 1
                assert math.isclose(summary["voice_success_rate_pct"], 50.0)
                assert summary["auto_error_count"] == 1
                assert summary["observed_error_count"] == 1
                assert summary["false_trigger_count"] == 1
                assert math.isclose(summary["false_triggers_per_min"], 2.0)
                assert summary["error_count"] == 3
                assert math.isclose(summary["interaction_success_rate_pct"], 50.0)
                assert math.isclose(summary["avg_gesture_latency_ms"], 28.0)
                assert math.isclose(summary["p95_gesture_latency_ms"], 28.0)
                assert math.isclose(summary["avg_voice_stt_ms"], 110.0)
                assert math.isclose(summary["final_gain"], 1.12)
                assert math.isclose(summary["t1_sec"], 5.0)
                assert math.isclose(summary["t2_sec"], 1.0)
                assert math.isclose(summary["t6_sec"], 30.0)
                assert math.isclose(summary["avg_fps"], 29.8)

                csv_all = await client.get("/api/study/export.csv")
                assert csv_all.status_code == 200
                text_all = csv_all.body.decode("utf-8")
                assert text_all.startswith("\ufeffsession_id,participant_id")
                for col in (
                    "consent_confirmed",
                    "core_duration_sec",
                    "failed_tasks",
                    "fatigue_score",
                    "false_trigger_count",
                    "false_triggers_per_min",
                    "avg_gesture_latency_ms",
                    "avg_voice_stt_ms",
                    "voice_success_rate_pct",
                    "t6_sec",
                    "sus_q1",
                    "sus_q10",
                    "observed_error_details",
                ):
                    assert col in text_all, f"Missing CSV column: {col}"
                assert "P01,gesture_calibrated,1," in text_all
                assert "100.0" in text_all

                csv_one = await client.get(f"/api/study/sessions/{study_id}/export.csv")
                assert csv_one.status_code == 200
                text_one = csv_one.body.decode("utf-8")
                assert "TỔNG HỢP PHIÊN ĐÁNH GIÁ" in text_one
                assert "CHI TIẾT PHIẾU TRẢ LỜI SUS (10 CÂU)" in text_one
                assert "Q1," in text_one and "Q10," in text_one
                assert "CHI TIẾT LỖI QUAN SÁT" in text_one
                assert "event_id,session_id,participant_id" in text_one
                assert "T6_midas_touch" in text_one

                assert (await client.delete(f"/api/study/sessions/{study_id}")).status_code == 200
                assert (await client.get("/api/study/sessions")).json()["sessions"] == []

    asyncio.run(scenario())


def test_guest_initial_and_live_handedness_api():
    async def scenario():
        with tempfile.TemporaryDirectory() as tmp:
            db = Database(Path(tmp) / "guest_hand.db")
            service = make_service()
            app = create_app(service, db=db)
            async with _ASGISession(app) as client:
                started = await client.post(
                    "/api/camera/start",
                    {"client_id": str(uuid4()), "camera_index": 0, "handedness": "left"},
                )
                assert started.status_code == 200
                session = started.json()["session_id"]
                await _wait_state(client, session, "running")
                assert service.runtime.active_preferences["handedness"] == "left"

                switched = await client.post(
                    f"/api/camera/{session}/handedness",
                    {"handedness": "right"},
                )
                assert switched.status_code == 200
                assert switched.json()["preferences"]["handedness"] == "right"
                assert service.runtime.active_preferences["handedness"] == "right"

                invalid = await client.post(
                    f"/api/camera/{session}/handedness",
                    {"handedness": "both"},
                )
                assert invalid.status_code in (400, 422)
                assert (await client.post(f"/api/camera/{session}/stop")).status_code == 200

    asyncio.run(scenario())


def test_dominant_hand_survives_fast_scroll_blur_handedness_flip():
    """Khi tay thuận đang lướt nhanh bị nhòe khung hình và đổi nhãn nhầm sang tay còn lại, vẫn bám tay chính."""
    rt = CameraRuntime()
    rt.apply_preferences({"handedness": "right"})
    frame = np.zeros((480, 640, 3), dtype=np.uint8)

    def two_finger(y: float, label: str, score: float = 0.99):
        xw, yw, palm_len = 0.5, y, 0.15
        mcp_y = yw - palm_len
        coords = np.zeros((21, 3), dtype=np.float32)
        coords[0] = [xw, yw, 0.0]
        coords[5] = [xw - 0.03, mcp_y, 0.0]
        coords[6] = [xw - 0.03, mcp_y - palm_len * 0.4, 0.0]
        coords[8] = [xw - 0.03, mcp_y - palm_len * 0.9, 0.0]
        coords[9] = [xw, mcp_y, 0.0]
        coords[10] = [xw, mcp_y - palm_len * 0.4, 0.0]
        coords[12] = [xw, mcp_y - palm_len * 1.0, 0.0]
        coords[13] = [xw + 0.03, mcp_y, 0.0]
        coords[14] = [xw + 0.03, mcp_y - palm_len * 0.4, 0.0]
        coords[16] = [xw + 0.03, mcp_y + 0.02, 0.0]
        coords[17] = [xw + 0.06, mcp_y, 0.0]
        coords[18] = [xw + 0.06, mcp_y - palm_len * 0.3, 0.0]
        coords[20] = [xw + 0.06, mcp_y + 0.02, 0.0]
        return [{
            "index": 0,
            "handedness": label,
            "handedness_score": score,
            "landmarks": [dict(zip(("x", "y", "z"), map(float, p))) for p in coords],
        }]

    # Tay nghịch xuất hiện khi chưa theo dõi tay chính -> bị bỏ qua hoàn toàn
    assert rt._process_input(two_finger(0.65, "Left", 0.99), 0.00, frame) is None

    # Bắt đầu cuộn bằng tay phải hợp lệ
    for i, y in enumerate([0.76, 0.72, 0.68]):
        sel = rt._process_input(two_finger(y, "Right", 0.98), 0.10 + i * 0.03, frame)
        assert sel is not None
    assert rt.touchpad_state.value == "SCROLLING"

    # Frame kế tiếp bị nhòe khiến detector đoán nhầm sang "Left" (score thấp hoặc đang cuộn nhanh)
    sel_blur = rt._process_input(two_finger(0.63, "Left", 0.65), 0.19, frame)
    assert sel_blur is not None
    assert rt.touchpad_state.value == "SCROLLING"
    assert len(rt._last_visible_hands) == 1
    assert rt._last_visible_hands[0]["handedness"] == "Right"


def main():
    tests = [
        test_preferences_api_guest_user_validation_and_csrf,
        test_preferences_apply_to_camera_runtime_and_hot_reload,
        test_camera_runtime_filters_preferred_handedness,
        test_slow_driver_close_stops_without_false_error,
        test_notes_api_crud_validation_csrf_and_user_isolation,
        test_document_library_upload_download_progress_delete_and_isolation,
        test_cache_headers_and_calibration_preserves_custom_pinch_preference,
        test_extended_preferences_presets_calibration_sync_and_guest_session,
        test_summaries_api_crud_validation_and_user_isolation,
        test_study_telemetry_api_and_csv_exports,
        test_guest_initial_and_live_handedness_api,
        test_dominant_hand_survives_fast_scroll_blur_handedness_flip,
    ]
    for test_fn in tests:
        test_fn()
        print(f"PASS: {test_fn.__name__}")
    print(f"OK: {len(tests)}/{len(tests)} Module 3 & 4 tests passed.")


if __name__ == "__main__":
    main()
