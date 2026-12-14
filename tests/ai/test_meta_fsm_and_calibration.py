import json
from pathlib import Path

import numpy as np
import pytest
from AI.calibration import AdaptiveGainController, CalibrationSession, HandCalibrationProfile
from AI.gestures.meta_fsm import MetaControlFSM, MetaState
from AI.hand_tracker import PrimaryHandTracker
from AI.note_engine import NoteEngine
from tests.ai.helpers import create_dummy_hand
from tests.touchpad.test_touchpad import create_mock_hand


def make_pose(pose="thumbs_up", wrist=(0.5, 0.7), palm=0.15):
    lm = np.zeros((21, 3), dtype=np.float32)
    xw, yw = wrist
    mcp_y = yw - palm
    lm[0] = [xw, yw, 0.0]
    lm[9] = [xw, mcp_y, 0.0]
    lm[5] = [xw - 0.03, mcp_y, 0.0]
    lm[6] = [xw - 0.03, mcp_y - palm * 0.4, 0.0]
    lm[10] = [xw, mcp_y - palm * 0.4, 0.0]
    lm[13] = [xw + 0.03, mcp_y, 0.0]
    lm[14] = [xw + 0.03, mcp_y - palm * 0.4, 0.0]
    lm[17] = [xw + 0.06, mcp_y, 0.0]
    lm[18] = [xw + 0.06, mcp_y - palm * 0.3, 0.0]
    lm[2] = [xw - 0.05, yw - palm * 0.2, 0.0]
    lm[3] = [xw - 0.06, yw - palm * 0.35, 0.0]

    for tip, pip_y in ((8, mcp_y - palm * 0.4), (12, mcp_y - palm * 0.4),
                       (16, mcp_y - palm * 0.4), (20, mcp_y - palm * 0.3)):
        x = lm[tip - 3][0]
        lm[tip] = [x, pip_y + 0.055, 0.0]

    if pose == "thumbs_up":
        lm[3] = [xw - 0.05, mcp_y - palm * 0.3, 0.0]
        lm[4] = [xw - 0.05, mcp_y - palm * 0.85, 0.0]
    elif pose == "fist":
        lm[3] = [xw - 0.02, mcp_y + 0.01, 0.0]
        lm[4] = [xw + 0.01, mcp_y + 0.03, 0.0]
    elif pose == "voice_call":
        lm[3] = [xw - 0.10, mcp_y + palm * 0.10, 0.0]
        lm[4] = [xw - 0.15, mcp_y - palm * 0.20, 0.0]
        lm[20] = [xw + 0.09, mcp_y - palm * 0.95, 0.0]
    elif pose == "pinch_closed":
        lm[8] = [xw - 0.03, mcp_y - palm * 0.9, 0.0]
        lm[12] = [xw, mcp_y - palm * 0.9, 0.0]
        lm[16] = [xw + 0.03, mcp_y - palm * 0.8, 0.0]
        lm[20] = [xw + 0.06, mcp_y - palm * 0.7, 0.0]
        lm[4] = lm[8] + [0.02, 0.0, 0.0]
    return lm


