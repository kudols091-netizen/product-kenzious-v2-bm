import React, { useMemo, useRef, useState } from 'react';
import { AllCommunityModule, ModuleRegistry, type ColDef, type GridApi, type CellContextMenuEvent } from 'ag-grid-community';
import { AgGridReact } from 'ag-grid-react';
import { MODULE_GRID_SPECS } from '../catalog/columns';
import { bridgeOpenTab } from '../services/bridge';
import { copyRowsForGoogleSheets, downloadCsvFile } from '../services/exporters';
import { useAppStore } from '../store/useAppStore';
import type { GridModuleKey } from '../types';

ModuleRegistry.registerModules([AllCommunityModule]);

const SENSITIVE_FIELDS = new Set(['password', 'twoFa', 'cookie', 'proxy', 'emailPass', 'paymentMethod']);

interface DataGridPanelProps {
  module: GridModuleKey;
  rows: Record<string, unknown>[];
  loading: boolean;
  onSelectionChange: (selected: Record<string, unknown>[]) => void;
  onLoadFromExtension: (loadMode: string, selectedFields: string[]) => void;
  onOpenImport?: () => void;
  onSeedSample?: () => void;
  onDeleteRows?: (ids: string[]) => void;
  onQuickCheck?: (action: 'check_cookie' | 'check_live' | 'login_cookie', row: Record<string, unknown>) => void;
}

