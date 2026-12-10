"""5-second personalized hand calibration and online overshoot-driven adaptive gain."""
from collections import deque
from dataclasses import asdict, dataclass
import numpy as np


@dataclass
class HandCalibrationProfile:
    pinch_on: float = 0.28
    pinch_off: float = 0.45
    extension_ratio_enter: float = 1.20
    extension_ratio_maintain: float = 1.06
    curl_ratio: float = 1.15
    reference_palm_height: float = 0.15
    gain_multiplier: float = 1.0
    calibrated: bool = False
    overshoot_events: int = 0
    flick_events: int = 0

    def clamped(self) -> "HandCalibrationProfile":
        pinch_on = float(np.clip(self.pinch_on, 0.18, 0.38))
        pinch_off = float(np.clip(self.pinch_off, min(0.60, pinch_on + 0.10), 0.60))
        enter = float(np.clip(self.extension_ratio_enter, 1.10, 1.35))
        maintain = float(np.clip(self.extension_ratio_maintain, 1.02, min(1.18, enter - 0.06)))
        curl = float(np.clip(self.curl_ratio, 1.08, min(1.38, enter - 0.04)))
        palm = float(np.clip(self.reference_palm_height, 0.07, 0.30))
        gain_mult = float(np.clip(self.gain_multiplier, 0.55, 1.80))
        return HandCalibrationProfile(
            pinch_on=round(pinch_on, 4),
            pinch_off=round(pinch_off, 4),
            extension_ratio_enter=round(enter, 4),
            extension_ratio_maintain=round(maintain, 4),
            curl_ratio=round(curl, 4),
            reference_palm_height=round(palm, 4),
            gain_multiplier=round(gain_mult, 3),
            calibrated=bool(self.calibrated),
            overshoot_events=max(0, int(self.overshoot_events)),
            flick_events=max(0, int(self.flick_events)),
        )

    def to_dict(self) -> dict:
        return asdict(self.clamped())

    @classmethod
    def from_dict(cls, data: dict | None) -> "HandCalibrationProfile":
        if not isinstance(data, dict):
            return cls()
        defaults = cls()
        return cls(
            pinch_on=float(data.get("pinch_on", defaults.pinch_on)),
            pinch_off=float(data.get("pinch_off", defaults.pinch_off)),
            extension_ratio_enter=float(data.get("extension_ratio_enter", defaults.extension_ratio_enter)),
            extension_ratio_maintain=float(data.get("extension_ratio_maintain", defaults.extension_ratio_maintain)),
            curl_ratio=float(data.get("curl_ratio", defaults.curl_ratio)),
            reference_palm_height=float(data.get("reference_palm_height", defaults.reference_palm_height)),
            gain_multiplier=float(data.get("gain_multiplier", defaults.gain_multiplier)),
            calibrated=bool(data.get("calibrated", defaults.calibrated)),
            overshoot_events=int(data.get("overshoot_events", defaults.overshoot_events)),
            flick_events=int(data.get("flick_events", defaults.flick_events)),
        ).clamped()


