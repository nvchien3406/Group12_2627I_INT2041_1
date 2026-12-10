import numpy as np
import pytest
from AI.touchpad.fsm import TouchpadFSM, TouchpadState as S
from AI.touchpad.physics import KinematicsEngine
from AI.touchpad.pipeline import VirtualTouchpadPipeline
from tests.touchpad.test_touchpad import create_mock_hand


def point(y):
    return np.array([0.5, y, 0.0])


def test_cd_gain_acceleration_curve_scales_superlinearly():
    p = KinematicsEngine()
    slow_speed = abs(p._speed(0.15))
    fast_speed = abs(p._speed(1.50))
    # Gain accelerates smoothly: 10x hand velocity yields >> 10x scroll speed before cap.
    assert fast_speed / slow_speed > 20.0
    assert abs(p._speed(10.0)) <= p.max_speed + 1e-9


def test_occlusion_coasting_continues_scroll_and_hands_off_to_inertia():
    pipeline = VirtualTouchpadPipeline(enable_scrolling=False)
    frame = np.zeros((240, 320, 3), dtype=np.uint8)
    for i, y in enumerate([0.75, 0.71, 0.67, 0.63]):
        _, state, _ = pipeline.process_frame(frame, create_mock_hand(wrist=(0.5, y)), i * 0.033, render_hud=False)
    assert state == S.SCROLLING

    # Dropout keeps scrolling smoothly without halting
    _, state_drop1, delta_drop1 = pipeline.process_frame(frame, None, 4 * 0.033, render_hud=False)
    assert state_drop1 == S.SCROLLING
    assert delta_drop1 < 0.0
    assert pipeline.physics.is_coasting is True

    _, state_drop2, delta_drop2 = pipeline.process_frame(frame, None, 5 * 0.033, render_hud=False)
    assert state_drop2 == S.SCROLLING
    assert delta_drop2 < 0.0
    assert abs(delta_drop2) < abs(delta_drop1)

    # Exiting frame past holdover_seconds hands remaining coasting velocity into inertia
    _, state_lift, _ = pipeline.process_frame(frame, None, 4 * 0.033 + 0.20, render_hud=False)
    assert state_lift == S.LIFT_OFF
    assert pipeline.physics.is_in_inertia is True


def test_momentum_stacking_on_rapid_same_direction_flicks_and_reverse_brake():
    p = KinematicsEngine(min_flick_speed=0.05)

    # Flick 1 upward
    p.process(point(0.70), S.TOUCH_DOWN, 0.00)
    p.process(point(0.62), S.SCROLLING, 0.033)
    p.process(point(0.54), S.SCROLLING, 0.066)
    p.process(None, S.LIFT_OFF, 0.099)
    vel_after_first = abs(p.inertia_velocity)
    assert vel_after_first > 0.2

    # Same-direction Flick 2 quickly stacks momentum
    p.process(point(0.70), S.TOUCH_DOWN, 0.14)
    p.process(point(0.62), S.SCROLLING, 0.173)
    p.process(point(0.54), S.SCROLLING, 0.206)
    p.process(None, S.LIFT_OFF, 0.239)
    vel_after_second = abs(p.inertia_velocity)
    assert vel_after_second > vel_after_first

    # Opposite movement immediately clears prior momentum and brakes
    p.process(point(0.50), S.TOUCH_DOWN, 0.28)
    assert p.is_in_inertia is False
    p.process(point(0.56), S.SCROLLING, 0.313)
    assert p._saved_inertia_velocity == 0.0


def test_distance_invariance_with_hill_cd_gain():
    p = KinematicsEngine(reference_palm_height=0.15)
    p.process(point(0.60), S.TOUCH_DOWN, 0.0, palm_height=0.15)
    d_near = p.process(point(0.54), S.SCROLLING, 0.033, palm_height=0.15)

    p.reset()
    p.process(point(0.60), S.TOUCH_DOWN, 0.0, palm_height=0.075)
    d_far = p.process(point(0.57), S.SCROLLING, 0.033, palm_height=0.075)

    assert d_near < 0 and d_far < 0
    assert pytest.approx(d_near, rel=0.05) == d_far


def test_inertia_time_invariance_across_frame_rates():
    totals = []
    for fps in (15, 30, 60):
        p = KinematicsEngine()
        p.last_time = 0.0
        p.is_in_inertia = True
        p.inertia_velocity = -0.9
        totals.append(sum(p.process(None, S.HOVER, i / fps) for i in range(1, fps * 2 + 1)))
    assert totals[0] < 0
    assert totals == pytest.approx([totals[0]] * 3, rel=1e-6)


