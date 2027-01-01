import type { CloneAccountRow } from '../types';

/**
 * Parses bulk Clone/IG lines in standard EZTOOL format:
 * uid/username|password|2fa|mail|passmail|recovery|cookie|proxy
 * Auto-detects Instagram vs Facebook via cookie keys (ds_user_id/sessionid vs c_user) or platform hint.
 */
export function parseBulkCloneLines(
  rawText: string,
  options: {
    defaultPlatform?: 'auto' | 'facebook' | 'instagram';
    folder?: string;
    folderColor?: string;
  } = {}
): CloneAccountRow[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  const now = new Date().toISOString();
  const folder = options.folder?.trim() || 'Mặc định';
  const folderColor = options.folderColor || '#3b82f6';
  const rows: CloneAccountRow[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const parts = lines[idx].split('|').map((p) => p.trim());
    const cookieIdx = parts.findIndex((p) => /ds_user_id=|sessionid=|c_user=|xs=/i.test(p));
    const cookiePart = cookieIdx >= 0 ? parts[cookieIdx] : parts[6] || '';
    const isIgByCookie = /ds_user_id=|sessionid=/i.test(cookiePart);
    const isFbByCookie = /c_user=/i.test(cookiePart);

    let platform: 'facebook' | 'instagram';
    if (options.defaultPlatform && options.defaultPlatform !== 'auto') {
      platform = options.defaultPlatform;
    } else if (isIgByCookie) {
      platform = 'instagram';
    } else if (isFbByCookie) {
      platform = 'facebook';
    } else {
      platform = /^\d{14,17}$/.test(parts[0] || '') ? 'facebook' : 'instagram';
    }

    const dsUidMatch = cookiePart.match(/ds_user_id=(\d+)/i);
    const fbUidMatch = cookiePart.match(/c_user=(\d+)/i);
    const rawFirst = parts[0] || '';
    const uid =
      (platform === 'instagram' ? dsUidMatch?.[1] : fbUidMatch?.[1]) ||
      (/^\d{5,}$/.test(rawFirst) ? rawFirst : `acc_${Date.now()}_${idx}`);

    const username = rawFirst || uid;
    const proxyIdx = parts.findIndex((p, i) => i !== cookieIdx && /^\d{1,3}(\.\d{1,3}){3}:\d{2,5}/.test(p));
    const proxyPart = proxyIdx >= 0 ? parts[proxyIdx] : '';

    // Avoid spilling cookie/proxy into email/emailPass/recovery for compact 4-col or 5-col formats
    const safeField = (i: number) => {
      if (i === cookieIdx || i === proxyIdx) return '';
      return parts[i] || '';
    };

    rows.push({
      id: `${platform === 'instagram' ? 'ig' : 'fb'}_${uid}_${idx}`,
      platform,
      uid,
      username,
      password: safeField(1),
      twoFa: safeField(2),
      email: safeField(3),
      emailPass: safeField(4),
      recovery: safeField(5),
      cookie: cookiePart,
      proxy: proxyPart,
      folder,
      folderColor,
      status: cookiePart ? 'LIVE' : 'UNKNOWN',
      igAdsState: platform === 'instagram' ? 'Chưa Load Ads' : '—',
      progress: 'Đã nhập',
      updatedAt: now,
    });
  }

  return rows;
}

/**
 * Expands Spintax syntax like "{Xin chào|Chào bạn} {anh em|mọi người}"
 */
export function expandSpintax(template: string): string {
  let result = template;
  const regex = /\{([^{}]+)\}/;
  let guard = 0;
  while (regex.test(result) && guard < 100) {
    result = result.replace(regex, (_, group: string) => {
      const choices = group.split('|');
      return choices[Math.floor(Math.random() * choices.length)] ?? '';
    });
    guard++;
  }
  return result;
}

/**
 * Pure Base32 decoder + RFC 6238 TOTP generator (Web Crypto) for 2FA secret keys.
 */
function base32ToBytes(input: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export async function generateTotpCode(secret: string, nowMs = Date.now()): Promise<{ code: string; remainingSec: number }> {
  const keyBytes = base32ToBytes(secret);
  if (keyBytes.length === 0) {
    throw new Error('Mã bí mật 2FA (Base32) không hợp lệ.');
  }
  const step = 30;
  const counter = Math.floor(nowMs / 1000 / step);
  const remainingSec = step - (Math.floor(nowMs / 1000) % step);

  const msg = new ArrayBuffer(8);
  const view = new DataView(msg);
  view.setUint32(0, Math.floor(counter / 0x100000000));
  view.setUint32(4, counter >>> 0);

  const keyCopy = new ArrayBuffer(keyBytes.byteLength);
  new Uint8Array(keyCopy).set(keyBytes);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyCopy,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, msg));
  const offset = sig[sig.length - 1] & 0x0f;
  const bin =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  const code = String(bin % 1000000).padStart(6, '0');
  return { code, remainingSec };
}