class CalibrationSession:
    """Quy trình 3 bước (~4.5 giây) tự hiệu chỉnh tham số bàn tay theo từng người dùng."""

    STEPS = (
        ("open_palm", "Bước 1/3: Xòe thẳng bàn tay tự nhiên"),
        ("pinch", "Bước 2/3: Chụm nhẹ ngón cái & trỏ (Highlight)"),
        ("two_finger", "Bước 3/3: Giơ 2 ngón (Trỏ & Giữa), gập nhẹ Nhẫn & Út"),
    )

    def __init__(self, step_duration: float = 1.5):
        self.step_duration = max(0.2, float(step_duration))
        self.reset()

    def reset(self):
        self.active = False
        self.step_index = 0
        self.step_elapsed = 0.0
        self._last_time = None
        self._hand_detected = False
        self._hint = None
        self._retry_pinch = False
        self._palms: list[float] = []
        self._open_pinch: list[float] = []
        self._open_ext: list[float] = []
        self._closed_pinch: list[float] = []
        self._two_ext: list[float] = []
        self._two_curl: list[float] = []
        self._base_profile = HandCalibrationProfile()

    def start(self, base_profile: HandCalibrationProfile | None = None) -> dict:
        self.reset()
        if base_profile is not None:
            self._base_profile = base_profile.clamped()
        self.active = True
        return self.status()

    def cancel(self) -> dict:
        self.active = False
        self._last_time = None
        self._hand_detected = False
        return self.status()

    def status(self, completed: bool = False, profile: HandCalibrationProfile | None = None) -> dict:
        idx = min(self.step_index, len(self.STEPS) - 1)
        step_key, prompt = self.STEPS[idx]
        if step_key == "pinch" and self._retry_pinch:
            prompt = "Thử lại bước chụm: đưa hai đầu ngón cái và trỏ sát nhau hơn."
        step_progress = min(1.0, self.step_elapsed / self.step_duration) if self.active else (1.0 if completed else 0.0)
        total_progress = (
            min(1.0, (self.step_index + step_progress) / len(self.STEPS))
            if self.active
            else (1.0 if completed else 0.0)
        )
        return {
            "active": self.active,
            "completed": completed,
            "step_index": idx + 1,
            "total_steps": len(self.STEPS),
            "step_key": step_key,
            "prompt": "Hoàn tất hiệu chỉnh cá nhân!" if completed else (self._hint or prompt),
            "step_progress": round(float(step_progress), 3),
            "overall_progress": round(float(total_progress), 3),
            "hand_detected": self._hand_detected,
            "profile": profile.to_dict() if profile is not None else None,
        }

    def _collect_features(self, landmarks: np.ndarray, aspect: float):
        coords = np.asarray(landmarks, dtype=float)
        if coords.shape != (21, 3) or not np.isfinite(coords).all():
            return False

        raw_palm = max(
            float(np.linalg.norm(coords[9, :2] - coords[0, :2])),
            float(np.linalg.norm(coords[17, :2] - coords[5, :2])),
            0.03,
        )
        metric = coords[:, :2] * np.array([aspect, 1.0], dtype=float)
        palm = max(
            float(np.linalg.norm(metric[9] - metric[0])),
            float(np.linalg.norm(metric[17] - metric[5])),
            0.03,
        )
        pinch = float(np.linalg.norm(metric[4] - metric[8]) / palm)

        wrist = metric[0]
        ratios = {}
        for name, tip_idx, pip_idx in (("index", 8, 6), ("middle", 12, 10), ("ring", 16, 14), ("pinky", 20, 18)):
            d_tip = float(np.linalg.norm(metric[tip_idx] - wrist))
            d_pip = max(float(np.linalg.norm(metric[pip_idx] - wrist)), 1e-4)
            ratios[name] = d_tip / d_pip

        step_key = self.STEPS[self.step_index][0]
        if step_key == "open_palm":
            if min(ratios.values()) < 1.12 or pinch < 0.52:
                return False
            self._palms.append(raw_palm)
            self._open_pinch.append(pinch)
            self._open_ext.append(float(np.mean(list(ratios.values()))))
        elif step_key == "pinch":
            if pinch > 0.38 or np.linalg.norm(metric[8] - wrist) < 0.80 * palm:
                return False
            self._palms.append(raw_palm)
            self._closed_pinch.append(pinch)
        elif step_key == "two_finger":
            if min(ratios["index"], ratios["middle"]) < 1.12 or max(ratios["ring"], ratios["pinky"]) > 1.04:
                return False
            self._palms.append(raw_palm)
            self._two_ext.append(min(ratios["index"], ratios["middle"]))
            self._two_curl.append(max(ratios["ring"], ratios["pinky"]))
        return True

    def _build_profile(self) -> HandCalibrationProfile:
        base = self._base_profile.clamped()
        ref_palm = float(np.median(self._palms)) if self._palms else base.reference_palm_height

        closed_p = float(np.median(self._closed_pinch)) if self._closed_pinch else base.pinch_on
        open_p = float(np.median(self._open_pinch)) if self._open_pinch else max(closed_p + 0.25, base.pinch_off + 0.1)
        span = max(0.14, open_p - closed_p)
        pinch_on = closed_p + 0.35 * span
        pinch_off = max(pinch_on + 0.14, closed_p + 0.65 * span)

        ext_enter = base.extension_ratio_enter
        if self._two_ext:
            med_ext = float(np.median(self._two_ext))
            ext_enter = float(np.clip(0.86 * med_ext, 1.12, 1.32))
        ext_maintain = float(np.clip(ext_enter - 0.13, 1.02, min(1.18, ext_enter - 0.06)))

        curl = base.curl_ratio
        if self._two_curl:
            med_curl = float(np.median(self._two_curl))
            curl = float(np.clip(med_curl + 0.12, 1.08, min(1.36, ext_enter - 0.04)))

        return HandCalibrationProfile(
            pinch_on=pinch_on,
            pinch_off=pinch_off,
            extension_ratio_enter=ext_enter,
            extension_ratio_maintain=ext_maintain,
            curl_ratio=curl,
            reference_palm_height=ref_palm,
            gain_multiplier=base.gain_multiplier,
            calibrated=True,
            overshoot_events=base.overshoot_events,
            flick_events=base.flick_events,
        ).clamped()

    def update(self, landmarks: np.ndarray | None, timestamp_sec: float, aspect: float = 1.0) -> dict:
        if not self.active:
            return self.status(completed=False)

        self._hand_detected = landmarks is not None
        self._hint = None
        if not self._hand_detected or not self._collect_features(landmarks, aspect):
            if self._hand_detected and not (self.step_index == 1 and self._retry_pinch):
                self._hint = self.STEPS[self.step_index][1] + ". Chỉnh lại tư thế để tiếp tục."
            self._last_time = None
            return self.status(completed=False)

        self._hand_detected = True
        ts = float(timestamp_sec)
        if self._last_time is not None:
            dt = ts - self._last_time
            if 0.0 < dt <= 0.30:
                self.step_elapsed += dt
        self._last_time = ts

        samples = (self._open_pinch, self._closed_pinch, self._two_ext)[self.step_index]
        if self.step_elapsed >= self.step_duration and len(samples) >= 4:
            if self.step_index == 1 and np.percentile(self._open_pinch, 10) - np.percentile(samples, 90) < 0.20:
                del self._palms[-len(samples):]
                samples.clear()
                self.step_elapsed = 0.0
                self._last_time = None
                self._retry_pinch = True
                return self.status()
            self.step_index += 1
            self.step_elapsed = 0.0
            self._last_time = None
            if self.step_index >= len(self.STEPS):
                self.active = False
                profile = self._build_profile()
                return self.status(completed=True, profile=profile)

        return self.status(completed=False)