def test_meta_fsm_disjoint_poses_and_state_transitions():
    fsm = MetaControlFSM(mode_dwell_seconds=0.60, lock_dwell_seconds=0.70, voice_dwell_seconds=0.50, cooldown_seconds=1.0)
    two_finger = create_mock_hand()
    open_palm = create_dummy_hand(is_open=True)
    pinch = make_pose("pinch_closed")
    thumbs_up = make_pose("thumbs_up")
    fist = make_pose("fist")
    voice_call = make_pose("voice_call")

    # Never trigger on 2-finger, open palm, or pinch, and keep all 3 meta gestures mutually disjoint
    for pose in (two_finger, open_palm, pinch):
        assert not MetaControlFSM.is_thumbs_up_pose(pose)
        assert not MetaControlFSM.is_fist_pose(pose)
        assert not MetaControlFSM.is_voice_call_pose(pose)
    assert MetaControlFSM.is_thumbs_up_pose(thumbs_up) and not MetaControlFSM.is_voice_call_pose(thumbs_up)
    assert MetaControlFSM.is_fist_pose(fist) and not MetaControlFSM.is_voice_call_pose(fist)
    assert MetaControlFSM.is_voice_call_pose(voice_call)
    assert not MetaControlFSM.is_thumbs_up_pose(voice_call)
    assert not MetaControlFSM.is_fist_pose(voice_call)

    fist = make_pose("fist")
    thumb = make_pose("thumbs_up")
    timestamp = 0.0

    def hold(hand, frames):
        nonlocal timestamp
        events = []
        for _ in range(frames):
            result = fsm.update(hand, timestamp)
            timestamp += 1 / 30
            if result.changed:
                events.append(result.action)
        return events

    assert hold(thumb, 180) == ["MODE_TO_HIGHLIGHT"]
    assert hold(open_palm, 10) == []
    assert hold(voice_call, 180) == ["VOICE_TRIGGER"]
    assert fsm.state == MetaState.HIGHLIGHT
    assert hold(open_palm, 10) == []
    assert hold(fist, 180) == []  # Fist has no command in Highlight.
    assert fsm.state == MetaState.HIGHLIGHT
    assert hold(thumb, 180) == ["MODE_TO_READ"]
    assert hold(fist, 90) == []  # Pose-label change without releasing.
    hold(open_palm, 10)
    assert hold(fist, 180) == ["LOCK"]
    hold(open_palm, 10)
    assert hold(thumb, 180) == []  # Thumb has no command while locked.
    assert hold(voice_call, 180) == []  # Voice trigger is also blocked while locked.
    assert hold(fist, 180) == ["UNLOCK"]
    assert fsm.state == MetaState.READ
    assert hold(None, 20) == []
    assert hold(thumb, 90) == []  # Tracking loss cannot re-arm either command.


def test_folded_thumb_pointing_up_in_image_does_not_switch_mode():
    hand = make_pose("fist")
    # A bent thumb may project above the index MCP, while still inside the fist.
    hand[3, :2] = [.53, .55]
    hand[4, :2] = [.44, .51]
    assert not MetaControlFSM.is_thumbs_up_pose(hand)


@pytest.mark.parametrize(("name", "action"), [("fist", "LOCK"), ("thumb_up", "MODE_TO_HIGHLIGHT")])
def test_recorded_landmarks_with_jitter_and_brief_uncertain_frames(name, action):
    samples = json.loads(Path(__file__).with_name("meta_pose_samples.json").read_text(encoding="utf-8"))
    sample = samples[name]
    hand = np.array(sample["landmarks"])
    palm = np.linalg.norm(hand[9, :2] - hand[0, :2])
    fsm = MetaControlFSM()
    events = []
    for i in range(150):
        # A single neutral classification every 9 frames used to restart dwell.
        pose = hand.copy()
        if i % 9 == 8:
            for tip in (8, 12, 16, 20):
                pose[tip] = pose[0] + 1.4 * (pose[tip - 2] - pose[0])
        # Two alternating landmark estimates on the same stationary hand.
        pose[:, 1] += (-1) ** i * .022 * palm
        result = fsm.update(pose, i / 30, sample["aspect"])
        if result.changed:
            events.append((result.action, i / 30))
    assert len(events) == 1 and events[0][0] == action
    assert .6 <= events[0][1] <= 1.1


def test_meta_fsm_suppress_and_high_speed_motion_safety():
    fsm = MetaControlFSM()
    # Active drawing/scrolling suppresses dwell
    res = fsm.update(make_pose("fist"), 0.5, suppress=True)
    assert res.dwell_gesture is None
    # Rapid waving resets dwell
    fsm.update(make_pose("fist", wrist=(0.2, 0.7)), 1.0)
    res_fast = fsm.update(make_pose("fist", wrist=(0.5, 0.7)), 1.05)
    assert res_fast.dwell_gesture is None


