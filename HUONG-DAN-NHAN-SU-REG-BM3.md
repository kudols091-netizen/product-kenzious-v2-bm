# HƯỚNG DẪN VẬN HÀNH REG BM3 — KENZIOUS V2 (v2.8.0 — 1-Click Installer + Chromium 159)

Tài liệu bàn giao nội bộ cho nhân sự vận hành **Kenzious V2 (`https://v2.kenzious.com`)**:
**Cài đúng 1 file `Kenzious-Worker-Setup.exe`** (không cài Node.js, không mở cửa sổ đen, có sẵn **Chromium 159 mới nhất** + **Auto-Pair Cloud Mail `@kenzious.com`**).

---

## 1. Cài đặt 1 lần duy nhất cho nhân sự (1 phút)
1. Mở trình duyệt vào **`https://v2.kenzious.com`** → đăng nhập bằng tài khoản được cấp → vào mục **Runner Hub / IG Auto Studio**.
2. Bấm nút **Tải `Kenzious-Worker-Setup.exe` (Trọn gói)** ngay trên màn hình.
3. Chạy file vừa tải → bấm **Next → Install → Finish** (không cần quyền Admin, không cần cài Node.js, không cần giải nén hay copy file key).
4. Sau khi cài xong, biểu tượng chữ **K** của **Kenzious V2 Worker** tự chạy ngầm ở **khay đồng hồ góc dưới bên phải Windows** (không hiện cửa sổ đen).
5. Quay lại tab **`https://v2.kenzious.com`** (F5 nếu cần):
   - Hệ thống **tự động ghép nối (Auto-Pair)** Cloud Mail `@kenzious.com` và Kho BM3 trong 1 giây.
   - Kiểm tra 2 nhãn xanh góc trên phải: `CDP Worker: ONLINE · Chromium 159 (Bundled)` và `@kenzious.com: Sẵn sàng`.

---

## 2. Khởi động hàng ngày (0 giây)
- Mặc định app tự khởi động ngầm cùng Windows. Nếu lỡ tắt, chỉ cần nhấp đúp biểu tượng **Kenzious V2 Worker** ngoài Desktop (hoặc click phải icon **K** ở khay đồng hồ để chọn **Mở Kenzious V2** / **Tắt toàn bộ Pool** / **Khởi động lại Worker** / **Thoát**).

---

## 3. PHA A — Chạy Reg BM3 đa luồng ẩn → Tự lưu Kho Link BM3
*(Không cần mở Chrome Via `9222`; không cần bấm bật Pool trước vì tool tự bật Pool nếu thiếu.)*

1. **Mục 1 (Pool Đa luồng & Proxy xoay):**
   - **Số luồng chạy song song:** chọn `3 luồng` (khuyên dùng; máy RAM ≥ 16GB & có ≥ 5 proxy có thể chọn `5 luồng`).
   - **Loại Proxy:** chọn đúng `SOCKS5` hoặc `HTTP / HTTPS`.
   - **Pool Proxy xoay:** dán danh sách proxy (`host:port:user:pass`, mỗi dòng 1 proxy). Khi luồng nào gặp `429`, tool tự xoay nóng sang proxy kế tiếp ngay không cần tắt Chrome.
   - Giữ tích **Chạy ẩn dưới nền (`--headless=new`)**.
2. **Mục 2 (Chế độ 1 — Reg BM3 từ Instagram):**
   - Chọn thẻ **Chế độ 1 — Reg BM3 từ Instagram**.
   - **Bỏ tích** *"Tự động nhận BM ngay trên Chrome Via"* (mặc định).
   - **Delay:** `5`–`8` giây.
   - Dán lô tài khoản IG (`user|pass|2FA|cookie` hoặc chỉ `cookie` — nên chạy mỗi lô **10–20 acc**; tool tự lọc bỏ dòng trùng và tự phát hiện acc die/khóa trong ~5 giây).
   - Bấm **Chạy Reg BM3 (3 luồng ẩn) → Lưu Kho BM3**.
3. **Sau khi chạy xong lô:**
   - Nếu có vài acc báo `ERROR` do mạng chập chờn → bấm nút **Chạy lại X mục LỖI** ngay dưới bảng.
   - Bấm **Copy CSV kết quả** để lưu báo cáo ca nếu cần.

---

## 4. PHA B — Lọc BM3 (Limit 3) & Chia đều sang nhiều Via nhận
1. Chuyển sang tab **Kho Link BM3**.
2. Bấm nút **Mở Chrome Via (9222)** ngay trên giao diện (không cần gõ lệnh!) → đăng nhập tài khoản Via Facebook nhận BM trên cửa sổ Chrome vừa bật.
3. Chọn bộ lọc trong Kho:
   - **Lọc trạng thái:** `Chưa nhận (Pending)`
   - **Lọc loại Limit BM:** `Chỉ BM3 (Limit ≥ 3)`
4. Tích chọn **2–3 con BM3** cho 1 con Via *(tối đa 2–4 BM3/Via/ngày để giữ độ bền Via)*.
5. Nhập **Tên hiển thị Admin** (vd `Kenzious Admin`) và *(tùy chọn)* **Mật khẩu Via nhận** (chỉ giữ trên RAM cục bộ, tự xóa ngay sau khi chạy xong, không lưu DB; để trống nếu muốn tự nhập tay).
6. Bấm **Nhận X BM đã chọn vào Chrome Via 9222** → tool tự mở link mời, tự đọc OTP 6 số từ `@kenzious.com`, bấm qua 3/3 và tự chuyển trạng thái thành **`ĐÃ NHẬN`**.
7. Đổi sang Via tiếp theo (bấm **Mở Chrome Via (9223)** hoặc đổi acc trên `9222`) rồi chia tiếp các BM3 còn lại.

---

## 5. Xử lý nhanh khi gặp sự cố
- **`CDP Worker: OFFLINE`:** Nhấp đúp mở lại `start-kenzious-runner.bat`.
- **`@kenzious.com: Chưa ghép nối`:** Đảm bảo bạn đã đăng nhập tài khoản trên `https://v2.kenzious.com`, sau đó bấm nút **Ghép nối 1-click** ngay góc trên phải (hoặc F5 lại trang web, hệ thống tự ghép nối trong 1 giây).
- **Nhiều acc báo `429 / please wait`:** Bấm **Dừng sau mục hiện tại** → bấm **Tắt toàn bộ Pool IG** → thay danh sách proxy mới → bấm **Chạy lại X mục LỖI**.
- **Muốn nhìn tận mắt màn hình IG để kiểm tra lỗi:** Bấm **Tắt toàn bộ Pool IG** → bỏ tích `Chạy ẩn dưới nền` → chọn `1 luồng` → bấm mở lại.
- **Cuối ca làm việc:** Bấm **Tắt toàn bộ Pool IG** trên web trước khi đóng cửa sổ `start-kenzious-runner.bat`.
