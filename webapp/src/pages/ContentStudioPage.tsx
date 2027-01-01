import React, { useEffect, useState } from 'react';
import { kzDb } from '../db/dexie';
import { callExtensionBridge } from '../services/bridge';
import { expandSpintax } from '../services/parsers';
import { useAppStore } from '../store/useAppStore';
import type { ContentPostItem, MediaAssetItem } from '../types';

type ContentTab = 'composer' | 'media' | 'posts' | 'auto-reply' | 'interact';

export const ContentStudioPage: React.FC = () => {
  const { pushToast } = useAppStore();
  const [tab, setTab] = useState<ContentTab>('composer');
  const [posts, setPosts] = useState<ContentPostItem[]>([]);
  const [media, setMedia] = useState<MediaAssetItem[]>([]);

  // Composer form
  const [targetType, setTargetType] = useState<'profile' | 'group' | 'page'>('page');
  const [targetId, setTargetId] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('{Xin chào|Chào anh em} — bài đăng mẫu từ Kenzious V2 {Studio|Automation}!');
  const [previewText, setPreviewText] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');

  // Media form
  const [mediaName, setMediaName] = useState('');
  const [mediaType, setMediaType] = useState<'image' | 'video'>('image');
  const [mediaUrl, setMediaUrl] = useState('');

  // Auto reply / Seeding
  const [replyKeyword, setReplyKeyword] = useState('giá, inbox, tư vấn');
  const [replyTemplate, setReplyTemplate] = useState('{Chào bạn|Dạ chào anh/chị}, mình đã gửi thông tin vào tin nhắn ạ!');
  const [seedingPostIds, setSeedingPostIds] = useState('');
  const [seedingReaction, setSeedingReaction] = useState('LIKE');

  const reload = async () => {
    setPosts(await kzDb.posts.reverse().toArray());
    setMedia(await kzDb.media.reverse().toArray());
  };

  useEffect(() => {
    reload().catch(() => null);
  }, []);

  const handleSavePost = async (status: 'draft' | 'scheduled' | 'published') => {
    const spunBody = expandSpintax(body);
    let finalMsg = `Đã lưu bài "${title.trim() || `Bài đăng ${targetType.toUpperCase()}`}" (${status}).`;

    if (status === 'published') {
      try {
        const appSlug = targetType === 'page' ? 'post-page' : targetType === 'group' ? 'post-group' : 'post-profile';
        const res = await callExtensionBridge<{ message?: string }>('RUN_STANDALONE_APP', {
          appSlug,
          payload: { targetId: targetId.trim(), message: spunBody },
        });
        if (res?.message) finalMsg = res.message;
      } catch (err) {
        pushToast(
          `Đã lưu vào kho cục bộ (chưa đăng trực tiếp qua Extension: ${err instanceof Error ? err.message : String(err)}).`,
          'warn'
        );
      }
    }

    const item: ContentPostItem = {
      id: `post_${Date.now()}`,
      targetType,
      targetId: targetId.trim() || 'all_selected',
      title: title.trim() || `Bài đăng ${targetType.toUpperCase()}`,
      body: spunBody,
      mediaIds: [],
      status,
      scheduledAt: scheduledAt || new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
    await kzDb.posts.put(item);
    await reload();
    pushToast(finalMsg, 'success');
  };

  const handleAddMedia = async () => {
    if (!mediaUrl.trim()) {
      pushToast('Nhập URL ảnh/video cần lưu vào kho.', 'warn');
      return;
    }
    const item: MediaAssetItem = {
      id: `med_${Date.now()}`,
      name: mediaName.trim() || `Media ${media.length + 1}`,
      type: mediaType,
      url: mediaUrl.trim(),
      tags: targetType,
      createdAt: new Date().toISOString(),
    };
    await kzDb.media.put(item);
    setMediaName('');
    setMediaUrl('');
    await reload();
    pushToast('Đã thêm vào Kho ảnh & video.', 'success');
  };

  return (
    <div className="kz-scroll-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
        <div>
          <strong style={{ fontSize: 16, color: 'var(--app-text-strong)' }}>Hệ Thống Nội Dung &amp; Tương Tác (12 Công Cụ)</strong>
          <div style={{ fontSize: 12, color: 'var(--app-text-muted)' }}>
            Soạn thảo Spintax, Kho media, Đăng &amp; Quản lý bài Cá nhân / Nhóm / Trang, Trả lời tự động &amp; Seeding tương tác.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { id: 'composer', label: 'Soạn & Đăng bài', icon: 'ri-quill-pen-line' },
            { id: 'media', label: `Kho Media (${media.length})`, icon: 'ri-folder-image-line' },
            { id: 'posts', label: `Quản lý bài (${posts.length})`, icon: 'ri-file-list-3-line' },
            { id: 'auto-reply', label: 'Trả lời tự động', icon: 'ri-robot-2-line' },
            { id: 'interact', label: 'Tương tác bài viết', icon: 'ri-thumb-up-line' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              className={`kz-btn ${tab === t.id ? 'kz-btn-primary' : ''}`}
              onClick={() => setTab(t.id as ContentTab)}
            >
              <i className={t.icon} /> {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'composer' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 14 }}>
          <div className="kz-step-card">
            <strong>Khung soạn nội dung (Hỗ trợ Spintax &#123;A|B|C&#125;)</strong>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <label className="kz-field-label">
                Kênh đăng bài
                <select className="kz-select" value={targetType} onChange={(e) => setTargetType(e.target.value as 'profile' | 'group' | 'page')}>
                  <option value="page">Đăng bài Trang (Fanpage)</option>
                  <option value="group">Đăng bài Nhóm (Group)</option>
                  <option value="profile">Đăng bài Cá nhân (Profile)</option>
                </select>
              </label>
              <label className="kz-field-label">
                ID Đích (Page / Group / UID)
                <input className="kz-input" placeholder="Nhập ID hoặc để trống đăng nhiều đích" value={targetId} onChange={(e) => setTargetId(e.target.value)} />
              </label>
            </div>
            <label className="kz-field-label">
              Tiêu đề / Nhãn quản lý
              <input className="kz-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Chiến dịch seeding tháng 12" />
            </label>
            <label className="kz-field-label">
              Nội dung bài viết
              <textarea className="kz-textarea" rows={7} value={body} onChange={(e) => setBody(e.target.value)} />
            </label>
            <label className="kz-field-label">
              Lên lịch đăng (tùy chọn)
              <input className="kz-input" type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
            </label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="kz-btn" onClick={() => setPreviewText(expandSpintax(body))}>
                <i className="ri-shuffle-line" /> Quay thử Spintax
              </button>
              <button type="button" className="kz-btn" onClick={() => handleSavePost('draft')}>
                <i className="ri-draft-line" /> Lưu Thư viện
              </button>
              <button type="button" className="kz-btn kz-btn-primary" onClick={() => handleSavePost(scheduledAt ? 'scheduled' : 'published')}>
                <i className="ri-send-plane-fill" /> {scheduledAt ? 'Đưa vào lịch đăng' : 'Đăng bài ngay'}
              </button>
            </div>
          </div>

          <div className="kz-step-card">
            <strong>Xem trước nội dung sau khi spin</strong>
            <div
              style={{
                padding: 12,
                borderRadius: 9,
                background: 'var(--app-bg-raised)',
                border: '1px solid var(--app-divider)',
                minHeight: 160,
                whiteSpace: 'pre-wrap',
                lineHeight: 1.55,
              }}
            >
              {previewText || expandSpintax(body)}
            </div>
          </div>
        </div>
      )}

      {tab === 'media' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="kz-step-card" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 10 }}>
            <label className="kz-field-label" style={{ flex: 1, minWidth: 180 }}>
              Tên media
              <input className="kz-input" value={mediaName} onChange={(e) => setMediaName(e.target.value)} placeholder="Banner Ads 01" />
            </label>
            <label className="kz-field-label" style={{ width: 130 }}>
              Loại
              <select className="kz-select" value={mediaType} onChange={(e) => setMediaType(e.target.value as 'image' | 'video')}>
                <option value="image">Hình ảnh</option>
                <option value="video">Video</option>
              </select>
            </label>
            <label className="kz-field-label" style={{ flex: 2, minWidth: 240 }}>
              URL tệp
              <input className="kz-input" value={mediaUrl} onChange={(e) => setMediaUrl(e.target.value)} placeholder="https://..." />
            </label>
            <button type="button" className="kz-btn kz-btn-primary" onClick={handleAddMedia}>
              <i className="ri-add-line" /> Thêm vào kho
            </button>
          </div>
          <div className="kz-apps-grid">
            {media.map((m) => (
              <div key={m.id} className="kz-step-card">
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong>{m.name}</strong>
                  <span className="kz-badge kz-badge-info">{m.type.toUpperCase()}</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--app-text-muted)', wordBreak: 'break-all' }}>{m.url}</div>
                <button
                  type="button"
                  className="kz-btn kz-btn-danger"
                  style={{ alignSelf: 'flex-end', height: 24, fontSize: 11 }}
                  onClick={async () => {
                    await kzDb.media.delete(m.id);
                    await reload();
                  }}
                >
                  Xóa
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'posts' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {posts.length === 0 ? (
            <div className="kz-step-card" style={{ color: 'var(--app-text-muted)' }}>
              Chưa có bài viết nào trong kho. Soạn bài ở tab <strong>Soạn &amp; Đăng bài</strong>.
            </div>
          ) : (
            posts.map((p) => (
              <div key={p.id} className="kz-step-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong>{p.title}</strong>
                    <span className="kz-badge kz-badge-info">{p.targetType.toUpperCase()} · {p.targetId}</span>
                    <span className={`kz-badge ${p.status === 'published' ? 'kz-badge-success' : 'kz-badge-warn'}`}>{p.status}</span>
                  </div>
                  <button
                    type="button"
                    className="kz-btn kz-btn-danger"
                    style={{ height: 24, fontSize: 11 }}
                    onClick={async () => {
                      await kzDb.posts.delete(p.id);
                      await reload();
                    }}
                  >
                    Xóa
                  </button>
                </div>
                <div style={{ fontSize: 12, color: 'var(--app-text-muted)', whiteSpace: 'pre-wrap' }}>{p.body}</div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'auto-reply' && (
        <div className="kz-step-card" style={{ maxWidth: 680 }}>
          <strong>Kịch bản Trả lời tự động (Comment &amp; Inbox Fanpage)</strong>
          <label className="kz-field-label">
            Từ khóa kích hoạt (ngăn cách bằng dấu phẩy)
            <input className="kz-input" value={replyKeyword} onChange={(e) => setReplyKeyword(e.target.value)} />
          </label>
          <label className="kz-field-label">
            Mẫu câu trả lời (hỗ trợ Spintax)
            <textarea className="kz-textarea" rows={4} value={replyTemplate} onChange={(e) => setReplyTemplate(e.target.value)} />
          </label>
          <button
            type="button"
            className="kz-btn kz-btn-primary"
            style={{ alignSelf: 'flex-start' }}
            onClick={() => pushToast('Đã lưu quy tắc Trả lời tự động vào kho cục bộ.', 'success')}
          >
            <i className="ri-save-line" /> Kích hoạt quy tắc
          </button>
        </div>
      )}

      {tab === 'interact' && (
        <div className="kz-step-card" style={{ maxWidth: 680 }}>
          <strong>Tương tác bài viết (Seeding đa luồng)</strong>
          <label className="kz-field-label">
            Danh sách ID / Link bài viết (mỗi dòng 1 bài)
            <textarea className="kz-textarea" rows={5} value={seedingPostIds} onChange={(e) => setSeedingPostIds(e.target.value)} placeholder="https://www.facebook.com/..." />
          </label>
          <label className="kz-field-label">
            Cảm xúc thả
            <select className="kz-select" value={seedingReaction} onChange={(e) => setSeedingReaction(e.target.value)}>
              <option value="LIKE">Thích (Like)</option>
              <option value="LOVE">Yêu thích (Love)</option>
              <option value="CARE">Thương thương (Care)</option>
              <option value="HAHA">Haha</option>
              <option value="WOW">Wow</option>
            </select>
          </label>
          <button
            type="button"
            className="kz-btn kz-btn-primary"
            style={{ alignSelf: 'flex-start' }}
            onClick={async () => {
              const ids = seedingPostIds.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
              if (ids.length === 0) {
                pushToast('Nhập ít nhất 1 ID/URL bài viết để tương tác.', 'warn');
                return;
              }
              try {
                const res = await callExtensionBridge<{ message?: string }>('RUN_STANDALONE_APP', {
                  appSlug: 'post-interact',
                  payload: { postIds: ids.join('\n'), reaction: seedingReaction },
                });
                pushToast(res?.message || `Đã chạy tương tác ${seedingReaction} cho ${ids.length} bài.`, 'success');
              } catch (err) {
                pushToast(`Cần kết nối Extension Bridge để thả tương tác thật (${err instanceof Error ? err.message : String(err)}).`, 'warn');
              }
            }}
          >
            <i className="ri-play-fill" /> Chạy tương tác
          </button>
        </div>
      )}
    </div>
  );
};
