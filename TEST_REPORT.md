# Báo cáo kiểm thử

## Bản hoàn thiện Đa phương thức, Cá nhân hóa & Đo thực nghiệm HCI — 05/12/2026

Bổ sung và kiểm chứng đầy đủ các nhóm tính năng hoàn thiện:
- **Hệ thống đo thực nghiệm người dùng (`Backend/study.py`, `Frontend/study_client.js`, `#susDialog`):**
  - Tách công bằng số tác vụ theo điều kiện (`mouse_baseline`: 4 tác vụ lõi `T1–T4`; hai điều kiện cử chỉ: 6 tác vụ `T1–T6`), tự tính `core_duration_sec` (`T1+T2+T3+T4`) để so sánh ngang.
  - Hỗ trợ ghi nhận tác vụ **Không đạt / Bỏ qua** (`Alt+X`, `task_fail`), lỗi quan sát (`Alt+E`), chuyển tác vụ (`Alt+T`), tự tạm dừng đồng hồ khi mở khảo sát SUS 10 câu (Brooke, 1986) và thang đo **mỏi tay Gorilla Arm (1–5)**.
  - Tách riêng độ trễ WebSocket cử chỉ (`avg_gesture_latency_ms`, `p95_gesture_latency_ms`) khỏi độ trễ STT giọng nói (`avg_voice_stt_ms`), chuẩn hóa công thức `interaction_success_rate_pct` trên lệnh chủ đích và tính riêng `false_triggers_per_min` cho bài đo Midas Touch `T6`.
  - Bổ sung xác nhận đồng thuận ẩn danh (*Informed Consent*, kiểm tra ở cả Frontend và HTTP 400 Backend) và xuất CSV UTF-8 BOM mở chuẩn bằng Excel.
- **Cô lập hồ sơ cá nhân & Đồng bộ tóm tắt AI (`Backend/database.py`, `Backend/preferences.py`, `Backend/summaries.py`):**
  - 4 chế độ bối cảnh (`Ngồi gần`, `Cân bằng`, `Đứng xa`, `Chống rung`), bật/tắt âm báo phản hồi, đồng bộ cấu hình hiệu chỉnh tay 5s, giao diện Sáng/Tối, vị trí khung tóm tắt và nội dung tóm tắt từng trang PDF theo từng tài khoản; hỗ trợ người dùng Khách áp dụng độ nhạy ngay trong phiên camera.
- **Dữ liệu mẫu chuẩn:** Đóng gói file `samples/tai_lieu_mau_hci.pdf` (10 trang văn bản tiếng Việt UTF-8 có sẵn khung mục tiêu cho `T1`, `T3`, `T4`, `T6`).

### Kết quả kiểm thử tự động đã chạy (Windows x64, Python 3.10.11, MediaPipe 1.1.1, OpenCV 4.11.0)

| Bộ kiểm thử / Công cụ QA | Lệnh thực thi | Kết quả |
|---|---|---|
| Môi trường & Model MediaPipe thật | `.\.venv\Scripts\python.exe -m Backend.check_install` | **PASS** — MediaPipe 1.1.1 nạp và chạy suy luận trên khung ảnh mẫu |
| SQLite DAO & Auto-Migration | `.\.venv\Scripts\python.exe -m tests.backend.test_database` | **5 / 5 PASS** (users, auth, preferences, notes, summaries & study migration) |
| Backend API, Preferences, Notes, Summaries & Study CSV | `.\.venv\Scripts\python.exe -m tests.backend.test_preferences_and_notes` | **10 / 10 PASS** (bao gồm kiểm tra `consent_confirmed=False` trả 400, `task_fail`, tách độ trễ cử chỉ/giọng nói, `false_triggers_per_min`, `fatigue_score`, SUS = 100.0 và tiêu đề CSV UTF-8 BOM) |
| Kiến trúc 4 tầng & Ranh giới module | `.\.venv\Scripts\python.exe .agents\skills\gesture-codebase-architect\scripts\audit_codebase.py` | **5 / 5 PASS** (`AI/` độc lập 0 import web, 11 ES modules không vòng lặp, 224 DOM ID duy nhất, đồng bộ `?v=hci-15`) |
| Giao diện, Hoạt ảnh GPU & Dual-Theme QA | `.\.venv\Scripts\python.exe .agents\skills\gesture-ui-motion-qa\scripts\verify_ui_motion.py` | **4 / 4 PASS** (13 `@keyframes` GPU-safe, 5 phân khu, 6 story screens, `#commandDialog`, `/favicon.ico` 200) |
| Frontend Node.js — Tài khoản, Notes, Summaries & Study | `node tests/frontend/account_and_notes.test.mjs` | **7 / 7 nhóm PASS** (160 DOM ID khớp `index.html`, baseline 4 tác vụ, `failTask`, Midas Touch `T6`, tạm dừng đồng hồ, SUS & mỏi tay) |
| Frontend Node.js — Touchpad & Scroll 60 Hz | `node tests/frontend/touchpad.test.mjs` | **7 / 7 nhóm PASS** |
| Frontend Node.js — Highlight, Export PDF & META/Calibration | `node tests/frontend/highlight_scroll.test.mjs` | **3 / 3 nhóm PASS** |
| Frontend Node.js — UI Shell, 34 lệnh giọng nói & Command Palette | `node tests/frontend/ui_shell_and_motion.test.mjs` | **4 / 4 nhóm PASS** |
| Frontend Node.js — Bộ phân tích giọng nói cục bộ & Sticky Notes | `node tests/frontend/voice.test.mjs` | **3 / 3 nhóm PASS** |

