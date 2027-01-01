/**
 * Kenzious V2 Local Profile Runner & CDP Auto-Worker (Zero npm dependencies — Node.js stdlib only)
 * Binds strictly to 127.0.0.1:8789.
 * Capabilities:
 *  - Isolated Chrome profile launcher (/profiles/launch, /profiles/stop)
 *  - Built-in SOCKS5/HTTP Proxy Forwarder + Chrome IG Proxy launcher (/browser/launch-ig)
 *  - Live CDP Automation Jobs for Mode 1 (Reg BM3 from IG + @kenzious.com auto-accept)
 *    & Mode 2 (Spawn unlimited TKQC into Target BM from IG)
 */
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { listCdpTabs, sleep, waitForCdpReady } from './cdp-client.mjs';
import { loadRunnerMailConfig, saveRunnerMailConfig } from './mail-client.mjs';
import {
  listBmsDirectApi,
  listBmsOnPort,
  parseBmLine,
  parseIgLine,
  runAutoShareBmGraphApi,
  runClaimVaultBm,
  runRegBm3FromIg,
  runSpawnTkqcIntoBm,
} from './ig-auto-worker.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKER_VERSION = '2.9.7';
const DATA_DIR = process.env.KZ_DATA_DIR ? path.resolve(process.env.KZ_DATA_DIR) : __dirname;
const PROXY_CONFIG_FILE = path.join(DATA_DIR, '.proxy-pool.json');
const HOTFIX_MANIFEST_URL = 'https://v2.kenzious.com/downloads/worker-hotfix.json';
const HOTFIX_ALLOWED_FILES = new Set([
  'server.mjs',
  'ig-auto-worker.mjs',
  'cdp-client.mjs',
  'mail-client.mjs',
  'proxy-forwarder.mjs',
]);
const PORT = Number(process.env.KZ_RUNNER_PORT || 8789);
const PROFILES_ROOT = process.env.KZ_DATA_DIR
  ? path.join(path.resolve(process.env.KZ_DATA_DIR), 'profiles-data')
  : path.join(__dirname, 'profiles-data');
const EXTENSION_DIR = process.env.KZ_EXTENSION_DIR
  ? path.resolve(process.env.KZ_EXTENSION_DIR)
  : path.resolve(__dirname, '..', 'extension');
const ALLOWED_ORIGINS = new Set([
  'https://v2.kenzious.com',
  'http://localhost:5178',
  'http://127.0.0.1:5178',
  'http://localhost:4178',
  'http://127.0.0.1:4178',
]);

const activeProcs = new Map();
let proxyProc = null;
let currentProxyMeta = null;
const igPortModeMap = new Map(); // port -> { headless: boolean, localProxyPort?: number, proxyUpstream?: string }
const poolForwarders = new Map(); // localProxyPort -> { proc, upstream, type, proxyIdx, changeIpUrl }
let proxyPoolList = []; // array of { rawProxy, changeIpUrl, lastRotatedAt }
let proxyPoolType = 'socks5';
let savedProxyConfig = {
  proxiesText: '',
  proxyType: 'http',
  poolConcurrency: '1',
  rotateIntervalSec: '420',
  strictOneIpPerAcc: true,
  updatedAt: null,
};
const jobs = new Map();

function loadSavedProxyConfig() {
  try {
    const candidates = [PROXY_CONFIG_FILE, path.join(__dirname, '.proxy-pool.json')];
    for (const file of candidates) {
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          const proxiesText = String(parsed.proxiesText || '').trim();
          const proxyType = String(parsed.proxyType || '').toLowerCase() === 'socks5' ? 'socks5' : 'http';
          const poolConcurrency = String(parsed.poolConcurrency || '1');
          const rotateIntervalSec = String(parsed.rotateIntervalSec ?? '420');
          const strictOneIpPerAcc = parsed.strictOneIpPerAcc !== false;
          savedProxyConfig = {
            proxiesText,
            proxyType,
            poolConcurrency,
            rotateIntervalSec,
            strictOneIpPerAcc,
            updatedAt: parsed.updatedAt || null,
          };
          if (proxiesText) {
            proxyPoolList = parseProxyPoolLines(proxiesText);
            proxyPoolType = proxyType;
          }
          return savedProxyConfig;
        }
      }
    }
  } catch {
    // ignore malformed local proxy config
  }
  return savedProxyConfig;
}

function saveProxyConfigToDisk({ proxiesText, proxyType, poolConcurrency, rotateIntervalSec, strictOneIpPerAcc } = {}) {
  const cleanText = String(proxiesText ?? savedProxyConfig.proxiesText ?? '').trim();
  const cleanType = String(proxyType || savedProxyConfig.proxyType || 'http').toLowerCase() === 'socks5' ? 'socks5' : 'http';
  const cleanConc = String(poolConcurrency ?? savedProxyConfig.poolConcurrency ?? '1');
  const cleanRot = String(rotateIntervalSec ?? savedProxyConfig.rotateIntervalSec ?? '420');
  const cleanStrict = strictOneIpPerAcc !== undefined ? Boolean(strictOneIpPerAcc) : savedProxyConfig.strictOneIpPerAcc !== false;
  savedProxyConfig = {
    proxiesText: cleanText,
    proxyType: cleanType,
    poolConcurrency: cleanConc,
    rotateIntervalSec: cleanRot,
    strictOneIpPerAcc: cleanStrict,
    updatedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(PROXY_CONFIG_FILE), { recursive: true });
  fs.writeFileSync(PROXY_CONFIG_FILE, JSON.stringify(savedProxyConfig, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  if (cleanText) {
    proxyPoolList = parseProxyPoolLines(cleanText);
    proxyPoolType = cleanType;
  } else {
    proxyPoolList = [];
  }
  return savedProxyConfig;
}

function checkExitIpViaLocalForwarder(localProxyPort, timeoutMs = 9000) {
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: localProxyPort,
        method: 'GET',
        path: 'http://ip-api.com/json/?fields=status,country,countryCode,regionName,city,isp,org,hosting,proxy,query',
        headers: {
          Host: 'ip-api.com',
          'User-Agent': 'KenziousV2Worker/2.9',
          Connection: 'close',
        },
        timeout: timeoutMs,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => {
          raw += c;
          if (raw.length > 32768) req.destroy();
        });
        res.on('end', () => {
          try {
            const j = JSON.parse(raw);
            if (j && j.status === 'success' && j.query) {
              resolve({
                ok: true,
                ip: String(j.query),
                country: String(j.country || ''),
                countryCode: String(j.countryCode || ''),
                regionName: String(j.regionName || ''),
                city: String(j.city || ''),
                isp: String(j.isp || j.org || ''),
                hosting: Boolean(j.hosting),
                proxy: Boolean(j.proxy),
                cleanResidential: !j.hosting && !j.proxy,
              });
              return;
            }
          } catch {
            // fall through
          }
          resolve({ ok: false, error: `HTTP ${res.statusCode || 0}` });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, error: 'Timeout kiểm tra IP (9s)' });
    });
    req.on('error', (err) => {
      resolve({ ok: false, error: err instanceof Error ? err.message : String(err) });
    });
    req.end();
  });
}

function maskProxyUpstream(proxyStr) {
  return String(proxyStr || '').trim().split('|')[0].trim().split(':').slice(0, 2).join(':');
}

function sanitizeChangeIpUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    if (/^(169\.254\.|0\.0\.0\.0)/i.test(u.hostname)) return '';
    return u.toString();
  } catch {
    return '';
  }
}

