/**
 * Kenzious V2 Bridge — MV3 Service Worker
 * Handles Facebook/Instagram session inspection, proxy switching, Graph API loaders,
 * and execution of all 95 utilities + 23 standalone app actions.
 */
import { executeUtilityAction, loadModuleData, runStandaloneAppAction } from './action-registry.js';
import { getMetaDocIds, injectCookiesToDomain, saveMetaDocIds } from './meta-endpoints.js';

const GRAPH_VERSION = 'v21.0';
let cachedSession = null;

async function getCookiesForDomain(domain) {
  return chrome.cookies.getAll({ domain });
}

function formatCookieHeader(cookies) {
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

export async function getActiveFacebookSession(forceRefresh = false) {
  if (!forceRefresh && cachedSession && Date.now() - cachedSession.fetchedAt < 5 * 60 * 1000) {
    return cachedSession;
  }

  const cookies = await getCookiesForDomain('.facebook.com');
  const map = Object.fromEntries(cookies.map((c) => [c.name, c.value]));
  const uid = map.c_user || '';
  if (!uid) {
    cachedSession = null;
    return {
      connected: false,
      uid: '',
      name: '',
      fb_dtsg: '',
      access_token: '',
      cookie_header: '',
    };
  }

  const cookieHeader = formatCookieHeader(cookies);
  let fbDtsg = '';
  let accessToken = '';
  let userName = '';

  try {
    const res = await fetch('https://adsmanager.facebook.com/adsmanager/manage/campaigns', {
      credentials: 'include',
      headers: { Accept: 'text/html' },
    });
    const html = await res.text();
    const tokenMatch =
      html.match(/"access_token":"(EAAB[^"]+)"/) ||
      html.match(/window\.__accessToken\s*=\s*"([^"]+)"/) ||
      html.match(/(EAAG[A-Za-z0-9]+)/);
    if (tokenMatch) accessToken = tokenMatch[1];

    const dtsgMatch =
      html.match(/"DTSGInitialData",\[\],\{"token":"([^"]+)"/) ||
      html.match(/name="fb_dtsg" value="([^"]+)"/);
    if (dtsgMatch) fbDtsg = dtsgMatch[1];
  } catch {
    // Fallback below
  }

  // Prefer/fallback to Business Manager EAAG token (required for /{bm_id}/business_users)
  if (!accessToken || !accessToken.startsWith('EAAG')) {
    try {
      const bizRes = await fetch('https://business.facebook.com/content_management', {
        credentials: 'include',
        headers: { Accept: 'text/html' },
      });
      const bizHtml = await bizRes.text();
      const eaagMatch = bizHtml.match(/\b(EAAG[A-Za-z0-9]{40,350})\b/);
      if (eaagMatch) accessToken = eaagMatch[1];
      if (!fbDtsg) {
        const dtsg2 = bizHtml.match(/"DTSGInitialData",\[\],\{"token":"([^"]+)"/);
        if (dtsg2) fbDtsg = dtsg2[1];
      }
    } catch {
      // Keep existing token if any
    }
  }

  if (accessToken) {
    try {
      const meRes = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/me?fields=id,name&access_token=${encodeURIComponent(accessToken)}`,
        { credentials: 'include' }
      );
      const me = await meRes.json();
      if (me?.name) userName = me.name;
    } catch {
      // Ignore profile name fetch error
    }
  }

  cachedSession = {
    connected: true,
    uid,
    name: userName || `UID ${uid}`,
    fb_dtsg: fbDtsg,
    access_token: accessToken,
    cookie_header: cookieHeader,
    fetchedAt: Date.now(),
  };
  return cachedSession;
}

export async function getActiveInstagramSession() {
  const cookies = await getCookiesForDomain('.instagram.com');
  const map = Object.fromEntries(cookies.map((c) => [c.name, c.value]));
  return {
    connected: Boolean(map.ds_user_id && map.sessionid),
    ds_user_id: map.ds_user_id || '',
    csrftoken: map.csrftoken || '',
    cookie_header: formatCookieHeader(cookies),
  };
}

export async function applyProxyConfig(proxyString) {
  if (!proxyString || !proxyString.trim()) {
    await chrome.proxy.settings.clear({ scope: 'regular' });
    return { applied: false, mode: 'direct' };
  }

  // Supported: host:port or host:port:user:pass or http://user:pass@host:port
  const clean = proxyString.trim().replace(/^https?:\/\//i, '');
  let host = '';
  let port = 8080;

  if (clean.includes('@')) {
    const [, hostPort] = clean.split('@');
    const [h, p] = hostPort.split(':');
    host = h;
    port = Number(p) || 8080;
  } else {
    const parts = clean.split(':');
    host = parts[0] || '';
    port = Number(parts[1]) || 8080;
  }

  if (!host) {
    throw new Error(`Proxy không hợp lệ: ${proxyString}`);
  }

  await chrome.proxy.settings.set({
    value: {
      mode: 'fixed_servers',
      rules: {
        singleProxy: { scheme: 'http', host, port },
        bypassList: ['localhost', '127.0.0.1', 'v2.kenzious.com'],
      },
    },
    scope: 'regular',
  });
  return { applied: true, host, port };
}

export async function clearProxyConfig() {
  await chrome.proxy.settings.clear({ scope: 'regular' });
  return { cleared: true };
}

export async function openQuickTab(url) {
  if (!/^https?:\/\//i.test(url)) {
    throw new Error('URL mở tab phải bắt đầu bằng http:// hoặc https://');
  }
  const tab = await chrome.tabs.create({ url });
  return { tabId: tab.id, url };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      const { method, params = {} } = message || {};
      switch (method) {
        case 'GET_SESSION': {
          const fb = await getActiveFacebookSession(Boolean(params.forceRefresh));
          const ig = await getActiveInstagramSession();
          sendResponse({
            ok: true,
            data: {
              facebook: {
                connected: fb.connected,
                uid: fb.uid,
                name: fb.name,
                hasToken: Boolean(fb.access_token),
                hasDtsg: Boolean(fb.fb_dtsg),
              },
              instagram: {
                connected: ig.connected,
                ds_user_id: ig.ds_user_id,
              },
              version: '2.0.0',
            },
          });
          return;
        }
        case 'SET_PROXY': {
          const res = await applyProxyConfig(params.proxy || '');
          sendResponse({ ok: true, data: res });
          return;
        }
        case 'CLEAR_PROXY': {
          const res = await clearProxyConfig();
          sendResponse({ ok: true, data: res });
          return;
        }
        case 'OPEN_TAB': {
          const res = await openQuickTab(params.url || '');
          sendResponse({ ok: true, data: res });
          return;
        }
        case 'INJECT_COOKIE': {
          const injected = await injectCookiesToDomain(params.cookie || '', params.platform || 'instagram');
          if (injected.setCount === 0) {
            sendResponse({ ok: false, error: 'Không tìm thấy cookie hợp lệ (ds_user_id/sessionid hoặc c_user/xs).' });
            return;
          }
          let tabId = null;
          if (params.openTab !== false) {
            const tab = await chrome.tabs.create({ url: params.url || injected.targetUrl });
            tabId = tab.id;
          }
          cachedSession = null;
          sendResponse({ ok: true, data: { ...injected, tabId } });
          return;
        }
        case 'LOAD_MODULE_DATA': {
          const fb = await getActiveFacebookSession(false);
          const data = await loadModuleData(params.module, params.options || {}, {
            fb,
            graphVersion: GRAPH_VERSION,
          });
          sendResponse({ ok: true, data });
          return;
        }
        case 'EXEC_UTILITY': {
          const fb = await getActiveFacebookSession(false);
          const ig = await getActiveInstagramSession();
          const data = await executeUtilityAction(params.utilityId, params.target, params.config || {}, {
            fb,
            ig,
            graphVersion: GRAPH_VERSION,
            applyProxyConfig,
            clearProxyConfig,
          });
          sendResponse({ ok: true, data });
          return;
        }
        case 'RUN_STANDALONE_APP': {
          const fb = await getActiveFacebookSession(false);
          const data = await runStandaloneAppAction(params.appSlug, params.payload || {}, {
            fb,
            graphVersion: GRAPH_VERSION,
          });
          sendResponse({ ok: true, data });
          return;
        }
        case 'GET_DOC_IDS': {
          const docIds = await getMetaDocIds();
          sendResponse({ ok: true, data: docIds });
          return;
        }
        case 'SAVE_DOC_IDS': {
          const docIds = await saveMetaDocIds(params.docIds || {});
          sendResponse({ ok: true, data: docIds });
          return;
        }
        default:
          sendResponse({ ok: false, error: `Phương thức chưa hỗ trợ: ${method}` });
      }
    } catch (err) {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();
  return true; // keep async message channel open
});
