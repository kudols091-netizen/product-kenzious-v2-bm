import React, { useEffect, useRef, useState } from 'react';
import { AdminUsersPanel } from '../components/AdminUsersPanel';
import { kzDb } from '../db/dexie';
import { kzApi } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import type { RunnerProfileItem } from '../types';

const RUNNER_URL = 'http://127.0.0.1:8789';
const STUDIO_PREFS_KEY = 'kz_v2_studio_prefs';

function loadStudioPrefs(): Record<string, unknown> {
  try {
    const raw = localStorage.getItem(STUDIO_PREFS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

interface PoolSlotStatus {
  slot: number;
  port: number;
  connected: boolean;
  tabCount: number;
  headless: boolean;
  localProxyPort: number | null;
  proxyUpstream: string;
  hasChangeIpUrl?: boolean;
}

interface RunnerHealth {
  ok: boolean;
  version?: string;
  supportsHotUpdate?: boolean;
  chromeFound?: boolean;
  browserEngine?: string;
  cdp?: {
    viaPort: number;
    viaConnected: boolean;
    viaTabCount: number;
    receiverPort?: number;
    receiverConnected?: boolean;
    receiverTabCount?: number;
    igPort: number;
    igConnected: boolean;
    igTabCount: number;
    igHeadless?: boolean;
    poolOnlineCount?: number;
  };
  pool?: PoolSlotStatus[];
  proxyPoolCount?: number;
  proxyForwarder?: { running: boolean; type?: string; upstream?: string; localPort?: number };
  cloudMail?: { configured: boolean; domain: string; mailMode?: 'cloud' | 'mail_tm'; mailPrefix?: string; username?: string };
  runningJobs?: number;
}

interface BmVaultItem {
  id: number;
  bm_id: string;
  bm_name: string;
  creation_limit: string;
  ad_account_id: string;
  source_type: string;
  source_label: string;
  invite_email: string;
  invite_url: string;
  status: 'pending' | 'claimed' | 'expired';
  claimed_by_via: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

interface ScannedBmItem {
  id: string;
  name: string;
  verification_status?: string;
  sharing_eligibility_status?: string;
  created_time?: string;
}

interface JobItemResult {
  index: number;
  username: string;
  uid: string;
  status: 'pending' | 'running' | 'success' | 'warning' | 'error' | 'skipped';
  bmId: string;
  bmName: string;
  creationLimit: string;
  adAccountId: string;
  inviteEmail: string;
  inviteUrl: string;
  lastMessage: string;
  error: string;
}

interface RunnerJob {
  id: string;
  mode: 'reg_bm3_from_ig' | 'spawn_tkqc_into_bm' | 'share_bm_graph_api' | 'claim_bm_vault';
  status: string;
  startedAt: string | null;
  finishedAt: string | null;
  logs: string[];
  items: JobItemResult[];
}

interface SavedProxyPoolConfig {
  proxiesText: string;
  proxyType: 'socks5' | 'http';
  poolConcurrency?: string;
  rotateIntervalSec?: string;
  strictOneIpPerAcc?: boolean;
  updatedAt?: string;
}

interface SlotExitIpInfo {
  slot: number;
  ok: boolean;
  ip?: string;
  countryCode?: string;
  city?: string;
  isp?: string;
  cleanResidential?: boolean;
  error?: string;
}

function parseProxyPreviewLines(raw: string): { hostPort: string; hasChangeIp: boolean }[] {
  return String(raw || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'))
    .map((line) => {
      const pipeIdx = line.indexOf('|');
      const left = pipeIdx > 0 ? line.slice(0, pipeIdx).trim() : line;
      const right = pipeIdx > 0 ? line.slice(pipeIdx + 1).trim() : '';
      const hostPort = left.split(':').slice(0, 2).join(':');
      return { hostPort, hasChangeIp: /^https?:\/\//i.test(right) };
    })
    .filter((x) => Boolean(x.hostPort));
}

export const RunnerHubPage: React.FC = () => {
  const { pushToast, privacyBlur, csrfToken, authMode, userRole, username, mailMode, mailDomain } = useAppStore();
  const [activeTab, setActiveTab] = useState<'ig-studio' | 'bm-vault' | 'profiles' | 'admin-users'>('ig-studio');
  const [profiles, setProfiles] = useState<RunnerProfileItem[]>([]);
  const [health, setHealth] = useState<RunnerHealth | null>(null);

  // IG & BM Auto Studio states (non-sensitive prefs restored from localStorage; secrets NEVER stored)
  const initPrefs = loadStudioPrefs();
  const [studioMode, setStudioMode] = useState<'reg_bm3_from_ig' | 'spawn_tkqc_into_bm' | 'share_bm_graph_api'>('reg_bm3_from_ig');
  const [viaPort, setViaPort] = useState(String(initPrefs.viaPort || '9222'));
  const [receiverPort, setReceiverPort] = useState(String(initPrefs.receiverPort || '9223'));
  const [igPort, setIgPort] = useState(String(initPrefs.igPort || '9224'));
  const [poolConcurrency, setPoolConcurrency] = useState(String(initPrefs.poolConcurrency || '3'));
  const [proxyStr, setProxyStr] = useState('');
  const [proxyType, setProxyType] = useState<'socks5' | 'http'>(initPrefs.proxyType === 'http' ? 'http' : 'socks5');
  const [rotateIntervalSec, setRotateIntervalSec] = useState(String(initPrefs.rotateIntervalSec ?? '420'));
  const [strictOneIpPerAcc, setStrictOneIpPerAcc] = useState(initPrefs.strictOneIpPerAcc !== false);
  const [busyRotateIp, setBusyRotateIp] = useState(false);
  const [busySaveProxy, setBusySaveProxy] = useState(false);
  const [busyCheckIp, setBusyCheckIp] = useState(false);
  const [proxySyncSource, setProxySyncSource] = useState<'' | 'cloud' | 'local' | 'both'>('');
  const [proxySavedAt, setProxySavedAt] = useState('');
  const [slotExitIps, setSlotExitIps] = useState<Record<number, SlotExitIpInfo>>({});
  const proxyUserEditedRef = useRef(false);
  const cloudProxyLoadedRef = useRef(false);
  const localProxyLoadedRef = useRef(false);
  const [targetBmId, setTargetBmId] = useState('');
  const [viaDisplayName, setViaDisplayName] = useState(String(initPrefs.viaDisplayName || 'Kenzious Admin'));
  const [viaPassword, setViaPassword] = useState('');
  const [autoAcceptOnVia, setAutoAcceptOnVia] = useState(Boolean(initPrefs.autoAcceptOnVia));
  const [forceConvertNew, setForceConvertNew] = useState(false);
  const [delaySec, setDelaySec] = useState(String(initPrefs.delaySec || '5'));
  const [accountsText, setAccountsText] = useState('');
  // Mode 3 (Graph API Auto Share BM) states
  const [shareAuthMode, setShareAuthMode] = useState<'direct_api' | 'cdp'>('direct_api');
  const [directAuthRaw, setDirectAuthRaw] = useState('');
  const [directTokenOverride, setDirectTokenOverride] = useState('');
  const [shareRole, setShareRole] = useState<'ADMIN' | 'EMPLOYEE'>('ADMIN');
  const [autoAcceptOnReceiver, setAutoAcceptOnReceiver] = useState(true);
  const [scannedUser, setScannedUser] = useState<{ id: string; name: string } | null>(null);
  const [scannedBms, setScannedBms] = useState<ScannedBmItem[]>([]);
  const [selectedBmIds, setSelectedBmIds] = useState<string[]>([]);
  const [manualBmIdsText, setManualBmIdsText] = useState('');
  const [busyScanBms, setBusyScanBms] = useState(false);

  // BM3 Vault (Phase B distributor) states
  const [vaultItems, setVaultItems] = useState<BmVaultItem[]>([]);
  const [vaultStats, setVaultStats] = useState({ total: 0, pending: 0, claimed: 0, bm3_pending: 0 });
  const [vaultStatusFilter, setVaultStatusFilter] = useState<'pending' | 'claimed' | ''>('pending');
  const [vaultLimitFilter, setVaultLimitFilter] = useState<'' | 'bm3' | 'bm1'>('');
  const [selectedVaultIds, setSelectedVaultIds] = useState<number[]>([]);
  const [vaultClaimPort, setVaultClaimPort] = useState(String(initPrefs.viaPort || '9222'));
  const [busyVault, setBusyVault] = useState(false);

  // Headless toggle for Chrome IG pool launcher
  const [igHeadlessMode, setIgHeadlessMode] = useState(initPrefs.igHeadlessMode !== false);
  const [busyStopIg, setBusyStopIg] = useState(false);
  const [busyLaunchVia, setBusyLaunchVia] = useState(false);
  const [busyPair, setBusyPair] = useState(false);
  const [busyHotUpdate, setBusyHotUpdate] = useState(false);
  const [latestWorkerMeta, setLatestWorkerMeta] = useState<{ version: string; notes?: string } | null>(null);
  const autoPairTriedRef = useRef(false);

  const [activeJob, setActiveJob] = useState<RunnerJob | null>(null);
  const [busyLaunch, setBusyLaunch] = useState(false);
  const [busyStart, setBusyStart] = useState(false);

  // Isolated Profile states
  const [label, setLabel] = useState('');
  const [uid, setUid] = useState('');
  const [platform, setPlatform] = useState<'instagram' | 'facebook'>('instagram');
  const [proxyUrl, setProxyUrl] = useState('');
  const [execMode, setExecMode] = useState<'request' | 'browser'>('request');

  const runnerOnline = Boolean(health?.ok);

  useEffect(() => {
    try {
      localStorage.setItem(
        STUDIO_PREFS_KEY,
        JSON.stringify({
          viaPort,
          receiverPort,
          igPort,
          poolConcurrency,
          proxyType,
          rotateIntervalSec,
          strictOneIpPerAcc,
          viaDisplayName,
          delaySec,
          igHeadlessMode,
          autoAcceptOnVia,
        })
      );
    } catch {
      // ignore storage quota
    }
  }, [viaPort, receiverPort, igPort, poolConcurrency, proxyType, rotateIntervalSec, strictOneIpPerAcc, viaDisplayName, delaySec, igHeadlessMode, autoAcceptOnVia]);

  const reloadProfiles = async () => {
    setProfiles(await kzDb.runnerProfiles.toArray());
  };

  const reloadVault = async (st = vaultStatusFilter, lim = vaultLimitFilter) => {
    setBusyVault(true);
    try {
      const data = await kzApi.listBmVault(st, lim, 250);
      setVaultItems(data.items || []);
      setVaultStats(data.stats || { total: 0, pending: 0, claimed: 0, bm3_pending: 0 });
    } catch {
      // ignore if user not logged into VPS yet
    } finally {
      setBusyVault(false);
    }
  };

  useEffect(() => {
    reloadVault(vaultStatusFilter, vaultLimitFilter).catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaultStatusFilter, vaultLimitFilter]);

  useEffect(() => {
    if (activeJob && ['completed', 'stopped'].includes(activeJob.status)) {
      reloadVault(vaultStatusFilter, vaultLimitFilter).catch(() => null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJob?.status]);

  const checkRunner = async () => {
    try {
      const res = await fetch(
        `${RUNNER_URL}/health?viaPort=${encodeURIComponent(viaPort)}&receiverPort=${encodeURIComponent(receiverPort)}&igPort=${encodeURIComponent(igPort)}`
      );
      if (!res.ok) throw new Error('offline');
      const data = (await res.json()) as RunnerHealth;
      setHealth(data);
    } catch {
      setHealth(null);
    }
  };

  useEffect(() => {
    reloadProfiles().catch(() => null);
    checkRunner();
    fetch(`/downloads/worker-hotfix.json?t=${Date.now()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => {
        if (m && typeof m.version === 'string' && m.version.trim()) {
          setLatestWorkerMeta({ version: m.version.trim(), notes: String(m.notes || '') });
        }
      })
      .catch(() => null);
    const timer = window.setInterval(checkRunner, 5000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viaPort, receiverPort, igPort]);

  const setupDownloadHref = `/downloads/Kenzious-Worker-Setup.exe?v=${encodeURIComponent(latestWorkerMeta?.version || '2.8.2')}`;
  const setupDownloadName = `Kenzious-Worker-Setup-v${latestWorkerMeta?.version || '2.8.2'}.exe`;

  const workerHasUpdate = Boolean(
    runnerOnline && latestWorkerMeta?.version && health?.version && health.version !== latestWorkerMeta.version
  );

  const handleHotUpdateWorker = async () => {
    if (!runnerOnline) return;
    setBusyHotUpdate(true);
    try {
      const res = await fetch(`${RUNNER_URL}/self-update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Cập nhật nhanh Worker thất bại.');
      pushToast(`Đang nạp bản vá v${data.newVersion} (${(data.updatedFiles || []).length} tệp) — tự khởi động lại trong 2 giây...`, 'info');
      window.setTimeout(() => {
        checkRunner().then(() => {
          pushToast(`Worker đã lên v${data.newVersion} thành công!`, 'success');
        });
      }, 2600);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyHotUpdate(false);
    }
  };

  const handleAutoPairCloudMail = async (silent = false) => {
    if (!runnerOnline) return;
    setBusyPair(true);
    try {
      const cfg = await kzApi.getRunnerPairConfig();
      if (!cfg?.runnerApiKey) throw new Error('Không lấy được cấu hình ghép nối từ server.');
      const res = await fetch(`${RUNNER_URL}/config/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiBase: cfg.apiBase,
          runnerApiKey: cfg.runnerApiKey,
          mailDomain: cfg.mailDomain,
          mailMode: cfg.mailMode,
          mailPrefix: cfg.mailPrefix,
          username: cfg.username,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Ghép nối Worker cục bộ thất bại.');
      await checkRunner();
      pushToast(
        cfg.mailMode === 'mail_tm'
          ? `Đã ghép nối Worker (${cfg.username}) ở chế độ Mail.tm + Kho BM3 riêng!`
          : `Đã ghép nối Worker (${cfg.username}) — Cloud Mail ${cfg.mailPrefix}*@${cfg.mailDomain} & Kho BM3 riêng!`,
        'success'
      );
    } catch (err) {
      if (!silent) {
        pushToast(err instanceof Error ? err.message : String(err), 'error');
      }
    } finally {
      setBusyPair(false);
    }
  };

  // Zero-Config Auto-Pair: auto-pairs on first connect OR whenever logged-in user/mailMode/mailDomain changes!
  useEffect(() => {
    if (!runnerOnline) {
      autoPairTriedRef.current = false;
      localProxyLoadedRef.current = false;
      return;
    }
    const workerUser = health?.cloudMail?.username || '';
    const workerMode = health?.cloudMail?.mailMode || 'cloud';
    const workerDomain = health?.cloudMail?.domain || '';
    const needsPair =
      health?.cloudMail?.configured === false ||
      (authMode === 'vps' &&
        Boolean(username) &&
        (workerUser !== username || workerMode !== mailMode || (mailMode === 'cloud' && workerDomain !== mailDomain)));
    if (needsPair && !autoPairTriedRef.current) {
      autoPairTriedRef.current = true;
      handleAutoPairCloudMail(true).catch(() => null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runnerOnline, health?.cloudMail?.configured, health?.cloudMail?.username, health?.cloudMail?.mailMode, health?.cloudMail?.domain, authMode, username, mailMode, mailDomain]);

  // Reset per-user caches when switching logged-in account
  useEffect(() => {
    autoPairTriedRef.current = false;
    cloudProxyLoadedRef.current = false;
    proxyUserEditedRef.current = false;
    if (authMode === 'vps') {
      reloadVault(vaultStatusFilter, vaultLimitFilter).catch(() => null);
    }
    if (userRole !== 'owner' && activeTab === 'admin-users') {
      setActiveTab('ig-studio');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username, userRole, authMode]);

  // Auto-hydrate saved Proxy Pool + IP Keys from authenticated VPS Cloud Sync (and mirror to Local Worker)
  useEffect(() => {
    if (cloudProxyLoadedRef.current) return;
    let cancelled = false;
    kzApi
      .getSyncBucket<SavedProxyPoolConfig>('proxy_pool')
      .then((res) => {
        if (cancelled) return;
        const d = res?.data;
        if (d && typeof d.proxiesText === 'string' && d.proxiesText.trim()) {
          cloudProxyLoadedRef.current = true;
          if (!proxyUserEditedRef.current) {
            setProxyStr(d.proxiesText);
            if (d.proxyType === 'http' || d.proxyType === 'socks5') setProxyType(d.proxyType);
            if (d.poolConcurrency) setPoolConcurrency(String(d.poolConcurrency));
            if (d.rotateIntervalSec !== undefined) setRotateIntervalSec(String(d.rotateIntervalSec));
            if (typeof d.strictOneIpPerAcc === 'boolean') setStrictOneIpPerAcc(d.strictOneIpPerAcc);
          }
          setProxySavedAt(String(d.updatedAt || ''));
          setProxySyncSource((prev) => (prev === 'local' ? 'both' : 'cloud'));
          // Mirror Cloud saved proxies to Local Worker if Worker is already online
          fetch(`${RUNNER_URL}/config/proxies`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              proxiesText: d.proxiesText,
              proxyType: d.proxyType || 'http',
              poolConcurrency: d.poolConcurrency || '1',
              rotateIntervalSec: d.rotateIntervalSec ?? '420',
              strictOneIpPerAcc: d.strictOneIpPerAcc !== false,
            }),
          })
            .then((r) => {
              if (r.ok) setProxySyncSource('both');
            })
            .catch(() => null);
        }
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [authMode, csrfToken]);

  // Fallback / bidirectional sync with Local Worker .proxy-pool.json when Worker comes ONLINE
  useEffect(() => {
    if (!runnerOnline || localProxyLoadedRef.current) return;
    localProxyLoadedRef.current = true;
    fetch(`${RUNNER_URL}/config/proxies`)
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        const cfg = res?.config as SavedProxyPoolConfig | undefined;
        if (cfg && typeof cfg.proxiesText === 'string' && cfg.proxiesText.trim()) {
          if (!proxyUserEditedRef.current && !cloudProxyLoadedRef.current) {
            setProxyStr(cfg.proxiesText);
            if (cfg.proxyType === 'http' || cfg.proxyType === 'socks5') setProxyType(cfg.proxyType);
            if (cfg.poolConcurrency) setPoolConcurrency(String(cfg.poolConcurrency));
            if (cfg.rotateIntervalSec !== undefined) setRotateIntervalSec(String(cfg.rotateIntervalSec));
            if (typeof cfg.strictOneIpPerAcc === 'boolean') setStrictOneIpPerAcc(cfg.strictOneIpPerAcc);
            setProxySavedAt(String(cfg.updatedAt || ''));
          }
          setProxySyncSource((prev) => (prev === 'cloud' ? 'both' : 'local'));
        }
      })
      .catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runnerOnline]);

  const persistProxyConfig = async ({ silent = false, applyNow = false } = {}) => {
    const payload: SavedProxyPoolConfig = {
      proxiesText: proxyStr.trim(),
      proxyType,
      poolConcurrency,
      rotateIntervalSec,
      strictOneIpPerAcc,
      updatedAt: new Date().toISOString(),
    };
    if (!silent) setBusySaveProxy(true);
    let savedCloud = false;
    let savedLocal = false;
    let appliedSlots = 0;
    try {
      if (csrfToken) {
        try {
          await kzApi.putSyncBucket('proxy_pool', payload, csrfToken);
          savedCloud = true;
        } catch {
          // ignore if VPS session not ready
        }
      }
      if (runnerOnline) {
        try {
          const r = await fetch(`${RUNNER_URL}/config/proxies`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...payload, applyNow }),
          });
          const d = await r.json().catch(() => null);
          if (r.ok && d?.ok) {
            savedLocal = true;
            appliedSlots = Number(d.appliedSlots || 0);
          }
        } catch {
          // ignore local worker error
        }
      }
      if (savedCloud || savedLocal) {
        setProxySavedAt(payload.updatedAt || '');
        setProxySyncSource(savedCloud && savedLocal ? 'both' : savedCloud ? 'cloud' : 'local');
        if (!silent) {
          const where = savedCloud && savedLocal ? 'Cloud + Máy cục bộ' : savedCloud ? 'Cloud tài khoản' : 'Máy cục bộ';
          const hotMsg = appliedSlots > 0 ? ` · Đã nạp nóng vào ${appliedSlots} luồng` : '';
          pushToast(`Đã lưu danh sách Proxy & Link đổi IP (${where}${hotMsg})!`, 'success');
        }
      } else if (!silent) {
        pushToast('Chưa lưu được Proxy — hãy đảm bảo đã đăng nhập VPS hoặc bật Local Worker.', 'warn');
      }
    } finally {
      if (!silent) setBusySaveProxy(false);
    }
  };

  // Poll active job live every 2s while running
  useEffect(() => {
    if (!activeJob || !['queued', 'running'].includes(activeJob.status)) return;
    const t = window.setInterval(async () => {
      try {
        const res = await fetch(`${RUNNER_URL}/jobs/${activeJob.id}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.ok && data.job) {
          setActiveJob(data.job as RunnerJob);
        }
      } catch {
        // ignore transient poll error
      }
    }, 2000);
    return () => window.clearInterval(t);
  }, [activeJob]);

  // Load latest job on mount if runner online
  useEffect(() => {
    if (!runnerOnline || activeJob) return;
    fetch(`${RUNNER_URL}/jobs`)
      .then((r) => r.json())
      .then((d) => {
        if (d.ok && Array.isArray(d.jobs) && d.jobs.length > 0) {
          setActiveJob(d.jobs[0] as RunnerJob);
        }
      })
      .catch(() => null);
  }, [runnerOnline, activeJob]);

  const handleLaunchIgChrome = async () => {
    if (!runnerOnline) {
      pushToast('Hãy chạy file start-kenzious-runner.bat (hoặc node runner/server.mjs) trên máy trước.', 'warn');
      return;
    }
    const conc = Math.max(1, Math.min(5, Number(poolConcurrency || 1)));
    setBusyLaunch(true);
    try {
      const res = await fetch(`${RUNNER_URL}/browser/launch-pool`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseIgPort: Number(igPort || 9224),
          concurrency: conc,
          headless: igHeadlessMode,
          proxiesText: proxyStr.trim(),
          proxyType,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Không khởi chạy được Pool Chrome IG');
      if (proxyStr.trim()) {
        persistProxyConfig({ silent: true }).catch(() => null);
      }
      pushToast(
        `Đã bật Pool ${conc} luồng Chrome IG (${igHeadlessMode ? 'Chạy ẩn --headless=new' : 'Hiện cửa sổ'})${data.proxyPoolCount ? ` + ${data.proxyPoolCount} Proxy xoay` : ''}.`,
        'success'
      );
      await checkRunner();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyLaunch(false);
    }
  };

  const handleStopIgChrome = async () => {
    if (!runnerOnline) return;
    setBusyStopIg(true);
    try {
      const res = await fetch(`${RUNNER_URL}/browser/stop-pool`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseIgPort: Number(igPort || 9224), count: 5 }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Không tắt được Pool Chrome IG');
      pushToast(`Đã tắt toàn bộ Pool Chrome IG (${igPort}..${Number(igPort || 9224) + 4}) & Proxy Forwarder.`, 'info');
      await checkRunner();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyStopIg(false);
    }
  };

  const handleLaunchViaChrome = async (portStr: string) => {
    if (!runnerOnline) {
      pushToast('Local CDP Worker đang OFFLINE. Hãy mở start-kenzious-runner.bat trước.', 'warn');
      return;
    }
    const p = Number(portStr || 9222);
    setBusyLaunchVia(true);
    try {
      const res = await fetch(`${RUNNER_URL}/browser/launch-via`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ viaPort: p }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `Không mở được Chrome Via cổng ${p}`);
      pushToast(
        data.alreadyRunning
          ? `Chrome Via cổng ${p} đang mở sẵn (${data.tabCount || 1} tab).`
          : `Đã mở Chrome Via cổng ${p} (profile riêng via-${p}) — bạn chỉ cần đăng nhập Facebook 1 lần!`,
        'success'
      );
      await checkRunner();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyLaunchVia(false);
    }
  };

  const handleRetryFailedItems = async () => {
    if (!activeJob || !runnerOnline) return;
    const failed = activeJob.items.filter((it) => it.status === 'error');
    if (failed.length === 0) {
      pushToast('Không có mục nào bị LỖI để chạy lại.', 'info');
      return;
    }
    if (activeJob.mode === 'reg_bm3_from_ig' || activeJob.mode === 'spawn_tkqc_into_bm') {
      const failedKeys = new Set(failed.flatMap((f) => [f.username, f.uid].filter(Boolean).map((s) => s.toLowerCase())));
      const matchedLines = accountsText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => {
          if (!l) return false;
          const lower = l.toLowerCase();
          for (const k of failedKeys) {
            if (lower.includes(k)) return true;
          }
          return false;
        });
      if (matchedLines.length === 0) {
        pushToast('Không khớp lại được dòng cookie IG gốc trong ô danh sách. Hãy dán lại các dòng lỗi.', 'warn');
        return;
      }
      setBusyStart(true);
      try {
        const res = await fetch(`${RUNNER_URL}/jobs/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: activeJob.mode,
            accountsText: matchedLines.join('\n'),
            viaPort: Number(viaPort || 9222),
            igPort: Number(igPort || 9224),
            headless: igHeadlessMode,
            proxiesText: proxyStr.trim(),
            proxyType,
            concurrency: activeJob.mode === 'reg_bm3_from_ig' ? Number(poolConcurrency || 1) : 1,
            autoAcceptOnVia: activeJob.mode === 'reg_bm3_from_ig' ? autoAcceptOnVia : true,
            targetBmId: targetBmId.trim(),
            viaDisplayName: viaDisplayName.trim() || 'Kenzious Admin',
            viaPassword: activeJob.mode === 'reg_bm3_from_ig' && autoAcceptOnVia ? viaPassword : '',
            forceConvertNew,
            delaySec: Number(delaySec || 5),
            rotateIntervalSec: Number(rotateIntervalSec || 0),
            strictOneIpPerAcc,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || 'Không chạy lại được các acc lỗi');
        setActiveJob(data.job as RunnerJob);
        pushToast(`Đang chạy lại ${matchedLines.length} acc IG bị lỗi!`, 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : String(err), 'error');
      } finally {
        setBusyStart(false);
      }
      return;
    }

    if (activeJob.mode === 'share_bm_graph_api') {
      const retryBms = failed.map((f) => ({ bmId: f.bmId || f.uid, bmName: f.bmName || f.username })).filter((b) => b.bmId);
      setBusyStart(true);
      try {
        const res = await fetch(`${RUNNER_URL}/jobs/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'share_bm_graph_api',
            sourceAuthMode: shareAuthMode,
            sourceRawLine: shareAuthMode === 'direct_api' ? directAuthRaw.trim() : '',
            sourceToken: shareAuthMode === 'direct_api' ? directTokenOverride.trim() : '',
            bmItems: retryBms,
            sourcePort: Number(viaPort || 9222),
            receiverPort: Number(receiverPort || 9223),
            concurrency: Number(poolConcurrency || 1),
            role: shareRole,
            autoAcceptOnReceiver,
            viaDisplayName: viaDisplayName.trim() || 'Kenzious Admin',
            viaPassword: autoAcceptOnReceiver ? viaPassword : '',
            delaySec: Number(delaySec || 5),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || 'Không chạy lại được các BM lỗi');
        setActiveJob(data.job as RunnerJob);
        pushToast(`Đang chạy lại ${retryBms.length} BM bị lỗi!`, 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : String(err), 'error');
      } finally {
        setBusyStart(false);
      }
    }
  };

  const handleClaimSelectedVault = async () => {
    if (!runnerOnline) {
      pushToast('Local CDP Worker đang OFFLINE. Hãy bật start-kenzious-runner.bat trước.', 'error');
      return;
    }
    const chosen = vaultItems.filter((v) => selectedVaultIds.includes(v.id));
    if (chosen.length === 0) {
      pushToast('Vui lòng tích chọn ít nhất 1 BM trong Kho để nhận vào Via.', 'warn');
      return;
    }
    setBusyStart(true);
    try {
      const res = await fetch(`${RUNNER_URL}/jobs/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'claim_bm_vault',
          vaultItems: chosen,
          receiverPort: Number(vaultClaimPort || 9222),
          viaDisplayName: viaDisplayName.trim() || 'Kenzious Admin',
          viaPassword,
          delaySec: Number(delaySec || 4),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Không khởi chạy được Job nhận BM từ Kho');
      setActiveJob(data.job as RunnerJob);
      setSelectedVaultIds([]);
      setActiveTab('ig-studio');
      pushToast(`Đang tự động nhận ${chosen.length} BM từ Kho sang Chrome Via ${vaultClaimPort}!`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyStart(false);
    }
  };

  const handleVaultRowAction = async (id: number, action: 'claim' | 'pending' | 'delete') => {
    try {
      if (action === 'delete') {
        await kzApi.updateBmVaultStatus(id, { action: 'delete' }, csrfToken);
        pushToast(`Đã xóa bản ghi #${id} khỏi Kho BM3.`, 'info');
      } else {
        await kzApi.updateBmVaultStatus(
          id,
          { status: action === 'claim' ? 'claimed' : 'pending', claimed_by_via: action === 'claim' ? 'manual' : '' },
          csrfToken
        );
        pushToast(`Đã cập nhật trạng thái bản ghi #${id}.`, 'success');
      }
      await reloadVault();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleScanBms = async () => {
    if (!runnerOnline) {
      pushToast('Local CDP Worker đang OFFLINE. Hãy bật start-kenzious-runner.bat trước.', 'error');
      return;
    }
    if (shareAuthMode === 'direct_api' && !directAuthRaw.trim() && !directTokenOverride.trim()) {
      pushToast('Vui lòng dán chuỗi Via (chứa Cookie + Token EAAG) hoặc nhập Token EAAG để quét thuần API.', 'warn');
      return;
    }
    setBusyScanBms(true);
    try {
      const res =
        shareAuthMode === 'direct_api'
          ? await fetch(`${RUNNER_URL}/cdp/bms-direct`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                rawLine: directAuthRaw.trim(),
                token: directTokenOverride.trim(),
              }),
            })
          : await fetch(`${RUNNER_URL}/cdp/bms?port=${encodeURIComponent(viaPort || '9222')}`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Không quét được danh sách BM');
      const bms = Array.isArray(data.businesses) ? (data.businesses as ScannedBmItem[]) : [];
      setScannedUser(data.user || null);
      setScannedBms(bms);
      setSelectedBmIds(bms.map((b) => b.id));
      pushToast(
        shareAuthMode === 'direct_api'
          ? `Thuần API (0 Chrome): Đã quét ${bms.length} BM từ ${data.user?.name || 'Via'}.`
          : `Đã quét ${bms.length} BM từ Via ${data.user?.name || viaPort} (port ${viaPort}).`,
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyScanBms(false);
    }
  };

  const toggleBmSelect = (id: string) => {
    setSelectedBmIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleStartJob = async () => {
    if (!runnerOnline) {
      pushToast('Local CDP Worker đang OFFLINE. Hãy bật start-kenzious-runner.bat trên máy.', 'error');
      return;
    }

    if (studioMode === 'share_bm_graph_api') {
      if (shareAuthMode === 'direct_api' && !directAuthRaw.trim() && !directTokenOverride.trim()) {
        pushToast('Chế độ Thuần API yêu cầu dán chuỗi Via (Cookie + Token EAAG) hoặc Token EAAG.', 'warn');
        return;
      }
      const selectedObjects = scannedBms
        .filter((b) => selectedBmIds.includes(b.id))
        .map((b) => ({ bmId: b.id, bmName: b.name || b.id }));
      const manualLines = manualBmIdsText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (selectedObjects.length === 0 && manualLines.length === 0) {
        pushToast('Hãy quét & tích chọn ít nhất 1 BM hoặc dán danh sách BM ID cần share.', 'warn');
        return;
      }
      setBusyStart(true);
      try {
        const res = await fetch(`${RUNNER_URL}/jobs/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'share_bm_graph_api',
            sourceAuthMode: shareAuthMode,
            sourceRawLine: shareAuthMode === 'direct_api' ? directAuthRaw.trim() : '',
            sourceToken: shareAuthMode === 'direct_api' ? directTokenOverride.trim() : '',
            bmItems: selectedObjects.length > 0 ? selectedObjects : undefined,
            bmIdsText: selectedObjects.length === 0 ? manualBmIdsText : undefined,
            sourcePort: Number(viaPort || 9222),
            receiverPort: Number(receiverPort || 9223),
            concurrency: Number(poolConcurrency || 1),
            role: shareRole,
            autoAcceptOnReceiver,
            viaDisplayName: viaDisplayName.trim() || 'Kenzious Admin',
            viaPassword: autoAcceptOnReceiver ? viaPassword : '',
            delaySec: Number(delaySec || 5),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || 'Không khởi chạy được Job Share BM');
        setActiveJob(data.job as RunnerJob);
        pushToast(
          shareAuthMode === 'direct_api'
            ? `Đã chạy Thuần API Share ${data.job.items.length} BM (0 Chrome nguồn)!`
            : `Đã khởi chạy Auto Share ${data.job.items.length} BM qua Graph API (${viaPort} → ${receiverPort})!`,
          'success'
        );
      } catch (err) {
        pushToast(err instanceof Error ? err.message : String(err), 'error');
      } finally {
        setBusyStart(false);
      }
      return;
    }

    if (!accountsText.trim()) {
      pushToast('Vui lòng dán ít nhất 1 dòng tài khoản IG (user|pass|2FA|cookie).', 'warn');
      return;
    }
    if (studioMode === 'spawn_tkqc_into_bm' && !targetBmId.trim()) {
      pushToast('Chế độ Đẻ TKQC vào BM yêu cầu nhập Target BM ID.', 'warn');
      return;
    }
    setBusyStart(true);
    try {
      const res = await fetch(`${RUNNER_URL}/jobs/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: studioMode,
          accountsText,
          viaPort: Number(viaPort || 9222),
          igPort: Number(igPort || 9224),
          headless: igHeadlessMode,
          proxiesText: proxyStr.trim(),
          proxyType,
          concurrency: studioMode === 'reg_bm3_from_ig' ? Number(poolConcurrency || 1) : 1,
          autoAcceptOnVia: studioMode === 'reg_bm3_from_ig' ? autoAcceptOnVia : true,
          targetBmId: targetBmId.trim(),
          viaDisplayName: viaDisplayName.trim() || 'Kenzious Admin',
          viaPassword: studioMode === 'reg_bm3_from_ig' && autoAcceptOnVia ? viaPassword : '',
          forceConvertNew,
          delaySec: Number(delaySec || 5),
          rotateIntervalSec: Number(rotateIntervalSec || 0),
          strictOneIpPerAcc,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Không khởi chạy được Job');
      if (proxyStr.trim()) {
        persistProxyConfig({ silent: true }).catch(() => null);
      }
      setActiveJob(data.job as RunnerJob);
      pushToast(`Đã khởi chạy Job Auto (${data.job.items.length} acc IG)!`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyStart(false);
    }
  };

  const handleCheckPoolIps = async () => {
    if (!runnerOnline) return;
    setBusyCheckIp(true);
    try {
      const res = await fetch(`${RUNNER_URL}/browser/check-ip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Không kiểm tra được IP thật.');
      const list = Array.isArray(data.results) ? (data.results as SlotExitIpInfo[]) : [];
      const map: Record<number, SlotExitIpInfo> = {};
      for (const r of list) map[r.slot] = r;
      setSlotExitIps((prev) => ({ ...prev, ...map }));
      const firstOk = list.find((x) => x.ok && x.ip);
      if (firstOk) {
        pushToast(
          `IP thật W${firstOk.slot}: ${firstOk.ip} · ${firstOk.isp || 'ISP'} (${firstOk.city ? `${firstOk.city}, ` : ''}${firstOk.countryCode || '?'}) · ${firstOk.cleanResidential ? 'Dân cư sạch' : 'Datacenter/Proxy'}`,
          firstOk.cleanResidential ? 'success' : 'warn'
        );
      } else {
        pushToast(list[0]?.error || 'Không đọc được IP thật qua Proxy.', 'warn');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyCheckIp(false);
    }
  };

  const handleRotatePoolIps = async () => {
    if (!runnerOnline) return;
    setBusyRotateIp(true);
    try {
      const res = await fetch(`${RUNNER_URL}/browser/rotate-ip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Đổi IP thất bại.');
      const nextIps: Record<number, SlotExitIpInfo> = {};
      let firstNewIpMsg = '';
      if (Array.isArray(data.results)) {
        for (const r of data.results) {
          if (r?.ipInfo?.ok && r.ipInfo.ip) {
            nextIps[r.slot] = { slot: r.slot, ...r.ipInfo };
            if (!firstNewIpMsg) {
              firstNewIpMsg = ` → IP mới: ${r.ipInfo.ip} (${r.ipInfo.isp || ''}, ${r.ipInfo.countryCode || ''})`;
            }
          }
        }
      }
      if (Object.keys(nextIps).length > 0) {
        setSlotExitIps((prev) => ({ ...prev, ...nextIps }));
      }
      pushToast(`Đã gọi Link đổi IP thành công cho ${data.rotatedCount} luồng Proxy${firstNewIpMsg}!`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyRotateIp(false);
    }
  };

  const handleStopJob = async () => {
    if (!activeJob) return;
    try {
      const res = await fetch(`${RUNNER_URL}/jobs/${activeJob.id}/stop`, { method: 'POST' });
      const data = await res.json();
      if (data.ok && data.job) setActiveJob(data.job as RunnerJob);
      pushToast('Đã gửi lệnh dừng sau tài khoản hiện tại.', 'warn');
    } catch {
      pushToast('Không gửi được lệnh dừng tới Local Worker.', 'error');
    }
  };

  const handleCopyCsvResults = () => {
    if (!activeJob) return;
    const header = 'STT,Username,Status,BM_ID,BM_Name,Creation_Limit,TKQC_ID,Cloud_Email,Invite_URL,Note';
    const rows = activeJob.items.map((it) =>
      [it.index, it.username, it.status, it.bmId, it.bmName, it.creationLimit, it.adAccountId, it.inviteEmail, it.inviteUrl, (it.error || it.lastMessage).replace(/,/g, ';')].join(',')
    );
    navigator.clipboard.writeText([header, ...rows].join('\n')).catch(() => null);
    pushToast('Đã copy bảng kết quả CSV vào clipboard.', 'success');
  };

  const handleCopyAllInviteLinks = () => {
    if (!activeJob) return;
    const lines = activeJob.items
      .filter((it) => it.inviteUrl)
      .map((it) => `${it.bmId}|${it.bmName || it.username}|${it.inviteEmail}|${it.inviteUrl}`);
    if (lines.length === 0) {
      pushToast('Chưa có link mời BM nào trong kết quả hiện tại.', 'warn');
      return;
    }
    navigator.clipboard.writeText(lines.join('\n')).catch(() => null);
    pushToast(`Đã copy ${lines.length} link mời BM (BM_ID|Tên|Email|Link) vào clipboard.`, 'success');
  };

  const handleAddProfile = async () => {
    if (!uid.trim()) {
      pushToast('Vui lòng nhập UID Facebook hoặc Instagram.', 'warn');
      return;
    }
    const item: RunnerProfileItem = {
      id: `prof_${Date.now()}`,
      uid: uid.trim(),
      platform,
      label: label.trim() || `${platform.toUpperCase()} ${uid.trim()}`,
      proxyUrl: proxyUrl.trim(),
      execMode,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0',
      viewport: '1366x768',
      status: 'idle',
      lastSeenAt: new Date().toISOString(),
    };
    await kzDb.runnerProfiles.put(item);
    setLabel('');
    setUid('');
    setProxyUrl('');
    await reloadProfiles();
    pushToast(`Đã tạo profile tách biệt "${item.label}".`, 'success');
  };

  const handleLaunchProfile = async (prof: RunnerProfileItem) => {
    if (!runnerOnline) {
      pushToast('Chạy file start-kenzious-runner.bat để bật Kenzious Runner.', 'warn');
      return;
    }
    try {
      const res = await fetch(`${RUNNER_URL}/profiles/launch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: prof.id,
          uid: prof.uid,
          platform: prof.platform,
          proxyUrl: prof.proxyUrl,
          execMode: prof.execMode,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Lỗi mở profile');
      await kzDb.runnerProfiles.update(prof.id, { status: 'running', lastSeenAt: new Date().toISOString() });
      await reloadProfiles();
      pushToast(`Đã mở Chrome Profile riêng cho ${prof.label} (PID ${data.pid}).`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleStopProfile = async (prof: RunnerProfileItem) => {
    try {
      await fetch(`${RUNNER_URL}/profiles/stop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: prof.id }),
      });
    } catch {
      // ignore
    }
    await kzDb.runnerProfiles.update(prof.id, { status: 'idle' });
    await reloadProfiles();
    pushToast(`Đã đóng profile ${prof.label}.`, 'info');
  };

  const statusBadgeClass = (s: JobItemResult['status']) => {
    if (s === 'success') return 'kz-badge-success';
    if (s === 'error') return 'kz-badge-danger';
    if (s === 'warning' || s === 'running') return 'kz-badge-warn';
    return 'kz-badge-info';
  };

  return (
    <div className="kz-scroll-page">
      {/* Header + Live Connection Pills */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <strong style={{ fontSize: 16, color: 'var(--app-text-strong)' }}>
            Kenzious IG Auto Studio &amp; Local CDP Worker
          </strong>
          <div style={{ fontSize: 12, color: 'var(--app-text-muted)' }}>
            Tự động hóa 3 luồng thực chiến 2026: Reg BM3 từ IG, Đẻ TKQC vô hạn vào BM đích, và Auto Share BM hàng loạt qua Graph API + Cloud Mail *@kenzious.com.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className={`kz-badge ${runnerOnline ? 'kz-badge-success' : 'kz-badge-danger'}`}>
            <i className="ri-terminal-line" /> CDP Worker{health?.version ? ` v${health.version}` : ''}:{' '}
            {runnerOnline ? `ONLINE${health?.browserEngine ? ` · ${health.browserEngine}` : ''}` : 'OFFLINE'}
          </span>
          {workerHasUpdate && health?.supportsHotUpdate && (
            <button
              type="button"
              className="kz-btn kz-btn-primary"
              disabled={busyHotUpdate}
              onClick={handleHotUpdateWorker}
              title={latestWorkerMeta?.notes || 'Tải bản vá ~50KB và tự khởi động lại Worker trong 2 giây (không cần tải lại Chromium)'}
            >
              <i className="ri-flashlight-line" /> {busyHotUpdate ? 'Đang cập nhật...' : `Cập nhật nhanh v${latestWorkerMeta?.version}`}
            </button>
          )}
          {workerHasUpdate && !health?.supportsHotUpdate && (
            <a
              href={setupDownloadHref}
              download={setupDownloadName}
              className="kz-btn kz-btn-primary"
              style={{ textDecoration: 'none' }}
              title="Cập nhật lên v2.8.2 (1 lần duy nhất — từ bản này trở đi có nút Cập nhật nhanh 2 giây ~50KB)"
            >
              <i className="ri-download-cloud-2-line" /> Nâng cấp v{latestWorkerMeta?.version}
            </a>
          )}
          <a
            href={setupDownloadHref}
            download={setupDownloadName}
            className={`kz-btn ${runnerOnline ? '' : 'kz-btn-primary'}`}
            style={{ textDecoration: 'none' }}
            title="Bộ cài đặt Windows trọn gói (Node + Chromium 159 + System Tray, không cửa sổ đen, tự Auto-Pair)"
          >
            <i className="ri-download-2-line" /> Tải Kenzious-Worker-Setup.exe
          </a>
          <span className={`kz-badge ${health?.cdp?.viaConnected ? 'kz-badge-success' : 'kz-badge-warn'}`}>
            <i className="ri-facebook-circle-line" /> Via nguồn ({viaPort}): {health?.cdp?.viaConnected ? `${health.cdp.viaTabCount} tab` : 'Chưa mở'}
          </span>
          <span className={`kz-badge ${health?.cdp?.receiverConnected ? 'kz-badge-success' : 'kz-badge-warn'}`}>
            <i className="ri-user-received-2-line" /> Via nhận ({receiverPort}): {health?.cdp?.receiverConnected ? `${health.cdp.receiverTabCount} tab` : 'Chưa mở'}
          </span>
          <span className={`kz-badge ${health?.cdp?.igConnected ? 'kz-badge-success' : 'kz-badge-warn'}`}>
            <i className="ri-instagram-line" /> Pool IG ({igPort}):{' '}
            {health?.cdp?.poolOnlineCount ? `${health.cdp.poolOnlineCount} luồng${health.cdp.igHeadless ? ' · Ẩn' : ''}` : 'Chưa bật'}
          </span>
          <span className={`kz-badge ${health?.cloudMail?.configured ? 'kz-badge-info' : 'kz-badge-warn'}`}>
            <i className="ri-mail-check-line" />{' '}
            {health?.cloudMail?.mailMode === 'mail_tm'
              ? 'Mail.tm (Free)'
              : `@${health?.cloudMail?.domain || mailDomain || 'kenzious.com'}${health?.cloudMail?.mailPrefix && health.cloudMail.mailPrefix !== 'kzbm' ? ` (${health.cloudMail.mailPrefix}*)` : ''}`}
            :{' '}
            {health?.cloudMail?.configured ? 'Sẵn sàng' : busyPair ? 'Đang tự ghép nối...' : 'Chưa ghép nối'}
          </span>
          {runnerOnline && health?.cloudMail?.configured === false && (
            <button type="button" className="kz-btn kz-btn-primary" disabled={busyPair} onClick={() => handleAutoPairCloudMail(false)}>
              <i className="ri-link" /> {busyPair ? 'Đang ghép...' : 'Ghép nối 1-click'}
            </button>
          )}
          <button type="button" className="kz-btn" onClick={checkRunner}>
            <i className="ri-refresh-line" />
          </button>
        </div>
      </div>

      {/* One-click Installer Callout when local worker is offline */}
      {!runnerOnline && (
        <div
          className="kz-step-card"
          style={{
            marginBottom: 12,
            border: '1.5px solid var(--app-accent)',
            background: 'rgba(59,130,246,0.10)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div>
            <strong>Chưa thấy Kenzious V2 Worker trên máy của bạn?</strong>
            <div style={{ fontSize: 12, color: 'var(--app-text-muted)', marginTop: 2 }}>
              Tải 1 file cài đặt duy nhất <strong>Kenzious-Worker-Setup.exe</strong> (tích hợp sẵn <strong>Chromium 159 mới nhất + Node.js + Extension</strong>, tự chạy ngầm khay đồng hồ Windows, không cửa sổ đen, tự Auto-Pair Cloud Mail @kenzious.com trong 1 giây).
            </div>
          </div>
          <a
            href={setupDownloadHref}
            download={setupDownloadName}
            className="kz-btn kz-btn-primary"
            style={{ textDecoration: 'none', whiteSpace: 'nowrap' }}
          >
            <i className="ri-windows-fill" /> Tải Kenzious-Worker-Setup.exe (Trọn gói)
          </a>
        </div>
      )}

      {/* Top Tabs */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`kz-btn ${activeTab === 'ig-studio' ? 'kz-btn-primary' : ''}`}
          onClick={() => setActiveTab('ig-studio')}
        >
          <i className="ri-robot-2-line" /> IG Auto Studio (Reg BM3 / TKQC / Share BM)
        </button>
        <button
          type="button"
          className={`kz-btn ${activeTab === 'bm-vault' ? 'kz-btn-primary' : ''}`}
          onClick={() => {
            setActiveTab('bm-vault');
            reloadVault().catch(() => null);
          }}
        >
          <i className="ri-safe-2-line" /> Kho Link BM3 ({vaultStats.pending} chờ · {vaultStats.bm3_pending} BM3)
        </button>
        <button
          type="button"
          className={`kz-btn ${activeTab === 'profiles' ? 'kz-btn-primary' : ''}`}
          onClick={() => setActiveTab('profiles')}
        >
          <i className="ri-chrome-line" /> Profile Chrome tách biệt ({profiles.length})
        </button>
        {userRole === 'owner' && authMode === 'vps' && (
          <button
            type="button"
            className={`kz-btn ${activeTab === 'admin-users' ? 'kz-btn-primary' : ''}`}
            onClick={() => setActiveTab('admin-users')}
          >
            <i className="ri-shield-user-line" /> Quản trị User (Owner)
          </button>
        )}
      </div>

      {activeTab === 'admin-users' && userRole === 'owner' ? (
        <AdminUsersPanel />
      ) : activeTab === 'ig-studio' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Panel 1: Multi-Worker Headless Pool + Rotating SOCKS5/HTTP Proxy Pool */}
          <div className="kz-step-card">
            <strong>1. Pool Đa luồng Chrome IG (1–5 luồng Headless song song) &amp; Pool Proxy xoay tự động khi gặp 429</strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 8 }}>
              <label className="kz-field-label">
                Cổng Via nguồn (FB)
                <input className="kz-input" value={viaPort} onChange={(e) => setViaPort(e.target.value)} placeholder="9222" />
              </label>
              <label className="kz-field-label">
                Cổng Via nhận BM (FB)
                <input className="kz-input" value={receiverPort} onChange={(e) => setReceiverPort(e.target.value)} placeholder="9223" />
              </label>
              <label className="kz-field-label">
                Cổng IG bắt đầu
                <input className="kz-input" value={igPort} onChange={(e) => setIgPort(e.target.value)} placeholder="9224" />
              </label>
              <label className="kz-field-label">
                Số luồng chạy song song
                <select className="kz-select" value={poolConcurrency} onChange={(e) => setPoolConcurrency(e.target.value)}>
                  <option value="1">1 luồng ({igPort})</option>
                  <option value="2">2 luồng ({igPort}..{Number(igPort || 9224) + 1})</option>
                  <option value="3">3 luồng (Khuyên dùng — x3 tốc độ)</option>
                  <option value="4">4 luồng</option>
                  <option value="5">5 luồng (Tối đa — x5 tốc độ)</option>
                </select>
              </label>
              <label className="kz-field-label">
                Loại Proxy
                <select className="kz-select" value={proxyType} onChange={(e) => setProxyType(e.target.value as 'socks5' | 'http')}>
                  <option value="socks5">SOCKS5</option>
                  <option value="http">HTTP / HTTPS (ZiOProxy)</option>
                </select>
              </label>
              <label className="kz-field-label">
                Tự gọi Link đổi IP giữa các acc
                <select className="kz-select" value={rotateIntervalSec} onChange={(e) => setRotateIntervalSec(e.target.value)}>
                  <option value="420">Mỗi 420s (ZiOProxy USDCX1)</option>
                  <option value="300">Mỗi 300s (ZiOProxy USDCX2)</option>
                  <option value="600">Mỗi 600s (ZiOProxy USDCX3)</option>
                  <option value="120">Mỗi 120s (4G / XProxy)</option>
                  <option value="60">Mỗi 60s (Proxy xoay nhanh)</option>
                  <option value="0">Chỉ đổi khi gặp lỗi 429</option>
                </select>
              </label>
            </div>
            <label className="kz-field-label" style={{ marginTop: 4 }}>
              <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span>
                  Pool Proxy đang quản lý (mỗi dòng 1 proxy <code>host:port:user:pass</code> hoặc kèm link đổi IP <code>host:port:user:pass|https://api.zingproxy.com/open/change-ip/KEY</code>)
                </span>
                {proxySyncSource && (
                  <span className="kz-badge kz-badge-info" style={{ fontSize: 11 }}>
                    <i className="ri-cloud-line" />{' '}
                    {proxySyncSource === 'both'
                      ? 'Đã đồng bộ Cloud + Máy'
                      : proxySyncSource === 'cloud'
                        ? 'Đã nạp từ Cloud'
                        : 'Đã nạp từ Máy cục bộ'}
                    {proxySavedAt ? ` · ${new Date(proxySavedAt).toLocaleTimeString('vi-VN')}` : ''}
                  </span>
                )}
              </span>
              <textarea
                className="kz-textarea"
                rows={4}
                style={privacyBlur ? { filter: 'blur(5px)', transition: 'filter 0.15s' } : undefined}
                value={proxyStr}
                onChange={(e) => {
                  proxyUserEditedRef.current = true;
                  setProxyStr(e.target.value);
                }}
                placeholder={'42.96.4.55:8092:user:pass|https://api.zingproxy.com/open/change-ip/KEY_CUA_BAN\n144.202.77.141:47953:user:pass (dán nhiều dòng để chia cho từng luồng)'}
              />
            </label>
            {(() => {
              const parsedPreview = parseProxyPreviewLines(proxyStr);
              if (parsedPreview.length === 0) return null;
              return (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 2, marginBottom: 4 }}>
                  <span style={{ fontSize: 11.5, color: 'var(--app-text-muted)' }}>
                    Proxy hoạt động ({parsedPreview.length}):
                  </span>
                  {parsedPreview.map((p, i) => (
                    <span key={`${p.hostPort}-${i}`} className="kz-badge kz-badge-info" style={{ fontSize: 11 }}>
                      #{i + 1} · {p.hostPort} · {proxyType.toUpperCase()}
                      {p.hasChangeIp ? ' · Có Key Đổi IP' : ''}
                    </span>
                  ))}
                </div>
              );
            })()}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <button type="button" className="kz-btn kz-btn-primary" disabled={busyLaunch} onClick={handleLaunchIgChrome}>
                <i className="ri-shield-flash-line" />{' '}
                {busyLaunch
                  ? 'Đang khởi động Pool...'
                  : igHeadlessMode
                    ? `Bật Pool ${poolConcurrency} luồng IG ẩn (Headless)`
                    : `Mở Pool ${poolConcurrency} cửa sổ Chrome IG`}
              </button>
              <button
                type="button"
                className="kz-btn"
                disabled={busySaveProxy}
                onClick={() => persistProxyConfig({ silent: false, applyNow: true })}
                title="Lưu danh sách Proxy + Link đổi IP lên Cloud tài khoản & máy cục bộ, đồng thời nạp nóng vào các luồng đang chạy"
              >
                <i className="ri-save-3-line" /> {busySaveProxy ? 'Đang lưu...' : 'Lưu Proxy & Key'}
              </button>
              {(health?.cdp?.poolOnlineCount || 0) > 0 && (
                <button type="button" className="kz-btn kz-btn-danger" disabled={busyStopIg} onClick={handleStopIgChrome}>
                  <i className="ri-shut-down-line" /> {busyStopIg ? 'Đang tắt Pool...' : 'Tắt toàn bộ Pool IG'}
                </button>
              )}
              <button type="button" className="kz-btn" disabled={busyLaunchVia} onClick={() => handleLaunchViaChrome(viaPort)}>
                <i className="ri-facebook-circle-line" /> Mở Chrome Via ({viaPort})
              </button>
              <button type="button" className="kz-btn" disabled={busyLaunchVia} onClick={() => handleLaunchViaChrome(receiverPort)}>
                <i className="ri-user-received-2-line" /> Mở Chrome Via nhận ({receiverPort})
              </button>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={igHeadlessMode}
                  onChange={(e) => setIgHeadlessMode(e.target.checked)}
                />
                Chạy ẩn dưới nền (<code>--headless=new</code>, không bật cửa sổ Chrome)
              </label>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12.5,
                  cursor: 'pointer',
                  padding: '3px 8px',
                  borderRadius: 6,
                  border: strictOneIpPerAcc ? '1px solid var(--app-accent)' : '1px solid var(--app-border)',
                  background: strictOneIpPerAcc ? 'rgba(59,130,246,0.10)' : 'transparent',
                }}
                title="Nếu acc trước chạy xong sớm hơn chu kỳ xoay IP (VD 420s của ZiOProxy), tool sẽ tự đếm ngược nốt thời gian còn lại rồi gọi Link đổi IP mới tinh + kiểm tra IP mới trước khi chạy acc tiếp theo (bấm Dừng vẫn hủy ngay lập tức)."
              >
                <input
                  type="checkbox"
                  checked={strictOneIpPerAcc}
                  onChange={(e) => setStrictOneIpPerAcc(e.target.checked)}
                />
                <span>
                  <strong>Bắt buộc đợi đủ cooldown đổi IP mới trước mỗi acc</strong> (chuẩn 1 IP / 1 IG)
                </span>
              </label>
            </div>
            {health?.pool && health.pool.some((s) => s.connected) && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6, alignItems: 'center' }}>
                {health.pool
                  .filter((s) => s.connected)
                  .map((s) => {
                    const ipMeta = slotExitIps[s.slot];
                    return (
                      <span key={s.port} className="kz-badge kz-badge-success">
                        W{s.slot} (:{s.port} · {s.headless ? 'Ẩn' : 'Hiện'}
                        {s.proxyUpstream ? ` · ${s.proxyUpstream}` : ''}
                        {s.hasChangeIpUrl ? ' · Auto-Xoay IP' : ''}
                        {ipMeta?.ok && ipMeta.ip
                          ? ` · IP: ${ipMeta.ip} (${ipMeta.countryCode || '?'}${ipMeta.cleanResidential ? ' Dân cư' : ' DC'})`
                          : ''}
                        )
                      </span>
                    );
                  })}
                {health.pool.some((s) => s.connected && s.proxyUpstream) && (
                  <button
                    type="button"
                    className="kz-btn"
                    style={{ height: 24, fontSize: 11.5 }}
                    disabled={busyCheckIp}
                    onClick={handleCheckPoolIps}
                    title="Kiểm tra IP thoát thực tế (Exit IP + nhà mạng + Dân cư/Datacenter) qua Proxy đang bật"
                  >
                    <i className="ri-global-line" /> {busyCheckIp ? 'Đang check IP...' : 'Check IP thật'}
                  </button>
                )}
                {health.pool.some((s) => s.connected && s.hasChangeIpUrl) && (
                  <button
                    type="button"
                    className="kz-btn"
                    style={{ height: 24, fontSize: 11.5 }}
                    disabled={busyRotateIp}
                    onClick={handleRotatePoolIps}
                    title="Gọi Link đổi IP ngay lập tức cho các luồng Proxy đang chạy"
                  >
                    <i className="ri-shuffle-line" /> {busyRotateIp ? 'Đang đổi IP...' : 'Đổi IP ngay'}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Panel 2: Mode Selector + Accounts / BM Share Input */}
          <div className="kz-step-card">
            <strong>2. Chọn chế độ chạy tự động (IG → BM3 / IG → TKQC / Auto Share BM qua Graph API)</strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 10 }}>
              <div
                onClick={() => setStudioMode('reg_bm3_from_ig')}
                style={{
                  cursor: 'pointer',
                  padding: 12,
                  borderRadius: 8,
                  border: studioMode === 'reg_bm3_from_ig' ? '1.5px solid var(--app-accent)' : '1px solid var(--app-border)',
                  background: studioMode === 'reg_bm3_from_ig' ? 'rgba(59,130,246,0.12)' : 'transparent',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <strong>Chế độ 1 — Reg BM3 từ Instagram</strong>
                  <span className="kz-badge kz-badge-success">Limit 3 TKQC</span>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--app-text-muted)', marginTop: 4 }}>
                  Đa luồng Headless → Convert New → OIDC Reg BM3 → Hybrid Graph API mời Full Admin (~1s, tự fallback UI) → Lưu thẳng vào Kho Link BM3!
                </div>
              </div>

              <div
                onClick={() => setStudioMode('spawn_tkqc_into_bm')}
                style={{
                  cursor: 'pointer',
                  padding: 12,
                  borderRadius: 8,
                  border: studioMode === 'spawn_tkqc_into_bm' ? '1.5px solid var(--app-accent)' : '1px solid var(--app-border)',
                  background: studioMode === 'spawn_tkqc_into_bm' ? 'rgba(59,130,246,0.12)' : 'transparent',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <strong>Chế độ 2 — Đẻ TKQC từ IG vào BM đích</strong>
                  <span className="kz-badge kz-badge-info">0 Limit BM</span>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--app-text-muted)', marginTop: 4 }}>
                  Auto Business + đăng ảnh → Check 2 Nút → Nối IG vào BM đích trên Via {viaPort} → Kích Boost tách TKQC thẳng vào BM!
                </div>
              </div>

              <div
                onClick={() => setStudioMode('share_bm_graph_api')}
                style={{
                  cursor: 'pointer',
                  padding: 12,
                  borderRadius: 8,
                  border: studioMode === 'share_bm_graph_api' ? '1.5px solid var(--app-accent)' : '1px solid var(--app-border)',
                  background: studioMode === 'share_bm_graph_api' ? 'rgba(59,130,246,0.12)' : 'transparent',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <strong>Chế độ 3 — Auto Share BM ({viaPort} → {receiverPort})</strong>
                  <span className="kz-badge kz-badge-warn">Graph API</span>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--app-text-muted)', marginTop: 4 }}>
                  Quét list BM trên {viaPort} → gọi chuẩn POST /{'{bm_id}'}/business_users về *@kenzious.com → tự bắt link + OTP 6 số &amp; nhận trên {receiverPort}!
                </div>
              </div>
            </div>

            {studioMode === 'share_bm_graph_api' ? (
              <>
                {/* Source Mode Switch: 100% Pure HTTP API vs Chrome CDP */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--app-text-muted)' }}>Nguồn Via gửi BM:</span>
                  <button
                    type="button"
                    className={`kz-btn ${shareAuthMode === 'direct_api' ? 'kz-btn-primary' : ''}`}
                    onClick={() => setShareAuthMode('direct_api')}
                  >
                    <i className="ri-flashlight-line" /> Thuần API 100% (Dán Cookie + Token EAAG — 0 Chrome)
                  </button>
                  <button
                    type="button"
                    className={`kz-btn ${shareAuthMode === 'cdp' ? 'kz-btn-primary' : ''}`}
                    onClick={() => setShareAuthMode('cdp')}
                  >
                    <i className="ri-chrome-line" /> Lấy từ Chrome Via nguồn (cổng {viaPort})
                  </button>
                </div>

                {shareAuthMode === 'direct_api' && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 8, marginTop: 4 }}>
                    <label className="kz-field-label" style={{ gridColumn: 'span 2' }}>
                      Dán chuỗi Via (<code>uid|pass|2FA|cookie|EAAG_token|...</code>) hoặc Cookie Facebook (chỉ giữ trên RAM cục bộ, tự xóa sau khi chạy)
                      <textarea
                        className="kz-textarea"
                        rows={2}
                        value={directAuthRaw}
                        onChange={(e) => setDirectAuthRaw(e.target.value)}
                        placeholder="c_user=...; xs=...; datr=...; sb=... | EAAGNO4a..."
                      />
                    </label>
                    <label className="kz-field-label">
                      Token EAAG riêng (tùy chọn nếu chuỗi trên chưa có EAAG)
                      <input
                        className="kz-input"
                        type="password"
                        autoComplete="off"
                        value={directTokenOverride}
                        onChange={(e) => setDirectTokenOverride(e.target.value)}
                        placeholder="EAAGNO4a..."
                      />
                    </label>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, marginTop: 4 }}>
                  <label className="kz-field-label">
                    Quyền mời BM (Graph API Role)
                    <select className="kz-select" value={shareRole} onChange={(e) => setShareRole(e.target.value as 'ADMIN' | 'EMPLOYEE')}>
                      <option value="ADMIN">ADMIN (Toàn quyền quản trị)</option>
                      <option value="EMPLOYEE">EMPLOYEE (Nhân viên)</option>
                    </select>
                  </label>
                  {autoAcceptOnReceiver && (
                    <>
                      <label className="kz-field-label">
                        Tên hiển thị trên Via nhận ({receiverPort})
                        <input
                          className="kz-input"
                          value={viaDisplayName}
                          onChange={(e) => setViaDisplayName(e.target.value)}
                          placeholder="VD: Kenzious Admin"
                        />
                      </label>
                      <label className="kz-field-label">
                        Mật khẩu Via nhận {receiverPort} (RAM cục bộ, không lưu DB)
                        <input
                          className="kz-input"
                          type="password"
                          autoComplete="off"
                          value={viaPassword}
                          onChange={(e) => setViaPassword(e.target.value)}
                          placeholder="Để trống nếu muốn tự nhập tay"
                        />
                      </label>
                    </>
                  )}
                  <label className="kz-field-label">
                    Delay giữa mỗi BM (giây)
                    <input className="kz-input" type="number" min={2} value={delaySec} onChange={(e) => setDelaySec(e.target.value)} />
                  </label>
                </div>

                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
                  <button type="button" className="kz-btn kz-btn-primary" disabled={busyScanBms} onClick={handleScanBms}>
                    <i className="ri-radar-line" />{' '}
                    {busyScanBms
                      ? 'Đang quét BM...'
                      : shareAuthMode === 'direct_api'
                        ? 'Quét danh sách BM thuần API (0 Chrome)'
                        : `Quét danh sách BM từ Chrome ${viaPort}`}
                  </button>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={autoAcceptOnReceiver}
                      onChange={(e) => setAutoAcceptOnReceiver(e.target.checked)}
                    />
                    Tự động mở link &amp; xác minh OTP nhận trên Chrome {receiverPort} (bỏ tích = 100% 0 Chrome, chỉ xuất link mời)
                  </label>
                  {scannedUser && (
                    <span className="kz-badge kz-badge-info">
                      Via nguồn: {scannedUser.name} ({scannedUser.id}) — {selectedBmIds.length}/{scannedBms.length} BM đã chọn
                    </span>
                  )}
                </div>

                {scannedBms.length > 0 && (
                  <div style={{ border: '1px solid var(--app-border)', borderRadius: 8, padding: 8, maxHeight: 220, overflowY: 'auto' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <strong style={{ fontSize: 12 }}>Chọn BM cần share từ Chrome {viaPort}:</strong>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="kz-btn" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => setSelectedBmIds(scannedBms.map((b) => b.id))}>
                          Chọn tất cả
                        </button>
                        <button type="button" className="kz-btn" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => setSelectedBmIds([])}>
                          Bỏ chọn
                        </button>
                      </div>
                    </div>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--app-border)', color: 'var(--app-text-muted)' }}>
                          <th style={{ padding: '4px 6px', width: 28 }}></th>
                          <th style={{ padding: '4px 6px' }}>BM ID</th>
                          <th style={{ padding: '4px 6px' }}>Tên BM</th>
                          <th style={{ padding: '4px 6px' }}>Xác minh</th>
                        </tr>
                      </thead>
                      <tbody>
                        {scannedBms.map((bm) => (
                          <tr
                            key={bm.id}
                            onClick={() => toggleBmSelect(bm.id)}
                            style={{ cursor: 'pointer', borderBottom: '1px solid var(--app-border)' }}
                          >
                            <td style={{ padding: '4px 6px' }}>
                              <input
                                type="checkbox"
                                checked={selectedBmIds.includes(bm.id)}
                                onChange={() => toggleBmSelect(bm.id)}
                                onClick={(e) => e.stopPropagation()}
                              />
                            </td>
                            <td style={{ padding: '4px 6px', fontFamily: 'Consolas, monospace' }}>{bm.id}</td>
                            <td style={{ padding: '4px 6px', fontWeight: 600 }}>{bm.name}</td>
                            <td style={{ padding: '4px 6px', color: 'var(--app-text-muted)' }}>{bm.verification_status || 'not_verified'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {scannedBms.length === 0 && (
                  <label className="kz-field-label">
                    Hoặc dán danh sách BM ID thủ công (mỗi dòng 1 BM ID hoặc BM_ID|Tên_BM)
                    <textarea
                      className="kz-textarea"
                      rows={4}
                      value={manualBmIdsText}
                      onChange={(e) => setManualBmIdsText(e.target.value)}
                      placeholder={'3078643972606790|gn_raldine37119\n1560565099232141|jijah'}
                    />
                  </label>
                )}
              </>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, marginTop: 4 }}>
                  {studioMode === 'spawn_tkqc_into_bm' ? (
                    <label className="kz-field-label">
                      Target BM ID (BM nhận TKQC)
                      <input
                        className="kz-input"
                        value={targetBmId}
                        onChange={(e) => setTargetBmId(e.target.value)}
                        placeholder="VD: 2130283847552225"
                      />
                    </label>
                  ) : (
                    <>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, gridColumn: '1 / -1', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={autoAcceptOnVia}
                          onChange={(e) => setAutoAcceptOnVia(e.target.checked)}
                        />
                        Tự động nhận BM ngay trên Chrome Via ({viaPort}) —{' '}
                        <span style={{ color: 'var(--app-text-muted)' }}>
                          (Bỏ tích = Tách pha tối ưu: chạy ngầm đa luồng Headless &amp; lưu vào <strong>Kho Link BM3</strong>, không cần mở Chrome {viaPort})
                        </span>
                      </label>
                      {autoAcceptOnVia && (
                        <>
                          <label className="kz-field-label">
                            Tên hiển thị Admin khi Via nhận BM
                            <input
                              className="kz-input"
                              value={viaDisplayName}
                              onChange={(e) => setViaDisplayName(e.target.value)}
                              placeholder="VD: Kenzious Admin"
                            />
                          </label>
                          <label className="kz-field-label">
                            Mật khẩu Via nhận BM (tùy chọn — chỉ giữ trên RAM cục bộ, không lưu DB)
                            <input
                              className="kz-input"
                              type="password"
                              autoComplete="off"
                              value={viaPassword}
                              onChange={(e) => setViaPassword(e.target.value)}
                              placeholder="Để trống nếu muốn nhập tay khi Meta hỏi"
                            />
                          </label>
                        </>
                      )}
                    </>
                  )}
                  <label className="kz-field-label">
                    Delay giữa mỗi acc IG (giây)
                    <input className="kz-input" type="number" min={2} value={delaySec} onChange={(e) => setDelaySec(e.target.value)} />
                  </label>
                  {studioMode === 'spawn_tkqc_into_bm' && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, paddingTop: 18, cursor: 'pointer' }}>
                      <input type="checkbox" checked={forceConvertNew} onChange={(e) => setForceConvertNew(e.target.checked)} />
                      Ép chạy Convert New trước khi nối BM (nhả BM cũ)
                    </label>
                  )}
                </div>

                <label className="kz-field-label">
                  Danh sách tài khoản Instagram (4 cột user|pass|2FA|cookie hoặc chỉ cookie — mỗi dòng 1 tài khoản)
                  <textarea
                    className="kz-textarea"
                    rows={5}
                    value={accountsText}
                    onChange={(e) => setAccountsText(e.target.value)}
                    placeholder="username|password|2FA_SECRET|csrftoken=...;ds_user_id=...;sessionid=..."
                  />
                </label>
              </>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="kz-btn kz-btn-primary"
                disabled={busyStart || activeJob?.status === 'running'}
                onClick={handleStartJob}
              >
                <i className="ri-play-fill" />{' '}
                {activeJob?.status === 'running'
                  ? 'Đang chạy Job Auto...'
                  : studioMode === 'reg_bm3_from_ig'
                    ? autoAcceptOnVia
                      ? `Chạy Reg BM3 (${poolConcurrency} luồng) & Nhận Via ${viaPort}`
                      : `Chạy Reg BM3 (${poolConcurrency} luồng ẩn) → Lưu Kho BM3`
                    : studioMode === 'share_bm_graph_api'
                      ? shareAuthMode === 'direct_api' && !autoAcceptOnReceiver
                        ? 'Chạy Share BM Thuần API (0 Chrome → Lưu Kho)'
                        : `Chạy Auto Share BM (${viaPort} → ${receiverPort})`
                      : 'Chạy Auto Đẻ TKQC vào BM'}
              </button>
              {activeJob?.status === 'running' && (
                <button type="button" className="kz-btn kz-btn-danger" onClick={handleStopJob}>
                  <i className="ri-stop-fill" /> Dừng sau mục hiện tại
                </button>
              )}
              {activeJob && (
                <>
                  {activeJob.status !== 'running' && activeJob.items.some((it) => it.status === 'error') && (
                    <button type="button" className="kz-btn kz-btn-primary" disabled={busyStart} onClick={handleRetryFailedItems}>
                      <i className="ri-restart-line" /> Chạy lại {activeJob.items.filter((it) => it.status === 'error').length} mục LỖI
                    </button>
                  )}
                  <button type="button" className="kz-btn" onClick={handleCopyAllInviteLinks}>
                    <i className="ri-links-line" /> Copy tất cả Link mời
                  </button>
                  <button type="button" className="kz-btn" onClick={handleCopyCsvResults}>
                    <i className="ri-file-excel-2-line" /> Copy CSV kết quả
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Panel 3: Live Job Results Table + Terminal Logs */}
          {activeJob && (
            <div className="kz-step-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <strong>
                  3. Tiến trình thực thi (
                  {activeJob.mode === 'reg_bm3_from_ig'
                    ? 'Reg BM3 từ IG'
                    : activeJob.mode === 'share_bm_graph_api'
                      ? 'Auto Share BM qua Graph API'
                      : activeJob.mode === 'claim_bm_vault'
                        ? 'Nhận BM từ Kho BM3 sang Via'
                        : 'Đẻ TKQC vào BM'}
                  ) — Job {activeJob.id}
                </strong>
                <span className={`kz-badge ${activeJob.status === 'completed' ? 'kz-badge-success' : activeJob.status === 'running' ? 'kz-badge-warn' : 'kz-badge-info'}`}>
                  {activeJob.status.toUpperCase()}
                </span>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--app-border)', color: 'var(--app-text-muted)' }}>
                      <th style={{ padding: '6px 8px' }}>#</th>
                      <th style={{ padding: '6px 8px' }}>{activeJob.mode === 'share_bm_graph_api' || activeJob.mode === 'claim_bm_vault' ? 'Tên BM' : 'IG Account'}</th>
                      <th style={{ padding: '6px 8px' }}>Trạng thái</th>
                      <th style={{ padding: '6px 8px' }}>{activeJob.mode === 'share_bm_graph_api' ? 'BM ID / Role' : 'BM ID / Limit'}</th>
                      <th style={{ padding: '6px 8px' }}>{activeJob.mode === 'share_bm_graph_api' ? 'Pending User ID' : 'TKQC ID'}</th>
                      <th style={{ padding: '6px 8px' }}>Cloud Mail / Link mời</th>
                      <th style={{ padding: '6px 8px' }}>Bước hiện tại / Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeJob.items.map((it) => (
                      <tr key={it.index} style={{ borderBottom: '1px solid var(--app-border)' }}>
                        <td style={{ padding: '6px 8px' }}>{it.index}</td>
                        <td style={{ padding: '6px 8px', fontWeight: 600 }}>{it.username}</td>
                        <td style={{ padding: '6px 8px' }}>
                          <span className={`kz-badge ${statusBadgeClass(it.status)}`}>{it.status.toUpperCase()}</span>
                        </td>
                        <td style={{ padding: '6px 8px' }}>
                          {it.bmId ? (
                            <>
                              <strong>{it.bmId}</strong>
                              {it.creationLimit
                                ? activeJob.mode === 'share_bm_graph_api'
                                  ? ` (${it.creationLimit})`
                                  : ` (Limit ${it.creationLimit})`
                                : ''}
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td style={{ padding: '6px 8px' }}>{it.adAccountId || '—'}</td>
                        <td style={{ padding: '6px 8px', maxWidth: 230, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {it.inviteEmail || '—'}
                          {it.inviteUrl && (
                            <button
                              type="button"
                              className="kz-btn"
                              style={{ marginLeft: 6, padding: '1px 6px', fontSize: 10.5 }}
                              title="Copy link mời BM"
                              onClick={() => {
                                navigator.clipboard.writeText(it.inviteUrl).catch(() => null);
                                pushToast(`Đã copy link mời BM ${it.bmId}.`, 'info');
                              }}
                            >
                              Link
                            </button>
                          )}
                        </td>
                        <td style={{ padding: '6px 8px', color: it.error ? '#f87171' : 'var(--app-text-muted)' }}>
                          {it.error || it.lastMessage}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div
                style={{
                  background: '#0d131d',
                  color: '#cbd5e1',
                  fontFamily: 'Consolas, monospace',
                  fontSize: 11.5,
                  padding: 10,
                  borderRadius: 6,
                  maxHeight: 220,
                  overflowY: 'auto',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {activeJob.logs.slice(-40).join('\n')}
              </div>
            </div>
          )}
        </div>
      ) : activeTab === 'bm-vault' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="kz-step-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <strong>Kho Link BM3 (Pha B — Lọc BM3 Limit 3 &amp; Chia đều sang nhiều Via nhận)</strong>
                <div style={{ fontSize: 12, color: 'var(--app-text-muted)' }}>
                  Mọi BM tạo từ Chế độ 1 (IG) hoặc share từ Chế độ 3 (Graph API) đều tự lưu vào đây cùng link mời thật *@kenzious.com.
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span className="kz-badge kz-badge-info">Tổng: {vaultStats.total}</span>
                <span className="kz-badge kz-badge-warn">Chờ nhận: {vaultStats.pending}</span>
                <span className="kz-badge kz-badge-success">BM3 (Limit 3) chờ: {vaultStats.bm3_pending}</span>
                <span className="kz-badge">Đã nhận: {vaultStats.claimed}</span>
                <button type="button" className="kz-btn" disabled={busyVault} onClick={() => reloadVault()}>
                  <i className="ri-refresh-line" /> Làm mới
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, marginTop: 8 }}>
              <label className="kz-field-label">
                Lọc trạng thái
                <select className="kz-select" value={vaultStatusFilter} onChange={(e) => setVaultStatusFilter(e.target.value as 'pending' | 'claimed' | '')}>
                  <option value="pending">Chưa nhận (Pending)</option>
                  <option value="claimed">Đã nhận (Claimed)</option>
                  <option value="">Tất cả trạng thái</option>
                </select>
              </label>
              <label className="kz-field-label">
                Lọc loại Limit BM
                <select className="kz-select" value={vaultLimitFilter} onChange={(e) => setVaultLimitFilter(e.target.value as '' | 'bm3' | 'bm1')}>
                  <option value="">Tất cả Limit</option>
                  <option value="bm3">Chỉ BM3 (Limit ≥ 3)</option>
                  <option value="bm1">Chỉ BM1 (Limit 1)</option>
                </select>
              </label>
              <label className="kz-field-label">
                Cổng Chrome Via sẽ nhận BM
                <input className="kz-input" value={vaultClaimPort} onChange={(e) => setVaultClaimPort(e.target.value)} placeholder="9222 hoặc 9223" />
              </label>
              <label className="kz-field-label">
                Tên hiển thị Admin
                <input className="kz-input" value={viaDisplayName} onChange={(e) => setViaDisplayName(e.target.value)} placeholder="Kenzious Admin" />
              </label>
              <label className="kz-field-label">
                Mật khẩu Via nhận (RAM cục bộ)
                <input
                  className="kz-input"
                  type="password"
                  autoComplete="off"
                  value={viaPassword}
                  onChange={(e) => setViaPassword(e.target.value)}
                  placeholder="Để trống nếu nhập tay"
                />
              </label>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
              <button
                type="button"
                className="kz-btn kz-btn-primary"
                disabled={busyStart || selectedVaultIds.length === 0}
                onClick={handleClaimSelectedVault}
              >
                <i className="ri-download-cloud-2-line" /> Nhận {selectedVaultIds.length} BM đã chọn vào Chrome Via {vaultClaimPort}
              </button>
              <button
                type="button"
                className="kz-btn"
                disabled={busyLaunchVia}
                onClick={() => handleLaunchViaChrome(vaultClaimPort)}
              >
                <i className="ri-facebook-circle-line" /> Mở Chrome Via ({vaultClaimPort})
              </button>
              <button
                type="button"
                className="kz-btn"
                onClick={() => setSelectedVaultIds(vaultItems.filter((v) => v.status === 'pending').map((v) => v.id))}
              >
                Chọn tất cả đang chờ
              </button>
              <button type="button" className="kz-btn" onClick={() => setSelectedVaultIds([])}>
                Bỏ chọn
              </button>
              <button
                type="button"
                className="kz-btn"
                onClick={() => {
                  const list = vaultItems.map((v) => `${v.bm_id}|${v.bm_name}|Limit:${v.creation_limit}|${v.invite_email}|${v.invite_url}`);
                  if (!list.length) return;
                  navigator.clipboard.writeText(list.join('\n')).catch(() => null);
                  pushToast(`Đã copy ${list.length} link BM từ Kho.`, 'success');
                }}
              >
                <i className="ri-links-line" /> Copy tất cả link đang lọc
              </button>
            </div>

            <div style={{ overflowX: 'auto', marginTop: 10 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--app-border)', color: 'var(--app-text-muted)' }}>
                    <th style={{ padding: '6px 6px', width: 28 }}></th>
                    <th style={{ padding: '6px 8px' }}>BM ID / Tên</th>
                    <th style={{ padding: '6px 8px' }}>Limit / Role</th>
                    <th style={{ padding: '6px 8px' }}>TKQC / Pending</th>
                    <th style={{ padding: '6px 8px' }}>Nguồn</th>
                    <th style={{ padding: '6px 8px' }}>Email @kenzious.com</th>
                    <th style={{ padding: '6px 8px' }}>Trạng thái</th>
                    <th style={{ padding: '6px 8px' }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {vaultItems.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ padding: 16, textAlign: 'center', color: 'var(--app-text-muted)' }}>
                        Chưa có bản ghi nào trong Kho BM3 khớp bộ lọc hiện tại. Hãy chạy Chế độ 1 hoặc Chế độ 3 để tự động nạp kho!
                      </td>
                    </tr>
                  ) : (
                    vaultItems.map((v) => {
                      const isBm3 = Number(v.creation_limit) >= 3 || String(v.creation_limit).startsWith('3');
                      const checked = selectedVaultIds.includes(v.id);
                      return (
                        <tr key={v.id} style={{ borderBottom: '1px solid var(--app-border)' }}>
                          <td style={{ padding: '6px 6px' }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedVaultIds((prev) => (prev.includes(v.id) ? prev.filter((x) => x !== v.id) : [...prev, v.id]))
                              }
                            />
                          </td>
                          <td style={{ padding: '6px 8px' }}>
                            <div style={{ fontWeight: 600 }}>{v.bm_name || v.bm_id}</div>
                            <div style={{ fontFamily: 'Consolas, monospace', fontSize: 11, color: 'var(--app-text-muted)' }}>{v.bm_id}</div>
                          </td>
                          <td style={{ padding: '6px 8px' }}>
                            <span className={`kz-badge ${isBm3 ? 'kz-badge-success' : 'kz-badge-info'}`}>
                              {v.creation_limit || '—'}
                            </span>
                          </td>
                          <td style={{ padding: '6px 8px', fontFamily: 'Consolas, monospace', fontSize: 11 }}>{v.ad_account_id || '—'}</td>
                          <td style={{ padding: '6px 8px', fontSize: 11.5 }}>{v.source_label || v.source_type}</td>
                          <td style={{ padding: '6px 8px', fontSize: 11.5 }}>{v.invite_email || '—'}</td>
                          <td style={{ padding: '6px 8px' }}>
                            <span className={`kz-badge ${v.status === 'claimed' ? 'kz-badge-success' : v.status === 'pending' ? 'kz-badge-warn' : 'kz-badge-danger'}`}>
                              {v.status === 'claimed' ? `ĐÃ NHẬN${v.claimed_by_via ? ` (${v.claimed_by_via})` : ''}` : v.status.toUpperCase()}
                            </span>
                          </td>
                          <td style={{ padding: '6px 8px' }}>
                            <div style={{ display: 'flex', gap: 4 }}>
                              <button
                                type="button"
                                className="kz-btn"
                                style={{ padding: '2px 7px', fontSize: 11 }}
                                onClick={() => {
                                  navigator.clipboard.writeText(v.invite_url).catch(() => null);
                                  pushToast(`Đã copy link mời BM ${v.bm_id}.`, 'info');
                                }}
                              >
                                Link
                              </button>
                              <button
                                type="button"
                                className="kz-btn"
                                style={{ padding: '2px 7px', fontSize: 11 }}
                                onClick={() => handleVaultRowAction(v.id, v.status === 'claimed' ? 'pending' : 'claim')}
                              >
                                {v.status === 'claimed' ? 'Mở lại' : 'Đã nhận'}
                              </button>
                              <button
                                type="button"
                                className="kz-btn kz-btn-danger"
                                style={{ padding: '2px 7px', fontSize: 11 }}
                                onClick={() => handleVaultRowAction(v.id, 'delete')}
                              >
                                <i className="ri-delete-bin-line" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Add Profile Form */}
          <div className="kz-step-card" style={{ marginBottom: 14 }}>
            <strong>Tạo Profile tách biệt mới</strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
              <label className="kz-field-label">
                Tên Profile
                <input className="kz-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="VD: IG US 15K #03" />
              </label>
              <label className="kz-field-label">
                UID / Username
                <input className="kz-input" value={uid} onChange={(e) => setUid(e.target.value)} placeholder="VD: 84920112" />
              </label>
              <label className="kz-field-label">
                Nền tảng
                <select className="kz-select" value={platform} onChange={(e) => setPlatform(e.target.value as 'instagram' | 'facebook')}>
                  <option value="instagram">Instagram</option>
                  <option value="facebook">Facebook</option>
                </select>
              </label>
              <label className="kz-field-label">
                Proxy riêng (khớp vùng US)
                <input className="kz-input" value={proxyUrl} onChange={(e) => setProxyUrl(e.target.value)} placeholder="http://user:pass@ip:port" />
              </label>
              <label className="kz-field-label">
                Chế độ thực thi
                <select className="kz-select" value={execMode} onChange={(e) => setExecMode(e.target.value as 'request' | 'browser')}>
                  <option value="request">Request (nhanh, mặc định)</option>
                  <option value="browser">Browser (mở cửa sổ Chrome riêng)</option>
                </select>
              </label>
            </div>
            <button type="button" className="kz-btn kz-btn-primary" style={{ alignSelf: 'flex-start' }} onClick={handleAddProfile}>
              <i className="ri-add-line" /> Thêm Profile
            </button>
          </div>

          {/* Profiles Grid */}
          <div className="kz-apps-grid">
            {profiles.map((p) => (
              <div key={p.id} className="kz-step-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 13 }}>{p.label}</strong>
                  <span className={`kz-badge ${p.status === 'running' || p.status === 'online' ? 'kz-badge-success' : 'kz-badge-info'}`}>
                    {p.status.toUpperCase()}
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--app-text-muted)' }}>
                  <div>Nền tảng: <strong>{p.platform.toUpperCase()}</strong> · Chế độ: <strong>{p.execMode}</strong></div>
                  <div>UID: <span className={privacyBlur ? 'kz-sensitive-blurred' : ''}>{p.uid}</span></div>
                  <div>Proxy: <span className={privacyBlur ? 'kz-sensitive-blurred' : ''}>{p.proxyUrl || 'Trực tiếp (Direct)'}</span></div>
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                  {p.status !== 'running' ? (
                    <button type="button" className="kz-btn kz-btn-primary" style={{ flex: 1 }} onClick={() => handleLaunchProfile(p)}>
                      <i className="ri-play-fill" /> Mở Profile
                    </button>
                  ) : (
                    <button type="button" className="kz-btn kz-btn-danger" style={{ flex: 1 }} onClick={() => handleStopProfile(p)}>
                      <i className="ri-stop-fill" /> Đóng Profile
                    </button>
                  )}
                  <button
                    type="button"
                    className="kz-btn"
                    onClick={async () => {
                      await kzDb.runnerProfiles.delete(p.id);
                      await reloadProfiles();
                    }}
                  >
                    <i className="ri-delete-bin-line" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
