from __future__ import annotations
import ctypes
import importlib.util
import logging
import os
import threading
import time
try:
    import cv2
except ImportError:
    cv2 = None
import numpy as np
from .source import CameraConfig, CameraSource
from ..database import DEFAULT_PREFERENCES
from AI.calibration import AdaptiveGainController, CalibrationSession, HandCalibrationProfile
from AI.filters.one_euro import OneEuroFilter3D
from AI.hand_tracker import PrimaryHandTracker
from AI.note_engine import NoteEngine
from AI.gestures.fsm import GestureAction, GestureFSM
from AI.gestures.meta_fsm import MetaControlFSM
from AI.hand_detector import HandDetector, draw_hands
from AI.touchpad import VirtualTouchpadPipeline, TouchpadState


log = logging.getLogger(__name__)


_RUNTIME_PREF_KEYS = ("handedness", "scroll_gain", "scroll_deadzone", "swipe_min_dx", "pinch_on", "preset")
_WINDOWS_CPU_CONFIGURED = False


def configure_windows_realtime_cpu() -> dict:
    """Tối ưu lập lịch CPU trên Windows cho suy luận AI thời gian thực (tắt EcoQoS & ghim P-cores trên CPU Hybrid).

    Trên CPU Intel Gen 12/13/14 Hybrid (P-cores + E-cores), Windows 11 thường đẩy cửa sổ terminal nền
    sang nhân E-core chậm (EcoQoS) và khiến XNNPACK bị kẹt đồng bộ ở nhân chậm (tụt 2.5-3x FPS).
    Hàm này tự động phát hiện EfficiencyClass: chỉ ghim P-cores khi máy thực sự là CPU Hybrid,
    hoàn toàn an toàn (no-op) trên CPU đồng nhất hoặc Linux/macOS.
    """
    global _WINDOWS_CPU_CONFIGURED
    info = {"applied": False, "eco_disabled": False, "pcore_mask": None}
    if os.name != "nt" or os.environ.get("HMI_DISABLE_PCORE_PIN") == "1":
        return info
    if _WINDOWS_CPU_CONFIGURED:
        info["applied"] = True
        return info
    try:
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k32.GetCurrentProcess.restype = ctypes.c_void_p
        proc = k32.GetCurrentProcess()

        # 1. Tắt Windows 11 EcoQoS (ngăn đẩy server nền sang nhân tiết kiệm điện khi mở trình duyệt)
        class _ProcessPowerThrottling(ctypes.Structure):
            _fields_ = [
                ("Version", ctypes.c_ulong),
                ("ControlMask", ctypes.c_ulong),
                ("StateMask", ctypes.c_ulong),
            ]

        ppt = _ProcessPowerThrottling(1, 1, 0)
        k32.SetProcessInformation.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_ulong]
        k32.SetProcessInformation.restype = ctypes.c_int
        info["eco_disabled"] = bool(k32.SetProcessInformation(proc, 4, ctypes.byref(ppt), ctypes.sizeof(ppt)))

        # Nâng nhẹ ưu tiên tiến trình lên ABOVE_NORMAL (0x8000) để giữ nhịp camera ổn định
        k32.SetPriorityClass.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
        k32.SetPriorityClass.restype = ctypes.c_int
        k32.SetPriorityClass(proc, 0x00008000)

        # 2. Tự động đọc bảng EfficiencyClass để phát hiện CPU Hybrid (P-cores > E-cores)
        RelationProcessorCore = 0
        buf_len = ctypes.c_ulong(0)
        k32.GetLogicalProcessorInformationEx(RelationProcessorCore, None, ctypes.byref(buf_len))
        if buf_len.value > 0:
            buf = (ctypes.c_byte * buf_len.value)()
            if k32.GetLogicalProcessorInformationEx(RelationProcessorCore, buf, ctypes.byref(buf_len)):
                raw = bytes(buf)
                offset = 0
                cores: list[tuple[int, int]] = []
                ptr_size = ctypes.sizeof(ctypes.c_void_p)
                while offset + 32 <= len(raw):
                    rel = int.from_bytes(raw[offset:offset + 4], "little")
                    size = int.from_bytes(raw[offset + 4:offset + 8], "little")
                    if size <= 0:
                        break
                    if rel == RelationProcessorCore and offset + 32 + ptr_size <= len(raw):
                        eff_class = raw[offset + 9]
                        group_count = int.from_bytes(raw[offset + 30:offset + 32], "little")
                        if group_count >= 1:
                            mask = int.from_bytes(raw[offset + 32:offset + 32 + ptr_size], "little")
                            cores.append((eff_class, mask))
                    offset += size
                if cores:
                    effs = [c[0] for c in cores]
                    max_eff, min_eff = max(effs), min(effs)
                    if max_eff > min_eff:
                        pmask = 0
                        for e, m in cores:
                            if e == max_eff:
                                pmask |= m
                        if pmask > 0:
                            k32.SetProcessAffinityMask.argtypes = [ctypes.c_void_p, ctypes.c_size_t]
                            k32.SetProcessAffinityMask.restype = ctypes.c_int
                            if k32.SetProcessAffinityMask(proc, pmask):
                                info["pcore_mask"] = hex(pmask)
        _WINDOWS_CPU_CONFIGURED = True
        info["applied"] = True
        log.info("Windows realtime CPU config: %s", info)
    except Exception as exc:
        log.debug("Không thể áp dụng tối ưu P-core Windows: %s", exc)
    return info


