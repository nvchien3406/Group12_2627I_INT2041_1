import numpy as np
import pytest
from AI.touchpad.geometry import TouchpadGeometry, TouchpadBox
from AI.touchpad.fsm import TouchpadFSM, TouchpadState
from AI.touchpad.physics import KinematicsEngine
from AI.touchpad.scroller import OSScroller


def create_mock_hand(
    wrist=(0.5, 0.7),
    index_extended=True,
    middle_extended=True,
    ring_curled=True,
    pinky_curled=True,
    palm_len=0.15,
) -> np.ndarray:
    """Tạo mảng giả lập 21 landmarks bàn tay."""
    landmarks = np.zeros((21, 3), dtype=np.float32)
    xw, yw = wrist

    # Landmark 0: Wrist
    landmarks[0] = [xw, yw, 0.0]

    # Landmark 9: Middle MCP (gốc ngón giữa, nằm phía trên cổ tay)
    mcp_y = yw - palm_len
    landmarks[9] = [xw, mcp_y, 0.0]

    # Index: 5 (mcp), 6 (pip), 8 (tip)
    landmarks[5] = [xw - 0.03, mcp_y, 0.0]
    landmarks[6] = [xw - 0.03, mcp_y - palm_len * 0.4, 0.0]
    if index_extended:
        landmarks[8] = [xw - 0.03, mcp_y - palm_len * 0.9, 0.0]
    else:
        landmarks[8] = [xw - 0.03, mcp_y + 0.02, 0.0]

    # Middle: 9 (mcp), 10 (pip), 12 (tip)
    landmarks[10] = [xw, mcp_y - palm_len * 0.4, 0.0]
    if middle_extended:
        landmarks[12] = [xw, mcp_y - palm_len * 1.0, 0.0]
    else:
        landmarks[12] = [xw, mcp_y + 0.02, 0.0]

    # Ring: 13 (mcp), 14 (pip), 16 (tip)
    landmarks[13] = [xw + 0.03, mcp_y, 0.0]
    landmarks[14] = [xw + 0.03, mcp_y - palm_len * 0.4, 0.0]
    if not ring_curled:
        landmarks[16] = [xw + 0.03, mcp_y - palm_len * 0.9, 0.0]
    else:
        landmarks[16] = [xw + 0.03, mcp_y + 0.02, 0.0]

    # Pinky: 17 (mcp), 18 (pip), 20 (tip)
    landmarks[17] = [xw + 0.06, mcp_y, 0.0]
    landmarks[18] = [xw + 0.06, mcp_y - palm_len * 0.3, 0.0]
    if not pinky_curled:
        landmarks[20] = [xw + 0.06, mcp_y - palm_len * 0.8, 0.0]
    else:
        landmarks[20] = [xw + 0.06, mcp_y + 0.02, 0.0]

    # Thumb: 2 (mcp), 4 (tip)
    landmarks[2] = [xw - 0.05, yw - palm_len * 0.2, 0.0]
    landmarks[4] = [xw - 0.08, yw - palm_len * 0.5, 0.0]

    return landmarks


def test_touchpad_geometry_scaling_and_anchoring():
    geom = TouchpadGeometry(width_ratio=2.4, height_ratio=2.0)
    hand = create_mock_hand(wrist=(0.5, 0.7), palm_len=0.15)
    box = geom.compute_box(hand)

    assert isinstance(box, TouchpadBox)
    # H_palm = 0.15
    assert pytest.approx(box.palm_height, rel=1e-2) == 0.15
    # Width = 2.4 * 0.15 = 0.36
    assert pytest.approx(box.width, rel=1e-2) == 0.36
    # Height = 2.0 * 0.15 = 0.30
    assert pytest.approx(box.height, rel=1e-2) == 0.30

    # Kiểm tra điểm neo cổ tay
    assert pytest.approx(box.wrist_x, rel=1e-2) == 0.5
    assert pytest.approx(box.wrist_y, rel=1e-2) == 0.7

    # Kiểm tra chuyển đổi pixel trên ảnh 640x480
    px_min, py_min, px_max, py_max = box.to_pixel(640, 480)
    assert 0 <= px_min < px_max <= 640
    assert 0 <= py_min < py_max <= 480


