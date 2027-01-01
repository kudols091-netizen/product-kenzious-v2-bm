import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getUtilitiesByModule, getUtilityById } from '../catalog/utilities';
import { kzDb } from '../db/dexie';
import {
  createPipelineController,
  executePipelineRun,
  type PipelineController,
  type PipelineRunStats,
} from '../services/pipelineRunner';
import { useAppStore } from '../store/useAppStore';
import type { GridModuleKey, PipelineConfig, PipelineStep, RunLogEntry, SavedPipeline, UtilityDefinition } from '../types';

interface PipelineSidebarProps {
  module: GridModuleKey;
  selectedRows: Record<string, unknown>[];
  allRows: Record<string, unknown>[];
  onRowProgress: (targetId: string, progressText: string, statusPatch?: string) => void;
}

const DEFAULT_CONFIG: PipelineConfig = {
  concurrency: 3,
  delaySec: 3,
  retryCount: 1,
  timeoutSec: 60,
  stopOnError: false,
  executionMode: 'extension',
};

function buildDefaultParams(util: UtilityDefinition): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const f of util.fields) {
    if (f.defaultValue !== undefined) out[f.key] = f.defaultValue;
    else if (f.type === 'checkbox') out[f.key] = false;
    else if (f.type === 'number') out[f.key] = 1;
    else out[f.key] = '';
  }
  return out;
}

