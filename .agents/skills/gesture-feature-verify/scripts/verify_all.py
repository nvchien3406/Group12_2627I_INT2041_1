"""Automated multi-layer verification harness for Gesture Slide HCI."""
from __future__ import annotations

from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[4]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def run_step(title: str, cmd: list[str]) -> None:
    print(f"\n=== [{title}] ===")
    print("+", " ".join(cmd))
    result = subprocess.run(cmd, cwd=ROOT)
    if result.returncode != 0:
        raise SystemExit(f"[FAILED] {title} exited with code {result.returncode}")


def run_e2e_smoke_check() -> None:
    print("\n=== [End-to-End Synthetic Smoke Check] ===")
    import numpy as np
    from fastapi.testclient import TestClient

    from AI.hand_tracker import PrimaryHandTracker
    from Backend.camera.runtime import CameraRuntime
    from Backend.main import create_app
    from tests.backend.helpers import FakeSource, make_service, start, wait_state

    def make_hand(wrist=(0.5, 0.7), palm=0.15, pose="two_finger"):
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

        if pose == "two_finger":
            lm[8] = [xw - 0.03, mcp_y - palm * 0.9, 0.0]
            lm[12] = [xw, mcp_y - palm * 1.0, 0.0]
            lm[16] = [xw + 0.03, mcp_y + 0.02, 0.0]
            lm[20] = [xw + 0.06, mcp_y + 0.02, 0.0]
            lm[4] = [xw - 0.08, yw - palm * 0.4, 0.0]
        elif pose == "thumbs_up":
            for tip, pip_y in ((8, mcp_y - palm * 0.4), (12, mcp_y - palm * 0.4),
                               (16, mcp_y - palm * 0.4), (20, mcp_y - palm * 0.3)):
                x = lm[tip - 3][0]
                lm[tip] = [x, pip_y + 0.05, 0.0]
            lm[3] = [xw - 0.05, mcp_y - palm * 0.3, 0.0]
            lm[4] = [xw - 0.05, mcp_y - palm * 0.85, 0.0]
        elif pose == "fist":
            for tip, pip_y in ((8, mcp_y - palm * 0.4), (12, mcp_y - palm * 0.4),
                               (16, mcp_y - palm * 0.4), (20, mcp_y - palm * 0.3)):
                x = lm[tip - 3][0]
                lm[tip] = [x, pip_y + 0.06, 0.0]
            lm[3] = [xw - 0.02, mcp_y + 0.01, 0.0]
            lm[4] = [xw + 0.01, mcp_y + 0.03, 0.0]
        return lm

    def detected(coords):
        return [{
            "index": 0,
            "handedness": "Right",
            "handedness_score": 0.99,
            "landmarks": [{"x": float(p[0]), "y": float(p[1]), "z": float(p[2])} for p in coords],
        }]

    # 1. Coasting continuity across brief dropout + Meta-FSM transitions
    runtime = CameraRuntime()
    events = []
    runtime.add_gesture_listener(events.append)
    frame = np.zeros((480, 640, 3), dtype=np.uint8)
    runtime._process_input(detected(make_hand(wrist=(0.5, 0.70), pose="two_finger")), 0.00, frame)
    runtime._process_input(detected(make_hand(wrist=(0.5, 0.66), pose="two_finger")), 0.03, frame)
    runtime._process_input(detected(make_hand(wrist=(0.5, 0.62), pose="two_finger")), 0.06, frame)
    runtime._process_input([], 0.09, frame)  # Dropout frame should keep scrolling (coasting)
    scroll_evs = [e for e in events if e["type"] == "SCROLL"]
    assert scroll_evs and scroll_evs[-1]["scroll_delta"] < 0 and scroll_evs[-1].get("coasting") is True, scroll_evs

    # Transition READ -> HIGHLIGHT via THUMBS_UP_HOLD (0.6s)
    events.clear()
    for i in range(25):
        t = 0.25 + i * 0.03
        runtime._process_input(detected(make_hand(pose="thumbs_up")), t, frame)
    assert any(e.get("type") == "META" and e.get("action") == "MODE_TO_HIGHLIGHT" for e in events), events
    assert runtime.snapshot()["interaction_mode"] == "note"

    # Only the four directed transitions READ <-> LOCKED and READ <-> HIGHLIGHT exist.
    from tests.ai.helpers import create_dummy_hand
    opened = create_dummy_hand(center_x=0.5, center_y=0.625)
    ts = 1.10
    for pose, count, expected in [
        (opened, 10, "HIGHLIGHT"),
        (make_hand(pose="fist"), 60, "HIGHLIGHT"),
        (make_hand(pose="thumbs_up"), 90, "READ"),
        (opened, 10, "READ"),
        (make_hand(pose="fist"), 180, "LOCKED"),
        (opened, 10, "LOCKED"),
        (make_hand(pose="thumbs_up"), 60, "LOCKED"),
        (make_hand(pose="fist"), 180, "READ"),
    ]:
        for _ in range(count):
            runtime._process_input(detected(pose), ts, frame)
            ts += 1 / 30
        assert runtime.snapshot()["meta_state"] == expected
    actions = [event["action"] for event in events if event["type"] == "META"
               and event["action"] not in ("DWELL", "DWELL_CLEAR")]
    assert actions == ["MODE_TO_HIGHLIGHT", "MODE_TO_READ", "LOCK", "UNLOCK"], actions

    # 2. FastAPI REST API smoke test (lock + calibration endpoints)
    with TestClient(create_app(make_service())) as client:
        session = start(client)
        wait_state(client, session, "running")
        lock_res = client.post(f"/api/camera/{session}/lock", json={"locked": True})
        assert lock_res.status_code == 200 and lock_res.json()["locked"] is True
        cal_start = client.post(f"/api/camera/{session}/calibration/start")
        assert cal_start.status_code == 200 and cal_start.json()["calibration"]["active"] is True
        cal_cancel = client.post(f"/api/camera/{session}/calibration/cancel")
        assert cal_cancel.status_code == 200 and cal_cancel.json()["calibration"]["active"] is False
        cal_get = client.get(f"/api/camera/{session}/calibration")
        assert cal_get.status_code == 200 and "profile" in cal_get.json()

        # Voice endpoints smoke test
        v_cfg = client.get("/api/voice/config")
        assert v_cfg.status_code == 200 and v_cfg.json()["browser_fallback"] is True
        v_parse = client.post("/api/voice/parse", json={
            "transcript": "Hệ thống ghi chú: Điểm thi cuối kỳ",
            "require_wake_word": True,
            "locked": False,
        })
        assert v_parse.status_code == 200 and v_parse.json()["action"] == "sticky_note"
        v_reject = client.post("/api/voice/parse", json={
            "transcript": "Slide ghi chú: Điểm thi cuối kỳ",
            "require_wake_word": True,
            "locked": False,
        })
        assert v_reject.status_code == 200 and v_reject.json()["matched"] is False and v_reject.json()["reason"] == "missing_wake_word"
        v_corr = client.post("/api/voice/parse", json={
            "transcript": "Hệ thống trang 5 à nhầm nói lại trang 12",
            "require_wake_word": True,
            "locked": False,
        })
        assert v_corr.status_code == 200 and v_corr.json()["action"] == "goto_page" and v_corr.json()["page"] == 12 and v_corr.json().get("corrected") is True
        v_close_sum = client.post("/api/voice/parse", json={
            "transcript": "Hệ thống bỏ tóm tắt",
            "require_wake_word": True,
            "locked": False,
        })
        assert v_close_sum.status_code == 200 and v_close_sum.json()["action"] == "close_summary"
        v_dock_sum = client.post("/api/voice/parse", json={
            "transcript": "Hệ thống để tóm tắt sang phải",
            "require_wake_word": True,
            "locked": False,
        })
        assert v_dock_sum.status_code == 200 and v_dock_sum.json()["action"] == "summary_dock_right"
        v_goto = client.post("/api/voice/parse", json={
            "transcript": "Hệ thống sang trang 5",
            "require_wake_word": True,
            "locked": False,
        })
        assert v_goto.status_code == 200 and v_goto.json()["action"] == "goto_page" and v_goto.json()["page"] == 5
        v_del_sum = client.post("/api/voice/parse", json={
            "transcript": "Hệ thống xóa tóm tắt trang 3",
            "require_wake_word": True,
            "locked": False,
        })
        assert v_del_sum.status_code == 200 and v_del_sum.json()["action"] == "delete_summary_page" and v_del_sum.json()["page"] == 3
        v_clear_sum = client.post("/api/voice/parse", json={
            "transcript": "Hệ thống xóa hết tóm tắt",
            "require_wake_word": True,
            "locked": False,
        })
        assert v_clear_sum.status_code == 200 and v_clear_sum.json()["action"] == "clear_all_summaries"
        v_del_note = client.post("/api/voice/parse", json={
            "transcript": "Hệ thống xóa ghi chú số 2",
            "require_wake_word": True,
            "locked": False,
        })
        assert v_del_note.status_code == 200 and v_del_note.json()["action"] == "delete_note" and v_del_note.json()["note_index"] == 2
        v_del_kw = client.post("/api/voice/parse", json={
            "transcript": "Hệ thống xóa ghi chú đạo hàm trang 3",
            "require_wake_word": True,
            "locked": False,
        })
        assert v_del_kw.status_code == 200 and v_del_kw.json()["target"] == "keyword" and v_del_kw.json()["page"] == 3
        v_sel_sum = client.post("/api/voice/parse", json={
            "transcript": "Hệ thống xem tóm tắt trang 5",
            "require_wake_word": True,
            "locked": False,
        })
        assert v_sel_sum.status_code == 200 and v_sel_sum.json()["action"] == "select_summary_page" and v_sel_sum.json()["page"] == 5
        v_next_sum = client.post("/api/voice/parse", json={
            "transcript": "Hệ thống tóm tắt tiếp",
            "require_wake_word": True,
            "locked": False,
        })
        assert v_next_sum.status_code == 200 and v_next_sum.json()["action"] == "next_summary"
        v_sum = client.post("/api/voice/summarize", json={
            "text": "Hồi quy tuyến tính tìm quan hệ tuyến tính giữa biến đầu vào và đầu ra. Hàm mất mát MSE đo sai số bình phương trung bình.",
            "page": 1,
            "provider": "auto",
        })
        assert v_sum.status_code == 200 and len(v_sum.json()["bullets"]) >= 1
        client.post(f"/api/camera/{session}/stop")

    assert isinstance(PrimaryHandTracker(), PrimaryHandTracker)
    assert isinstance(FakeSource, type)
    print("Synthetic E2E smoke check PASSED.")


