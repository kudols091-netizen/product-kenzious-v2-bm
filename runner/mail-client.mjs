/**
 * Kenzious V2 — Dual Mail Client for Local CDP Worker
 * Primary: Cloudflare Email Routing Catch-All (*@kenzious.com) via v2.kenzious.com API.
 * Fallback: Mail.tm public API (for Instagram email checkpoints if custom domain not configured).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sleep } from './cdp-client.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.KZ_DATA_DIR ? path.resolve(process.env.KZ_DATA_DIR) : __dirname;
const CONFIG_FILE = path.join(DATA_DIR, '.runner-secret.json');

export function loadRunnerMailConfig() {
  const defaults = {
    apiBase: process.env.KZ_API_BASE || 'https://v2.kenzious.com/api/v1',
    runnerApiKey: process.env.KZ_RUNNER_API_KEY || '',
    mailDomain: process.env.KZ_MAIL_DOMAIN || 'kenzious.com',
    mailMode: process.env.KZ_MAIL_MODE || 'cloud',
    mailPrefix: process.env.KZ_MAIL_PREFIX || 'kzbm',
    username: '',
  };
  try {
    const candidates = [CONFIG_FILE, path.join(__dirname, '.runner-secret.json')];
    for (const file of candidates) {
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return { ...defaults, ...parsed };
      }
    }
  } catch {
    // ignore malformed local config
  }
  return defaults;
}

export function saveRunnerMailConfig({ apiBase, runnerApiKey, mailDomain, mailMode, mailPrefix, username } = {}) {
  const key = String(runnerApiKey || '').trim();
  if (!key) throw new Error('Thiếu runnerApiKey hợp lệ để ghép nối.');
  const mode = String(mailMode || 'cloud').trim().toLowerCase() === 'mail_tm' ? 'mail_tm' : 'cloud';
  const payload = {
    apiBase: String(apiBase || 'https://v2.kenzious.com/api/v1').trim(),
    runnerApiKey: key,
    mailDomain: String(mailDomain || 'kenzious.com').trim(),
    mailMode: mode,
    mailPrefix: String(mailPrefix || 'kzbm').trim(),
    username: String(username || '').trim(),
  };
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  return {
    apiBase: payload.apiBase,
    mailDomain: payload.mailDomain,
    mailMode: payload.mailMode,
    mailPrefix: payload.mailPrefix,
    username: payload.username,
    configured: true,
  };
}

export async function generateCloudEmail(prefix = 'kzbm') {
  const cfg = loadRunnerMailConfig();
  if (!cfg.runnerApiKey) {
    throw new Error('Chưa cấu hình runnerApiKey trong runner/.runner-secret.json cho Cloud Mail @kenzious.com');
  }
  const res = await fetch(`${cfg.apiBase}/tools/mail-generate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-KZ-Runner-Key': cfg.runnerApiKey,
    },
    body: JSON.stringify({ prefix }),
  });
  const json = await res.json();
  if (!res.ok || !json.ok || !json.address) {
    throw new Error(json?.error?.message || `Không tạo được email @${cfg.mailDomain}`);
  }
  return { address: json.address, domain: json.domain || cfg.mailDomain, provider: 'cloudflare-kenzious' };
}

export async function pollCloudInbox(address, { wantInvite = false, wantOtp = false, maxWaitMs = 60000, excludeIds = [] } = {}) {
  const cfg = loadRunnerMailConfig();
  const skip = new Set(excludeIds.map(String));
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const url = `${cfg.apiBase}/tools/mail-inbox?address=${encodeURIComponent(address)}&limit=15`;
    const res = await fetch(url, {
      headers: { 'X-KZ-Runner-Key': cfg.runnerApiKey },
    }).catch(() => null);
    if (res && res.ok) {
      const json = await res.json().catch(() => null);
      const msgs = Array.isArray(json?.messages) ? json.messages : [];
      for (const m of msgs) {
        if (skip.has(String(m.id))) continue;
        if (wantInvite && m.invite_url) return m;
        if (wantOtp && m.otp_code) return m;
        if (!wantInvite && !wantOtp) return m;
      }
    }
    await sleep(2500);
  }
  return null;
}

export async function saveBmVaultEntry(entry) {
  const cfg = loadRunnerMailConfig();
  if (!cfg.runnerApiKey) return null;
  try {
    const res = await fetch(`${cfg.apiBase}/tools/bm-vault`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-KZ-Runner-Key': cfg.runnerApiKey,
      },
      body: JSON.stringify(entry),
    });
    const json = await res.json().catch(() => null);
    return res.ok && json?.ok ? json.item : null;
  } catch {
    return null;
  }
}

export async function updateBmVaultStatus(id, payload) {
  const cfg = loadRunnerMailConfig();
  if (!cfg.runnerApiKey || !id) return null;
  try {
    const res = await fetch(`${cfg.apiBase}/tools/bm-vault/status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-KZ-Runner-Key': cfg.runnerApiKey,
      },
      body: JSON.stringify({ id, ...payload }),
    });
    const json = await res.json().catch(() => null);
    return res.ok && json?.ok ? json.item : null;
  } catch {
    return null;
  }
}

export async function createMailTm() {
  const domRes = await (await fetch('https://api.mail.tm/domains?page=1')).json();
  const domain = domRes?.['hydra:member']?.[0]?.domain;
  if (!domain) throw new Error('Không lấy được domain Mail.tm');
  const address = `kzig${Math.random().toString(36).slice(2, 8)}@${domain}`;
  const password = `Kz!${Math.random().toString(36).slice(2, 12)}9`;
  const acc = await fetch('https://api.mail.tm/accounts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, password }),
  });
  if (!acc.ok) throw new Error(`Mail.tm HTTP ${acc.status}`);
  const tok = await (await fetch('https://api.mail.tm/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, password }),
  })).json();
  return { address, token: tok.token, provider: 'mail.tm' };
}

export async function pollMailTmOtp(token, maxWaitMs = 55000) {
  return pollMailTmInbox(token, { wantOtp: true, maxWaitMs });
}

function extractInviteUrlFromRaw(raw) {
  const decoded = String(raw || '').replace(/&amp;/g, '&');
  const matches = decoded.match(/https?:\/\/(?:business\.facebook\.com|www\.facebook\.com|fb\.me)\/[^\s"'<>)\]]+/gi) || [];
  for (const u of matches) {
    const clean = u.replace(/[.,;]+$/, '');
    if (/\/invitation\/|fb\.me\/|business_invitation|invite_token|token=/i.test(clean)) {
      return clean;
    }
  }
  return '';
}

export async function pollMailTmInbox(token, { wantInvite = false, wantOtp = false, maxWaitMs = 65000, excludeIds = [] } = {}) {
  if (!token) return null;
  const skip = new Set(excludeIds.map(String));
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const listRes = await fetch('https://api.mail.tm/messages?page=1', {
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => null);
    if (listRes && listRes.status === 429) {
      await sleep(4500);
      continue;
    }
    const listJson = listRes && listRes.ok ? await listRes.json().catch(() => null) : null;
    for (const m of (listJson?.['hydra:member'] || [])) {
      if (skip.has(String(m.id))) continue;
      const dRes = await fetch(`https://api.mail.tm/messages/${m.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => null);
      if (dRes && dRes.status === 429) {
        await sleep(3500);
        break;
      }
      const detail = dRes && dRes.ok ? await dRes.json().catch(() => null) : null;
      if (!detail) continue;
      const htmlStr = Array.isArray(detail.html) ? detail.html.join('\n') : String(detail.html || '');
      const textStr = String(detail.text || detail.intro || '');
      const subject = String(detail.subject || '');
      const inviteUrl = extractInviteUrlFromRaw(`${htmlStr}\n${textStr}`);
      const hay = `${subject} ${textStr}`;
      const otpM = hay.match(/(?:code|mã|xác minh|confirmation|security|otp)[^0-9]{0,40}\b(\d{6,8})\b/i) || hay.match(/\b(\d{6})\b/);
      const otpCode = otpM ? otpM[1] : '';
      const item = { id: String(m.id), subject, invite_url: inviteUrl || null, otp_code: otpCode || null };
      if (wantInvite && item.invite_url) return item;
      if (wantOtp && item.otp_code) return item;
      if (!wantInvite && !wantOtp) return item;
    }
    await sleep(3000);
  }
  return null;
}

export async function generateInviteMailbox(prefix = 'kzbm') {
  const cfg = loadRunnerMailConfig();
  if (cfg.mailMode === 'mail_tm') {
    const mt = await createMailTm();
    return { address: mt.address, token: mt.token, domain: mt.address.split('@')[1] || 'mail.tm', provider: 'mail.tm' };
  }
  return generateCloudEmail(cfg.mailPrefix || prefix);
}

export async function pollInviteMailbox(mailbox, { wantInvite = false, wantOtp = false, maxWaitMs = 75000, excludeIds = [] } = {}) {
  if (mailbox && (mailbox.provider === 'mail.tm' || mailbox.token)) {
    return pollMailTmInbox(mailbox.token, { wantInvite, wantOtp, maxWaitMs, excludeIds });
  }
  const addr = typeof mailbox === 'string' ? mailbox : String(mailbox?.address || '');
  return pollCloudInbox(addr, { wantInvite, wantOtp, maxWaitMs, excludeIds });
}

/**
 * Public Tempmail.plus family inbox reader (NO password required).
 * Covers domains commonly attached to purchased IG clones:
 * chitthi.in, mailto.plus, rover.info, mailbox.in.ua, merepost.com, fexpost.com, fexbox.org, inpwa.com, intopwa.com, tofeat.com, ...
 */
