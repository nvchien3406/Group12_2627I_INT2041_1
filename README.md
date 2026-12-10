# Gesture Slide HCI — Hệ thống Đọc & Điều khiển Tài liệu Không chạm Đa phương thức

Ứng dụng web chạy cục bộ (**Human-Centered Intelligent Interactive System**) phục vụ **thuyết trình, giảng dạy và đọc tài liệu PDF không chạm**, kết hợp đồng thời **Cử chỉ tay liên tục & rời rạc**, **Giọng nói tiếng Việt có sửa lỗi tức thì**, **Tóm tắt trang AI**, **Cá nhân hóa thích ứng theo từng người dùng** và **Bộ công cụ đo thực nghiệm HCI tích hợp sẵn**.

---

## 1. Điểm nổi bật & Phạm vi tự phát triển

Tuân thủ yêu cầu minh bạch giữa thành phần có sẵn và thành phần tự phát triển của học phần **Tương tác Người – Máy**:

| Lớp thành phần | Công nghệ / Thư viện nền tảng sử dụng sẵn | Thành phần tương tác & thuật toán nhóm tự phát triển (100%) |
|---|---|---|
| **Thị giác & Xử lý cử chỉ (`AI/`)** | MediaPipe Hand Landmarker (`hand_landmarker.task` chạy CPU cục bộ), OpenCV, NumPy | • **`PrimaryHandTracker`**: Theo dõi tay chính bằng lọc Kalman vận tốc + ngưỡng tỷ lệ bàn tay chống nhảy tay phụ.<br>• **`OneEuroFilter3D`**: Lọc mượt thích ứng vận tốc khử rung tay.<br>• **`VirtualTouchpadPipeline`**: Cuộn liên tục 2 ngón bất biến khoảng cách (`palm_height`), đường cong gia tốc CD-gain, vật lý quán tính & phanh chạm.<br>• **`GestureFSM`**: Quẹt ngang đổi trang có pha giữ ổn định ≥ 60 ms và kiểm tra đơn điệu chống giật lùi.<br>• **`NoteEngine`**: Tô Highlight vàng tự nắn thẳng theo dòng chữ / vẽ tự do / tẩy nguyên nét.<br>• **`MetaControlFSM`**: 3 tư thế rời nhau kèm vòng đếm thời gian giữ (*dwell time*) chống *Midas Touch* (Nắm đấm 0.7s Khóa/Mở khóa, Ngón cái 0.6s Đọc ↔ Highlight, Cái+Út 0.5s Gọi giọng nói).<br>• **`CalibrationSession` & `AdaptiveGainController`**: Hiệu chỉnh giải phẫu bàn tay 3 bước trong 5 giây + tự giảm/tăng tốc độ khi phát hiện cuộn lố (*overshoot*) hoặc vẩy lặp (*underscroll*). |
| **Backend & Giọng nói (`Backend/`)** | FastAPI, Uvicorn, SQLite3; tùy chọn Web Speech API / Groq Whisper / Gemini Flash | • **`CameraRuntime` & `CameraService`**: Luồng đọc latest-frame, cô lập phiên một chủ sở hữu, watchdog heartbeat, cơ chế **`control_revision` + `control_context`** khóa sự kiện trang cũ.<br>• **`Backend/voice.py`**: Bộ phân tích ngôn ngữ tự nhiên **34 nhóm lệnh tiếng Việt**, chuyển số đếm tiếng Việt tự nhiên (*"hai mốt"*, *"một trăm linh năm"*), từ đánh thức `"Hệ thống..."` chống bắt nhầm lời giảng, hỗ trợ **tự sửa câu nói giữa chừng** (*"trang 5 à nhầm trang 12"*) & hủy lệnh (*"thôi không cần"*).<br>• **Tài khoản, Hồ sơ & Đồng bộ**: Quản lý người dùng, 4 chế độ bối cảnh (`Ngồi gần`, `Cân bằng`, `Đứng xa`, `Chống rung`), kho PDF cá nhân, đồng bộ ghi chú & tóm tắt từng trang (`summaries.py`).<br>• **`StudyService` (`study.py`)**: Ghi log thực nghiệm 5–10 người, phân tách độ trễ cử chỉ/giọng nói, bài đo Midas Touch `T6`, tính điểm **SUS (Brooke, 1986)**, điểm mỏi tay (*Gorilla Arm*) và xuất CSV UTF-8 BOM. |
| **Giao diện (`Frontend/`)** | PDF.js 5.4.624 & `pdf-lib` đóng gói sẵn nội bộ (không phụ thuộc CDN) | • Giao diện 5 phân khu (`Trang chủ`, `Đọc PDF`, `Kho tài liệu`, `Ghi chú`, `Hướng dẫn`), Command Palette `Ctrl+K`, 2 chủ đề Sáng/Tối, hoạt ảnh 60 FPS GPU-composited (`prefers-reduced-motion`).<br>• Cuộn liên tục ảo hóa đa trang, khung Camera PiP, phản hồi âm thanh (*auditory chime*), thanh chấm thực nghiệm mini (`Alt+T` / `Alt+X` / `Alt+E`) và hộp thoại khảo sát SUS 10 câu tích hợp sẵn. |