def test_touchpad_fsm_touch_and_lift_off():
    fsm = TouchpadFSM()

    # 1. Bàn tay xòe 4 ngón (không phải cử chỉ 2 ngón) -> HOVER
    open_hand = create_mock_hand(ring_curled=False, pinky_curled=False)
    state1 = fsm.update(open_hand)
    assert state1 == TouchpadState.HOVER

    # 2. Chuyển sang cử chỉ 2 ngón (Trỏ + Giữa duỗi, Nhẫn + Út gập) -> TOUCH_DOWN
    touch_hand = create_mock_hand(index_extended=True, middle_extended=True, ring_curled=True, pinky_curled=True)
    state2 = fsm.update(touch_hand)
    assert state2 == TouchpadState.TOUCH_DOWN

    # 3. Duy trì cử chỉ 2 ngón -> SCROLLING
    state3 = fsm.update(touch_hand)
    assert state3 == TouchpadState.SCROLLING

    # 4. Gập 2 ngón tay lại (nhấc tay khỏi bề mặt Touchpad) -> LIFT_OFF
    lift_hand = create_mock_hand(index_extended=False, middle_extended=False, ring_curled=True, pinky_curled=True)
    state4 = fsm.update(lift_hand)
    assert state4 == TouchpadState.LIFT_OFF

    # 5. Tiếp tục giữ ngón gập -> HOVER
    state5 = fsm.update(lift_hand)
    assert state5 == TouchpadState.HOVER


def test_kinematics_direction_and_natural_scroll():
    physics = KinematicsEngine(deadzone=0.001)

    # Chạm tay lần đầu (TOUCH_DOWN) tại y = 0.50
    p1 = np.array([0.5, 0.50, 0.0])
    physics.process(p1, TouchpadState.TOUCH_DOWN, timestamp_sec=0.00)

    # Ngón tay đẩy LÊN trên màn hình: y giảm từ 0.50 về 0.44 trong 0.033s
    # Chế độ Smartphone (Natural Scroll): đẩy tay lên -> cuộn xuống trang (scroll_delta âm)
    p2 = np.array([0.5, 0.44, 0.0])
    delta_up = physics.process(p2, TouchpadState.SCROLLING, timestamp_sec=0.033)
    assert delta_up < 0.0, f"Đẩy 2 ngón lên phải cuộn xuống (delta âm), thực tế: {delta_up}"

    # Ngón tay kéo XUỐNG dưới màn hình: y tăng từ 0.44 lên 0.50
    # Chế độ Smartphone: kéo tay xuống -> cuộn lên đầu trang (scroll_delta dương)
    p3 = np.array([0.5, 0.50, 0.0])
    delta_down = physics.process(p3, TouchpadState.SCROLLING, timestamp_sec=0.066)
    assert delta_down > 0.0, f"Kéo 2 ngón xuống phải cuộn lên (delta dương), thực tế: {delta_down}"


def test_kinematics_deadzone():
    physics = KinematicsEngine(deadzone=0.005)

    p1 = np.array([0.5, 0.50, 0.0])
    physics.process(p1, TouchpadState.TOUCH_DOWN, timestamp_sec=0.00)

    # Dịch chuyển cực nhỏ (0.001 < deadzone 0.005) -> delta phải bằng 0
    p2 = np.array([0.5, 0.501, 0.0])
    delta = physics.process(p2, TouchpadState.SCROLLING, timestamp_sec=0.033)
    assert delta == 0.0


