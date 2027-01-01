import React, { useEffect, useMemo, useState } from 'react';
import { CORE_MODULES, STANDALONE_APPS } from '../catalog/apps';
import { ALL_UTILITIES } from '../catalog/utilities';
import { kzDb, seedDemoWorkspaceData } from '../db/dexie';
import { useAppStore } from '../store/useAppStore';

export const HomeOverviewPage: React.FC = () => {
  const { setRoute, pushToast } = useAppStore();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [counts, setCounts] = useState({ clones: 0, ads: 0, bms: 0, pixels: 0, pages: 0, groups: 0 });

  const refreshCounts = async () => {
    const [clones, ads, bms, pixels, pages, groups] = await Promise.all([
      kzDb.clones.count(),
      kzDb.ads.count(),
      kzDb.bms.count(),
      kzDb.pixels.count(),
      kzDb.pages.count(),
      kzDb.groups.count(),
    ]);
    setCounts({ clones, ads, bms, pixels, pages, groups });
  };

  useEffect(() => {
    refreshCounts().catch(() => null);
  }, []);

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return STANDALONE_APPS.filter((a) => {
      const matchCat = category === 'all' || a.category === category;
      const matchText =
        !q ||
        a.name.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.categoryLabel.toLowerCase().includes(q);
      return matchCat && matchText;
    });
  }, [search, category]);

  const handleSeed = async () => {
    await seedDemoWorkspaceData();
    await refreshCounts();
    pushToast('Đã nạp dữ liệu mẫu cho toàn bộ bảng CLONE/IG, BM, ADS, Camp, Pixel, Page, Group & Runner.', 'success');
  };

  return (
    <div className="kz-scroll-page">
      {/* Hero Banner */}
      <div
        className="kz-step-card"
        style={{
          padding: 18,
          marginBottom: 16,
          background: 'linear-gradient(135deg, rgba(37, 99, 235, 0.16), rgba(124, 58, 237, 0.12))',
          borderColor: 'var(--app-primary-soft-border)',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <strong style={{ fontSize: 18, color: 'var(--app-text-strong)' }}>Kenzious V2 — Trung Tâm Vận Hành Toàn Diện</strong>
            <span className="kz-badge kz-badge-success">MỞ 100% TÍNH NĂNG</span>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--app-text-muted)' }}>
            Đầy đủ <strong>{ALL_UTILITIES.length} tiện ích Pipeline</strong> + <strong>{STANDALONE_APPS.length} ứng dụng chuyên biệt</strong> + Chrome Extension MV3 Bridge + Local Profile Runner (tách biệt 100% khỏi PinkAgc).
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="kz-btn" onClick={handleSeed}>
            <i className="ri-flask-line" /> Nạp dữ liệu mẫu test
          </button>
          <button type="button" className="kz-btn kz-btn-primary" onClick={() => setRoute('clone')}>
            <i className="ri-instagram-line" /> Vào ngay CLONE / IG → TKQC BM
          </button>
        </div>
      </div>

      {/* Live Counter Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
          gap: 8,
          marginBottom: 18,
        }}
      >
        {[
          { label: 'Clone / IG', val: counts.clones, route: 'clone' as const, icon: 'ri-user-settings-line' },
          { label: 'BM', val: counts.bms, route: 'bm' as const, icon: 'ri-building-2-line' },
          { label: 'TKQC (ADS)', val: counts.ads, route: 'ads' as const, icon: 'ri-advertisement-line' },
          { label: 'Pixel', val: counts.pixels, route: 'pixel' as const, icon: 'ri-focus-3-line' },
          { label: 'Fanpage', val: counts.pages, route: 'page' as const, icon: 'ri-flag-2-line' },
          { label: 'Group', val: counts.groups, route: 'group' as const, icon: 'ri-group-line' },
        ].map((st) => (
          <div key={st.label} className="kz-app-card" style={{ padding: 10 }} onClick={() => setRoute(st.route)}>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--app-text-muted)', fontSize: 11.5 }}>
              <span>{st.label}</span>
              <i className={st.icon} />
            </div>
            <strong style={{ fontSize: 20, color: 'var(--app-text-strong)' }}>{st.val}</strong>
          </div>
        ))}
      </div>

      {/* Featured Core Modules */}
      <div style={{ marginBottom: 18 }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10, color: 'var(--app-text-strong)' }}>
          Mô-đun vận hành lõi (Grid + Pipeline kéo-thả)
        </div>
        <div className="kz-apps-grid">
          {CORE_MODULES.filter((m) => m.key !== 'home').map((m) => (
            <div key={m.key} className="kz-app-card" onClick={() => setRoute(m.key)}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 9,
                    background: `${m.accent}22`,
                    color: m.accent,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 18,
                  }}
                >
                  <i className={m.icon} />
                </span>
                {m.utilityCount ? <span className="kz-badge kz-badge-info">{m.utilityCount} tiện ích</span> : null}
              </div>
              <strong style={{ fontSize: 13.5, color: 'var(--app-text-strong)' }}>{m.label}</strong>
              <div style={{ fontSize: 11.5, color: 'var(--app-text-muted)', lineHeight: 1.45 }}>{m.shortDesc}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Standalone Apps Catalog with Search & Category Filter */}
      <div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 10,
          }}
        >
          <strong style={{ fontSize: 13, color: 'var(--app-text-strong)' }}>
            Ứng dụng độc lập &amp; Tiện ích phụ trợ ({filteredApps.length})
          </strong>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {[
              { key: 'all', label: 'Tất cả' },
              { key: 'clone', label: 'Profile' },
              { key: 'bm', label: 'BM' },
              { key: 'page', label: 'Fanpage' },
              { key: 'group', label: 'Group' },
              { key: 'content', label: 'Nội dung' },
              { key: 'utility', label: 'Phụ trợ' },
            ].map((chip) => (
              <button
                key={chip.key}
                type="button"
                className={`kz-btn ${category === chip.key ? 'kz-btn-primary' : ''}`}
                style={{ height: 26, fontSize: 11.5, padding: '0 9px' }}
                onClick={() => setCategory(chip.key)}
              >
                {chip.label}
              </button>
            ))}
            <input
              className="kz-input"
              style={{ width: 210, height: 26 }}
              placeholder="Tìm ứng dụng..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="kz-apps-grid">
          {filteredApps.map((app) => (
            <div key={app.slug} className="kz-app-card" onClick={() => setRoute(app.route)}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="kz-util-icon" style={{ width: 32, height: 32 }}>
                  <i className={app.icon} />
                </span>
                <span className="kz-badge kz-badge-info">{app.categoryLabel}</span>
              </div>
              <strong style={{ fontSize: 13, color: 'var(--app-text-strong)' }}>{app.name}</strong>
              <div style={{ fontSize: 11.5, color: 'var(--app-text-muted)', lineHeight: 1.45 }}>{app.description}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
