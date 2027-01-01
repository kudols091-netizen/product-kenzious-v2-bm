import React, { useEffect, useState } from 'react';
import { kzApi, type AdminUserItem } from '../services/api';
import { useAppStore } from '../store/useAppStore';

function genRandomPass(len = 10): string {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export const AdminUsersPanel: React.FC = () => {
  const { csrfToken, pushToast } = useAppStore();
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [ownerDomain, setOwnerDomain] = useState('kenzious.com');
  const [customerDomain, setCustomerDomain] = useState('kenzious.com');
  const [loading, setLoading] = useState(false);
  const [busyDomain, setBusyDomain] = useState(false);
  const [busyCreate, setBusyCreate] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  // Create customer form
  const [newUser, setNewUser] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newDays, setNewDays] = useState('30');
  const [newMaxSessions, setNewMaxSessions] = useState('1');
  const [newMailMode, setNewMailMode] = useState<'cloud' | 'mail_tm'>('cloud');
  const [newMailDomain, setNewMailDomain] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [lastCreatedCreds, setLastCreatedCreds] = useState<{ username: string; password: string; mailInfo: string } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const res = await kzApi.listAdminUsers();
      setUsers(res.users || []);
      setOwnerDomain(res.settings?.owner_mail_domain || 'kenzious.com');
      setCustomerDomain(res.settings?.customer_mail_domain || 'kenzious.com');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll().catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveCustomerDomain = async () => {
    if (!csrfToken) return;
    setBusyDomain(true);
    try {
      const res = await kzApi.saveAdminSettings(customerDomain.trim(), csrfToken);
      setCustomerDomain(res.customer_mail_domain);
      pushToast(`Đã lưu Domain Mail chung cho khách: @${res.customer_mail_domain}`, 'success');
      await loadAll();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyDomain(false);
    }
  };

  const handleCreateCustomer = async () => {
    if (!csrfToken) return;
    if (!newUser.trim() || !newPass.trim()) {
      pushToast('Vui lòng nhập tên đăng nhập và mật khẩu (tối thiểu 6 ký tự).', 'warn');
      return;
    }
    setBusyCreate(true);
    try {
      const created = await kzApi.createAdminUser(
        {
          username: newUser.trim(),
          password: newPass,
          display_name: newDisplayName.trim() || newUser.trim(),
          days: Number(newDays),
          max_sessions: Number(newMaxSessions || 1),
          mail_mode: newMailMode,
          mail_domain: newMailDomain.trim(),
          notes: newNotes.trim(),
        },
        csrfToken
      );
      const u = created.user;
      const domShow = newMailMode === 'mail_tm' ? 'Mail.tm (Tự tạo)' : `${u.mail_prefix}*@${newMailDomain.trim() || customerDomain}`;
      setLastCreatedCreds({ username: u.username, password: newPass, mailInfo: domShow });
      setNewUser('');
      setNewPass('');
      setNewDisplayName('');
      setNewMailDomain('');
      setNewNotes('');
      pushToast(`Đã tạo tài khoản khách "${u.username}" (cách ly 100%, prefix ${u.mail_prefix})!`, 'success');
      await loadAll();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyCreate(false);
    }
  };

  const runUserAction = async (
    id: number,
    payload: Parameters<typeof kzApi.updateAdminUser>[0],
    successMsg: string
  ) => {
    if (!csrfToken) return;
    setBusyId(id);
    try {
      await kzApi.updateAdminUser(payload, csrfToken);
      pushToast(successMsg, 'success');
      await loadAll();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Section 1: Customer Mail Domain Isolation */}
      <div className="kz-step-card">
        <strong>1. Tách Domain Mail cho Khách hàng (Cloudflare Email Routing)</strong>
        <div style={{ fontSize: 12, color: 'var(--app-text-muted)' }}>
          Owner giữ nguyên <code>@{ownerDomain}</code> (prefix <code>kzbm*</code>). Mọi khách hàng dùng chế độ <strong>Cloud Mail</strong> tự động khóa cứng prefix riêng (<code>u2k*</code>, <code>u3k*</code>...) trên domain dưới đây — bạn có thể dùng tạm <code>{ownerDomain}</code>, tạo subdomain miễn phí <code>m.{ownerDomain}</code> hoặc mua 1 domain phụ (<code>.xyz/.site</code> ~30k/năm) trỏ về chung Cloudflare Email Worker!
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap', marginTop: 4 }}>
          <label className="kz-field-label" style={{ minWidth: 260, flex: '1 1 260px' }}>
            Domain Mail mặc định cho Khách hàng
            <input
              className="kz-input"
              value={customerDomain}
              onChange={(e) => setCustomerDomain(e.target.value)}
              placeholder="VD: m.kenzious.com hoặc bmmail.xyz"
            />
          </label>
          <button type="button" className="kz-btn kz-btn-primary" disabled={busyDomain} onClick={handleSaveCustomerDomain}>
            <i className="ri-save-3-line" /> {busyDomain ? 'Đang lưu...' : 'Lưu Domain Khách'}
          </button>
          <button type="button" className="kz-btn" disabled={loading} onClick={loadAll}>
            <i className="ri-refresh-line" /> Làm mới
          </button>
        </div>
      </div>

      {/* Section 2: Create New Customer */}
      <div className="kz-step-card">
        <strong>2. Tạo tài khoản Người dùng mới (Cách ly 100% Kho BM3, Cloud Mail &amp; Proxy)</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
          <label className="kz-field-label">
            Tên đăng nhập
            <input className="kz-input" value={newUser} onChange={(e) => setNewUser(e.target.value)} placeholder="VD: khach01" />
          </label>
          <label className="kz-field-label">
            Mật khẩu
            <div style={{ display: 'flex', gap: 4 }}>
              <input className="kz-input" value={newPass} onChange={(e) => setNewPass(e.target.value)} placeholder="Tối thiểu 6 ký tự" />
              <button
                type="button"
                className="kz-btn"
                title="Tạo mật khẩu ngẫu nhiên"
                onClick={() => setNewPass(genRandomPass(10))}
              >
                <i className="ri-key-2-line" />
              </button>
            </div>
          </label>
          <label className="kz-field-label">
            Tên hiển thị
            <input className="kz-input" value={newDisplayName} onChange={(e) => setNewDisplayName(e.target.value)} placeholder="VD: Anh Nam Ads" />
          </label>
          <label className="kz-field-label">
            Hạn sử dụng
            <select className="kz-select" value={newDays} onChange={(e) => setNewDays(e.target.value)}>
              <option value="3">Dùng thử 3 ngày</option>
              <option value="7">7 ngày</option>
              <option value="30">30 ngày (1 tháng)</option>
              <option value="90">90 ngày (3 tháng)</option>
              <option value="0">Không giới hạn</option>
            </select>
          </label>
          <label className="kz-field-label">
            Giới hạn thiết bị (Chống share)
            <select className="kz-select" value={newMaxSessions} onChange={(e) => setNewMaxSessions(e.target.value)}>
              <option value="1">1 máy (Khuyên dùng)</option>
              <option value="2">2 máy</option>
              <option value="3">3 máy</option>
              <option value="5">5 máy (Team)</option>
            </select>
          </label>
          <label className="kz-field-label">
            Chế độ Mail mời BM
            <select className="kz-select" value={newMailMode} onChange={(e) => setNewMailMode(e.target.value as 'cloud' | 'mail_tm')}>
              <option value="cloud">Cloud Mail (Prefix riêng · Ổn định 99%)</option>
              <option value="mail_tm">Mail.tm miễn phí (Cho acc test)</option>
            </select>
          </label>
          <label className="kz-field-label">
            Domain riêng của khách (tùy chọn BYOD)
            <input
              className="kz-input"
              value={newMailDomain}
              onChange={(e) => setNewMailDomain(e.target.value)}
              placeholder={`Mặc định: ${customerDomain}`}
            />
          </label>
          <label className="kz-field-label">
            Ghi chú
            <input className="kz-input" value={newNotes} onChange={(e) => setNewNotes(e.target.value)} placeholder="VD: Gói tháng 500k" />
          </label>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
          <button type="button" className="kz-btn kz-btn-primary" disabled={busyCreate} onClick={handleCreateCustomer}>
            <i className="ri-user-add-line" /> {busyCreate ? 'Đang tạo...' : 'Tạo tài khoản Khách'}
          </button>
          {lastCreatedCreds && (
            <div className="kz-badge kz-badge-success" style={{ gap: 8 }}>
              <span>
                Vừa tạo: <strong>{lastCreatedCreds.username}</strong> / <strong>{lastCreatedCreds.password}</strong> ({lastCreatedCreds.mailInfo})
              </span>
              <button
                type="button"
                className="kz-btn"
                style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                onClick={() => {
                  const txt = `Link tool: https://v2.kenzious.com\nTải Worker: https://v2.kenzious.com/downloads/Kenzious-Worker-Setup.exe\nTài khoản: ${lastCreatedCreds.username}\nMật khẩu: ${lastCreatedCreds.password}\nChế độ Mail: ${lastCreatedCreds.mailInfo}`;
                  navigator.clipboard.writeText(txt).catch(() => null);
                  pushToast('Đã copy thông tin bàn giao khách vào clipboard!', 'success');
                }}
              >
                Copy bàn giao
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Section 3: Users Table */}
      <div className="kz-step-card">
        <strong>3. Danh sách Tài khoản đang quản lý ({users.length})</strong>
        <div style={{ overflowX: 'auto', marginTop: 6 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--app-border)', color: 'var(--app-text-muted)' }}>
                <th style={{ padding: '6px 8px' }}>Tài khoản</th>
                <th style={{ padding: '6px 8px' }}>Trạng thái / Hạn dùng</th>
                <th style={{ padding: '6px 8px' }}>Thiết bị</th>
                <th style={{ padding: '6px 8px' }}>Chế độ Mail &amp; Prefix</th>
                <th style={{ padding: '6px 8px' }}>Kho BM riêng</th>
                <th style={{ padding: '6px 8px' }}>Thao tác nhanh (1-click)</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isOwner = u.role === 'owner';
                const isBusy = busyId === u.id;
                const stBadge =
                  u.status !== 'active'
                    ? { cls: 'kz-badge-danger', label: 'ĐÃ KHÓA' }
                    : u.is_expired
                      ? { cls: 'kz-badge-warn', label: 'HẾT HẠN' }
                      : { cls: 'kz-badge-success', label: 'HOẠT ĐỘNG' };
                return (
                  <tr key={u.id} style={{ borderBottom: '1px solid var(--app-border)' }}>
                    <td style={{ padding: '7px 8px' }}>
                      <div style={{ fontWeight: 600 }}>
                        {u.username}{' '}
                        <span className={`kz-badge ${isOwner ? 'kz-badge-info' : ''}`} style={{ fontSize: 10 }}>
                          {isOwner ? 'OWNER' : `#${u.id}`}
                        </span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--app-text-muted)' }}>
                        {u.display_name}
                        {u.notes ? ` · ${u.notes}` : ''}
                      </div>
                    </td>
                    <td style={{ padding: '7px 8px' }}>
                      <span className={`kz-badge ${stBadge.cls}`}>{stBadge.label}</span>
                      <div style={{ fontSize: 11, color: 'var(--app-text-muted)', marginTop: 2 }}>
                        {u.expires_at ? `HSD: ${u.expires_at.slice(0, 16)} UTC` : 'Vĩnh viễn'}
                      </div>
                    </td>
                    <td style={{ padding: '7px 8px' }}>
                      <strong>{u.active_sessions}</strong> / {u.max_sessions} máy
                    </td>
                    <td style={{ padding: '7px 8px' }}>
                      <span className={`kz-badge ${u.mail_mode === 'mail_tm' ? 'kz-badge-warn' : 'kz-badge-info'}`}>
                        {u.mail_mode === 'mail_tm' ? 'Mail.tm (Free)' : `Cloud · ${u.mail_prefix}*@${u.effective_mail_domain}`}
                      </span>
                    </td>
                    <td style={{ padding: '7px 8px' }}>
                      <strong>{u.vault_bm3}</strong> BM3 / {u.vault_total} tổng
                    </td>
                    <td style={{ padding: '7px 8px' }}>
                      {isOwner ? (
                        <span style={{ fontSize: 11, color: 'var(--app-text-muted)' }}>Tài khoản chủ sở hữu</span>
                      ) : (
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="kz-btn"
                            style={{ padding: '2px 7px', fontSize: 11 }}
                            disabled={isBusy}
                            onClick={() => runUserAction(u.id, { id: u.id, add_days: 7, status: 'active' }, `Đã gia hạn +7 ngày cho ${u.username}`)}
                          >
                            +7d
                          </button>
                          <button
                            type="button"
                            className="kz-btn"
                            style={{ padding: '2px 7px', fontSize: 11 }}
                            disabled={isBusy}
                            onClick={() => runUserAction(u.id, { id: u.id, add_days: 30, status: 'active' }, `Đã gia hạn +30 ngày cho ${u.username}`)}
                          >
                            +30d
                          </button>
                          <button
                            type="button"
                            className="kz-btn"
                            style={{ padding: '2px 7px', fontSize: 11 }}
                            disabled={isBusy}
                            title="Chuyển nhanh giữa Cloud Mail (prefix riêng) và Mail.tm"
                            onClick={() => {
                              const nextMode = u.mail_mode === 'cloud' ? 'mail_tm' : 'cloud';
                              runUserAction(
                                u.id,
                                { id: u.id, mail_mode: nextMode },
                                `Đã đổi chế độ Mail của ${u.username} sang ${nextMode === 'mail_tm' ? 'Mail.tm' : 'Cloud Mail'}`
                              );
                            }}
                          >
                            Đổi Mail
                          </button>
                          <button
                            type="button"
                            className="kz-btn"
                            style={{ padding: '2px 7px', fontSize: 11 }}
                            disabled={isBusy}
                            title="Xoay Runner API Key & đăng xuất mọi máy cũ"
                            onClick={() => runUserAction(u.id, { id: u.id, action: 'rotate_key' }, `Đã xoay Key & đăng xuất máy cũ của ${u.username}`)}
                          >
                            Xoay Key
                          </button>
                          <button
                            type="button"
                            className={`kz-btn ${u.status === 'active' ? 'kz-btn-danger' : 'kz-btn-primary'}`}
                            style={{ padding: '2px 7px', fontSize: 11 }}
                            disabled={isBusy}
                            onClick={() => {
                              const nextSt = u.status === 'active' ? 'disabled' : 'active';
                              runUserAction(
                                u.id,
                                { id: u.id, status: nextSt },
                                nextSt === 'disabled' ? `Đã KHÓA tài khoản ${u.username} (dừng Web + Worker ngay)` : `Đã MỞ KHÓA tài khoản ${u.username}`
                              );
                            }}
                          >
                            {u.status === 'active' ? 'Khóa' : 'Mở khóa'}
                          </button>
                          <button
                            type="button"
                            className="kz-btn"
                            style={{ padding: '2px 7px', fontSize: 11 }}
                            disabled={isBusy}
                            onClick={() => {
                              const p = window.prompt(`Nhập mật khẩu mới cho ${u.username} (tối thiểu 6 ký tự):`);
                              if (!p || p.length < 6) return;
                              runUserAction(u.id, { id: u.id, new_password: p }, `Đã đổi mật khẩu cho ${u.username}`);
                            }}
                          >
                            Đổi Pass
                          </button>
                          <button
                            type="button"
                            className="kz-btn kz-btn-danger"
                            style={{ padding: '2px 7px', fontSize: 11 }}
                            disabled={isBusy}
                            onClick={() => {
                              if (!window.confirm(`Xóa vĩnh viễn tài khoản "${u.username}"?`)) return;
                              runUserAction(u.id, { id: u.id, action: 'delete' }, `Đã xóa tài khoản ${u.username}`);
                            }}
                          >
                            <i className="ri-delete-bin-line" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
