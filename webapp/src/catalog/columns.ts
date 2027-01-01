import type { ColDef } from 'ag-grid-community';
import type { GridModuleKey } from '../types';

export interface QuickTabLink {
  label: string;
  icon: string;
  buildUrl: (row: Record<string, unknown>) => string;
}

export interface ModuleGridSpec {
  module: GridModuleKey;
  title: string;
  subtitle: string;
  loadModes: { value: string; label: string }[];
  optionalFieldGroups: { key: string; label: string }[];
  columns: ColDef[];
  quickTabs: QuickTabLink[];
}

export const MODULE_GRID_SPECS: Record<GridModuleKey, ModuleGridSpec> = {
  clone: {
    module: 'clone',
    title: 'Quản lý Clone / Profile (Facebook & Instagram)',
    subtitle: 'Nhập hàng loạt FB (c_user) & IG (ds_user_id/sessionid), phân thư mục màu, chạy Xử Lý Instagram & Tạo vô hạn TKQC.',
    loadModes: [
      { value: 'all', label: 'Toàn bộ Clone/IG' },
      { value: 'instagram', label: 'Chỉ Instagram' },
      { value: 'facebook', label: 'Chỉ Facebook' },
      { value: 'live_2_nut', label: 'Lọc Live Ads / 2 Nút' },
    ],
    optionalFieldGroups: [
      { key: 'credentials', label: 'Pass & 2FA' },
      { key: 'cookie', label: 'Cookie' },
      { key: 'proxy', label: 'Proxy riêng' },
    ],
    columns: [
      { field: 'platform', headerName: 'Nền tảng', width: 100, pinned: 'left' },
      { field: 'uid', headerName: 'UID / IG ID', width: 145, pinned: 'left' },
      { field: 'username', headerName: 'Username / Tên', width: 170 },
      { field: 'folder', headerName: 'Thư mục', width: 135 },
      { field: 'status', headerName: 'Trạng thái', width: 130 },
      { field: 'igAdsState', headerName: 'Trạng thái IG Ads', width: 145 },
      { field: 'proxy', headerName: 'Proxy', width: 165 },
      { field: 'twoFa', headerName: '2FA Secret', width: 145 },
      { field: 'cookie', headerName: 'Cookie', width: 220 },
      { field: 'progress', headerName: 'Tiến trình', flex: 1, minWidth: 160 },
    ],
    quickTabs: [
      { label: 'Mở trang cá nhân', icon: 'ri-external-link-line', buildUrl: (r) => r.platform === 'instagram' ? `https://www.instagram.com/${r.username || ''}` : `https://www.facebook.com/${r.uid || ''}` },
      { label: 'Instagram Ad Tools', icon: 'ri-instagram-line', buildUrl: () => 'https://www.instagram.com/ad_tools/' },
    ],
  },
  ads: {
    module: 'ads',
    title: 'Quản lý ADS — Tài khoản Quảng cáo',
    subtitle: 'Tải toàn bộ TKQC cá nhân & BM, check Hold, ngưỡng, limit, quản lý thẻ, phân quyền & lên Camp hàng loạt.',
    loadModes: [
      { value: 'all', label: 'Toàn bộ TKQC' },
      { value: 'by_id', label: 'Theo ID TKQC' },
      { value: 'by_bm', label: 'Theo ID BM' },
      { value: 'by_group', label: 'Theo nhóm tài sản' },
    ],
    optionalFieldGroups: [
      { key: 'basic', label: 'Cơ bản' },
      { key: 'finance', label: 'Tài chính' },
      { key: 'insights', label: 'Tổng tiêu' },
      { key: 'admins', label: 'Admin & quyền' },
      { key: 'hidden', label: 'TK ẩn' },
      { key: 'payment', label: 'Thanh toán (API Nhanh)' },
      { key: 'hold', label: 'Check Hold' },
      { key: 'ads_count', label: 'Tổng số QC' },
    ],
    columns: [
      { field: 'id', headerName: 'ID TKQC', width: 155, pinned: 'left' },
      { field: 'name', headerName: 'Tên tài khoản', width: 185, pinned: 'left' },
      { field: 'status', headerName: 'Trạng thái', width: 110 },
      { field: 'holdStatus', headerName: 'Hold', width: 110 },
      { field: 'currency', headerName: 'Tiền tệ', width: 85 },
      { field: 'balance', headerName: 'Số dư', width: 105 },
      { field: 'spent', headerName: 'Tổng tiêu', width: 110 },
      { field: 'limit', headerName: 'Limit ngày', width: 105 },
      { field: 'paymentMethod', headerName: 'Thanh toán', width: 165 },
      { field: 'bmName', headerName: 'Thuộc BM', width: 180 },
      { field: 'adsCount', headerName: 'Số QC', width: 85 },
      { field: 'timezone', headerName: 'Múi giờ', width: 150 },
      { field: 'progress', headerName: 'Tiến trình', flex: 1, minWidth: 150 },
    ],
    quickTabs: [
      { label: 'Trình quảng cáo (Ads Manager)', icon: 'ri-advertisement-line', buildUrl: (r) => `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${r.id}` },
      { label: 'Lập hóa đơn (Billing)', icon: 'ri-bank-card-line', buildUrl: (r) => `https://business.facebook.com/billing_hub/accounts/details?asset_id=${r.id}` },
      { label: 'Chất lượng tài khoản', icon: 'ri-shield-check-line', buildUrl: (r) => `https://business.facebook.com/accountquality/?asset_id=${r.id}` },
    ],
  },
  camp: {
    module: 'camp',
    title: 'Quản lý Chiến dịch (Camp)',
    subtitle: 'Theo dõi & thao tác Chiến dịch / Nhóm quảng cáo / Quảng cáo trên nhiều TKQC cùng lúc trong cùng khung báo cáo.',
    loadModes: [
      { value: 'campaigns', label: 'Chiến dịch (Campaigns)' },
      { value: 'adsets', label: 'Nhóm quảng cáo (Ad Sets)' },
      { value: 'ads', label: 'Quảng cáo (Ads)' },
    ],
    optionalFieldGroups: [
      { key: 'today', label: 'Hôm nay' },
      { key: 'last_7d', label: '7 ngày qua' },
      { key: 'lifetime', label: 'Toàn thời gian' },
    ],
    columns: [
      { field: 'id', headerName: 'ID Camp', width: 155, pinned: 'left' },
      { field: 'accountId', headerName: 'ID TKQC', width: 145 },
      { field: 'name', headerName: 'Tên chiến dịch', width: 220 },
      { field: 'status', headerName: 'Trạng thái', width: 115 },
      { field: 'objective', headerName: 'Mục tiêu', width: 160 },
      { field: 'budget', headerName: 'Ngân sách', width: 110 },
      { field: 'spend', headerName: 'Chi tiêu', width: 105 },
      { field: 'impressions', headerName: 'Hiển thị', width: 105 },
      { field: 'clicks', headerName: 'Clicks', width: 90 },
      { field: 'ctr', headerName: 'CTR (%)', width: 90 },
      { field: 'progress', headerName: 'Tiến trình', flex: 1, minWidth: 140 },
    ],
    quickTabs: [
      { label: 'Mở chiến dịch trên Ads Manager', icon: 'ri-bar-chart-2-line', buildUrl: (r) => `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${r.accountId}` },
    ],
  },
  pixel: {
    module: 'pixel',
    title: 'Quản lý Pixel',
    subtitle: 'Tải toàn bộ Pixel của mọi BM hoặc theo ID BM; lọc Sở hữu vs Được chia sẻ; phân quyền nhanh.',
    loadModes: [
      { value: 'all', label: 'Tất cả Pixel mọi BM' },
      { value: 'by_bm', label: 'Theo danh sách ID BM' },
      { value: 'owned', label: 'Chỉ Pixel Sở hữu' },
      { value: 'shared', label: 'Chỉ Pixel Được chia sẻ' },
    ],
    optionalFieldGroups: [
      { key: 'users', label: 'Người dùng' },
      { key: 'adaccounts', label: 'TKQC gắn Pixel' },
      { key: 'partners', label: 'Đối tác' },
    ],
    columns: [
      { field: 'status', headerName: 'Trạng thái', width: 110, pinned: 'left' },
      { field: 'name', headerName: 'Tên Pixel', width: 200, pinned: 'left' },
      { field: 'id', headerName: 'ID Pixel', width: 155 },
      { field: 'assetId', headerName: 'ID Asset', width: 155 },
      { field: 'bmName', headerName: 'BM', width: 185 },
      { field: 'ownerBmName', headerName: 'BM Gốc', width: 185 },
      { field: 'ownership', headerName: 'Quyền', width: 110 },
      { field: 'usersCount', headerName: 'Người dùng', width: 105 },
      { field: 'adAccountsCount', headerName: 'TKQC', width: 85 },
      { field: 'partnersCount', headerName: 'Đối tác', width: 90 },
      { field: 'progress', headerName: 'Tiến trình', flex: 1, minWidth: 140 },
    ],
    quickTabs: [
      { label: 'Events Manager (Pixel)', icon: 'ri-focus-3-line', buildUrl: (r) => `https://business.facebook.com/events_manager2/list/pixel/${r.id}/overview` },
      { label: 'Cài đặt Pixel trong BM', icon: 'ri-settings-3-line', buildUrl: (r) => `https://business.facebook.com/settings/pixels/${r.id}?business_id=${r.bmId}` },
    ],
  },
  bm: {
    module: 'bm',
    title: 'Quản lý BM — Business Manager',
    subtitle: '31 tiện ích BM: Tạo BM, Thêm Instagram vào BM, Nhận link BM, Backup BM, Dòng 1, Thẻ chung & dọn QTV.',
    loadModes: [
      { value: 'all', label: 'Tất cả BM hiện tại' },
      { value: 'verified', label: 'BM Đã xác minh' },
      { value: 'with_ig', label: 'BM đã gắn Instagram' },
    ],
    optionalFieldGroups: [
      { key: 'adaccounts', label: 'Đếm TKQC' },
      { key: 'ig', label: 'Đếm IG' },
      { key: 'admins', label: 'Quản trị viên (selected_user_id)' },
    ],
    columns: [
      { field: 'id', headerName: 'ID BM', width: 160, pinned: 'left' },
      { field: 'name', headerName: 'Tên BM', width: 220, pinned: 'left' },
      { field: 'status', headerName: 'Trạng thái', width: 105 },
      { field: 'verification', headerName: 'Xác minh', width: 125 },
      { field: 'roles', headerName: 'Vai trò', width: 110 },
      { field: 'selectedUserId', headerName: 'selected_user_id', width: 165 },
      { field: 'adAccountCount', headerName: 'TKQC', width: 85 },
      { field: 'igCount', headerName: 'IG gắn', width: 85 },
      { field: 'primaryPage', headerName: 'Page chính', width: 170 },
      { field: 'createdAt', headerName: 'Ngày tạo', width: 120 },
      { field: 'progress', headerName: 'Tiến trình', flex: 1, minWidth: 145 },
    ],
    quickTabs: [
      { label: 'Chất lượng BM', icon: 'ri-shield-check-line', buildUrl: (r) => `https://business.facebook.com/accountquality/?business_id=${r.id}` },
      { label: 'Quản lý người dùng (People)', icon: 'ri-user-settings-line', buildUrl: (r) => `https://business.facebook.com/settings/people?business_id=${r.id}` },
      { label: 'Yêu cầu đã nhận (Requests)', icon: 'ri-mail-download-line', buildUrl: (r) => `https://business.facebook.com/settings/requests?business_id=${r.id}` },
      { label: 'Tài khoản Instagram trong BM', icon: 'ri-instagram-line', buildUrl: (r) => `https://business.facebook.com/settings/instagram-account-v2s?business_id=${r.id}` },
      { label: 'Info BM & Meta Verify', icon: 'ri-information-line', buildUrl: (r) => `https://business.facebook.com/settings/info?business_id=${r.id}` },
    ],
  },
  page: {
    module: 'page',
    title: 'Quản lý Fanpage',
    subtitle: '21 tiện ích Fanpage: Add BM, Share Page, Thêm IG vào Page, đổi Avatar/Cover, check chất lượng & hủy/mở đăng.',
    loadModes: [
      { value: 'all', label: 'Tất cả Fanpage' },
      { value: 'published', label: 'Đang công khai' },
      { value: 'unpublished', label: 'Đang hủy đăng' },
    ],
    optionalFieldGroups: [
      { key: 'quality', label: 'Chất lượng trang' },
      { key: 'ig', label: 'IG liên kết' },
    ],
    columns: [
      { field: 'id', headerName: 'ID Page', width: 160, pinned: 'left' },
      { field: 'name', headerName: 'Tên Fanpage', width: 210, pinned: 'left' },
      { field: 'status', headerName: 'Trạng thái', width: 120 },
      { field: 'category', headerName: 'Danh mục', width: 165 },
      { field: 'fans', headerName: 'Likes', width: 95 },
      { field: 'followers', headerName: 'Followers', width: 105 },
      { field: 'igConnected', headerName: 'Instagram', width: 165 },
      { field: 'quality', headerName: 'Chất lượng', width: 165 },
      { field: 'progress', headerName: 'Tiến trình', flex: 1, minWidth: 140 },
    ],
    quickTabs: [
      { label: 'Mở Profile Page', icon: 'ri-external-link-line', buildUrl: (r) => `https://www.facebook.com/${r.id}` },
      { label: 'Check kiếm tiền & Chất lượng', icon: 'ri-money-dollar-circle-line', buildUrl: (r) => `https://business.facebook.com/latest/monetization/overview?asset_id=${r.id}` },
    ],
  },
  group: {
    module: 'group',
    title: 'Quản lý Group',
    subtitle: 'Quản lý nhóm đang tham gia: cài đặt theo dõi, tắt thông báo hàng loạt và rời nhóm.',
    loadModes: [
      { value: 'all', label: 'Tất cả Group' },
      { value: 'admin', label: 'Nhóm làm Admin' },
      { value: 'member', label: 'Nhóm làm Thành viên' },
    ],
    optionalFieldGroups: [{ key: 'notifications', label: 'Cài đặt thông báo' }],
    columns: [
      { field: 'id', headerName: 'ID Group', width: 160, pinned: 'left' },
      { field: 'name', headerName: 'Tên Group', width: 250, pinned: 'left' },
      { field: 'privacy', headerName: 'Quyền riêng tư', width: 125 },
      { field: 'members', headerName: 'Thành viên', width: 115 },
      { field: 'role', headerName: 'Vai trò', width: 105 },
      { field: 'notifications', headerName: 'Thông báo', width: 125 },
      { field: 'status', headerName: 'Trạng thái', width: 110 },
      { field: 'progress', headerName: 'Tiến trình', flex: 1, minWidth: 140 },
    ],
    quickTabs: [
      { label: 'Mở Group trên Facebook', icon: 'ri-group-line', buildUrl: (r) => `https://www.facebook.com/groups/${r.id}` },
    ],
  },
};
