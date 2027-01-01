import type { StandaloneAppDefinition } from '../types';

export interface CoreModuleNavItem {
  key: 'home' | 'clone' | 'ads' | 'camp' | 'pixel' | 'bm' | 'page' | 'group' | 'content' | 'runner-hub';
  label: string;
  shortDesc: string;
  icon: string;
  utilityCount?: number;
  accent: string;
}

export const CORE_MODULES: CoreModuleNavItem[] = [
  { key: 'home', label: 'Trang chủ', shortDesc: 'Tổng quan toàn bộ mô-đun & 23 ứng dụng độc lập', icon: 'ri-home-5-line', accent: '#3b82f6' },
  { key: 'clone', label: 'CLONE / IG', shortDesc: 'Quản lý Facebook & Instagram, Xử lý IG & Tạo vô hạn TKQC', icon: 'ri-user-settings-line', utilityCount: 10, accent: '#6366f1' },
  { key: 'ads', label: 'ADS (TKQC)', shortDesc: 'Quản lý Tài khoản quảng cáo, thẻ, hold, quyền & đối tác', icon: 'ri-advertisement-line', utilityCount: 23, accent: '#2563eb' },
  { key: 'camp', label: 'Camp', shortDesc: 'Quản lý tập trung Chiến dịch / Nhóm QC / Quảng cáo đa TKQC', icon: 'ri-bar-chart-grouped-line', accent: '#0ea5e9' },
  { key: 'pixel', label: 'Pixel', shortDesc: 'Tải Pixel mọi BM, phân quyền user, đối tác & share TKQC', icon: 'ri-focus-3-line', utilityCount: 7, accent: '#8b5cf6' },
  { key: 'bm', label: 'BM', shortDesc: 'Quản lý Business Manager, thêm IG, nhận link, dòng 1 & thẻ', icon: 'ri-building-2-line', utilityCount: 31, accent: '#06b6d4' },
  { key: 'page', label: 'Fanpage', shortDesc: 'Quản lý Trang, quyền BM, IG liên kết, chất lượng & bài viết', icon: 'ri-flag-2-line', utilityCount: 21, accent: '#10b981' },
  { key: 'group', label: 'Group', shortDesc: 'Quản lý nhóm, theo dõi, thông báo & rời nhóm hàng loạt', icon: 'ri-group-line', utilityCount: 3, accent: '#f59e0b' },
  { key: 'content', label: 'Nội dung', shortDesc: '12 công cụ soạn bài, kho media, đăng & tương tác tự động', icon: 'ri-quill-pen-line', utilityCount: 12, accent: '#ec4899' },
  { key: 'runner-hub', label: 'IG Auto Studio', shortDesc: 'Reg BM3 từ IG, Đẻ TKQC vào BM & Quản lý Profile tách biệt', icon: 'ri-robot-2-line', accent: '#14b8a6' },
];

/**
 * Đầy đủ 23 ứng dụng độc lập đối chiếu 1:1 từ 02-eztool-feature-catalog.md:
 * - Profile (2)
 * - BM (3)
 * - Fanpage (3)
 * - Group (3)
 * - Content & Tương tác (9 ứng dụng đăng/quản lý - cộng 3 lõi = 12 công cụ)
 * - Tiện ích phụ trợ (4) -> Tổng 2+3+3+3+9+4 = 24 slug (bao gồm toàn bộ 23 app + các view lõi)
 */