function parseProxyPoolLines(raw) {
  return String(raw || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'))
    .map((line) => {
      const pipeIdx = line.indexOf('|');
      if (pipeIdx > 0) {
        const rawProxy = line.slice(0, pipeIdx).trim();
        const changeIpUrl = sanitizeChangeIpUrl(line.slice(pipeIdx + 1));
        return { rawProxy, changeIpUrl, lastRotatedAt: 0 };
      }
      return { rawProxy: line, changeIpUrl: '', lastRotatedAt: 0 };
    })
    .filter((e) => Boolean(e.rawProxy));
}

async function triggerChangeIpUrlForSlot(slotIdx, { force = false, minIntervalSec = 420, baseLocalProxyPort = 19224 } = {}) {
  const localPort = baseLocalProxyPort + slotIdx;
  const fwd = poolForwarders.get(localPort);
  const idx = fwd?.proxyIdx ?? (proxyPoolList.length ? slotIdx % proxyPoolList.length : -1);
  const entry = idx >= 0 ? proxyPoolList[idx] : null;
  const url = entry?.changeIpUrl || fwd?.changeIpUrl || '';
  if (!url) return { rotated: false, reason: 'no_change_ip_url' };

  const now = Date.now();
  const minMs = Math.max(0, Number(minIntervalSec || 0)) * 1000;
  if (!force && entry?.lastRotatedAt && now - entry.lastRotatedAt < minMs) {
    const remainSec = Math.ceil((minMs - (now - entry.lastRotatedAt)) / 1000);
    return { rotated: false, reason: 'cooldown', remainSec };
  }

  let providerHost = '';
  try { providerHost = new URL(url).hostname; } catch {}

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, { method: 'GET', signal: ctrl.signal, headers: { 'User-Agent': 'KenziousV2Worker/2.9' } });
    const txt = await res.text().catch(() => '');
    let msg = '';
    let parsedJson = null;
    try {
      parsedJson = JSON.parse(txt);
      msg = String(parsedJson?.message || parsedJson?.msg || parsedJson?.status || '').slice(0, 140);
    } catch {
      msg = txt.replace(/\s+/g, ' ').trim().slice(0, 140);
    }
    const explicitFail = Boolean(
      parsedJson?.status === false ||
      parsedJson?.success === false ||
      parsedJson?.ok === false ||
      (typeof parsedJson?.status === 'string' && /^(error|fail|false)$/i.test(parsedJson.status)) ||
      /chưa đủ thời gian|chua du thoi gian|vui lòng đợi|vui long doi|please wait|cooldown|too fast|quá nhanh/i.test(msg)
    );
    const rotated = Boolean(res.ok && !explicitFail);
    if (!rotated) {
      const mWait = msg.match(/(\d{1,4})\s*(?:giây|giay|seconds|sec|s\b)/i);
      const remainSec = mWait ? Math.max(5, Math.min(480, Number(mWait[1]) + 2)) : 0;
      return {
        rotated: false,
        reason: remainSec > 0 ? 'provider_cooldown' : 'provider_rejected',
        remainSec,
        httpStatus: res.status,
        providerHost,
        upstream: fwd?.upstream || maskProxyUpstream(entry?.rawProxy),
        message: msg,
      };
    }
    if (entry) entry.lastRotatedAt = Date.now();
    await sleep(4500);
    return { rotated: true, httpStatus: res.status, providerHost, upstream: fwd?.upstream || maskProxyUpstream(entry?.rawProxy), message: msg };
  } catch (err) {
    return { rotated: false, providerHost, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

async function startProxyForwarderForSlot(localProxyPort, proxyEntry, proxyType = 'socks5', proxyIdx = 0) {
  const proxyStr = typeof proxyEntry === 'string' ? proxyEntry : String(proxyEntry?.rawProxy || '');
  const changeIpUrl = typeof proxyEntry === 'string' ? '' : String(proxyEntry?.changeIpUrl || '');
  const existing = poolForwarders.get(localProxyPort);
  if (existing?.proc && !existing.proc.killed && existing.proc.stdin && !existing.proc.stdin.destroyed) {
    if (!proxyStr) {
      try { existing.proc.kill(); } catch {}
      poolForwarders.delete(localProxyPort);
      return null;
    }
    // Hot-swap upstream proxy in-place via stdin (zero EADDRINUSE, zero Chrome restart!)
    try {
      existing.proc.stdin.write(JSON.stringify({ type: proxyType, proxy: proxyStr }) + '\n');
      existing.upstream = maskProxyUpstream(proxyStr);
      existing.type = proxyType;
      existing.proxyIdx = proxyIdx;
      existing.changeIpUrl = changeIpUrl;
      await sleep(150);
      return existing;
    } catch {
      try { existing.proc.kill(); } catch {}
      poolForwarders.delete(localProxyPort);
    }
  } else if (existing?.proc) {
    try { existing.proc.kill(); } catch {}
    poolForwarders.delete(localProxyPort);
    await sleep(250);
  }
  if (!proxyStr) return null;
  const fwdScript = path.join(__dirname, 'proxy-forwarder.mjs');
  const child = spawn(process.execPath, [fwdScript], {
    env: {
      ...process.env,
      KZ_UPSTREAM_TYPE: proxyType,
      KZ_UPSTREAM_PROXY: proxyStr,
      KZ_LOCAL_PORT: String(localProxyPort),
    },
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  const meta = {
    proc: child,
    upstream: maskProxyUpstream(proxyStr),
    type: proxyType,
    localPort: localProxyPort,
    proxyIdx,
    changeIpUrl,
  };
  poolForwarders.set(localProxyPort, meta);
  child.on('exit', () => {
    if (poolForwarders.get(localProxyPort)?.proc === child) {
      poolForwarders.delete(localProxyPort);
    }
  });
  await sleep(500);
  return meta;
}

async function rotateProxyForSlot(slotIdx, baseLocalProxyPort = 19224) {
  if (proxyPoolList.length > 1) {
    const localPort = baseLocalProxyPort + slotIdx;
    const cur = poolForwarders.get(localPort);
    const nextIdx = ((cur?.proxyIdx ?? slotIdx) + 1) % proxyPoolList.length;
    const nextEntry = proxyPoolList[nextIdx];
    const meta = await startProxyForwarderForSlot(localPort, nextEntry, proxyPoolType, nextIdx);
    const igPort = 9224 + slotIdx;
    const curMode = igPortModeMap.get(igPort);
    if (curMode && meta) {
      igPortModeMap.set(igPort, { ...curMode, proxyUpstream: meta.upstream });
    }
    return meta;
  }
  // Single proxy with a Change-IP link (e.g. ZiOProxy/ZingProxy/XProxy): call its rotate URL directly!
  const urlRes = await triggerChangeIpUrlForSlot(slotIdx, { force: true, baseLocalProxyPort });
  if (urlRes.rotated) {
    return { upstream: `${urlRes.upstream || 'proxy'} (IP mới via ${urlRes.providerHost})`, viaChangeIpUrl: true };
  }
  return null;
}

async function ensurePoolSlotsRunning({ baseIgPort = 9224, concurrency = 1, headless = true, proxiesText = '', proxyType = '' }) {
  const proxies = parseProxyPoolLines(proxiesText);
  const explicitType = String(proxyType || '').trim().toLowerCase();
  const pType = explicitType === 'http' ? 'http' : explicitType === 'socks5' ? 'socks5' : (proxyPoolType || 'socks5');
  if (explicitType) {
    proxyPoolType = pType;
  }
  if (proxies.length > 0) {
    proxyPoolList = proxies;
    try {
      saveProxyConfigToDisk({
        proxiesText: String(proxiesText || '').trim(),
        proxyType: pType,
        poolConcurrency: String(concurrency || savedProxyConfig.poolConcurrency || 1),
      });
    } catch {
      // ignore local disk persistence error
    }
  }

  const launched = [];
  for (let i = 0; i < concurrency; i++) {
    const slotPort = baseIgPort + i;
    const localProxyPort = 19224 + i;
    let proxyUpstream = '';
    let useLocalProxyPort = null;

    const existingFwd = poolForwarders.get(localProxyPort);
    const effectiveList = proxies.length > 0 ? proxies : proxyPoolList;
    if (proxies.length === 0 && !explicitType && existingFwd?.proc && !existingFwd.proc.killed) {
      proxyUpstream = existingFwd.upstream || '';
      useLocalProxyPort = localProxyPort;
    } else if (effectiveList.length > 0) {
      const proxyIdx = i % effectiveList.length;
      const fwd = await startProxyForwarderForSlot(localProxyPort, effectiveList[proxyIdx], pType, proxyIdx);
      if (fwd) {
        proxyUpstream = fwd.upstream;
        useLocalProxyPort = localProxyPort;
      }
    }
    const resSlot = await launchChromeIgSlot({
      igPort: slotPort,
      headless,
      localProxyPort: useLocalProxyPort,
      proxyUpstream,
    });
    if (!resSlot.alreadyRunning) {
      const readyTabs = await waitForCdpReady(slotPort, 15000);
      if (readyTabs.length === 0) {
        throw new Error(
          `Không bật được cổng debug ${slotPort} sau 15s (trình duyệt: ${resSlot.chromePath || findChromeBinary() || 'không rõ'}). Hãy thử tắt phần mềm chặn / bỏ tích "Chạy ẩn" hoặc bấm "Tắt toàn bộ Pool IG" rồi thử lại.`
        );
      }
    }
    launched.push(resSlot);
  }
  return launched;
}

async function stopChromePort(port) {
  const key = `chrome-${port}`;
  const proc = activeProcs.get(key);
  if (proc) {
    try { proc.kill(); } catch {}
    activeProcs.delete(key);
  }
  try {
    const verRes = await fetch(`http://127.0.0.1:${port}/json/version`);
    if (verRes.ok) {
      const ver = await verRes.json();
      if (ver?.webSocketDebuggerUrl) {
        const ws = new WebSocket(ver.webSocketDebuggerUrl);
        await new Promise((resolve) => {
          const t = setTimeout(resolve, 2500);
          ws.onopen = () => {
            ws.send(JSON.stringify({ id: 1, method: 'Browser.close', params: {} }));
            setTimeout(() => { clearTimeout(t); try { ws.close(); } catch {} resolve(); }, 350);
          };
          ws.onerror = () => { clearTimeout(t); resolve(); };
        });
      }
    }
  } catch {
    // already closed
  }
  igPortModeMap.delete(port);
}

function isBundledChromium(chromePath) {
  return String(chromePath || '').toLowerCase().includes('chromium');
}

function clearStaleProfileLocks(profileDir) {
  for (const name of ['SingletonLock', 'SingletonSocket', 'SingletonCookie']) {
    const p = path.join(profileDir, name);
    if (fs.existsSync(p)) {
      try { fs.unlinkSync(p); } catch {}
    }
  }
}

async function launchChromeIgSlot({ igPort, headless = true, localProxyPort = null, proxyUpstream = '' }) {
  const chromePath = findChromeBinary();
  if (!chromePath) throw new Error('Không tìm thấy Chrome/Chromium trên máy.');

  const existing = await listCdpTabs(igPort);
  if (existing.length > 0) {
    return {
      alreadyRunning: true,
      igPort,
      chromePath,
      headless: Boolean(igPortModeMap.get(igPort)?.headless),
      localProxyPort: igPortModeMap.get(igPort)?.localProxyPort || localProxyPort,
      proxyUpstream: igPortModeMap.get(igPort)?.proxyUpstream || proxyUpstream,
    };
  }

  const profileDir = path.join(PROFILES_ROOT, `chrome-${igPort}`);
  fs.mkdirSync(profileDir, { recursive: true });
  clearStaleProfileLocks(profileDir);

  const args = [
    `--remote-debugging-port=${igPort}`,
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-popup-blocking',
    '--window-size=1366,820',
  ];
  if (isBundledChromium(chromePath) || headless) {
    args.push('--no-sandbox', '--disable-dev-shm-usage');
  }
  if (headless) {
    args.push('--headless=new', '--disable-gpu');
  } else {
    args.push(`--load-extension=${EXTENSION_DIR}`);
  }
  if (localProxyPort) {
    args.push(
      `--proxy-server=http://127.0.0.1:${localProxyPort}`,
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--disable-quic'
    );
  }
  args.push('https://www.instagram.com/', 'https://business.facebook.com/business/loginpage/');

  const child = spawn(chromePath, args, { detached: true, stdio: 'ignore' });
  child.unref();
  activeProcs.set(`chrome-${igPort}`, child);
  igPortModeMap.set(igPort, { headless, localProxyPort, proxyUpstream });
  return { alreadyRunning: false, igPort, chromePath, headless, pid: child.pid, localProxyPort, proxyUpstream };
}

function findChromeBinary() {
  const candidates = [
    process.env.KZ_CHROME_PATH,
    path.resolve(__dirname, '..', 'chromium', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function sendJson(res, req, status, payload) {
  const origin = req.headers.origin || '';
  if (ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) reject(new Error('Payload quá lớn'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('JSON không hợp lệ'));
      }
    });
    req.on('error', reject);
  });
}

async function runJobQueue(job) {
  job.status = 'running';
  job.startedAt = new Date().toISOString();

  // Simple async mutex to serialize Via Chrome port access when multiple IG workers run concurrently
  let viaLockTail = Promise.resolve();
  const withViaLock = (fn) => {
    const next = viaLockTail.then(fn, fn);
    viaLockTail = next.catch(() => {});
    return next;
  };

  // Determine safe concurrency:
  // - Mode 1 (reg_bm3_from_ig): 1..5 parallel Chrome IG ports (baseIgPort + slot)
  // - Mode 3 (share_bm_graph_api) in direct_api + autoAccept=false: up to 3 parallel HTTP workers
  // - Other modes (single Via Chrome port): 1 sequential worker
  const requestedConcurrency = Math.max(1, Math.min(5, Number(job.options.concurrency || 1)));
  let workerCount = 1;
  if (job.mode === 'reg_bm3_from_ig') {
    workerCount = Math.min(requestedConcurrency, job.items.length);
  } else if (job.mode === 'share_bm_graph_api' && job.options.sourceAuthMode === 'direct_api' && !job.options.autoAcceptOnReceiver) {
    workerCount = Math.min(Math.min(requestedConcurrency, 3), job.items.length);
  }

  let cursor = 0;
  const baseIgPort = Number(job.options.igPort || 9224);

  const runWorkerSlot = async (slotIdx) => {
    const slotIgPort = baseIgPort + slotIdx;
    while (true) {
      const idx = cursor++;
      if (idx >= job.items.length) break;
      const item = job.items[idx];
      if (job.stopRequested) {
        item.status = 'skipped';
        continue;
      }

      item.status = 'running';
      item.startedAt = new Date().toISOString();
      const slotTag = workerCount > 1 ? `[W${slotIdx + 1}:${slotIgPort}] ` : '';
      const log = (msg) => {
        const line = `[${new Date().toLocaleTimeString('vi-VN')}] ${slotTag}[${item.username || `#${idx + 1}`}] ${msg}`;
        job.logs.push(line);
        if (job.logs.length > 600) job.logs.shift();
        item.lastMessage = msg;
      };

      let attempts = 0;
      const slotHasChangeIpUrl = Boolean(poolForwarders.get(19224 + slotIdx)?.changeIpUrl || proxyPoolList[slotIdx % Math.max(1, proxyPoolList.length)]?.changeIpUrl);
      const maxAttempts = job.mode === 'reg_bm3_from_ig' && (proxyPoolList.length > 1 || slotHasChangeIpUrl) ? 2 : 1;

      while (attempts < maxAttempts) {
        attempts++;
        try {
          const runtimeOpts = {
            ...job.options,
            igPort: job.mode === 'reg_bm3_from_ig' ? slotIgPort : job.options.igPort,
            _viaPassword: job._viaPassword || '',
            _sourceRawLine: job._sourceRawLine || '',
            _sourceCookie: job._sourceCookie || '',
            _sourceToken: job._sourceToken || '',
            _withViaLock: withViaLock,
          };
          let res;
          if (job.mode === 'reg_bm3_from_ig') {
            res = await runRegBm3FromIg(item._account, runtimeOpts, log);
          } else if (job.mode === 'share_bm_graph_api') {
            res = await runAutoShareBmGraphApi(item._bm, runtimeOpts, log);
          } else if (job.mode === 'claim_bm_vault') {
            res = await runClaimVaultBm(item._vault, runtimeOpts, log);
          } else {
            res = await runSpawnTkqcIntoBm(item._account, runtimeOpts, log);
          }
          item.status = res.status || 'success';
          item.bmId = res.bmId || item.bmId || '';
          item.bmName = res.bmName || item.bmName || '';
          item.creationLimit = res.creationLimit || item.creationLimit || '';
          item.adAccountId = res.adAccountId || item.adAccountId || '';
          item.inviteEmail = res.inviteEmail || item.inviteEmail || '';
          item.inviteUrl = res.inviteUrl || item.inviteUrl || '';
          item.vaultId = res.vaultId || item.vaultId || null;
          item.error = '';
          item.finishedAt = new Date().toISOString();
          break;
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          const isRateLimit = /429|please wait|rate.?limit|few minutes|throttle/i.test(errMsg);
          if (isRateLimit && attempts < maxAttempts) {
            const rotated = await rotateProxyForSlot(slotIdx, 19224);
            if (rotated) {
              log(`Gặp 429/Rate-Limit — đã tự xoay Proxy slot W${slotIdx + 1} sang ${rotated.upstream} và thử lại lần ${attempts + 1}...`);
              await sleep(2500);
              continue;
            }
          }
          log(`LỖI: ${errMsg}`);
          item.status = 'error';
          item.error = errMsg;
          item.finishedAt = new Date().toISOString();
          break;
        }
      }

      if (cursor < job.items.length && !job.stopRequested) {
        const rotateEverySec = Number(job.options.rotateIntervalSec || 0);
        const strictOneIp = Boolean(job.options.strictOneIpPerAcc);
        const waitCancellable = async (totalSec, label) => {
          const secs = Math.max(1, Math.ceil(totalSec));
          log(`${label} (${secs}s)...`);
          for (let rem = secs; rem > 0; rem--) {
            if (job.stopRequested) return false;
            if (rem < secs && rem % 60 === 0) {
              log(`Chế độ 1 IP / 1 IG: Còn ${rem}s để xoay IP mới...`);
            }
            await sleep(1000);
          }
          return !job.stopRequested;
        };

        if (job.mode === 'reg_bm3_from_ig' && rotateEverySec > 0 && slotHasChangeIpUrl) {
          let rot = await triggerChangeIpUrlForSlot(slotIdx, { force: false, minIntervalSec: rotateEverySec, baseLocalProxyPort: 19224 });

          // Strict 1 IP / 1 IG: wait remaining local or provider cooldown, then rotate to a guaranteed fresh IP
          if (!rot.rotated && strictOneIp && (rot.reason === 'cooldown' || rot.reason === 'provider_cooldown')) {
            const waitSec = Math.max(5, Number(rot.remainSec || rotateEverySec));
            const reasonTxt = rot.reason === 'provider_cooldown'
              ? `Nhà cung cấp Proxy (${rot.providerHost || 'API'}) báo còn cooldown`
              : 'Chế độ 1 IP / 1 IG: Chờ đủ cooldown đổi IP mới trước acc tiếp theo';
            const okWaited = await waitCancellable(waitSec, reasonTxt);
            if (okWaited && !job.stopRequested) {
              rot = await triggerChangeIpUrlForSlot(slotIdx, { force: true, baseLocalProxyPort: 19224 });
              if (!rot.rotated && rot.reason === 'provider_cooldown' && rot.remainSec > 0) {
                const okWaited2 = await waitCancellable(rot.remainSec, 'Chờ thêm cooldown từ Proxy API để xoay IP');
                if (okWaited2 && !job.stopRequested) {
                  rot = await triggerChangeIpUrlForSlot(slotIdx, { force: true, baseLocalProxyPort: 19224 });
                }
              }
            }
          }

          if (rot.rotated) {
            const ipInfo = await checkExitIpViaLocalForwarder(19224 + slotIdx, 7000).catch(() => null);
            const ipTag = ipInfo?.ok && ipInfo.ip
              ? ` → IP mới: ${ipInfo.ip} (${ipInfo.isp || 'ISP'}, ${ipInfo.countryCode || '?'}${ipInfo.cleanResidential ? ' · Dân cư sạch' : ''})`
              : '';
            log(`Đã tự động đổi IP mới (${rot.providerHost})${ipTag}.`);
          } else if (strictOneIp && !job.stopRequested && rot.message) {
            log(`Cảnh báo đổi IP (${rot.providerHost || 'Proxy'}): ${rot.message} — tiếp tục acc tiếp theo.`);
          }
        }
        if (!job.stopRequested) {
          const delaySec = Math.max(2, Number(job.options.delaySec || 5));
          log(`Nghỉ ${delaySec}s trước mục tiếp theo...`);
          await sleep(delaySec * 1000);
        }
      }
    }
  };

  try {
    if (workerCount > 1) {
      job.logs.push(`[${new Date().toLocaleTimeString('vi-VN')}] Kích hoạt chạy song song ${workerCount} luồng Worker (${baseIgPort}..${baseIgPort + workerCount - 1}).`);
    }
    await Promise.all(Array.from({ length: workerCount }, (_, s) => runWorkerSlot(s)));
  } finally {
    // Wipe all RAM-only credentials immediately once batch finishes/stops
    job._viaPassword = '';
    job._sourceRawLine = '';
    job._sourceCookie = '';
    job._sourceToken = '';
  }

  job.status = job.stopRequested ? 'stopped' : 'completed';
  job.finishedAt = new Date().toISOString();
}

function serializeJob(job) {
  return {
    id: job.id,
    mode: job.mode,
    status: job.status,
    options: job.options,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    logs: job.logs,
    items: job.items.map(({ _account, _bm, _vault, ...rest }) => rest),
  };
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    sendJson(res, req, 204, {});
    return;
  }

  const parsedUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const urlPath = parsedUrl.pathname;

  if (req.method === 'GET' && urlPath === '/health') {
    const viaPort = Number(parsedUrl.searchParams.get('viaPort') || 9222);
    const receiverPort = Number(parsedUrl.searchParams.get('receiverPort') || 9223);
    const igPort = Number(parsedUrl.searchParams.get('igPort') || 9224);
    const poolPorts = [igPort, igPort + 1, igPort + 2, igPort + 3, igPort + 4];
    const [viaTabs, receiverTabs, ...poolTabsList] = await Promise.all([
      listCdpTabs(viaPort),
      listCdpTabs(receiverPort),
      ...poolPorts.map((p) => listCdpTabs(p)),
    ]);
    const igTabs = poolTabsList[0] || [];
    const poolStatus = poolPorts.map((p, idx) => {
      const tabs = poolTabsList[idx] || [];
      const meta = igPortModeMap.get(p) || {};
      const fwd = poolForwarders.get(19224 + idx);
      return {
        slot: idx + 1,
        port: p,
        connected: tabs.length > 0,
        tabCount: tabs.length,
        headless: Boolean(meta.headless),
        localProxyPort: fwd?.localPort || meta.localProxyPort || null,
        proxyUpstream: fwd?.upstream || meta.proxyUpstream || '',
        hasChangeIpUrl: Boolean(fwd?.changeIpUrl),
      };
    });
    const mailCfg = loadRunnerMailConfig();
    const detectedChrome = findChromeBinary();
    const browserEngine = detectedChrome
      ? detectedChrome.toLowerCase().includes('chromium')
        ? 'Chromium 159 (Bundled)'
        : 'System Chrome'
      : 'None';
    sendJson(res, req, 200, {
      ok: true,
      service: 'kenzious-v2-runner',
      version: WORKER_VERSION,
      supportsHotUpdate: true,
      chromeFound: Boolean(detectedChrome),
      browserEngine,
      activeCount: activeProcs.size,
      activeIds: Array.from(activeProcs.keys()),
      cdp: {
        viaPort,
        viaConnected: viaTabs.length > 0,
        viaTabCount: viaTabs.length,
        receiverPort,
        receiverConnected: receiverTabs.length > 0,
        receiverTabCount: receiverTabs.length,
        igPort,
        igConnected: igTabs.length > 0,
        igTabCount: igTabs.length,
        igHeadless: Boolean(igPortModeMap.get(igPort)?.headless),
        poolOnlineCount: poolStatus.filter((x) => x.connected).length,
      },
      pool: poolStatus,
      proxyPoolCount: proxyPoolList.length,
      proxyForwarder: currentProxyMeta ? { running: Boolean(proxyProc), ...currentProxyMeta } : { running: false },
      cloudMail: {
        configured: Boolean(mailCfg.runnerApiKey),
        domain: mailCfg.mailDomain,
        mailMode: mailCfg.mailMode || 'cloud',
        mailPrefix: mailCfg.mailPrefix || 'kzbm',
        username: mailCfg.username || '',
      },
      runningJobs: Array.from(jobs.values()).filter((j) => j.status === 'running').length,
    });
    return;
  }

  // Auto-Pair Cloud Mail & BM3 Vault config from authenticated https://v2.kenzious.com session (strict Origin check)
  if (req.method === 'POST' && urlPath === '/config/pair') {
    try {
      const origin = req.headers.origin || '';
      if (!ALLOWED_ORIGINS.has(origin)) {
        sendJson(res, req, 403, { ok: false, error: 'Origin không được phép ghép nối cấu hình.' });
        return;
      }
      const body = await readBody(req);
      const saved = saveRunnerMailConfig({
        apiBase: body.apiBase || 'https://v2.kenzious.com/api/v1',
        runnerApiKey: body.runnerApiKey || '',
        mailDomain: body.mailDomain || 'kenzious.com',
        mailMode: body.mailMode || 'cloud',
        mailPrefix: body.mailPrefix || 'kzbm',
        username: body.username || '',
      });
      console.log(`[Kenzious V2 Runner] Auto-Paired user=${saved.username || 'owner'} mode=${saved.mailMode} (@${saved.mailDomain}) successfully!`);
      sendJson(res, req, 200, {
        ok: true,
        cloudMail: {
          configured: true,
          domain: saved.mailDomain,
          mailMode: saved.mailMode,
          mailPrefix: saved.mailPrefix,
          username: saved.username,
        },
      });
    } catch (err) {
      sendJson(res, req, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  // Fast Hot-Update (~50KB): downloads SHA-256 verified runner/*.mjs from https://v2.kenzious.com/downloads/worker-hotfix.json
  // and exits with code 42 so Kenzious-Worker.exe immediately respawns the updated Worker in ~1.5s (no 216MB reinstall needed!)
  if (req.method === 'POST' && urlPath === '/self-update') {
    try {
      const origin = req.headers.origin || '';
      if (origin && !ALLOWED_ORIGINS.has(origin)) {
        sendJson(res, req, 403, { ok: false, error: 'Origin không được phép kích hoạt cập nhật Worker.' });
        return;
      }
      const runningCount = Array.from(jobs.values()).filter((j) => j.status === 'running').length;
      if (runningCount > 0) {
        sendJson(res, req, 409, { ok: false, error: 'Đang có Job chạy — hãy đợi xong hoặc bấm Dừng rồi cập nhật.' });
        return;
      }

      const mRes = await fetch(`${HOTFIX_MANIFEST_URL}?t=${Date.now()}`);
      if (!mRes.ok) {
        throw new Error(`Không tải được manifest cập nhật (HTTP ${mRes.status}).`);
      }
      const manifest = await mRes.json();
      const targetVersion = String(manifest?.version || '').trim();
      const files = Array.isArray(manifest?.files) ? manifest.files : [];
      if (!targetVersion || files.length === 0) {
        throw new Error('Manifest cập nhật không hợp lệ hoặc trống.');
      }

      const downloaded = [];
      for (const f of files) {
        const name = String(f?.name || '').trim();
        const expectedSha = String(f?.sha256 || '').trim().toLowerCase();
        if (!HOTFIX_ALLOWED_FILES.has(name) || !/^[a-f0-9]{64}$/.test(expectedSha)) {
          throw new Error(`Tệp cập nhật không nằm trong danh sách cho phép: ${name}`);
        }
        const fileUrl = `https://v2.kenzious.com/downloads/runner-files/${encodeURIComponent(name)}?v=${encodeURIComponent(targetVersion)}`;
        const fRes = await fetch(fileUrl);
        if (!fRes.ok) {
          throw new Error(`Không tải được ${name} (HTTP ${fRes.status}).`);
        }
        const buf = Buffer.from(await fRes.arrayBuffer());
        const actualSha = crypto.createHash('sha256').update(buf).digest('hex');
        if (actualSha !== expectedSha) {
          throw new Error(`Sai mã kiểm tra SHA-256 cho ${name} — đã hủy cập nhật để đảm bảo an toàn.`);
        }
        downloaded.push({ name, buf });
      }

      for (const item of downloaded) {
        const dest = path.join(__dirname, item.name);
        const tmp = `${dest}.hotfix.tmp`;
        fs.writeFileSync(tmp, item.buf);
        fs.renameSync(tmp, dest);
      }

      console.log(`[Kenzious V2 Runner] Hot-updated ${WORKER_VERSION} -> ${targetVersion} (${downloaded.length} files). Restarting...`);
      sendJson(res, req, 200, {
        ok: true,
        oldVersion: WORKER_VERSION,
        newVersion: targetVersion,
        notes: String(manifest?.notes || ''),
        updatedFiles: downloaded.map((d) => d.name),
        restarting: true,
      });

      setTimeout(() => {
        try { server.close(); } catch {}
        cleanupChildren();
        process.exit(42);
      }, 350);
    } catch (err) {
      sendJson(res, req, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  // Read-only BM list from any Chrome Via port via Graph API (cookie-bound EAAG, in-memory only)
  if (req.method === 'GET' && urlPath === '/cdp/bms') {
    try {
      const port = Number(parsedUrl.searchParams.get('port') || 9222);
      const data = await listBmsOnPort(port);
      sendJson(res, req, 200, { ok: true, ...data });
    } catch (err) {
      sendJson(res, req, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  // 100% Pure HTTP API BM list loader using RAM-only Cookie + EAAG token (ZERO Chrome windows required)
  if (req.method === 'POST' && urlPath === '/cdp/bms-direct') {
    try {
      const body = await readBody(req);
      const data = await listBmsDirectApi({
        rawLine: body.rawLine || '',
        cookie: body.cookie || '',
        token: body.token || '',
      });
      sendJson(res, req, 200, { ok: true, ...data });
    } catch (err) {
      sendJson(res, req, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  // Read/Save persistent Proxy Pool + Change-IP keys on local disk (strict Origin check)
  if (urlPath === '/config/proxies' && (req.method === 'GET' || req.method === 'POST')) {
    try {
      const origin = req.headers.origin || '';
      if (origin && !ALLOWED_ORIGINS.has(origin)) {
        sendJson(res, req, 403, { ok: false, error: 'Origin không được phép truy cập cấu hình Proxy.' });
        return;
      }
      if (req.method === 'GET') {
        const cfg = loadSavedProxyConfig();
        sendJson(res, req, 200, { ok: true, config: cfg, activeCount: parseProxyPoolLines(cfg.proxiesText).length });
        return;
      }
      const body = await readBody(req);
      const saved = saveProxyConfigToDisk({
        proxiesText: body.proxiesText ?? '',
        proxyType: body.proxyType || 'http',
        poolConcurrency: body.poolConcurrency ?? savedProxyConfig.poolConcurrency,
        rotateIntervalSec: body.rotateIntervalSec ?? savedProxyConfig.rotateIntervalSec,
        strictOneIpPerAcc: body.strictOneIpPerAcc !== undefined ? Boolean(body.strictOneIpPerAcc) : savedProxyConfig.strictOneIpPerAcc,
      });
      // If forwarder slots are already running and applyNow is true, hot-swap them seamlessly
      let appliedSlots = 0;
      if (body.applyNow && proxyPoolList.length > 0 && poolForwarders.size > 0) {
        for (const [localPort] of poolForwarders.entries()) {
          const sIdx = localPort - 19224;
          if (sIdx < 0) continue;
          const pIdx = sIdx % proxyPoolList.length;
          const meta = await startProxyForwarderForSlot(localPort, proxyPoolList[pIdx], proxyPoolType, pIdx);
          if (meta) {
            appliedSlots++;
            const igPort = 9224 + sIdx;
            const curMode = igPortModeMap.get(igPort);
            if (curMode) igPortModeMap.set(igPort, { ...curMode, proxyUpstream: meta.upstream });
          }
        }
      }
      sendJson(res, req, 200, {
        ok: true,
        config: saved,
        activeCount: proxyPoolList.length,
        appliedSlots,
      });
    } catch (err) {
      sendJson(res, req, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  // Live Exit IP check via running local forwarder(s)
  if (req.method === 'POST' && urlPath === '/browser/check-ip') {
    try {
      const origin = req.headers.origin || '';
      if (origin && !ALLOWED_ORIGINS.has(origin)) {
        sendJson(res, req, 403, { ok: false, error: 'Origin không được phép kiểm tra IP.' });
        return;
      }
      const body = await readBody(req);
      const targetPorts = body.slotIdx !== undefined && body.slotIdx !== null
        ? [19224 + Number(body.slotIdx)]
        : Array.from(poolForwarders.keys());
      if (targetPorts.length === 0) {
        sendJson(res, req, 400, { ok: false, error: 'Chưa có luồng Proxy nào đang bật để kiểm tra IP thật.' });
        return;
      }
      const results = [];
      for (const lp of targetPorts) {
        const fwd = poolForwarders.get(lp);
        if (!fwd) continue;
        const info = await checkExitIpViaLocalForwarder(lp, 9000);
        results.push({
          slot: lp - 19224 + 1,
          localProxyPort: lp,
          upstream: fwd.upstream || '',
          type: fwd.type || proxyPoolType,
          ...info,
        });
      }
      sendJson(res, req, 200, { ok: true, results });
    } catch (err) {
      sendJson(res, req, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  // Manual 1-click IP rotation via attached Change-IP links (ZiOProxy / ZingProxy / XProxy / ...)
  if (req.method === 'POST' && urlPath === '/browser/rotate-ip') {
    try {
      const origin = req.headers.origin || '';
      if (origin && !ALLOWED_ORIGINS.has(origin)) {
        sendJson(res, req, 403, { ok: false, error: 'Origin không được phép đổi IP.' });
        return;
      }
      const body = await readBody(req);
      const targetSlots = body.slotIdx !== undefined && body.slotIdx !== null
        ? [Number(body.slotIdx)]
        : Array.from(poolForwarders.keys()).map((p) => p - 19224).filter((i) => i >= 0);
      if (targetSlots.length === 0) {
        sendJson(res, req, 400, { ok: false, error: 'Chưa có luồng Proxy nào đang bật để đổi IP.' });
        return;
      }
      const results = [];
      for (const sIdx of targetSlots) {
        const r = await triggerChangeIpUrlForSlot(sIdx, { force: true, baseLocalProxyPort: 19224 });
        let ipInfo = null;
        if (r.rotated) {
          ipInfo = await checkExitIpViaLocalForwarder(19224 + sIdx, 8000);
        }
        results.push({ slot: sIdx + 1, ...r, ipInfo });
      }
      const okCount = results.filter((r) => r.rotated).length;
      if (okCount === 0) {
        sendJson(res, req, 400, { ok: false, error: results[0]?.error || 'Chưa dán |Link_đổi_IP vào cuối dòng proxy (ví dụ: host:port:user:pass|https://api.zingproxy.com/open/change-ip/...).', results });
        return;
      }
      sendJson(res, req, 200, { ok: true, rotatedCount: okCount, results });
    } catch (err) {
      sendJson(res, req, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  // Stop Chrome IG instance on a specific debug port (so user can switch Headless <-> Visible cleanly)
  if (req.method === 'POST' && urlPath === '/browser/stop-ig') {
    try {
      const body = await readBody(req);
      const igPort = Number(body.igPort || 9224);
      await stopChromePort(igPort);
      await sleep(700);
      sendJson(res, req, 200, { ok: true, igPort, stopped: true });
    } catch (err) {
      sendJson(res, req, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  // Launch Multi-Worker Chrome IG Pool (1..5 isolated Headless/Visible Chrome ports + rotating Proxy Pool forwarders)
  if (req.method === 'POST' && urlPath === '/browser/launch-pool') {
    try {
      const body = await readBody(req);
      const baseIgPort = Number(body.baseIgPort || body.igPort || 9224);
      const concurrency = Math.max(1, Math.min(5, Number(body.concurrency || 3)));
      const headless = body.headless !== false;
      const launched = await ensurePoolSlotsRunning({
        baseIgPort,
        concurrency,
        headless,
        proxiesText: body.proxiesText || body.proxy || '',
        proxyType: body.proxyType || 'socks5',
      });
      sendJson(res, req, 200, {
        ok: true,
        concurrency,
        headless,
        proxyPoolCount: proxyPoolList.length,
        slots: launched,
      });
    } catch (err) {
      sendJson(res, req, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  // One-click launcher for Chrome Via Facebook debug port (9222 / 9223) — no PowerShell command needed for staff!
  if (req.method === 'POST' && urlPath === '/browser/launch-via') {
    try {
      const body = await readBody(req);
      const viaPort = Number(body.viaPort || 9222);
      const chromePath = findChromeBinary();
      if (!chromePath) {
        sendJson(res, req, 500, { ok: false, error: 'Không tìm thấy Chrome/Edge trên máy.' });
        return;
      }
      const existing = await listCdpTabs(viaPort);
      if (existing.length > 0) {
        sendJson(res, req, 200, { ok: true, alreadyRunning: true, viaPort, tabCount: existing.length });
        return;
      }
      const profileDir = path.join(PROFILES_ROOT, `via-${viaPort}`);
      fs.mkdirSync(profileDir, { recursive: true });
      clearStaleProfileLocks(profileDir);
      const args = [
        `--remote-debugging-port=${viaPort}`,
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        ...(isBundledChromium(chromePath) ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
        `--load-extension=${EXTENSION_DIR}`,
        'https://www.facebook.com/',
        'https://business.facebook.com/',
      ];
      const child = spawn(chromePath, args, { detached: true, stdio: 'ignore' });
      child.unref();
      activeProcs.set(`via-${viaPort}`, child);
      await waitForCdpReady(viaPort, 10000);
      sendJson(res, req, 200, { ok: true, alreadyRunning: false, viaPort, pid: child.pid, profileDir });
    } catch (err) {
      sendJson(res, req, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  // Stop all Multi-Worker Chrome IG Pool instances + pool proxy forwarders cleanly
  if (req.method === 'POST' && urlPath === '/browser/stop-pool') {
    try {
      const body = await readBody(req);
      const baseIgPort = Number(body.baseIgPort || body.igPort || 9224);
      const count = Math.max(1, Math.min(5, Number(body.count || 5)));
      for (let i = 0; i < count; i++) {
        await stopChromePort(baseIgPort + i);
        const fwd = poolForwarders.get(19224 + i);
        if (fwd?.proc) {
          try { fwd.proc.kill(); } catch {}
          poolForwarders.delete(19224 + i);
        }
      }
      await sleep(700);
      sendJson(res, req, 200, { ok: true, stoppedCount: count });
    } catch (err) {
      sendJson(res, req, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  // Launch Chrome IG on dedicated debug port (default 9224) + optional Headless (--headless=new) + SOCKS5/HTTP forwarder
  if (req.method === 'POST' && urlPath === '/browser/launch-ig') {
    try {
      const body = await readBody(req);
      const igPort = Number(body.igPort || 9224);
      const headless = Boolean(body.headless);
      const proxyStr = String(body.proxy || '').trim();
      const proxyType = String(body.proxyType || 'socks5').toLowerCase() === 'http' ? 'http' : 'socks5';
      const localProxyPort = Number(body.localProxyPort || 19224);

      const chromePath = findChromeBinary();
      if (!chromePath) {
        sendJson(res, req, 500, { ok: false, error: 'Không tìm thấy Chrome/Edge trên máy.' });
        return;
      }

      if (proxyStr) {
        if (proxyProc) {
          try { proxyProc.kill(); } catch {}
          proxyProc = null;
        }
        const fwdScript = path.join(__dirname, 'proxy-forwarder.mjs');
        proxyProc = spawn(process.execPath, [fwdScript], {
          env: {
            ...process.env,
            KZ_UPSTREAM_TYPE: proxyType,
            KZ_UPSTREAM_PROXY: proxyStr,
            KZ_LOCAL_PORT: String(localProxyPort),
          },
          stdio: 'ignore',
        });
        const hostOnly = proxyStr.split(':').slice(0, 2).join(':');
        currentProxyMeta = { type: proxyType, upstream: hostOnly, localPort: localProxyPort };
        proxyProc.on('exit', () => { proxyProc = null; });
        await sleep(700);
      }

      const existing = await listCdpTabs(igPort);
      if (existing.length > 0) {
        sendJson(res, req, 200, {
          ok: true,
          alreadyRunning: true,
          igPort,
          headless: Boolean(igPortModeMap.get(igPort)?.headless),
          proxyForwarder: currentProxyMeta,
        });
        return;
      }

      const profileDir = path.join(PROFILES_ROOT, `chrome-${igPort}`);
      fs.mkdirSync(profileDir, { recursive: true });
      const args = [
        `--remote-debugging-port=${igPort}`,
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-popup-blocking',
        '--window-size=1366,820',
      ];
      if (headless) {
        args.push('--headless=new', '--disable-gpu');
      } else {
        args.push(`--load-extension=${EXTENSION_DIR}`);
      }
      if (proxyStr) {
        args.push(`--proxy-server=http://127.0.0.1:${localProxyPort}`);
      }
      args.push('https://www.instagram.com/', 'https://business.facebook.com/business/loginpage/');

      const child = spawn(chromePath, args, { detached: true, stdio: 'ignore' });
      child.unref();
      activeProcs.set(`chrome-${igPort}`, child);
      igPortModeMap.set(igPort, { headless });
      await sleep(1800);

      sendJson(res, req, 200, {
        ok: true,
        igPort,
        headless,
        pid: child.pid,
        proxyForwarder: currentProxyMeta,
      });
    } catch (err) {
      sendJson(res, req, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  // Start automated IG -> BM3 (single/multi-worker), IG -> Spawn TKQC, Graph API Auto Share BM, or Claim Vault BM batch job
  if (req.method === 'POST' && urlPath === '/jobs/start') {
    try {
      const body = await readBody(req);
      const mode =
        body.mode === 'spawn_tkqc_into_bm'
          ? 'spawn_tkqc_into_bm'
          : body.mode === 'share_bm_graph_api'
            ? 'share_bm_graph_api'
            : body.mode === 'claim_bm_vault'
              ? 'claim_bm_vault'
              : 'reg_bm3_from_ig';

      let items = [];
      let totalLabel = '';
      if (mode === 'claim_bm_vault') {
        const rawVaults = Array.isArray(body.vaultItems) ? body.vaultItems : [];
        const validVaults = rawVaults
          .map((v) => ({
            vaultId: Number(v.id || v.vaultId || 0),
            bmId: String(v.bm_id || v.bmId || '').trim(),
            bmName: String(v.bm_name || v.bmName || v.bm_id || v.bmId || '').trim(),
            creationLimit: String(v.creation_limit || v.creationLimit || '').trim(),
            adAccountId: String(v.ad_account_id || v.adAccountId || '').trim(),
            inviteEmail: String(v.invite_email || v.inviteEmail || '').trim(),
            inviteUrl: String(v.invite_url || v.inviteUrl || '').trim(),
            mailToken: String(v.mail_token || v.mailToken || '').trim(),
          }))
          .filter((v) => v.bmId && v.inviteUrl);
        if (validVaults.length === 0) {
          sendJson(res, req, 400, { ok: false, error: 'Chưa chọn bản ghi hợp lệ từ Kho BM3 để nhận vào Via.' });
          return;
        }
        totalLabel = `${validVaults.length} BM từ Kho`;
        items = validVaults.map((v, i) => ({
          index: i + 1,
          username: v.bmName || v.bmId,
          uid: v.bmId,
          status: 'pending',
          bmId: v.bmId,
          bmName: v.bmName,
          creationLimit: v.creationLimit,
          adAccountId: v.adAccountId,
          inviteEmail: v.inviteEmail,
          inviteUrl: v.inviteUrl,
          vaultId: v.vaultId,
          lastMessage: 'Đang chờ nhận...',
          error: '',
          _vault: v,
        }));
      } else if (mode === 'share_bm_graph_api') {
        const rawBms = Array.isArray(body.bmItems)
          ? body.bmItems.map((b) => (typeof b === 'string' ? parseBmLine(b) : { bmId: String(b?.bmId || b?.id || '').trim(), bmName: String(b?.bmName || b?.name || b?.id || '').trim() }))
          : String(body.bmIdsText || '').split(/\r?\n/).map(parseBmLine);
        const validBms = rawBms.filter((b) => b && /^\d{8,22}$/.test(b.bmId));
        if (validBms.length === 0) {
          sendJson(res, req, 400, { ok: false, error: 'Chưa chọn hoặc nhập ít nhất 1 BM ID hợp lệ để share.' });
          return;
        }
        totalLabel = `${validBms.length} BM`;
        items = validBms.map((bm, i) => ({
          index: i + 1,
          username: bm.bmName || bm.bmId,
          uid: bm.bmId,
          status: 'pending',
          bmId: bm.bmId,
          bmName: bm.bmName || bm.bmId,
          creationLimit: body.role === 'EMPLOYEE' ? 'EMPLOYEE' : 'ADMIN',
          adAccountId: '',
          inviteEmail: '',
          inviteUrl: '',
          lastMessage: 'Đang chờ...',
          error: '',
          _bm: bm,
        }));
      } else {
        const rawLines = Array.isArray(body.accounts)
          ? body.accounts
          : String(body.accountsText || '').split(/\r?\n/);

        const seenKeys = new Set();
        const parsed = [];
        let skippedDup = 0;
        for (const raw of rawLines) {
          const acc = parseIgLine(raw);
          if (!acc || !acc.cookie) continue;
          const dedupKey = (acc.uid || acc.username || '').toLowerCase();
          if (dedupKey && seenKeys.has(dedupKey)) {
            skippedDup++;
            continue;
          }
          if (dedupKey) seenKeys.add(dedupKey);
          parsed.push(acc);
        }
        if (parsed.length === 0) {
          sendJson(res, req, 400, { ok: false, error: 'Chưa có tài khoản IG hợp lệ (cần có sessionid/ds_user_id trong cookie).' });
          return;
        }
        totalLabel = `${parsed.length} tài khoản IG${skippedDup ? ` (đã lọc bỏ ${skippedDup} dòng trùng)` : ''}`;

        // Auto-start missing Chrome IG Pool slots so staff never hits "port not open" errors!
        const reqConc = mode === 'reg_bm3_from_ig' ? Math.max(1, Math.min(5, Number(body.concurrency || 1))) : 1;
        const needSlots = Math.min(reqConc, parsed.length);
        await ensurePoolSlotsRunning({
          baseIgPort: Number(body.igPort || 9224),
          concurrency: needSlots,
          headless: body.headless !== false,
          proxiesText: body.proxiesText || '',
          proxyType: body.proxyType || '',
        });

        items = parsed.map((acc, i) => ({
          index: i + 1,
          username: acc.username,
          uid: acc.uid,
          status: 'pending',
          bmId: '',
          bmName: '',
          creationLimit: '',
          adAccountId: '',
          inviteEmail: '',
          inviteUrl: '',
          lastMessage: 'Đang chờ...',
          error: '',
          _account: acc,
        }));
      }

      const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const job = {
        id: jobId,
        mode,
        status: 'queued',
        stopRequested: false,
        startedAt: null,
        finishedAt: null,
        _viaPassword: typeof body.viaPassword === 'string' ? body.viaPassword : '',
        _sourceRawLine: typeof body.sourceRawLine === 'string' ? body.sourceRawLine : '',
        _sourceCookie: typeof body.sourceCookie === 'string' ? body.sourceCookie : '',
        _sourceToken: typeof body.sourceToken === 'string' ? body.sourceToken : '',
        options: {
          viaPort: Number(body.viaPort || 9222),
          sourceAuthMode: body.sourceAuthMode === 'direct_api' ? 'direct_api' : 'cdp',
          sourcePort: Number(body.sourcePort || body.viaPort || 9222),
          receiverPort: Number(body.receiverPort || 9223),
          igPort: Number(body.igPort || 9224),
          concurrency: Math.max(1, Math.min(5, Number(body.concurrency || 1))),
          targetBmId: String(body.targetBmId || '').trim(),
          role: body.role === 'EMPLOYEE' ? 'EMPLOYEE' : 'ADMIN',
          autoAcceptOnVia: body.autoAcceptOnVia !== false,
          autoAcceptOnReceiver: body.autoAcceptOnReceiver !== false,
          viaDisplayName: String(body.viaDisplayName || 'Kenzious Admin').trim(),
          hasViaPassword: Boolean(body.viaPassword),
          forceConvertNew: Boolean(body.forceConvertNew),
          skipConvertIfBusiness: Boolean(body.skipConvertIfBusiness),
          delaySec: Math.max(2, Number(body.delaySec || 5)),
          rotateIntervalSec: Math.max(0, Number(body.rotateIntervalSec ?? 420)),
          strictOneIpPerAcc: Boolean(body.strictOneIpPerAcc),
        },
        logs: [`[${new Date().toLocaleTimeString('vi-VN')}] Khởi tạo Job ${jobId} (${mode}${body.sourceAuthMode === 'direct_api' ? ' / Thuần API' : ''}) với ${totalLabel}.`],
        items,
      };

      jobs.set(jobId, job);
      runJobQueue(job).catch((err) => {
        job.status = 'error';
        job.logs.push(`FATAL: ${err instanceof Error ? err.message : String(err)}`);
      });

      sendJson(res, req, 200, { ok: true, job: serializeJob(job) });
    } catch (err) {
      sendJson(res, req, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'GET' && urlPath === '/jobs') {
    const list = Array.from(jobs.values()).reverse().slice(0, 20).map(serializeJob);
    sendJson(res, req, 200, { ok: true, jobs: list });
    return;
  }

  const jobMatch = urlPath.match(/^\/jobs\/([a-z0-9_-]+)(\/stop)?$/i);
  if (jobMatch) {
    const job = jobs.get(jobMatch[1]);
    if (!job) {
      sendJson(res, req, 404, { ok: false, error: 'Không tìm thấy Job.' });
      return;
    }
    if (req.method === 'POST' && jobMatch[2] === '/stop') {
      job.stopRequested = true;
      job.logs.push(`[${new Date().toLocaleTimeString('vi-VN')}] Đã nhận lệnh dừng sau tài khoản hiện tại.`);
      sendJson(res, req, 200, { ok: true, job: serializeJob(job) });
      return;
    }
    if (req.method === 'GET' && !jobMatch[2]) {
      sendJson(res, req, 200, { ok: true, job: serializeJob(job) });
      return;
    }
  }

  if (req.method === 'POST' && urlPath === '/profiles/launch') {
    try {
      const body = await readBody(req);
      const id = String(body.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!id) {
        sendJson(res, req, 400, { ok: false, error: 'Thiếu profile id hợp lệ.' });
        return;
      }

      const chromePath = findChromeBinary();
      if (!chromePath) {
        sendJson(res, req, 500, { ok: false, error: 'Không tìm thấy Chrome/Edge trên máy. Đặt biến KZ_CHROME_PATH.' });
        return;
      }

      const profileDir = path.join(PROFILES_ROOT, id);
      fs.mkdirSync(profileDir, { recursive: true });

      const startUrl = body.platform === 'instagram' ? 'https://www.instagram.com/' : 'https://business.facebook.com/';
      const args = [
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        `--disable-extensions-except=${EXTENSION_DIR}`,
        `--load-extension=${EXTENSION_DIR}`,
      ];
      if (body.proxyUrl && String(body.proxyUrl).trim()) {
        args.push(`--proxy-server=${String(body.proxyUrl).trim()}`);
      }
      args.push(startUrl, 'https://v2.kenzious.com/');

      const child = spawn(chromePath, args, { detached: false, stdio: 'ignore' });
      activeProcs.set(id, child);
      child.on('exit', () => activeProcs.delete(id));

      sendJson(res, req, 200, { ok: true, id, pid: child.pid, profileDir });
    } catch (err) {
      sendJson(res, req, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'POST' && urlPath === '/profiles/stop') {
    try {
      const body = await readBody(req);
      const id = String(body.id || '');
      const proc = activeProcs.get(id);
      if (proc) {
        proc.kill();
        activeProcs.delete(id);
      }
      sendJson(res, req, 200, { ok: true, stopped: id });
    } catch (err) {
      sendJson(res, req, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  sendJson(res, req, 404, { ok: false, error: 'Not Found' });
});

function cleanupChildren() {
  if (proxyProc) {
    try { proxyProc.kill(); } catch {}
    proxyProc = null;
  }
  for (const [, meta] of poolForwarders.entries()) {
    if (meta?.proc) {
      try { meta.proc.kill(); } catch {}
    }
  }
  poolForwarders.clear();
}

process.on('SIGINT', () => {
  cleanupChildren();
  process.exit(0);
});
process.on('SIGTERM', () => {
  cleanupChildren();
  process.exit(0);
});
process.on('exit', cleanupChildren);

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`[Kenzious V2 Runner] Cổng 127.0.0.1:${PORT} đang có 1 bản Worker khác chạy sẵn rồi. Không cần mở thêm.`);
    process.exit(0);
  }
  console.error('[Kenzious V2 Runner] Server error:', err.message);
  process.exit(1);
});

loadSavedProxyConfig();

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[Kenzious V2 Runner & CDP Auto-Worker v${WORKER_VERSION}] Listening on http://127.0.0.1:${PORT} (saved proxies: ${proxyPoolList.length})`);
});
