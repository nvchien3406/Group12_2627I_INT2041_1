# Hướng dẫn Thử nghiệm & Đánh giá Người dùng (5–10 người)

Tài liệu này hướng dẫn quy trình đánh giá khả năng sử dụng (*Usability*), độ trễ tương tác, tính thích ứng, mức độ chống nhận nhầm (*Midas Touch*) và cảm nhận mỏi tay (*Gorilla Arm*) của hệ thống **Gesture Slide HCI**, bám sát **Mục 2.3**, **Mục 5** và **Mục 6** của Đề Bài tập lớn Tương tác Người – Máy.

> **Tài liệu PDF chuẩn dùng chung cho cả nhóm:** Mở sẵn file **`samples/tai_lieu_mau_hci.pdf`** (10 trang tiếng Việt, đã đánh dấu sẵn khung mục tiêu cho `T1`, `T3`, `T4`, `T6`) để mọi người thử đều thao tác trên cùng một mốc chuẩn.

---

## 1. Phân loại các thước đo: Máy tự đo vs. Người quan sát đo

### 1.1. Tóm tắt nhanh theo cách thu thập (để người chấm không đếm trùng / bỏ sót)

| Cách thu thập | Những thước đo được ghi nhận | Cột CSV tương ứng | Người chấm cần làm gì? |
|---|---|---|---|
| **1. Hệ thống TỰ ĐO 100%** *(chạy ngầm)* | Tốc độ xử lý AI (`FPS`), thời gian xử lý/frame (`ms`), độ trễ WebSocket cử chỉ (TB & P95 `ms`), độ trễ giọng nói STT (`ms`), số lệnh cử chỉ/giọng nói/highlight/khóa, tỷ lệ giọng nói đúng (`%`), lỗi tự động (giọng nói trượt, mic/camera), số lần `Undo`, **số lần nhận nhầm Midas Touch ở `T6`** (lần & lần/phút), số lần tự thích ứng tốc độ & hệ số `gain` cuối. | `avg_fps`, `avg_processing_ms`, `avg_gesture_latency_ms`, `p95_gesture_latency_ms`, `avg_voice_stt_ms`, `gesture_count`, `voice_count`, `highlight_count`, `lock_count`, `auto_error_count`, `voice_miss_count`, `voice_success_rate_pct`, `undo_count`, `false_trigger_count`, `false_triggers_per_min`, `adaptive_updates`, `final_gain` | **Không cần làm gì.** Chỉ cần đã bấm `Bắt đầu ghi phiên` là hệ thống tự ghi 100% *(ở bài `T6` không bấm `Alt+E` để tránh đếm trùng)*. |
| **2. BÁN TỰ ĐỘNG** *(bấm 3 phím tắt kín)* | Thời gian từng tác vụ (`T1`–`T6`), thời gian 4 tác vụ lõi (`T1–T4`), tổng thời gian phiên (tự dừng khi mở SUS), tỷ lệ hoàn thành (`%`), số tác vụ Đạt / Không đạt, **số lỗi quan sát** (cử chỉ làm đúng nhưng máy bỏ sót hoặc hiểu sai lệnh), tỷ lệ lệnh chủ đích thành công (`%`). | `t1_sec`..`t6_sec`, `core_duration_sec`, `duration_sec`, `completed_tasks`, `failed_tasks`, `completion_rate_pct`, `observed_error_count`, `interaction_success_rate_pct`, `error_count` | Chỉ bấm 3 phím tắt kín: **`Alt+T`** (bắt đầu / chốt Đạt), **`Alt+X`** (Không đạt), **`Alt+E`** (+1 lỗi quan sát ngoài `T6`). |
| **3. NGƯỜI THỬ TỰ CHẤM** *(popup cuối phiên)* | Điểm hài lòng **SUS (0–100)** từ 10 câu hỏi Brooke (1986), mức độ **mỏi tay Gorilla Arm (1–5)** và nhận xét định tính ngắn. | `sus_score`, `fatigue_score`, `notes` | Bấm **`Chốt & SUS`** (đồng hồ tự dừng), để người thử tự chọn 1–5 và gõ nhận xét. |
| **4. QUAN SÁT THỦ CÔNG NGOÀI WEB** *(tùy chọn 15p)* | Xác nhận 15s vẫy tay không trôi sau khi khóa ở `T5`; và bảng đếm tay 20 lần/cử chỉ + 20 động tác nhiễu trên webcam thật để tính **Precision, Recall, F1-score**. | *(Điền bảng riêng trong báo cáo)* | 2 thành viên làm 1 lần duy nhất mất 15 phút để có bảng Precision/Recall/F1 thật. |