def main() -> None:
    run_step("1/5 Pytest Suite", [sys.executable, "-m", "pytest", "-v"])

    js_files = sorted((ROOT / "Frontend").glob("*.js"))
    for js_file in js_files:
        run_step(f"2/5 Syntax Check ({js_file.name})", ["node", "--check", str(js_file)])

    run_step("3/5 Frontend Touchpad Test", ["node", "tests/frontend/touchpad.test.mjs"])

    highlight_test = ROOT / "tests" / "frontend" / "highlight_scroll.test.mjs"
    if highlight_test.is_file():
        run_step("4/6 Frontend Highlight & Scroll Test", ["node", str(highlight_test)])
    else:
        raise SystemExit(f"Missing {highlight_test}")

    voice_test = ROOT / "tests" / "frontend" / "voice.test.mjs"
    if voice_test.is_file():
        run_step("5/7 Frontend Voice & Sticky Note Test", ["node", str(voice_test)])
    else:
        raise SystemExit(f"Missing {voice_test}")

    account_test = ROOT / "tests" / "frontend" / "account_and_notes.test.mjs"
    if account_test.is_file():
        run_step("6/8 Frontend Account, Library & Notes Test", ["node", str(account_test)])
    else:
        raise SystemExit(f"Missing {account_test}")

    ui_test = ROOT / "tests" / "frontend" / "ui_shell_and_motion.test.mjs"
    if ui_test.is_file():
        run_step("7/8 Frontend Multi-View UI & Motion Test", ["node", str(ui_test)])
    else:
        raise SystemExit(f"Missing {ui_test}")

    run_e2e_smoke_check()
    print("\nALL VERIFICATION CHECKS PASSED.")


if __name__ == "__main__":
    main()
