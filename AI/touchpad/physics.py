"""Time-based touchpad motion. Output units are scroll pixels (positive = up)."""
import math
import time
import numpy as np
from AI.filters.one_euro import OneEuroFilter3D
from .fsm import TouchpadState


class KinematicsEngine:
    def __init__(self, deadzone=0.0012, gain=3000.0, gamma=1.15,
                 friction=0.86, min_flick_speed=0.08, stop_velocity=0.005,
                 reference_palm_height=0.15):
        self.deadzone = deadzone
        self.gain = gain
        self.gamma = gamma
        self.friction = friction  # Retention per 1/30 second, not per frame.
        self.min_flick_speed = min_flick_speed
        self.stop_velocity = stop_velocity
        self.reference_palm_height = reference_palm_height
        self.filter = OneEuroFilter3D(min_cutoff=6.0, beta=0.6)
        self.reset()

    def reset(self):
        self.filter.reset()
        self.last_y = None
        self.last_time = None
        self.current_velocity = 0.0
        self.inertia_velocity = 0.0
        self.is_in_inertia = False
        self.position = 0.0
        self.anchor = 0.0
        self.missing = False
        self.palm_height = None

    def _speed(self, velocity):
        # Calibrated at 30 Hz, integrated using the actual elapsed time.
        speed = self.gain * (1 / 30) ** (self.gamma - 1) * abs(velocity) ** self.gamma
        return math.copysign(min(speed, 2200.0), velocity)

    def _begin(self, y, now, palm_height):
        self.reset()
        self.last_y = y
        self.last_time = now
        self.palm_height = palm_height
        self.filter.filter(np.zeros((1, 3)), now)

    def process(self, contact_point, state, timestamp_sec=None, palm_height=None):
        now = time.perf_counter() if timestamp_sec is None else float(timestamp_sec)
        dt = now - self.last_time if self.last_time is not None else 0.0
        if self.last_time is not None and dt <= 0:
            return 0.0
        if dt > 0.2:
            self.reset()  # Never replay motion after a stalled camera.
            dt = 0.0
        self.last_time = now
        active = state in (TouchpadState.TOUCH_DOWN, TouchpadState.SCROLLING)
        if active:
            self.is_in_inertia = False
            self.inertia_velocity = 0.0
            if contact_point is None:
                # Keep the pose briefly, but do not invent or double-count motion.
                self.missing = True
                self.current_velocity = 0.0
                return 0.0
            point = np.asarray(contact_point, dtype=float)
            if point.shape != (3,) or not np.all(np.isfinite(point)):
                self.reset()
                return 0.0
            y = float(point[1])
            height = palm_height if palm_height is not None and palm_height > 0.02 else self.reference_palm_height
            if state == TouchpadState.TOUCH_DOWN or self.last_y is None or self.missing:
                self._begin(y, now, height)
                return 0.0

            # Normalize increments BEFORE filtering, avoiding two layers of smoothing.
            alpha_scale = 1 - math.exp(-dt / 0.08)
            self.palm_height += alpha_scale * (height - self.palm_height)
            scale = float(np.clip(self.reference_palm_height / self.palm_height, 0.5, 3.5))
            self.position += (y - self.last_y) * scale
            self.last_y = y
            smooth = float(self.filter.filter(np.array([[0, self.position, 0]]), now)[0, 1])

            # A spatial hysteresis band retains small movements across frames.
            distance = smooth - self.anchor
            motion = math.copysign(max(0.0, abs(distance) - self.deadzone), distance)
            self.anchor += motion
            velocity = motion / dt if dt > 0 else 0.0
            alpha_v = 1 - math.exp(-dt / 0.045)
            self.current_velocity += alpha_v * (velocity - self.current_velocity)
            if motion == 0:
                self.current_velocity = 0.0
            return self._speed(velocity) * dt

        if state == TouchpadState.LIFT_OFF:
            self.inertia_velocity = self.current_velocity if abs(self.current_velocity) >= self.min_flick_speed else 0.0
            max_velocity = (2200 / (self.gain * (1 / 30) ** (self.gamma - 1))) ** (1 / self.gamma)
            self.inertia_velocity = float(np.clip(self.inertia_velocity, -max_velocity, max_velocity))
            self.is_in_inertia = self.inertia_velocity != 0.0
            self.current_velocity = 0.0
            self.last_y = None
            self.filter.reset()

        if self.is_in_inertia and dt > 0:
            decay = -30 * math.log(self.friction)
            velocity = self.inertia_velocity
            effective_dt = min(dt, max(0.0, math.log(abs(velocity) / self.stop_velocity) / decay))
            delta = self._speed(velocity) * (-math.expm1(-decay * self.gamma * effective_dt)) / (decay * self.gamma)
            self.inertia_velocity *= math.exp(-decay * dt)
            if abs(self.inertia_velocity) <= self.stop_velocity:
                self.is_in_inertia = False
                self.inertia_velocity = 0.0
            return delta
        self.last_y = None
        self.current_velocity = 0.0
        return 0.0