> **Phân biệt phạm vi kiểm thử:** Toàn bộ bảng trên là **kiểm thử chức năng và hồi quy tự động** dùng nguồn ảnh/sự kiện mô phỏng nhằm bảo đảm tính đúng đắn của phần mềm. Độ mượt FPS webcam thật, độ chính xác nhận diện dưới ánh sáng thực tế, điểm SUS và cảm nhận mỏi tay được đo riêng trong **thực nghiệm 5–10 người dùng thật** theo hướng dẫn tại [STUDY_GUIDE.md](STUDY_GUIDE.md).

---

## Ghi chú PDF bằng ngón trỏ — 10/11/2026

Thêm chế độ Note: con trỏ ngón trỏ, chụm cái/trỏ để viết, tách để nhấc bút;
bút, màu, độ dày, tẩy nguyên nét, hoàn tác, tự lưu và tải PDF có ghi chú.
Chế độ Đọc giữ touchpad/swipe. Context và revision tách sự kiện theo lần đổi
trang/chế độ; mất tay, mất kết nối hoặc đổi tay kết thúc nét đang viết.

### Kết quả đã chạy

- Windows, Python 3.11.9; Playwright 1.65.0 với Microsoft Edge headless.
- `python -B -m pytest tests -q -p no:cacheprovider -o faulthandler_timeout=40`:
  **61 passed**, gồm 57 test AI/backend/touchpad và 4 test trình duyệt.
  Có một cảnh báo deprecation Starlette/TestClient với httpx, không có test lỗi.
- `node tests/frontend/touchpad.test.mjs`: **6 nhóm kiểm tra đạt** trên Node 26.13.0.
- Kiểm tra AI: ngưỡng chụm/mở theo kích thước tay, chống rung tại ngưỡng,
  yêu cầu tách ngón sau mất dấu/khựng/khởi tạo, dữ liệu đầu vào không hợp lệ.
- Kiểm tra backend: Note không phát cử chỉ đọc; chuyển về Đọc hoạt động lại;
  revision cũ không ghi đè chế độ mới; kiểm tra schema và phiên camera.
- Edge chạy PDF.js thật, kích thước 1440×1100, devicePixelRatio 2: vẽ bằng chuột,
  zoom, đổi trang, tẩy, hoàn tác, khôi phục sau reload, tách ghi chú theo tài liệu,
  bộ nhớ lưu trữ lỗi vẫn giữ dữ liệu trong phiên.
- Xuất PDF bằng pdf-lib, đọc và render lại bằng PDF.js: còn văn bản gốc, nét đúng
  vị trí (sai lệch biên pixel dưới 4 px ở scale 1), cả trang thường và trang xoay
  90° có CropBox lệch gốc.
- Luồng tay giả → NoteEngine → API/WebSocket thật → con trỏ/nét trên Edge:
  hover không vẽ, pinch có nét, mất tay không nối nét, đổi trang khi đang chụm
  không vẽ nhầm; bỏ sự kiện context cũ/trùng và cử chỉ đọc trong chế độ Note.
- Đã xem ảnh giao diện sau khi đưa thanh công cụ Note lên trên tài liệu.

### Kiểm tra thủ công trước khi demo

1. Chạy lại `run.bat`, Ctrl+F5, mở PDF, chọn Note và bật camera.
2. Tách cái/trỏ, ngắm bằng vòng tròn màu; chụm để gạch chân/vẽ, tách để dừng.
3. Thử tay trái/phải, thay đổi khoảng cách, giữ yên, di chuyển chậm/nhanh và ánh sáng.
4. Rút tay/che tay rồi đưa lại khi vẫn chụm: không được viết tiếp cho đến khi tách
   rồi chụm lại. Thử đổi trang, zoom, chuyển Đọc/Note và tắt/bật camera.
