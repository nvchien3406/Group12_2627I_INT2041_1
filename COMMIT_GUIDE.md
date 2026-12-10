# Phân công file và hướng dẫn commit

Cập nhật sau khi tổ chức lại thư mục ngày 08/11/2026.
Người phụ trách chính điều phối thay đổi và review file; thành viên khác vẫn có thể
đóng góp bằng commit/PR cho phần mình thực sự sửa.

## Commit đợt tổ chức lại này

Nên giao Bảo tổng hợp **một commit cấu trúc chung**, vì chuyển file camera,
đổi import, chuyển test và sửa đường dẫn tài liệu cần đi cùng nhau.
Nhóm review commit này trước khi merge. Việc chia thành bốn commit chỉ để mỗi
người có một commit sẽ tạo các trạng thái trung gian thiếu file hoặc sai import.

Những thay đổi đã chuẩn bị trong working tree:

| Đường dẫn cũ | Đường dẫn mới / thay đổi |
|---|---|
| `AI/camera.py` | `Backend/camera/source.py`, giữ nguyên nội dung |
| `AI/runtime.py` | `Backend/camera/runtime.py`, cập nhật import |
| `Backend/tests/test_baseline.py` | `tests/backend/test_baseline.py`; helper sang `tests/backend/helpers.py` |
| `Backend/tests/test_gesture_ws.py` | `tests/backend/test_gesture_ws.py`, cập nhật import |
| `Backend/tests/test_gesture_ai.py` | `tests/ai/test_gesture_ai.py`, `tests/ai/test_gesture_robustness.py`, `tests/ai/helpers.py` |
| `Backend/service.py` | Import camera/runtime từ Backend |
| `AI/__init__.py` | Cập nhật mô tả trách nhiệm package |
| Các package mới | Thêm `__init__.py` cho `Backend/camera`, `tests`, `tests/ai`, `tests/backend` |
| Tài liệu | Cập nhật `README.md`, `TEST_REPORT.md`; thêm `COMMIT_GUIDE.md` |

Từ thư mục gốc, Bảo có thể tạo nhánh và stage đúng các đường dẫn của đợt này:

```powershell
git switch -c refactor/project-layout
git add -A -- AI/__init__.py AI/camera.py AI/runtime.py Backend/camera Backend/service.py Backend/tests tests README.md TEST_REPORT.md COMMIT_GUIDE.md
git diff --cached --stat
git diff --cached --check
.\.venv\Scripts\python.exe -m pytest tests -q
git commit -m "refactor: separate camera infrastructure and organize AI and backend tests"
git push -u origin refactor/project-layout
```

Lệnh `git add -A` ở trên giới hạn trong các đường dẫn được liệt kê; cần stage cả
đường dẫn cũ và mới để Git ghi nhận di chuyển. Kiểm tra diff trước khi commit,
đặc biệt nếu có thêm thay đổi khác sau khi nhận bản tổ chức thư mục này.
Chưa có commit hoặc push nào được thực hiện tự động trong đợt tổ chức lại.

## Danh — Task 1: Dynamic Gesture Engine

Nhánh cho công việc tiếp theo: `feat/task1-gesture-engine`.

| File/thư mục | Trách nhiệm |
|---|---|
| `AI/__init__.py` | Ranh giới package AI |
| `AI/filters/__init__.py` | Package bộ lọc |
| `AI/filters/one_euro.py` | Làm mượt tọa độ và điều chỉnh bộ lọc |
| `AI/gestures/__init__.py` | Package cử chỉ |
| `AI/gestures/fsm.py` | FSM, sẵn sàng, xác nhận vuốt, cooldown |
| `tests/ai/__init__.py` | Package kiểm thử AI |
| `tests/ai/helpers.py` | Dữ liệu tay giả dùng chung; phối hợp với Chiến |
| `tests/ai/test_gesture_ai.py` | Test bộ lọc và nhận diện vuốt |

Danh cùng Chiến review công thức chuẩn hóa trong `kinematics.py` và các thay đổi
chống nhận nhầm trong `fsm.py`. Danh cung cấp hướng dẫn thuật toán/kết quả đo cho
Bảo tổng hợp vào tài liệu chung.

Message mẫu, chỉ dùng khi đã có thay đổi tương ứng:

```text
fix(ai): require stable tracking before arming swipe recognition
test(ai): cover swipe recognition through the smoothing filter
```

Lệnh kiểm tra: `.\.venv\Scripts\python.exe -m pytest tests/ai -q`.

## Chiến — Task 2: Chống nhiễu và mất dấu

Nhánh cho công việc tiếp theo: `feat/task2-gesture-robustness`.

| File/thư mục | Trách nhiệm |
|---|---|
| `AI/gestures/kinematics.py` | Lịch sử, chuẩn hóa chuyển động, hướng và tính đơn điệu |
| `AI/gestures/pose.py` | Tư thế tay và vùng tương tác |
| `AI/hand_detector.py` | MediaPipe và ngưỡng phát hiện/theo dõi |
| `AI/download_model.py` | Tải model và kiểm tra checksum |
| `AI/models/hand_landmarker.task` | Quản lý phiên bản model có sẵn |
| `AI/models/LICENSE` | Giữ giấy phép đi kèm |
| `tests/ai/test_gesture_robustness.py` | Test tư thế, chuyển động chậm, hạ tay, mất dấu |