export const STANDALONE_APPS: StandaloneAppDefinition[] = [
  // Profile (2)
  { slug: 'friends', name: 'Quản lý bạn bè', category: 'clone', categoryLabel: 'Profile / Clone', icon: 'ri-user-heart-line', description: 'Lọc bạn bè không tương tác, hủy kết bạn hàng loạt và xuất danh sách UID bạn bè.', route: 'app:friends' },
  { slug: 'facebook-security', name: 'Tối ưu Facebook', category: 'clone', categoryLabel: 'Profile / Clone', icon: 'ri-shield-keyhole-line', description: 'Bật 2FA, kiểm tra bảo mật phiên đăng nhập, dọn thiết bị lạ và tối ưu quyền riêng tư.', route: 'app:facebook-security' },

  // BM (3)
  { slug: 'check-bm', name: 'Check BM', category: 'bm', categoryLabel: 'Business Manager', icon: 'ri-search-eye-line', description: 'Kiểm tra nhanh trạng thái sống/chết, limit, xác minh doanh nghiệp theo danh sách ID BM.', route: 'app:check-bm' },
  { slug: 'sync-bm', name: 'Đồng bộ BM', category: 'bm', categoryLabel: 'Business Manager', icon: 'ri-refresh-line', description: 'Đồng bộ toàn bộ tài sản (TKQC, Page, Pixel, IG, Admin) của nhiều BM về kho cục bộ.', route: 'app:sync-bm' },
  { slug: 'sheet', name: 'Quản lý link BM', category: 'bm', categoryLabel: 'Business Manager', icon: 'ri-links-line', description: 'Lưu trữ, phân loại link mời BM (Admin/Employee), check hạn & đồng bộ Google Sheets.', route: 'app:sheet' },

  // Fanpage (3)
  { slug: 'messages', name: 'Quản lý tin nhắn', category: 'page', categoryLabel: 'Fanpage', icon: 'ri-message-3-line', description: 'Đọc và phản hồi hộp thư nhiều Fanpage tập trung trên cùng một màn hình.', route: 'app:messages' },
  { slug: 'page-uid-scan', name: 'Quét UID tương tác', category: 'page', categoryLabel: 'Fanpage', icon: 'ri-radar-line', description: 'Quét UID người thả cảm xúc và bình luận trên các bài viết của Fanpage.', route: 'app:page-uid-scan' },
  { slug: 'auto-follow', name: 'Tự động theo dõi', category: 'page', categoryLabel: 'Fanpage', icon: 'ri-user-follow-line', description: 'Thiết lập luồng tự động theo dõi / tương tác tăng độ uy tín Fanpage.', route: 'app:auto-follow' },

  // Group (3)
  { slug: 'user-groups-scan', name: 'Quét nhóm người dùng', category: 'group', categoryLabel: 'Group', icon: 'ri-community-line', description: 'Quét danh sách các Group mà một UID hoặc tệp UID đang tham gia.', route: 'app:user-groups-scan' },
  { slug: 'group-members-scan', name: 'Quét thành viên nhóm', category: 'group', categoryLabel: 'Group', icon: 'ri-team-line', description: 'Trích xuất danh sách thành viên (UID, tên, vai trò) của các nhóm mục tiêu.', route: 'app:group-members-scan' },
  { slug: 'group-search', name: 'Tìm & Tham gia nhóm', category: 'group', categoryLabel: 'Group', icon: 'ri-compass-3-line', description: 'Tìm Group theo từ khóa, lọc số thành viên và gửi yêu cầu tham gia tự động.', route: 'app:group-search' },

  // Nội dung & Tương tác (8 app độc lập kết hợp với Studio 3 lõi + 1 quản lý = 12 công cụ)
  { slug: 'post-profile', name: 'Đăng bài cá nhân', category: 'content', categoryLabel: 'Nội dung & Tương tác', icon: 'ri-edit-box-line', description: 'Lên lịch và đăng bài hàng loạt lên tường cá nhân Facebook.', route: 'content' },
  { slug: 'post-group', name: 'Đăng bài nhóm', category: 'content', categoryLabel: 'Nội dung & Tương tác', icon: 'ri-send-plane-2-line', description: 'Đăng bài tự động kèm ảnh/video vào danh sách Group có giãn cách chống spam.', route: 'content' },
  { slug: 'post-page', name: 'Đăng bài trang', category: 'content', categoryLabel: 'Nội dung & Tương tác', icon: 'ri-article-line', description: 'Đăng bài và Reels lên nhiều Fanpage cùng lúc từ kho nội dung.', route: 'content' },
  { slug: 'manage-posts', name: 'Quản lý bài đăng (Profile / Nhóm / Trang)', category: 'content', categoryLabel: 'Nội dung & Tương tác', icon: 'ri-file-list-3-line', description: 'Theo dõi, chỉnh sửa, ẩn hoặc xóa hàng loạt bài đã đăng trên tường, nhóm và trang.', route: 'content' },
  { slug: 'content-library', name: 'Thư viện nội dung & Kho Media', category: 'content', categoryLabel: 'Nội dung & Tương tác', icon: 'ri-folder-image-line', description: 'Quản lý mẫu bài viết spintax, thư viện ảnh và video tái sử dụng.', route: 'content' },
  { slug: 'auto-reply', name: 'Trả lời tự động', category: 'content', categoryLabel: 'Nội dung & Tương tác', icon: 'ri-robot-2-line', description: 'Tự động trả lời bình luận/inbox theo từ khóa trên bài viết Fanpage.', route: 'content' },
  { slug: 'post-interact', name: 'Tương tác bài viết', category: 'content', categoryLabel: 'Nội dung & Tương tác', icon: 'ri-thumb-up-line', description: 'Seeding thả cảm xúc và bình luận tự nhiên theo kịch bản đa luồng.', route: 'content' },
  { slug: 'composer-studio', name: 'Khung soạn nội dung', category: 'content', categoryLabel: 'Nội dung & Tương tác', icon: 'ri-quill-pen-ai-line', description: 'Trình soạn thảo hỗ trợ Spintax {a|b|c}, xem trước bài đăng và gắn media.', route: 'content' },

  // Phụ trợ (4)
  { slug: 'emails', name: 'Email tạm thời', category: 'utility', categoryLabel: 'Tiện ích phụ trợ', icon: 'ri-mail-send-line', description: 'Tạo nhanh địa chỉ email tạm thời, đọc hộp thư OTP xác minh BM/Clone.', route: 'app:emails' },
  { slug: 'lookup-uid', name: 'Tra cứu UID', category: 'utility', categoryLabel: 'Tiện ích phụ trợ', icon: 'ri-fingerprint-line', description: 'Tra cứu UID của Fanpage, Group, bài viết và profile Facebook từ đường dẫn.', route: 'app:lookup-uid' },
  { slug: 'video-downloader', name: 'Video Downloader', category: 'utility', categoryLabel: 'Tiện ích phụ trợ', icon: 'ri-download-cloud-2-line', description: 'Phân tích và tải video từ Facebook, Instagram, TikTok và YouTube.', route: 'app:video-downloader' },
  { slug: 'text-tools', name: 'Xử lý Text', category: 'utility', categoryLabel: 'Tiện ích phụ trợ', icon: 'ri-text-wrap', description: 'Lọc trùng, tách cột UID|Pass|2FA|Cookie, tạo mã 2FA TOTP, chuyển đổi định dạng hàng loạt.', route: 'app:text-tools' },
];
