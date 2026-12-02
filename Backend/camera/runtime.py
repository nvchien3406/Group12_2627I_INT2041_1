from __future__ import annotations
import logging
import threading
import time
import cv2
import numpy as np
from .source import CameraConfig, CameraSource
from AI.filters.one_euro import OneEuroFilter3D
from AI.hand_tracker import PrimaryHandTracker
from AI.note_engine import NoteEngine
from AI.gestures.fsm import GestureAction, GestureFSM
from AI.hand_detector import HandDetector, draw_hands
from AI.touchpad import VirtualTouchpadPipeline, TouchpadState


log = logging.getLogger(__name__)


class CameraRuntime:
    """Một thread đọc camera, một thread suy luận AI; tích hợp Virtual Touchpad & Gesture Navigation."""

    def __init__(self, source_factory=CameraSource, detector_factory=HandDetector):
        self.source_factory = source_factory
        self.detector_factory = detector_factory
        self.condition = threading.Condition()
        self.stop_event = threading.Event()
        self.worker = None
        self.capture_worker = None
        self.state = "stopped"
        self.error = None
        self.raw = None
        self.capture_error = None
        self.sequence = 0
        self.jpeg = None
        self.hands = []
        self.processing_ms = 0.0
        self.fps = 0.0
        self.dropped_frames = 0
        self.frame_id = 0

        # Bộ lọc thích ứng One-Euro và Máy trạng thái nhận diện cử chỉ chuyển slide
        self.swipe_filter = OneEuroFilter3D()
        self.hand_tracker = PrimaryHandTracker()
        self.note_engine = NoteEngine()
        self.note_sequence = 0
        self.interaction_mode = "read"
        self.control_context = ""
        self.control_revision = 0
        self._worker_revision = -1
        self.gesture_fsm = GestureFSM()
        self.last_gesture = None
        self.last_gesture_time = 0.0
        self.gesture_sequence = 0
        self.gesture_listeners = []

        # Tích hợp Virtual Touchpad: Khung neo cổ tay, cử chỉ 2 ngón & cuộn mượt
        self.touchpad = VirtualTouchpadPipeline(enable_scrolling=False)
        self.touchpad_fsm = self.touchpad.fsm
        self.touchpad_physics = self.touchpad.physics
        self.touchpad_scroller = self.touchpad.scroller
        self.touchpad_hud = self.touchpad.hud
        self.scroll_sequence = 0
        self.touchpad_state = TouchpadState.IDLE
        self.last_scroll_delta = 0.0

    def is_alive(self):
        return any(t is not None and t.is_alive() for t in (self.worker, self.capture_worker))

    def add_gesture_listener(self, callback):
        with self.condition:
            if callback not in self.gesture_listeners:
                self.gesture_listeners.append(callback)

    def remove_gesture_listener(self, callback):
        with self.condition:
            if callback in self.gesture_listeners:
                self.gesture_listeners.remove(callback)

    def _dispatch_event(self, event: dict):
        with self.condition:
            listeners = list(self.gesture_listeners)
        for listener in listeners:
            try:
                listener(event)
            except Exception as exc:
                log.debug("Lỗi khi gọi listener: %s", exc)

    def _dispatch_gesture_event(self, gesture: str, timestamp: float, sequence: int):
        self._dispatch_event({
            "type": "GESTURE",
            "gesture": gesture,
            "timestamp": timestamp,
            "sequence": sequence,
        })

    def start(self, config: CameraConfig):
        if self.is_alive():
            raise RuntimeError("Camera trước chưa dừng xong.")
        with self.condition:
            self.stop_event.clear()
            self.raw = self.jpeg = self.capture_error = self.error = None
            self.hands = []
            self.state = "starting"
            self.sequence = self.dropped_frames = self.frame_id = 0
            self.processing_ms = self.fps = 0.0
            self.gesture_fsm.reset()
            self.swipe_filter.reset()
            self.hand_tracker.reset()
            self.note_engine.reset()
            self.note_sequence = 0
            self.interaction_mode = "read"
            self.control_context = ""
            self.control_revision = 0
            self._worker_revision = -1
            self.scroll_sequence = 0
            self.last_gesture = None
            self.last_gesture_time = 0.0
            self.gesture_sequence = 0
            self.touchpad_fsm.reset()
            self.touchpad_physics.reset()
            self.touchpad_scroller.reset()
            self.touchpad_state = TouchpadState.IDLE
            self.last_scroll_delta = 0.0
        self.worker = threading.Thread(target=self._run, args=(config,), daemon=True, name="hand-inference")
        self.worker.start()

    def request_stop(self):
        self.stop_event.set()
        with self.condition:
            if self.state in ("starting", "running"):
                self.state = "stopping"
            self.condition.notify_all()

    def stop(self, timeout=10.0):
        # MediaPipe native có thể mất khoảng 5 giây để đóng graph.
        # Camera được release trước; chờ model đóng xong rồi mới cho mở phiên mới.
        self.request_stop()
        deadline = time.monotonic() + timeout
        for thread in (self.worker, self.capture_worker):
            if thread and thread is not threading.current_thread():
                thread.join(max(0.0, deadline - time.monotonic()))
        return not self.is_alive()

    def snapshot(self):
        with self.condition:
            return {
                "state": self.state,
                "interaction_mode": self.interaction_mode,
                "control_context": self.control_context,
                "control_revision": self.control_revision,
                "error": self.error,
                "frame_id": self.frame_id,
                "hand_count": len(self.hands),
                "hands": self.hands,
                "processing_ms": round(self.processing_ms, 1),
                "fps": round(self.fps, 1),
                "dropped_frames": self.dropped_frames,
                "last_gesture": self.last_gesture,
                "gesture_sequence": self.gesture_sequence,
                "gesture_state": self.gesture_fsm.state.value,
                "touchpad_state": self.touchpad_state.value,
                "last_scroll_delta": round(self.last_scroll_delta, 2),
            }

    def wait_frame(self, after_sequence: int, timeout=1.0):
        with self.condition:
            self.condition.wait_for(
                lambda: self.sequence > after_sequence or self.state in ("stopped", "error", "stopping"), timeout
            )
            return self.sequence, self.jpeg, self.state

    def set_interaction(self, mode, context, revision):
        if mode not in ("read", "note"):
            raise ValueError("Unknown interaction mode")
        with self.condition:
            if revision > self.control_revision:
                self.interaction_mode = mode
                self.control_context = context
                self.control_revision = revision
                self.last_gesture = None
                self.last_gesture_time = 0.0
        return self.snapshot()

    def _process_input(self, raw_hands, timestamp_sec, frame):
        with self.condition:
            mode, context, revision = self.interaction_mode, self.control_context, self.control_revision
        if revision != self._worker_revision:
            self.touchpad.reset()
            self.gesture_fsm.reset()
            self.swipe_filter.reset()
            self.note_engine.reset()
            self.hand_tracker.reset()
            self.touchpad_state = TouchpadState.IDLE
            self.last_scroll_delta = 0.0
            self._worker_revision = revision
        primary, changed = self.hand_tracker.select(raw_hands, timestamp_sec)
        if changed:
            self.touchpad.reset()
            self.gesture_fsm.reset()
            self.swipe_filter.reset()
            self.note_engine.reset()

        def emit(event):
            with self.condition:
                if revision != self.control_revision or self.stop_event.is_set():
                    return
            self._dispatch_event({**event, "mode": mode, "context": context})

        if mode == "note":
            sample = self.note_engine.update(primary, timestamp_sec, frame.shape[1] / frame.shape[0])
            self.note_sequence += 1
            emit({"type": "NOTE", **sample, "sequence": self.note_sequence, "timestamp": timestamp_sec})
            return primary

        previous_state, previous_delta = self.touchpad_state, self.last_scroll_delta
        _, self.touchpad_state, scroll_delta = self.touchpad.process_frame(
            frame, primary, timestamp_sec, render_hud=False)
        self.last_scroll_delta = scroll_delta
        current_action = GestureAction.NONE
        if self.touchpad_state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING):
            self.gesture_fsm.reset()
            self.swipe_filter.reset()
        elif primary is not None:
            current_action = self.gesture_fsm.update(self.swipe_filter.filter(primary, timestamp_sec), timestamp_sec)
        else:
            self.gesture_fsm.update(None, timestamp_sec)
        if scroll_delta or previous_delta or self.touchpad_state != previous_state:
            self.scroll_sequence += 1
            emit({"type": "SCROLL", "scroll_delta": float(scroll_delta), "state": self.touchpad_state.value,
                  "timestamp": timestamp_sec, "sequence": self.scroll_sequence})
        if current_action != GestureAction.NONE:
            with self.condition:
                if revision != self.control_revision:
                    return primary
                self.gesture_sequence += 1
                self.last_gesture = current_action.value
                self.last_gesture_time = timestamp_sec
            emit({"type": "GESTURE", "gesture": current_action.value,
                  "timestamp": timestamp_sec, "sequence": self.gesture_sequence})
        return primary

    def _capture(self, config, epoch):
        source = self.source_factory(config)
        try:
            if self.stop_event.is_set():
                return
            source.open()
            frame_id = 0
            while not self.stop_event.is_set():
                frame = source.read()
                captured_ms = int((time.perf_counter() - epoch) * 1000)
                frame_id += 1
                with self.condition:
                    if self.raw is not None:
                        self.dropped_frames += 1
                    self.raw = (frame_id, captured_ms, frame)
                    self.condition.notify_all()
        except Exception as exc:
            if not self.stop_event.is_set():
                with self.condition:
                    self.capture_error = str(exc)
                    self.condition.notify_all()
        finally:
            source.close()

    def _run(self, config):
        detector = None
        try:
            detector = self.detector_factory(config.num_hands)
            if self.stop_event.is_set():
                return
            epoch = time.perf_counter()
            self.capture_worker = threading.Thread(
                target=self._capture, args=(config, epoch), daemon=True, name="camera-capture"
            )
            self.capture_worker.start()
            last_frame_at = epoch
            last_done = None
            while not self.stop_event.is_set():
                with self.condition:
                    self.condition.wait_for(
                        lambda: self.raw is not None or self.capture_error or self.stop_event.is_set(), 0.5
                    )
                    if self.stop_event.is_set():
                        break
                    if self.capture_error:
                        raise RuntimeError(self.capture_error)
                    raw, self.raw = self.raw, None
                if raw is None:
                    if time.perf_counter() - last_frame_at > 10:
                        raise RuntimeError("Camera không trả frame trong 10 giây. Thử đổi camera hoặc driver.")
                    continue
                last_frame_at = time.perf_counter()
                frame_id, timestamp_ms, frame = raw
                if frame.ndim != 3 or frame.shape[2] != 3:
                    raise ValueError("Camera phải trả ảnh BGR ba kênh.")
                started = time.perf_counter()
                height, width = frame.shape[:2]
                if width > config.width or height > config.height:
                    scale = min(config.width / width, config.height / height)
                    frame = cv2.resize(frame, (max(1, round(width * scale)), max(1, round(height * scale))))
                frame = cv2.flip(frame, 1)  # Soi gương đúng một lần.

                # 1. Nhận diện MediaPipe
                raw_hands = detector.detect(frame, timestamp_ms)
                timestamp_sec = timestamp_ms / 1000.0

                primary_landmarks = self._process_input(raw_hands, timestamp_sec, frame)

                # 4. Vẽ khung xương MediaPipe và HUD Virtual Touchpad lên frame xem trước
                annotated = draw_hands(frame, raw_hands)
                box = self.touchpad.geometry.compute_box(primary_landmarks) if primary_landmarks is not None and self.interaction_mode == "read" else None
                contact_point = self.touchpad.geometry.get_touch_contact_point(primary_landmarks) if primary_landmarks is not None else None
                annotated = self.touchpad_hud.draw_hud(
                    frame=annotated,
                    box=box,
                    state=self.touchpad_state,
                    contact_point=contact_point,
                    scroll_velocity=self.last_scroll_delta,
                    is_inertia=self.touchpad_physics.is_in_inertia,
                    fps=self.fps,
                )

                ok, encoded = cv2.imencode(".jpg", annotated, [cv2.IMWRITE_JPEG_QUALITY, 80])
                if not ok:
                    raise RuntimeError("Không tạo được ảnh xem trước.")
                done = time.perf_counter()
                with self.condition:
                    if self.stop_event.is_set():
                        break
                    self.frame_id, self.hands = frame_id, raw_hands
                    self.processing_ms = (done - started) * 1000
                    if last_done is not None:
                        instant = 1 / max(done - last_done, 0.0001)
                        self.fps = instant if not self.fps else 0.8 * self.fps + 0.2 * instant
                    last_done = done
                    self.jpeg = encoded.tobytes()
                    self.sequence += 1
                    self.state = "running"
                    self.condition.notify_all()
        except Exception as exc:
            log.exception("Camera/MediaPipe failed")
            with self.condition:
                self.error = str(exc)
        finally:
            self.stop_event.set()
            if self.capture_worker:
                self.capture_worker.join(timeout=2)
            if detector is not None:
                try:
                    detector.close()
                except Exception as exc:
                    log.exception("Could not close MediaPipe")
                    with self.condition:
                        self.error = f"Không đóng được MediaPipe: {exc}"
            with self.condition:
                if self.capture_worker and self.capture_worker.is_alive():
                    self.error = "Driver camera chưa dừng. Đóng server rồi chạy lại run.bat."
                self.state = "error" if self.error else "stopped"
                self.raw = None
                self.jpeg = None
                self.hands = []
                self.gesture_fsm.reset()
                self.touchpad_fsm.reset()
                self.touchpad_physics.reset()
                self.touchpad_scroller.reset()
                self.swipe_filter.reset()
                self.hand_tracker.reset()
                self.note_engine.reset()
                self.condition.notify_all()