5. Tẩy/hoàn tác, tải PDF, mở bản tải trong trình đọc khác; mở lại bản gốc trong
   cùng trình duyệt/địa chỉ để kiểm tra khôi phục ghi chú đã lưu.

Chưa thử webcam vật lý, chưa đo độ chính xác hoặc độ trễ camera đến màn hình.
Kiểm thử trình duyệt dùng tọa độ tay tổng hợp, không đánh giá chất lượng MediaPipe
trong ánh sáng thực. Nét xuất được ghép vào nội dung PDF; không xuất dạng annotation
có thể chỉnh sửa riêng trong trình đọc khác. Lịch sử hoàn tác chỉ tồn tại trong phiên.

## Touchpad ảo: cải thiện phản hồi — 09/11/2026

Thay đổi: một lớp lọc cho chuyển động cuộn; deadzone giữ chuyển động nhỏ qua nhiều
frame; tính vận tốc, quán tính theo thời gian; khởi tạo lại điểm chạm; giữ ổn định
tay chính; sửa điều kiện đứng yên của swipe. Web dùng WebSocket có sequence,
không cuộn OS đồng thời và không phát lại delta từ polling. Frontend dùng một vòng
requestAnimationFrame, xóa chuyển động chờ khi ngắt kết nối, đổi trang hoặc ẩn tab.

### Kết quả tự động

- Python 3.11.9, MediaPipe 1.1.1, OpenCV 4.11.0 trên Windows.
- `python -B -m pytest tests -q -p no:cacheprovider -o faulthandler_timeout=20`:
  **49 passed**. Có một cảnh báo deprecation TestClient/httpx như trước.
- Bổ sung sau phản hồi không cuộn được khi đẩy hai ngón lên: tracker trước đó
  reset tay mỗi frame ở 6 FPS vì quá hạn 150 ms. Đã giữ tay trùng vị trí/nhãn
  trong khoảng xử lý tối đa 200 ms, vẫn reset khi mất tay hoặc đổi sang tay khác.
  Sáu test mới kiểm tra toàn luồng tracker + touchpad ở 6/10/30 FPS, cả hai chiều.
  Chưa xác nhận FPS thực tế của người dùng; đây là lỗi tái hiện bằng giả lập.
- Thêm test cho 15/30/60 FPS, cuộn chậm, quán tính theo thời gian, rung khi giữ yên,
  chạm lại ở vị trí mới, mất dấu và khôi phục, timestamp trùng/camera khựng, đổi thứ
  tự hai tay, swipe trái/phải qua filter, và chuyển động ngay từ frame đầu.
- Test swipe cũ được thêm đoạn giữ tay đủ 60 ms; không bỏ các assertion về nhận
  đúng chiều, chống hạ tay và phục hồi sau mất dấu.
- Test backend kiểm tra web không bật OS scroller, sự kiện có sequence tăng,
  hàng đợi tối đa bốn sự kiện và không chuyển sự kiện sang phiên khác.
- **6 nhóm kiểm tra JavaScript pass** trong V8 với đồng hồ, WebSocket, fetch và
  requestAnimationFrame giả lập. Mã test nằm ở `tests/frontend/touchpad.test.mjs`.
  Kiểm tra giữ kết nối lúc start, chống trùng/polling, reconnect/stop, phản hồi ở
  frame màn hình kế tiếp, bỏ dữ liệu cũ/ẩn trang và đổi chiều không kéo theo chiều cũ.
  Đây không phải test DOM/trình duyệt thật. Nếu có Node hỗ trợ ES modules, chạy:
  `node --experimental-default-type=module tests/frontend/touchpad.test.mjs`.
- `python -B -m Backend.check_install`: model thật chạy được trên ảnh trống;
  không mở webcam vật lý.

### Phép đo giả lập có thể lặp lại

Di chuyển đều 0,1 đơn vị tọa độ chuẩn hóa/giây trong một giây, palm height 0,15;
chỉ đo đầu ra của KinematicsEngine, chưa tính hệ số 0,85 ở frontend:

| FPS | Trước sửa: tổng delta | Sau sửa: tổng delta |
|---|---:|---:|
| 15 | -36,55 | -122,11 |
| 30 | -27,61 | -122,28 |
| 60 | 0 | -122,42 |

