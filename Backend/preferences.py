from fastapi import HTTPException
from .database import DEFAULT_PREFERENCES, Database

VALID_HANDEDNESS = ("auto", "left", "right")
VALID_PRESETS = ("near_desk", "balanced", "far_stage", "steady_hand", "custom")
VALID_THEMES = ("dark", "light")
VALID_SUMMARY_DOCKS = ("right", "bottom")

GESTURE_PRESETS = {
    "near_desk": {"scroll_gain": 2400.0, "scroll_deadzone": 0.0010, "swipe_min_dx": 0.80, "pinch_on": 0.28},
    "balanced": {"scroll_gain": 3000.0, "scroll_deadzone": 0.0012, "swipe_min_dx": 0.90, "pinch_on": 0.28},
    "far_stage": {"scroll_gain": 4400.0, "scroll_deadzone": 0.0014, "swipe_min_dx": 0.72, "pinch_on": 0.30},
    "steady_hand": {"scroll_gain": 2200.0, "scroll_deadzone": 0.0028, "swipe_min_dx": 1.15, "pinch_on": 0.24},
}

PREFERENCE_BOUNDS = {
    "scroll_gain": (500.0, 8000.0),
    "scroll_deadzone": (0.0002, 0.01),
    "swipe_min_dx": (0.40, 1.80),
    "pinch_on": (0.12, 0.40),
}

CALIBRATION_FLOAT_BOUNDS = {
    "pinch_on": (0.10, 0.60),
    "pinch_off": (0.15, 0.80),
    "extension_ratio_enter": (1.02, 1.50),
    "extension_ratio_maintain": (1.00, 1.35),
    "curl_ratio": (1.00, 1.50),
    "reference_palm_height": (0.05, 0.40),
    "gain_multiplier": (0.40, 2.00),
}


def _validate_float(raw: object, name: str, low: float, high: float) -> float:
    if isinstance(raw, bool):
        raise HTTPException(400, f"{name} phải là số thực trong khoảng [{low}, {high}].")
    try:
        val = float(raw)
    except (TypeError, ValueError) as exc:
        raise HTTPException(400, f"{name} phải là số thực trong khoảng [{low}, {high}].") from exc
    if not (low <= val <= high):
        raise HTTPException(400, f"{name} phải nằm trong khoảng [{low}, {high}].")
    return val


def validate_calibration_profile(profile: object) -> dict:
    """Xác thực cấu trúc hồ sơ hiệu chuẩn tay 5 giây trước khi lưu SQLite."""
    if not isinstance(profile, dict):
        raise HTTPException(400, "calibration_profile phải là đối tượng JSON.")
    clean: dict = {}
    for key, (low, high) in CALIBRATION_FLOAT_BOUNDS.items():
        if key in profile and profile[key] is not None:
            clean[key] = _validate_float(profile[key], f"calibration_profile.{key}", low, high)
    if "calibrated" in profile and profile["calibrated"] is not None:
        if not isinstance(profile["calibrated"], bool):
            raise HTTPException(400, "calibration_profile.calibrated phải là boolean.")
        clean["calibrated"] = profile["calibrated"]
    for int_key in ("overshoot_events", "flick_events"):
        if int_key in profile and profile[int_key] is not None:
            raw_int = profile[int_key]
            if isinstance(raw_int, bool) or not isinstance(raw_int, int) or raw_int < 0:
                raise HTTPException(400, f"calibration_profile.{int_key} phải là số nguyên >= 0.")
            clean[int_key] = raw_int
    if not clean:
        raise HTTPException(400, "calibration_profile không có trường hợp lệ.")
    return clean


class PreferencesService:
    def __init__(self, db: Database):
        self.db = db

    def get_for_user(self, user_id: int | None) -> dict:
        if user_id is None:
            return {"user_id": None, **DEFAULT_PREFERENCES, "updated_at": None}
        return self.db.get_preferences(user_id)

    @staticmethod
    def validate_updates(updates: dict, *, allow_clear_calibration: bool = False) -> dict:
        """Kiểm tra và chuẩn hóa bản cập nhật cấu hình cho cả tài khoản và phiên khách."""
        clean: dict = {}
        if "handedness" in updates and updates["handedness"] is not None:
            hand = str(updates["handedness"]).strip().lower()
            if hand not in VALID_HANDEDNESS:
                raise HTTPException(400, "handedness chỉ nhận: auto, left, right.")
            clean["handedness"] = hand

        if "preset" in updates and updates["preset"] is not None:
            preset = str(updates["preset"]).strip().lower()
            if preset not in VALID_PRESETS:
                raise HTTPException(400, f"preset không hợp lệ (nhận: {', '.join(VALID_PRESETS)}).")
            clean["preset"] = preset

        has_explicit_numeric = any(
            key in updates and updates[key] is not None for key in PREFERENCE_BOUNDS
        )
        if clean.get("preset") in GESTURE_PRESETS and not has_explicit_numeric:
            for k, v in GESTURE_PRESETS[clean["preset"]].items():
                clean[k] = v

        for key, (low, high) in PREFERENCE_BOUNDS.items():
            if key in updates and updates[key] is not None:
                clean[key] = _validate_float(updates[key], key, low, high)

        if "sound_enabled" in updates and updates["sound_enabled"] is not None:
            if not isinstance(updates["sound_enabled"], bool):
                raise HTTPException(400, "sound_enabled phải là boolean.")
            clean["sound_enabled"] = updates["sound_enabled"]

        if "theme" in updates and updates["theme"] is not None:
            theme = str(updates["theme"]).strip().lower()
            if theme not in VALID_THEMES:
                raise HTTPException(400, "theme chỉ nhận: dark, light.")
            clean["theme"] = theme

        if "summary_dock" in updates and updates["summary_dock"] is not None:
            dock = str(updates["summary_dock"]).strip().lower()
            if dock not in VALID_SUMMARY_DOCKS:
                raise HTTPException(400, "summary_dock chỉ nhận: right, bottom.")
            clean["summary_dock"] = dock

        if updates.get("clear_calibration") and allow_clear_calibration:
            clean["calibration_profile"] = None
        elif "calibration_profile" in updates:
            raw_cal = updates["calibration_profile"]
            if raw_cal is None:
                if allow_clear_calibration:
                    clean["calibration_profile"] = None
            else:
                clean["calibration_profile"] = validate_calibration_profile(raw_cal)

        return clean

    def update_for_user(self, user_id: int, updates: dict) -> dict:
        clean = self.validate_updates(updates, allow_clear_calibration=True)
        return self.db.update_preferences(user_id, **clean)

    def reset_for_user(self, user_id: int) -> dict:
        return self.db.update_preferences(user_id, **DEFAULT_PREFERENCES)