export const DataGridPanel: React.FC<DataGridPanelProps> = ({
  module,
  rows,
  loading,
  onSelectionChange,
  onLoadFromExtension,
  onOpenImport,
  onSeedSample,
  onDeleteRows,
  onQuickCheck,
}) => {
  const spec = MODULE_GRID_SPECS[module];
  const { privacyBlur, pushToast } = useAppStore();
  const gridApiRef = useRef<GridApi | null>(null);

  const [loadMode, setLoadMode] = useState(spec.loadModes[0]?.value || 'all');
  const [quickFilter, setQuickFilter] = useState('');
  const [enabledFields, setEnabledFields] = useState<string[]>(
    spec.optionalFieldGroups.slice(0, 3).map((g) => g.key)
  );
  const [hiddenCols, setHiddenCols] = useState<string[]>([]);
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const [selectedCount, setSelectedCount] = useState(0);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    row: Record<string, unknown>;
  } | null>(null);

  const colDefs = useMemo<ColDef[]>(() => {
    const statusRenderer = (params: { value?: unknown }) => {
      const val = String(params.value ?? '');
      if (!val) return '';
      const upper = val.toUpperCase();
      let cls = 'kz-badge kz-badge-info';
      if (/LIVE|ACTIVE|2_NUT|JOINED|VERIFIED/.test(upper)) cls = 'kz-badge kz-badge-success';
      else if (/DIE|ERROR|DISABLED|CHECKPOINT|UNPUBLISHED/.test(upper)) cls = 'kz-badge kz-badge-danger';
      else if (/HOLD|PENDING|1_NUT|NEED|WARN/.test(upper)) cls = 'kz-badge kz-badge-warn';
      return <span className={cls}>{val}</span>;
    };

    return spec.columns
      .filter((c) => !hiddenCols.includes(String(c.field)))
      .map((col) => {
        const field = String(col.field || '');
        const isSensitive = SENSITIVE_FIELDS.has(field);
        const isStatus = field === 'status' || field === 'igAdsState';
        return {
          ...col,
          sortable: true,
          filter: true,
          resizable: true,
          cellRenderer: isStatus
            ? statusRenderer
            : isSensitive
            ? (p: { value?: unknown }) => (
                <span className={privacyBlur ? 'kz-sensitive-blurred' : ''}>
                  {String(p.value ?? '')}
                </span>
              )
            : undefined,
        };
      });
  }, [spec.columns, hiddenCols, privacyBlur]);

  const defaultColDef = useMemo<ColDef>(
    () => ({
      sortable: true,
      filter: true,
      resizable: true,
    }),
    []
  );

  const handleContextMenu = (e: CellContextMenuEvent) => {
    const mouseEvent = e.event as MouseEvent | undefined;
    if (!mouseEvent || !e.data) return;
    mouseEvent.preventDefault();
    setContextMenu({
      x: Math.min(mouseEvent.clientX, window.innerWidth - 245),
      y: Math.min(mouseEvent.clientY, window.innerHeight - 310),
      row: e.data as Record<string, unknown>,
    });
  };

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      pushToast(`Đã copy ${label}`, 'success');
    } catch {
      pushToast('Không thể truy cập clipboard trình duyệt.', 'warn');
    }
    setContextMenu(null);
  };

  const getActiveRowsForExport = () => {
    const selected = gridApiRef.current?.getSelectedRows() || [];
    return selected.length > 0 ? selected : rows;
  };

  const handleExportCsv = () => {
    const target = getActiveRowsForExport();
    if (target.length === 0) {
      pushToast('Chưa có dữ liệu để xuất CSV/Excel.', 'warn');
      return;
    }
    downloadCsvFile(`kenzious-v2-${module}-${Date.now()}.csv`, target);
    pushToast(`Đã xuất ${target.length} dòng ra CSV (Excel UTF-8).`, 'success');
  };

  const handleCopySheets = async () => {
    const target = getActiveRowsForExport();
    if (target.length === 0) {
      pushToast('Chưa có dữ liệu để copy sang Google Sheets.', 'warn');
      return;
    }
    const count = await copyRowsForGoogleSheets(target);
    pushToast(`Đã copy ${count} dòng (TSV) — dán thẳng vào Google Sheets bằng Ctrl+V.`, 'success');
  };

  const toggleOptionalField = (key: string) => {
    setEnabledFields((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  return (
    <div
      className="kz-workspace-main"
      onClick={() => {
        if (contextMenu) setContextMenu(null);
        if (colMenuOpen) setColMenuOpen(false);
      }}
    >
      {/* Top Header + Loader Bar */}
      <div className="kz-toolbar" style={{ justifyContent: 'space-between' }}>
        <div className="kz-toolbar-group" style={{ flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 13.5, color: 'var(--app-text-strong)', marginRight: 6 }}>{spec.title}</strong>
          <select
            className="kz-select"
            value={loadMode}
            onChange={(e) => setLoadMode(e.target.value)}
            aria-label="Nguồn tải dữ liệu"
          >
            {spec.loadModes.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="kz-btn kz-btn-primary"
            disabled={loading}
            onClick={() => onLoadFromExtension(loadMode, enabledFields)}
          >
            <i className={loading ? 'ri-loader-4-line' : 'ri-download-2-line'} />
            {loading ? 'Đang tải...' : 'Tải dữ liệu'}
          </button>

          {onOpenImport && (
            <button type="button" className="kz-btn kz-btn-success" onClick={onOpenImport}>
              <i className="ri-add-line" /> Nhập Clone / IG
            </button>
          )}

          {onSeedSample && (
            <button type="button" className="kz-btn" onClick={onSeedSample} title="Nạp dữ liệu mẫu để test giao diện & pipeline">
              <i className="ri-flask-line" /> Nạp mẫu test
            </button>
          )}
        </div>

        <div className="kz-toolbar-group" style={{ position: 'relative' }}>
          <input
            className="kz-input"
            style={{ width: 185 }}
            placeholder="Tìm nhanh ID, tên, trạng thái..."
            value={quickFilter}
            onChange={(e) => setQuickFilter(e.target.value)}
          />

          <button
            type="button"
            className="kz-btn"
            onClick={(e) => {
              e.stopPropagation();
              setColMenuOpen((v) => !v);
            }}
          >
            <i className="ri-layout-column-line" /> Cột
          </button>

          <button type="button" className="kz-btn" onClick={handleExportCsv} title="Xuất Excel / CSV">
            <i className="ri-file-excel-2-line" /> CSV
          </button>

          <button type="button" className="kz-btn" onClick={handleCopySheets} title="Copy sang Google Sheets">
            <i className="ri-table-2" /> Sheets
          </button>

          {colMenuOpen && (
            <div
              className="kz-context-menu"
              style={{ position: 'absolute', top: 36, right: 0, width: 220 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ padding: '4px 8px', fontSize: 11, fontWeight: 700, color: 'var(--app-text-muted)' }}>
                Ẩn / Hiện cột
              </div>
              {spec.columns.map((c) => {
                const f = String(c.field);
                const visible = !hiddenCols.includes(f);
                return (
                  <label key={f} className="kz-context-item" style={{ gap: 8 }}>
                    <input
                      type="checkbox"
                      checked={visible}
                      onChange={() =>
                        setHiddenCols((prev) => (prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f]))
                      }
                    />
                    <span>{c.headerName || f}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Sub-bar: Optional Fields & Selection summary */}
      <div
        className="kz-toolbar"
        style={{ padding: '6px 12px', background: 'var(--app-bg-surface)', justifyContent: 'space-between' }}
      >
        <div className="kz-toolbar-group" style={{ flexWrap: 'wrap', gap: 10 }}>
          <span style={{ fontSize: 11, color: 'var(--app-text-muted)', fontWeight: 600 }}>Trường dữ liệu:</span>
          {spec.optionalFieldGroups.map((g) => (
            <label
              key={g.key}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, cursor: 'pointer' }}
            >
              <input
                type="checkbox"
                checked={enabledFields.includes(g.key)}
                onChange={() => toggleOptionalField(g.key)}
              />
              <span>{g.label}</span>
            </label>
          ))}
        </div>
        <div className="kz-toolbar-group" style={{ fontSize: 11.5, color: 'var(--app-text-muted)' }}>
          <span>
            Tổng: <strong style={{ color: 'var(--app-text-strong)' }}>{rows.length}</strong> · Đã chọn:{' '}
            <strong style={{ color: 'var(--app-primary)' }}>{selectedCount}</strong>
          </span>
          {selectedCount > 0 && onDeleteRows && (
            <button
              type="button"
              className="kz-btn kz-btn-danger"
              style={{ height: 24, padding: '0 8px', fontSize: 11 }}
              onClick={() => {
                const ids = (gridApiRef.current?.getSelectedRows() || []).map((r) => String(r.id));
                onDeleteRows(ids);
              }}
            >
              <i className="ri-delete-bin-line" /> Xóa đã chọn
            </button>
          )}
        </div>
      </div>

      {/* AG Grid */}
      <div className="kz-grid-wrap kz-ag-theme">
        <AgGridReact
          rowData={rows}
          columnDefs={colDefs}
          defaultColDef={defaultColDef}
          quickFilterText={quickFilter}
          rowSelection={{ mode: 'multiRow', checkboxes: true, headerCheckbox: true }}
          animateRows={true}
          suppressContextMenu={true}
          preventDefaultOnContextMenu={true}
          onCellContextMenu={handleContextMenu}
          onGridReady={(e) => {
            gridApiRef.current = e.api;
          }}
          onSelectionChanged={() => {
            const sel = (gridApiRef.current?.getSelectedRows() || []) as Record<string, unknown>[];
            setSelectedCount(sel.length);
            onSelectionChange(sel);
          }}
          overlayNoRowsTemplate='<div style="padding:20px;text-align:center;color:var(--app-text-muted)">Chưa có dữ liệu — bấm <strong>Tải dữ liệu</strong> (từ Extension), <strong>Nhập Clone/IG</strong> hoặc <strong>Nạp mẫu test</strong>.</div>'
        />
      </div>

      {/* Right-Click Context Menu — 1:1 EZTOOL */}
      {contextMenu && (
        <div
          className="kz-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="kz-context-item"
            onClick={() => {
              onQuickCheck?.('check_cookie', contextMenu.row);
              setContextMenu(null);
            }}
          >
            <i className="ri-shield-check-line" /> Check Cookie
          </button>
          <button
            className="kz-context-item"
            onClick={() => {
              onQuickCheck?.('check_live', contextMenu.row);
              setContextMenu(null);
            }}
          >
            <i className="ri-pulse-line" /> Check Live
          </button>
          {Boolean(contextMenu.row.cookie) && (
            <button
              className="kz-context-item"
              style={{ color: 'var(--app-primary)', fontWeight: 600 }}
              onClick={() => {
                onQuickCheck?.('login_cookie', contextMenu.row);
                setContextMenu(null);
              }}
            >
              <i className="ri-login-circle-line" /> Đăng nhập bằng Cookie (Mở Tab)
            </button>
          )}
          <div className="kz-context-divider" />
          <button
            className="kz-context-item"
            onClick={() => copyText('ID', String(contextMenu.row.id || contextMenu.row.uid || ''))}
          >
            <i className="ri-file-copy-line" /> Copy nhanh ID
          </button>
          {Boolean(contextMenu.row.cookie) && (
            <button
              className="kz-context-item"
              onClick={() => copyText('Cookie', String(contextMenu.row.cookie))}
            >
              <i className="ri-key-2-line" /> Copy Cookie
            </button>
          )}
          {Boolean(contextMenu.row.selectedUserId) && (
            <button
              className="kz-context-item"
              onClick={() => copyText('selected_user_id', String(contextMenu.row.selectedUserId))}
            >
              <i className="ri-user-star-line" /> Copy selected_user_id
            </button>
          )}
          <button
            className="kz-context-item"
            onClick={() => copyText('JSON dòng', JSON.stringify(contextMenu.row, null, 2))}
          >
            <i className="ri-braces-line" /> Copy toàn bộ dòng (JSON)
          </button>
          <div className="kz-context-divider" />
          {spec.quickTabs.map((qt) => (
            <button
              key={qt.label}
              className="kz-context-item"
              onClick={() => {
                bridgeOpenTab(qt.buildUrl(contextMenu.row));
                setContextMenu(null);
              }}
            >
              <i className={qt.icon} /> {qt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
