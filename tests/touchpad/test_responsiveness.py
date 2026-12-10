"""Regression tests use camera timestamps; no physical camera or OS scrolling."""
import numpy as np
import pytest
from AI.touchpad.physics import KinematicsEngine
from AI.touchpad.fsm import TouchpadFSM, TouchpadState as S
from AI.touchpad.pipeline import VirtualTouchpadPipeline
from tests.touchpad.test_touchpad import create_mock_hand


def point(y):
    return np.array([0.5, y, 0.0])


@pytest.mark.parametrize('speed', [0.02, 0.1, 0.5])
def test_scroll_distance_and_response_across_frame_rates(speed):
    totals = []
    for fps in (15, 30, 60):
        p = KinematicsEngine()
        p.process(point(.7), S.TOUCH_DOWN, 0)
        deltas = [p.process(point(.7 - speed * i / fps), S.SCROLLING, i / fps)
                  for i in range(1, fps + 1)]
        totals.append(sum(deltas))
        assert sum(deltas) < 0
        first_response = next(i / fps for i, d in enumerate(deltas, 1) if d)
        assert first_response <= (0.15 if speed == 0.02 else 0.067)
    assert max(abs(t) for t in totals) / min(abs(t) for t in totals) < 1.06


def test_retouch_stationary_has_no_phantom_motion():
    p = KinematicsEngine()
    p.process(point(.5), S.TOUCH_DOWN, 0)
    p.process(point(.4), S.SCROLLING, .033)
    p.process(None, S.LIFT_OFF, .066)
    p.process(point(.8), S.TOUCH_DOWN, .1)
    assert not p.is_in_inertia
    assert all(p.process(point(.8), S.SCROLLING, .1 + i / 30) == 0 for i in range(1, 31))


def test_inertia_matches_elapsed_time_not_number_of_frames():
    totals = []
    for fps in (15, 30, 60):
        p = KinematicsEngine()
        p.last_time = 0
        p.is_in_inertia = True
        p.inertia_velocity = .5
        totals.append(sum(p.process(None, S.HOVER, i / fps) for i in range(1, fps + 1)))
    assert totals == pytest.approx([totals[0]] * 3, rel=1e-6)


def test_dropout_and_recovery_never_replay_missing_motion():
    p = KinematicsEngine()
    p.process(point(.6), S.TOUCH_DOWN, 0)
    assert p.process(point(.55), S.SCROLLING, .033) < 0
    assert p.process(point(.48), S.SCROLLING, .066) < 0
    coast_delta = p.process(None, S.SCROLLING, .099)
    assert coast_delta < 0
    assert p.is_coasting is True
    assert p.process(point(.48), S.SCROLLING, .133) == 0
    assert p.process(point(.48), S.SCROLLING, .166) == 0
    assert p.process(point(.47), S.SCROLLING, .199) < 0


def test_stationary_jitter_does_not_drift():
    p = KinematicsEngine()
    p.process(point(.5), S.TOUCH_DOWN, 0)
    rng = np.random.default_rng(42)
    deltas = [p.process(point(.5 + rng.uniform(-.001, .001)), S.SCROLLING, i / 60)
              for i in range(1, 301)]
    assert sum(abs(d) for d in deltas) == 0


def test_stall_and_duplicate_timestamps_do_not_jump():
    p = KinematicsEngine()
    p.process(point(.5), S.TOUCH_DOWN, 0)
    p.process(point(.48), S.SCROLLING, .033)
    assert p.process(point(.1), S.SCROLLING, .033) == 0
    assert p.process(point(.1), S.SCROLLING, 1) == 0
    assert p.process(point(.1), S.SCROLLING, 1.033) == 0


@pytest.mark.parametrize('fps', [15, 30, 60])
def test_pose_holdover_uses_elapsed_time(fps):
    fsm = TouchpadFSM()
    hand = create_mock_hand()
    fsm.update(hand, 0)
    fsm.update(hand, 1 / fps)
    last = 1 / fps
    assert fsm.update(None, last + .10) == S.SCROLLING
    assert fsm.update(None, last + .18) == S.LIFT_OFF


def test_full_pipeline_has_no_motion_on_retouch():
    pipeline = VirtualTouchpadPipeline(enable_scrolling=False)
    frame = np.zeros((120, 160, 3), dtype=np.uint8)
    def step(hand, t):
        return pipeline.process_frame(frame, hand, t, render_hud=False)[2]
    step(create_mock_hand(wrist=(.5, .7)), 0)
    assert step(create_mock_hand(wrist=(.5, .65)), .033) < 0
    step(create_mock_hand(index_extended=False, middle_extended=False), .066)
    step(create_mock_hand(wrist=(.5, .8)), .1)
    assert step(create_mock_hand(wrist=(.5, .8)), .133) == 0
