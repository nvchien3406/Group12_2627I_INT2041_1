import numpy as np
from fastapi.testclient import TestClient
from Backend.camera.runtime import CameraRuntime
from Backend.main import create_app
from tests.ai.test_meta_fsm_and_calibration import make_pose
from tests.backend.helpers import make_service, start, wait_state
from tests.touchpad.test_touchpad import create_mock_hand


def detected(coords):
    return [{
        "index": 0,
        "handedness": "Right",
        "handedness_score": 0.99,
        "landmarks": [{"x": float(p[0]), "y": float(p[1]), "z": float(p[2])} for p in coords],
    }]


def test_runtime_hands_free_mode_switch_lock_and_mode_aware_hud():
    runtime = CameraRuntime()
    events = []
    runtime.add_gesture_listener(events.append)
    frame = np.zeros((480, 640, 3), dtype=np.uint8)

    # 1. Thumbs-up dwell transitions READ -> HIGHLIGHT ("note")
    for i in range(25):
        runtime._process_input(detected(make_pose("thumbs_up")), i * 0.03, frame)
    assert any(e.get("type") == "META" and e.get("action") == "MODE_TO_HIGHLIGHT" for e in events)
    assert runtime.snapshot()["interaction_mode"] == "note"

    # HUD in Highlight mode uses note banner and zero Touchpad text error
    hud_note = runtime.touchpad_hud.draw_mode_hud(
        frame=frame,
        interaction_mode="note",
        locked=False,
        box=None,
        state=runtime.touchpad_state,
        contact_point=None,
        scroll_velocity=0.0,
        is_inertia=False,
        note_sample={"state": "draw", "x": 0.5, "y": 0.5, "armed": True, "line_locked": True},
        dwell_gesture="VOICE_CALL",
        dwell_progress=0.6,
        hand_center=(0.5, 0.5),
        fps=30.0,
    )
    assert hud_note.shape == frame.shape

    # After a mode switch, open hand briefly to re-arm, verify VOICE_TRIGGER in HIGHLIGHT,
    # then confirm FIST is ignored in HIGHLIGHT and only locks from READ.
    from tests.ai.helpers import create_dummy_hand
    opened = detected(create_dummy_hand(center_y=.625))
    for i in range(10):
        runtime._process_input(opened, 1.4 + i * .03, frame)
    events.clear()
    for i in range(25):
        runtime._process_input(detected(make_pose("voice_call")), 1.8 + i * 0.03, frame)
    assert any(e.get("type") == "META" and e.get("action") == "VOICE_TRIGGER" for e in events)
    assert runtime.snapshot()["meta_state"] == "HIGHLIGHT"

    for i in range(10):
        runtime._process_input(opened, 2.6 + i * .03, frame)
    events.clear()
    for i in range(30):
        runtime._process_input(detected(make_pose("fist")), 3.0 + i * 0.03, frame)
    assert not any(e["type"] == "META" and e["action"] == "LOCK" for e in events)
    assert runtime.snapshot()["meta_state"] == "HIGHLIGHT"
    for i in range(40):
        runtime._process_input(detected(make_pose("thumbs_up")), 4.0 + i * .03, frame)
    assert runtime.snapshot()["meta_state"] == "READ"
    for i in range(10):
        runtime._process_input(opened, 5.3 + i * .03, frame)
    for i in range(180):
        runtime._process_input(detected(make_pose("fist")), 5.7 + i * .03, frame)
    assert any(e.get("type") == "META" and e.get("action") == "LOCK" for e in events)
    assert runtime.snapshot()["locked"] is True

    events.clear()
    runtime._process_input(detected(create_mock_hand(wrist=(0.5, 0.6))), 12.0, frame)
    assert not any(e.get("type") in ("SCROLL", "NOTE", "GESTURE") for e in events)

    hud_locked = runtime.touchpad_hud.draw_mode_hud(
        frame=frame,
        interaction_mode="read",
        locked=True,
        box=None,
        state=runtime.touchpad_state,
        contact_point=None,
        scroll_velocity=0.0,
        is_inertia=False,
        dwell_gesture="FIST",
        dwell_progress=0.5,
        hand_center=(0.5, 0.5),
    )
    assert hud_locked.shape == frame.shape


def test_calibrated_pinch_takes_priority_from_its_first_frame():
    runtime = CameraRuntime()
    runtime.set_interaction("note", "pinch-test", 1)
    runtime.apply_calibration_profile({"pinch_on": .38, "pinch_off": .55})
    frame = np.zeros((200, 200, 3), dtype=np.uint8)
    opened = make_pose("pinch_closed")
    opened[4] = opened[8] + [.12, 0, 0]
    runtime._process_input(detected(opened), 0, frame)
    # This deliberately ambiguous pose passes the fist geometry but also falls
    # inside this user's personalized pinch threshold.
    hand = make_pose("fist")
    assert runtime.meta_fsm.is_fist_pose(hand)
    for i in range(1, 40):
        runtime._process_input(detected(hand), i / 30, frame)
        assert runtime.last_meta_update.dwell_gesture is None
    assert runtime.note_engine.drawing and not runtime.locked


