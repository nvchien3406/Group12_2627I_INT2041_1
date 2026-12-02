# Thành phần bên thứ ba

- MediaPipe: package Python 1.1.1 được cài từ PyPI; mã nguồn và giấy phép tại
  https://github.com/google-ai-edge/mediapipe .
- Hand Landmarker model chính thức, float16 version 1, đóng gói sẵn trong AI/models:
  https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
  SHA-256: fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1
  Tài liệu và model card: https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker
  Bản giấy phép MediaPipe được giữ trong AI/models/LICENSE.
- PDF.js / pdfjs-dist 5.4.624: https://github.com/mozilla/pdf.js . Bản legacy build, worker (có polyfill cho trình duyệt),
  cmaps, standard_fonts và wasm nằm trong Frontend/vendor/pdfjs. Giữ LICENSE của
  package cùng các LICENSE kèm thư mục tài nguyên. Không sử dụng CDN lúc chạy.
- OpenCV, NumPy, FastAPI và Uvicorn được cài bằng pip; giấy phép đi kèm các package.

- pdf-lib 1.17.1: xuất bản PDF có nét ghi chú ngay trong trình duyệt. Bản ESM,
  giấy phép MIT và thông tin nguồn nằm trong `Frontend/vendor/pdf-lib/`.
  Nguồn: https://registry.npmjs.org/pdf-lib/-/pdf-lib-1.17.1.tgz ; integrity SHA-512
  được lưu trong `SOURCE.json`. SHA-256 của `pdf-lib.esm.min.js`:
  `72c052d97b4d5d9fa6cdbdcb7ad709f03d4ddb1122390cb3afeba4d88651d969`.
  Tài liệu: https://pdf-lib.js.org/docs/api/classes/pdfpage . Không dùng CDN lúc chạy.
- Playwright 1.65.0 chỉ dành cho kiểm thử tùy chọn, không phải dependency chạy ứng dụng.
  Nguồn/giấy phép Apache-2.0: https://github.com/microsoft/playwright-python .

Không đóng gói ảnh cá nhân, webcam video hay file PDF của người dùng vào ứng dụng.