---

## 2. Cài đặt & Chạy nhanh trên Windows

> **Hoạt động ngay 100% không cần API key:** Mọi tính năng đọc PDF, cử chỉ tay, Highlight, xuất `_noted.pdf`, tài khoản, kho tài liệu, ra lệnh giọng nói (`Web Speech API` trên Chrome/Edge), tóm tắt cục bộ và đo thực nghiệm đều chạy sẵn ngay sau khi cài đặt.

### Cách 1 — Cài & chạy một chạm
1. Đảm bảo máy có **Python 3.10, 3.11 hoặc 3.12 bản 64-bit** (khuyến nghị 3.11).
2. Nhấp đúp **`install.bat`** một lần (cần Internet để cài thư viện trong `.venv` và kiểm tra model MediaPipe).
3. Nhấp đúp **`run.bat`** — trình duyệt tự mở tại **[http://127.0.0.1:8000](http://127.0.0.1:8000)**.
4. Bấm **Import PDF** và chọn ngay tài liệu mẫu đóng gói sẵn: **`samples/tai_lieu_mau_hci.pdf`** (10 trang tiếng Việt có đủ khung mục tiêu kiểm tra từng tính năng).
5. Bấm **Bật camera**, đưa tay vào khung hình và trải nghiệm. Nhấn `Ctrl+C` trong cửa sổ terminal khi dừng.

### Cách 2 — Chạy bằng PowerShell
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m AI.download_model
.\.venv\Scripts\python.exe -m Backend.check_install
.\.venv\Scripts\python.exe run.py
```
- Đổi cổng khi cổng 8000 bị chiếm: `.\.venv\Scripts\python.exe run.py --port 8001`.
- Nếu muốn nâng cấp giọng nói trực tuyến & tóm tắt AI đám mây (tùy chọn): sao chép `.env.example` thành `.env` tại thư mục gốc và điền `GEMINI_API_KEY` và/hoặc `GROQ_API_KEY`, sau đó khởi động lại `run.bat` (không đưa `.env` lên Git).

---

## 3. Hướng dẫn nhanh Cử chỉ & Giọng nói

| Thao tác | Cử chỉ không chạm | Giọng nói mẫu (bắt đầu bằng `"Hệ thống"`) |
|---|---|---|
| **Cuộn mượt liên tục** | Duỗi 2 ngón **Trỏ & Giữa** (gập Nhẫn & Út), đẩy lên / kéo xuống | — |
| **Chuyển trang kế / trước** | Xòe bàn tay ổn định ≥ 60 ms rồi quẹt ngang Trái / Phải | `"Hệ thống trang tiếp"` / `"Hệ thống trang trước"` |
| **Nhảy tới trang bất kỳ** | — | `"Hệ thống chuyển tới trang 6"` (hỗ trợ tự sửa: *"trang 5 à nhầm trang 6"*) |
| **Đọc ↔ Highlight** | Giơ **ngón Cái** hướng lên giữ **0.6s** | `"Hệ thống highlight"` / `"Hệ thống đọc"` |
| **Tô Highlight / Tẩy / Hoàn tác** | Chụm **Cái & Trỏ** để tô sáng theo dòng; tách để nhấc bút | `"Hệ thống tẩy nét"` / `"Hệ thống hoàn tác"` |
| **Khóa / Mở khóa tay an toàn** | Giữ **nắm đấm** trong **0.7s** (chống *Midas Touch*) | `"Hệ thống khóa tay"` / `"Hệ thống mở khóa"` |
| **Gọi Micro giọng nói** | Giơ **ngón Cái & Út** giữ **0.5s** (hoặc nhấn phím `V`) | `"Hệ thống tìm định lý Fitts"` / `"Hệ thống ghi chú ..."` |
| **Tóm tắt trang AI** | Nút **Tóm tắt** trên thanh công cụ | `"Hệ thống tóm tắt trang này"` |
| **Hiệu chỉnh tay 5 giây** | Nút **Hiệu chỉnh 5s** (3 tư thế mẫu cá nhân hóa) | `"Hệ thống hiệu chỉnh"` |

---

## 4. Tổ chức mã nguồn (Kiến trúc 4 tầng)

```text
gesture-/
├── AI/                        # Tầng 1: Computer Vision, bộ lọc, FSM cử chỉ, Touchpad, Note & Hiệu chỉnh (0 import web)
│   ├── hand_detector.py       # Bao gói MediaPipe Hand Landmarker (VIDEO mode, CPU)
│   ├── hand_tracker.py        # Bám tay chính (Kalman + ngưỡng tỷ lệ lòng bàn tay)
│   ├── note_engine.py         # Động cơ Highlight/Note với pinch hysteresis & nắn dòng
│   ├── calibration.py         # Hiệu chỉnh 5 giây (3 bước) + AdaptiveGainController
│   ├── filters/one_euro.py    # Bộ lọc làm mượt One-Euro 3D
│   ├── gestures/              # pose.py, kinematics.py, fsm.py (Swipe), meta_fsm.py (Lock/Highlight/Voice)
│   ├── touchpad/              # geometry.py, fsm.py, physics.py (CD-gain + quán tính), hud.py, pipeline.py
│   └── models/                # hand_landmarker.task + LICENSE
├── Backend/                   # Tầng 2: FastAPI, WebSocket, SQLite, Voice NLP & Study Telemetry
│   ├── main.py                # Khai báo HTTP/WebSocket routes, bảo vệ localhost/CSRF & Cache-Control
│   ├── service.py             # Quản lý phiên camera đơn chủ sở hữu, heartbeat & watchdog
│   ├── camera/                # source.py (OpenCV), runtime.py (vòng xử lý AI + lọc revision/context)
│   ├── voice.py               # Bộ phân tích 34 lệnh tiếng Việt, sửa lỗi tức thì & Groq/Gemini STT/Tóm tắt
│   ├── database.py            # SQLite DAO + tự động migrate schema (users, preferences, documents, notes, summaries, study)
│   ├── auth.py, preferences.py, documents.py, notes.py, summaries.py
│   └── study.py               # Tính SUS, mỏi tay, tách độ trễ cử chỉ/giọng nói, Midas Touch & xuất CSV UTF-8 BOM
├── Frontend/                  # Tầng 3 & 4: Core JS Controllers + Raycast 5-View UI Shell
│   ├── index.html, styles.css # 5 phân khu, Dual-Theme (Sáng/Tối), Command Palette Ctrl+K, SUS Modal
│   ├── ui_shell.js            # Presentation shell thuần (không gọi fetch, giao tiếp qua callback)
│   ├── app.js                 # Điều phối trung tâm kết nối toàn bộ controller
│   ├── pdf_viewer.js, camera_client.js, scroll_renderer.js, note_controller.js, annotation_store.js
│   ├── voice_controller.js, summary_store.js, account_client.js, study_client.js
│   └── vendor/                # PDF.js 5.4.624 & pdf-lib đóng gói nội bộ
├── samples/
│   └── tai_lieu_mau_hci.pdf   # Dữ liệu PDF mẫu 10 trang tiếng Việt chuẩn cho kiểm thử & thực nghiệm
├── tests/                     # Kiểm thử tự động AI, Touchpad, Backend, Frontend Node.js & Browser
├── STUDY_GUIDE.md             # Quy trình đo lường thực nghiệm 5–10 người dùng, SUS & phân tích CSV
├── TEST_REPORT.md             # Tổng hợp kết quả kiểm thử tự động và giới hạn thực tế
└── THIRD_PARTY.md             # Danh mục giấy phép thư viện và mô hình bên thứ ba
```

---

## 5. Tài liệu Thực nghiệm, Kiểm thử & Xử lý lỗi thường gặp

- **Quy trình đánh giá 5–10 người dùng:** Xem chi tiết tại [STUDY_GUIDE.md](STUDY_GUIDE.md) (kèm file mẫu `samples/tai_lieu_mau_hci.pdf`, quy trình Counterbalancing, phím tắt kín `Alt+T` / `Alt+X` / `Alt+E`, khảo sát 10 câu SUS + thang mỏi tay và xuất Excel CSV).
- **Báo cáo kiểm thử tự động:** Xem chi tiết các bộ kiểm tra đã chạy tại [TEST_REPORT.md](TEST_REPORT.md).
- **Lệnh kiểm chứng nhanh cho lập trình viên:**
  ```powershell
  .\.venv\Scripts\python.exe -m Backend.check_install
  .\.venv\Scripts\python.exe -m tests.backend.test_database
  .\.venv\Scripts\python.exe -m tests.backend.test_preferences_and_notes
  .\.venv\Scripts\python.exe .agents\skills\gesture-codebase-architect\scripts\audit_codebase.py
  .\.venv\Scripts\python.exe .agents\skills\gesture-ui-motion-qa\scripts\verify_ui_motion.py
  node tests/frontend/account_and_notes.test.mjs
  node tests/frontend/touchpad.test.mjs
  node tests/frontend/highlight_scroll.test.mjs
  node tests/frontend/ui_shell_and_motion.test.mjs
  node tests/frontend/voice.test.mjs
  ```
- **Xử lý nhanh sự cố hay gặp:**
  - *Camera không mở:* Đóng các ứng dụng đang chiếm webcam (Zoom, Teams, Camera); cấp quyền Camera cho ứng dụng Desktop trong Windows Settings; hoặc thử đổi `Camera 1` ở thanh chọn thiết bị.
  - *Camera đen trên một số driver Windows:* Chạy `$env:HMI_CAMERA_API="MSMF"` rồi khởi động lại `.\run.bat`.
  - *Trình duyệt còn giữ giao diện cũ sau khi pull code:* Tải lại cứng bằng **Ctrl + F5**.
  - *Điều kiện triển khai:* Đây là ứng dụng web cục bộ chạy trên máy có webcam (1 tab giữ camera tại một thời điểm, chạy 1 worker Uvicorn). Hình ảnh webcam và tọa độ tay được xử lý trực tiếp trên máy, không gửi video lên máy chủ bên ngoài.

---

## 6. Nguồn tham khảo & Giấy phép

- [MediaPipe Hand Landmarker (Google AI Edge)](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker)
- [PDF.js (Mozilla)](https://mozilla.github.io/pdf.js/) & [FastAPI](https://fastapi.tiangolo.com/)
- Dix, Finlay, Abowd & Beale — *Human–Computer Interaction*; John Brooke (1986) — *SUS: A Quick and Dirty Usability Scale*.
- Chi tiết giấy phép bên thứ ba xem tại [THIRD_PARTY.md](THIRD_PARTY.md).