def test_held_fist_requires_stable_open_hand_even_after_tracking_loss():
    fsm = MetaControlFSM()
    fist = make_pose("fist")
    opened = create_dummy_hand(is_open=True)
    sequence = [fist] * 160 + [None] * 10 + [opened] * 2 + [fist] * 50 + [opened] * 10 + [fist] * 160
    actions = [event.action for i, hand in enumerate(sequence)
               if (event := fsm.update(hand, i / 30)).changed]
    assert actions == ["LOCK", "UNLOCK"]


def test_slight_curl_and_folded_pinch_do_not_start_fist_dwell():
    hand = make_pose("fist")
    for tip in (8, 12, 16, 20):
        hand[tip] = hand[0] + 1.03 * (hand[tip - 2] - hand[0])
    pinch = make_pose("fist")
    pinch[8] = pinch[4]
    for pose in (hand, pinch):
        assert not MetaControlFSM.is_fist_pose(pose, aspect=4 / 3)


def test_wrong_calibration_pose_pauses_each_step_without_replacing_profile():
    session = CalibrationSession(step_duration=0.4)
    old = HandCalibrationProfile(pinch_on=.22, calibrated=True)
    session.start(old)
    opened = create_dummy_hand(is_open=True)
    pinch = make_pose("pinch_closed")
    timestamp = 0
    for step, (wrong, correct) in enumerate(((pinch, opened), (opened, pinch), (opened, create_mock_hand())), 1):
        for _ in range(40):
            status = session.update(wrong, timestamp)
            timestamp += .05
        assert status["step_index"] == step and status["step_progress"] == 0
        assert status["active"] and status["hand_detected"] and status["profile"] is None
        for _ in range(20):
            status = session.update(correct, timestamp)
            timestamp += .05
            if status["completed"] or status["step_index"] != step:
                break
    assert status["completed"] and old.pinch_on == .22


def test_calibration_retries_pinch_if_open_and_closed_samples_are_too_close():
    session = CalibrationSession(step_duration=.2)
    session.start(HandCalibrationProfile(pinch_on=.21, calibrated=True))
    opened = create_dummy_hand(is_open=True)
    opened[4] = opened[8] + [.54 * .15, 0, 0]
    weak_pinch = make_pose("pinch_closed")
    weak_pinch[4] = weak_pinch[8] + [.37 * .15, 0, 0]
    for i in range(3):
        status = session.update(opened, i * .11)
    assert status["step_index"] == 1  # Sufficient time but too few samples.
    assert session.update(opened, .33)["step_index"] == 2
    for i in range(5):
        status = session.update(weak_pinch, .5 + i * .06)
    assert status["active"] and status["step_index"] == 2
    assert status["step_progress"] == 0 and status["profile"] is None
    assert "Thử lại" in status["prompt"]


def test_note_engine_line_stabilization_and_unlock_on_vertical_stroke():
    engine = NoteEngine(line_stabilize=True)
    hand_open = make_pose("pinch_closed")
    hand_open[4] = hand_open[8] + [0.12, 0.0, 0.0]

    # Arm pinch
    engine.update(hand_open, 0.0)
    pinched = make_pose("pinch_closed")
    engine.update(pinched, 0.02)
    s0 = engine.update(pinched, 0.08)
    assert s0["state"] == "draw"

    # Horizontal sweep with vertical jitter -> triggers line lock and dampens vertical wobble
    y_vals = []
    for i in range(1, 10):
        x = 0.50 + i * 0.015
        jitter_y = 0.70 + (0.004 if i % 2 else -0.004)
        p = make_pose("pinch_closed", wrist=(x, jitter_y))
        out = engine.update(p, 0.08 + i * 0.03)
        y_vals.append(out["y"])
    assert out["line_locked"] is True
    assert max(y_vals) - min(y_vals) < 0.02

    # Intentional large vertical deflection breaks line lock for freehand circles
    deep_p = make_pose("pinch_closed", wrist=(0.65, 0.82))
    out_unlocked = engine.update(deep_p, 0.40)
    assert out_unlocked["line_locked"] is False