### 1.2. Ánh xạ với các nhóm chỉ số trong Mục 2.3 Đề BTL

| Nhóm trong Đề BTL | Chỉ số đo (cột trong CSV) | Cách thu thập |
|---|---|---|
| **Usability / HCI** | Tỷ lệ hoàn thành (`completion_rate_pct`, `completed_tasks`, `failed_tasks`, `total_tasks`), thời gian tổng (`duration_sec`), thời gian 4 tác vụ lõi so sánh công bằng (`core_duration_sec`) và từng tác vụ (`t1_sec`..`t6_sec`) | **Bán tự động:** Bấm `Alt+T` để bắt đầu/chốt Đạt, bấm `Alt+X` nếu người thử Không đạt/bỏ cuộc; đồng hồ tự tạm dừng khi mở khảo sát SUS. |
| **Usability / HCI** | Số lỗi phân tách (`auto_error_count`, `observed_error_count`, `false_trigger_count`, `undo_count`) | **Tự động** ghi `Undo`, lỗi giọng nói/mic/camera và nhận nhầm trong bài đo **T6 (Midas Touch)**; **Quan sát** bấm kín `Alt+E` khi cử chỉ bị bỏ sót hoặc hiểu sai ý định. |
| **Usability / HCI** | Điểm hài lòng **SUS (0–100)** (`sus_score`), **Mức mỏi tay Gorilla Arm 1–5** (`fatigue_score`) & nhận xét định tính (`notes`) | **Tích hợp sẵn** Form 10 câu SUS chuẩn (Brooke, 1986) + thang đo mỏi tay (1: rất thoải mái → 5: rất mỏi) ngay cuối phiên. |
| **Tương tác** | Độ mượt (`avg_fps`), thời gian xử lý AI (`avg_processing_ms`), độ trễ WebSocket cử chỉ tách riêng (`avg_gesture_latency_ms`, `p95_gesture_latency_ms`), độ trễ STT giọng nói (`avg_voice_stt_ms`) | **Tự động 100%** lấy mẫu mỗi 2 giây và tách riêng luồng cử chỉ (`emitted_at_ms`) khỏi luồng giọng nói (`stt_ms`). *(Lưu ý báo cáo: chưa gồm độ trễ cảm biến phần cứng webcam).* |
| **Tương tác** | Tỷ lệ thành công lệnh chủ đích (`interaction_success_rate_pct`), tỷ lệ giọng nói (`voice_success_rate_pct`), tần suất nhận nhầm Midas Touch (`false_triggers_per_min`) | **Tự động 100%** tách riêng lệnh chủ đích (`đúng / (đúng + observed_error + voice_miss + undo)`) khỏi bài đo nhiễu tự nhiên `T6`. |
| **Hệ thống thích ứng** | Số lần tự thích ứng (`adaptive_updates`, `final_gain`), so sánh công bằng 3 điều kiện: `mouse_baseline` vs `gesture_default` vs `gesture_calibrated` | **Tự động 100%** gắn nhãn điều kiện và lưu diễn biến `gain_multiplier`; `mouse_baseline` tính chuẩn trên **4 tác vụ lõi (`T1–T4`)**. |
| **Kiểm chứng cơ chế qua Webcam thật** *(Khuyến nghị 15 phút)* | Tỷ lệ nhận đúng / bỏ sót / nhận nhầm từng cử chỉ chính (`Precision`, `Recall`, `F1`) | 2–3 thành viên thực hiện 20 lần/cử chỉ + 20 động tác nhiễu tự nhiên trước webcam thật để đưa bảng số liệu trung thực vào báo cáo. |

