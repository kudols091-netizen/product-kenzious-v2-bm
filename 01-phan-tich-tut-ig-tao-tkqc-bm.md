# Phân Tích Tút Tạo Tài Khoản Quảng Cáo BM Bằng Tài Khoản Instagram

> **Lưu ý quan trọng về bản chất:** Cả 2 video nghiên cứu đều **không phải** tạo BM mới từ con số 0 bằng Instagram, mà là **dùng tài khoản Instagram để mở/tạo thêm (nhân) Tài khoản quảng cáo (TKQC) vượt giới hạn cho một con BM đã có sẵn**.

---

## 1. Nguồn tham khảo đã phân tích

1. **Video 1 — Thủ công trên trình duyệt (`02/01/2024`, `4:39`)**
   - Link: https://www.youtube.com/watch?v=TDndIZDNmTA
   - Tiêu đề: *Review Tút Tạo Tài Khoản Quảng Cáo BM Vô Hạn Bằng Tài Khoản Instagram* (Nhân Việt Media & Education)
2. **Video 2 — Tự động hóa hàng loạt (`09/11/2026`, `9:16`)**
   - Link: https://www.youtube.com/watch?v=qd8eXv3r-6c
   - Tiêu đề: *Cách Tạo Hàng Loạt Tài Khoản Quảng Cáo Facebook Trong BM Bằng Instagram | EZTOOL.VN* (26 - Trần Đình Hoà)

---

## 2. Quy trình thủ công (Video 1 — Nền tảng cơ chế)

### Điều kiện chuẩn bị
- **BM gốc:** Chất lượng tốt, không bị hold tiền (TKQC đẻ ra kế thừa limit & trạng thái của BM gốc).
- **Đồng bộ 2FA:**
  - IG chưa bật 2FA → BM phải tắt yêu cầu 2FA.
  - BM bật yêu cầu 2FA → IG bắt buộc bật 2FA trước khi nối.
- **Tài khoản Instagram:**
  - Tự reg tối đa 3 acc / 1 thiết bị / 1 IP, nuôi hoạt động **≥ 4 ngày** để hiện nút quảng cáo và tùy chọn tách TKQC Facebook.
  - Đã đăng ít nhất **1–2 bài viết/ảnh** và đã chuyển sang tài khoản **Chuyên nghiệp / Doanh nghiệp (Professional/Business)**.
  - Chưa bị dính liên kết với BM cũ.

### 3 bước thao tác tay
1. **Liên kết IG vào BM:**
   - Vào *Business Settings → Tài khoản → Tài khoản Instagram → Thêm → Kết nối tài khoản Instagram của bạn* → đăng nhập IG.
   - **Kiểm tra trạng thái bắt buộc:** Phải ra banner tích xanh **“Hiện đã có cài đặt bổ sung”**. Nếu báo banner vàng *“Đăng nhập Instagram để dùng các cài đặt bổ sung”* là chưa hoàn tất, sẽ không chạy được.
2. **Kích hoạt luồng quảng cáo tách riêng trên Instagram:**
   - Vào *Trang cá nhân IG → Công cụ quảng cáo (Ad Tools) → Quảng cáo bài viết nổi bật*.
   - Ở popup *Chọn cách quảng cáo*, chọn tùy chọn thứ 2: **`Không dùng tài khoản quảng cáo trên Facebook`** *(trạng thái dân ads gọi là `2 Nút`)* → bấm **Tiếp tục**.
   - Chờ màn hình chọn mục tiêu quảng cáo tải xong thì **dừng** (không cần nạp thẻ/đăng camp).
3. **Quay lại BM tạo TKQC mới:**
   - Vào *Business Settings → Tài khoản quảng cáo → Thêm → Tạo tài khoản quảng cáo mới* → chọn *Doanh nghiệp của tôi* → **Tạo**.
   - Kết quả: BM được mở thêm slot vượt giới hạn cũ (ví dụ `9 → 10`) và kế thừa limit của BM gốc (BM No Limit → TKQC mới No Limit).

---

## 3. Quy trình tự động hóa hàng loạt (Video 2 + EZTOOL.VN v1.3.7)

### Bước 1: Sàng lọc & kích hoạt IG (`CLONE` → `Xử Lý Instagram`, gói `ULTRA`)
- Nhập danh sách IG theo định dạng `uid/username|password|2fa|...|cookie` (`ds_user_id` / `sessionid`).
- Chạy trên Web (`CLONE`, dùng proxy chung của Chrome) hoặc app desktop **EZLogin** (mỗi acc IG 1 profile + proxy riêng, hỗ trợ `Request` và `Browser`).
- **Chạy `Load Ads`** *(bắt buộc có proxy)*: Tự chuyển IG → Professional, check `Live Ads / Die Ads`; gặp rate-limit tự retry theo bậc `70s → 80s → 90s` (tối đa 3 lần, mỗi lần `+10s`).
- **Chạy `Check Tài khoản ads`** *(bắt buộc)*: Phân loại `1 Nút` vs `2 Nút`; với `2 Nút`, tool tự kích hoạt TKQC rồi check lại `Live/Die`.
  - *Mẹo từ video:* Nếu proxy chậm, sau lượt check 1 có thể gỡ proxy ra check lại lượt 2 để lọc nhanh các acc `Live Ads`.