def test_calibration_session_and_adaptive_gain_controller():
    session = CalibrationSession(step_duration=0.4)
    session.start()

    open_h = create_dummy_hand(is_open=True, palm_length=0.20)
    pinch_h = make_pose("pinch_closed", palm=0.20)
    two_h = create_mock_hand(palm_len=0.20)

    t = 0.0
    # Step 1: Open palm
    for _ in range(15):
        st = session.update(open_h, t)
        t += 0.05
        if st["step_index"] == 2:
            break
    assert st["step_index"] == 2
    # Dropout pauses calibration smoothly without failure
    st_none = session.update(None, t)
    assert st_none["active"] is True and st_none["hand_detected"] is False
    t += 0.1

    # Step 2: Pinch
    for _ in range(15):
        st = session.update(pinch_h, t)
        t += 0.05
        if st["step_index"] == 3:
            break
    assert st["step_index"] == 3

    # Step 3: Two-finger
    completed_status = None
    for _ in range(15):
        st = session.update(two_h, t)
        t += 0.05
        if st["completed"]:
            completed_status = st
            break
    assert completed_status is not None
    profile = HandCalibrationProfile.from_dict(completed_status["profile"])
    assert profile.calibrated is True
    assert 0.18 <= profile.pinch_on <= 0.38
    assert profile.pinch_off >= profile.pinch_on + 0.10
    assert 0.07 <= profile.reference_palm_height <= 0.30

    # Adaptive Gain: Overshoot reduces gain; 4 consecutive rapid flicks boost gain
    ctrl = AdaptiveGainController(HandCalibrationProfile(gain_multiplier=1.0))
    # Big downward episode (240px)
    ctrl.update(-120.0, "SCROLLING", 0.0)
    ctrl.update(-120.0, "SCROLLING", 0.03)
    ctrl.update(0.0, "HOVER", 0.15)
    # Small upward correction within 0.85s (90px) -> Overshoot!
    ctrl.update(90.0, "SCROLLING", 0.30)
    changed, new_gain, kind = ctrl.update(0.0, "HOVER", 0.42)
    assert changed and kind == "overshoot_reduced" and new_gain < 1.0

    # 4 rapid same-direction flicks -> underscroll boost
    boosted = False
    for k in range(4):
        base_t = 1.0 + k * 0.4
        ctrl.update(-150.0, "SCROLLING", base_t)
        ch, g, kd = ctrl.update(0.0, "HOVER", base_t + 0.12)
        if ch:
            boosted = (kd == "underscroll_boosted" and g > new_gain)
    assert boosted


def test_kalman_tracker_follows_fast_hand_and_rejects_background_bystander():
    tracker = PrimaryHandTracker()

    def hand_dict(coords, label="Right", score=0.99):
        return {
            "handedness": label,
            "handedness_score": score,
            "landmarks": [dict(zip(("x", "y", "z"), map(float, p))) for p in coords],
        }

    # Foreground speaker hand (palm=0.16) moving quickly upward
    for i in range(5):
        t = i * 0.033
        y = 0.75 - i * 0.03
        fg = hand_dict(create_mock_hand(wrist=(0.5, y), palm_len=0.16))
        coords, _ = tracker.select([fg], t)
        assert coords is not None

    # Bystander walks behind foreground speaker (perspectively 0.4x smaller across all landmarks)
    bystander_coords = (create_mock_hand(wrist=(0.52, 0.62), palm_len=0.16) - [0.52, 0.62, 0.0]) * 0.4 + [0.52, 0.62, 0.0]
    bystander = hand_dict(bystander_coords)
    coords_bystander, changed = tracker.select([bystander], 5 * 0.033)
    assert coords_bystander is None and not changed

    # Real foreground hand reappears slightly further along predicted path -> matched smoothly!
    fg_reappear = hand_dict(create_mock_hand(wrist=(0.5, 0.56), palm_len=0.16))
    coords_ok, changed_ok = tracker.select([bystander, fg_reappear], 6 * 0.033)
    assert coords_ok is not None and not changed_ok
    assert tracker.palm_size == pytest.approx(0.16, abs=0.02)