export const TEMPMAIL_PLUS_DOMAINS = new Set([
  'mailto.plus',
  'chitthi.in',
  'rover.info',
  'mailbox.in.ua',
  'merepost.com',
  'fexpost.com',
  'fexbox.org',
  'fexbox.ru',
  'fextemp.com',
  'inpwa.com',
  'intopwa.com',
  'tofeat.com',
  'any.pink',
  'dcctb.com',
  'emlhub.com',
  'emlpro.com',
]);

export function isTempmailPlusEmail(address) {
  const s = String(address || '').trim().toLowerCase();
  const at = s.lastIndexOf('@');
  if (at <= 0) return false;
  return TEMPMAIL_PLUS_DOMAINS.has(s.slice(at + 1));
}

export async function getTempmailPlusLatestId(address) {
  const email = String(address || '').trim();
  if (!email) return 0;
  try {
    const res = await fetch(`https://tempmail.plus/api/mails?email=${encodeURIComponent(email)}&limit=5&epin=`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    if (!res.ok) return 0;
    const json = await res.json();
    return Number(json?.first_id || 0);
  } catch {
    return 0;
  }
}

function extractMetaOtpFromBody(rawSubject, rawText, excludeTokens = []) {
  const subj = String(rawSubject || '');
  // Skip non-OTP informational notices (e.g. "You're back on Instagram, user.309784" or "Two-factor authentication is on")
  if (/you.?re back on instagram|two-factor authentication is on|welcome to instagram/i.test(subj)) {
    return null;
  }
  let clean = `${subj}\n${String(rawText || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ')}`;
  for (const tok of excludeTokens) {
    if (tok && String(tok).length >= 4) {
      clean = clean.split(String(tok)).join(' ');
    }
  }
  // Prefer explicit code context ("confirm your identity: 65619891", "code is 123456", "mã xác nhận: 123456")
  const ctxMatch = clean.match(/(?:confirm your identity|following code|confirmation code|security code|verification code|mã xác nhận|mã bảo mật|code[^0-9]{0,25})[:\s]+(\d{6,8})\b/i);
  if (ctxMatch) return ctxMatch[1];

  // Fallback: standalone 6-8 digit code in an authentication/verification email
  if (/authenticate|confirm|verify|security|code|mã|xác nhận|email/i.test(clean)) {
    const standalone = clean.match(/(?:^|[\s:>(\[])(\d{6,8})(?=$|[\s.<)\],!])/);
    if (standalone) return standalone[1];
  }
  return null;
}

export async function pollTempmailPlusOtp(address, { afterId = 0, excludeTokens = [], maxWaitMs = 55000 } = {}) {
  const email = String(address || '').trim();
  if (!email) return null;
  const start = Date.now();
  const checkedIds = new Set();

  while (Date.now() - start < maxWaitMs) {
    try {
      const listRes = await fetch(`https://tempmail.plus/api/mails?email=${encodeURIComponent(email)}&limit=10&epin=`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });
      if (listRes.ok) {
        const listJson = await listRes.json();
        const mails = Array.isArray(listJson?.mail_list) ? listJson.mail_list : [];
        for (const m of mails) {
          const mid = Number(m?.mail_id || 0);
          if (!mid || checkedIds.has(mid)) continue;
          if (afterId > 0 && mid <= afterId) continue;
          checkedIds.add(mid);

          const detailRes = await fetch(`https://tempmail.plus/api/mails/${mid}?email=${encodeURIComponent(email)}&epin=`, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
          });
          if (!detailRes.ok) continue;
          const detail = await detailRes.json();
          const body = `${detail?.text || ''}\n${detail?.html || ''}`;
          const otp = extractMetaOtpFromBody(detail?.subject || m?.subject || '', body, excludeTokens);
          if (otp) {
            return { otp_code: otp, subject: detail?.subject || m?.subject || '', mail_id: mid, provider: 'tempmail.plus' };
          }
        }
      }
    } catch {
      // retry until timeout
    }
    await sleep(2500);
  }
  return null;
}
