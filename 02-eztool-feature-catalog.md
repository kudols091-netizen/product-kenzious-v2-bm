# Tổng Hợp Toàn Bộ Tính Năng EZTOOL.VN (v1.3.7)

> **Nguồn đối chiếu trực tiếp:** WebApp `eztool.vn` (`/`, `/accounts`, `/ads`, `/pixel`, `/bm`, `/page`, `/group`, `/buy`, `/docs`), 180 trang tài liệu chính thức `/vi/*`, và Chrome Extension `oeifegedbdbjcmooefolmnchojjihaap` (`v1.3.7`, cập nhật `28/11/2026`).

---

## 1. Kiến trúc Hệ sinh thái (4 trụ cột)

| Thành phần | Vai trò & Đặc điểm chính |
| :--- | :--- |
| **WebApp (`eztool.vn`)** | Giao diện quản lý tập trung dùng **AG Grid Enterprise**, lưu cấu hình & danh sách IG/tài sản cục bộ (Dexie/IndexedDB), chạy tiện ích dạng **pipeline kéo-thả** ở sidebar phải (`Luồng`, `Delay`, `Retry`, `Timeout`, `Dừng khi lỗi`). |
| **Chrome Extension (`oeifegedbdbjcmooefolmnchojjihaap`)** | Cầu nối mỏng (`288KiB`) giữa `eztool.vn` và session Facebook/Instagram trong trình duyệt (`webappExtensionBridge` / `apiExtension`), đọc tab ngữ cảnh, gửi request mang cookie/auth, hỗ trợ tự duyệt yêu cầu BM. |
| **EZLogin (Desktop Profile Browser)** | App desktop tạo profile tách biệt cho từng UID: **Mỗi UID 1 Profile**, **Proxy riêng biệt**, **Fingerprint độc lập**, hỗ trợ 2 chế độ thực thi **`Request`** (mặc định) và **`Browser`**. |
| **EZHub (`hub.eztool.vn`)** | Trung tâm vận hành đa trình duyệt: theo dõi nhiều UID trực tuyến, đồng bộ dữ liệu và **phân quyền nhân viên** theo UID, loại dữ liệu, cột và tiện ích *(hỗ trợ `ADS`, `Pixel`, `BM`, `Page`; không gồm `Group` và `Camp`)*. |

---

## 2. Quản lý Clone / Profile (`/accounts`) — 10 tiện ích + 2 ứng dụng

Hỗ trợ nhập hàng loạt cả tài khoản **Facebook** (`c_user`) lẫn **Instagram** (`ds_user_id` / `sessionid`) theo định dạng `uid|pass|2fa|mail|passmail|recovery|cookie`, gán thư mục màu, chạy đa luồng.

### Tiện ích Profile (10)
1. **Xử Lý Instagram** *(gói `ULTRA`)*: `Load Ads`, `Check Tài khoản ads` (`1 Nút / 2 Nút`), `Convert New`.
2. **Tạo vô hạn tài khoản** *(gói `ULTRA`, dành cho Instagram)*: Vòng lặp chụp mốc BM → tạo & quét 20 TKQC mới nhất → cấp quyền `selected_user_id` → tự gỡ quyền profile chạy → lặp lại; có `Vô hạn TKQC ver2` & `Setup Out IG`.
3. **Tạo BM**: Chế độ `BM350`, `BM50`, `cổng over`, `API 1/2/3`.
4. **Tạo TKQC Bm**: Tạo cho BM hiện tại / tạo cho đối tác / tạo + share nhiều BM đối tác; lọc/loại trừ theo ID BM; hậu tố `Random` hoặc `Datetime`.
5. **Tạo Page**
6. **Nhận link BM**
7. **Backup BM**
8. **Add TKQC Vào Dòng 2 Bm**
9. **Share TKQC về Via**
10. **Thoát BM**

### Ứng dụng Profile (2)
- **Quản lý bạn bè** (`/friends`)
- **Tối ưu Facebook** (`/facebook-security`)

---

## 3. Quản lý ADS (`/ads`) & Camp (`/camp`) — 23 tiện ích + 1 màn hình Camp

