"""Keep the controlling hand stable when detector output order changes."""
import numpy as np


class PrimaryHandTracker:
    def __init__(self, lost_seconds=0.15, max_distance=0.22):
        self.lost_seconds = lost_seconds
        self.max_distance = max_distance
        self.reset()

    def reset(self):
        self.center = None
        self.label = None
        self.last_seen = None

    @staticmethod
    def coordinates(hand):
        return np.array([[p['x'], p['y'], p['z']] for p in hand['landmarks']], dtype=np.float32)

    def select(self, hands, timestamp):
        """Return (landmarks or None, identity_changed). Never blend two hands."""
        candidates = []
        for hand in hands:
            coords = self.coordinates(hand)
            if coords.shape == (21, 3) and np.all(np.isfinite(coords)):
                candidates.append((hand, coords, (coords[0, :2] + coords[9, :2]) / 2))
        expired = self.last_seen is not None and timestamp - self.last_seen > self.lost_seconds
        # A slow camera is not a missing hand. Preserve a spatially matched hand
        # across a normal inference interval; still expire unmatched/absent hands.
        if expired and timestamp - self.last_seen <= 0.20:
            continuous = any(
                hand.get('handedness') == self.label
                and np.linalg.norm(center - self.center) <= self.max_distance
                for hand, _, center in candidates
            )
            if continuous:
                expired = False
        if expired:
            self.reset()
        if not candidates:
            return None, expired
        if self.center is not None:
            matches = [c for c in candidates if c[0].get('handedness') == self.label
                       or c[0].get('handedness_score', 0) < 0.8]
            if not matches:
                return None, False
            choice = min(matches, key=lambda c: float(np.linalg.norm(c[2] - self.center)))
            if np.linalg.norm(choice[2] - self.center) > self.max_distance:
                return None, False
            changed = False
        else:
            choice = max(candidates, key=lambda c: c[0].get('handedness_score', 0))
            changed = True
        hand, coords, self.center = choice
        self.label = hand.get('handedness')
        self.last_seen = timestamp
        return coords, changed
