# Chiến Lược Tận Dụng Domain `kenzious.com` / `v2.kenzious.com`

---

## 1. Đặt tên Subdomain: `v2.kenzious.com` vs `ez.kenzious.com`
- **Ưu điểm của `v2.kenzious.com` (hoặc `app.kenzious.com` / `hub.kenzious.com`):**
  - **Không dính thương hiệu `ez` của EZTOOL.VN** → chuyên nghiệp hơn khi bán thương mại, chạy quảng cáo hoặc submit Chrome Extension lên Chrome Web Store.
  - Dễ định vị là phiên bản mới / nhánh sản phẩm độc lập thuộc brand `Kenzious`.
- **Khi nào mới dùng `ez.kenzious.com`:** Chỉ phù hợp nếu thuần túy chạy nội bộ/lab test và muốn gợi nhớ đây là bản mô phỏng/nghiên cứu luồng kiểu EZTOOL.

---

## 2. Phân tích Lợi ích & Chi phí ẩn khi dựng trên `kenzious.com`

| Khía cạnh | Điểm lợi | Chi phí / Rủi ro cần tính |
| :--- | :--- | :--- |
| **Cô lập rủi ro** | Tách 100% khỏi hệ sinh thái domain chính (`pinkagc.com`). Các luồng nhạy cảm (IG → BM, clone, nhận link BM...) không làm ảnh hưởng uy tín/cảnh báo sang domain chính. | Cần trỏ DNS (Cloudflare) + cấu hình vhost/SSL riêng (có thể dùng chung VPS hiện tại, không tốn thêm chi phí server). |
| **Thử nghiệm mô hình giá** | Dễ thử bán lẻ theo gói / credit / phiên UID kiểu EZTOOL mà không làm rối bảng giá Agency. | Mất SSO cookie dùng chung với domain khác root (`*.pinkagc.com`); nếu muốn đăng nhập chéo phải làm token handoff riêng. |
| **Chrome Web Store** | Rất thuận lợi nếu phát hành **1 Chrome Extension riêng** cho `v2.kenzious.com` (có domain sạch khai báo Homepage, Privacy Policy, Support). | Nếu dùng chung Extension cũ thì phải cập nhật `manifest.json` và phát hành bản mới *(không chạm vào extension đang cô lập riêng cho `v8.pinkagc.com`)*. |
| **Bảo trì** | Có thể dựng stack cực gọn (PHP/Node + vanilla JS hoặc tái sử dụng khung nhẹ) tập trung vào đúng 1–2 tính năng ăn tiền trước. | Tránh nhân bản cả 100+ tính năng ngay từ đầu sẽ tạo gánh nặng bảo trì gấp đôi. |

---

## 3. Ba hướng triển khai thực dụng

### Hướng A — Thương hiệu phụ bán lẻ/credit (kiểu EZTOOL gọn nhẹ)
- `kenzious.com` (Landing + Docs) + `v2.kenzious.com` (WebApp Grid quản lý BM/ADS/Pixel/IG) + Chrome Extension cầu nối riêng trên Chrome Web Store.
- **Định vị:** Đánh tệp khách lẻ/media buyer thích thao tác hàng loạt dạng bảng + sidebar pipeline, thanh toán credit/gói linh hoạt.

### Hướng B — Phòng Lab / Sandbox nội bộ (nhanh & an toàn nhất hiện tại)
- Dùng `v2.kenzious.com` làm môi trường chạy nội bộ cho các tút mới (IG đẻ TKQC BM, lọc clone, check live...).
- Tính năng nào chạy ổn định, tỷ lệ ăn cao và nhu cầu thị trường rõ mới kéo về tích hợp vào sản phẩm chính.

### Hướng C — Vệ tinh kéo phễu / Mirror dự phòng
- Dùng làm landing chạy FB/TikTok Ads kéo khách hoặc mirror tài liệu/tải bộ cài, giữ sạch domain chính.

---

## 4. Lộ trình đề xuất (Now / Next / Later)

- **Now (Tuần này):**
  - Chạy xong mẻ test thực chiến (2–5 acc IG 15k + 1 BM test) theo [03-checklist-test-thuc-chien.md](./03-checklist-test-thuc-chien.md).
  - Xác nhận tút IG → TKQC BM còn tỷ lệ sống tốt trước khi đầu tư code.
- **Next (Sau khi có số liệu test):**
  - Chốt 1 trong 3 hướng (A / B / C) cho `v2.kenzious.com`.
  - Chọn đúng **3–5 tính năng MVP ăn tiền nhất** (thay vì làm dàn trải cả 118 tính năng như EZTOOL) — ví dụ: `Quản lý BM + Nhận link BM + Xử lý IG + Tạo TKQC BM + Quản lý Pixel`.
- **Later (Khi có user/doanh thu thật):**
  - Đóng gói Chrome Extension cầu nối riêng cho `v2.kenzious.com`, cân nhắc Desktop Profile Runner (proxy riêng từng profile kiểu EZLogin) và hệ thống phân quyền team (kiểu EZHub).