def test_kinematics_momentum_inertia_and_brake():
    physics = KinematicsEngine(deadzone=0.001, min_flick_speed=0.05, friction=0.85)

    # 1. Vuốt nhanh ngón tay
    physics.process(np.array([0.5, 0.50, 0.0]), TouchpadState.TOUCH_DOWN, timestamp_sec=0.00)
    physics.process(np.array([0.5, 0.40, 0.0]), TouchpadState.SCROLLING, timestamp_sec=0.033)

    # 2. Nhấc tay đột ngột (LIFT_OFF)
    physics.process(None, TouchpadState.LIFT_OFF, timestamp_sec=0.066)
    assert physics.is_in_inertia is True

    # 3. Vận tốc suy giảm theo ma sát
    delta_inertia_1 = physics.process(None, TouchpadState.HOVER, timestamp_sec=0.099)
    delta_inertia_2 = physics.process(None, TouchpadState.HOVER, timestamp_sec=0.133)
    assert delta_inertia_1 != 0.0
    assert abs(delta_inertia_2) < abs(delta_inertia_1), "Quán tính phải suy giảm dần"

    # 4. Chạm tay xuống lại -> Phanh đứng màn hình lập tức
    physics.process(np.array([0.5, 0.40, 0.0]), TouchpadState.TOUCH_DOWN, timestamp_sec=0.166)
    assert physics.is_in_inertia is False
    assert physics.inertia_velocity == 0.0


def test_os_scroller_accumulator():
    scroller = OSScroller(enabled=True)
    scroller.is_windows = False  # Test accumulation without scrolling the developer's desktop.

    # Cuộn lượng nhỏ 0.4 -> chưa đủ 1 tick
    t1 = scroller.scroll(0.4)
    assert t1 == 0
    assert pytest.approx(scroller.accumulator, rel=1e-2) == 0.4

    # Cuộn tiếp 0.8 -> tổng 1.2 -> bắn 1 tick, còn dư 0.2
    t2 = scroller.scroll(0.8)
    assert t2 == 1
    assert pytest.approx(scroller.accumulator, rel=1e-2) == 0.2


def test_touchpad_distance_scale_invariance():
    """Kiểm tra tính bất biến khoảng cách (Distance Invariance):
    Cùng một độ dịch chuyển vật lý (theo tỷ lệ lòng bàn tay),
    vận tốc cuộn sinh ra ở cự ly xa (palm_height nhỏ) và cự ly gần (palm_height lớn)
    phải xấp xỉ nhau, không bắt người dùng phải quạt tay xa hơn khi đứng xa camera.
    """
    physics = KinematicsEngine(deadzone=0.001, reference_palm_height=0.15)

    # Cự ly gần: palm_height = 0.15, dịch chuyển 0.02 (khoảng 13% chiều dài bàn tay)
    physics.reset()
    physics.process(np.array([0.5, 0.50, 0.0]), TouchpadState.TOUCH_DOWN, timestamp_sec=0.0, palm_height=0.15)
    delta_close = physics.process(np.array([0.5, 0.48, 0.0]), TouchpadState.SCROLLING, timestamp_sec=0.033, palm_height=0.15)

    # Cự ly xa (đứng cách 2m): bàn tay nhỏ hơn 1 nửa (palm_height = 0.075),
    # và dịch chuyển trên ảnh chỉ là 0.01 (vẫn là 13% chiều dài bàn tay trong thế giới thực)
    physics.reset()
    physics.process(np.array([0.5, 0.50, 0.0]), TouchpadState.TOUCH_DOWN, timestamp_sec=0.0, palm_height=0.075)
    delta_far = physics.process(np.array([0.5, 0.49, 0.0]), TouchpadState.SCROLLING, timestamp_sec=0.033, palm_height=0.075)

    # Hai giá trị cuộn phải tương đương nhau (sai số dưới 5%)
    assert abs(delta_close) > 0.0
    assert abs(delta_far) > 0.0
    assert pytest.approx(delta_close, rel=0.05) == delta_far