---

## 2. Thiết kế thực nghiệm (6–10 người tham gia)

### 2.1. Quy ước đạo đức & quyền riêng tư (Mục 6 Đề BTL)
- Chỉ mời người tham gia tự nguyện (khuyến nghị **8 người** để chia đều thứ tự); giải thích rõ mục đích và việc webcam chỉ xử lý cục bộ trên máy, **không lưu video/ảnh khuôn mặt**.
- Tích xác nhận ô **Đồng thuận tham gia ẩn danh** ngay trên form `Đánh giá` trước khi bắt đầu (hệ thống tự lưu `consent_confirmed = 1`).
- Dùng mã ẩn danh **`P01` → `P10`** ở ô `Người thử` (không nhập họ tên thật vào CSV).

### 2.2. Cân bằng thứ tự (Counterbalancing) & Chuẩn bị (~2 phút/người)
1. Mở file chuẩn **`samples/tai_lieu_mau_hci.pdf`**, chọn chế độ hiển thị **`Vừa chiều rộng`**.
2. Cho người thử làm quen 1 phút (không bấm ghi) với 5 cử chỉ trên Trang 10 hoặc tab `Hướng dẫn`.
3. Luân phiên thứ tự 3 điều kiện để tránh sai lệch do học quen tài liệu hoặc mỏi tay:
   - **Nhóm A (`P01, P04, P07`):** `Chuột/Phím (Baseline)` → `Cử chỉ mặc định` → `Cử chỉ + Hiệu chỉnh 5s`
   - **Nhóm B (`P02, P05, P08`):** `Cử chỉ mặc định` → `Cử chỉ + Hiệu chỉnh 5s` → `Chuột/Phím (Baseline)`
   - **Nhóm C (`P03, P06, P09`):** `Cử chỉ + Hiệu chỉnh 5s` → `Chuột/Phím (Baseline)` → `Cử chỉ mặc định`
4. Trước phiên **`Cử chỉ mặc định`**: vào tab `Cài đặt` bấm **Mặc định** và reset hiệu chỉnh. Trước phiên **`Cử chỉ + Hiệu chỉnh 5s`**: cho người thử chạy xong quy trình **Hiệu chỉnh 5s** (3 tư thế) rồi mới bấm bắt đầu ghi.

---

## 3. Bộ tác vụ thử nghiệm chuẩn trên `samples/tai_lieu_mau_hci.pdf`

> **Quy ước công bằng:** Điều kiện **`Chuột / Phím (Baseline)`** chỉ chạy **4 tác vụ lõi (`T1`–`T4`)** (`total_tasks = 4`). Hai điều kiện **Cử chỉ** chạy đầy đủ **6 tác vụ (`T1`–`T6`)** (`total_tasks = 6`). Khi so sánh thời gian giữa 3 điều kiện, dùng cột **`core_duration_sec` (`T1+T2+T3+T4`)**.

