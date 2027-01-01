/**
 * Kenzious V2 — Zero-dependency Chrome DevTools Protocol (CDP) Client
 * Works with Node.js 22/24 built-in WebSocket + fetch.
 * NEVER logs cookie values, passwords, or secret tokens.
 */

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function listCdpTabs(port) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: ctrl.signal });
    if (!res.ok) return [];
    const list = await res.json();
    return Array.isArray(list) ? list.filter((t) => t.type === 'page') : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function openNewCdpTab(port, url = 'about:blank') {
  let res = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' }).catch(() => null);
  if (!res || !res.ok) {
    res = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`).catch(() => null);
  }
  if (!res || !res.ok) throw new Error(`Không mở được tab mới trên Chrome port ${port} (hãy kiểm tra Chrome đã bật đúng cổng debug chưa).`);
  return res.json();
}

export async function waitForCdpReady(port, maxWaitMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const tabs = await listCdpTabs(port);
    if (tabs.length > 0) return tabs;
    await sleep(600);
  }
  return [];
}

export async function pruneExtraTabs(port, keepMax = 3) {
  const tabs = await listCdpTabs(port);
  if (tabs.length <= keepMax) return 0;
  let closed = 0;
  // Close oldest non-primary tabs (skip first keepMax)
  for (const t of tabs.slice(keepMax)) {
    try {
      await fetch(`http://127.0.0.1:${port}/json/close/${encodeURIComponent(t.id)}`).catch(() => {});
      closed++;
    } catch {
      // ignore
    }
  }
  return closed;
}

export async function findOrCreateTab(port, urlIncludes, fallbackUrl = 'about:blank') {
  let tabs = await listCdpTabs(port);
  if (tabs.length === 0) {
    tabs = await waitForCdpReady(port, 6000);
  }
  const match = tabs.find((t) => (t.url || '').includes(urlIncludes));
  if (match) return match;
  if (tabs.length > 0 && urlIncludes === '') return tabs[0];
  return openNewCdpTab(port, fallbackUrl);
}