Đã tăng độ nhạy mặc định có chủ đích; độ chênh giữa các FPS sau sửa dưới 0,3% trong
phép đo này. Test còn kiểm tra tốc độ 0,02 và 0,5 với giới hạn chênh dưới 6%.
Ở tốc độ 0,1, delta đầu tiên xuất hiện sau khoảng 33–67 ms tùy FPS. Đây là thời gian
thuật toán trên dữ liệu giả, **không phải độ trễ camera đến màn hình**.

### Cần kiểm tra bằng webcam trước khi demo

1. Chạy lại server, Ctrl+F5, mở PDF dài ở chế độ Vừa chiều rộng.
2. Cuộn chậm/nhanh hai chiều; giữ yên; gập hai ngón rồi chạm lại ở vị trí khác.
3. Thêm tay thứ hai, rút tay chính, đưa lại tay vào khung; không được nhảy trang.
4. Vuốt ngang sau khi giữ tay mở; thử tại trang đầu/cuối và cuộn qua ranh giới trang.
5. Tắt/bật camera, đổi PDF, chuyển tab và ngắt/kết nối lại WebSocket.
6. Thử nhiều khoảng cách/ánh sáng/người dùng, ghi số nhận nhầm và độ trễ cảm nhận.

Chưa đo độ chính xác, FPS webcam thực hoặc độ trễ đầu cuối. Các báo cáo bên dưới
là lịch sử; danh sách lỗi chưa sửa trong báo cáo 08/11 không mô tả bản hiện tại.

## Tổ chức lại thư mục — 08/11/2026

Môi trường kiểm tra lần này: Windows x64, Python 3.11.9, MediaPipe 1.1.1,
OpenCV 4.11.0. Đã cài thêm pytest 9.2.0 và httpx 0.28.1 trong `.venv` theo
giới hạn phiên bản của `requirements-dev.txt`.

| Kiểm tra | Kết quả |
|---|---|
| Bộ test trước khi chuyển thư mục | 14 passed |
| `.venv/Scripts/python.exe -m pytest tests -q -p no:cacheprovider -o faulthandler_timeout=20` sau khi chuyển | 14 passed: 6 AI, 8 backend |
| `python -m Backend.check_install` bằng Python trong `.venv` | Model thật chạy được trên ảnh trống; không bật webcam |
| Chạy `run.py --no-browser --port <cổng trống>` từ thư mục ngoài repository | Server khởi động; `/api/health` trả `ok=true`, `model_ready=true` |
| HTTP `/`, JS/CSS ứng dụng, PDF.js, PDF worker và OpenJPEG WASM | HTTP 200 và nội dung không rỗng |
| Kiểm tra cú pháp các module Python trong AI, Backend, tests | Đạt |
| Đối chiếu bản sao lưu 233 file do Git theo dõi | Tất cả file có bản tương ứng; 224 file ngoài phạm vi chỉnh sửa/di chuyển giữ nguyên SHA-256 |
| Camera source sau khi chuyển | Giữ nguyên nội dung từng byte |
| Runtime và service sau khi đổi import | AST phần xử lý giữ nguyên |
| Kiểm kê test/helper sau khi tách | Giữ nguyên 21 định nghĩa hàm/lớp, trong đó có đủ 14 ca test |

Bộ test có một cảnh báo deprecation Starlette/TestClient với httpx ở cả trước
và sau khi chuyển; không có ca test thất bại ở kết quả kiểm tra cuối cùng.
Nguồn ảnh backend là giả lập, dữ liệu tay AI là tọa độ giả lập. Kiểm tra HTTP
xác nhận server phục vụ tài nguyên; chưa phải kiểm thử thao tác trong trình duyệt.

Phạm vi thay đổi là tổ chức package, import, helper test và tài liệu. Thuật toán
AI, frontend, model, tài nguyên PDF.js, script chạy/cài đặt được giữ nguyên.
Chưa đo FPS, độ trễ đầu cuối hay độ chính xác cử chỉ bằng webcam vật lý.

Các vấn đề từ đợt review trước vẫn cần sửa trong các task tiếp theo: WebSocket
client bị đóng khi bắt đầu polling, phối hợp bộ lọc với ngưỡng FSM, điều kiện
đứng yên, theo dõi cùng một tay, phản hồi chuyển trang và cách ly sự kiện theo phiên.
Việc 14 test cũ đạt không chứng minh các tình huống chưa được các test đó bao phủ.
Phân công và message commit nằm trong [COMMIT_GUIDE.md](COMMIT_GUIDE.md).

