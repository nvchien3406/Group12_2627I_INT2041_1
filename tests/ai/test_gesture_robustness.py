from AI.gestures.fsm import GestureAction, GestureFSM, GestureFSMState
from AI.gestures.pose import PoseGate
from tests.ai.helpers import create_dummy_hand


def test_pose_gate_open_and_closed():
    open_hand = create_dummy_hand(0.5, 0.5, is_open=True)
    closed_hand = create_dummy_hand(0.5, 0.5, is_open=False)
    down_hand = create_dummy_hand(0.5, 0.5, is_pointing_down=True)

    assert PoseGate.is_in_roi(open_hand)
    assert PoseGate.is_open_palm(open_hand)
    assert PoseGate.is_valid_gesture_posture(open_hand)

    # Nắm tay hoặc buông thõng tay phải bị từ chối
    assert not PoseGate.is_open_palm(closed_hand)
    assert not PoseGate.is_valid_gesture_posture(closed_hand)
    assert not PoseGate.is_open_palm(down_hand)
    assert not PoseGate.is_valid_gesture_posture(down_hand)


def test_gesture_fsm_reject_slow_casual_motion():
    """Chuyển động khua tay chậm chạp khi nói chuyện không được kích hoạt đổi slide."""
    fsm = GestureFSM()
    palm_len = 0.15

    # Tay rê từ từ qua màn hình trong 0.4s (vận tốc thấp ~1.0 palm/s)
    actions = []
    for i in range(12):
        t = i * 0.033
        x = 0.35 + (i / 12) * 0.10
        act = fsm.update(create_dummy_hand(x, 0.5, palm_len), t)
        if act != GestureAction.NONE:
            actions.append((t, act))

    assert len(actions) == 0, f"Chuyển động chậm không được kích hoạt, kết quả: {actions}"


def test_gesture_fsm_reject_hand_drop_or_exit():
    """Hạ tay xuống bàn hoặc rút tay khỏi màn hình tuyệt đối không được kích hoạt đổi slide."""
    fsm = GestureFSM()
    palm_len = 0.15

    # Tay đang mở ở 0.5, 0.5
    fsm.update(create_dummy_hand(0.5, 0.5, palm_len), 0.00)
    fsm.update(create_dummy_hand(0.5, 0.5, palm_len), 0.033)
    fsm.update(create_dummy_hand(0.5, 0.5, palm_len), 0.066)

    # Người dùng hạ tay xuống dưới lệch sang phải (rút tay)
    act1 = fsm.update(create_dummy_hand(0.55, 0.65, palm_len), 0.099)
    act2 = fsm.update(create_dummy_hand(0.60, 0.85, palm_len), 0.133)
    # Tay biến mất khỏi khung hình
    act3 = fsm.update(None, 0.166)

    assert act1 == GestureAction.NONE
    assert act2 == GestureAction.NONE
    assert act3 == GestureAction.NONE
    assert fsm.state == GestureFSMState.IDLE


def test_gesture_fsm_motion_blur_recovery():
    """Vung tay nhanh có 1 frame bị nhòe ở giữa nhưng kết thúc đúng và đủ tiêu chuẩn."""
    fsm = GestureFSM()
    palm_len = 0.15

    # Steady
    fsm.update(create_dummy_hand(0.35, 0.5, palm_len), 0.00)
    fsm.update(create_dummy_hand(0.35, 0.5, palm_len), 0.033)
    fsm.update(create_dummy_hand(0.35, 0.5, palm_len), 0.066)

    # Bắt đầu quẹt
    fsm.update(create_dummy_hand(0.40, 0.5, palm_len), 0.099)

    # 1 frame nhòe ở giữa
    act_blur = fsm.update(None, 0.133)
    assert act_blur == GestureAction.NONE
    assert fsm.lost_frames == 1

    # Tay hiện lại ở đích đến 0.52
    act_recover = fsm.update(create_dummy_hand(0.52, 0.5, palm_len), 0.166)
    assert act_recover == GestureAction.SWIPE_RIGHT
    assert fsm.state == GestureFSMState.COOLDOWN


def test_gesture_fsm_relaxed_gentle_swipe_with_natural_arc():
    """Sau điểm tựa tự nhiên 1 nhịp ngắn (~50ms), quẹt nhẹ (~0.67 palm, hơi võng cổ tay) phải chuyển slide ngay."""
    fsm = GestureFSM()
    palm_len = 0.15

    actions = []
    steps = [
        (0.00, 0.560, 0.500),
        (0.05, 0.562, 0.500),
        (0.11, 0.535, 0.506),
        (0.17, 0.508, 0.514),
        (0.23, 0.480, 0.522),
        (0.29, 0.460, 0.530),
    ]
    for t, x, y in steps:
        act = fsm.update(create_dummy_hand(x, y, palm_len), t)
        if act != GestureAction.NONE:
            actions.append(act)

    assert actions == [GestureAction.SWIPE_LEFT]
    assert fsm.state == GestureFSMState.COOLDOWN


def test_gesture_fsm_survives_mid_swipe_posture_flicker():
    """Nhòe 1 frame khiến tư thế ngón tay chớp sai giữa cú quẹt vẫn phục hồi trơn tru."""
    fsm = GestureFSM()
    palm_len = 0.15

    fsm.update(create_dummy_hand(0.38, 0.5, palm_len), 0.00)
    fsm.update(create_dummy_hand(0.38, 0.5, palm_len), 0.05)
    fsm.update(create_dummy_hand(0.43, 0.5, palm_len), 0.10)

    # Frame bị nhòe làm ngón nhẫn/út tạm co lại trong chốc lát
    blurred = create_dummy_hand(0.47, 0.5, palm_len, is_open=False)
    assert fsm.update(blurred, 0.15) == GestureAction.NONE
    assert fsm.lost_frames == 1

    # Frame sau tay mở rõ ở đích đến
    act = fsm.update(create_dummy_hand(0.51, 0.5, palm_len), 0.20)
    assert act == GestureAction.SWIPE_RIGHT


def test_pose_gate_rejects_two_finger_scroll_pose():
    """Nới lỏng quẹt slide vẫn phải tách bạch hoàn toàn với tư thế cuộn 2 ngón."""
    two_finger = create_dummy_hand(0.5, 0.5, palm_length=0.15, is_open=True)
    # Gập ngón nhẫn (16), ngón út (20) và thu gọn ngón cái (4) đúng tư thế cuộn 2 ngón
    two_finger[16] = two_finger[13] + [0.0, 0.02, 0.0]
    two_finger[20] = two_finger[17] + [0.0, 0.02, 0.0]
    two_finger[4] = two_finger[2] + [0.02, 0.0, 0.0]
    assert PoseGate.is_open_palm(two_finger) is False
