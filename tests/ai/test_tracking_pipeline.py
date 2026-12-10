import numpy as np
import pytest
from AI.hand_tracker import PrimaryHandTracker
from AI.filters.one_euro import OneEuroFilter3D
from AI.gestures.fsm import GestureFSM, GestureAction
from tests.ai.helpers import create_dummy_hand


def hand(x, label):
    return {'handedness': label, 'handedness_score': .99,
            'landmarks': [dict(zip(('x', 'y', 'z'), p)) for p in create_dummy_hand(x, .5)]}


def test_primary_hand_survives_reordering_and_waits_before_switch():
    tracker = PrimaryHandTracker()
    right, left = hand(.3, 'Right'), hand(.7, 'Left')
    first, changed = tracker.select([right, left], 0)
    assert changed
    second, changed = tracker.select([left, right], .033)
    np.testing.assert_array_equal(first, second)
    assert not changed
    assert tracker.select([left], .066) == (None, False)
    third, changed = tracker.select([left], .2)
    assert changed and third[0, 0] == pytest.approx(.7)


@pytest.mark.parametrize('direction', [-1, 1])
def test_filtered_swipe_after_stationary_lead_in(direction):
    fsm, filt = GestureFSM(), OneEuroFilter3D()
    actions = []
    for i in range(30):
        t = i / 30
        x = .5 + direction * min(.18, max(0, t - .3) * 1.8)
        action = fsm.update(filt.filter(create_dummy_hand(x, .5), t), t)
        if action != GestureAction.NONE:
            actions.append((t, action))
    expected = GestureAction.SWIPE_RIGHT if direction == 1 else GestureAction.SWIPE_LEFT
    assert len(actions) == 1 and actions[0][1] == expected
    assert actions[0][0] <= .5


@pytest.mark.parametrize('filtered', [False, True])
def test_motion_from_first_detection_cannot_arm_swipe(filtered):
    for speed in (.48, .5, .9, 1.5):
        fsm, filt = GestureFSM(), OneEuroFilter3D()
        for i in range(15):
            t = i / 30
            coords = create_dummy_hand(.2 + speed * t, .5)
            if filtered:
                coords = filt.filter(coords, t)
            assert fsm.update(coords, t) == GestureAction.NONE


@pytest.mark.parametrize('fps', [6, 10, 30])
@pytest.mark.parametrize('direction', [-1, 1])
def test_slow_camera_keeps_same_hand_and_scrolls_both_directions(fps, direction):
    from AI.touchpad.pipeline import VirtualTouchpadPipeline
    from tests.touchpad.test_touchpad import create_mock_hand
    tracker = PrimaryHandTracker()
    pipeline = VirtualTouchpadPipeline(enable_scrolling=False)
    frame = np.zeros((120, 160, 3), dtype=np.uint8)
    resets, total = 0, 0.0
    for i in range(fps + 1):
        coords = create_mock_hand(wrist=(.5, .65 + direction * .1 * i / fps))
        hands = [{'handedness': 'Right', 'handedness_score': .99,
                  'landmarks': [dict(zip(('x', 'y', 'z'), p)) for p in coords]}]
        primary, changed = tracker.select(hands, i / fps)
        if changed:
            resets += 1
            pipeline.reset()
        _, _, delta = pipeline.process_frame(frame, primary, i / fps, render_hud=False)
        total += delta
    assert resets == 1
    assert direction * total > 100


def test_primary_hand_tracker_survives_fast_vertical_flick_and_handedness_flip():
    from tests.touchpad.test_touchpad import create_mock_hand
    tracker = PrimaryHandTracker()

    def mock_dict(y, label="Right", score=0.99, x=0.5):
        coords = create_mock_hand(wrist=(x, y), palm_len=0.15)
        return {
            "handedness": label,
            "handedness_score": score,
            "landmarks": [dict(zip(("x", "y", "z"), map(float, p))) for p in coords],
        }

    # Establish fast upward flick velocity
    for i, y in enumerate([0.86, 0.78, 0.70]):
        coords, changed = tracker.select([mock_dict(y)], i * 0.033)
        assert coords is not None
        assert changed is (i == 0)

    # Dropped frame gap (dt=0.10s) with large displacement (0.70 -> 0.34) remains locked via adaptive gate
    coords_jump, changed_jump = tracker.select([mock_dict(0.34)], 0.166)
    assert coords_jump is not None and not changed_jump

    # Single-hand motion-blur handedness flip ("Right" -> "Left") near predicted path preserves lock & label
    coords_flip, changed_flip = tracker.select([mock_dict(0.28, label="Left", score=0.92)], 0.199)
    assert coords_flip is not None and not changed_flip
    assert tracker.label == "Right"

    # Distant opposite hand (two hands or far swap) is still rejected
    coords_far, changed_far = tracker.select([mock_dict(0.75, label="Left", score=0.95, x=0.2)], 0.232)
    assert coords_far is None and not changed_far
