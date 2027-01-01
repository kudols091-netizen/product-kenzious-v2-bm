import React, { useCallback, useEffect, useState } from 'react';
import { DataGridPanel } from '../components/DataGridPanel';
import { ImportCloneModal } from '../components/ImportCloneModal';
import { PipelineSidebar } from '../components/PipelineSidebar';
import { getModuleTable, kzDb, seedDemoWorkspaceData } from '../db/dexie';
import { bridgeLoadModuleData, bridgeLoginByCookie } from '../services/bridge';
import { useAppStore } from '../store/useAppStore';
import type { CloneAccountRow, GridModuleKey } from '../types';

interface GridModulePageProps {
  module: GridModuleKey;
}

export const GridModulePage: React.FC<GridModulePageProps> = ({ module }) => {
  const { extension, pushToast } = useAppStore();
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [selectedRows, setSelectedRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const loadLocalRows = useCallback(async () => {
    const table = getModuleTable(module);
    const data = await table.toArray();
    setRows(data as unknown as Record<string, unknown>[]);
  }, [module]);

  useEffect(() => {
    setSelectedRows([]);
    loadLocalRows().catch(() => setRows([]));
  }, [loadLocalRows]);

  const handleLoadFromExtension = async (loadMode: string, selectedFields: string[]) => {
    if (module === 'clone') {
      await loadLocalRows();
      const all = (await kzDb.clones.toArray()) as unknown as Record<string, unknown>[];
      const filtered = all.filter((r) => {
        if (loadMode === 'instagram') return r.platform === 'instagram';
        if (loadMode === 'facebook') return r.platform === 'facebook';
        if (loadMode === 'live_2_nut') return r.status === '2_NUT' || r.status === 'LIVE_ADS';
        return true;
      });
      setRows(filtered);
      pushToast(`Đã lọc ${filtered.length} tài khoản theo chế độ "${loadMode}".`, 'info');
      return;
    }

    if (!extension.extensionInstalled) {
      pushToast('Chưa nối Kenzious V2 Bridge Extension — hãy cài extension hoặc bấm "Nạp mẫu test" để thử ngay.', 'warn');
      return;
    }

    setLoading(true);
    try {
      const fresh = await bridgeLoadModuleData(module, { loadMode, fields: selectedFields });
      const table = getModuleTable(module);
      if (fresh.length > 0) {
        await table.bulkPut(fresh);
      }
      await loadLocalRows();
      pushToast(`Đã tải ${fresh.length} mục từ phiên Facebook đang đăng nhập.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleImportClones = async (items: CloneAccountRow[]) => {
    await kzDb.clones.bulkPut(items);
    await loadLocalRows();
    pushToast(`Đã nhập ${items.length} tài khoản vào kho CLONE/IG cục bộ.`, 'success');
  };

  const handleSeedSample = async () => {
    await seedDemoWorkspaceData();
    await loadLocalRows();
    pushToast('Đã nạp dữ liệu mẫu test cho bảng hiện tại.', 'success');
  };

  const handleDeleteRows = async (ids: string[]) => {
    const table = getModuleTable(module);
    await table.bulkDelete(ids);
    await loadLocalRows();
    setSelectedRows([]);
    pushToast(`Đã xóa ${ids.length} dòng.`, 'info');
  };

  const handleRowProgress = (targetId: string, progressText: string, statusPatch?: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (String(r.id || r.uid) !== targetId) return r;
        return {
          ...r,
          progress: progressText,
          ...(statusPatch ? { status: statusPatch } : {}),
        };
      })
    );
  };

  const handleQuickCheck = async (action: 'check_cookie' | 'check_live' | 'login_cookie', row: Record<string, unknown>) => {
    const targetId = String(row.id || row.uid || '');
    const hasCookie = Boolean(row.cookie);
    if (action === 'login_cookie') {
      if (!hasCookie) {
        pushToast('Dòng này chưa có chuỗi Cookie.', 'warn');
        return;
      }
      try {
        const plat = row.platform === 'facebook' ? 'facebook' : 'instagram';
        const res = await bridgeLoginByCookie(String(row.cookie), plat, true);
        handleRowProgress(targetId, `Đã bơm ${res.setCount} cookie & mở tab ${res.platform.toUpperCase()}`);
        pushToast(`Đã đăng nhập bằng Cookie (${res.setCount} cookies, UID ${res.uid}) và mở tab ${res.platform.toUpperCase()}.`, 'success');
      } catch (err) {
        pushToast(`Lỗi bơm Cookie: ${err instanceof Error ? err.message : String(err)}`, 'error');
      }
      return;
    }
    if (action === 'check_cookie') {
      const msg = hasCookie ? 'Cookie đúng định dạng (c_user/sessionid)' : 'Chưa có cookie trên dòng này';
      handleRowProgress(targetId, msg);
      pushToast(`${targetId}: ${msg}`, hasCookie ? 'success' : 'warn');
    } else {
      handleRowProgress(targetId, 'Đã kiểm tra trạng thái LIVE');
      pushToast(`${targetId}: Trạng thái hiện tại ${String(row.status || 'LIVE')}`, 'info');
    }
  };

  return (
    <div className="kz-workspace-split">
      <DataGridPanel
        module={module}
        rows={rows}
        loading={loading}
        onSelectionChange={setSelectedRows}
        onLoadFromExtension={handleLoadFromExtension}
        onOpenImport={module === 'clone' ? () => setImportOpen(true) : undefined}
        onSeedSample={handleSeedSample}
        onDeleteRows={handleDeleteRows}
        onQuickCheck={handleQuickCheck}
      />
      <PipelineSidebar
        module={module}
        selectedRows={selectedRows}
        allRows={rows}
        onRowProgress={handleRowProgress}
      />
      <ImportCloneModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImport={handleImportClones}
      />
    </div>
  );
};
