"""Keep the controlling hand stable when detector output order changes."""
import math
import numpy as np


class PrimaryHandTracker:
    """Locks onto a primary hand with a 4D constant-velocity Kalman filter and scale gate."""

    def __init__(
        self,
        lost_seconds=0.15,
        max_distance=0.35,
        continuity_seconds=0.55,
        scale_min_ratio=0.52,
        scale_max_ratio=1.90,
    ):
        self.lost_seconds = float(lost_seconds)
        self.max_distance = float(max_distance)
        self.continuity_seconds = float(continuity_seconds)
        self.scale_min_ratio = float(scale_min_ratio)
        self.scale_max_ratio = float(scale_max_ratio)
        self.reset()

    def reset(self):
        self.center = None
        self.label = None
        self.last_seen = None
        self.palm_size = None
        self._x = None  # [cx, cy, vx, vy]
        self._P = None  # 4x4 state covariance

    @staticmethod
    def coordinates(hand):
        return np.array([[p["x"], p["y"], p["z"]] for p in hand["landmarks"]], dtype=np.float32)

    @staticmethod
    def _hand_palm_size(coords: np.ndarray) -> float:
        d09 = float(np.linalg.norm(coords[9, :2] - coords[0, :2]))
        d517 = float(np.linalg.norm(coords[17, :2] - coords[5, :2]))
        return max(d09, d517, 0.03)

    @property
    def velocity(self) -> np.ndarray:
        if self._x is None:
            return np.zeros(2, dtype=np.float64)
        return self._x[2:4].copy()

    @property
    def predicted_center(self):
        if self._x is None:
            return None
        return self._x[:2].copy()

    def _predict_state(self, dt: float) -> tuple[np.ndarray, np.ndarray]:
        dt = max(0.0, float(dt))
        damp = math.exp(-1.8 * dt)
        eff_dt = (1.0 - damp) / 1.8 if dt > 1e-6 else 0.0
        F = np.array(
            [
                [1.0, 0.0, eff_dt, 0.0],
                [0.0, 1.0, 0.0, eff_dt],
                [0.0, 0.0, damp, 0.0],
                [0.0, 0.0, 0.0, damp],
            ],
            dtype=np.float64,
        )
        pos_q = 0.0005 + 0.04 * dt * dt
        vel_q = 0.02 + 3.0 * dt
        Q = np.diag([pos_q, pos_q, vel_q, vel_q])
        x_pred = F @ self._x
        P_pred = F @ self._P @ F.T + Q
        return x_pred, P_pred

    def _adaptive_gate(self, dt: float) -> float:
        vel_mag = float(np.linalg.norm(self._x[2:4])) if self._x is not None else 0.0
        return min(
            0.58,
            self.max_distance + min(0.23, 0.35 * max(vel_mag, 0.5) * dt + 0.08 * min(vel_mag, 2.0)),
        )

    def _candidate_allowed(self, hand: dict, dist: float, single_candidate: bool, gate: float) -> bool:
        if hand.get("handedness") == self.label or hand.get("handedness_score", 0) < 0.85:
            return dist <= gate
        return bool(single_candidate and dist <= 0.24)

    def _init_kalman(self, center: np.ndarray) -> None:
        self._x = np.array([float(center[0]), float(center[1]), 0.0, 0.0], dtype=np.float64)
        self._P = np.diag([0.002, 0.002, 0.25, 0.25])

    def _update_kalman(self, center: np.ndarray, dt: float) -> None:
        if self._x is None:
            self._init_kalman(center)
            return
        x_pred, P_pred = self._predict_state(dt)
        H = np.array([[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0]], dtype=np.float64)
        R = np.diag([0.0004, 0.0004])
        z = np.array([float(center[0]), float(center[1])], dtype=np.float64)
        y = z - H @ x_pred
        S = H @ P_pred @ H.T + R
        K = P_pred @ H.T @ np.linalg.inv(S)
        self._x = x_pred + K @ y
        I = np.eye(4, dtype=np.float64)
        self._P = (I - K @ H) @ P_pred

    def _scale_ok(self, cand_palm: float) -> bool:
        if self.palm_size is None or self.palm_size <= 0.0:
            return True
        ratio = cand_palm / self.palm_size
        return self.scale_min_ratio <= ratio <= self.scale_max_ratio

    def select(self, hands, timestamp):
        """Return (landmarks or None, identity_changed). Never blend two hands."""
        candidates = []
        for hand in hands:
            coords = self.coordinates(hand)
            if coords.shape == (21, 3) and np.all(np.isfinite(coords)):
                center = (coords[0, :2] + coords[9, :2]) / 2.0
                palm = self._hand_palm_size(coords)
                candidates.append((hand, coords, center, palm))

        dt = max(0.0, float(timestamp) - self.last_seen) if self.last_seen is not None else 0.0
        gate = self._adaptive_gate(dt)
        single_candidate = len(candidates) == 1
        pred_center = self.center
        if self._x is not None and self.last_seen is not None:
            x_pred, _ = self._predict_state(dt)
            pred_center = x_pred[:2].astype(np.float32)

        expired = self.last_seen is not None and (timestamp - self.last_seen) > self.lost_seconds
        # Preserve a spatially & scale-matched hand across continuity_seconds even at low FPS or fast motion.
        if expired and (timestamp - self.last_seen) <= self.continuity_seconds and pred_center is not None:
            continuous = any(
                self._scale_ok(palm)
                and self._candidate_allowed(hand, float(np.linalg.norm(center - pred_center)), single_candidate, gate)
                for hand, _, center, palm in candidates
            )
            if continuous:
                expired = False

        if expired:
            self.reset()
            pred_center = None

        if not candidates:
            return None, expired

        if self.center is not None:
            ref_center = pred_center if pred_center is not None else self.center
            matches = []
            for c in candidates:
                if not self._scale_ok(c[3]):
                    continue
                dist = float(np.linalg.norm(c[2] - ref_center))
                if self._candidate_allowed(c[0], dist, single_candidate, gate):
                    matches.append((dist, c))
            if not matches:
                return None, False
            _, choice = min(matches, key=lambda item: item[0])
            changed = False
        else:
            choice = max(candidates, key=lambda c: c[0].get("handedness_score", 0))
            changed = True

        hand, coords, center, palm = choice
        self.center = center
        if changed or self.label is None:
            self.label = hand.get("handedness")
        if changed or self.palm_size is None:
            self.palm_size = palm
            self._init_kalman(center)
        else:
            self.palm_size = 0.7 * self.palm_size + 0.3 * palm
            self._update_kalman(center, dt)
        self.last_seen = timestamp
        return coords, changed
