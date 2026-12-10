import asyncio
import time
from uuid import uuid4
from fastapi import HTTPException
from .camera.source import CameraConfig
from .camera.runtime import CameraRuntime
from .database import DEFAULT_PREFERENCES


class CameraService:
    def __init__(self, runtime=None, lease_seconds=15):
        self.runtime = runtime or CameraRuntime()
        self.lock = asyncio.Lock()
        self.session_id = None
        self.owner = None
        self.owner_user_id = None
        self.last_heartbeat = 0.0
        self.lease_seconds = lease_seconds

    def check(self, session_id):
        if session_id != self.session_id:
            raise HTTPException(404, "Phiên camera đã kết thúc hoặc không tồn tại.")

    async def start(self, client_id, camera_index, preferences=None, user_id=None, handedness=None):
        effective_prefs = dict(preferences) if preferences is not None else dict(DEFAULT_PREFERENCES)
        if handedness in ("right", "left", "auto"):
            effective_prefs["handedness"] = handedness
        async with self.lock:
            cal_profile = preferences.get("calibration_profile") if isinstance(preferences, dict) else None
            if self.runtime.is_alive():
                if self.owner == client_id and self.runtime.snapshot()["state"] in ("starting", "running"):
                    self.last_heartbeat = time.monotonic()
                    self.owner_user_id = user_id
                    self.runtime.apply_preferences(effective_prefs)
                    if isinstance(cal_profile, dict):
                        self.runtime.apply_calibration_profile(cal_profile)
                    return self.status(self.session_id)
                raise HTTPException(409, "Camera đang được một tab sử dụng hoặc đang dừng. Hãy tắt camera ở tab đó trước.")
            self.session_id = str(uuid4())
            self.owner = client_id
            self.owner_user_id = user_id
            self.last_heartbeat = time.monotonic()
            self.runtime.start(CameraConfig(device_index=camera_index), preferences=effective_prefs)
            if isinstance(cal_profile, dict):
                self.runtime.apply_calibration_profile(cal_profile)
            return self.status(self.session_id)

    async def set_handedness(self, session_id: str, handedness: str):
        async with self.lock:
            self.check(session_id)
            if self.runtime.snapshot()["state"] not in ("starting", "running"):
                raise HTTPException(409, "Camera is not running.")
            merged = {**self.runtime.active_preferences, "handedness": handedness}
            self.runtime.apply_preferences(merged)
            return self.status(session_id)

    async def apply_preferences_for_user(self, user_id: int, preferences: dict) -> bool:
        """Cập nhật nóng cấu hình cử chỉ nếu phiên camera hiện tại thuộc về user_id."""
        async with self.lock:
            if self.owner_user_id == user_id and self.runtime.is_alive():
                self.runtime.apply_preferences(preferences)
                return True
            return False

    async def apply_calibration_for_user(self, user_id: int, profile: dict | None, *, clear: bool = False) -> bool:
        """Cập nhật nóng hoặc đặt lại hồ sơ hiệu chuẩn tay cho phiên camera thuộc về user_id."""
        async with self.lock:
            if self.owner_user_id == user_id and self.runtime.is_alive():
                if clear or profile is None:
                    self.runtime.reset_calibration()
                else:
                    self.runtime.apply_calibration_profile(profile)
                return True
            return False

    async def apply_session_preferences(self, session_id: str, preferences: dict):
        """Áp dụng cấu hình cử chỉ theo phiên camera (hỗ trợ cả Khách dùng thử)."""
        async with self.lock:
            self.check(session_id)
            if self.runtime.snapshot()["state"] not in ("starting", "running"):
                raise HTTPException(409, "Camera is not running.")
            self.runtime.apply_preferences(preferences)
            return self.status(session_id)

    async def reset_preferences_for_user(self, user_id: int) -> bool:
        """Đưa cấu hình runtime và hiệu chuẩn về mặc định khi chủ phiên đăng xuất."""
        async with self.lock:
            if self.owner_user_id == user_id:
                self.owner_user_id = None
                self.runtime.reset_calibration()
                self.runtime.apply_preferences(None)
                return True
            return False

    def status(self, session_id):
        self.check(session_id)
        return {"session_id": self.session_id, **self.runtime.snapshot()}

    def heartbeat(self, session_id):
        self.check(session_id)
        self.last_heartbeat = time.monotonic()
        return {"ok": True}

    async def stop(self, session_id):
        async with self.lock:
            self.check(session_id)
            done = await asyncio.to_thread(self.runtime.stop)
            if not done:
                raise HTTPException(409, "Camera chưa dừng xong. Nếu driver bị treo, đóng server rồi chạy lại.")
            self.owner_user_id = None
            return self.status(session_id)

    async def set_interaction(self, session_id, mode, context, revision):
        async with self.lock:
            self.check(session_id)
            if self.runtime.snapshot()["state"] not in ("starting", "running"):
                raise HTTPException(409, "Camera is not running.")
            self.runtime.set_interaction(mode, context, revision)
            return self.status(session_id)

    async def set_locked(self, session_id, locked: bool):
        async with self.lock:
            self.check(session_id)
            if self.runtime.snapshot()["state"] not in ("starting", "running"):
                raise HTTPException(409, "Camera is not running.")
            self.runtime.set_locked(locked)
            return self.status(session_id)

    async def start_calibration(self, session_id):
        async with self.lock:
            self.check(session_id)
            if self.runtime.snapshot()["state"] not in ("starting", "running"):
                raise HTTPException(409, "Camera is not running.")
            self.runtime.start_calibration()
            return self.status(session_id)

    async def cancel_calibration(self, session_id):
        async with self.lock:
            self.check(session_id)
            self.runtime.cancel_calibration()
            return self.status(session_id)

    async def apply_calibration_profile(self, session_id, profile: dict):
        async with self.lock:
            self.check(session_id)
            self.runtime.apply_calibration_profile(profile)
            return self.status(session_id)

    async def reset_calibration(self, session_id):
        async with self.lock:
            self.check(session_id)
            self.runtime.reset_calibration()
            return self.status(session_id)

    def get_calibration(self, session_id):
        self.check(session_id)
        snap = self.runtime.snapshot()
        return {"session_id": self.session_id, **snap["calibration"]}

    def subscribe_gestures(self, loop: asyncio.AbstractEventLoop) -> tuple[asyncio.Queue, callable]:
        queue = asyncio.Queue(maxsize=4)
        subscribed_session = self.session_id
        active = True

        def deliver(event, created_at):
            if not active or self.session_id != subscribed_session or time.monotonic() - created_at > 0.15:
                return
            if queue.full():
                queue.get_nowait()  # Prefer current input over replaying an old backlog.
            queue.put_nowait((event, created_at))

        def listener(event):
            loop.call_soon_threadsafe(deliver, event, time.monotonic())

        self.runtime.add_gesture_listener(listener)

        def unsubscribe():
            nonlocal active
            active = False
            self.runtime.remove_gesture_listener(listener)

        return queue, unsubscribe

    async def watchdog(self):
        while True:
            await asyncio.sleep(1)
            async with self.lock:
                if self.runtime.is_alive() and time.monotonic() - self.last_heartbeat > self.lease_seconds:
                    await asyncio.to_thread(self.runtime.stop)
                    self.owner_user_id = None

    async def close(self):
        await asyncio.to_thread(self.runtime.stop)
        self.owner_user_id = None