### Bộ tải & lọc dữ liệu ADS
- Nguồn tải: `Toàn bộ` / `Theo ID TKQC` / `Theo ID BM` / `Theo nhóm tài sản`; lọc `Cá nhân (Via/Clone)` vs `BM (Business)`.
- Trường dữ liệu tùy chọn: `Cơ bản`, `Tài chính` (số dư, ngưỡng, limit, tiền tệ), `Tổng tiêu` (Insights), `Admin & quyền`, `Tài khoản ẩn`, `Thanh toán (API Nhanh)`, `Check Hold`, `Tổng số quảng cáo`, `Tự động làm mới`.

### Tiện ích Ads (23)
| Nhóm | Tiện ích |
| :--- | :--- |
| **Thanh toán & Thẻ (5)** | `Add thẻ`, `Xóa thẻ`, `Giới hạn chi tiêu`, `Kích hoạt trả trước`, `Tải hóa đơn` |
| **Quyền & Đối tác & BM (8)** | `Thêm người vào TKQC`, `Cấp quyền vào TKQC`, `Xóa admin`, `Chỉ định đối tác`, `Xóa đối tác`, `Nhét vào dòng 2 BM`, `Xoá khỏi dòng 2 BM`, `Thoát tài khoản` |
| **Kiểm tra & Xác minh (4)** | `Check die tự động hoá`, `Check TK Die Selfie`, `Check xác minh vị trí`, `Xác minh phone` |
| **Trạng thái & Cấu hình (4)** | `Đóng mở tài khoản`, `Đổi tên tài khoản`, `Đổi thông tin`, `Tách tài khoản` |
| **Chiến dịch (2)** | `Lên Camp`, `Xóa Camp, Nháp` |

### Màn hình Quản lý Camp (`/camp`)
- Quản lý tập trung **Chiến dịch / Nhóm quảng cáo / Quảng cáo** trên nhiều TKQC cùng lúc trong cùng khoảng báo cáo.

---

## 4. Quản lý Pixel (`/pixel`) — 7 tiện ích

- **Bộ tải dữ liệu**: Tất cả Pixel của mọi BM hoặc theo danh sách `ID BM`; lọc `Sở hữu` vs `Được chia sẻ`; cột: `Trạng thái`, `Tên Pixel`, `ID Pixel`, `ID Asset`, `BM`, `ID/Tên BM Gốc`, `Quyền`, `Người dùng`, `TKQC`, `Đối tác`, `Tiến trình`.
- **Tiện ích Pixel (7)**: `Chỉ định người dùng`, `Gỡ người dùng`, `Thêm đối tác`, `Gỡ đối tác`, `Chia sẻ cho TKQC`, `Gỡ TKQC`, `Share Pixel`.

---

## 5. Quản lý BM (`/bm`) — 31 tiện ích + 3 ứng dụng

### Tiện ích BM (31)
| Nhóm | Tiện ích |
| :--- | :--- |
| **Tạo tài sản & BM (6)** | `Tạo BM` (`BM350`, `BM50`, `cổng over`, `API 1/2/3`), `Tạo TKQC`, `Tạo TKQC Read-Only`, `Tạo Page`, `Tạo ứng dụng`, `Nhóm tài sản BM` |
| **Instagram & Link & Xác minh (6)** | `Thêm Instagram vào BM` *(mục `Kích BM` mới có UI, chưa mở chạy)*, `Xóa TK IG`, `Nhận link BM` *(auto list, Google Sheet, vượt Very Mail)*, `Backup BM`, `Check Bm Die Selfie`, `Thay mail BM` |
| **Quản lý TKQC trong BM (6)** | `Nhét dòng 1 BM`, `Hiện TKQC Read-Only`, `Tách Tk Read-Only`, `Hủy tài khoản pending`, `Xóa TK Share`, `Kích hoạt Page` |
| **Thanh toán trong BM (2)** | `Add thẻ`, `Đẩy thẻ vào TKQC` |
| **Quyền, Admin, Đối tác & Dọn dẹp (11)** | `Cập nhật quyền`, `Quản lý quyền tài sản`, `Thêm tài sản cho user`, `Đổi tên BM & User`, `Đổi thông tin BM`, `Hủy lời mời`, `Xóa QTV`, `Xóa Đối Tác`, `Thu hồi Token System User`, `Thoát BM`, `Xóa BM vĩnh viễn` |