Chiến phối hợp với Danh khi sửa cơ chế mất dấu trong `fsm.py` hoặc dữ liệu giả
trong `tests/ai/helpers.py`. Model đi kèm là tài nguyên bên thứ ba, không phải
model do nhóm tự huấn luyện.

Message mẫu, chỉ dùng khi đã có thay đổi tương ứng:

```text
fix(ai): reset gesture history after unreliable hand tracking
test(ai): cover hand exit and temporary tracking loss
```

Lệnh kiểm tra: `.\.venv\Scripts\python.exe -m pytest tests/ai -q`.

## Bảo — Task 3: Backend và vận hành

Nhánh cho công việc tiếp theo: `feat/task3-backend-runtime`.

| File/thư mục | Trách nhiệm |
|---|---|
| `Backend/__init__.py` | Package backend |
| `Backend/main.py` | API, WebSocket, phục vụ frontend |
| `Backend/service.py` | Phiên, khóa tài nguyên, heartbeat, watchdog |
| `Backend/check_install.py` | Kiểm tra môi trường và model |
| `Backend/camera/__init__.py` | Package quản lý camera |
| `Backend/camera/source.py` | Mở/đọc/đóng webcam |
| `Backend/camera/runtime.py` | Thread, gọi AI, phát sự kiện và preview |
| `tests/__init__.py` | Package test chung |
| `tests/backend/**` | Helper, test API, phiên camera và WebSocket |
| `run.py`, `run.bat` | Khởi động ứng dụng |
| `install.ps1`, `install.bat` | Cài đặt trên Windows |
| `requirements.txt`, `requirements-dev.txt` | Thư viện ứng dụng và kiểm thử |
| `.gitignore` | Loại môi trường/cache/log khỏi Git |
| `README.md`, `TEST_REPORT.md` | Tổng hợp hướng dẫn và bằng chứng kiểm thử từ nhóm |
| `THIRD_PARTY.md` | Tổng hợp nguồn/giấy phép; Chiến và Quang cung cấp thông tin |
| `COMMIT_GUIDE.md` | Cập nhật phân công và quy trình commit |

Bảo cùng Danh/Chiến review phần gọi bộ lọc và FSM trong runtime. Tách module
`AI/engine.py` có thể làm ở một thay đổi sau; đợt này giữ nguyên thuật toán.

Message cho đợt cấu trúc hiện tại:

```text
refactor: separate camera infrastructure and organize AI and backend tests
```

Message mẫu cho công việc tiếp theo:

```text
fix(backend): isolate gesture events by camera session
refactor(camera): separate preview encoding from inference
chore(setup): update installation and startup scripts
```

Kiểm tra backend bằng `.\.venv\Scripts\python.exe -m pytest tests/backend -q`;
trước khi merge tích hợp, chạy cả `tests` và `python -m Backend.check_install`
bằng Python trong `.venv`.

## Quang — Task 4: Frontend và phản hồi HCI

Nhánh cho công việc tiếp theo: `feat/task4-presentation-ui`.

| File/thư mục | Trách nhiệm |
|---|---|
| `Frontend/index.html` | Bố cục và hướng dẫn |
| `Frontend/styles.css` | Giao diện, HUD và trình chiếu |
| `Frontend/app.js` | Thao tác, chuyển trang và phản hồi |
| `Frontend/camera_client.js` | Kết nối API/WebSocket, polling dự phòng, heartbeat |
| `Frontend/pdf_viewer.js` | Đọc, render và thu/phóng PDF |
| `Frontend/vendor/pdfjs/**` | Tích hợp và quản lý PDF.js, font, CMap, WASM và giấy phép |

Frontend không có thay đổi trong đợt chuyển thư mục này nên Quang chưa cần tạo
commit riêng cho đợt này. Sau khi commit cấu trúc chung được merge, Quang cập nhật
nhánh rồi làm công việc frontend. Không cần thêm lại file đã có trên GitHub.

Message mẫu, chỉ dùng khi đã có thay đổi tương ứng:

```text
fix(frontend): keep gesture websocket open during status polling
fix(frontend): show navigation feedback after page change
```

Kiểm tra thủ công: mở PDF, đổi trang, bật/tắt camera, nhận cử chỉ, phản hồi tại
trang đầu/cuối, chế độ trình chiếu và phím tắt. Không tính mã thư viện PDF.js là
mã tự viết.

## Quy tắc nộp bài và làm việc chung

- Nộp link PR/commit cụ thể và minh chứng kiểm thử đúng với thay đổi đã làm.
- Người phụ trách chính review file dùng chung; tránh sửa song song cùng đoạn mã.
- Commit cấu trúc chung cần được merge trước khi cả nhóm phát triển theo đường dẫn mới.
- Các file đã có trên GitHub và không thay đổi không cần commit lại. Không đổi tác
  giả của lịch sử cũ để chia đóng góp; chỉ ghi nhận phần thực sự thực hiện.
- `.venv`, `__pycache__`, `.pytest_cache`, log và bản sao lưu cục bộ không nộp lên GitHub.
- Không khẳng định độ trễ hay tỷ lệ nhận diện tuyệt đối khi chưa có phép đo phù hợp.
