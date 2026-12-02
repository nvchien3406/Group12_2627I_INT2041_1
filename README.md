# Gesture Slide Baseline

Baseline chạy local: **chọn PDF → Bật camera → nhận diện bàn tay và cử chỉ vuốt**.
Tối đa 2 tay; ảnh soi gương. Có nút và phím mũi tên để chuyển trang PDF.
Pipeline cử chỉ dùng MediaPipe, One-Euro Filter và FSM theo quy tắc:
`SWIPE_RIGHT` chuyển trang tiếp, `SWIPE_LEFT` chuyển trang trước.
Phiên bản hiện tại hỗ trợ **touchpad ảo hai ngón**, không phải lệnh tự cuộn đến khi ra hiệu dừng.
Độ ổn định trên webcam cần được kiểm tra theo thiết bị và người dùng; xem
[TEST_REPORT.md](TEST_REPORT.md) để phân biệt kết quả kiểm thử với giới hạn hiện tại.

## Ghi chú PDF bằng ngón trỏ — 10/11/2026

1. Dừng server cũ, chạy `run.bat`, tải lại web bằng **Ctrl+F5** và mở PDF.
2. Chọn **Note**, bật camera. Đưa tay vào giữa khung hình, tách ngón cái khỏi
   ngón trỏ: vòng tròn màu trên PDF cho biết vị trí bút. Di chuyển ngón trỏ để ngắm.
3. Chụm ngón cái và trỏ để viết; giữ chụm và di chuyển tay để tạo nét. Tách hai ngón
   để nhấc bút. Sau khi mất tay, đổi trang hoặc đổi chế độ, tách hai ngón rồi chụm lại.
4. Chọn màu, độ dày hoặc **Tẩy nét** (xóa cả nét chạm vào). **Hoàn tác / Ctrl+Z**
   khôi phục thao tác trên trang hiện tại. Có thể giữ chuột trái để vẽ khi không bật camera.
5. Chọn **Tải PDF có ghi chú** để tải bản mới có hậu tố `_noted.pdf`; bản gốc giữ nguyên.
   Nét xuất ra là nội dung vector trên PDF, không còn là các nét có thể tẩy riêng bằng
   công cụ Note khi mở lại bản xuất. Mở bản gốc để tiếp tục sửa các ghi chú đã tự lưu.

Trong Note, cử chỉ touchpad và swipe tạm tắt. Dùng thanh cuộn/chuột và nút đổi trang,
hoặc chọn **Đọc / Esc** để điều khiển bằng cử chỉ như trước. Con trỏ chỉ hiện khi
nhận được tay hoặc di chuyển chuột trên PDF; mất dấu tay sẽ nhấc bút, tránh nối nét sai.
Vị trí tay ánh xạ vào phần PDF đang nhìn thấy. Nét được lưu theo tọa độ trang PDF,
nên đi cùng trang khi cuộn, thu/phóng, xoay trang có sẵn và trình chiếu.

Ghi chú tự lưu trong **trình duyệt hiện tại**, nhận diện tài liệu bằng nội dung file.
Mở lại cùng PDF, cùng trình duyệt và cùng địa chỉ web để khôi phục; `localhost`,
`127.0.0.1` và các cổng khác nhau có vùng lưu riêng. Xóa dữ liệu trình duyệt sẽ xóa
bản tự lưu. Nếu bộ nhớ đầy, ứng dụng báo lỗi và vẫn cho tải PDF từ ghi chú trong phiên.
File PDF và ghi chú được xử lý trong trình duyệt; không tải lên backend.

Các phần chính: `AI/note_engine.py` nhận diện pinch và lọc đầu ngón trỏ;
`Backend/camera/runtime.py` chọn engine theo chế độ; `Frontend/note_controller.js`
quản lý con trỏ/nét; `Frontend/annotation_store.js` lưu và xuất PDF. Ngưỡng chụm/mở
mặc định là 0,28/0,45 lần kích thước lòng bàn tay, thời gian xác nhận 35 ms.
Đây là tham số thuật toán, không phải cam kết độ trễ đầu cuối; cần thử với webcam thật.
Thư viện xuất PDF đã đóng gói, không cần cài thêm dependency để chạy ứng dụng.