| Mã | Nhóm | Tác vụ giao cho người thử | Tiêu chí đạt | Giới hạn thời gian |
|---|---|---|---|---|
| **T1** | Lõi (3 ĐK) | Từ **Trang 1**, dùng **2 ngón Trỏ & Giữa** (hoặc con lăn chuột) cuộn mượt tới khung màu vàng mục tiêu ở **Trang 3** và dừng yên 1 giây. | Khung mục tiêu Trang 3 nằm giữa vùng đọc, trang đứng yên. | 60 giây |
| **T2** | Lõi (3 ĐK) | Xòe tay quẹt ngang sang **Trang 4**, sau đó quẹt ngược trở về **Trang 3** (Baseline: bấm nút/phím `→` rồi `←`). | Chuyển đúng chiều sang Trang 4 rồi về Trang 3. | 45 giây |
| **T3** | Lõi (3 ĐK) | Sang **Trang 4**, giơ **ngón Cái (0.6s)** mở chế độ **Highlight**, chụm Cái & Trỏ tô đúng dòng chữ trong khung màu vàng, rồi giơ ngón Cái quay về **Đọc** (Baseline: bấm nút Highlight & kéo chuột). | Có nét highlight trúng dòng mục tiêu và quay lại Đọc. | 90 giây |
| **T4** | Lõi (3 ĐK) | Mở micro (giơ Cái & Út 0.5s hoặc phím `V`), nói **`"Hệ thống chuyển tới trang 6"`** rồi nói **`"Hệ thống tóm tắt trang này"`**. | Chuyển đúng Trang 6 và hiện khung Tóm tắt AI. | 60 giây |
| **T5** | Cử chỉ | Giữ **nắm đấm (0.7s)** để **Khóa tay** → vẫy tay thoải mái **15 giây** kiểm tra trang đứng im (0 kích hoạt nhầm) → giữ nắm đấm để **Mở khóa**. | Khóa thành công, không trôi trang trong 15s và mở khóa được. | 60 giây |
| **T6** | Cử chỉ | Ở trạng thái **CHƯA khóa tay**, mở **Trang 8**, nói diễn đạt tự nhiên và vung tay giao tiếp trong **45 giây** (không cố ý ra lệnh). | Giữ tự nhiên đủ 45s; hệ thống tự đếm mọi kích hoạt nhầm vào `false_trigger_count` & `false_triggers_per_min`. | Đúng 45 giây |

---

## 4. Thao tác chấm trên phần mềm (Không làm lệch đồng hồ)

1. Vào cột phải → tab **`Đánh giá`** → nhập mã `P01`, chọn `Điều kiện`, tích ô **Đồng thuận tham gia ẩn danh** → bấm **`Bắt đầu ghi phiên`**.
2. Với điều kiện cử chỉ, giao diện **tự chuyển về tab `Camera`** kèm **thanh mini 1 dòng** phía trên khung Camera để người thử vẫn nhìn thấy khung xương tay.
3. Người quan sát ngồi cạnh chỉ cần dùng **3 phím tắt kín** (không cần chuyển tab):
   - **`Alt + T`**: Bắt đầu tác vụ đang chọn / Hoàn thành tác vụ Đạt và tự nhảy sang tác vụ tiếp theo.
   - **`Alt + X`**: Đánh dấu tác vụ hiện tại **Không đạt / Bỏ qua** (khi vượt quá thời gian giới hạn hoặc người thử bỏ cuộc; vẫn giữ thời gian đã thử nhưng không cộng vào `completed_tasks`).
   - **`Alt + E`**: Ghi 1 lỗi quan sát khi mắt thấy người thử ra cử chỉ đúng hướng dẫn nhưng hệ thống **bỏ sót** hoặc **nhận sai sang lệnh khác**.
4. Sau tác vụ cuối (`T4` với Baseline, `T6` với Cử chỉ), bấm **`Chốt & SUS`**:
   - **Đồng hồ tự động tạm dừng ngay lập tức** nên thời gian đọc/điền bảng hỏi không cộng vào `duration_sec`.
   - Đưa chuột cho người thử tự chọn 1–5 cho **10 câu SUS chuẩn**, chọn **Mức độ mỏi tay (1 → 5)** và gõ 1 dòng nhận xét ngắn → bấm **`Lưu & Chốt phiên`**.
