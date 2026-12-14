# Hướng dẫn Deploy miễn phí 0 đồng lên Internet (Render.com — Singapore)

Hệ thống chạy theo kiến trúc **Hybrid Edge-AI** (không cần cài Docker, không cần thẻ tín dụng/Visa):
- **Trình duyệt người dùng** mở webcam cục bộ (`getUserMedia`) và chạy **MediaPipe WebGL GPU** trực tiếp bằng máy người dùng -> tự cấp HTTPS, bảo mật webcam và đạt 30–60 FPS tùy thiết bị.
- **Backend Python trên Render Singapore** chỉ nhận **21 tọa độ khớp tay (~1 KB/frame)** qua WebSocket `/ws/edge-gesture` -> xử lý bằng bộ thuật toán thuần NumPy (`One-Euro`, `Kalman`, `Touchpad`, `MetaFSM`, `NoteEngine`, `Calibration`) nên nhẹ RAM (~90–120 MB), mở rộng nhiều người dùng đồng thời trên gói miễn phí.

---

## 5 bước đưa web lên Internet (0 đồng)

1. **Đẩy nhánh `bao2-edge-deploy` lên GitHub** (nếu chưa đẩy):
   ```powershell
   git push -u origin bao2-edge-deploy
   ```
2. Vào **https://render.com**, đăng nhập bằng tài khoản **GitHub** (miễn phí, không đòi thẻ).
3. Bấm **New + → Blueprint** (hoặc **Web Service**), chọn repository **`gesture-`**.
   - Nếu dùng **Blueprint**, Render tự đọc sẵn file `render.yaml` (`region: singapore`, `plan: free`, `branch: bao2-edge-deploy`, `pip install -r requirements-cloud.txt`).
   - Nếu tạo **Web Service** thủ công, điền đúng các ô sau:
     - **Branch:** `bao2-edge-deploy`
     - **Region:** `Singapore` (cho độ trễ về Việt Nam thấp ~35–55 ms)
     - **Runtime:** `Python 3`
     - **Build Command:** `pip install -r requirements-cloud.txt`
     - **Start Command:** `uvicorn Backend.main:app --host 0.0.0.0 --port $PORT --proxy-headers --forwarded-allow-ips="*"`
     - **Instance Type:** `Free` (`$0/month`)
     - **Environment Variables:** thêm `HMI_DEPLOYMENT_MODE` = `cloud`, `PYTHONUTF8` = `1` *(tùy chọn thêm `DEEPGRAM_API_KEY` / `GEMINI_API_KEY` / `GROQ_API_KEY` nếu muốn bật giọng nói cloud)*.
4. Bấm **Create Web Service / Apply** và chờ ~2 phút cho Render chạy `pip install` xong.
5. Mở link `https://<ten-app>.onrender.com` được cấp (đã có sẵn `https://` và `wss://` chuẩn cho Webcam), cấp quyền Camera cho trình duyệt và dùng ngay!

---

## Lưu ý thực tế khi demo & thu thập số liệu

- **Ngủ đông gói Free:** Sau 15 phút không có người truy cập, Render Free tạm ngủ; lần mở lại đầu tiên chờ ~30–45 giây để server thức dậy. Trước giờ báo cáo chỉ cần mở sẵn link trước 1 phút.
- **Dữ liệu nghiên cứu HCI (5–10 người):** Trên Render Free, ổ đĩa tạm sẽ reset khi server khởi động lại. Do đó lúc đo thực nghiệm lấy số liệu CSV báo cáo, nên chạy máy local (`.\run.bat`) để SQLite lưu vĩnh viễn không bao giờ mất, còn link Render dùng để demo triển khai Internet đa người dùng.

---

## Gợi ý trả lời khi giảng viên hỏi về Kiến trúc & Mở rộng

- **Tại sao không chạy OpenCV/MediaPipe trên Server Cloud?** Vì stream ảnh 30 FPS lên server làm nghẽn băng thông mạng, quá tải CPU server khi nhiều người dùng và rò rỉ hình ảnh webcam. Đưa khâu trích xuất 21 khớp tay xuống **Client-side WebGL GPU (`@mediapipe/tasks-vision`)** giúp server cực nhẹ (`requirements-cloud.txt` không cần `opencv` hay `mediapipe`), mỗi người dùng một `EdgeLandmarkSession` độc lập trên WebSocket `/ws/edge-gesture`.
- **Tại sao dùng Native Python thay vì Docker?** Trên Render, Native Python đủ gọn để triển khai trực tiếp bằng `pip install -r requirements-cloud.txt` và `uvicorn`; khi cần mở rộng sang nhiều container (Kubernetes/AWS ECS), chỉ cần đóng gói đúng các lệnh đó vào container chuẩn.