def test_touchpad_fsm_hysteresis_and_flutter_immunity():
    """Kiểm tra cơ chế Hysteresis:
    Khi đang SCROLLING, các biến động ngón nhẫn/út hoặc góc nghiêng ở khoảng cách xa
    không làm rớt nhịp cuộn.
    """
    fsm = TouchpadFSM(extension_ratio_enter=1.20, extension_ratio_maintain=1.06)

    # 1. Bắt đầu chạm bằng tư thế chuẩn
    touch_hand = create_mock_hand(index_extended=True, middle_extended=True, ring_curled=True, pinky_curled=True)
    fsm.update(touch_hand)
    state = fsm.update(touch_hand)
    assert state == TouchpadState.SCROLLING

    # 2. Ở khoảng cách xa, ngón nhẫn hơi thả lỏng (không cuộn gập sâu)
    flutter_hand = create_mock_hand(index_extended=True, middle_extended=True, ring_curled=False, pinky_curled=True)
    state_flutter = fsm.update(flutter_hand)
    assert state_flutter == TouchpadState.SCROLLING, "Hysteresis phải giữ nguyên SCROLLING khi ngón nhẫn dao động nhẹ"

    # 3. Chỉ khi mở cả 4 ngón (xòe tay hoàn toàn) mới thoát trạng thái cuộn
    all_open_hand = create_mock_hand(index_extended=True, middle_extended=True, ring_curled=False, pinky_curled=False)
    state_open = fsm.update(all_open_hand)
    assert state_open == TouchpadState.LIFT_OFF


def test_touchpad_fsm_grace_holdover_buffer():
    """Kiểm tra đệm ân hạn (Grace Buffer):
    Mất dấu tay tạm thời (1-2 frames do mờ chuyển động ở xa) không làm gián đoạn SCROLLING.
    """
    fsm = TouchpadFSM(max_holdover_frames=3)

    touch_hand = create_mock_hand()
    fsm.update(touch_hand)
    assert fsm.update(touch_hand) == TouchpadState.SCROLLING

    # Frame rớt 1: landmarks = None -> Vẫn giữ SCROLLING
    assert fsm.update(None) == TouchpadState.SCROLLING
    # Frame rớt 2: landmarks = None -> Vẫn giữ SCROLLING
    assert fsm.update(None) == TouchpadState.SCROLLING

    # Nhận diện lại được tay -> Khôi phục mượt mà không bị ngắt
    assert fsm.update(touch_hand) == TouchpadState.SCROLLING

    # Nếu mất tay quá 3 frames -> Chuyển sang LIFT_OFF
    fsm.update(None)
    fsm.update(None)
    fsm.update(None)
    assert fsm.update(None) == TouchpadState.LIFT_OFF


def test_two_finger_scroll_requires_fingers_pressed_closely_together():
    """Hai ngón Trỏ & Giữa phải khép sát vào nhau mới vào SCROLLING; không phá holdover khi lướt nhanh."""
    fsm = TouchpadFSM(max_holdover_frames=4, holdover_seconds=0.16)

    # 1. V-sign (tách ngón Trỏ và Giữa ra) -> KHÔNG kích hoạt cuộn khi đang ở HOVER
    v_hand = create_mock_hand()
    v_hand[8, 0] -= 0.045  # d_perp ~ 2.5 * ref_gap (> finger_gap_enter 1.15)
    assert fsm.update(v_hand, 0.00) == TouchpadState.HOVER
    assert fsm.update(v_hand, 0.03) == TouchpadState.HOVER

    # 2. Khép sát 2 ngón Trỏ + Giữa vào nhau -> TOUCH_DOWN -> SCROLLING
    close_hand = create_mock_hand()
    close_hand[8, 0] = close_hand[12, 0] - 0.025
    assert fsm.update(close_hand, 0.06) == TouchpadState.TOUCH_DOWN
    assert fsm.update(close_hand, 0.09) == TouchpadState.SCROLLING

    # 3. Nhiễu tách nhẹ khi đang lướt nhanh (1.6 * ref_gap <= 2.00 maintain) -> giữ SCROLLING mượt
    slight_gap = create_mock_hand()
    slight_gap[8, 0] = slight_gap[12, 0] - 0.048
    assert fsm.update(slight_gap, 0.12) == TouchpadState.SCROLLING

    # 4. Giữ V-sign tách rộng quá holdover_seconds (0.16s) -> thoát mượt sang LIFT_OFF kích hoạt quán tính
    assert fsm.update(v_hand, 0.15) == TouchpadState.SCROLLING  # Còn trong holdover window (không khựng ngay lập tức)
    assert fsm.update(v_hand, 0.35) == TouchpadState.LIFT_OFF