### Ứng dụng BM độc lập (3)
- **Check BM** (`/check-bm`), **Đồng bộ BM** (`/sync-bm`), **Quản lý link BM** (`/sheet`).

---

## 6. Quản lý Fanpage (`/page`) — 21 tiện ích + 3 ứng dụng

### Tiện ích Fanpage (21)
- **BM & Quyền & Đối tác (10)**: `Add Page vào BM`, `Xóa Page khỏi BM`, `Cấp quyền cho User trong Bm`, `Chấp nhận Page`, `Chỉ định đối tác`, `Xóa đối tác`, `Share Page`, `Thêm vào nhóm tài sản`, `Xóa QTV Page`, `Thoát Page`.
- **Instagram & Tạo mới (2)**: `Tạo Page`, `Thêm Instagram vào Page`.
- **Thông tin & Hiển thị (5)**: `Đổi tên Page`, `Đổi Avatar & Cover`, `Đổi thông tin Page`, `Xoá mô tả vị trí`, `Bật / Tắt tin nhắn`.
- **Trạng thái & Kiểm tra & Nội dung (4)**: `Huỷ đăng Page`, `Kích hoạt lại Page`, `Kiểm tra chất lượng và đề xuất`, `Xóa bài viết`.

### Ứng dụng Fanpage (3)
- **Quản lý tin nhắn** (`/messages`), **Quét UID tương tác** (`/page-uid-scan`), **Tự động theo dõi** (`/auto-follow`).

---

## 7. Quản lý Group (`/group`) — 3 tiện ích + 3 ứng dụng

- **Tiện ích Group (3)**: `Cài đặt theo dõi`, `Cài đặt thông báo`, `Rời nhóm`.
- **Ứng dụng Group (3)**: `Quét nhóm người dùng` (`/user-groups-scan`), `Quét thành viên nhóm` (`/group-members-scan`), `Tìm & Tham gia nhóm` (`/group-search`).

---

## 8. Hệ thống Nội dung & Tương tác — 12 công cụ

- **Cốt lõi (3)**: `Khung soạn nội dung`, `Kho ảnh và video`, `Danh sách và quản lý bài viết`.
- **Ứng dụng đăng & quản lý (9)**: `Đăng bài cá nhân`, `Đăng bài nhóm`, `Đăng bài trang`, `Quản lý bài cá nhân`, `Quản lý bài nhóm`, `Quản lý bài trang`, `Thư viện nội dung`, `Trả lời tự động`, `Tương tác bài viết`.

---

## 9. Tiện ích phụ trợ (4) & Thao tác dùng chung

- **Công cụ phụ trợ (4)**: `Email tạm thời` (`/emails`), `Tra cứu UID` (`/lookup-uid`), `Video Downloader` (`/video-downloader`), `Xử lý Text` (`/text-tools`).
- **Thao tác Grid & Tích hợp chung**:
  - Menu chuột phải: `Check Cookie`, `Check Live`, `Copy nhanh` (`ID`, `Admin`, `ID Gốc`, `BM/TK Dòng 1 & 2`, `Đối tác`, `UID Page`), `Mở Tab nhanh` (`Chất lượng BM`, `Quản lý người dùng`, `Info BM`, `Meta Verify`, `Lập hóa đơn`, `Trình quảng cáo`, `Check kiếm tiền`, `Profile Page`), `Che thông tin nhạy cảm`, `Ghim/Ẩn/Sắp xếp cột`.
  - Xuất **Excel / CSV**, **Đồng bộ Google Sheets**, **Kênh thông báo**, **Quản lý phiên UID** (1 UID đăng nhập = 1 phiên), hệ thống **Credit / Gói / Coupon**.