def test_lock_and_calibration_rest_endpoints():
    with TestClient(create_app(make_service())) as client:
        session = start(client)
        wait_state(client, session, "running")

        # Lock / Unlock
        r_lock = client.post(f"/api/camera/{session}/lock", json={"locked": True})
        assert r_lock.status_code == 200 and r_lock.json()["locked"] is True
        r_unlock = client.post(f"/api/camera/{session}/lock", json={"locked": False})
        assert r_unlock.status_code == 200 and r_unlock.json()["locked"] is False

        # Calibration start -> cancel -> apply custom profile -> reset
        r_start = client.post(f"/api/camera/{session}/calibration/start")
        assert r_start.status_code == 200 and r_start.json()["calibration"]["active"] is True

        r_cancel = client.post(f"/api/camera/{session}/calibration/cancel")
        assert r_cancel.status_code == 200 and r_cancel.json()["calibration"]["active"] is False

        r_apply = client.post(f"/api/camera/{session}/calibration/profile", json={
            "pinch_on": 0.24,
            "pinch_off": 0.42,
            "gain_multiplier": 1.25,
            "calibrated": True,
        })
        assert r_apply.status_code == 200
        assert r_apply.json()["gain_multiplier"] == 1.25
        assert r_apply.json()["calibration"]["profile"]["pinch_on"] == 0.24

        r_get = client.get(f"/api/camera/{session}/calibration")
        assert r_get.status_code == 200 and r_get.json()["profile"]["calibrated"] is True

        r_reset = client.post(f"/api/camera/{session}/calibration/reset")
        assert r_reset.status_code == 200
        assert r_reset.json()["calibration"]["profile"]["calibrated"] is False
        assert r_reset.json()["gain_multiplier"] == 1.0

        assert client.post("/api/camera/missing/lock", json={"locked": True}).status_code == 404
        client.post(f"/api/camera/{session}/stop")


def test_hand_exit_preserves_coasting_and_inertia_through_runtime():
    runtime = CameraRuntime()
    events = []
    runtime.add_gesture_listener(events.append)
    frame = np.zeros((480, 640, 3), dtype=np.uint8)

    # Fast upward two-finger scroll
    for i, y in enumerate([0.75, 0.70, 0.65, 0.60]):
        runtime._process_input(detected(create_mock_hand(wrist=(0.5, y))), i * 0.03, frame)

    # Hand completely leaves the frame past PrimaryHandTracker.lost_seconds (0.15s) ->
    # must finish coasting, enter LIFT_OFF, and continue inertial gliding rather than resetting to 0.
    events.clear()
    for t in [0.12, 0.15, 0.25, 0.29, 0.33]:
        runtime._process_input([], t, frame)

    scroll_evs = [e for e in events if e.get("type") == "SCROLL"]
    assert any(e["state"] == "LIFT_OFF" for e in scroll_evs), scroll_evs
    assert runtime.touchpad_physics.is_in_inertia is True
    assert any(e["scroll_delta"] < 0 for e in scroll_evs if e["state"] in ("HOVER", "IDLE", "LIFT_OFF")), scroll_evs


def test_hand_reentry_with_open_palm_preserves_active_inertia_through_runtime():
    runtime = CameraRuntime()
    events = []
    runtime.add_gesture_listener(events.append)
    frame = np.zeros((480, 640, 3), dtype=np.uint8)

    # Scroll fast then leave frame until LIFT_OFF / active inertia begins
    for i, y in enumerate([0.75, 0.70, 0.65, 0.60]):
        runtime._process_input(detected(create_mock_hand(wrist=(0.5, y))), i * 0.03, frame)
    for t in [0.12, 0.15, 0.25, 0.29]:
        runtime._process_input([], t, frame)
    assert runtime.touchpad_physics.is_in_inertia is True

    # Hand re-enters open-palm: must NOT reset active inertia
    events.clear()
    for t in [0.33, 0.36]:
        runtime._process_input(
            detected(create_mock_hand(wrist=(0.5, 0.5), ring_curled=False, pinky_curled=False)),
            t,
            frame,
        )

    assert runtime.touchpad_physics.is_in_inertia is True
    scroll_evs = [e for e in events if e.get("type") == "SCROLL"]
    assert any(e["scroll_delta"] < 0 for e in scroll_evs), scroll_evs


def test_post_scroll_cooldown_blocks_immediate_upright_fist_lock():
    runtime = CameraRuntime()
    events = []
    runtime.add_gesture_listener(events.append)
    frame = np.zeros((480, 640, 3), dtype=np.uint8)

    # Scroll actively with two fingers, then immediately show upright fist within 0.35s cooldown
    for i, y in enumerate([0.74, 0.70, 0.66, 0.62]):
        runtime._process_input(detected(create_mock_hand(wrist=(0.5, y))), i * 0.03, frame)

    events.clear()
    upright_fist = detected(make_pose("fist"))
    # Hold for 0.30s immediately after scroll (< 0.35s suppress_meta window): dwell must NOT start yet
    for i in range(9):
        runtime._process_input(upright_fist, 0.12 + i * 0.03, frame)
    assert not any(e.get("type") == "META" and e.get("action") == "LOCK" for e in events)

    # Hold cleanly past cooldown + 0.70s dwell -> LOCK triggers properly
    for i in range(30):
        runtime._process_input(upright_fist, 0.50 + i * 0.03, frame)
    assert any(e.get("type") == "META" and e.get("action") == "LOCK" for e in events)