export async function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let seq = 1;
  const pending = new Map();

  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('CDP WebSocket connect timeout')), 10000);
    ws.onopen = () => { clearTimeout(t); resolve(); };
    ws.onerror = (err) => { clearTimeout(t); reject(err instanceof Error ? err : new Error('CDP WebSocket error')); };
  });

  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(String(ev.data));
      if (msg.method === 'Page.javascriptDialogOpening') {
        ws.send(JSON.stringify({ id: seq++, method: 'Page.handleJavaScriptDialog', params: { accept: true } }));
        return;
      }
      if (msg.id && pending.has(msg.id)) {
        const [res, rej, tm] = pending.get(msg.id);
        clearTimeout(tm);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message || 'CDP error'));
        else res(msg.result);
      }
    } catch {
      // ignore malformed frames
    }
  };

  ws.onclose = () => {
    for (const [, [, rej, tm]] of pending.entries()) {
      clearTimeout(tm);
      rej(new Error('CDP socket closed'));
    }
    pending.clear();
  };

  const send = (method, params = {}, timeoutMs = 25000) =>
    new Promise((resolve, reject) => {
      const id = seq++;
      const tm = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, timeoutMs);
      pending.set(id, [resolve, reject, tm]);
      ws.send(JSON.stringify({ id, method, params }));
    });

  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r?.exceptionDetails) {
      throw new Error(r.exceptionDetails.text || 'JS eval exception');
    }
    return r?.result?.value;
  };

  const trustedClick = async (x, y) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await sleep(80);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };

  const pressEnter = async () => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  };

  const navigate = async (url, waitMs = 5000) => {
    await send('Page.enable').catch(() => {});
    await send('Page.bringToFront').catch(() => {});
    await send('Page.navigate', { url });
    await sleep(waitMs);
  };

  const readLines = async (limit = 45) =>
    evalJs(`({
      url: location.href,
      lines: (document.body?.innerText || '').split('\\n').map(s => s.trim()).filter(Boolean).slice(0, ${limit})
    })`);

  const clickButtonByRegex = async (rxStr, { inDialog = false, trusted = false } = {}) => {
    if (trusted) {
      await send('Page.bringToFront').catch(() => {});
      await sleep(250);
    }
    const hit = await evalJs(`(() => {
      const rx = new RegExp(${JSON.stringify(rxStr)}, 'i');
      let root = document;
      if (${inDialog ? 'true' : 'false'}) {
        const dlgs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(d => d.offsetParent !== null && !/switch between your user profiles/i.test(d.innerText || ''));
        if (!dlgs.length) return null;
        root = dlgs[dlgs.length - 1];
      }
      const els = Array.from(root.querySelectorAll('button, div[role="button"], a[role="button"], a, label'))
        .filter(e => e.offsetParent !== null && !e.disabled && e.getAttribute('aria-disabled') !== 'true')
        .filter(e => rx.test((e.innerText || '').trim()));
      const el = els[els.length - 1];
      if (!el) return null;
      const r0 = el.getBoundingClientRect();
      if (r0.top < 0 || r0.bottom > window.innerHeight) {
        el.scrollIntoView({ block: 'center' });
      }
      const r = el.getBoundingClientRect();
      if (!${trusted ? 'true' : 'false'}) el.click();
      return { text: (el.innerText || '').trim().slice(0, 80), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
    if (!hit) return null;
    if (trusted) {
      await sleep(150);
      await trustedClick(hit.x, hit.y);
    }
    return hit;
  };

  return {
    send,
    evalJs,
    trustedClick,
    pressEnter,
    navigate,
    readLines,
    clickButtonByRegex,
    close: () => { try { ws.close(); } catch {} },
  };
}

export async function clearDomainCookies(cli, domainSubstring) {
  const { cookies } = await cli.send('Network.getAllCookies');
  let count = 0;
  for (const c of (cookies || []).filter((x) => (x.domain || '').includes(domainSubstring))) {
    await cli.send('Network.deleteCookies', { name: c.name, domain: c.domain, path: c.path || '/' }).catch(() => {});
    count++;
  }
  return count;
}

const META_STORAGE_ORIGINS = [
  'https://www.instagram.com',
  'https://instagram.com',
  'https://accountscenter.instagram.com',
  'https://business.facebook.com',
  'https://www.facebook.com',
  'https://facebook.com',
  'https://m.facebook.com',
  'https://accountscenter.facebook.com',
  'https://www.meta.com',
];

export async function clearMetaBrowserState(cli) {
  await cli.send('Network.enable').catch(() => {});
  await cli.send('Network.clearBrowserCookies').catch(() => {});
  await cli.send('Network.clearBrowserCache').catch(() => {});
  let clearedOrigins = 0;
  for (const origin of META_STORAGE_ORIGINS) {
    try {
      await cli.send('Storage.clearDataForOrigin', {
        origin,
        storageTypes: 'all',
      });
      clearedOrigins++;
    } catch {
      // ignore individual origin wipe failure
    }
  }
  return { clearedOrigins };
}

export async function injectInstagramCookieString(cli, rawCookie) {
  await clearDomainCookies(cli, 'instagram.com');
  const pairs = String(rawCookie || '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  const allowedNames = new Set(['csrftoken', 'mid', 'ig_did', 'datr', 'rur', 'ds_user_id', 'sessionid', 'ig_nrcb', 'ps_l', 'ps_n', 'wd']);
  let count = 0;
  for (const pair of pairs) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (!allowedNames.has(name) || !value) continue;
    const res = await cli.send('Network.setCookie', {
      name,
      value,
      domain: '.instagram.com',
      path: '/',
      secure: true,
      httpOnly: name === 'sessionid' || name === 'rur',
      url: 'https://www.instagram.com/',
    }).catch(() => ({ success: false }));
    if (res?.success) count++;
  }
  return count;
}

export async function syncInstagramCookiesBetweenPorts(srcPort, dstPort) {
  const srcTab = await findOrCreateTab(srcPort, 'instagram.com', 'https://www.instagram.com/');
  const dstTab = await findOrCreateTab(dstPort, 'business.facebook.com', 'https://business.facebook.com/');
  const src = await connectCdp(srcTab.webSocketDebuggerUrl);
  const dst = await connectCdp(dstTab.webSocketDebuggerUrl);
  try {
    const { cookies: srcCookies } = await src.send('Network.getAllCookies');
    const igCookies = (srcCookies || []).filter((c) => (c.domain || '').includes('instagram.com'));
    await clearDomainCookies(dst, 'instagram.com');
    let synced = 0;
    for (const c of igCookies) {
      const p = {
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path || '/',
        secure: Boolean(c.secure),
        httpOnly: Boolean(c.httpOnly),
        url: 'https://www.instagram.com/',
      };
      if (c.sameSite && ['Strict', 'Lax', 'None'].includes(c.sameSite)) p.sameSite = c.sameSite;
      if (c.expires && c.expires > 0) p.expires = c.expires;
      const r = await dst.send('Network.setCookie', p).catch(() => ({ success: false }));
      if (r?.success) synced++;
    }
    return synced;
  } finally {
    src.close();
    dst.close();
  }
}
