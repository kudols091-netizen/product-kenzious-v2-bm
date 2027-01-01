import React, { useMemo, useState } from 'react';
import { parseBulkCloneLines } from '../services/parsers';
import type { CloneAccountRow } from '../types';

interface ImportCloneModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (rows: CloneAccountRow[]) => void;
}

const FOLDER_COLORS = ['#3b82f6', '#22c55e', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#ef4444'];

export const ImportCloneModal: React.FC<ImportCloneModalProps> = ({ open, onClose, onImport }) => {
  const [raw, setRaw] = useState('');
  const [platform, setPlatform] = useState<'auto' | 'instagram' | 'facebook'>('auto');
  const [folder, setFolder] = useState('IG 15K Test US');
  const [folderColor, setFolderColor] = useState('#3b82f6');

  const preview = useMemo(
    () => parseBulkCloneLines(raw, { defaultPlatform: platform, folder, folderColor }),
    [raw, platform, folder, folderColor]
  );

  if (!open) return null;

  return (
    <div className="kz-modal-backdrop" onClick={onClose}>
      <div className="kz-modal" onClick={(e) => e.stopPropagation()}>
        <div className="kz-modal-header">
          <span>
            <i className="ri-user-add-line" style={{ marginRight: 6 }} />
            Nhập hàng loạt Tài khoản Facebook / Instagram
          </span>
          <button className="kz-icon-btn" onClick={onClose}>
            <i className="ri-close-line" />
          </button>
        </div>

        <div className="kz-modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label className="kz-field-label">
              Phân loại nền tảng
              <select
                className="kz-select"
                value={platform}
                onChange={(e) => setPlatform(e.target.value as 'auto' | 'instagram' | 'facebook')}
              >
                <option value="auto">Tự nhận diện theo Cookie (ds_user_id = IG, c_user = FB)</option>
                <option value="instagram">Ép toàn bộ là Instagram</option>
                <option value="facebook">Ép toàn bộ là Facebook</option>
              </select>
            </label>
            <label className="kz-field-label">
              Tên thư mục quản lý
              <input className="kz-input" value={folder} onChange={(e) => setFolder(e.target.value)} />
            </label>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 11.5, color: 'var(--app-text-muted)', fontWeight: 600 }}>Màu thư mục:</span>
            {FOLDER_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setFolderColor(c)}
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: '50%',
                  background: c,
                  border: folderColor === c ? '2px solid #fff' : '1px solid transparent',
                  cursor: 'pointer',
                }}
              />
            ))}
          </div>

          <label className="kz-field-label">
            Danh sách tài khoản (hỗ trợ cả 4 cột user|pass|2fa|cookie lẫn 7–8 cột đầy đủ)
            <textarea
              className="kz-textarea"
              rows={8}
              placeholder={`username_ig_01|pass123|JBSWY3DPEHPK3PXP|csrftoken=...;ds_user_id=123456;sessionid=abc...\n100089112233445|passfb|MZXW6YTBOI||||c_user=100089112233445; xs=xyz...`}
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
            />
          </label>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span className="kz-badge kz-badge-info">Nhận diện: {preview.length} tài khoản</span>
            <span className="kz-badge kz-badge-success">
              IG: {preview.filter((x) => x.platform === 'instagram').length}
            </span>
            <span className="kz-badge kz-badge-warn">
              FB: {preview.filter((x) => x.platform === 'facebook').length}
            </span>
          </div>
        </div>

        <div className="kz-modal-footer">
          <button className="kz-btn" onClick={onClose}>
            Hủy
          </button>
          <button
            className="kz-btn kz-btn-primary"
            disabled={preview.length === 0}
            onClick={() => {
              onImport(preview);
              setRaw('');
              onClose();
            }}
          >
            <i className="ri-download-line" /> Nhập {preview.length} tài khoản
          </button>
        </div>
      </div>
    </div>
  );
};