def test_single_zero_motion_frame_decays_smoothly_without_zero_snap():
    p = KinematicsEngine()
    p.process(point(0.60), S.TOUCH_DOWN, 0.0)
    p.process(point(0.54), S.SCROLLING, 0.033)
    p.process(point(0.48), S.SCROLLING, 0.066)
    vel_before_pause = abs(p.current_velocity)
    assert vel_before_pause > 0.0

    # A single stationary frame inside deadzone (motion == 0.0) must decay smoothly, not snap to 0.
    p.process(point(0.48), S.SCROLLING, 0.099)
    vel_after_pause = abs(p.current_velocity)
    assert 0.0 < vel_after_pause < vel_before_pause

    p.process(None, S.LIFT_OFF, 0.132)
    assert p.is_in_inertia is True


def test_fsm_stale_cutoff_transitions_via_lift_off_not_idle():
    fsm = TouchpadFSM()
    hand = create_mock_hand(wrist=(0.5, 0.6), index_extended=True, middle_extended=True, ring_curled=True, pinky_curled=True)
    assert fsm.update(hand, 0.0) == S.TOUCH_DOWN
    assert fsm.update(hand, 0.03) == S.SCROLLING
    assert fsm.update(hand, 0.06) == S.SCROLLING
    # Jump past stale_cutoff with hand missing -> routes through LIFT_OFF to preserve inertia
    assert fsm.update(None, 0.36) == S.LIFT_OFF


def test_fast_scroll_survives_single_finger_blur_and_pitch_foreshortening():
    pipeline = VirtualTouchpadPipeline(enable_scrolling=False)
    frame = np.zeros((480, 640, 3), dtype=np.uint8)

    for i, y in enumerate([0.78, 0.74, 0.70]):
        _, st, _ = pipeline.process_frame(frame, create_mock_hand(wrist=(0.5, y)), i * 0.033, render_hud=False)
    assert st == S.SCROLLING

    # Single finger slightly foreshortened/blurred (middle tip at 0.94 * d_pip) keeps SCROLLING
    hand_blur = create_mock_hand(wrist=(0.5, 0.65))
    d_mid_pip = float(np.linalg.norm(hand_blur[10][:2] - hand_blur[0][:2]))
    hand_blur[12, 1] = hand_blur[0, 1] - d_mid_pip * 0.94
    _, st_blur, d_blur = pipeline.process_frame(frame, hand_blur, 3 * 0.033, render_hud=False)
    assert st_blur == S.SCROLLING
    assert d_blur < 0.0

    # Both fingers mildly pitched (0.96 * d_pip >= 0.90) holdover instead of immediate LIFT_OFF
    hand_pitch = create_mock_hand(wrist=(0.5, 0.61))
    d_idx_pip = float(np.linalg.norm(hand_pitch[6][:2] - hand_pitch[0][:2]))
    d_mid_pip = float(np.linalg.norm(hand_pitch[10][:2] - hand_pitch[0][:2]))
    hand_pitch[8, 1] = hand_pitch[0, 1] - d_idx_pip * 0.96
    hand_pitch[12, 1] = hand_pitch[0, 1] - d_mid_pip * 0.96
    _, st_pitch, _ = pipeline.process_frame(frame, hand_pitch, 4 * 0.033, render_hud=False)
    assert st_pitch == S.SCROLLING

    # Intentional full curl (< 0.90 * d_pip) triggers immediate LIFT_OFF
    hand_curled = create_mock_hand(wrist=(0.5, 0.61), index_extended=False, middle_extended=False)
    _, st_curl, _ = pipeline.process_frame(frame, hand_curled, 5 * 0.033, render_hud=False)
    assert st_curl == S.LIFT_OFF


def test_jittery_camera_timestamps_produce_smooth_scroll_deltas():
    p = KinematicsEngine()
    p.process(point(0.80), S.TOUCH_DOWN, 0.0)
    t = 0.0
    dts = [0.018, 0.048] * 8
    speeds = []
    for idx, dt in enumerate(dts):
        t += dt
        delta = p.process(point(0.80 - 0.50 * t), S.SCROLLING, t)
        if idx >= 4:
            speeds.append(abs(delta) / dt)
    assert min(speeds) > 0.0
    assert max(speeds) / min(speeds) < 1.35
