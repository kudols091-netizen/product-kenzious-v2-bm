import React, { useEffect, useState } from 'react';
import { CORE_MODULES } from '../catalog/apps';
import { kzApi } from '../services/api';
import { callExtensionBridge, probeExtensionSession, subscribeBridgeReady } from '../services/bridge';
import { useAppStore } from '../store/useAppStore';
import type { RouteKey } from '../types';

interface ShellLayoutProps {
  children: React.ReactNode;
}

export const ShellLayout: React.FC<ShellLayoutProps> = ({ children }) => {
  const {
    theme,
    toggleTheme,
    lang,
    setLang,
    sidebarCollapsed,
    toggleSidebar,
    privacyBlur,
    togglePrivacyBlur,
    route,
    setRoute,
    extension,
    setExtensionState,
    toasts,
    dismissToast,
    pushToast,
    ownerName,
    username,
    userRole,
    expiresAt,
    authMode,
    setAuth,
  } = useAppStore();

  const [extModalOpen, setExtModalOpen] = useState(false);
  const [vpsModalOpen, setVpsModalOpen] = useState(false);
  const [loginUser, setLoginUser] = useState('admin');
  const [loginPass, setLoginPass] = useState('');
  const [vpsStatus, setVpsStatus] = useState<string>('Chưa kiểm tra');
  const [docIdsJson, setDocIdsJson] = useState<string>('');

  const loadDocIds = async () => {
    try {
      const data = await callExtensionBridge<Record<string, string>>('GET_DOC_IDS', {}, 3000);
      setDocIdsJson(JSON.stringify(data, null, 2));
    } catch {
      setDocIdsJson('');
    }
  };

  const handleSaveDocIds = async () => {
    try {
      const parsed = JSON.parse(docIdsJson);
      await callExtensionBridge('SAVE_DOC_IDS', { docIds: parsed }, 3000);
      pushToast('Đã lưu cấu hình Meta GraphQL doc_id vào Extension.', 'success');
    } catch (err) {
      pushToast(`Lỗi lưu doc_id: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  };

  const refreshExtension = async (force = false) => {
    const info = await probeExtensionSession(force);
    setExtensionState(info);
    if (force) {
      pushToast(
        info.extensionInstalled
          ? info.fbConnected
            ? `Đã kết nối Extension v${info.extensionVersion} — UID ${info.fbUid}`
            : `Extension v${info.extensionVersion} sẵn sàng (chưa đăng nhập Facebook)`
          : 'Chưa phát hiện Kenzious V2 Bridge Extension trong Chrome (có thể dùng chế độ Mô phỏng hoặc cài Unpacked).',
        info.extensionInstalled ? 'success' : 'warn'
      );
    }
  };

  useEffect(() => {
    subscribeBridgeReady(() => {
      refreshExtension(false);
    });
    refreshExtension(false);
    // Restore active PHP session & CSRF token automatically on F5 reload
    kzApi
      .me()
      .then((me) => {
        if (me?.ok && me.authenticated && me.user) {
          setAuth({
            authMode: 'vps',
            authenticated: true,
            ownerName: me.user.display_name || me.user.username || 'Kenzious User',
            username: me.user.username || '',
            userRole: me.user.role === 'owner' ? 'owner' : 'customer',
            expiresAt: me.user.expires_at ?? null,
            mailMode: me.user.mail_mode === 'mail_tm' ? 'mail_tm' : 'cloud',
            mailDomain: me.user.mail_domain || 'kenzious.com',
            mailPrefix: me.user.mail_prefix || 'kzbm',
            csrfToken: me.csrf_token || '',
          });
        }
      })
      .catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleVpsLogin = async (isSetup: boolean) => {
    try {
      const res = isSetup
        ? await kzApi.setupOwner(loginUser, loginPass, 'Kenzious Owner')
        : await kzApi.login(loginUser, loginPass);
      setAuth({
        authMode: 'vps',
        authenticated: true,
        ownerName: res.user.display_name || res.user.username,
        username: res.user.username || '',
        userRole: res.user.role === 'owner' ? 'owner' : 'customer',
        expiresAt: res.user.expires_at ?? null,
        mailMode: res.user.mail_mode === 'mail_tm' ? 'mail_tm' : 'cloud',
        mailDomain: res.user.mail_domain || 'kenzious.com',
        mailPrefix: res.user.mail_prefix || 'kzbm',
        csrfToken: res.csrf_token,
      });
      setVpsStatus(`Đã kết nối VPS (${res.user.username} · ${res.user.role === 'owner' ? 'Owner' : 'Khách'})`);
      pushToast(`Đăng nhập thành công (${res.user.username}).`, 'success');
      setVpsModalOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setVpsStatus(`Lỗi: ${msg}`);
      pushToast(msg, 'error');
    }
  };

  const handleVpsLogout = async () => {
    try {
      await kzApi.logout();
    } catch {
      // ignore
    }
    setAuth({
      authMode: 'local',
      authenticated: false,
      ownerName: 'Đăng nhập VPS',
      username: '',
      userRole: 'customer',
      expiresAt: null,
      mailMode: 'cloud',
      mailDomain: 'kenzious.com',
      mailPrefix: '',
      csrfToken: '',
    });
    setLoginPass('');
    pushToast('Đã đăng xuất phiên VPS.', 'info');
  };

  const checkVpsHealth = async () => {
    try {
      const h = await kzApi.health();
      setVpsStatus(`Online (${h.driver}) — ${h.has_owner ? 'Đã có Owner' : 'Chưa khởi tạo Owner'}`);
    } catch (err) {
      setVpsStatus(`Chế độ Local Offline (${err instanceof Error ? err.message : 'không gọi được /api/v1'})`);
    }
  };

  return (
    <div id="app-shell-bg">
      {/* Top Titlebar — 1:1 EZTOOL compact bar */}
      <header id="titlebar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            className="kz-icon-btn"
            type="button"
            onClick={toggleSidebar}
            title="Thu gọn / Mở rộng menu trái"
          >
            <i className={sidebarCollapsed ? 'ri-menu-unfold-line' : 'ri-menu-fold-line'} />
          </button>
          <div className="kz-brand" onClick={() => setRoute('home')}>
            <span className="kz-brand-mark">K</span>
            <span className="kz-brand-name">KENZIOUS V2</span>
            <span className="kz-brand-tag">PERSONAL FULL</span>
          </div>
        </div>

        <div className="kz-titlebar-right">
          {/* Extension & FB Session status pill */}
          <button
            type="button"
            className="kz-pill"
            onClick={() => {
              setExtModalOpen(true);
              loadDocIds();
            }}
            title="Kiểm tra Kenzious V2 Bridge Extension & phiên Facebook/Instagram"
          >
            <span
              className={`kz-pill-dot ${
                extension.extensionInstalled
                  ? extension.fbConnected
                    ? 'online'
                    : 'warn'
                  : 'offline'
              }`}
            />
            <span>
              {extension.extensionInstalled
                ? extension.fbConnected
                  ? `UID: ${privacyBlur ? '••••••••••' : extension.fbUid}`
                  : `Extension v${extension.extensionVersion}`
                : 'Chưa nối Extension'}
            </span>
          </button>

          <button
            type="button"
            className="kz-icon-btn"
            onClick={() => refreshExtension(true)}
            title="Làm mới phiên Facebook/IG từ Extension"
          >
            <i className="ri-refresh-line" />
          </button>

          <button
            type="button"
            className={`kz-icon-btn ${privacyBlur ? 'active' : ''}`}
            onClick={togglePrivacyBlur}
            title="Che thông tin nhạy cảm (UID, Cookie, Pass, 2FA, Proxy)"
          >
            <i className={privacyBlur ? 'ri-eye-off-line' : 'ri-eye-line'} />
          </button>

          <button
            type="button"
            className="kz-pill"
            onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')}
            title="Đổi ngôn ngữ hiển thị"
          >
            <i className="ri-translate-2" />
            <span>{lang.toUpperCase()}</span>
          </button>

          <button
            type="button"
            className="kz-icon-btn"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
          >
            <i className={theme === 'dark' ? 'ri-sun-line' : 'ri-moon-line'} />
          </button>

          <button
            type="button"
            className="kz-pill"
            onClick={() => {
              setVpsModalOpen(true);
              checkVpsHealth();
            }}
            title="Kết nối & Đồng bộ PHP 8.3 VPS"
          >
            <i className="ri-server-line" />
            <span>{ownerName}</span>
          </button>
        </div>
      </header>

      {/* Shell Body */}
      <div id="app-shell-layout">
        {/* Left Navigation Rail */}
        <aside id="app-shell-sidebar" className={sidebarCollapsed ? 'collapsed' : ''}>
          {!sidebarCollapsed && <div className="kz-nav-section-label">Hệ sinh thái chính</div>}
          {CORE_MODULES.slice(0, 8).map((item) => {
            const isActive = route === item.key;
            return (
              <button
                key={item.key}
                type="button"
                className={`kz-nav-item ${isActive ? 'active' : ''}`}
                onClick={() => setRoute(item.key as RouteKey)}
                title={item.label}
              >
                <i className={item.icon} />
                {!sidebarCollapsed && (
                  <>
                    <span>{item.label}</span>
                    {item.utilityCount ? <span className="kz-nav-count">{item.utilityCount}</span> : null}
                  </>
                )}
              </button>
            );
          })}

          {!sidebarCollapsed && <div className="kz-nav-section-label">Nội dung &amp; Đa trình duyệt</div>}
          {CORE_MODULES.slice(8).map((item) => {
            const isActive = route === item.key;
            return (
              <button
                key={item.key}
                type="button"
                className={`kz-nav-item ${isActive ? 'active' : ''}`}
                onClick={() => setRoute(item.key as RouteKey)}
                title={item.label}
              >
                <i className={item.icon} />
                {!sidebarCollapsed && (
                  <>
                    <span>{item.label}</span>
                    {item.utilityCount ? <span className="kz-nav-count">{item.utilityCount}</span> : null}
                  </>
                )}
              </button>
            );
          })}

          {!sidebarCollapsed && <div className="kz-nav-section-label">Công cụ nhanh</div>}
          {[
            { slug: 'lookup-uid', label: 'Tra cứu UID', icon: 'ri-fingerprint-line' },
            { slug: 'emails', label: 'Cloud Mail @kenzious', icon: 'ri-mail-send-line' },
            { slug: 'video-downloader', label: 'Tải Video', icon: 'ri-download-cloud-2-line' },
            { slug: 'text-tools', label: 'Xử lý Text & 2FA', icon: 'ri-text-wrap' },
            { slug: 'sheet', label: 'Quản lý link BM', icon: 'ri-links-line' },
          ].map((quick) => {
            const targetRoute: RouteKey = `app:${quick.slug}`;
            const isActive = route === targetRoute;
            return (
              <button
                key={quick.slug}
                type="button"
                className={`kz-nav-item ${isActive ? 'active' : ''}`}
                onClick={() => setRoute(targetRoute)}
                title={quick.label}
              >
                <i className={quick.icon} />
                {!sidebarCollapsed && <span>{quick.label}</span>}
              </button>
            );
          })}
        </aside>

        {/* Main Content Card */}
        <main id="app-content-card">{children}</main>
      </div>

      {/* Extension Status & Unpacked Guide Modal */}
      {extModalOpen && (
        <div className="kz-modal-backdrop" onClick={() => setExtModalOpen(false)}>
          <div className="kz-modal" onClick={(e) => e.stopPropagation()}>
            <div className="kz-modal-header">
              <span>
                <i className="ri-puzzle-2-line" style={{ marginRight: 6 }} />
                Kenzious V2 Bridge — Chrome Extension MV3
              </span>
              <button className="kz-icon-btn" onClick={() => setExtModalOpen(false)}>
                <i className="ri-close-line" />
              </button>
            </div>
            <div className="kz-modal-body">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div className="kz-step-card">
                  <span style={{ color: 'var(--app-text-muted)', fontSize: 11 }}>Trạng thái Extension</span>
                  <strong>{extension.extensionInstalled ? `Đã kết nối (v${extension.extensionVersion})` : 'Chưa phát hiện trên tab này'}</strong>
                </div>
                <div className="kz-step-card">
                  <span style={{ color: 'var(--app-text-muted)', fontSize: 11 }}>Phiên Facebook / Instagram</span>
                  <strong>
                    {extension.fbConnected ? `FB: ${extension.fbUid}` : 'FB: Chưa login'} ·{' '}
                    {extension.igConnected ? `IG: ${extension.igUid}` : 'IG: Chưa login'}
                  </strong>
                </div>
              </div>
              <div className="kz-step-card">
                <strong>Hướng dẫn cài nhanh Extension (Unpacked — Dùng cá nhân):</strong>
                <ol style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.7, fontSize: 12 }}>
                  <li>Mở Chrome → truy cập <code>chrome://extensions</code> → bật <strong>Developer mode</strong>.</li>
                  <li>Bấm <strong>Load unpacked</strong> → chọn thư mục <code>d:\Cheng\v2.kenzious.com\extension</code>.</li>
                  <li>Đăng nhập Facebook / Business Manager trong cùng trình duyệt, rồi tải lại trang <code>v2.kenzious.com</code>.</li>
                </ol>
              </div>
              {docIdsJson && (
                <div className="kz-step-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>Cấu hình Meta GraphQL doc_id (cập nhật nóng không cần sửa code)</strong>
                    <button type="button" className="kz-btn kz-btn-primary" style={{ height: 24, fontSize: 11 }} onClick={handleSaveDocIds}>
                      Lưu doc_id
                    </button>
                  </div>
                  <textarea
                    className="kz-textarea"
                    rows={6}
                    style={{ fontFamily: 'monospace', fontSize: 11.5 }}
                    value={docIdsJson}
                    onChange={(e) => setDocIdsJson(e.target.value)}
                  />
                </div>
              )}
            </div>
            <div className="kz-modal-footer">
              <button className="kz-btn" onClick={() => refreshExtension(true)}>
                <i className="ri-refresh-line" /> Kiểm tra lại
              </button>
              <button className="kz-btn kz-btn-primary" onClick={() => setExtModalOpen(false)}>
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VPS Auth & Sync Modal */}
      {vpsModalOpen && (
        <div className="kz-modal-backdrop" onClick={() => setVpsModalOpen(false)}>
          <div className="kz-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div className="kz-modal-header">
              <span>
                <i className="ri-server-line" style={{ marginRight: 6 }} />
                Kết nối VPS PHP 8.3 &amp; Đồng bộ riêng
              </span>
              <button className="kz-icon-btn" onClick={() => setVpsModalOpen(false)}>
                <i className="ri-close-line" />
              </button>
            </div>
            <div className="kz-modal-body">
              <div className="kz-badge kz-badge-info" style={{ alignSelf: 'flex-start' }}>
                Trạng thái API: {vpsStatus}
              </div>
              {authMode === 'vps' && username && (
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 6,
                    border: '1px solid var(--app-border)',
                    fontSize: 12,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <div>
                    Đang đăng nhập: <strong>{username}</strong> ({userRole === 'owner' ? 'Owner' : 'Khách'})
                    {expiresAt ? <div style={{ fontSize: 11, color: 'var(--app-text-muted)' }}>Hạn dùng: {expiresAt} UTC</div> : null}
                  </div>
                  <button type="button" className="kz-btn kz-btn-danger" onClick={handleVpsLogout}>
                    Đăng xuất
                  </button>
                </div>
              )}
              <label className="kz-field-label">
                Tên đăng nhập
                <input className="kz-input" value={loginUser} onChange={(e) => setLoginUser(e.target.value)} />
              </label>
              <label className="kz-field-label">
                Mật khẩu
                <input
                  className="kz-input"
                  type="password"
                  placeholder="Nhập mật khẩu tài khoản..."
                  value={loginPass}
                  onChange={(e) => setLoginPass(e.target.value)}
                />
              </label>
              <div style={{ fontSize: 11.5, color: 'var(--app-text-muted)' }}>
                Mỗi tài khoản khách được cách ly hoàn toàn Kho BM3, Cloud Mail, Proxy và giới hạn số thiết bị đăng nhập.
              </div>
            </div>
            <div className="kz-modal-footer">
              <button className="kz-btn" onClick={() => handleVpsLogin(true)}>
                Khởi tạo Owner lần đầu
              </button>
              <button className="kz-btn kz-btn-primary" onClick={() => handleVpsLogin(false)}>
                Đăng nhập VPS
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Stack */}
      <div className="kz-toast-stack">
        {toasts.map((t) => (
          <div key={t.id} className="kz-toast" onClick={() => dismissToast(t.id)} style={{ cursor: 'pointer' }}>
            <i
              className={
                t.kind === 'success'
                  ? 'ri-checkbox-circle-fill'
                  : t.kind === 'error'
                  ? 'ri-error-warning-fill'
                  : t.kind === 'warn'
                  ? 'ri-alert-fill'
                  : 'ri-information-fill'
              }
              style={{
                color:
                  t.kind === 'success'
                    ? '#4ade80'
                    : t.kind === 'error'
                    ? '#f87171'
                    : t.kind === 'warn'
                    ? '#fbbf24'
                    : '#60a5fa',
                fontSize: 16,
              }}
            />
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