def is_local_camera_available() -> bool:
    """Kiểm tra máy chủ có OpenCV + MediaPipe local và không chạy ở chế độ Cloud thuần."""
    if os.environ.get("HMI_DEPLOYMENT_MODE", "").strip().lower() == "cloud":
        return False
    return cv2 is not None and importlib.util.find_spec("mediapipe") is not None


class CameraRuntime:
    """Một thread đọc camera, một thread suy luận AI; tích hợp Virtual Touchpad, Meta-FSM, Highlight & Calibration."""

    def __init__(self, source_factory=CameraSource, detector_factory=HandDetector):
        self.source_factory = source_factory
        self.detector_factory = detector_factory
        self.condition = threading.Condition()
        self.stop_event = threading.Event()
        self.worker = None
        self.capture_worker = None
        self.preview_worker = None
        self._preview_cond = threading.Condition()
        self._preview_job = None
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

        # Bộ lọc, theo dõi tay chính, ghi chú và Meta-FSM điều khiển chế độ/khóa
        self.swipe_filter = OneEuroFilter3D()
        self.hand_tracker = PrimaryHandTracker()
        self.note_engine = NoteEngine()
        self.note_sequence = 0
        self.interaction_mode = "read"
        self.control_context = ""
        self.control_revision = 0
        self._worker_revision = -1

        self.meta_fsm = MetaControlFSM()
        self.locked = False
        self.meta_sequence = 0
        self.last_note_sample = None
        self.last_meta_update = None
        self._last_dwell_emit = 0.0
        self._was_dwelling = False

        # Hiệu chỉnh 5 giây và tự thích ứng gain
        self.calibration = CalibrationSession()
        self.calibration_profile = HandCalibrationProfile()
        self.adaptive_gain = AdaptiveGainController(self.calibration_profile)
        self.calibration_sequence = 0
        self._last_calibration_emit = 0.0
        self._last_calibration_step = 0

        self.gesture_fsm = GestureFSM()
        self.last_gesture = None
        self.last_gesture_time = 0.0
        self.gesture_sequence = 0
        self.gesture_listeners = []

        # Virtual Touchpad
        self.touchpad = VirtualTouchpadPipeline(enable_scrolling=False)
        self.touchpad_fsm = self.touchpad.fsm
        self.touchpad_physics = self.touchpad.physics
        self.touchpad_scroller = self.touchpad.scroller
        self.touchpad_hud = self.touchpad.hud
        self.scroll_sequence = 0
        self.touchpad_state = TouchpadState.IDLE
        self.last_scroll_delta = 0.0
        self.active_preferences = {k: DEFAULT_PREFERENCES[k] for k in _RUNTIME_PREF_KEYS}
        self._hand_pref_dirty = False
        self._has_custom_pinch_pref = False
        self._primary_was_present = False
        self._last_scroll_active_at = -10.0
        self._last_visible_hands = []
        self._external_last_ts = None

    def is_alive(self):
        return any(t is not None and t.is_alive() for t in (self.worker, self.capture_worker, self.preview_worker))

    def apply_preferences(self, prefs: dict | None = None) -> dict:
        """Áp dụng cấu hình cử chỉ cá nhân hóa vào các engine nhận diện (an toàn khi đang chạy)."""
        merged = {k: DEFAULT_PREFERENCES[k] for k in _RUNTIME_PREF_KEYS}
        if prefs:
            for key in _RUNTIME_PREF_KEYS:
                if key in prefs and prefs[key] is not None:
                    merged[key] = prefs[key]

        handedness = str(merged["handedness"]).strip().lower()
        if handedness not in ("auto", "left", "right"):
            handedness = DEFAULT_PREFERENCES["handedness"]
        merged["handedness"] = handedness
        merged["scroll_gain"] = float(merged["scroll_gain"])
        merged["scroll_deadzone"] = float(merged["scroll_deadzone"])
        merged["swipe_min_dx"] = float(merged["swipe_min_dx"])
        merged["pinch_on"] = float(merged["pinch_on"])
        merged["preset"] = str(merged.get("preset") or DEFAULT_PREFERENCES["preset"]).strip().lower()

        with self.condition:
            prev_handedness = self.active_preferences["handedness"]
            self.active_preferences = merged
            self._has_custom_pinch_pref = bool(
                prefs is not None and abs(merged["pinch_on"] - DEFAULT_PREFERENCES["pinch_on"]) > 1e-6
            )
            self.touchpad_physics.gain = merged["scroll_gain"]
            self.touchpad_physics.deadzone = merged["scroll_deadzone"]
            self.gesture_fsm.min_dx_norm = merged["swipe_min_dx"]
            self.note_engine.pinch_on = merged["pinch_on"]
            self.note_engine.pinch_off = round(merged["pinch_on"] + 0.17, 4)

            if prev_handedness != handedness:
                if self.is_alive():
                    self._hand_pref_dirty = True
                else:
                    self.hand_tracker.reset()

            return dict(self.active_preferences)

    def add_gesture_listener(self, callback):
        with self.condition:
            if callback not in self.gesture_listeners:
                self.gesture_listeners.append(callback)

    def remove_gesture_listener(self, callback):
        with self.condition:
            if callback in self.gesture_listeners:
                self.gesture_listeners.remove(callback)

    def _dispatch_event(self, event: dict):
        payload = event if "emitted_at_ms" in event else {**event, "emitted_at_ms": round(time.time() * 1000.0, 2)}
        with self.condition:
            listeners = list(self.gesture_listeners)
        for listener in listeners:
            try:
                listener(payload)
            except Exception as exc:
                log.debug("Lỗi khi gọi listener: %s", exc)

    def _dispatch_gesture_event(self, gesture: str, timestamp: float, sequence: int):
        self._dispatch_event({
            "type": "GESTURE",
            "gesture": gesture,
            "timestamp": timestamp,
            "sequence": sequence,
        })

    def _apply_profile_unlocked(self, profile: HandCalibrationProfile):
        clamped = profile.clamped()
        self.calibration_profile = clamped
        self.adaptive_gain.sync_profile(clamped)
        self.touchpad_fsm.apply_calibration(
            extension_ratio_enter=clamped.extension_ratio_enter,
            extension_ratio_maintain=clamped.extension_ratio_maintain,
            curl_ratio=clamped.curl_ratio,
        )
        self.touchpad_physics.apply_calibration(
            reference_palm_height=clamped.reference_palm_height,
            gain_multiplier=clamped.gain_multiplier,
        )
        self.note_engine.apply_calibration(
            pinch_on=clamped.pinch_on,
            pinch_off=clamped.pinch_off,
        )

    def apply_calibration_profile(self, profile_dict: dict | None) -> dict:
        with self.condition:
            base = self.calibration_profile.to_dict()
            if profile_dict:
                base.update(profile_dict)
            profile = HandCalibrationProfile.from_dict(base)
            self._apply_profile_unlocked(profile)
            if self._has_custom_pinch_pref and (not profile_dict or "pinch_on" not in profile_dict):
                self.note_engine.pinch_on = self.active_preferences["pinch_on"]
                self.note_engine.pinch_off = round(self.active_preferences["pinch_on"] + 0.17, 4)
            return self.calibration_profile.to_dict()

    def start_calibration(self) -> dict:
        with self.condition:
            status = self.calibration.start(self.calibration_profile)
            self._last_calibration_emit = 0.0
            self._last_calibration_step = status["step_index"]
            self.touchpad.reset()
            self.gesture_fsm.reset()
            self.note_engine.reset()
            self.last_scroll_delta = 0.0
            self.touchpad_state = TouchpadState.IDLE
        return self.snapshot()

    def cancel_calibration(self) -> dict:
        with self.condition:
            self.calibration.cancel()
        return self.snapshot()

    def reset_calibration(self) -> dict:
        with self.condition:
            self.calibration.cancel()
            self._apply_profile_unlocked(HandCalibrationProfile())
            self.adaptive_gain.reset_tracking()
            if self._has_custom_pinch_pref:
                self.note_engine.pinch_on = self.active_preferences["pinch_on"]
                self.note_engine.pinch_off = round(self.active_preferences["pinch_on"] + 0.17, 4)
        return self.snapshot()

    def set_locked(self, locked: bool) -> dict:
        with self.condition:
            self.locked = bool(locked)
            self.meta_fsm.set_locked(self.locked)
            self.touchpad.reset()
            self.gesture_fsm.reset()
            self.swipe_filter.reset()
            self.note_engine.reset()
            self.last_note_sample = None
            self.touchpad_state = TouchpadState.IDLE
            self.last_scroll_delta = 0.0
            mode = self.interaction_mode
            context = self.control_context
            meta_state = self.meta_fsm.state.value
            self.meta_sequence += 1
            seq = self.meta_sequence
        self._dispatch_event({
            "type": "META",
            "action": "LOCK" if self.locked else "UNLOCK",
            "interaction_mode": mode,
            "locked": self.locked,
            "meta_state": meta_state,
            "dwell_gesture": None,
            "dwell_progress": 0.0,
            "mode": mode,
            "context": context,
            "sequence": seq,
            "timestamp": time.monotonic(),
        })
        return self.snapshot()

    def start(self, config: CameraConfig, preferences: dict | None = None):
        if self.is_alive():
            raise RuntimeError("Camera trước chưa dừng xong.")
        with self.condition:
            self.stop_event.clear()
            self._hand_pref_dirty = False
            self._primary_was_present = False
            self._last_scroll_active_at = -10.0
            self._last_visible_hands = []
            self._external_last_ts = None
            self.raw = self.jpeg = self.capture_error = self.error = None
            with self._preview_cond:
                self._preview_job = None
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
            self.meta_fsm.reset()
            self.locked = False
            self.meta_sequence = 0
            self.last_note_sample = None
            self.last_meta_update = None
            self._last_dwell_emit = 0.0
            self._was_dwelling = False
            self.calibration.cancel()
            self.calibration_sequence = 0
            self._last_calibration_emit = 0.0
            self._last_calibration_step = 0
            self.adaptive_gain.reset_tracking()
            self.scroll_sequence = 0
            self.last_gesture = None
            self.last_gesture_time = 0.0
            self.gesture_sequence = 0
            self.touchpad.reset()
            self.touchpad_state = TouchpadState.IDLE
            self.last_scroll_delta = 0.0
            self._apply_profile_unlocked(self.calibration_profile)
        if preferences is not None:
            self.apply_preferences(preferences)
        self.worker = threading.Thread(target=self._run, args=(config,), daemon=True, name="hand-inference")
        self.worker.start()

    def request_stop(self):
        self.stop_event.set()
        with self._preview_cond:
            self._preview_job = None
            self._preview_cond.notify_all()
        with self.condition:
            if self.state in ("starting", "running"):
                self.state = "stopping"
            self.condition.notify_all()

    def stop(self, timeout=10.0):
        self.request_stop()
        deadline = time.monotonic() + timeout
        for thread in (self.worker, self.capture_worker, self.preview_worker):
            if thread and thread is not threading.current_thread():
                thread.join(max(0.0, deadline - time.monotonic()))
        return not self.is_alive()

    def snapshot(self):
        with self.condition:
            meta = self.last_meta_update
            cal_status = self.calibration.status()
            cal_status["profile"] = self.calibration_profile.to_dict()
            return {
                "state": self.state,
                "interaction_mode": self.interaction_mode,
                "control_context": self.control_context,
                "control_revision": self.control_revision,
                "locked": self.locked,
                "meta_state": self.meta_fsm.state.value,
                "waiting_for_open": self.meta_fsm.waiting_for_open,
                "meta_sequence": self.meta_sequence,
                "dwell_gesture": meta.dwell_gesture if meta is not None else None,
                "dwell_progress": round(meta.dwell_progress, 2) if meta is not None else 0.0,
                "calibration": cal_status,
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
                "is_coasting": bool(self.touchpad_physics.is_coasting),
                "last_scroll_delta": round(self.last_scroll_delta, 2),
                "gain_multiplier": round(self.touchpad_physics.gain_multiplier, 3),
                "preferences": dict(self.active_preferences),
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
                self.last_note_sample = None
                self.meta_fsm.sync_external_mode(mode)
        return self.snapshot()

    @staticmethod
    def _filter_hands_by_preference(raw_hands, preferred_handedness: str):
        if preferred_handedness in ("left", "right"):
            matched = [
                hand for hand in (raw_hands or [])
                if str(hand.get("handedness") or "").strip().lower() == preferred_handedness
            ]
            matched.sort(key=lambda h: float(h.get("handedness_score", 0.0)), reverse=True)
            return matched[:1]
        return list(raw_hands or [])

    def _select_dominant_candidates(self, raw_hands, preferred_handedness: str, timestamp_sec: float):
        matched = self._filter_hands_by_preference(raw_hands, preferred_handedness)
        if matched or preferred_handedness not in ("left", "right"):
            return matched

        # Preserve single tracked dominant hand if MediaPipe temporarily flips Left/Right under motion blur.
        hands = list(raw_hands or [])
        if (
            len(hands) != 1
            or self.hand_tracker.center is None
            or self.hand_tracker.last_seen is None
            or (timestamp_sec - self.hand_tracker.last_seen) > self.hand_tracker.continuity_seconds
        ):
            return []

        coords = self.hand_tracker.coordinates(hands[0])
        if coords.shape != (21, 3) or not np.all(np.isfinite(coords)):
            return []

        center = (coords[0, :2] + coords[9, :2]) / 2.0
        palm = self.hand_tracker._hand_palm_size(coords)
        dt = max(0.0, float(timestamp_sec) - self.hand_tracker.last_seen)
        pred_center = self.hand_tracker.center
        if self.hand_tracker._x is not None:
            x_pred, _ = self.hand_tracker._predict_state(dt)
            pred_center = x_pred[:2].astype(np.float32)

        dist = float(np.linalg.norm(center - pred_center))
        in_motion = (
            float(hands[0].get("handedness_score", 0.0)) < 0.88
            or self.touchpad_state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING)
            or self.touchpad_physics.is_coasting
        )
        if (
            in_motion
            and self.hand_tracker._scale_ok(palm)
            and dist <= min(0.28, self.hand_tracker._adaptive_gate(dt))
        ):
            return [{**hands[0], "handedness": preferred_handedness.capitalize()}]
        return []

    def _reset_subpipelines(self, reset_touchpad: bool = True):
        if reset_touchpad:
            self.touchpad.reset()
            self.touchpad_state = TouchpadState.IDLE
            self.last_scroll_delta = 0.0
            self._primary_was_present = False
            self._last_scroll_active_at = -10.0
        self.gesture_fsm.reset()
        self.swipe_filter.reset()
        self.note_engine.reset()
        self.last_note_sample = None

    def _process_input(self, raw_hands, timestamp_sec, frame, aspect: float | None = None):
        with self.condition:
            mode = self.interaction_mode
            context = self.control_context
            revision = self.control_revision
            locked = self.locked
            cal_active = self.calibration.active
            hand_pref_dirty = self._hand_pref_dirty
            self._hand_pref_dirty = False
            preferred_handedness = self.active_preferences["handedness"]

        if revision != self._worker_revision or hand_pref_dirty:
            self._reset_subpipelines(reset_touchpad=True)
            self.hand_tracker.reset()
            self._worker_revision = revision

        candidate_hands = self._select_dominant_candidates(raw_hands, preferred_handedness, timestamp_sec)
        self._last_visible_hands = candidate_hands
        had_primary = self._primary_was_present
        primary, changed = self.hand_tracker.select(candidate_hands, timestamp_sec)
        self._primary_was_present = primary is not None
        if changed:
            # Only wipe active touchpad inertia on a genuine live switch between two active hands;
            # re-entering after a dropout lets active inertial gliding continue naturally.
            self._reset_subpipelines(reset_touchpad=(had_primary and primary is not None))
            self.meta_fsm.update(None, timestamp_sec)

        resolved_aspect = (
            float(aspect)
            if (aspect is not None and aspect > 0)
            else ((frame.shape[1] / max(frame.shape[0], 1)) if frame is not None and frame.ndim >= 2 else 1.0)
        )

        def emit(event):
            with self.condition:
                if revision != self.control_revision or self.stop_event.is_set():
                    return
            self._dispatch_event({**event, "mode": mode, "context": context})

        # Priority 1: Active 5-second calibration session
        if cal_active:
            cal_status = self.calibration.update(primary, timestamp_sec, aspect=resolved_aspect)
            step_changed = cal_status["step_index"] != self._last_calibration_step
            self._last_calibration_step = cal_status["step_index"]
            completed = bool(cal_status.get("completed"))
            if completed and cal_status.get("profile"):
                with self.condition:
                    self._apply_profile_unlocked(HandCalibrationProfile.from_dict(cal_status["profile"]))
                    cal_status["profile"] = self.calibration_profile.to_dict()
            if completed or step_changed or (timestamp_sec - self._last_calibration_emit) >= 0.10:
                self._last_calibration_emit = timestamp_sec
                self.calibration_sequence += 1
                emit({"type": "CALIBRATION", **cal_status, "sequence": self.calibration_sequence, "timestamp": timestamp_sec})
            return primary

        # Priority 2: Meta-FSM (FIST_HOLD Lock <-> Active, THUMBS_UP_HOLD READ <-> HIGHLIGHT)
        sample = None
        if mode == "note" and not locked:
            sample = self.note_engine.update(primary, timestamp_sec, resolved_aspect)
        recently_scrolling = mode == "read" and (
            self.touchpad_state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING, TouchpadState.LIFT_OFF)
            or self.touchpad_physics.is_coasting
        )
        suppress_lock = mode == "read" and (timestamp_sec - self._last_scroll_active_at) <= 0.35
        suppress_meta = (
            (sample is not None and (self.note_engine.drawing or self.note_engine.candidate_at is not None))
            or recently_scrolling
        )
        meta = self.meta_fsm.update(
            primary, timestamp_sec, aspect=resolved_aspect, suppress=suppress_meta, suppress_lock=suppress_lock
        )
        self.last_meta_update = meta

        if meta.changed:
            with self.condition:
                if revision != self.control_revision:
                    return primary
                self.locked = meta.locked
                self.interaction_mode = meta.interaction_mode
                mode = self.interaction_mode
                self._reset_subpipelines()
                self._was_dwelling = False
                self.meta_sequence += 1
                seq = self.meta_sequence
            emit({
                "type": "META",
                "action": meta.action,
                "interaction_mode": mode,
                "locked": meta.locked,
                "meta_state": meta.state.value,
                "dwell_gesture": None,
                "dwell_progress": 0.0,
                "sequence": seq,
                "timestamp": timestamp_sec,
            })
            return primary

        if meta.dwell_gesture is not None:
            if not self._was_dwelling or (timestamp_sec - self._last_dwell_emit) >= 0.08:
                self._last_dwell_emit = timestamp_sec
                self._was_dwelling = True
                self.meta_sequence += 1
                emit({
                    "type": "META",
                    "action": "DWELL",
                    "interaction_mode": mode,
                    "locked": locked,
                    "meta_state": meta.state.value,
                    "dwell_gesture": meta.dwell_gesture,
                    "dwell_progress": round(meta.dwell_progress, 2),
                    "sequence": self.meta_sequence,
                    "timestamp": timestamp_sec,
                })
        elif self._was_dwelling:
            self._was_dwelling = False
            self.meta_sequence += 1
            emit({
                "type": "META",
                "action": "DWELL_CLEAR",
                "interaction_mode": mode,
                "locked": locked,
                "meta_state": meta.state.value,
                "dwell_gesture": None,
                "dwell_progress": 0.0,
                "sequence": self.meta_sequence,
                "timestamp": timestamp_sec,
            })

        # Priority 3: Safe locked gate
        if locked:
            return primary

        # Priority 4a: Highlight / Note mode
        if sample is not None:
            self.last_note_sample = sample
            self.note_sequence += 1
            emit({"type": "NOTE", **sample, "sequence": self.note_sequence, "timestamp": timestamp_sec})
            return primary

        # Priority 4b: Read mode (Touchpad continuous accelerated scroll + Swipe fallback)
        previous_state, previous_delta = self.touchpad_state, self.last_scroll_delta
        _, self.touchpad_state, scroll_delta = self.touchpad.process_frame(
            frame, primary, timestamp_sec, render_hud=False, aspect=resolved_aspect
        )
        self.last_scroll_delta = scroll_delta
        if (
            self.touchpad_state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING, TouchpadState.LIFT_OFF)
            or self.touchpad_physics.is_coasting
        ):
            self._last_scroll_active_at = timestamp_sec

        gain_changed, new_gain, gain_kind = self.adaptive_gain.update(
            scroll_delta, self.touchpad_state.value, timestamp_sec
        )
        if gain_changed:
            with self.condition:
                self.touchpad_physics.set_gain_multiplier(new_gain)
                self.calibration_profile = self.adaptive_gain.profile.clamped()
                profile_dict = self.calibration_profile.to_dict()
            self.calibration_sequence += 1
            emit({
                "type": "CALIBRATION",
                "active": False,
                "completed": False,
                "adaptive_update": gain_kind,
                "profile": profile_dict,
                "sequence": self.calibration_sequence,
                "timestamp": timestamp_sec,
            })

        current_action = GestureAction.NONE
        if (
            self.touchpad_state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING, TouchpadState.LIFT_OFF)
            or self.touchpad_physics.is_coasting
        ):
            self.gesture_fsm.reset()
            self.swipe_filter.reset()
        elif primary is not None:
            current_action = self.gesture_fsm.update(self.swipe_filter.filter(primary, timestamp_sec), timestamp_sec)
        else:
            self.gesture_fsm.update(None, timestamp_sec)

        if scroll_delta or previous_delta or self.touchpad_state != previous_state:
            self.scroll_sequence += 1
            emit({
                "type": "SCROLL",
                "scroll_delta": float(scroll_delta),
                "state": self.touchpad_state.value,
                "coasting": bool(self.touchpad_physics.is_coasting),
                "timestamp": timestamp_sec,
                "sequence": self.scroll_sequence,
            })

        if current_action != GestureAction.NONE:
            with self.condition:
                if revision != self.control_revision:
                    return primary
                self.gesture_sequence += 1
                self.last_gesture = current_action.value
                self.last_gesture_time = timestamp_sec
                seq = self.gesture_sequence
            emit({
                "type": "GESTURE",
                "gesture": current_action.value,
                "timestamp": timestamp_sec,
                "sequence": seq,
            })
        return primary

    def process_external_landmarks(
        self,
        raw_hands: list[dict],
        timestamp_sec: float,
        aspect: float = 4.0 / 3.0,
        processing_ms: float = 0.0,
    ) -> dict:
        """Xử lý 21 khớp tay nhận từ MediaPipe WebGL trên trình duyệt (thuần NumPy, không cần OpenCV/thread)."""
        ts = float(timestamp_sec)
        if self._external_last_ts is not None and ts <= self._external_last_ts:
            ts = self._external_last_ts + 0.001
        resolved_aspect = float(aspect) if (aspect and aspect > 0) else (4.0 / 3.0)

        primary_landmarks = self._process_input(raw_hands, ts, frame=None, aspect=resolved_aspect)
        visible_hands = list(self._last_visible_hands)

        with self.condition:
            self.frame_id += 1
            self.hands = visible_hands
            self.processing_ms = max(0.0, float(processing_ms))
            if self._external_last_ts is not None:
                instant = 1.0 / max(ts - self._external_last_ts, 0.0001)
                self.fps = instant if not self.fps else 0.8 * self.fps + 0.2 * instant
            self._external_last_ts = ts
            self.state = "running"
            mode = self.interaction_mode
            locked = self.locked
            cal_status = self.calibration.status() if self.calibration.active else None
            meta = self.last_meta_update
            note_sample = dict(self.last_note_sample) if (mode == "note" and self.last_note_sample) else None
            fps = self.fps
            gain_mult = self.touchpad_physics.gain_multiplier
            t_state = self.touchpad_state
            s_delta = self.last_scroll_delta
            is_inertia = self.touchpad_physics.is_in_inertia
            is_coasting = self.touchpad_physics.is_coasting

        hand_center = None
        if primary_landmarks is not None:
            hand_center = [
                round(float((primary_landmarks[0, 0] + primary_landmarks[9, 0]) * 0.5), 4),
                round(float((primary_landmarks[0, 1] + primary_landmarks[9, 1]) * 0.5), 4),
            ]
        box = (
            self.touchpad.geometry.compute_box(primary_landmarks, aspect=resolved_aspect)
            if primary_landmarks is not None and mode == "read" and not locked
            else None
        )
        contact_point = (
            self.touchpad.geometry.get_touch_contact_point(primary_landmarks)
            if primary_landmarks is not None and mode == "read" and not locked and not self.touchpad_fsm.holdover_frames
            else None
        )
        box_dict = (
            {
                "x_min": round(float(box.x_min), 4),
                "y_min": round(float(box.y_min), 4),
                "x_max": round(float(box.x_max), 4),
                "y_max": round(float(box.y_max), 4),
                "wrist_x": round(float(box.wrist_x), 4),
                "wrist_y": round(float(box.wrist_y), 4),
            }
            if box is not None
            else None
        )
        return {
            "interaction_mode": mode,
            "locked": bool(locked),
            "touchpad_state": t_state.value,
            "scroll_delta": round(float(s_delta), 2),
            "is_inertia": bool(is_inertia),
            "is_coasting": bool(is_coasting),
            "fps": round(float(fps), 1),
            "gain_multiplier": round(float(gain_mult), 3),
            "box": box_dict,
            "contact_point": (
                [round(float(contact_point[0]), 4), round(float(contact_point[1]), 4)]
                if contact_point is not None
                else None
            ),
            "hand_center": hand_center,
            "dwell_gesture": meta.dwell_gesture if meta is not None else None,
            "dwell_progress": round(float(meta.dwell_progress), 2) if meta is not None else 0.0,
            "note_sample": note_sample,
            "calibration_status": cal_status,
        }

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

    def _preview_loop(self):
        """Thread tách riêng chuyên vẽ HUD + nén JPEG xem trước để không bao giờ chặn luồng AI."""
        preview_max_w, preview_max_h = 440, 330
        min_interval = 1.0 / 24.0
        last_encoded_at = 0.0
        while not self.stop_event.is_set():
            with self._preview_cond:
                self._preview_cond.wait_for(
                    lambda: self._preview_job is not None or self.stop_event.is_set(), 0.25
                )
                if self.stop_event.is_set():
                    break
                job, self._preview_job = self._preview_job, None
            if job is None:
                continue

            now = time.perf_counter()
            if last_encoded_at > 0.0 and (now - last_encoded_at) < min_interval:
                # Bỏ qua các frame preview thừa giữa khoảng 24 FPS nếu đã có frame mới hơn chờ sẵn
                wait_rem = min_interval - (now - last_encoded_at)
                if wait_rem > 0.002 and not self.stop_event.is_set():
                    time.sleep(min(wait_rem, 0.015))

            (
                frame,
                visible_hands,
                mode,
                locked,
                cal_status,
                meta_gesture,
                meta_progress,
                note_sample,
                fps,
                gain_mult,
                box,
                contact_point,
                touchpad_state,
                scroll_delta,
                is_inertia,
                is_coasting,
                hand_center,
            ) = job

            ph, pw = frame.shape[:2]
            if pw > preview_max_w or ph > preview_max_h:
                scale = min(preview_max_w / pw, preview_max_h / ph)
                canvas = cv2.resize(
                    frame,
                    (max(1, round(pw * scale)), max(1, round(ph * scale))),
                    interpolation=cv2.INTER_LINEAR,
                )
            else:
                canvas = frame.copy()

            draw_hands(canvas, visible_hands, copy=False)
            self.touchpad_hud.draw_mode_hud(
                frame=canvas,
                interaction_mode=mode,
                locked=locked,
                box=box,
                state=touchpad_state,
                contact_point=contact_point,
                scroll_velocity=scroll_delta,
                is_inertia=is_inertia,
                is_coasting=is_coasting,
                fps=fps,
                note_sample=note_sample,
                dwell_gesture=meta_gesture,
                dwell_progress=meta_progress,
                hand_center=hand_center,
                gain_multiplier=gain_mult,
                calibration_status=cal_status,
                in_place=True,
            )
            ok, encoded = cv2.imencode(".jpg", canvas, [cv2.IMWRITE_JPEG_QUALITY, 68])
            if not ok:
                continue
            last_encoded_at = time.perf_counter()
            jpeg_bytes = encoded.tobytes()
            with self.condition:
                if self.stop_event.is_set():
                    break
                self.jpeg = jpeg_bytes
                self.sequence += 1
                self.condition.notify_all()

    def _run(self, config):
        detector = None
        dual_detector = None
        use_adaptive_single = (self.detector_factory is HandDetector and int(config.num_hands) >= 2)
        dual_until = 0.0
        try:
            if self.detector_factory is HandDetector:
                configure_windows_realtime_cpu()
                # Tránh OpenCV chiếm toàn bộ luồng CPU gây xung đột XNNPACK MediaPipe & trình duyệt PDF.js
                if cv2 is not None:
                    try:
                        cv2.setNumThreads(2)
                    except Exception:
                        pass
            detector = self.detector_factory(1 if use_adaptive_single else config.num_hands)
            if self.stop_event.is_set():
                return
            epoch = time.perf_counter()
            self.capture_worker = threading.Thread(
                target=self._capture, args=(config, epoch), daemon=True, name="camera-capture"
            )
            self.preview_worker = threading.Thread(
                target=self._preview_loop, daemon=True, name="preview-encoder"
            )
            self.capture_worker.start()
            self.preview_worker.start()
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
                    timeout = 20.0 if last_done is None else 10.0
                    if time.perf_counter() - last_frame_at > timeout:
                        raise RuntimeError(f"Camera không trả frame trong {int(timeout)} giây. Thử đổi camera hoặc driver.")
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

                timestamp_sec = timestamp_ms / 1000.0
                if use_adaptive_single:
                    with self.condition:
                        pref_hand = self.active_preferences["handedness"]
                    want_dual = (pref_hand == "auto") or (timestamp_sec < dual_until)
                    if want_dual:
                        if dual_detector is None:
                            dual_detector = HandDetector(num_hands=config.num_hands)
                        raw_hands = dual_detector.detect(frame, timestamp_ms)
                        if pref_hand in ("left", "right") and len(raw_hands) >= 2:
                            dual_until = max(dual_until, timestamp_sec + 1.5)
                    else:
                        raw_hands = detector.detect(frame, timestamp_ms)
                        # Nếu tay không thuận xuất hiện trước -> bật tạm detector 2 tay để vẫn bắt đúng tay thuận
                        if (
                            pref_hand in ("left", "right")
                            and len(raw_hands) == 1
                            and str(raw_hands[0].get("handedness") or "").strip().lower() != pref_hand
                            and self.hand_tracker.center is None
                        ):
                            dual_until = timestamp_sec + 2.5
                            if dual_detector is None:
                                dual_detector = HandDetector(num_hands=config.num_hands)
                            raw_hands = dual_detector.detect(frame, timestamp_ms + 1)
                else:
                    raw_hands = detector.detect(frame, timestamp_ms)

                primary_landmarks = self._process_input(raw_hands, timestamp_sec, frame)
                visible_hands = list(self._last_visible_hands)

                aspect = frame.shape[1] / max(frame.shape[0], 1)
                done = time.perf_counter()
                with self.condition:
                    if self.stop_event.is_set():
                        break
                    self.frame_id, self.hands = frame_id, visible_hands
                    self.processing_ms = (done - started) * 1000
                    if last_done is not None:
                        instant = 1 / max(done - last_done, 0.0001)
                        self.fps = instant if not self.fps else 0.8 * self.fps + 0.2 * instant
                    last_done = done
                    self.state = "running"
                    mode = self.interaction_mode
                    locked = self.locked
                    cal_status = self.calibration.status() if self.calibration.active else None
                    meta = self.last_meta_update
                    note_sample = dict(self.last_note_sample) if (mode == "note" and self.last_note_sample) else None
                    fps = self.fps
                    gain_mult = self.touchpad_physics.gain_multiplier
                    t_state = self.touchpad_state
                    s_delta = self.last_scroll_delta
                    is_inertia = self.touchpad_physics.is_in_inertia
                    is_coasting = self.touchpad_physics.is_coasting

                hand_center = None
                if primary_landmarks is not None:
                    hand_center = (
                        float((primary_landmarks[0, 0] + primary_landmarks[9, 0]) * 0.5),
                        float((primary_landmarks[0, 1] + primary_landmarks[9, 1]) * 0.5),
                    )
                box = (
                    self.touchpad.geometry.compute_box(primary_landmarks, aspect=aspect)
                    if primary_landmarks is not None and mode == "read" and not locked
                    else None
                )
                contact_point = (
                    self.touchpad.geometry.get_touch_contact_point(primary_landmarks)
                    if primary_landmarks is not None and mode == "read" and not locked and not self.touchpad_fsm.holdover_frames
                    else None
                )

                with self._preview_cond:
                    self._preview_job = (
                        frame,
                        visible_hands,
                        mode,
                        locked,
                        cal_status,
                        meta.dwell_gesture if meta is not None else None,
                        meta.dwell_progress if meta is not None else 0.0,
                        note_sample,
                        fps,
                        gain_mult,
                        box,
                        contact_point,
                        t_state,
                        s_delta,
                        is_inertia,
                        is_coasting,
                        hand_center,
                    )
                    self._preview_cond.notify()
        except Exception as exc:
            log.exception("Camera/MediaPipe failed")
            with self.condition:
                self.error = str(exc)
        finally:
            self.stop_event.set()
            with self._preview_cond:
                self._preview_job = None
                self._preview_cond.notify_all()
            for det in (detector, dual_detector):
                if det is not None:
                    try:
                        det.close()
                    except Exception as exc:
                        log.exception("Could not close MediaPipe")
                        with self.condition:
                            self.error = f"Không đóng được MediaPipe: {exc}"
            if self.preview_worker:
                self.preview_worker.join(timeout=3.0)
            if self.capture_worker:
                self.capture_worker.join(timeout=5.0)
            with self.condition:
                if self.capture_worker and self.capture_worker.is_alive():
                    self.error = "Driver camera chưa dừng. Đóng server rồi chạy lại run.bat."
                self.state = "error" if self.error else "stopped"
                self.raw = None
                self.jpeg = None
                self.hands = []
                self._last_visible_hands = []
                self.gesture_fsm.reset()
                self.touchpad.reset()
                self.swipe_filter.reset()
                self.hand_tracker.reset()
                self.note_engine.reset()
                self.meta_fsm.reset()
                self.calibration.cancel()
                self.last_note_sample = None
                self.last_meta_update = None
                self.condition.notify_all()
