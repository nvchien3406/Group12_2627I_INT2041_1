"""Virtual Touchpad Runner - Dieu khien cuon PDF toan he thong bang cu chi ban tay."""
import argparse
import os
import sys
import time
import cv2
import numpy as np

# Dam bao UTF-8 hoat dong tot tren Windows console
if sys.platform.startswith("win"):
    os.environ["PYTHONUTF8"] = "1"

# Dam bao duong dan import goc
ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from AI.hand_detector import HandDetector
from AI.hand_tracker import PrimaryHandTracker
from AI.touchpad import VirtualTouchpadPipeline


def main():
    parser = argparse.ArgumentParser(description="Virtual Touchpad - Dieu khien cuon PDF bang cu chi 2 ngon tay")
    parser.add_argument("--camera", type=int, default=0, help="Camera device index (mac dinh: 0)")
    parser.add_argument("--width", type=int, default=640, help="Chieu rong khung hinh camera (mac dinh: 640)")
    parser.add_argument("--height", type=int, default=480, help="Chieu cao khung hinh camera (mac dinh: 480)")
    parser.add_argument("--no-scroll", action="store_true", help="Chi hien thi HUD, khong ban tin hieu cuon chuot OS")
    args = parser.parse_args()

    print("=" * 68)
    print(" VIRTUAL TOUCHPAD CONTROLLER - HE THONG CUON PDF BANG CU CHI BAN TAY")
    print("=" * 68)
    print(" [THAO TAC]")
    print("  * XOE 2 NGON (Tro & Giua) -> Cham Touchpad va cuon trang:")
    print("    - Day 2 ngon LEN   -> Cuon xuong xem tiep (Scroll Down)")
    print("    - Keo 2 ngon XUONG -> Cuon len xem lai (Scroll Up)")
    print("  * GAP 2 NGON / NHAC TAY -> Nhac khoi Touchpad (Co quan tinh truot)")
    print(" [PHIM TAT]")
    print("  * Q hoac ESC : Thoat chuong trinh")
    print("  * S          : Bat/Tat tinh nang cuon chuot OS")
    print("  * H          : An/Hien giao dien HUD")
    print("=" * 68)

    # 1. Khoi tao Camera bang DirectShow (Windows) de mo nhanh
    api_pref = cv2.CAP_DSHOW if os.name == "nt" else cv2.CAP_ANY
    cap = cv2.VideoCapture(args.camera, api_pref)
    if not cap.isOpened():
        cap = cv2.VideoCapture(args.camera, cv2.CAP_ANY)
    if not cap.isOpened():
        print(f"[LOI] Khong mo duoc camera {args.camera}. Dong Zoom/Teams/Camera roi thu lai.")
        sys.exit(1)

    cap.set(cv2.CAP_PROP_FRAME_WIDTH, args.width)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, args.height)
    cap.set(cv2.CAP_PROP_FPS, 30)
    cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)

    # 2. Khoi tao Model MediaPipe va Pipeline Touchpad
    print("[1/2] Dang nap mo hinh MediaPipe Hands...", flush=True)
    detector = HandDetector(num_hands=2)
    tracker = PrimaryHandTracker()
    print("[2/2] Khoi tao Virtual Touchpad Pipeline...", flush=True)
    pipeline = VirtualTouchpadPipeline(enable_scrolling=not args.no_scroll)

    window_name = "Virtual Touchpad - PDF Controller"
    cv2.namedWindow(window_name, cv2.WINDOW_AUTOSIZE)

    epoch = time.perf_counter()
    show_hud = True
    scroll_enabled = not args.no_scroll

    try:
        while True:
            ok, frame = cap.read()
            if not ok or frame is None:
                pipeline.reset()
                tracker.reset()
                time.sleep(0.01)
                continue

            now = time.perf_counter()
            timestamp_ms = int((now - epoch) * 1000)

            # Lat guong ngang de tao trai nghiem soi guong tu nhien
            mirrored = cv2.flip(frame, 1)

            # Nhan dien khung xuong ban tay
            hands = detector.detect(mirrored, timestamp_ms)

            landmarks_np, changed = tracker.select(hands, now)
            if changed:
                pipeline.reset()

            # Xu ly Touchpad
            annotated, state, velocity = pipeline.process_frame(
                frame=mirrored,
                landmarks=landmarks_np,
                timestamp_sec=now,
                render_hud=show_hud,
            )

            # Hien thi trang thai cuon OS tren goc cua so
            scroll_status_str = "SCROLL: ON" if pipeline.scroller.enabled else "SCROLL: OFF"
            cv2.putText(
                annotated,
                scroll_status_str,
                (annotated.shape[1] - 130, 28),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.45,
                (50, 255, 50) if pipeline.scroller.enabled else (120, 120, 120),
                1,
                cv2.LINE_AA,
            )

            cv2.imshow(window_name, annotated)

            key = cv2.waitKey(1) & 0xFF
            if key in (ord("q"), ord("Q"), 27):  # 27 = ESC
                break
            elif key in (ord("s"), ord("S")):
                scroll_enabled = not scroll_enabled
                pipeline.reset()
                pipeline.scroller.enabled = scroll_enabled
                print(f"[STATUS] OS Scroll: {'BAT' if scroll_enabled else 'TAT'}")
            elif key in (ord("h"), ord("H")):
                show_hud = not show_hud

    finally:
        cap.release()
        cv2.destroyAllWindows()
        detector.close()
        print("\n[DA THOAT] Chuong trinh da dong an toan.")


if __name__ == "__main__":
    main()
