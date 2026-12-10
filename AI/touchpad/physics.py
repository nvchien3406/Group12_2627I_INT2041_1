"""Time-based touchpad motion with Hill CD-Gain acceleration and occlusion coasting.

Output units are scroll pixels (positive = up, negative = down under natural scroll).
"""
import math
import time
import numpy as np
from AI.filters.one_euro import OneEuroFilter3D
from .fsm import TouchpadState


class KinematicsEngine:
    def __init__(
        self,
        deadzone: float = 0.0012,
        g_min: float = 1200.0,
        g_max: float = 6500.0,
        v0: float = 0.55,
        max_speed: float = 5500.0,
        friction: float = 0.915,
        coast_decay: float = 1.15,
        min_flick_speed: float = 0.035,
        stop_velocity: float = 0.005,
        reference_palm_height: float = 0.15,
        gain_multiplier: float = 1.0,
        gain: float | None = None,
        gamma: float | None = None,
    ):
        self.deadzone = float(deadzone)
        self._base_g_min = float(g_min)
        self._base_g_max = float(g_max)
        self._gain = float(gain) if gain is not None else 3000.0
        if gain is not None:
            factor = self._gain / 3000.0
            self.g_min = self._base_g_min * factor
            self.g_max = self._base_g_max * factor
        else:
            self.g_min = self._base_g_min
            self.g_max = self._base_g_max
        self.v0 = max(float(v0), 1e-4)
        self.max_speed = float(max_speed)
        self.friction = float(friction)  # Retention per 1/30 second.
        self.coast_decay = max(float(coast_decay), 0.1)
        self.min_flick_speed = float(min_flick_speed)
        self.stop_velocity = max(float(stop_velocity), 1e-6)
        self.reference_palm_height = float(reference_palm_height)
        self.gain_multiplier = float(np.clip(gain_multiplier, 0.55, 1.80))
        self.gamma = gamma
        self.filter = OneEuroFilter3D(min_cutoff=4.5, beta=1.2)
        self._u_cap = self._solve_u_cap()
        self.reset()

    def _solve_u_cap(self) -> float:
        lo, hi = 0.0, 20.0
        for _ in range(40):
            mid = 0.5 * (lo + hi)
            if self._raw_gain(mid) * mid >= self.max_speed:
                hi = mid
            else:
                lo = mid
        return hi

    def _raw_gain(self, u: float) -> float:
        u2 = u * u
        v02 = self.v0 * self.v0
        return self.gain_multiplier * (self.g_min + (self.g_max - self.g_min) * (u2 / (u2 + v02)))

    def _antiderivative(self, u: float) -> float:
        return self.gain_multiplier * (
            self.g_max * u - (self.g_max - self.g_min) * self.v0 * math.atan(u / self.v0)
        )

    def _integrate_decay(self, velocity_signed: float, decay: float, dt: float) -> float:
        """Exact frame-rate-invariant analytical integral of Hill CD-gain under exponential decay."""
        u0 = abs(velocity_signed)
        if dt <= 0.0 or u0 <= self.stop_velocity or decay <= 0.0:
            return 0.0
        max_dt = math.log(u0 / self.stop_velocity) / decay
        effective_dt = min(dt, max(0.0, max_dt))
        if effective_dt <= 0.0:
            return 0.0

        u1 = u0 * math.exp(-decay * effective_dt)
        total_abs = 0.0
        if u0 > self._u_cap:
            dt_cap = min(effective_dt, math.log(u0 / self._u_cap) / decay)
            total_abs += self.max_speed * dt_cap

        a = min(u0, self._u_cap)
        b = min(u1, self._u_cap)
        if a > b:
            total_abs += (self._antiderivative(a) - self._antiderivative(b)) / decay

        return math.copysign(total_abs, velocity_signed)

    @property
    def gain(self) -> float:
        return self._gain

    @gain.setter
    def gain(self, value: float) -> None:
        self._gain = max(100.0, float(value))
        factor = self._gain / 3000.0
        self.g_min = self._base_g_min * factor
        self.g_max = self._base_g_max * factor
        self._u_cap = self._solve_u_cap()

    def set_gain_multiplier(self, multiplier: float):
        self.gain_multiplier = float(np.clip(multiplier, 0.55, 1.80))
        self._u_cap = self._solve_u_cap()

    def apply_calibration(self, reference_palm_height: float | None = None, gain_multiplier: float | None = None):
        if reference_palm_height is not None:
            self.reference_palm_height = float(np.clip(reference_palm_height, 0.07, 0.30))
        if gain_multiplier is not None:
            self.set_gain_multiplier(gain_multiplier)

    def reset(self):
        self.filter.reset()
        self.last_y = None
        self.last_time = None
        self.current_velocity = 0.0
        self.inertia_velocity = 0.0
        self.is_in_inertia = False
        self.is_coasting = False
        self.position = 0.0
        self.anchor = 0.0
        self.missing = False
        self.palm_height = None
        self._saved_inertia_velocity = 0.0
        self._saved_inertia_time = 0.0
        self._gain_speed = 0.0
        self._gain_dir = 0

    def _speed(self, velocity: float) -> float:
        u = abs(velocity)
        if u <= 0.0:
            return 0.0
        speed = min(self._raw_gain(u) * u, self.max_speed)
        return math.copysign(speed, velocity)

    def _begin(self, y: float, now: float, palm_height: float):
        self.reset()
        self.last_y = y
        self.last_time = now
        self.palm_height = palm_height
        self.filter.filter(np.zeros((1, 3)), now)

    def _reanchor_after_dropout(self, y: float, now: float, palm_height: float):
        """Reconnect smoothly without resetting current_velocity or replaying missed displacement."""
        self.last_y = y
        self.missing = False
        self.is_coasting = False
        if self.palm_height is None:
            self.palm_height = palm_height
        self.anchor = self.position
        self.filter.reset()
        self.filter.filter(np.array([[0.0, self.position, 0.0]]), now)

    def process(self, contact_point, state, timestamp_sec=None, palm_height=None) -> float:
        now = time.perf_counter() if timestamp_sec is None else float(timestamp_sec)
        dt = now - self.last_time if self.last_time is not None else 0.0
        if self.last_time is not None and dt <= 0.0:
            return 0.0
        if dt > 0.50:
            self.reset()  # Never replay motion after a stalled camera.
            dt = 0.0
        self.last_time = now

        active = state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING)
        if active:
            if contact_point is None:
                self.missing = True
                if dt > 0.0 and abs(self.current_velocity) >= self.stop_velocity:
                    self.is_coasting = True
                    delta = self._integrate_decay(self.current_velocity, self.coast_decay, dt)
                    self.current_velocity *= math.exp(-self.coast_decay * dt)
                    if abs(self.current_velocity) < self.stop_velocity:
                        self.current_velocity = 0.0
                        self.is_coasting = False
                    return delta
                self.is_coasting = False
                self.current_velocity = 0.0
                return 0.0

            point = np.asarray(contact_point, dtype=float)
            if point.shape != (3,) or not np.all(np.isfinite(point)):
                self.reset()
                return 0.0

            y = float(point[1])
            height = (
                float(palm_height)
                if palm_height is not None and palm_height > 0.02
                else self.reference_palm_height
            )

            if state == TouchpadState.TOUCH_DOWN or self.last_y is None:
                saved_vel = self.inertia_velocity if self.is_in_inertia else 0.0
                saved_time = now
                self._begin(y, now, height)
                self._saved_inertia_velocity = saved_vel
                self._saved_inertia_time = saved_time
                return 0.0

            self.is_in_inertia = False
            self.inertia_velocity = 0.0

            if self.missing:
                self._reanchor_after_dropout(y, now, height)
                return 0.0

            self.is_coasting = False
            # Normalize increments BEFORE filtering to preserve distance invariance cleanly.
            alpha_scale = 1.0 - math.exp(-dt / 0.08)
            self.palm_height += alpha_scale * (height - self.palm_height)
            scale = float(np.clip(self.reference_palm_height / self.palm_height, 0.5, 3.5))
            self.position += (y - self.last_y) * scale
            self.last_y = y
            smooth = float(self.filter.filter(np.array([[0.0, self.position, 0.0]]), now)[0, 1])

            distance = smooth - self.anchor
            motion = math.copysign(max(0.0, abs(distance) - self.deadzone), distance)
            self.anchor += motion
            velocity = motion / dt if dt > 0.0 else 0.0
            if (velocity * self.current_velocity) < 0.0:
                tau_v = 0.020
            elif abs(velocity) >= abs(self.current_velocity):
                tau_v = 0.028
            else:
                tau_v = 0.070
            alpha_v = 1.0 - math.exp(-dt / tau_v) if dt > 0.0 else 1.0
            self.current_velocity += alpha_v * (velocity - self.current_velocity)
            if abs(self.current_velocity) < self.stop_velocity:
                self.current_velocity = 0.0
            if motion == 0.0:
                if dt > 0.0:
                    self._gain_speed *= math.exp(-dt / 0.065)
                if abs(self.current_velocity) < self.min_flick_speed:
                    self._saved_inertia_velocity = 0.0
                return 0.0

            if self._saved_inertia_velocity != 0.0:
                if (now - self._saved_inertia_time) > 0.45 or (velocity * self._saved_inertia_velocity) < 0.0:
                    self._saved_inertia_velocity = 0.0

            m_dir = 1 if motion > 0.0 else -1
            u = abs(velocity)
            if self._gain_dir != m_dir or self._gain_speed == 0.0:
                self._gain_speed = u
                self._gain_dir = m_dir
            elif dt > 0.0:
                tau_g = 0.025 if u >= self._gain_speed else 0.065
                self._gain_speed += (1.0 - math.exp(-dt / tau_g)) * (u - self._gain_speed)

            raw_delta = self._raw_gain(self._gain_speed) * motion
            if dt > 0.0:
                max_delta = self.max_speed * dt
                return float(np.clip(raw_delta, -max_delta, max_delta))
            return float(raw_delta)

        self.is_coasting = False
        self.missing = False

        if state == TouchpadState.LIFT_OFF:
            base_vel = self.current_velocity if abs(self.current_velocity) >= self.min_flick_speed else 0.0
            if (
                base_vel != 0.0
                and self._saved_inertia_velocity != 0.0
                and (now - self._saved_inertia_time) <= 0.45
                and (base_vel * self._saved_inertia_velocity) > 0.0
            ):
                base_vel += 0.55 * self._saved_inertia_velocity
            max_vel = max(self._u_cap, 2.5)
            self.inertia_velocity = float(np.clip(base_vel, -max_vel, max_vel))
            self.is_in_inertia = self.inertia_velocity != 0.0
            self.current_velocity = 0.0
            self._saved_inertia_velocity = 0.0
            self.last_y = None
            self.filter.reset()

        if self.is_in_inertia and dt > 0.0:
            decay = -30.0 * math.log(self.friction)
            delta = self._integrate_decay(self.inertia_velocity, decay, dt)
            self.inertia_velocity *= math.exp(-decay * dt)
            if abs(self.inertia_velocity) <= self.stop_velocity:
                self.is_in_inertia = False
                self.inertia_velocity = 0.0
            return delta

        self.last_y = None
        self.current_velocity = 0.0
        return 0.0