- *(Phụ)* **`Convert New`**: Chuyển IG về Cá nhân rồi chuyển lại Professional để reset trạng thái.

### Bước 2: Nhét hàng loạt IG Live vào BM (`BM` → `Thêm Instagram vào BM`)
- Copy cookie các acc IG đã lọc `Live Ads` → dán vào mục `Nhập IG` trong tab `BM` → chọn BM mục tiêu, số lượng IG/BM và `Delay nhét (s)`.
- Luồng xử lý: lấy `fb_dtsg` → đăng nhập IG bằng cookie → chuyển sang doanh nghiệp (nếu chưa) → nối IG vào BM → quét lại danh sách IG của BM xác nhận thành công.

### Bước 3: Phê duyệt yêu cầu IG trong BM
- Nếu báo trạng thái **`Cần xác minh bên BM`**:
  - EZTOOL thử dùng phiên Facebook Admin BM đang mở trong Chrome (qua Extension) để tự duyệt đúng yêu cầu của con IG đang chạy.
  - Nếu cần duyệt tay: vào *Business Settings → Yêu cầu (`Requests`) → Đã nhận (`Received`)* → bấm **Phê duyệt (`Approve`)** cho yêu cầu `<ig_user> requests access to Settings...`.

### Bước 4: Vòng lặp đẻ hàng loạt TKQC (`CLONE` → `Tạo vô hạn tài khoản`, gói `ULTRA`)
- **2 tham số quan trọng nhất:**
  1. **`BM tạo`**: ID BM mục tiêu.
  2. **`User cấp quyền tài khoản`**: **Business-scoped User ID (`selected_user_id`)** của Admin nhận quyền trong BM (lấy trên URL mục *Mọi người / People* trong Business Settings `?selected_user_id=...` hoặc modal *Quản trị viên* của bảng BM — **KHÔNG phải UID Facebook cá nhân `1000...`**). User nhận phải thuộc BM tạo và khác user của profile đang chạy.
- **Cơ chế vòng lặp cốt lõi giúp 1 IG đẻ nhiều TKQC:**
  1. **Chụp mốc (Snapshot):** Trước lượt tạo đầu tiên, gọi Graph API lấy toàn bộ danh sách ID TKQC hiện có của BM làm mốc gốc.
  2. **Tạo & Dò ID mới:** Kích tạo TKQC qua IG; nếu IG không trả ID hoặc trả ID lặp, thử tạo thêm bằng phiên Business rồi quét **20 TKQC mới nhất** trong BM (loại trừ mốc gốc và ID đang được profile khác giữ).
  3. **Cấp quyền cho `selected_user_id` → Tự gỡ quyền của Profile đang chạy:** Sau khi bàn giao TKQC mới cho Admin BM, tool tự gỡ quyền khỏi profile/IG đang chạy, chờ `Delay` (mặc định `5s`), rồi quay lại vòng tạo tiếp.
  4. **Chống kẹt & Retry (`Vô hạn TKQC ver2` + `Setup Out IG`):** Lỗi cấp quyền / hủy quyền / TKQC lặp sẽ retry tối đa 2 vòng (tìm TKQC thay thế hoặc gỡ quyền ID cũ), hoặc tự chuyển `Cá nhân → Professional` khi gặp *Không gen TKQC / Lỗi xử lý / Lỗi hủy quyền / TKQC lặp / Đạt Max*.

---

## 4. So sánh nhanh & Kinh nghiệm vận hành

| Tiêu chí | Thủ công (2024) | Tự động hóa EZTOOL (11/2026) |
| :--- | :--- | :--- |
| **Lọc acc IG** | Tự nuôi ≥ 4 ngày, đăng bài, tự bật Business | `Load Ads` (auto Professional + check Live) → `Check Ads` (`1 Nút / 2 Nút`) |
| **Nối vào BM** | Đăng nhập popup thủ công từng acc | Dán list cookie → auto `fb_dtsg` + nối BM + tự kiểm tra |
| **Tạo TKQC** | Kích Boost `2 Nút` → về BM tạo tay (~1 TKQC/IG) | Vòng lặp `Snapshot` → `Tạo` → `Assign selected_user_id` → `Self-Revoke` |
| **Xử lý khi lỗi/chạm ngưỡng** | Dừng / bỏ acc | **Không bỏ acc IG lỗi trên BM A** — add sang **BM B** chạy tiếp |

### Rủi ro & Nguyên tắc an toàn
- **Chết chùm:** BM gốc die/hạn chế → chết toàn bộ dàn TKQC bên trong.
- **Lây bệnh Hold:** BM gốc đang hold thanh toán → dàn TKQC mới cũng dễ hold theo.
- **Ngưỡng khuyến nghị:** Chỉ nên chạy **1–3 con IG trên mỗi BM**; nếu IG chạm ngưỡng/lỗi trên BM này thì chuyển IG đó sang BM khác chạy tiếp.