export const PipelineSidebar: React.FC<PipelineSidebarProps> = ({
  module,
  selectedRows,
  allRows,
  onRowProgress,
}) => {
  const { extension, pushToast } = useAppStore();
  const utilities = useMemo(() => getUtilitiesByModule(module), [module]);

  const [activeTab, setActiveTab] = useState<'utilities' | 'pipeline' | 'logs'>('utilities');
  const [search, setSearch] = useState('');
  const [steps, setSteps] = useState<PipelineStep[]>([]);
  const [config, setConfig] = useState<PipelineConfig>({
    ...DEFAULT_CONFIG,
    executionMode: extension.extensionInstalled ? 'extension' : 'simulate',
  });
  const [logs, setLogs] = useState<RunLogEntry[]>([]);
  const [presets, setPresets] = useState<SavedPipeline[]>([]);
  const [presetName, setPresetName] = useState('');
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [stats, setStats] = useState<PipelineRunStats>({
    total: 0,
    completed: 0,
    success: 0,
    failed: 0,
    running: false,
    paused: false,
  });

  const controllerRef = useRef<PipelineController | null>(null);

  useEffect(() => {
    setSteps([]);
    setSearch('');
    kzDb.pipelines
      .where('module')
      .equals(module)
      .toArray()
      .then(setPresets)
      .catch(() => setPresets([]));
    kzDb.logs
      .where('module')
      .equals(module)
      .reverse()
      .limit(80)
      .toArray()
      .then(setLogs)
      .catch(() => setLogs([]));
  }, [module]);

  const groupedUtilities = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = utilities.filter(
      (u) => !q || u.name.toLowerCase().includes(q) || u.category.toLowerCase().includes(q) || u.description.toLowerCase().includes(q)
    );
    const map = new Map<string, UtilityDefinition[]>();
    for (const u of filtered) {
      const list = map.get(u.category) || [];
      list.push(u);
      map.set(u.category, list);
    }
    return Array.from(map.entries());
  }, [utilities, search]);

  const addUtilityToPipeline = (util: UtilityDefinition) => {
    const newStep: PipelineStep = {
      instanceId: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      utilityId: util.id,
      enabled: true,
      params: buildDefaultParams(util),
    };
    setSteps((prev) => [...prev, newStep]);
    setActiveTab('pipeline');
  };

  const updateStepParam = (instanceId: string, key: string, value: string | number | boolean) => {
    setSteps((prev) =>
      prev.map((s) => (s.instanceId === instanceId ? { ...s, params: { ...s.params, [key]: value } } : s))
    );
  };

  const removeStep = (instanceId: string) => {
    setSteps((prev) => prev.filter((s) => s.instanceId !== instanceId));
  };

  const reorderStep = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    setSteps((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
  };

  const handleSavePreset = async () => {
    if (steps.length === 0) {
      pushToast('Thêm ít nhất 1 tiện ích trước khi lưu Preset.', 'warn');
      return;
    }
    const name = presetName.trim() || `Preset ${module.toUpperCase()} #${presets.length + 1}`;
    const item: SavedPipeline = {
      id: `pl_${Date.now()}`,
      module,
      name,
      config,
      steps,
      updatedAt: new Date().toISOString(),
    };
    await kzDb.pipelines.put(item);
    setPresets((prev) => [item, ...prev]);
    setPresetName('');
    pushToast(`Đã lưu Preset "${name}"`, 'success');
  };

  const handleStartPipeline = async () => {
    const targets = selectedRows.length > 0 ? selectedRows : allRows;
    if (targets.length === 0) {
      pushToast('Chưa có dòng dữ liệu nào được chọn trong bảng.', 'warn');
      return;
    }
    if (steps.filter((s) => s.enabled).length === 0) {
      pushToast('Hãy thêm ít nhất 1 tiện ích vào Pipeline trước khi chạy.', 'warn');
      return;
    }

    const ctrl = createPipelineController();
    controllerRef.current = ctrl;
    setActiveTab('logs');

    const finalStats = await executePipelineRun({
      module,
      targets,
      steps,
      config,
      controller: ctrl,
      callbacks: {
        onRowProgress,
        onLog: (entry) => {
          setLogs((prev) => [entry, ...prev.slice(0, 149)]);
          kzDb.logs.add(entry).catch(() => null);
        },
        onStats: setStats,
      },
    });

    pushToast(
      `Pipeline hoàn tất: ${finalStats.success} thành công / ${finalStats.failed} lỗi (${finalStats.completed}/${finalStats.total}).`,
      finalStats.failed > 0 ? 'warn' : 'success'
    );
  };

  return (
    <aside className="kz-pipeline-sidebar">
      {/* Top 3 Tabs */}
      <div className="kz-pipeline-tabs">
        <button
          type="button"
          className={`kz-pipeline-tab ${activeTab === 'utilities' ? 'active' : ''}`}
          onClick={() => setActiveTab('utilities')}
        >
          <i className="ri-apps-2-line" /> Tiện ích ({utilities.length})
        </button>
        <button
          type="button"
          className={`kz-pipeline-tab ${activeTab === 'pipeline' ? 'active' : ''}`}
          onClick={() => setActiveTab('pipeline')}
        >
          <i className="ri-flow-chart" /> Pipeline ({steps.length})
        </button>
        <button
          type="button"
          className={`kz-pipeline-tab ${activeTab === 'logs' ? 'active' : ''}`}
          onClick={() => setActiveTab('logs')}
        >
          <i className="ri-terminal-box-line" /> Nhật ký ({logs.length})
        </button>
      </div>

      {/* Body */}
      <div className="kz-pipeline-body">
        {activeTab === 'utilities' && (
          <>
            <input
              className="kz-input"
              placeholder={`Tìm trong ${utilities.length} tiện ích ${module.toUpperCase()}...`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {groupedUtilities.map(([category, items]) => (
              <div key={category} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: 'var(--app-text-muted)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    marginTop: 4,
                  }}
                >
                  {category} ({items.length})
                </div>
                {items.map((u) => (
                  <div
                    key={u.id}
                    className="kz-util-card"
                    onClick={() => addUtilityToPipeline(u)}
                    title={u.description}
                  >
                    <span className="kz-util-icon">
                      <i className={u.icon} />
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <strong style={{ fontSize: 12.5, color: 'var(--app-text-strong)' }}>{u.name}</strong>
                        {u.badge && <span className="kz-badge kz-badge-info" style={{ fontSize: 9.5, padding: '1px 5px' }}>{u.badge}</span>}
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          color: 'var(--app-text-muted)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {u.description}
                      </div>
                    </div>
                    <i className="ri-add-circle-line" style={{ color: 'var(--app-primary)', fontSize: 16 }} />
                  </div>
                ))}
              </div>
            ))}
          </>
        )}

        {activeTab === 'pipeline' && (
          <>
            {/* Saved Presets */}
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="kz-input"
                style={{ flex: 1 }}
                placeholder="Tên preset để lưu..."
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
              />
              <button type="button" className="kz-btn" onClick={handleSavePreset} title="Lưu Pipeline Preset">
                <i className="ri-save-3-line" /> Lưu
              </button>
            </div>
            {presets.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="kz-badge kz-badge-info"
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      setSteps(p.steps);
                      setConfig(p.config);
                      pushToast(`Đã nạp Preset "${p.name}"`, 'info');
                    }}
                  >
                    <i className="ri-folder-open-line" /> {p.name}
                  </button>
                ))}
              </div>
            )}

            {steps.length === 0 ? (
              <div className="kz-step-card" style={{ textAlign: 'center', color: 'var(--app-text-muted)', padding: 20 }}>
                Chưa có tiện ích nào trong Pipeline. Chọn tiện ích ở tab <strong>Tiện ích</strong> để thêm vào chuỗi kéo-thả.
              </div>
            ) : (
              steps.map((step, idx) => {
                const def = getUtilityById(step.utilityId);
                if (!def) return null;
                return (
                  <div
                    key={step.instanceId}
                    className={`kz-step-card ${dragIdx === idx ? 'dragging' : ''}`}
                    draggable
                    onDragStart={() => setDragIdx(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIdx !== null) reorderStep(dragIdx, idx);
                      setDragIdx(null);
                    }}
                    onDragEnd={() => setDragIdx(null)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <i className="ri-draggable" style={{ cursor: 'grab', color: 'var(--app-text-muted)' }} />
                        <span className="kz-badge kz-badge-info">#{idx + 1}</span>
                        <strong style={{ fontSize: 12.5 }}>{def.name}</strong>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <input
                          type="checkbox"
                          checked={step.enabled}
                          title="Bật / Tắt bước này"
                          onChange={(e) =>
                            setSteps((prev) =>
                              prev.map((s) => (s.instanceId === step.instanceId ? { ...s, enabled: e.target.checked } : s))
                            )
                          }
                        />
                        <button
                          type="button"
                          className="kz-icon-btn"
                          style={{ width: 24, height: 24 }}
                          onClick={() => removeStep(step.instanceId)}
                        >
                          <i className="ri-close-line" />
                        </button>
                      </div>
                    </div>

                    {def.fields.map((field) => (
                      <label key={field.key} className="kz-field-label">
                        {field.type !== 'checkbox' && <span>{field.label}</span>}
                        {field.type === 'text' && (
                          <input
                            className="kz-input"
                            placeholder={field.placeholder}
                            value={String(step.params[field.key] ?? '')}
                            onChange={(e) => updateStepParam(step.instanceId, field.key, e.target.value)}
                          />
                        )}
                        {field.type === 'number' && (
                          <input
                            className="kz-input"
                            type="number"
                            value={Number(step.params[field.key] ?? 0)}
                            onChange={(e) => updateStepParam(step.instanceId, field.key, Number(e.target.value))}
                          />
                        )}
                        {field.type === 'select' && (
                          <select
                            className="kz-select"
                            value={String(step.params[field.key] ?? '')}
                            onChange={(e) => updateStepParam(step.instanceId, field.key, e.target.value)}
                          >
                            {(field.options || []).map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        )}
                        {field.type === 'textarea' && (
                          <textarea
                            className="kz-textarea"
                            rows={3}
                            placeholder={field.placeholder}
                            value={String(step.params[field.key] ?? '')}
                            onChange={(e) => updateStepParam(step.instanceId, field.key, e.target.value)}
                          />
                        )}
                        {field.type === 'checkbox' && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--app-text)' }}>
                            <input
                              type="checkbox"
                              checked={Boolean(step.params[field.key])}
                              onChange={(e) => updateStepParam(step.instanceId, field.key, e.target.checked)}
                            />
                            {field.label}
                          </span>
                        )}
                        {field.help && <span style={{ fontSize: 10.5, fontWeight: 400 }}>{field.help}</span>}
                      </label>
                    ))}
                  </div>
                );
              })
            )}
          </>
        )}

        {activeTab === 'logs' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 11.5, color: 'var(--app-text-muted)' }}>
                Tiến độ: {stats.completed}/{stats.total} · OK: {stats.success} · Lỗi: {stats.failed}
              </span>
              <button
                type="button"
                className="kz-btn"
                style={{ height: 24, fontSize: 11 }}
                onClick={() => {
                  setLogs([]);
                  kzDb.logs.where('module').equals(module).delete().catch(() => null);
                }}
              >
                Xóa log
              </button>
            </div>
            {logs.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--app-text-muted)', textAlign: 'center', padding: 20 }}>
                Chưa có nhật ký chạy.
              </div>
            ) : (
              logs.map((entry, i) => (
                <div key={`${entry.runId}_${i}`} className="kz-step-card" style={{ padding: 8, gap: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span
                      className={`kz-badge ${
                        entry.status === 'success'
                          ? 'kz-badge-success'
                          : entry.status === 'error'
                          ? 'kz-badge-danger'
                          : 'kz-badge-warn'
                      }`}
                    >
                      {entry.utilityName}
                    </span>
                    <span style={{ fontSize: 10.5, color: 'var(--app-text-muted)' }}>{entry.durationMs}ms</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--app-text)' }}>{entry.message}</div>
                  <div style={{ fontSize: 10.5, color: 'var(--app-text-muted)' }}>
                    Target: {entry.targetId} · {new Date(entry.createdAt).toLocaleTimeString('vi-VN')}
                  </div>
                </div>
              ))
            )}
          </>
        )}
      </div>

      {/* Bottom Runner Controls — Luồng / Delay / Retry / Timeout / Dừng khi lỗi */}
      <div className="kz-pipeline-footer">
        <div className="kz-runner-grid">
          <label className="kz-field-label">
            Luồng (Threads)
            <input
              className="kz-input"
              type="number"
              min={1}
              max={20}
              value={config.concurrency}
              onChange={(e) => setConfig({ ...config, concurrency: Number(e.target.value) || 1 })}
            />
          </label>
          <label className="kz-field-label">
            Delay (giây)
            <input
              className="kz-input"
              type="number"
              min={0}
              max={300}
              value={config.delaySec}
              onChange={(e) => setConfig({ ...config, delaySec: Number(e.target.value) || 0 })}
            />
          </label>
          <label className="kz-field-label">
            Retry khi lỗi
            <input
              className="kz-input"
              type="number"
              min={0}
              max={5}
              value={config.retryCount}
              onChange={(e) => setConfig({ ...config, retryCount: Number(e.target.value) || 0 })}
            />
          </label>
          <label className="kz-field-label">
            Timeout (giây)
            <input
              className="kz-input"
              type="number"
              min={5}
              max={600}
              value={config.timeoutSec}
              onChange={(e) => setConfig({ ...config, timeoutSec: Number(e.target.value) || 60 })}
            />
          </label>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={config.stopOnError}
              onChange={(e) => setConfig({ ...config, stopOnError: e.target.checked })}
            />
            <span>Dừng khi lỗi</span>
          </label>

          <select
            className="kz-select"
            style={{ height: 26, fontSize: 11 }}
            value={config.executionMode}
            onChange={(e) => setConfig({ ...config, executionMode: e.target.value as 'extension' | 'simulate' })}
          >
            <option value="extension">Chạy thật (Extension)</option>
            <option value="simulate">Mô phỏng (Test an toàn)</option>
          </select>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          {!stats.running ? (
            <button
              type="button"
              className="kz-btn kz-btn-primary"
              style={{ flex: 1, height: 34 }}
              onClick={handleStartPipeline}
            >
              <i className="ri-play-fill" /> Bắt đầu ({selectedRows.length || allRows.length} dòng)
            </button>
          ) : (
            <>
              <button
                type="button"
                className="kz-btn"
                style={{ flex: 1, height: 34 }}
                onClick={() => (stats.paused ? controllerRef.current?.resume() : controllerRef.current?.pause())}
              >
                <i className={stats.paused ? 'ri-play-line' : 'ri-pause-line'} />
                {stats.paused ? 'Tiếp tục' : 'Tạm dừng'}
              </button>
              <button
                type="button"
                className="kz-btn kz-btn-danger"
                style={{ height: 34 }}
                onClick={() => controllerRef.current?.abort()}
              >
                <i className="ri-stop-fill" /> Dừng
              </button>
            </>
          )}
        </div>
      </div>
    </aside>
  );
};
