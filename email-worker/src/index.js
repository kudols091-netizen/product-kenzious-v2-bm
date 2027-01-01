/**
 * Kenzious V2 — Cloudflare Email Routing Worker (kenzious-mail-inbox)
 * Receives catch-all inbound emails for *@kenzious.com, decodes MIME (quoted-printable / base64),
 * extracts Meta BM invitation links & 6-digit OTP verification codes, and pushes them to v2.kenzious.com.
 */

function decodeQuotedPrintable(str) {
  const unfolded = str.replace(/=\r?\n/g, '');
  const bytes = [];
  for (let i = 0; i < unfolded.length; i++) {
    if (unfolded[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(unfolded.charCodeAt(i) & 0xff);
    }
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
}

function decodeBase64Utf8(str) {
  try {
    const clean = str.replace(/\s+/g, '');
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return str;
  }
}

function decodeMimeWord(headerVal) {
  return String(headerVal || '').replace(/=\?([^?]+)\?([BQ])\?([^?]+)\?=/gi, (_m, _cs, enc, data) => {
    if (enc.toUpperCase() === 'B') return decodeBase64Utf8(data);
    return decodeQuotedPrintable(data.replace(/_/g, ' '));
  });
}

function extractReadableTextFromMime(rawStr) {
  const sepIdx = rawStr.search(/\r?\n\r?\n/);
  if (sepIdx === -1) return rawStr;
  const headerBlock = rawStr.slice(0, sepIdx);
  const bodyBlock = rawStr.slice(sepIdx).replace(/^\r?\n\r?\n/, '');

  const boundaryMatch = headerBlock.match(/boundary=(?:"([^"]+)"|([^\s;]+))/i);
  if (boundaryMatch) {
    const boundary = boundaryMatch[1] || boundaryMatch[2];
    const parts = bodyBlock.split(`--${boundary}`).slice(1);
    const collected = [];
    for (const part of parts) {
      if (part.startsWith('--')) continue;
      const decodedPart = extractReadableTextFromMime(part.replace(/^\r?\n/, ''));
      if (decodedPart) collected.push(decodedPart);
    }
    return collected.join('\n');
  }

  const cteMatch = headerBlock.match(/content-transfer-encoding:\s*([^\r\n]+)/i);
  const cte = (cteMatch ? cteMatch[1] : '').trim().toLowerCase();
  if (cte === 'quoted-printable') return decodeQuotedPrintable(bodyBlock);
  if (cte === 'base64') return decodeBase64Utf8(bodyBlock);
  return bodyBlock;
}

function extractInviteAndOtp(subject, decodedBody) {
  const unescaped = decodedBody
    .replace(/&amp;/gi, '&')
    .replace(/&#x3D;/gi, '=')
    .replace(/&#61;/gi, '=');

  let inviteUrl = null;
  const urlMatches = unescaped.match(/https?:\/\/(?:business\.facebook\.com|www\.facebook\.com|fb\.me)\/[^\s"'<>)\]]+/gi) || [];
  for (const rawUrl of urlMatches) {
    const clean = rawUrl.replace(/[.,;]+$/, '');
    if (/\/invitation\/|fb\.me\/|business_invitation|invite_token|token=/i.test(clean)) {
      inviteUrl = clean;
      break;
    }
  }

  const plain = unescaped
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const hay = `${subject} ${plain}`;
  let otpCode = null;
  const ctxOtp = hay.match(/(?:code|mã|xác minh|confirmation|security|otp)[^0-9]{0,40}\b(\d{6,8})\b/i);
  if (ctxOtp) {
    otpCode = ctxOtp[1];
  } else {
    const plainOtp = hay.match(/\b(\d{6})\b/);
    if (plainOtp) otpCode = plainOtp[1];
  }

  return {
    invite_url: inviteUrl,
    otp_code: otpCode,
    text_preview: plain.slice(0, 1200),
  };
}

export default {
  async fetch() {
    return new Response(JSON.stringify({ ok: true, worker: 'kenzious-mail-inbox', domain: 'kenzious.com' }), {
      headers: { 'Content-Type': 'application/json' },
    });
  },

  async email(message, env) {
    const rawBuf = await new Response(message.raw).arrayBuffer();
    const rawStr = new TextDecoder('utf-8', { fatal: false }).decode(rawBuf);
    const subject = decodeMimeWord(message.headers.get('subject') || '');
    const decoded = extractReadableTextFromMime(rawStr);
    const parsed = extractInviteAndOtp(subject, decoded);

    const webhookUrl = env.WEBHOOK_URL || 'https://v2.kenzious.com/api/v1/tools/mail-webhook';
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-KZ-Mail-Secret': env.WEBHOOK_SECRET || '',
      },
      body: JSON.stringify({
        to: String(message.to || '').toLowerCase(),
        from: String(message.from || ''),
        subject,
        otp_code: parsed.otp_code,
        invite_url: parsed.invite_url,
        text_preview: parsed.text_preview,
        text: decoded.slice(0, 12000),
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(`Webhook push failed HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }
  },
};
