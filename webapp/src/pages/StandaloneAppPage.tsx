import React, { useEffect, useState } from 'react';
import { STANDALONE_APPS } from '../catalog/apps';
import { kzDb } from '../db/dexie';
import { kzApi } from '../services/api';
import { callExtensionBridge } from '../services/bridge';
import { generateTotpCode } from '../services/parsers';
import { useAppStore } from '../store/useAppStore';
import type { BmLinkItem } from '../types';

interface StandaloneAppPageProps {
  slug: string;
}

export const StandaloneAppPage: React.FC<StandaloneAppPageProps> = ({ slug }) => {
  const { setRoute, pushToast, csrfToken } = useAppStore();
  const app = STANDALONE_APPS.find((a) => a.slug === slug);

  // Common interactive states
  const [inputText, setInputText] = useState('');
  const [outputText, setOutputText] = useState('');
  const [totpSecret, setTotpSecret] = useState('JBSWY3DPEHPK3PXP');
  const [totpResult, setTotpResult] = useState<{ code: string; remainingSec: number } | null>(null);
  const [tempEmail, setTempEmail] = useState('');
  const [tempToken, setTempToken] = useState('');
  const [tempMessages, setTempMessages] = useState<
    { id: string; from: string; subject: string; intro: string; otp: string | null; created_at: string }[]
  >([]);
  const [mailTab, setMailTab] = useState<'cloud' | 'tempmailplus' | 'mailtm'>('cloud');
  const [tmPlusInput, setTmPlusInput] = useState('');
  const [tmPlusResolvedEmail, setTmPlusResolvedEmail] = useState('');
  const [tmPlusMessages, setTmPlusMessages] = useState<
    {
      id: string;
      from: string;
      subject: string;
      otp_code: string | null;
      invite_url: string | null;
      text_preview: string;
      received_at: string;
    }[]
  >([]);
  const [cloudEmail, setCloudEmail] = useState('');
  const [cloudFilter, setCloudFilter] = useState('');
  const [cloudMessages, setCloudMessages] = useState<
    {
      id: number;
      to_address: string;
      from_address: string;
      subject: string;
      otp_code: string | null;
      invite_url: string | null;
      text_preview: string;
      received_at: string;
    }[]
  >([]);
  const [videoDirectUrl, setVideoDirectUrl] = useState<string | null>(null);
  const [bmLinks, setBmLinks] = useState<BmLinkItem[]>([]);
  const [newBmUrl, setNewBmUrl] = useState('');
  const [newBmNote, setNewBmNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setOutputText('');
    if (slug === 'sheet') {
      kzDb.bmLinks.reverse().toArray().then(setBmLinks).catch(() => setBmLinks([]));
    }
    if (slug === 'emails') {
      kzApi.readCloudInbox('').then((r) => setCloudMessages(r.messages || [])).catch(() => null);
    }
  }, [slug]);

  const handleGenerateCloudMail = async () => {
    setBusy(true);
    try {
      const res = await kzApi.generateCloudEmail('kzbm', csrfToken);
      setCloudEmail(res.address);
      setCloudFilter(res.address);
      navigator.clipboard.writeText(res.address).catch(() => null);
      pushToast(`Đã tạo hộp thư @${res.domain}: ${res.address} (đã copy)`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshCloudInbox = async (addr?: string) => {
    setBusy(true);
    try {
      const targetAddr = addr !== undefined ? addr : cloudFilter;
      const res = await kzApi.readCloudInbox(targetAddr.trim());
      setCloudMessages(res.messages || []);
      pushToast(`Cloud Inbox có ${(res.messages || []).length} thư.`, 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleReadTempmailPlus = async () => {
    const raw = tmPlusInput.trim();
    if (!raw) {
      pushToast('Vui lòng dán địa chỉ email (vd: 1186eqvqn7yq@mailto.plus) hoặc nguyên dòng acc IG.', 'warn');
      return;
    }
    setBusy(true);
    try {
      const res = await kzApi.readTempmailPlus(raw, csrfToken);
      setTmPlusResolvedEmail(res.email || raw);
      setTmPlusMessages(res.messages || []);
      pushToast(`Tempmail.plus (${res.email}): có ${res.count} thư.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerate2fa = async () => {
    try {
      const res = await generateTotpCode(totpSecret);
      setTotpResult(res);
      pushToast(`Mã 2FA: ${res.code} (còn ${res.remainingSec}s)`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleLookupUid = async () => {
    const lines = inputText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return;
    setBusy(true);
    const out: string[] = [];
    for (const line of lines) {
      const direct = line.match(/[?&]id=(\d{6,20})/) || line.match(/\/(?:groups|pages)\/(\d{6,20})/) || line.match(/^(\d{6,20})$/);
      if (direct) {
        out.push(`${line}  =>  ${direct[1]}`);
        continue;
      }
      try {
        const res = await callExtensionBridge<{ uid?: string; name?: string }>('RUN_STANDALONE_APP', {
          appSlug: 'lookup-uid',
          payload: { input: line },
        });
        out.push(`${line}  =>  ${res.uid || 'Không tìm thấy'} ${res.name ? `(${res.name})` : ''}`);
      } catch {
        out.push(`${line}  =>  (Cần nối Extension để tra username qua Graph API)`);
      }
    }
    setOutputText(out.join('\n'));
    setBusy(false);
  };

  const handleTextTransform = (op: 'dedup' | 'extract_uid' | 'extract_cookie' | 'trim_sort') => {
    const lines = inputText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (op === 'dedup') {
      setOutputText(Array.from(new Set(lines)).join('\n'));
    } else if (op === 'trim_sort') {
      setOutputText([...lines].sort().join('\n'));
    } else if (op === 'extract_uid') {
      setOutputText(lines.map((l) => l.split('|')[0] || '').filter(Boolean).join('\n'));
    } else if (op === 'extract_cookie') {
      setOutputText(
        lines
          .map((l) => l.split('|').find((p) => /ds_user_id=|sessionid=|c_user=/i.test(p)) || '')
          .filter(Boolean)
          .join('\n')
      );
    }
  };

  const handleAddBmLink = async () => {
    const lines = newBmUrl.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return;
    const now = new Date().toISOString();
    const items: BmLinkItem[] = lines.map((url, idx) => ({
      id: `bml_${Date.now()}_${idx}`,
      bmId: url.match(/business_id=(\d+)/)?.[1] || '',
      bmName: newBmNote || `Link BM #${bmLinks.length + idx + 1}`,
      inviteUrl: url,
      roleType: 'ADMIN',
      status: 'live',
      note: newBmNote,
      createdAt: now,
    }));
    await kzDb.bmLinks.bulkPut(items);
    setBmLinks(await kzDb.bmLinks.reverse().toArray());
    setNewBmUrl('');
    pushToast(`Đã lưu ${items.length} link BM.`, 'success');
  };

  const handleCreateTempEmail = async () => {
    setBusy(true);
    try {
      const res = await kzApi.createTempEmail(csrfToken);
      setTempEmail(res.address);
      setTempToken(res.token);
      setTempMessages([]);
      navigator.clipboard.writeText(res.address).catch(() => null);
      pushToast(`Đã tạo hộp thư tạm thật (${res.provider}): ${res.address}`, 'success');
    } catch {
      // Fallback: direct Mail.tm public API when running frontend without PHP backend
      try {
        const dRes = await (await fetch('https://api.mail.tm/domains?page=1')).json();
        const domain = dRes?.['hydra:member']?.[0]?.domain;
        if (!domain) throw new Error('Không lấy được domain Mail.tm');
        const address = `kz${Math.random().toString(36).slice(2, 10)}@${domain}`;
        const password = `Kz!${Math.random().toString(36).slice(2, 12)}`;
        await fetch('https://api.mail.tm/accounts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ address, password }),
        });
        const tokRes = await (
          await fetch('https://api.mail.tm/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ address, password }),
          })
        ).json();
        setTempEmail(address);
        setTempToken(String(tokRes.token || ''));
        setTempMessages([]);
        navigator.clipboard.writeText(address).catch(() => null);
        pushToast(`Đã tạo hộp thư tạm Mail.tm: ${address}`, 'success');
      } catch (e2) {
        pushToast(`Lỗi tạo hộp thư tạm: ${e2 instanceof Error ? e2.message : String(e2)}`, 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCheckTempInbox = async () => {
    if (!tempToken) {
      pushToast('Hãy bấm "Tạo Email mới" trước khi kiểm tra hộp thư.', 'warn');
      return;
    }
    setBusy(true);
    try {
      const res = await kzApi.readTempMessages(tempToken, csrfToken);
      setTempMessages(res.messages || []);
      pushToast(`Hộp thư có ${(res.messages || []).length} thư.`, 'info');
    } catch {
      try {
        const raw = await (
          await fetch('https://api.mail.tm/messages?page=1', {
            headers: { Authorization: `Bearer ${tempToken}` },
          })
        ).json();
        const list = (raw?.['hydra:member'] || []).map((m: Record<string, unknown>) => {
          const intro = String(m.intro || '');
          const subject = String(m.subject || '');
          const otp = (intro + ' ' + subject).match(/\b(\d{6,8})\b/)?.[1] || null;
          return {
            id: String(m.id || ''),
            from: String((m.from as Record<string, unknown>)?.address || ''),
            subject,
            intro,
            otp,
            created_at: String(m.createdAt || ''),
          };
        });
        setTempMessages(list);
        pushToast(`Hộp thư có ${list.length} thư.`, 'info');
      } catch (e2) {
        pushToast(`Không đọc được hộp thư: ${e2 instanceof Error ? e2.message : String(e2)}`, 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRunExtensionApp = async () => {
    setBusy(true);
    setVideoDirectUrl(null);
    try {
      const res = await callExtensionBridge<Record<string, unknown>>('RUN_STANDALONE_APP', {
        appSlug: slug,
        payload: { input: inputText },
      });
      if (slug === 'video-downloader' && typeof res.directUrl === 'string') {
        setVideoDirectUrl(res.directUrl);
      }
      setOutputText(JSON.stringify(res, null, 2));
      pushToast(`Đã chạy ${app?.name || slug} qua Extension Bridge.`, 'success');
    } catch (err) {
      if (slug === 'video-downloader' && inputText.trim()) {
        try {
          const info = await kzApi.resolveVideoInfo(inputText.trim(), csrfToken);
          setVideoDirectUrl(info.direct_url);
          setOutputText(JSON.stringify(info, null, 2));
          pushToast(info.found ? 'Đã tách link tải video qua PHP API.' : 'Chưa tìm thấy stream trực tiếp.', info.found ? 'success' : 'warn');
          setBusy(false);
          return;
        } catch {
          // fallback to error display below
        }
      }
      const msg = err instanceof Error ? err.message : String(err);
      setOutputText(`[Chưa kết nối Extension] ${msg}\n\nBạn có thể cài Kenzious V2 Bridge (extension/) để chạy trực tiếp với phiên Facebook đang đăng nhập.`);
      pushToast(msg, 'warn');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="kz-scroll-page">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button type="button" className="kz-icon-btn" onClick={() => setRoute('home')}>
            <i className="ri-arrow-left-line" />
          </button>
          <div>
            <strong style={{ fontSize: 16, color: 'var(--app-text-strong)' }}>{app?.name || slug}</strong>
            <div style={{ fontSize: 12, color: 'var(--app-text-muted)' }}>{app?.description}</div>
          </div>
        </div>
        {app && <span className="kz-badge kz-badge-info">{app.categoryLabel}</span>}
      </div>

      {/* Special Interactive Tools */}
      {slug === 'text-tools' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="kz-step-card">
            <strong>Tạo mã 2FA (TOTP — RFC 6238 trực tiếp trên trình duyệt)</strong>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                className="kz-input"
                style={{ flex: 1, minWidth: 240 }}
                value={totpSecret}
                onChange={(e) => setTotpSecret(e.target.value)}
                placeholder="Nhập mã bí mật 2FA (Base32)..."
              />
              <button type="button" className="kz-btn kz-btn-primary" onClick={handleGenerate2fa}>
                <i className="ri-key-2-line" /> Lấy mã 6 số
              </button>
              {totpResult && (
                <span className="kz-badge kz-badge-success" style={{ fontSize: 15, padding: '5px 12px' }}>
                  {totpResult.code} ({totpResult.remainingSec}s)
                </span>
              )}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="kz-step-card">
              <strong>Dữ liệu đầu vào (UID|Pass|2FA|Cookie...)</strong>
              <textarea className="kz-textarea" rows={10} value={inputText} onChange={(e) => setInputText(e.target.value)} placeholder="Dán danh sách dòng text cần xử lý..." />
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button className="kz-btn" onClick={() => handleTextTransform('dedup')}>Lọc trùng dòng</button>
                <button className="kz-btn" onClick={() => handleTextTransform('trim_sort')}>Sắp xếp A→Z</button>
                <button className="kz-btn" onClick={() => handleTextTransform('extract_uid')}>Tách cột 1 (UID)</button>
                <button className="kz-btn kz-btn-primary" onClick={() => handleTextTransform('extract_cookie')}>Tách Cookie IG/FB</button>
              </div>
            </div>
            <div className="kz-step-card">
              <strong>Kết quả xử lý</strong>
              <textarea className="kz-textarea" rows={10} value={outputText} readOnly />
              <button
                className="kz-btn"
                style={{ alignSelf: 'flex-start' }}
                onClick={() => {
                  navigator.clipboard.writeText(outputText);
                  pushToast('Đã copy kết quả.', 'success');
                }}
              >
                <i className="ri-file-copy-line" /> Copy kết quả
              </button>
            </div>
          </div>
        </div>
      )}

      {slug === 'lookup-uid' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="kz-step-card">
            <strong>Nhập danh sách URL / Username Facebook</strong>
            <textarea
              className="kz-textarea"
              rows={9}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={`https://www.facebook.com/profile.php?id=100089112233445\nhttps://www.facebook.com/groups/558291039481726`}
            />
            <button className="kz-btn kz-btn-primary" disabled={busy} onClick={handleLookupUid}>
              <i className="ri-search-line" /> Tra cứu UID hàng loạt
            </button>
          </div>
          <div className="kz-step-card">
            <strong>Kết quả UID</strong>
            <textarea className="kz-textarea" rows={9} value={outputText} readOnly />
          </div>
        </div>
      )}

      {slug === 'emails' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 880 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`kz-btn ${mailTab === 'cloud' ? 'kz-btn-primary' : ''}`}
              onClick={() => setMailTab('cloud')}
            >
              <i className="ri-cloud-line" /> Cloud Mail @kenzious.com (Nhận Link BM + OTP)
            </button>
            <button
              type="button"
              className={`kz-btn ${mailTab === 'tempmailplus' ? 'kz-btn-primary' : ''}`}
              onClick={() => setMailTab('tempmailplus')}
            >
              <i className="ri-inbox-unarchive-line" /> Đọc Tempmail.plus (Mail acc IG)
            </button>
            <button
              type="button"
              className={`kz-btn ${mailTab === 'mailtm' ? 'kz-btn-primary' : ''}`}
              onClick={() => setMailTab('mailtm')}
            >
              <i className="ri-mail-send-line" /> Mail.tm (Dự phòng OTP)
            </button>
          </div>

          {mailTab === 'cloud' ? (
            <>
              <div className="kz-step-card">
                <strong>Cloudflare Email Routing Catch-All (*@kenzious.com — không bị Meta chặn link mời BM)</strong>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    className="kz-input"
                    style={{ flex: 1, minWidth: 260 }}
                    value={cloudFilter}
                    onChange={(e) => setCloudFilter(e.target.value)}
                    placeholder="Lọc theo email (để trống = xem tất cả thư gửi về *@kenzious.com)..."
                  />
                  <button type="button" className="kz-btn kz-btn-primary" disabled={busy} onClick={handleGenerateCloudMail}>
                    <i className="ri-mail-add-line" /> Tạo @kenzious.com mới
                  </button>
                  <button type="button" className="kz-btn" disabled={busy} onClick={() => handleRefreshCloudInbox()}>
                    <i className="ri-refresh-line" /> Tải hộp thư ({cloudMessages.length})
                  </button>
                  {cloudFilter && (
                    <button
                      type="button"
                      className="kz-btn"
                      onClick={() => {
                        setCloudFilter('');
                        handleRefreshCloudInbox('');
                      }}
                    >
                      Xem tất cả
                    </button>
                  )}
                </div>
                {cloudEmail && (
                  <div style={{ fontSize: 12, color: 'var(--app-text-muted)' }}>
                    Email vừa tạo: <strong style={{ color: 'var(--app-text-strong)' }}>{cloudEmail}</strong> (mọi thư mời BM hoặc OTP 6 số gửi tới địa chỉ này sẽ tự xuất hiện bên dưới sau 2–5 giây).
                  </div>
                )}
              </div>

              {cloudMessages.length === 0 ? (
                <div className="kz-step-card" style={{ color: 'var(--app-text-muted)', fontSize: 12.5 }}>
                  Chưa có thư nào trong hộp thư Cloud Mail @kenzious.com. Hãy tạo 1 email ở trên và dùng để mời BM hoặc xác minh OTP.
                </div>
              ) : (
                cloudMessages.map((m) => (
                  <div key={m.id} className="kz-step-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong>{m.subject || '(Không tiêu đề)'}</strong>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {m.otp_code && (
                          <button
                            type="button"
                            className="kz-badge kz-badge-success"
                            style={{ cursor: 'pointer', fontSize: 12.5 }}
                            onClick={() => {
                              navigator.clipboard.writeText(m.otp_code || '');
                              pushToast(`Đã copy mã OTP: ${m.otp_code}`, 'success');
                            }}
                          >
                            OTP: {m.otp_code} (Copy)
                          </button>
                        )}
                        {m.invite_url && (
                          <button
                            type="button"
                            className="kz-badge kz-badge-info"
                            style={{ cursor: 'pointer', fontSize: 12.5 }}
                            onClick={() => {
                              navigator.clipboard.writeText(m.invite_url || '');
                              pushToast('Đã copy Link mời BM!', 'success');
                            }}
                          >
                            <i className="ri-links-line" /> Copy Link mời BM
                          </button>
                        )}
                      </div>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--app-text-muted)' }}>
                      Đến: <strong>{m.to_address}</strong> · Từ: {m.from_address} · {m.received_at} UTC
                    </div>
                    {m.invite_url && (
                      <div style={{ fontSize: 11.5, wordBreak: 'break-all' }}>
                        <a href={m.invite_url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--app-accent)' }}>
                          {m.invite_url}
                        </a>
                      </div>
                    )}
                    <div style={{ fontSize: 12 }}>{m.text_preview}</div>
                  </div>
                ))
              )}
            </>
          ) : mailTab === 'tempmailplus' ? (
            <>
              <div className="kz-step-card">
                <strong>Đọc hộp thư Tempmail.plus (hỗ trợ cả 16 đuôi: @mailto.plus, @chitthi.in, @rover.info, @mailbox.in.ua, @merepost.com, @fextemp.com, @any.pink...)</strong>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    className="kz-input"
                    style={{ flex: 1, minWidth: 280 }}
                    value={tmPlusInput}
                    onChange={(e) => setTmPlusInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleReadTempmailPlus();
                    }}
                    placeholder="Dán thẳng email (vd: 1186eqvqn7yq@mailto.plus) HOẶC dán nguyên dòng acc IG..."
                  />
                  <button type="button" className="kz-btn kz-btn-primary" disabled={busy} onClick={handleReadTempmailPlus}>
                    <i className="ri-mail-open-line" /> {busy ? 'Đang tải...' : 'Đọc hộp thư'}
                  </button>
                </div>
                {tmPlusResolvedEmail && (
                  <div style={{ fontSize: 12, color: 'var(--app-text-muted)' }}>
                    Đang xem hộp thư: <strong style={{ color: 'var(--app-text-strong)' }}>{tmPlusResolvedEmail}</strong> ({tmPlusMessages.length} thư gần nhất — tự động lọc tách mã OTP 6–8 số).
                  </div>
                )}
              </div>

              {tmPlusMessages.length === 0 ? (
                <div className="kz-step-card" style={{ color: 'var(--app-text-muted)', fontSize: 12.5 }}>
                  {tmPlusResolvedEmail
                    ? `Hộp thư ${tmPlusResolvedEmail} hiện đang trống (0 thư).`
                    : 'Dán địa chỉ email Tempmail.plus (hoặc nguyên dòng acc IG) vào ô trên rồi bấm Đọc hộp thư — không cần tách tên/đuôi miền.'}
                </div>
              ) : (
                tmPlusMessages.map((m) => (
                  <div key={m.id} className="kz-step-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong>{m.subject || '(Không tiêu đề)'}</strong>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {m.otp_code && (
                          <button
                            type="button"
                            className="kz-badge kz-badge-success"
                            style={{ cursor: 'pointer', fontSize: 12.5 }}
                            onClick={() => {
                              navigator.clipboard.writeText(m.otp_code || '');
                              pushToast(`Đã copy mã OTP: ${m.otp_code}`, 'success');
                            }}
                          >
                            OTP: {m.otp_code} (Copy)
                          </button>
                        )}
                        {m.invite_url && (
                          <button
                            type="button"
                            className="kz-badge kz-badge-info"
                            style={{ cursor: 'pointer', fontSize: 12.5 }}
                            onClick={() => {
                              navigator.clipboard.writeText(m.invite_url || '');
                              pushToast('Đã copy Link Meta!', 'success');
                            }}
                          >
                            <i className="ri-links-line" /> Copy Link
                          </button>
                        )}
                      </div>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--app-text-muted)' }}>
                      Từ: {m.from} · {m.received_at}
                    </div>
                    <div style={{ fontSize: 12 }}>{m.text_preview}</div>
                  </div>
                ))
              )}
            </>
          ) : (
            <>
              <div className="kz-step-card">
                <strong>Tạo Email tạm thời thật (Mail.tm — dự phòng nhận OTP Instagram)</strong>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input className="kz-input" style={{ flex: 1, minWidth: 240 }} value={tempEmail} readOnly placeholder="Bấm Tạo Email mới..." />
                  <button type="button" className="kz-btn kz-btn-primary" disabled={busy} onClick={handleCreateTempEmail}>
                    <i className="ri-mail-add-line" /> Tạo Email mới
                  </button>
                  <button type="button" className="kz-btn" disabled={busy || !tempToken} onClick={handleCheckTempInbox}>
                    <i className="ri-refresh-line" /> Kiểm tra OTP ({tempMessages.length})
                  </button>
                </div>
              </div>
              {tempMessages.map((m) => (
                <div key={m.id} className="kz-step-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong>{m.subject || '(Không tiêu đề)'}</strong>
                    {m.otp && (
                      <button
                        type="button"
                        className="kz-badge kz-badge-success"
                        style={{ cursor: 'pointer', fontSize: 13 }}
                        onClick={() => {
                          navigator.clipboard.writeText(m.otp || '');
                          pushToast(`Đã copy mã OTP: ${m.otp}`, 'success');
                        }}
                      >
                        OTP: {m.otp} (Bấm copy)
                      </button>
                    )}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--app-text-muted)' }}>Từ: {m.from} · {m.created_at}</div>
                  <div style={{ fontSize: 12 }}>{m.intro}</div>
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {slug === 'sheet' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="kz-step-card">
            <strong>Thêm Link mời BM vào kho quản lý</strong>
            <textarea
              className="kz-textarea"
              rows={4}
              value={newBmUrl}
              onChange={(e) => setNewBmUrl(e.target.value)}
              placeholder="Dán link mời BM (mỗi dòng 1 link: https://business.facebook.com/invitation/...)"
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="kz-input" style={{ flex: 1 }} placeholder="Ghi chú (VD: BM No Limit Backup)" value={newBmNote} onChange={(e) => setNewBmNote(e.target.value)} />
              <button className="kz-btn kz-btn-primary" onClick={handleAddBmLink}>
                <i className="ri-add-line" /> Lưu Link BM
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {bmLinks.map((item) => (
              <div key={item.id} className="kz-step-card" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <strong>{item.bmName}</strong>
                    <span className="kz-badge kz-badge-success">{item.status}</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--app-text-muted)', wordBreak: 'break-all' }}>{item.inviteUrl}</div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    className="kz-btn"
                    onClick={() => {
                      navigator.clipboard.writeText(item.inviteUrl);
                      pushToast('Đã copy link BM.', 'success');
                    }}
                  >
                    Copy
                  </button>
                  <button
                    className="kz-btn kz-btn-danger"
                    onClick={async () => {
                      await kzDb.bmLinks.delete(item.id);
                      setBmLinks(await kzDb.bmLinks.reverse().toArray());
                    }}
                  >
                    Xóa
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* All remaining standalone apps (Check BM, Sync BM, Friends, Security, Messages, Scans, Video Downloader) */}
      {!['text-tools', 'lookup-uid', 'emails', 'sheet'].includes(slug) && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="kz-step-card">
            <strong>Tham số đầu vào cho {app?.name || slug}</strong>
            <textarea
              className="kz-textarea"
              rows={9}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Nhập danh sách ID / URL / từ khóa (mỗi dòng 1 mục)..."
            />
            <button className="kz-btn kz-btn-primary" disabled={busy} onClick={handleRunExtensionApp}>
              <i className="ri-play-fill" /> {busy ? 'Đang xử lý...' : `Chạy ${app?.name || slug}`}
            </button>
          </div>
          <div className="kz-step-card">
            <strong>Kết quả thực thi</strong>
            {videoDirectUrl && (
              <a
                href={videoDirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="kz-btn kz-btn-success"
                style={{ alignSelf: 'flex-start', textDecoration: 'none' }}
              >
                <i className="ri-download-2-line" /> Mở / Tải Video trực tiếp
              </a>
            )}
            <textarea className="kz-textarea" rows={9} value={outputText} readOnly placeholder="Kết quả sẽ hiển thị tại đây..." />
          </div>
        </div>
      )}
    </div>
  );
};