5. Khi hoàn tất đủ 6–10 người, bấm **`Xuất CSV tổng hợp`** để tải `gesture_study_summary.csv` (UTF-8 BOM mở trực tiếp bằng Excel không lỗi font tiếng Việt).

---

## 5. Bộ 10 câu hỏi SUS chuẩn (Brooke, 1986) & Thang mỏi tay

Người thử đánh giá mỗi câu theo thang Likert **1 → 5** (*1: Hoàn toàn không đồng ý* … *5: Hoàn toàn đồng ý*):

1. Tôi nghĩ mình sẽ muốn sử dụng hệ thống này thường xuyên. *(+)*
2. Tôi thấy hệ thống này phức tạp một cách không cần thiết. *(−)*
3. Tôi thấy hệ thống này dễ sử dụng. *(+)*
4. Tôi nghĩ mình cần người hỗ trợ kỹ thuật mới dùng được hệ thống này. *(−)*
5. Tôi thấy các chức năng của hệ thống được kết hợp với nhau rất hợp lý. *(+)*
6. Tôi thấy hệ thống có quá nhiều điểm thiếu nhất quán. *(−)*
7. Tôi nghĩ đa số mọi người sẽ học cách dùng hệ thống này rất nhanh. *(+)*
8. Tôi thấy hệ thống khá cồng kềnh / bất tiện khi sử dụng. *(−)*
9. Tôi cảm thấy tự tin khi sử dụng hệ thống này. *(+)*
10. Tôi phải học rất nhiều thứ trước khi bắt đầu dùng được hệ thống. *(−)*

**Công thức tự tính trong hệ thống:**
$$\text{SUS} = 2.5 \times \left(\sum_{\text{câu lẻ}} (x_i - 1) + \sum_{\text{câu chẵn}} (5 - x_j)\right) \in [0, 100]$$
*(Mốc tham chiếu: SUS ≥ 68 đạt mức tốt; ≥ 80.3 đạt hạng A / xuất sắc. Thang mỏi tay `fatigue_score` từ 1 = rất thoải mái đến 5 = rất mỏi tay).*

---

## 6. Ý nghĩa các cột CSV & Mẫu bảng cho Báo cáo BTL

- `gesture_study_summary.csv` (mỗi dòng = 1 phiên đo):
  - **Thông tin & Đạo đức:** `session_id`, `participant_id`, `condition`, `consent_confirmed`, `started_at_iso`.
  - **Thời gian & Hoàn thành:** `duration_sec`, `core_duration_sec` (`T1–T4`), `completed_tasks`, `failed_tasks`, `total_tasks`, `completion_rate_pct`, `t1_sec`..`t6_sec`.
  - **Lỗi & Nhận dạng:** `auto_error_count`, `observed_error_count`, `false_trigger_count`, `false_triggers_per_min`, `error_count`, `undo_count`, `voice_success_rate_pct`, `interaction_success_rate_pct`.
  - **Hiệu năng & Thích ứng:** `avg_fps`, `avg_processing_ms`, `avg_gesture_latency_ms`, `p95_gesture_latency_ms`, `avg_voice_stt_ms`, `adaptive_updates`, `final_gain`.
  - **Chủ quan:** `sus_score`, `fatigue_score`, `notes`.

**Mẫu bảng tổng hợp gợi ý cho Báo cáo BTL (Mean ± SD):**

| Điều kiện thử nghiệm | Hoàn thành (%) | Thời gian 4 tác vụ lõi `T1–T4` (s) | Tổng lỗi TB | Nhận nhầm `T6` (lần/phút) | Xử lý AI / Trễ WS TB (ms) | FPS TB | Mỏi tay (1–5) | Điểm SUS TB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Chuột & Phím (Baseline)** | | | | — | — | — | | |
| **Cử chỉ mặc định** | | | | | | | | |
| **Cử chỉ + Hiệu chỉnh 5s** | | | | | | | | |