class AdaptiveGainController:
    """Tự động điều chỉnh gain_multiplier dựa trên hành vi lướt quá đà (overshoot) hoặc vẩy nhiều lần."""

    def __init__(self, profile: HandCalibrationProfile | None = None):
        self.profile = (profile or HandCalibrationProfile()).clamped()
        self.reset_tracking()

    def reset_tracking(self):
        self._ep_dir = 0
        self._ep_px = 0.0
        self._ep_last_active = None
        self._last_completed = None  # (dir, px, end_time)
        self._flick_burst = deque(maxlen=4)
        self._burst_dir = 0

    def sync_profile(self, profile: HandCalibrationProfile):
        self.profile = profile.clamped()

    def _finalize_episode(self, now: float) -> tuple[bool, float, str | None]:
        ep_dir = self._ep_dir
        ep_px = self._ep_px
        self._ep_dir = 0
        self._ep_px = 0.0
        self._ep_last_active = None
        if ep_dir == 0 or ep_px < 10.0:
            return False, self.profile.gain_multiplier, None

        changed = False
        kind = None

        # 1. Check Overshoot: significant scroll followed quickly (< 0.85s) by smaller reverse correction
        if self._last_completed is not None:
            prev_dir, prev_px, prev_end = self._last_completed
            if (
                ep_dir == -prev_dir
                and (now - prev_end) <= 0.85
                and prev_px >= 180.0
                and 40.0 <= ep_px <= 0.75 * prev_px
            ):
                new_gain = max(0.55, round(self.profile.gain_multiplier * 0.94, 3))
                self.profile.overshoot_events += 1
                self.profile.gain_multiplier = new_gain
                self._last_completed = None
                self._flick_burst.clear()
                self._burst_dir = 0
                return True, new_gain, "overshoot_reduced"

        # 2. Track consecutive same-direction flick bursts (>= 4 rapid flicks within 2.2s -> boost gain)
        if ep_px >= 120.0:
            if ep_dir != self._burst_dir or (self._flick_burst and now - self._flick_burst[0] > 2.2):
                self._flick_burst.clear()
                self._burst_dir = ep_dir
            self._flick_burst.append(now)
            self.profile.flick_events += 1
            if len(self._flick_burst) >= 4 and (now - self._flick_burst[0]) <= 2.2:
                new_gain = min(1.80, round(self.profile.gain_multiplier * 1.06, 3))
                if new_gain != self.profile.gain_multiplier:
                    self.profile.gain_multiplier = new_gain
                    changed = True
                    kind = "underscroll_boosted"
                self._flick_burst.clear()

        self._last_completed = (ep_dir, ep_px, now)
        return changed, self.profile.gain_multiplier, kind

    def update(self, scroll_delta: float, touchpad_state: str, timestamp_sec: float) -> tuple[bool, float, str | None]:
        now = float(timestamp_sec)
        if abs(scroll_delta) >= 1.0:
            s_dir = 1 if scroll_delta > 0 else -1
            if self._ep_dir != 0 and s_dir != self._ep_dir:
                res = self._finalize_episode(now)
                self._ep_dir = s_dir
                self._ep_px = abs(scroll_delta)
                self._ep_last_active = now
                return res
            self._ep_dir = s_dir
            self._ep_px += abs(scroll_delta)
            self._ep_last_active = now
            return False, self.profile.gain_multiplier, None

        if self._ep_dir != 0 and self._ep_last_active is not None:
            settled = (touchpad_state in ("HOVER", "IDLE") and (now - self._ep_last_active) >= 0.08) or (
                (now - self._ep_last_active) >= 0.14
            )
            if settled:
                return self._finalize_episode(now)

        return False, self.profile.gain_multiplier, None