## Touchpad ảo — bản cải thiện phản hồi 09/11/2026

- Duỗi ngón trỏ và giữa, gập ngón nhẫn và út để chạm. Đẩy tay lên để đọc xuống;
  kéo tay xuống để đọc lên. Chọn **Vừa chiều rộng** để thấy rõ chuyển động cuộn.
- Gập hai ngón để nhấc; vuốt nhanh rồi nhấc có quán tính ngắn. Chạm lại để phanh.
  Mất dấu tạm thời sẽ giữ trạng thái nhưng không tự đoán thêm chuyển động.
- Xòe tay, giữ ổn định ít nhất 60 ms rồi vuốt ngang để đổi trang.
- `run.bat`: chỉ điều khiển PDF trong web. `run_touchpad.bat`: điều khiển cuộn hệ
  điều hành cho trình đọc PDF bên ngoài; không chạy đồng thời hai chương trình.
- WebSocket truyền delta có số thứ tự; polling chỉ lấy trạng thái và dự phòng vuốt
  ngang, không phát lại delta cuộn cũ. Chuyển sang tab khác sẽ dừng camera.
- Sau khi cập nhật code: dừng server cũ, chạy lại `run.bat`, dùng **Ctrl+F5** trên web.
  Không cần cài thêm thư viện cho thay đổi này.

Thông số cần tinh chỉnh bằng webcam nằm trong `AI/touchpad/physics.py`: `gain`
điều chỉnh độ nhạy, `deadzone` điều chỉnh dung sai rung, `friction` điều chỉnh độ
trôi sau khi nhấc (gần 1 thì trôi lâu hơn). Bộ lọc điểm tiếp xúc dùng cutoff 6 Hz;
luồng cuộn chỉ lọc một lần. Xem các phép đo giả lập và giới hạn trong báo cáo kiểm thử.

## Chạy trên Windows

1. Clone/pull repository hoặc giải nén toàn bộ ZIP. Mở thư mục gốc có `run.bat`.
2. Cần Python **3.10, 3.11 hoặc 3.12 bản 64-bit**. Khuyến nghị 3.11.
   Bộ cài tự tìm bản phù hợp bằng Python Launcher; không lấy Python 3.14 làm môi trường cho baseline này.
3. Nhấp đúp **install.bat** một lần. Cần Internet để cài các gói Python.
   Đợi hiện thông báo thành công; không bấm Ctrl+C trong lúc tạo `.venv`.