## Lịch sử: bản baseline đóng gói ngày 26/10/2026

Phần bên dưới giữ lại báo cáo của bản cũ; đường dẫn và mô tả tính năng ở đây
thuộc thời điểm đóng gói đó. Lệnh kiểm thử hiện tại dùng `pytest tests -q`.

Ngày đóng gói: 26/10/2026.

## Môi trường và kết quả

- Môi trường thực thi kiểm tra: Linux x86-64, Python 3.12.14, Chromium 134.
- Thư viện ứng dụng đúng các phiên bản trong `requirements.txt`.
- `pytest Backend/tests -q`: **7 passed**. Có một cảnh báo deprecation từ
  Starlette/TestClient khi dùng httpx; không có test thất bại.
- Model Hand Landmarker thật nhận được **2 tay, mỗi tay 21 landmarks** trên ảnh
  mẫu chính thức của MediaPipe. Ảnh trống trả danh sách tay rỗng.
- Kiểm tra giao diện bằng trình duyệt tự động, có backend thật và model thật.
  Nguồn camera được thay bằng ảnh mẫu phát liên tục để kiểm tra toàn bộ đường
  xử lý trong môi trường không có webcam.
- Bộ giải phụ thuộc pip tìm được wheel cho Windows x64 / Python 3.10.
  Đây là kiểm tra phân giải gói, **không phải** chạy ứng dụng trên Windows.

## Các tình huống đã kiểm tra

| Tình huống | Kết quả mong muốn đã quan sát |
|---|---|
| Chưa mở PDF | Nút Bật camera bị khóa |
| Mở PDF 3 trang | Hiện trang đầu và bộ đếm 1 / 3 |
| Nút trang tiếp / trước | Hiện đúng trang 2 rồi quay lại trang 1 |
| Bật nhận diện với nguồn ảnh thử | Model thật trả 2 tay; MJPEG hiển thị ảnh có khớp |
| Tắt rồi bật lại | Phiên cũ dừng; phiên mới chạy được |
| Import PDF khác khi đang nhận diện | Dừng camera trước khi mở tài liệu mới |
| File .pdf không hợp lệ | Báo lỗi và không cho bật camera khi không còn PDF |
| Đổi chiều rộng trình duyệt | PDF được render lại cho vừa vùng hiển thị |
| Hai tab cùng xin camera | Tab thứ hai nhận 409, không mở camera thứ hai |
| Lệnh dừng từ phiên cũ | Không dừng nhầm phiên mới |
| Thiếu heartbeat | Watchdog kết thúc phiên |
| Nguồn camera báo lỗi | Trả trạng thái lỗi và đóng nguồn |
| Backend shutdown | Dừng runtime đang hoạt động |
| Trang khác gọi POST API | Từ chối Origin không cùng nguồn |

Trong kiểm tra thực, MediaPipe mất khoảng 5 giây để đóng graph. Giới hạn chờ
đã được điều chỉnh để camera có thể dừng hoàn tất trước khi mở phiên tiếp theo.
Thời gian này là thời gian giải phóng model, không phải độ trễ xử lý mỗi frame.

## Giới hạn cần hiểu đúng

- Chưa truy cập webcam vật lý của bạn và chưa chạy `install.bat` trên laptop
  Windows của bạn. Driver, quyền camera và thư viện DLL cần kiểm tra tại máy đó.
- Kiểm tra bằng ảnh mẫu không đo độ chính xác trên video tay chuyển động, không
  đo độ trễ từ cảm biến webcam đến màn hình, và không bảo đảm một mức FPS cụ thể.
- Bản này nhận diện cấu trúc bàn tay; chưa nhận diện vuốt trái/phải để đổi slide.
- Chạy local trên máy có webcam. Chưa phải dịch vụ web nhận webcam từ máy khác.

## Checklist thử trên laptop

1. Chạy `install.bat` đến khi báo thành công, sau đó chạy `run.bat`.
2. Import PDF của nhóm và thử nút trang trước / sau.
3. Bật camera; đưa một rồi hai tay vào khung hình; kiểm tra các điểm bám theo tay.
4. Hạ tay khỏi khung: số bàn tay trở về 0, không còn khung xương cũ.
5. Tắt rồi bật lại; thử thay PDF khi camera đang chạy.
6. Đóng tab; camera cần được giải phóng. Nếu không, kiểm tra terminal và README.

Ảnh kiểm tra: https://storage.googleapis.com/mediapipe-tasks/hand_landmarker/woman_hands.jpg
Ảnh mẫu và PDF kiểm tra không được đóng gói vào ứng dụng.
