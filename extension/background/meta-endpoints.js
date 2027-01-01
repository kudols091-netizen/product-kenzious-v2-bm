/**
 * Kenzious V2 Bridge — Centralized Meta Graph / Web / Instagram API Layer
 * Separates configurable GraphQL doc_ids so if Meta rotates a doc_id,
 * you can update it here or via chrome.storage.local (`kz_v2_doc_ids`) without touching handler logic.
 */

export const GRAPH_VERSION = 'v21.0';

export const DEFAULT_META_DOC_IDS = {
  // Business Manager & IG internal mutations (overridable via Settings UI -> chrome.storage.local)
  BM_CREATE_OVER: '7921088471293841',
  BM_LINK_INSTAGRAM: '6849201948120394',
  BM_APPROVE_REQUEST: '7391820471928374',
  BM_ACCEPT_INVITE_BYPASS: '6192038471629381',
  BM_CHANGE_EMAIL: '5982736192837461',
  ADS_ADD_CARD_GRAPHQL: '7812938471625342',
  ADS_CHECK_SELFIE: '6728193048172635',
  ADS_CHECK_LOCATION: '6728193048172999',
  IG_CONVERT_PROFESSIONAL: '936619743392459',
  IG_WBLOKS_PROMOTE_LINKING_APPID: 'com.bloks.www.ig_promote.linking.async_flow_controller',
  IG_WBLOKS_BOOST_DISCLOSURE_APPID: 'com.bloks.www.pro_to_pro.framework.boost.screen.controller.fb_auth_disclosure',
  IG_WBLOKS_BKV: '267deda8f69a9cc0fb',
  IG_OIDC_BM_APP_ID: '17951132926087090',
  GROUP_SET_NOTIF: '6291837461928374',
  GROUP_SET_FOLLOW: '6291837461928399',
};

export const DISABLE_REASON_MAP = {
  0: 'Không vô hiệu hóa (LIVE)',
  1: 'Vi phạm chính sách quảng cáo (Policy)',
  2: 'Vi phạm IP / Thương hiệu',
  3: 'Rủi ro thanh toán / Hold bất thường (Risk Payment)',
  4: 'Tài khoản xám / Chờ xác minh danh tính (Gray Account)',
  5: 'Đóng bởi quản trị viên',
  6: 'Chưa xác minh doanh nghiệp',
  7: 'Yêu cầu xác minh bảo mật / Selfie',
  8: 'Chưa sử dụng quá lâu (Unused)',
  9: 'Hạn chế tạm thời từ Meta',
};

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function getMetaDocIds() {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const stored = await chrome.storage.local.get('kz_v2_doc_ids');
      if (stored?.kz_v2_doc_ids && typeof stored.kz_v2_doc_ids === 'object') {
        return { ...DEFAULT_META_DOC_IDS, ...stored.kz_v2_doc_ids };
      }
    }
  } catch {
    // Fallback to defaults
  }
  return { ...DEFAULT_META_DOC_IDS };
}

export async function saveMetaDocIds(overrides) {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const merged = { ...(await getMetaDocIds()), ...(overrides || {}) };
    await chrome.storage.local.set({ kz_v2_doc_ids: merged });
    return merged;
  }
  return { ...DEFAULT_META_DOC_IDS, ...(overrides || {}) };
}

export function cleanActId(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  return s.startsWith('act_') ? s : `act_${s}`;
}

export function stripActPrefix(raw) {
  return String(raw || '').trim().replace(/^act_/, '');
}

export function parseLineList(raw) {
  return String(raw || '')
    .split(/[\r\n,]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

export function formatTemplate(template, vars = {}) {
  let out = String(template || '');
  const randomCode = Math.random().toString(36).slice(2, 6).toUpperCase();
  const datetime = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
  const all = { random: randomCode, datetime, ...vars };
  for (const [k, v] of Object.entries(all)) {
    out = out.replace(new RegExp(`\\{${k}\\}`, 'gi'), String(v ?? ''));
  }
  return out;
}

/**
 * Standard Graph API request (GET / POST / DELETE) with unified error formatting.
 */
export async function graphRequest(path, { method = 'GET', token, params = {}, graphVersion = GRAPH_VERSION } = {}) {
  if (!token) {
    throw new Error('Chưa lấy được Access Token từ phiên Facebook đang đăng nhập trong Chrome.');
  }
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const url = new URL(`https://graph.facebook.com/${graphVersion}${cleanPath}`);
  url.searchParams.set('access_token', token);

  const init = { method, credentials: 'include', headers: {} };
  if (method === 'GET' || method === 'DELETE') {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
      }
    }
  } else {
    const form = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') {
        form.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
      }
    }
    init.body = form;
  }

  const res = await fetch(url.toString(), init);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const msg = json?.error?.error_user_msg || json?.error?.message || `Graph API HTTP ${res.status}`;
    const err = new Error(msg);
    err.code = json?.error?.code;
    err.subcode = json?.error?.error_subcode;
    throw err;
  }
  return json;
}

/**
 * Facebook Web GraphQL mutation helper using active Chrome session + fb_dtsg.
 */