def _rotate_hand_angle(hand: np.ndarray, angle_from_horizontal_deg: float) -> np.ndarray:
    """Rotate upright 90-deg pose around wrist so wrist->palm angle equals angle_from_horizontal_deg."""
    rotated = hand.copy()
    wrist = hand[0, :2].copy()
    theta = np.deg2rad(90.0 - angle_from_horizontal_deg)
    c, s = float(np.cos(theta)), float(np.sin(theta))
    rot = np.array([[c, -s], [s, c]], dtype=np.float32)
    rotated[:, :2] = (hand[:, :2] - wrist) @ rot.T + wrist
    return rotated


def test_fist_lock_requires_upright_hand_angle_between_85_and_95_degrees():
    fist = make_pose("fist")
    assert MetaControlFSM.is_fist_pose(fist) is True
    # Natural comfortable wrist angles (30°..150°) must all be accepted cleanly
    for deg in (45.0, 65.0, 86.0, 90.0, 94.0, 118.0):
        assert MetaControlFSM.is_fist_pose(_rotate_hand_angle(fist, deg)) is True, f"Natural fist at {deg}° should match"

    # Drooping / upside-down hand pointing downward must NOT lock
    assert MetaControlFSM.is_fist_pose(_rotate_hand_angle(fist, -45.0)) is False
    assert MetaControlFSM.is_fist_pose(_rotate_hand_angle(fist, -90.0)) is False

    # Open palm -> natural tilted fist locks smoothly and quickly (~0.45s)
    fsm = MetaControlFSM(lock_dwell_seconds=0.70)
    opened = create_dummy_hand(is_open=True)
    tilted_fist = _rotate_hand_angle(fist, 65.0)
    t = 0.0
    for _ in range(8):
        fsm.update(opened, t)
        t += 1 / 30
    locked_at = None
    start_fist = t
    for _ in range(30):
        res = fsm.update(tilted_fist, t)
        if res.changed and res.action == "LOCK":
            locked_at = t - start_fist
            break
        t += 1 / 30
    assert locked_at is not None and locked_at <= 0.55, f"Expected snappy open->fist lock, got {locked_at}"

    samples_path = Path(__file__).resolve().parent / "meta_pose_samples.json"
    samples = json.loads(samples_path.read_text(encoding="utf-8"))
    if "fist" in samples:
        fist_sample = samples["fist"]
        assert MetaControlFSM.is_fist_pose(
            np.asarray(fist_sample["landmarks"], dtype=np.float32),
            aspect=float(fist_sample.get("aspect", 1.0)),
        ) is True


def test_voice_call_phone_pose_natural_orientations_and_disjointness():
    voice = make_pose("voice_call")
    # Phone-to-ear pose is rotation-invariant across natural tilted orientations.
    for deg in (-90.0, -70.0, -45.0, 0.0, 45.0, 70.0):
        assert MetaControlFSM.is_voice_call_pose(_rotate_hand_angle(voice, deg)) is True

    # Extending the pinky naturally relaxes the shared ring-finger extensor slightly (~1.12x PIP).
    relaxed_ring = voice.copy()
    wrist = relaxed_ring[0]
    relaxed_ring[16] = wrist + 1.12 * (relaxed_ring[14] - wrist)
    assert MetaControlFSM.is_voice_call_pose(relaxed_ring) is True

    # Must stay disjoint from non-voice poses and recorded samples.
    for non_voice in (
        make_pose("fist"),
        make_pose("thumbs_up"),
        make_pose("pinch_closed"),
        create_dummy_hand(is_open=True),
        create_mock_hand(),
    ):
        assert MetaControlFSM.is_voice_call_pose(non_voice) is False

    samples_path = Path(__file__).resolve().parent / "meta_pose_samples.json"
    samples = json.loads(samples_path.read_text(encoding="utf-8"))
    for item in samples.values():
        assert MetaControlFSM.is_voice_call_pose(
            np.asarray(item["landmarks"], dtype=np.float32),
            aspect=float(item.get("aspect", 1.0)),
        ) is False