4. Nhấp đúp **run.bat**. Giữ cửa sổ terminal này mở. Trình duyệt sẽ mở
   [http://127.0.0.1:8000](http://127.0.0.1:8000).
5. Bấm **Import PDF**, chọn file. Khi trang đầu đã hiện, nút **Bật camera** được mở.
6. Bấm **Bật camera**, chờ nạp model, đưa tay vào khung hình. Các điểm trắng và
   đường nối màu là kết quả MediaPipe thật. Bấm **Tắt camera** khi xong.
   Mở/đóng model có thể mất vài giây; chờ thao tác hoàn tất trước khi bật lại.
7. Dừng server bằng Ctrl+C trong terminal.

Chỉ cần **một terminal**, không chạy thêm `http.server` cổng 5500.
Nếu máy đang chạy backend cũ cổng 8000, tắt backend đó trước.

### Chạy bằng PowerShell trong VS Code

Trong thư mục gốc, cài tự động:

```powershell
.\install.bat
.\run.bat
```

Hoặc cài thủ công nếu `python --version` đang là Python 3.10 đến 3.12:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m AI.download_model
.\.venv\Scripts\python.exe -m Backend.check_install
.\.venv\Scripts\python.exe run.py
```

Không bắt buộc activate môi trường; các lệnh chỉ rõ Python trong `.venv`.
Đổi cổng: `.\.venv\Scripts\python.exe run.py --port 8001`.
Muốn chọn Python chính xác:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -PythonPath "C:\duong-dan\python.exe"
```

## Tổ chức mã nguồn

| Thư mục | Chức năng | File nên đọc đầu tiên |
|---|---|---|
| Frontend | Giao diện, đọc PDF bằng PDF.js, gọi API, hiển thị ảnh đã vẽ khớp | app.js, pdf_viewer.js, camera_client.js |
| Backend | Phục vụ web, quản lý webcam/thread/phiên, gọi AI, trả trạng thái và sự kiện | main.py, service.py, camera/source.py, camera/runtime.py |
| AI | MediaPipe, lọc tọa độ, kiểm tra tư thế và nhận diện cử chỉ | hand_detector.py, filters/one_euro.py, gestures/fsm.py |
| tests/ai | Kiểm thử thuật toán và chống nhận nhầm bằng tọa độ giả lập | test_gesture_ai.py, test_gesture_robustness.py |
| tests/backend | Kiểm thử API, vòng đời camera và WebSocket bằng nguồn ảnh giả | test_baseline.py, test_gesture_ws.py |

```text
gesture-/
├── AI/
│   ├── hand_detector.py
│   ├── hand_tracker.py
│   ├── download_model.py
│   ├── filters/
│   ├── gestures/
│   ├── touchpad/
│   └── models/
├── Backend/
│   ├── main.py
│   ├── service.py
│   ├── check_install.py
│   └── camera/
│       ├── source.py
│       └── runtime.py
├── Frontend/
├── tests/
│   ├── ai/
│   ├── backend/
│   ├── touchpad/
│   └── frontend/
├── run.py / run.bat
├── run_touchpad.py / run_touchpad.bat
├── install.ps1 / install.bat
└── requirements.txt / requirements-dev.txt
```

Backend gọi AI; các module AI không import Backend. `Backend/camera/runtime.py`
điều phối nguồn ảnh, bộ lọc, FSM và preview; nguồn webcam nằm trong `source.py`.
Các file `__init__.py` đánh dấu package. Mỗi nhóm test có `helpers.py` riêng để
chia sẻ dữ liệu giả, không import helper từ một file test khác.
Phân công file và hướng dẫn commit: [COMMIT_GUIDE.md](COMMIT_GUIDE.md).

Các file `install.bat`, `run.bat`, `run.py`, `requirements.txt` nằm ở thư mục gốc.
Model có sẵn trong `AI/models/hand_landmarker.task`; PDF.js 5.4.624 có sẵn trong
`Frontend/vendor/pdfjs`. Vì vậy ứng dụng không cần CDN hoặc tải model khi đang sử dụng.
`AI/download_model.py` chỉ tải lại model nếu file bị thiếu/hỏng, có kiểm tra SHA-256.

## Luồng end to end

1. Frontend đọc PDF từ file người dùng chọn. PDF không được upload lên backend.
2. Nút Bật camera gọi POST `/api/camera/start` và nhận `session_id`.
3. Backend gọi `CameraRuntime.start`, tạo **một** nguồn camera local.
4. Thread capture lấy ảnh BGR liên tục, đặt vào bộ đệm chỉ giữ một frame mới nhất.
5. Runtime lấy frame, lật ngang một lần, gọi MediaPipe rồi giữ ổn định tay chính bằng
   `PrimaryHandTracker`. Touchpad xử lý tọa độ gốc và lọc chuyển động tiếp xúc một lần;
   luồng vuốt ngang dùng bộ lọc riêng trước GestureFSM.
6. Runtime vẽ khớp và tạo JPEG. Backend chuyển ảnh xem trước qua MJPEG;
   frontend chỉ hiển thị `<img>`, không lấy camera bằng `getUserMedia`.
7. Backend cung cấp sự kiện qua WebSocket `/ws/gesture/{session_id}`; frontend
   còn có polling trạng thái/cử chỉ dự phòng. Heartbeat mỗi 3 giây giữ phiên.
8. Tắt camera gửi lệnh dừng. Đổi PDF cũng dừng camera cũ. Đóng tab gửi beacon;
   nếu beacon không đến, backend dừng sau khi thiếu heartbeat khoảng 15 giây.

**Điều kiện triển khai:** Python phải chạy trên máy có webcam. Đây là ứng dụng web local.
Nếu đưa backend lên server Internet, camera đó sẽ là camera của server chứ không phải
webcam của người truy cập. V1 chỉ cho một tab giữ camera một lúc, dùng một worker Uvicorn.

## Đầu vào và đầu ra

`HandDetector.detect(mirrored_bgr, timestamp_ms)` nhận mảng uint8 H × W × 3 đã soi gương,
chuyển RGB nội bộ và gọi MediaPipe Tasks `detect_for_video`. Dù đầu vào từ webcam,
VIDEO mode phù hợp chuỗi frame được xử lý tuần tự trong worker; timestamp tăng dần.
Model nạp một lần khi bật, đóng khi tắt; chạy CPU, không yêu cầu CUDA.

Kết quả là danh sách tay, mỗi tay gồm:

```json
{
  "index": 0,
  "handedness": "Left",
  "handedness_score": 0.98,
  "landmarks": [
    {"x": 0.5, "y": 0.7, "z": 0.0}
  ]
}
```

Mảng landmarks thực có **21 phần tử**; ví dụ rút gọn chỉ hiển thị một phần tử.
x/y là tọa độ chuẩn hóa theo ảnh soi gương; z là độ sâu tương đối của landmark,
không phải phép đo khoảng cách tuyệt đối tới camera. `handedness_score` là độ tin cậy
phân loại tay trái/phải, không phải độ chính xác của toàn bộ khung xương.
Không có tay → danh sách rỗng. `index` là vị trí trong kết quả hiện tại, chưa phải ID
theo dõi bền vững giữa các frame. `PrimaryHandTracker` dùng vị trí và thông tin
trái/phải để giữ tay điều khiển, chờ ngắn khi mất dấu và reset khi chọn tay mới.

| API | Dữ liệu |
|---|---|
| GET /api/health | Trạng thái server và có model hay không |
| POST /api/camera/start | JSON `client_id` UUID, `camera_index` 0–4 → session_id và state |
| GET /api/camera/{session_id}/status | state, error, hands, frame_id, hand_count, fps, processing_ms, dropped_frames |
| GET /api/camera/{session_id}/preview | MJPEG đã có khớp tay; chỉ dùng khi phiên còn hiệu lực |
| POST /api/camera/{session_id}/heartbeat | Làm mới thời hạn phiên; không cần body |
| POST /api/camera/{session_id}/stop | Dừng và giải phóng camera; không cần body |
| POST /api/camera/{session_id}/interaction | JSON mode (`read`/`note`), context (1–128 ký tự), revision (số nguyên tăng dần từ 1) |
| WS /ws/gesture/{session_id} | GESTURE, SCROLL hoặc NOTE với timestamp, sequence riêng theo loại, mode và context; ping khi rảnh |

NOTE chứa `state` (`hover`, `draw`, `lost`), `x/y` chuẩn hóa trong khoảng 0–1
(null khi mất dấu) và `stroke_id`. Frontend đổi context mỗi lần đổi trang/chế độ
để bỏ sự kiện cũ. Backend bỏ yêu cầu có revision cũ. Status trả thêm
`interaction_mode`, `control_context`, `control_revision`.

API status còn trả `last_gesture`, `gesture_sequence` và `gesture_state`.

Các trạng thái: stopped, starting, running, stopping, error.
`processing_ms` gồm tiền xử lý, MediaPipe, vẽ và nén JPEG; không phải độ trễ đầu cuối.
FPS là tốc độ frame AI xử lý; dropped_frames tăng khi model chậm hơn camera là có chủ ý
để không tồn đọng frame cũ. Ảnh không được ghi ra ổ đĩa mặc định.

## Xử lý lỗi thường gặp

- **Không cài được MediaPipe / sai Python:** chạy `py -0p` để xem các Python đã có.
  Dùng Python 3.11 64-bit; nếu `.venv` cũ là Python khác, đổi tên thư mục đó rồi cài lại.
- **Camera không mở:** đóng ứng dụng Camera, Zoom hoặc Teams; thử Camera 1 thay cho 0.
  Trong Windows Settings → Privacy & security → Camera, bật quyền truy cập camera
  cho ứng dụng desktop. Ở thiết kế này, Python sử dụng camera nên có thể không thấy
  hộp xin quyền camera của trình duyệt.
- **Camera đen hoặc driver không hợp DirectShow:** trong PowerShell:
  `$env:HMI_CAMERA_API="MSMF"`, rồi chạy `.\run.bat`.
- **Lỗi DLL trên Windows:** kiểm tra Python x64 và Microsoft Visual C++ Redistributable x64.
  Gửi lại toàn bộ lỗi từ `Backend.check_install` để xác định DLL bị thiếu.
- **Thiếu model:** chạy `.\.venv\Scripts\python.exe -m AI.download_model`.
- **Nút camera bị khóa:** phải mở PDF thành công, server/model sẵn sàng và không còn
  thao tác import đang chạy. PDF có mật khẩu chưa được hỗ trợ; giới hạn file 50 MB.
- **Ảnh ngược:** ảnh đã lật trong Backend/camera/runtime.py. Không thêm `scaleX(-1)` ở frontend.
- **Cổng 8000 bị chiếm:** tắt server cũ hoặc dùng `run.py --port 8001`.
- **Camera chưa dừng do driver:** Ctrl+C server, đóng terminal nếu cần rồi chạy lại;
  ứng dụng không mở camera thứ hai trong khi thread cũ chưa thoát.
- **Đổi code:** lưu file, dừng server rồi chạy lại. Không dùng nhiều worker hoặc reload
  trong lúc camera đang hoạt động. Thay frontend có thể tải lại trang bằng Ctrl+F5.

## Kiểm thử dành cho người phát triển

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pytest tests -q
.\.venv\Scripts\python.exe -m Backend.check_install
```

Chạy riêng từng nhóm: `python -m pytest tests/ai -q` hoặc
`python -m pytest tests/backend -q` bằng Python trong `.venv`.
Các test tự động dùng nguồn ảnh giả để kiểm tra mở/dừng, quyền giữ camera và phiên cũ;
`Backend.check_install` chạy model thật trên ảnh trống. Webcam vật lý và quyền thiết bị
cần được kiểm tra trên máy Windows của nhóm. Xem TEST_REPORT.md để biết các kiểm tra
đã chạy khi đóng gói, phân biệt rõ nguồn ảnh thử với camera thật.

Kiểm thử trình duyệt là tùy chọn, dùng Microsoft Edge đã cài trên Windows:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-test-browser.txt
.\.venv\Scripts\python.exe -B -m pytest tests/browser -q -p no:cacheprovider
```

Không cài Playwright thì pytest tự bỏ qua nhóm browser. Nhóm này chạy Edge headless,
camera và tọa độ tay giả; kiểm tra vẽ, xuất, tự lưu, đổi chế độ và luồng WebSocket.
Kiểm tra touchpad JavaScript với Node hiện đại: `node tests/frontend/touchpad.test.mjs`.

## Nguồn chính thức


- [MediaPipe Hand Landmarker Python](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/python)
- [MediaPipe Hand Landmarker overview](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker)
- [PDF.js examples](https://mozilla.github.io/pdf.js/examples/)
- [FastAPI](https://fastapi.tiangolo.com/)

Thông tin model và giấy phép thư viện đóng gói được ghi trong THIRD_PARTY.md.