export async function fbGraphqlPost({ docId, variables = {}, fbDtsg, uid = '', endpoint = 'https://business.facebook.com/api/graphql/' }) {
  if (!fbDtsg) {
    throw new Error('Thiếu fb_dtsg từ phiên Facebook/Business đang mở trong Chrome. Hãy mở tab business.facebook.com rồi làm mới phiên.');
  }
  const form = new URLSearchParams();
  if (uid) form.set('av', String(uid));
  form.set('__user', String(uid || '0'));
  form.set('__a', '1');
  form.set('fb_dtsg', fbDtsg);
  form.set('jazoest', '25431');
  form.set('doc_id', String(docId));
  form.set('variables', JSON.stringify(variables));

  const res = await fetch(endpoint, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
  });
  const text = await res.text();
  const cleaned = text.replace(/^for\s*\(;;\);/, '').trim();
  const firstLine = cleaned.split('\n')[0] || '{}';
  let json = {};
  try {
    json = JSON.parse(firstLine);
  } catch {
    json = { raw: cleaned.slice(0, 300) };
  }
  if (!res.ok || json.errors?.length) {
    const msg = json.errors?.[0]?.message || json.errorSummary || `FB GraphQL HTTP ${res.status}`;
    throw new Error(msg);
  }
  return json;
}

/**
 * Parses a semicolon-separated cookie string (including IG shop exports that mix cookies & headers)
 * and injects valid browser cookies into Chrome's cookie jar for Instagram or Facebook.
 */
const IG_VALID_COOKIES = new Set([
  'csrftoken', 'mid', 'ig_did', 'datr', 'rur', 'ds_user_id', 'sessionid',
  'shbid', 'shbts', 'ps_l', 'ps_n', 'wd', 'ig_nrcb',
]);

const FB_VALID_COOKIES = new Set([
  'c_user', 'xs', 'datr', 'sb', 'fr', 'wd', 'presence', 'ps_l', 'ps_n', 'i_user',
]);

export function parseCookieString(raw) {
  const map = {};
  for (const part of String(raw || '').split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const name = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (name && value !== '') {
      map[name] = value;
    }
  }
  return map;
}

export async function injectCookiesToDomain(cookieString, platform = 'instagram') {
  const parsed = parseCookieString(cookieString);
  const isIg = platform === 'instagram' || (!parsed.c_user && Boolean(parsed.ds_user_id || parsed.sessionid));
  const targetUrl = isIg ? 'https://www.instagram.com/' : 'https://www.facebook.com/';
  const targetDomain = isIg ? '.instagram.com' : '.facebook.com';
  const allowSet = isIg ? IG_VALID_COOKIES : FB_VALID_COOKIES;

  let setCount = 0;
  if (typeof chrome !== 'undefined' && chrome.cookies?.set) {
    // Clear previous session cookie so accounts don't collide
    if (isIg) {
      await chrome.cookies.remove({ url: targetUrl, name: 'sessionid' }).catch(() => null);
      await chrome.cookies.remove({ url: targetUrl, name: 'ds_user_id' }).catch(() => null);
    } else {
      await chrome.cookies.remove({ url: targetUrl, name: 'c_user' }).catch(() => null);
      await chrome.cookies.remove({ url: targetUrl, name: 'xs' }).catch(() => null);
    }

    const expirationDate = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 90;
    for (const [name, value] of Object.entries(parsed)) {
      if (!allowSet.has(name)) continue;
      await chrome.cookies.set({
        url: targetUrl,
        domain: targetDomain,
        path: '/',
        name,
        value,
        secure: true,
        sameSite: 'no_restriction',
        expirationDate,
      }).catch(() => null);
      setCount++;
    }
  }

  return {
    platform: isIg ? 'instagram' : 'facebook',
    targetUrl,
    setCount,
    uid: parsed.ds_user_id || parsed.c_user || '',
    csrftoken: parsed.csrftoken || '',
    xIgWwwClaim: parsed['X-IG-WWW-Claim'] || '',
    xMid: parsed['X-MID'] || parsed.mid || '',
  };
}

/**
 * Instagram Web API request helper with cookie csrf & optional X-IG-WWW-Claim extraction.
 */
export async function igWebRequest(path, { method = 'GET', body = null, csrftoken = '', cookieHeader = '' } = {}) {
  const url = path.startsWith('http') ? path : `https://www.instagram.com${path}`;
  const parsed = parseCookieString(cookieHeader);
  const csrf = csrftoken || parsed.csrftoken || '';
  const headers = {
    'X-IG-App-ID': '936619743392459',
    'X-Requested-With': 'XMLHttpRequest',
    Accept: 'application/json',
  };
  if (csrf) headers['X-CSRFToken'] = csrf;
  if (parsed['X-IG-WWW-Claim']) headers['X-IG-WWW-Claim'] = parsed['X-IG-WWW-Claim'];
  if (parsed['X-MID'] || parsed.mid) headers['X-MID'] = parsed['X-MID'] || parsed.mid;

  const init = {
    method,
    credentials: 'include',
    headers,
  };
  if (body && method !== 'GET') {
    if (body instanceof URLSearchParams) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      init.body = body;
    } else {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      const form = new URLSearchParams();
      for (const [k, v] of Object.entries(body)) {
        if (v !== undefined && v !== null) form.set(k, String(v));
      }
      init.body = form;
    }
  }

  const res = await fetch(url, init);
  if (res.status === 429) {
    throw new Error('Instagram 429 rate limit — please wait');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.status === 'fail') {
    throw new Error(json.message || `Instagram API HTTP ${res.status}`);
  }
  return json;
}

/**
 * Instagram Rate-Limit Backoff: 70s -> 80s -> 90s (max 3 retries, +10s step)
 */
export async function withIgRateLimitBackoff(fn, { maxRetries = 3, baseDelaySec = 70, stepSec = 10 } = {}) {
  let attempt = 0;
  while (true) {
    try {
      return await fn(attempt);
    } catch (err) {
      const isRateLimit = /rate|limit|429|please wait|few minutes|throttle/i.test(String(err?.message || ''));
      if (!isRateLimit || attempt >= maxRetries) {
        throw err;
      }
      const waitSec = baseDelaySec + attempt * stepSec;
      attempt += 1;
      await sleep(waitSec * 1000);
    }
  }
}
