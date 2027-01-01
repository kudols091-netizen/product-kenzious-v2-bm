/**
 * Kenzious V2 — Production Instagram & BM Graph API Automation Engine (CDP) — Hardened v2.4
 * Implements ALL 3 live-verified 2026 workflows:
 *   Mode 1 (reg_bm3_from_ig):
 *     IG Cookie -> Auto Unlock Email Checkpoint -> Convert New (Business->Personal->Business)
 *     -> Clear FB cookies -> Continue with Instagram on business.facebook.com
 *     -> Capture/Create BM3 (limit 3) + TKQC
 *     -> Invite Full Admin (*@kenzious.com) -> Poll Cloudflare Mail Inbox for Invite Link
 *     -> Open on Via Chrome (9222) -> Auto-poll 6-digit email OTP -> Accept Full Admin!
 *
 *   Mode 2 (spawn_tkqc_into_bm):
 *     IG Cookie -> Auto Unlock Email -> Ensure Business (optional Convert New) -> Ensure 1 clean photo post
 *     -> Check 2 Nút (Without a Facebook ad account — STOP before Continue!)
 *     -> Sync IG cookies 9224->9222 -> Link IG into Target BM on Via Chrome (9222)
 *     -> Click Without a Facebook ad account -> Continue on 9224 -> Spawn new TKQC inside Target BM!
 *
 *   Mode 3 (share_bm_graph_api):
 *     Source Via Chrome (e.g. 9222) EAAG + session cookies (in-memory only)
 *     -> Standard Graph API POST /v21.0/{bm_id}/business_users (*@kenzious.com)
 *     -> Poll Cloudflare Email Routing (*@kenzious.com) for real invite_url (~3s)
 *     -> Auto-open & accept on Receiver Via Chrome (e.g. 9223) with auto 6-digit OTP + RAM-only password!
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  clearDomainCookies,
  clearMetaBrowserState,
  connectCdp,
  findOrCreateTab,
  injectInstagramCookieString,
  listCdpTabs,
  pruneExtraTabs,
  sleep,
  syncInstagramCookiesBetweenPorts,
} from './cdp-client.mjs';
import {
  createMailTm,
  generateCloudEmail,
  generateInviteMailbox,
  getTempmailPlusLatestId,
  isTempmailPlusEmail,
  loadRunnerMailConfig,
  pollCloudInbox,
  pollInviteMailbox,
  pollMailTmOtp,
  pollTempmailPlusOtp,
  saveBmVaultEntry,
  updateBmVaultStatus,
} from './mail-client.mjs';

const CLEAN_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAASklEQVR4nO3PQQ0AIAwEsezfNAtQggw9zJ15k6p6vT1gAwIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgcAB16gH9K8u9TwAAAABJRU5ErkJggg==';

export function parseIgLine(rawLine) {
  const line = String(rawLine || '').trim();
  if (!line) return null;
  if (line.includes('|')) {
    const parts = line.split('|').map((s) => s.trim());
    const cookiePart = parts.find((p) => /sessionid=|ds_user_id=/i.test(p)) || parts[3] || '';
    const originalEmail = parts.find((p) => /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(p)) || '';
    const username = parts[0] || '';
    const password = parts[1] && !/sessionid=|ds_user_id=/i.test(parts[1]) ? parts[1] : '';
    const uid = cookiePart.match(/ds_user_id=(\d+)/)?.[1] || username;
    return { username, password, uid, cookie: cookiePart, originalEmail };
  }
  const uid = line.match(/ds_user_id=(\d+)/)?.[1] || '';
  return { username: uid || 'ig_account', password: '', uid, cookie: line, originalEmail: '' };
}

export function parseBmLine(rawLine) {
  const line = String(rawLine || '').trim();
  if (!line) return null;
  if (line.includes('|')) {
    const [rawId, rawName] = line.split('|').map((s) => s.trim());
    const bmId = (rawId.match(/\d{8,22}/) || [])[0] || '';
    if (!bmId) return null;
    return { bmId, bmName: rawName || bmId };
  }
  const bmId = (line.match(/\d{8,22}/) || [])[0] || '';
  if (!bmId) return null;
  return { bmId, bmName: bmId };
}

/**
 * Parses either a pipe-delimited Via line (uid|pass|2FA|cookie|EAAG_token|...)
 * OR separate cookie + token strings into clean { cookieHeader, token, cUser }.
 * Strictly in-memory; NEVER log returned secrets.
 */
export function parseViaDirectAuth({ rawLine = '', cookie = '', token = '' } = {}) {
  let cleanCookie = String(cookie || '').trim();
  let cleanToken = String(token || '').trim();
  const raw = String(rawLine || '').trim();

  if (raw) {
    const parts = raw.split('|').map((s) => s.trim()).filter(Boolean);
    if (!cleanCookie) {
      const cPart = parts.find((p) => /c_user=\d+/i.test(p) && /xs=/i.test(p)) || (raw.includes('c_user=') ? raw : '');
      if (cPart) cleanCookie = cPart;
    }
    if (!cleanToken) {
      const eaagPart = parts.find((p) => /^EAAG[A-Za-z0-9]{40,}$/.test(p));
      const anyEaa = parts.find((p) => /^EAA[A-Za-z0-9]{40,}$/.test(p));
      const rxMatch = raw.match(/\b(EAAG[A-Za-z0-9]{40,350})\b/) || raw.match(/\b(EAA[A-Za-z0-9]{40,350})\b/);
      cleanToken = eaagPart || anyEaa || (rxMatch ? rxMatch[1] : '');
    }
  }

  // Keep only clean Facebook session cookies
  const keepNames = new Set(['c_user', 'xs', 'datr', 'sb', 'fr', 'ps_l', 'ps_n', 'i_user', 'wd']);
  const filteredPairs = [];
  let cUser = '';
  for (const part of cleanCookie.split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim();
    if (!keepNames.has(k) || !v) continue;
    if (k === 'c_user') cUser = v;
    filteredPairs.push(`${k}=${v}`);
  }

  return {
    cookieHeader: filteredPairs.join('; '),
    token: cleanToken,
    cUser,
  };
}

/**
 * React-safe input replacement that works reliably even when Chrome is minimized
 * and prevents duplicate text concatenation on controlled inputs.
 */
async function setReactInput(cli, selectorFnCode, value) {
  return cli.evalJs(`(() => {
    const inp = (${selectorFnCode})();
    if (!inp) return null;
    inp.scrollIntoView({ block: 'center' });
    inp.focus();
    inp.select();
    document.execCommand('selectAll', false, null);
    document.execCommand('insertText', false, ${JSON.stringify(String(value))});
    return inp.value;
  })()`);
}

async function typeIntoInput(cli, val, { inDialog = false, indexFromEnd = 0 } = {}) {
  const setVal = await setReactInput(
    cli,
    `() => {
      let root = document;
      if (${inDialog ? 'true' : 'false'}) {
        const dlgs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(d => d.offsetParent !== null && d.querySelector('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="password"])'));
        if (dlgs.length) root = dlgs[dlgs.length - 1];
      }
      const inputs = Array.from(root.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="password"])')).filter(i => i.offsetParent !== null);
      return inputs[inputs.length - 1 - ${indexFromEnd}] || null;
    }`,
    val
  );
  if (setVal !== null) {
    await sleep(300);
    return true;
  }
  return false;
}

async function waitForDialogText(cli, rxStr, maxWaitMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const txt = await cli.evalJs(`(() => {
      const dlgs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(d => d.offsetParent !== null);
      return dlgs.map(d => d.innerText).join('\\n---\\n');
    })()`).catch(() => '');
    if (new RegExp(rxStr, 'i').test(txt || '')) return txt;
    await sleep(700);
  }
  return '';
}

async function tickAccountsCenterCheckboxes(ig) {
  // Tick all unchecked account checkboxes (e.g. "Choose accounts for this email" in Meta Accounts Center)
  const domResult = await ig.evalJs(`(() => {
    const dlgs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(d => d.offsetParent !== null);
    const root = dlgs.length ? dlgs[dlgs.length - 1] : document;
    let ticked = 0;
    const coords = [];

    const inputs = Array.from(root.querySelectorAll('input[type="checkbox"]'));
    for (const cb of inputs) {
      if (cb.disabled) continue;
      if (cb.checked) continue;
      const boxTarget = cb.closest('label') || cb.closest('[role="checkbox"]') || cb.parentElement || cb;
      const r = (cb.getBoundingClientRect().width > 0 ? cb : boxTarget).getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      try {
        boxTarget.scrollIntoView({ block: 'center' });
        cb.click();
        if (!cb.checked && boxTarget !== cb) boxTarget.click();
      } catch {}
      const r2 = (cb.getBoundingClientRect().width > 0 ? cb : boxTarget).getBoundingClientRect();
      if (!cb.checked && r2.width > 0 && r2.height > 0) {
        coords.push({ x: Math.round(r2.left + r2.width / 2), y: Math.round(r2.top + r2.height / 2) });
      } else if (cb.checked) {
        ticked++;
      }
    }

    const roleBoxes = Array.from(root.querySelectorAll('[role="checkbox"]')).filter(el => !el.querySelector('input[type="checkbox"]'));
    for (const rb of roleBoxes) {
      if (rb.getAttribute('aria-disabled') === 'true') continue;
      if (rb.getAttribute('aria-checked') === 'true') continue;
      const r = rb.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      try {
        rb.scrollIntoView({ block: 'center' });
        rb.click();
      } catch {}
      const r2 = rb.getBoundingClientRect();
      if (rb.getAttribute('aria-checked') !== 'true') {
        coords.push({ x: Math.round(r2.left + r2.width / 2), y: Math.round(r2.top + r2.height / 2) });
      } else {
        ticked++;
      }
    }

    return { ticked, fallbackCoords: coords };
  })()`).catch(() => ({ ticked: 0, fallbackCoords: [] }));

  let totalTicked = Number(domResult?.ticked || 0);
  const fallbackCoords = Array.isArray(domResult?.fallbackCoords) ? domResult.fallbackCoords : [];
  if (fallbackCoords.length > 0) {
    await ig.send('Page.bringToFront').catch(() => {});
    await sleep(150);
    for (const pt of fallbackCoords) {
      await ig.trustedClick(pt.x, pt.y);
      totalTicked++;
      await sleep(300);
    }
  }
  return totalTicked;
}

async function dismissIgScrapingWarningIfNeeded(ig, log) {
  const cur = await ig.readLines(25);
  const isScraping =
    cur.url.includes('scraping_warning') ||
    cur.lines.some((l) => /suspect automated behavior|automated behavior on your account|hành vi tự động trên tài khoản/i.test(l));
  if (!isScraping) return false;
  log('Phát hiện cảnh báo scraping_warning IG — đang tự bấm Dismiss...');
  const hit =
    (await ig.clickButtonByRegex('^dismiss$|^bỏ qua$|^đóng$|^ok$', { trusted: true })) ||
    (await ig.clickButtonByRegex('^dismiss$|^bỏ qua$|^đóng$|^ok$', { trusted: false }));
  if (hit) {
    await sleep(3500);
    log(`Đã tự đóng cảnh báo scraping_warning (${hit.text}).`);
  }
  return true;
}

async function dismissAccountsCenterOverlayError(ig) {
  // Meta Accounts Center sometimes stacks a "This content is no longer available" + "OK" dialog on top of Add email
  const hasOverlay = await ig.evalJs(`(() => {
    const dlgs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(d => d.offsetParent !== null);
    if (!dlgs.length) return false;
    const top = dlgs[dlgs.length - 1];
    const txt = top.innerText || '';
    return /this content is no longer available|cannot be displayed right now|nội dung này hiện không hiển thị/i.test(txt);
  })()`).catch(() => false);
  if (hasOverlay) {
    await ig.clickButtonByRegex('^ok$|^close$|^đóng$', { inDialog: true, trusted: true }).catch(() => null);
    await sleep(1000);
    return true;
  }
  return false;
}

function extractMaskedEmailSentLine(lines) {
  const joined = (lines || []).join('\n');
  const m =
    joined.match(/(?:enter the code we sent to|we sent a (?:confirmation )?code to|nhập mã chúng tôi đã gửi đến|chúng tôi đã gửi mã đến)\s+([^\s\n]+@[^\s\n]+)/i) ||
    joined.match(/([a-z0-9_*.-]+@[a-z0-9_*.-]+\.[a-z]{2,})/i);
  return m ? m[1].replace(/[.,;!?]+$/, '') : '';
}

function isSameEmailOrMaskedMatch(shownEmail, targetEmail) {
  const s = String(shownEmail || '').trim().toLowerCase();
  const t = String(targetEmail || '').trim().toLowerCase();
  if (!s || !t) return false;
  if (s === t) return true;
  const [sUser, sDom] = s.split('@');
  const [tUser, tDom] = t.split('@');
  if (!sUser || !sDom || !tUser || !tDom) return false;
  // Convert masked stars (e.g. "k****e@k*******.com") into regex
  const esc = (p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*');
  return new RegExp(`^${esc(sUser)}$`, 'i').test(tUser) && new RegExp(`^${esc(sDom)}$`, 'i').test(tDom);
}

async function detectVisibleOriginalEmail(ig, fallbackEmail = '') {
  const known = String(fallbackEmail || '').trim();
  if (known) return known;
  const found = await ig.evalJs(`(() => {
    const txt = document.body?.innerText || '';
    const matches = txt.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}/gi) || [];
    return matches.find(e => !/kenzious\\.com$|@instagram\\.com$|@meta\\.com$|@facebook\\.com$/i.test(e)) || '';
  })()`).catch(() => '');
  return String(found || '').trim();
}

async function readAllDialogLines(ig) {
  return ig.evalJs(`(() => {
    const dlgs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(d => d.offsetParent !== null);
    const texts = dlgs.map(d => d.innerText || '');
    const joined = texts.join('\\n---\\n');
    const lines = joined.split('\\n').map(s => s.trim()).filter(Boolean);
    return {
      url: location.href,
      dlgCount: dlgs.length,
      texts,
      lines,
      hasContentUnavailable: /this content is no longer available|cannot be displayed right now|nội dung này hiện không hiển thị/i.test(joined),
    };
  })()`).catch(() => ({ url: '', dlgCount: 0, texts: [], lines: [], hasContentUnavailable: false }));
}

export async function unlockIgEmailCheckpointIfNeeded(ig, log, account = null) {
  // First clear any scraping_warning overlay if present
  await dismissIgScrapingWarningIfNeeded(ig, log);

  const cur = await ig.readLines(30);
  const needsUnlock =
    cur.url.includes('update_risky_contactpoint') ||
    cur.url.includes('accountscenter.instagram.com') ||
    cur.url.includes('/challenge/') ||
    cur.lines.some((l) => /email may not be secure|update email address|update_risky_contactpoint|add email|add an email address|enter your confirmation code|confirm it's you|email có thể không an toàn|cập nhật địa chỉ email|thêm địa chỉ email|nhập mã xác nhận|xác nhận đây là bạn/i.test(l));

  if (!needsUnlock) return { unlocked: false, email: null };

  log('Phát hiện checkpoint email IG — đang tự mở khóa bằng hộp thư nhận OTP...');
  const mailCfg = loadRunnerMailConfig();
  let mailbox;
  let useCloud = false;
  if (mailCfg.runnerApiKey) {
    try {
      mailbox = await generateCloudEmail('kzig');
      useCloud = true;
    } catch {
      mailbox = await createMailTm();
    }
  } else {
    mailbox = await createMailTm();
  }
  log(`Tạo hộp thư mở khóa: ${mailbox.address} (${mailbox.provider})`);

  // If on Instagram's "Your email may not be secure" screen, click "Update email address" first to preserve challenge_context
  if (cur.url.includes('update_risky_contactpoint') || cur.lines.some((l) => /update email address|cập nhật địa chỉ email/i.test(l))) {
    const clickedUpdate =
      (await ig.clickButtonByRegex('^update email address$|^cập nhật địa chỉ email$', { trusted: true })) ||
      (await ig.clickButtonByRegex('^update email address$|^cập nhật địa chỉ email$', { trusted: false }));
    if (clickedUpdate) {
      log(`Đã bấm "${clickedUpdate.text}" — đang chuyển sang Accounts Center...`);
      await sleep(5000);
    }
  }

  const afterNav = await ig.readLines(25);
  if (!afterNav.url.includes('dialog_type=add_contact_point')) {
    await ig.navigate('https://accountscenter.instagram.com/youraccount/contact_points/?contact_point_type=email&dialog_type=add_contact_point', 5500);
  }

  // Dismiss any stacked "This content is no longer available" popup if Meta rendered one on top of Add email
  await dismissAccountsCenterOverlayError(ig);

  // Detect original account email (from IG line or Accounts Center page) so we can auto-read tempmail.plus if Meta verifies the old email first!
  const originalEmail = await detectVisibleOriginalEmail(ig, account?.originalEmail || '');
  const canReadOriginal = isTempmailPlusEmail(originalEmail);
  const oldEmailBaselineId = canReadOriginal ? await getTempmailPlusLatestId(originalEmail) : 0;
  if (originalEmail) {
    log(`Phát hiện email gốc của IG: ${originalEmail}${canReadOriginal ? ' (hỗ trợ tự đọc OTP tempmail.plus!)' : ''}`);
  }

  let typed = false;
  for (let w = 0; w < 8; w++) {
    await dismissAccountsCenterOverlayError(ig);
    typed = (await typeIntoInput(ig, mailbox.address, { inDialog: true })) || (await typeIntoInput(ig, mailbox.address));
    if (typed) break;
    await sleep(1600);
  }
  if (!typed) {
    log('Cảnh báo: Chưa tìm thấy ô nhập email trong Accounts Center sau 12s chờ tải.');
  }
  await sleep(700);

  // Critical fix: Meta Accounts Center requires ticking the account checkbox under "Choose accounts for this email"
  // before the "Next" button becomes enabled (when rendered in multi-profile / choose-accounts layout).
  const tickedCount = await tickAccountsCenterCheckboxes(ig);
  if (tickedCount > 0) {
    log(`Đã tự động tích chọn ${tickedCount} tài khoản IG cho email mở khóa.`);
    await sleep(600);
  }

  // Dismiss overlay again right before Next just in case it popped late
  await dismissAccountsCenterOverlayError(ig);

  let nextClicked =
    (await ig.clickButtonByRegex('^next$|^continue$|^tiếp$|^tiếp tục$', { inDialog: true, trusted: true })) ||
    (await ig.clickButtonByRegex('^next$|^continue$|^tiếp$|^tiếp tục$', { trusted: true }));

  if (!nextClicked) {
    // Retry once after attempting checkbox tick again (in case React rendered checkbox lazily after email input)
    await tickAccountsCenterCheckboxes(ig);
    await sleep(700);
    nextClicked =
      (await ig.clickButtonByRegex('^next$|^continue$|^tiếp$|^tiếp tục$', { inDialog: true, trusted: false })) ||
      (await ig.clickButtonByRegex('^next$|^continue$|^tiếp$|^tiếp tục$', { trusted: false }));
  }

  await sleep(3500);

  // Verify screen actually moved off "Add email" / "Choose accounts for this email"
  // Read ALL visible [role="dialog"] text directly (avoids readLines(30) cutting off stacked Two Step Verification popups!)
  let dlgState = await readAllDialogLines(ig);
  let afterNext = await ig.readLines(120);
  const combinedLines = dlgState.lines.length ? [...dlgState.lines, ...afterNext.lines] : afterNext.lines;

  // Fail-fast if Meta's server explicitly rejected the OTP send request with error 1357031 ("This content is no longer available")
  if (dlgState.hasContentUnavailable && combinedLines.some((l) => /two step verification|check your email|enter the code we sent/i.test(l))) {
    throw new Error(
      `Meta chặn gửi OTP đổi email trên acc IG này (lỗi 1357031: "This content is no longer available" — acc đang bị khóa Locked / vừa kháng về trên thiết bị mới). Bỏ qua nhanh để không chờ 60s!`
    );
  }

  const stillOnAddEmail = combinedLines.some((l) => /choose accounts for this email|chọn tài khoản cho email này|^enter email$|^nhập email$/i.test(l))
    && !combinedLines.some((l) => /check your email|enter the code we sent|two step verification|nhập mã chúng tôi đã gửi/i.test(l));
  if (stillOnAddEmail) {
    const inlineErr = combinedLines.find((l) => /already|invalid|try again|limit|couldn't|error|đã được sử dụng|không hợp lệ|thử lại/i.test(l));
    if (inlineErr) {
      throw new Error(`Accounts Center từ chối email mở khóa (${mailbox.address}): ${inlineErr}`);
    }
    await dismissAccountsCenterOverlayError(ig);
    await tickAccountsCenterCheckboxes(ig);
    await sleep(500);
    await ig.clickButtonByRegex('^next$|^continue$|^tiếp$|^tiếp tục$', { inDialog: true, trusted: false });
    await sleep(3500);
    dlgState = await readAllDialogLines(ig);
    afterNext = await ig.readLines(120);
    if (dlgState.hasContentUnavailable) {
      throw new Error(
        `Meta chặn gửi OTP đổi email trên acc IG này (lỗi 1357031: "This content is no longer available" — acc đang bị khóa Locked trên thiết bị mới). Bỏ qua nhanh!`
      );
    }
  }

  const finalLines = dlgState.lines.length ? [...dlgState.lines, ...afterNext.lines] : afterNext.lines;
  const excludeTokens = [account?.username, account?.uid].filter(Boolean);

  // Stage 1: Check if Meta popped "Check your email — Enter the code we sent to <masked_old_email>" (verifying OLD email first!)
  const shownTargetEmail = extractMaskedEmailSentLine(finalLines);
  const askingOldEmail =
    Boolean(shownTargetEmail) &&
    !isSameEmailOrMaskedMatch(shownTargetEmail, mailbox.address) &&
    finalLines.some((l) => /check your email|enter the code we sent|confirm your identity|two step verification|nhập mã chúng tôi đã gửi/i.test(l));

  if (askingOldEmail) {
    if (!canReadOriginal) {
      throw new Error(
        `Acc IG đòi OTP xác minh từ mail gốc cũ (${shownTargetEmail}${originalEmail ? ` / ${originalEmail}` : ''}) — không thuộc hệ tempmail.plus nên bỏ qua nhanh.`
      );
    }
    log(`Meta yêu cầu OTP từ mail gốc cũ (${shownTargetEmail} → ${originalEmail}) — đang tự đọc tempmail.plus...`);
    const oldOtp = await pollTempmailPlusOtp(originalEmail, {
      afterId: oldEmailBaselineId,
      excludeTokens,
      maxWaitMs: 55000,
    });
    if (!oldOtp?.otp_code) {
      throw new Error(`Không nhận được OTP từ mail gốc cũ tempmail.plus (${originalEmail}).`);
    }
    log(`Đã nhận OTP xác minh mail gốc cũ (${originalEmail}): ${oldOtp.otp_code}`);

    (await typeIntoInput(ig, oldOtp.otp_code, { inDialog: true })) || (await typeIntoInput(ig, oldOtp.otp_code));
    await sleep(800);
    (await ig.clickButtonByRegex('^continue$|^next$|^confirm$|^tiếp tục$|^tiếp$|^xác nhận$', { inDialog: true, trusted: true })) ||
      (await ig.clickButtonByRegex('^continue$|^next$|^confirm$|^tiếp tục$|^tiếp$|^xác nhận$', { trusted: false }));
    await sleep(5000);

    // Check if Meta now asks a 2nd confirmation code for the NEW @kenzious.com email, or already finished!
    const postOld = await ig.readLines(30);
    const needsNewEmailOtp = postOld.lines.some((l) =>
      /enter confirmation code|enter the code|confirmation code|nhập mã xác nhận|mã xác nhận/i.test(l)
    ) || postOld.lines.some((l) => isSameEmailOrMaskedMatch(extractMaskedEmailSentLine([l]), mailbox.address));

    if (!needsNewEmailOtp) {
      (await ig.clickButtonByRegex('^close$|^done$|^ok$|^đóng$|^xong$', { inDialog: true })) ||
        (await ig.clickButtonByRegex('^close$|^done$|^ok$|^đóng$|^xong$'));
      await sleep(2000);
      log('Đã mở khóa checkpoint email IG thành công qua OTP mail gốc cũ!');
      return { unlocked: true, email: mailbox.address, originalEmail };
    }
    log(`Meta yêu cầu bước 2: xác nhận OTP trên email mới (${mailbox.address})...`);
  }

  // Stage 2: Poll NEW mailbox (@kenzious.com or Mail.tm) for confirmation OTP
  const otpMsg = useCloud
    ? await pollCloudInbox(mailbox.address, { wantOtp: true, maxWaitMs: 60000 })
    : await pollMailTmOtp(mailbox.token, 60000);

  if (!otpMsg?.otp_code) {
    throw new Error(`Không nhận được OTP 6 số mở khóa email IG (${mailbox.address}).`);
  }
  log(`Đã nhận OTP mở khóa email IG: ${otpMsg.otp_code}`);

  (await typeIntoInput(ig, otpMsg.otp_code, { inDialog: true })) || (await typeIntoInput(ig, otpMsg.otp_code));
  await sleep(800);
  (await ig.clickButtonByRegex('^next$|^confirm$|^continue$|^tiếp$|^xác nhận$|^tiếp tục$', { inDialog: true, trusted: true })) ||
    (await ig.clickButtonByRegex('^next$|^confirm$|^continue$|^tiếp$|^xác nhận$|^tiếp tục$', { trusted: false }));
  await sleep(5000);
  (await ig.clickButtonByRegex('^close$|^done$|^ok$|^đóng$|^xong$', { inDialog: true })) ||
    (await ig.clickButtonByRegex('^close$|^done$|^ok$|^đóng$|^xong$'));
  await sleep(2500);
  return { unlocked: true, email: mailbox.address, originalEmail };
}

/**
 * Fast fail-safe IG session pre-check right after cookie injection:
 * catches expired/logged-out cookies, suspended accounts, and 429 rate limits in ~5s instead of wasting 60s.
 */
async function precheckIgSession(ig, log) {
  await ig.navigate('https://www.instagram.com/accounts/edit/', 3500);
  // Wait briefly until page finishes hydrating or redirects to a challenge/checkpoint URL over proxy
  let st = await ig.readLines(35);
  for (let w = 0; w < 5; w++) {
    const u = String(st.url || '');
    if (st.lines.length >= 2 || /update_risky_contactpoint|scraping_warning|accountscenter|\/challenge\/|\/accounts\/login|\/accounts\/suspended/i.test(u)) {
      break;
    }
    await sleep(800);
    st = await ig.readLines(35);
  }
  const joined = st.lines.join(' ');
  const url = String(st.url || '');

  if (/429|please wait a few minutes|try again later|thử lại sau vài phút|quá nhiều yêu cầu/i.test(joined)) {
    throw new Error('Instagram 429 rate limit — please wait (cần đổi Proxy)');
  }
  if (url.includes('/accounts/login') || (/log in|đăng nhập/i.test(joined) && /sign up|đăng ký/i.test(joined) && !url.includes('challenge') && !url.includes('accountscenter') && !url.includes('update_risky_contactpoint') && !url.includes('scraping_warning'))) {
    throw new Error('Cookie IG đã hết hạn hoặc bị đăng xuất (DIE_COOKIE) — bỏ qua nhanh.');
  }
  if (url.includes('/accounts/suspended') || /we suspended your account|your account has been disabled|chúng tôi đã đình chỉ tài khoản|tài khoản của bạn đã bị vô hiệu hóa/i.test(joined)) {
    throw new Error('Tài khoản IG đã bị khóa / đình chỉ (SUSPENDED) — bỏ qua nhanh.');
  }
  return st;
}

async function waitAndClickButtonByRegex(cli, rxStr, { inDialog = false, trusted = false, maxWaitMs = 15000, pollMs = 600 } = {}) {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const hit = await cli.clickButtonByRegex(rxStr, { inDialog, trusted }).catch(() => null);
    if (hit) return hit;
    await sleep(pollMs);
  }
  return null;
}

async function completeConvertToBusinessWizard(cli, log) {
  // Smart DOM-driven wizard (works reliably even over 2-4s Residential US proxies!)
  const bizHit = await waitAndClickButtonByRegex(cli, '^business|^doanh nghiệp', { maxWaitMs: 16000 });
  if (!bizHit) {
    log('Convert Business: Chưa thấy tùy chọn Business trên trang hiện tại.');
    return false;
  }
  await sleep(700);
  await waitAndClickButtonByRegex(cli, '^next$|^tiếp$|^tiếp tục$', { maxWaitMs: 12000 });
  await sleep(1500);
  await waitAndClickButtonByRegex(cli, '^next$|^tiếp$|^tiếp tục$', { maxWaitMs: 12000 });

  // Wait up to 16s until category radio options render
  const catStart = Date.now();
  let catPicked = false;
  while (Date.now() - catStart < 16000) {
    catPicked = await cli.evalJs(`(() => {
      const radios = Array.from(document.querySelectorAll('input[type="radio"]'));
      if (!radios.length) return false;
      const labels = Array.from(document.querySelectorAll('label, div[role="radio"], span, div'))
        .filter(e => e.offsetParent !== null && /shopping\\s*&\\s*retail|mua sắm\\s*&\\s*bán lẻ/i.test((e.innerText || '').trim()));
      for (const l of labels) {
        const radio = l.querySelector('input[type="radio"]') || l.closest('label')?.querySelector('input[type="radio"]');
        if (radio) { radio.click(); return true; }
      }
      radios[0].click();
      return true;
    })()`).catch(() => false);
    if (catPicked) break;
    await sleep(600);
  }

  await sleep(800);
  await waitAndClickButtonByRegex(cli, '^done$|^next$|^xong$|^tiếp$', { maxWaitMs: 12000 });
  await sleep(2000);
  await waitAndClickButtonByRegex(cli, "don't use my contact info|không dùng thông tin liên hệ|^continue$|^ok$|^tiếp tục$|^skip$|^bỏ qua$", { maxWaitMs: 12000 });
  await sleep(1800);
  await waitAndClickButtonByRegex(cli, "don't use my contact info|không dùng thông tin liên hệ|^done$|^ok$|^skip$|^xong$|^bỏ qua$", { maxWaitMs: 8000 });
  await sleep(2500);
  return true;
}

async function convertNewIg(ig, log, account = null) {
  log('Convert New: Kiểm tra trạng thái Business/Personal...');
  await precheckIgSession(ig, log);
  await unlockIgEmailCheckpointIfNeeded(ig, log, account);
  let editState = await ig.readLines(45);
  if (editState.url.includes('accountscenter') || editState.url.includes('update_risky_contactpoint') || editState.url.includes('scraping_warning')) {
    await ig.navigate('https://www.instagram.com/accounts/edit/', 6500);
    await dismissIgScrapingWarningIfNeeded(ig, log);
    editState = await ig.readLines(45);
  }
  const isBusiness = editState.lines.some((l) =>
    /business tools and controls|creator tools and controls|công cụ và kiểm soát dành cho doanh nghiệp|công cụ và kiểm soát dành cho người sáng tạo/i.test(l)
  );

  if (isBusiness) {
    log('Convert New (1/2): Chuyển Business → Personal để nhả BM cũ...');
    await ig.navigate('https://www.instagram.com/accounts/professional_account_tools/', 5500);
    await waitAndClickButtonByRegex(ig, '^switch to personal|^chuyển sang tài khoản cá nhân', { maxWaitMs: 14000 });
    await sleep(1800);
    await waitAndClickButtonByRegex(ig, '^switch to personal|^switch back$|^confirm$|^chuyển sang tài khoản cá nhân|^chuyển lại$|^xác nhận$', { maxWaitMs: 12000 });
    await sleep(7500);
  }

  log('Convert New (2/2): Chuyển Personal → Business (Shopping & retail)...');
  await ig.navigate('https://www.instagram.com/accounts/convert_to_professional_account/', 4500);
  await completeConvertToBusinessWizard(ig, log);

  // Confirm Business mode active (wait up to 10s for /accounts/edit/ hydration over Residential proxy)
  await ig.navigate('https://www.instagram.com/accounts/edit/', 4500);
  let okBiz = false;
  for (let w = 0; w < 6; w++) {
    const check = await ig.readLines(40);
    if (check.lines.some((l) => /business tools and controls|công cụ và kiểm soát dành cho doanh nghiệp/i.test(l))) {
      okBiz = true;
      break;
    }
    if (check.lines.length >= 6) break;
    await sleep(1200);
  }
  log(okBiz ? 'Convert New hoàn tất — IG đã ở chế độ Business sạch.' : 'Cảnh báo: Chưa thấy mục Business tools and controls sau Convert New.');
}

async function ensureCleanPost(ig, username, log, account = null) {
  await ig.navigate(`https://www.instagram.com/${username}/`, 5500);
  await unlockIgEmailCheckpointIfNeeded(ig, log, account);
  const afterChk = await ig.readLines(15);
  if (afterChk.url.includes('accountscenter') || afterChk.url.includes('update_risky_contactpoint') || afterChk.url.includes('scraping_warning')) {
    await ig.navigate(`https://www.instagram.com/${username}/`, 5500);
  }
  const postHref = await ig.evalJs(`(() => {
    const a = Array.from(document.querySelectorAll('a[href*="/p/"]')).find(x => x.offsetParent !== null);
    return a ? a.getAttribute('href') : null;
  })()`);
  if (postHref) {
    log(`IG đã có sẵn bài viết: ${postHref}`);
    return `https://www.instagram.com${postHref}`;
  }

  log('IG chưa có bài viết — đang tự đăng 1 ảnh sạch...');
  const tmpPng = path.join(os.tmpdir(), `kz_clean_${Date.now()}.png`);
  fs.writeFileSync(tmpPng, Buffer.from(CLEAN_PNG_BASE64, 'base64'));
  try {
    await ig.clickButtonByRegex('^create$|^new post$|^tạo$|^bài viết mới$');
    await sleep(1500);
    await ig.clickButtonByRegex('^post$|^bài viết$');
    await sleep(1500);
    await ig.send('DOM.enable');
    const doc = await ig.send('DOM.getDocument', { depth: -1 });
    const inp = await ig.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type="file"]' });
    if (!inp?.nodeId) throw new Error('Không tìm thấy input upload ảnh trên Instagram.');
    await ig.send('DOM.setFileInputFiles', { nodeId: inp.nodeId, files: [tmpPng] });
    await sleep(3000);
    await ig.clickButtonByRegex('^next$|^tiếp$', { inDialog: true });
    await sleep(1800);
    await ig.clickButtonByRegex('^next$|^tiếp$', { inDialog: true });
    await sleep(1800);
    await ig.clickButtonByRegex('^share$|^chia sẻ$', { inDialog: true });
    await sleep(6000);
  } finally {
    try { fs.unlinkSync(tmpPng); } catch {}
  }

  await ig.navigate(`https://www.instagram.com/${username}/`, 5000);
  const newHref = await ig.evalJs(`(() => {
    const a = Array.from(document.querySelectorAll('a[href*="/p/"]')).find(x => x.offsetParent !== null);
    return a ? a.getAttribute('href') : null;
  })()`);
  if (!newHref) throw new Error('Không tìm thấy bài viết sau khi đăng ảnh.');
  log(`Đã đăng ảnh sạch thành công: ${newHref}`);
  return `https://www.instagram.com${newHref}`;
}

/**
 * MODE 1: Reg BM3 (BM350) directly from Instagram + Auto Share Full Admin to Via via *@kenzious.com
 */
export async function runRegBm3FromIg(account, options, log) {
  const igPort = Number(options.igPort || 9224);
  const viaPort = Number(options.viaPort || 9222);
  const viaDisplayName = String(options.viaDisplayName || 'Kenzious Admin').trim();

  const igTab = await findOrCreateTab(igPort, 'instagram.com', 'https://www.instagram.com/');
  const ig = await connectCdp(igTab.webSocketDebuggerUrl);

  try {
    // Keep IG browser RAM & fingerprint state 100% clean between accounts (no leftover localStorage/IndexedDB/Cache/Cookies)
    await pruneExtraTabs(igPort, 2).catch(() => {});
    await ig.navigate('about:blank', 400).catch(() => {});
    const wiped = await clearMetaBrowserState(ig);
    log(`Đã dọn sạch toàn bộ Cookie, Cache, localStorage & IndexedDB (${wiped.clearedOrigins} origin IG/FB) trên Chrome ${igPort} như máy mới.`);

    // 1. Inject IG cookie
    if (account.cookie) {
      const n = await injectInstagramCookieString(ig, account.cookie);
      log(`Đã nạp ${n} cookie IG vào Chrome ${igPort}.`);
    }

    // 2. Fast Pre-Check + Convert New (catches DIE/SUSPENDED/429 in ~5s, unlocks email checkpoint, detaches old BM)
    if (options.skipConvertIfBusiness) {
      await precheckIgSession(ig, log);
      await unlockIgEmailCheckpointIfNeeded(ig, log, account);
      const st = await ig.readLines(35);
      if (!st.lines.some((l) => /business tools and controls|công cụ và kiểm soát dành cho doanh nghiệp/i.test(l))) {
        await convertNewIg(ig, log, account);
      } else {
        log('IG đã ở chế độ Business sạch (bỏ qua Convert New lặp lại).');
      }
    } else {
      await convertNewIg(ig, log, account);
    }

    // 3. Clear FB cookies on 9224 so MBS logs in purely via Instagram
    await clearDomainCookies(ig, 'facebook.com');
    log(`Đã xóa cookie Facebook cũ trên Chrome ${igPort} để mở luồng Continue with Instagram (không cần popup).`);

    const mbsTab = await findOrCreateTab(igPort, 'business.facebook.com', 'https://business.facebook.com/');
    const mbs = await connectCdp(mbsTab.webSocketDebuggerUrl);
    let bmId = '';
    let bmName = '';
    let creationLimit = '';
    let adAccountId = '';
    let inviteEmail = '';
    let inviteMailbox = null;
    let inviteUrl = '';
    let inviteMethod = 'MBS UI';

    try {
      // Step A: Load loginpage first so Meta sets anonymous datr cookie & generates a fresh f3_request_id
      await mbs.navigate(
        'https://business.facebook.com/business/loginpage/?next=' +
          encodeURIComponent('https://business.facebook.com/latest/settings/business_info') +
          '&login_options%5B0%5D=FB&login_options%5B1%5D=IG&login_options%5B2%5D=SSO&config_ref=biz_login_tool_flavor_mbs',
        5500
      );

      // Step B: Hook window.open, DOM-click "Continue with Instagram" to capture Meta's fresh loginrequest/ig URL,
      // then navigate same-tab with is_ig_oidc_with_redirect=true (100% immune to Chrome popup blocker!)
      const capturedUrl = await mbs.evalJs(`(async () => {
        let cap = '';
        const origOpen = window.open;
        window.open = function(u) { cap = String(u || ''); return null; };
        try {
          for (let i = 0; i < 28; i++) {
            const btn = Array.from(document.querySelectorAll('div[role="button"], button, a'))
              .find(e => e.offsetParent !== null && /^continue with instagram$|^tiếp tục bằng instagram$/i.test((e.innerText || '').trim()));
            if (btn) {
              btn.click();
              await new Promise(r => setTimeout(r, 900));
              if (cap) break;
            }
            await new Promise(r => setTimeout(r, 800));
          }
        } finally {
          window.open = origOpen;
        }
        if (!cap) return '';
        const full = new URL(cap, location.origin);
        full.searchParams.set('is_ig_oidc_with_redirect', 'true');
        return full.toString();
      })()`);

      if (!capturedUrl) {
        throw new Error('Không bắt được URL loginrequest/ig từ nút Continue with Instagram.');
      }
      log('Đã lấy URL IG OIDC trực tiếp (không cần popup) — đang chuyển hướng...');
      await mbs.navigate(capturedUrl, 6000);

      // Step C: Handle Instagram OIDC consent ("Log in as <user>") OR force_authentication password re-check
      let forceAuthTried = false;
      for (let w = 0; w < 24; w++) {
        const curUrl = await mbs.evalJs('location.href').catch(() => '');
        if (curUrl.includes('instagram.com/oauth/oidc')) {
          const approved = await mbs.clickButtonByRegex('log in as|continue as|đăng nhập bằng');
          if (approved) {
            log(`Đã duyệt OAuth IG trực tiếp trên tab: ${approved.text}`);
            await sleep(10500);
            break;
          }
        } else if (!forceAuthTried && curUrl.includes('instagram.com/accounts/login') && (curUrl.includes('force_authentication') || curUrl.includes('platform_app_id='))) {
          if (account.password) {
            forceAuthTried = true;
            log('OIDC yêu cầu xác thực lại mật khẩu IG (force_authentication) — đang tự điền mật khẩu từ RAM...');
            await sleep(1500);
            const filled = await mbs.evalJs(`(() => {
              const all = Array.from(document.querySelectorAll('input')).filter(i => i.offsetParent !== null);
              const u = all.find(i => i.type === 'text' || i.type === 'email');
              const p = all.find(i => i.type === 'password');
              if (!p) return false;
              if (u && !u.value) {
                u.focus(); document.execCommand('selectAll', false, null); document.execCommand('insertText', false, ${JSON.stringify(account.username || '')});
              }
              p.focus(); document.execCommand('selectAll', false, null); document.execCommand('insertText', false, ${JSON.stringify(account.password)});
              return p.value.length > 0;
            })()`).catch(() => false);
            if (filled) {
              await sleep(700);
              await waitAndClickButtonByRegex(mbs, '^log in$|^continue$|^đăng nhập$|^tiếp tục$', { trusted: true, maxWaitMs: 8000 });
              await sleep(8500);
              continue;
            }
          }
        } else if (curUrl.includes('business.facebook.com/latest') || curUrl.includes('ig_user_info/collect_form')) {
          log('MBS đã tự chuyển thẳng vào trang cài đặt BM của Instagram.');
          await sleep(2500);
          break;
        }
        await sleep(1200);
      }

      // Check if MBS landed on Home/Onboarding, IG checkpoint, Business conversion wizard, or already generated a Shadow BM
      let mbsLanding = await mbs.readLines(30);
      log(`MBS landing URL: ${mbsLanding.url.slice(0, 120)}`);

      // If OIDC redirected to convert_to_professional_account (IG still Personal), complete conversion right on this tab!
      if (mbsLanding.url.includes('convert_to_professional_account')) {
        log('OIDC yêu cầu chuyển tài khoản IG sang Business ngay trên luồng — đang tự hoàn tất...');
        await completeConvertToBusinessWizard(mbs, log);
        await sleep(5000);
        mbsLanding = await mbs.readLines(30);
        log(`MBS landing URL (sau chuyển Business): ${mbsLanding.url.slice(0, 120)}`);
      }

      // Helper: reliably accept Meta Business Suite "Accept Terms" gate (ig_user_info/collect_form)
      // Uses Page.bringToFront + DOM .click() (Meta React ignores unfocused synthetic coords) and polls up to 16s for redirect.
      const acceptCollectFormTermsIfNeeded = async (stageLabel = '') => {
        const snap = await mbs.readLines(30).catch(() => ({ url: '', lines: [] }));
        const isCollectForm =
          snap.url.includes('ig_user_info/collect_form') ||
          snap.lines.some((l) => /accept terms to continue|chấp nhận điều khoản để tiếp tục/i.test(l));
        if (!isCollectForm) return snap;

        log(`Phát hiện màn Accept Terms (ig_user_info/collect_form${stageLabel ? ` · ${stageLabel}` : ''}) — đang focus tab & bấm Accept...`);
        await mbs.send('Page.bringToFront').catch(() => {});
        await sleep(300);

        const domClicked = await mbs.evalJs(`(() => {
          const btns = Array.from(document.querySelectorAll('button, [role="button"]'));
          const b = btns.find((el) => /^accept$|^chấp nhận$|^đồng ý$|^continue$|^tiếp tục$/i.test((el.innerText || el.getAttribute('aria-label') || '').trim()));
          if (!b) return '';
          b.scrollIntoView({ block: 'center' });
          b.click();
          return (b.innerText || b.getAttribute('aria-label') || 'Accept').trim();
        })()`).catch(() => '');

        if (domClicked) {
          log(`Đã bấm "${domClicked}" (DOM click) trên màn Accept Terms — chờ chuyển vào BM...`);
        } else {
          const fallbackHit = await waitAndClickButtonByRegex(mbs, '^accept$|^chấp nhận$|^đồng ý$|^continue$|^tiếp tục$', { trusted: true, maxWaitMs: 8000 });
          if (fallbackHit) {
            log(`Đã bấm "${fallbackHit.text}" trên màn Accept Terms — chờ chuyển vào BM...`);
          }
        }

        let leftCollectForm = false;
        for (let tick = 0; tick < 8; tick++) {
          await sleep(2000);
          const curUrl = await mbs.evalJs('location.href').catch(() => '');
          if (curUrl && !curUrl.includes('ig_user_info/collect_form')) {
            leftCollectForm = true;
            break;
          }
          // At tick 3 (6s), retry once with trusted click + DOM click if still stuck
          if (tick === 3) {
            await mbs.send('Page.bringToFront').catch(() => {});
            await mbs.clickButtonByRegex('^accept$|^chấp nhận$|^đồng ý$|^continue$|^tiếp tục$', { trusted: true }).catch(() => null);
          }
        }
        if (leftCollectForm) await sleep(2000);
        const afterSnap = await mbs.readLines(30).catch(() => snap);
        log(`MBS landing URL (sau Accept Terms): ${afterSnap.url.slice(0, 120)}`);
        return afterSnap;
      };

      // If MBS landed on "Accept Terms to continue to Meta Business Suite" (ig_user_info/collect_form), click Accept!
      mbsLanding = await acceptCollectFormTermsIfNeeded('OIDC');

      // If IG OIDC redirected to update_risky_contactpoint / scraping_warning / accountscenter, unlock right here & re-enter OIDC!
      if (/update_risky_contactpoint|scraping_warning|accountscenter\.instagram\.com|\/challenge\//i.test(mbsLanding.url)) {
        log('OIDC gặp checkpoint Instagram — đang tự mở khóa rồi tiếp tục đăng nhập MBS...');
        await unlockIgEmailCheckpointIfNeeded(mbs, log, account);
        // Retry OIDC once cleanly after unlocking checkpoint
        await mbs.navigate(capturedUrl, 6000);
        for (let w = 0; w < 8; w++) {
          const curUrl = await mbs.evalJs('location.href').catch(() => '');
          if (curUrl.includes('instagram.com/oauth/oidc')) {
            const approved = await mbs.clickButtonByRegex('log in as|continue as|đăng nhập bằng');
            if (approved) {
              log(`Đã duyệt lại OAuth IG sau khi mở khóa: ${approved.text}`);
              await sleep(9000);
              break;
            }
          } else if (curUrl.includes('business.facebook.com/latest')) {
            await sleep(2500);
            break;
          }
          await sleep(1200);
        }
        mbsLanding = await mbs.readLines(30);
        log(`MBS landing URL (sau mở khóa): ${mbsLanding.url.slice(0, 120)}`);
      }

      // Helper to read hydrated business_info (waits up to 14s over Residential proxies so real BM Name & Creation Limit always load!)
      const readHydratedBmInfo = async () => {
        let latest = { url: '', bmId: '', bmName: '', limit: '', sample: [] };
        for (let w = 0; w < 9; w++) {
          latest = await mbs.evalJs(`(() => {
            const url = location.href;
            const bmMatch = url.match(/business_id=(\\d+)/);
            const lines = (document.body?.innerText || '').split('\\n').map(s => s.trim()).filter(Boolean);
            const idLine = lines.find(l => /business portfolio id|id trang quản lý/i.test(l)) || '';
            const bmId = (bmMatch && bmMatch[1]) || (idLine.match(/(\\d{10,20})/)?.[1] || '');
            const limIdx = lines.findIndex(l => /ad account creation limit|giới hạn tạo tài khoản quảng cáo/i.test(l));
            const limit = limIdx >= 0 ? (lines[limIdx + 1] || '') : '';
            const nameIdx = lines.findIndex(l => /business portfolio info|thông tin trang quản lý/i.test(l));
            let bmName = '';
            if (nameIdx >= 0) {
              const cand = lines.slice(nameIdx + 1, nameIdx + 5).find(l => l && !/permanently delete|xóa vĩnh viễn|business portfolio id|id trang quản lý|primary page/i.test(l));
              if (cand) bmName = cand;
            }
            return { url, bmId, bmName, limit, sample: lines.slice(0, 15) };
          })()`).catch(() => latest);
          if (latest.bmId && latest.limit) break;
          if (!latest.bmId && /loginpage|collect_form/i.test(latest.url)) break;
          await sleep(1600);
        }
        return latest;
      };

      // If MBS hasn't created a BM yet, opening Boost -> "Without a Facebook ad account" or clicking "Get started" triggers Shadow BM creation!
      await mbs.navigate('https://business.facebook.com/latest/settings/business_info', 5500);
      await acceptCollectFormTermsIfNeeded('business_info');
      let info = await readHydratedBmInfo();

      // Fallback: if IG is brand-new & has 0 BM yet, trigger 1 Boost -> Without a Facebook ad account -> Continue to spawn Shadow BM + TKQC!
      if (!info.bmId) {
        log(`IG chưa có Shadow BM sẵn (${info.url.slice(0, 90)}) — đang kích hoạt tạo BM + TKQC qua Boost (Without a Facebook ad account)...`);
        const postUrl = await ensureCleanPost(ig, account.username, log, account);
        await ig.navigate(postUrl, 5000);
        await ig.clickButtonByRegex('^boost post$|^boost$', { trusted: true });
        await sleep(6000);
        const bTabs = await listCdpTabs(igPort);
        const bTab = bTabs.find((t) => t.url.includes('/b/')) || igTab;
        const bCli = bTab.id === igTab.id ? ig : await connectCdp(bTab.webSocketDebuggerUrl);
        try {
          await bCli.clickButtonByRegex('without a facebook ad account|không dùng tài khoản quảng cáo', { trusted: true });
          await sleep(3000);
          await bCli.clickButtonByRegex('^continue$|^tiếp tục$|^next$', { trusted: true });
          await sleep(9000);
          log('Đã kích Boost Without a Facebook ad account → kiểm tra lại BM vừa sinh...');
        } finally {
          if (bCli !== ig) bCli.close();
        }
        await mbs.navigate('https://business.facebook.com/latest/settings/business_info', 5500);
        info = await readHydratedBmInfo();
      }

      bmId = info.bmId;
      bmName = info.bmName;
      creationLimit = info.limit;
      if (!bmId) throw new Error(`Không lấy được BM ID từ MBS (${info.url}). Lines: ${(info.sample || []).join(' | ')}`);
      log(`ĐÃ REG THÀNH CÔNG BM MỚI: ${bmName || bmId} (ID: ${bmId}, Ad account creation limit = ${creationLimit || '?'})!`);

      // 5. Read any pre-created Ad Account inside this new BM
      await mbs.navigate(`https://business.facebook.com/latest/settings/ad_accounts?business_id=${bmId}`, 6000);
      const actRow = await mbs.evalJs(`(() => {
        const rows = Array.from(document.querySelectorAll('tr, [role="row"]')).map(r => r.innerText);
        const m = rows.join(' ').match(/\\b(\\d{14,18})\\b/);
        return m ? m[1] : '';
      })()`);
      adAccountId = actRow || '';
      if (adAccountId) log(`Phát hiện TKQC có sẵn trong BM ${bmId}: ${adAccountId}`);

      // 6. Generate isolated invite mailbox (Cloud Mail prefix/domain OR Mail.tm per user config) & Invite Full Admin
      inviteMailbox = await generateInviteMailbox('kzbm');
      inviteEmail = inviteMailbox.address;
      log(`Tạo hộp thư (${inviteMailbox.provider === 'mail.tm' ? 'Mail.tm' : 'Cloud Mail'}) tự nhận link BM: ${inviteEmail}`);

      const hybridRes = await tryMbsGraphInviteAdmin(mbs, bmId, inviteEmail, log);
      inviteMethod = hybridRes.ok ? 'Hybrid Graph API' : 'MBS UI';
      if (!hybridRes.ok) {
        log(`Chuyển sang luồng mời UI MBS (${hybridRes.reason || 'IG-only session'})...`);
        await mbs.navigate(`https://business.facebook.com/latest/settings/business_users?business_id=${bmId}`, 6000);
        // Dismiss any first-time MBS tour popover ("Switch between your user profiles" -> Done/Close)
        await mbs.evalJs(`(() => {
          for (const d of document.querySelectorAll('[role="dialog"]')) {
            if (/switch between your user profiles/i.test(d.innerText || '')) {
              const b = Array.from(d.querySelectorAll('button, div[role="button"]')).find(e => /^done$|^close$/i.test((e.innerText || '').trim()));
              if (b) b.click();
            }
          }
        })()`);
        await sleep(800);

        let invOpened = false;
        for (let w = 0; w < 6; w++) {
          await mbs.clickButtonByRegex('^invite people$|^mời mọi người$');
          const dlgTxt = await waitForDialogText(mbs, 'enter email addresses|nhập địa chỉ email', 4000);
          if (dlgTxt) { invOpened = true; break; }
          await sleep(1000);
        }
        if (!invOpened) throw new Error('Không mở được hộp thoại Invite people trên BM mới.');

        const okType = await typeIntoInput(mbs, inviteEmail, { inDialog: true });
        if (!okType) throw new Error('Không tìm thấy ô nhập email mời BM.');
        await mbs.pressEnter();
        await sleep(1400);

        // Step 1 -> Step 2 (wait specifically for heading "Give access to the business portfolio")
        for (let t = 0; t < 3; t++) {
          await mbs.clickButtonByRegex('^next$|^tiếp$', { inDialog: true });
          if (await waitForDialogText(mbs, 'give access to the business portfolio|cấp quyền truy cập vào', 5000)) break;
          await sleep(800);
        }

        // Enable Full Access: Everything ("Manage")
        const fullOn = await mbs.evalJs(`(() => {
          const dlgs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(d => d.offsetParent !== null && !/switch between your user profiles/i.test(d.innerText || ''));
          const d = dlgs[dlgs.length - 1];
          const sw = d?.querySelector('input[aria-label="Manage"], input[aria-label="Quản lý"]');
          if (!sw) return false;
          sw.scrollIntoView({ block: 'center' });
          if (!sw.checked) sw.click();
          return sw.checked;
        })()`);
        if (!fullOn) throw new Error('Không bật được công tắc Full Access (Manage) khi mời BM.');
        await sleep(1000);

        // Step 2 -> Step 3 ("Assign business assets")
        for (let t = 0; t < 3; t++) {
          await mbs.clickButtonByRegex('^next$|^tiếp$', { inDialog: true });
          if (await waitForDialogText(mbs, 'assign business assets|chỉ định tài sản doanh nghiệp', 5000)) break;
          await sleep(800);
        }

        // Step 3 -> Step 4 ("Review invitation")
        for (let t = 0; t < 3; t++) {
          await mbs.clickButtonByRegex('^next$|^tiếp$', { inDialog: true });
          if (await waitForDialogText(mbs, 'review invitation|xem lại lời mời', 5000)) break;
          await sleep(800);
        }

        const sent = await mbs.clickButtonByRegex('^invite with|^send invitation$|^send request$|^gửi lời mời$|^mời với|^invite$', { inDialog: true });
        if (!sent) throw new Error('Không bấm được nút gửi lời mời BM.');
        await sleep(3000);
        log(`Đã gửi lời mời Full Admin (${sent.text}) tới ${inviteEmail} — đang chờ Cloudflare Email Worker bắt link...`);
      }
    } finally {
      mbs.close();
    }

    // 7. Poll Mailbox (Cloud Mail OR Mail.tm) for Meta BM invitation link
    const invMail = await pollInviteMailbox(inviteMailbox || inviteEmail, { wantInvite: true, maxWaitMs: 75000 });
    if (!invMail?.invite_url) {
      throw new Error(`Chưa nhận được email mời BM về ${inviteEmail} sau 75s.`);
    }
    inviteUrl = invMail.invite_url;
    log(`${inviteMailbox?.provider === 'mail.tm' ? 'Mail.tm' : 'Cloudflare Email Worker'} đã bắt được link mời BM (${invMail.subject || 'Meta Invite'})!`);

    // 7b. Auto-save to BM3 Vault (VPS DB) immediately so the link is never lost even in detached Headless mode
    const savedVault = await saveBmVaultEntry({
      bm_id: bmId,
      bm_name: bmName || account.username || bmId,
      creation_limit: creationLimit || '1',
      ad_account_id: adAccountId || '',
      source_type: 'ig_reg_bm3',
      source_label: account.username || account.uid || '',
      invite_email: inviteEmail,
      invite_url: inviteUrl,
      mail_token: inviteMailbox?.token || '',
      status: 'pending',
      notes: `Reg từ IG @${account.username} (${inviteMethod}${inviteMailbox?.provider === 'mail.tm' ? ' · Mail.tm' : ''})`,
    });
    if (savedVault?.id) {
      log(`Đã lưu BM ${bmId} (Limit ${creationLimit || '?'}) + link mời vào Kho BM3 (#${savedVault.id}).`);
    }

    // 8. Phase separation: if autoAcceptOnVia === false, stop cleanly here (100% detached Headless BM3 factory!)
    if (options.autoAcceptOnVia === false) {
      log(`HOÀN TẤT LƯU KHO: BM ${bmId} (${bmName || 'IG BM'}, limit ${creationLimit || '?'}) đã sẵn sàng trong Kho BM3 để phân phối cho Via!`);
      return {
        username: account.username,
        bmId,
        bmName,
        creationLimit: creationLimit || '1',
        adAccountId,
        inviteEmail,
        inviteUrl,
        vaultId: savedVault?.id || null,
        status: 'success',
      };
    }

    // Acquire shared Via-port lock when running multi-worker so two workers never collide on the same Via Chrome port
    const runAccept = async () =>
      acceptBmInviteOnPort({
        viaPort,
        bmId,
        bmName: bmName || 'IG BM3',
        inviteUrl,
        inviteEmail,
        mailToken: inviteMailbox?.token || '',
        excludeIds: [invMail.id],
        viaDisplayName,
        viaPassword: String(options._viaPassword || ''),
        log,
      });
    const accRes = typeof options._withViaLock === 'function' ? await options._withViaLock(runAccept) : await runAccept();

    if (!accRes.portOpen) {
      log(`Chrome Via port ${viaPort} đang đóng — đã lưu sẵn BM ${bmId} (limit ${creationLimit || '?'}) vào Kho BM3 (${inviteEmail})!`);
      return {
        username: account.username,
        bmId,
        bmName,
        creationLimit: creationLimit || '1',
        adAccountId,
        inviteEmail,
        inviteUrl,
        vaultId: savedVault?.id || null,
        status: 'warning',
      };
    }

    if (accRes.accepted && savedVault?.id) {
      await updateBmVaultStatus(savedVault.id, { status: 'claimed', claimed_by_via: `Chrome:${viaPort}` });
    }

    log(
      accRes.pausedAtPassword
        ? `BM ${bmId} (${bmName || 'IG BM3'}) đã qua bước Accept — đang chờ xác nhận mật khẩu trên Chrome ${viaPort}.`
        : `HOÀN TẤT: BM ${bmId} (${bmName || 'IG BM3'}, limit ${creationLimit || '3'}) + TKQC ${adAccountId || '(sẵn sàng tạo 3 TKQC)'} đã bàn giao sang Via ${viaPort}!`
    );

    return {
      username: account.username,
      bmId,
      bmName,
      creationLimit: creationLimit || '3',
      adAccountId,
      inviteEmail,
      inviteUrl,
      vaultId: savedVault?.id || null,
      status: accRes.pausedAtPassword ? 'warning' : 'success',
    };
  } finally {
    ig.close();
  }
}

/**
 * MODE 2: Spawn new TKQC directly inside Target BM from clean IG (5-step proven order)
 */
export async function runSpawnTkqcIntoBm(account, options, log) {
  const igPort = Number(options.igPort || 9224);
  const viaPort = Number(options.viaPort || 9222);
  const targetBmId = String(options.targetBmId || '').trim();
  const forceConvertNew = Boolean(options.forceConvertNew);
  if (!targetBmId) throw new Error('Thiếu Target BM ID để nối Instagram và đẻ TKQC.');

  const igTab = await findOrCreateTab(igPort, 'instagram.com', 'https://www.instagram.com/');
  const ig = await connectCdp(igTab.webSocketDebuggerUrl);

  try {
    await pruneExtraTabs(igPort, 2).catch(() => {});
    await ig.navigate('about:blank', 400).catch(() => {});
    const wiped = await clearMetaBrowserState(ig);
    log(`Đã dọn sạch toàn bộ Cookie, Cache, localStorage & IndexedDB (${wiped.clearedOrigins} origin IG/FB) trên Chrome ${igPort}.`);

    if (account.cookie) {
      const n = await injectInstagramCookieString(ig, account.cookie);
      log(`Đã nạp ${n} cookie IG vào Chrome ${igPort}.`);
    }

    await ig.navigate('https://www.instagram.com/accounts/edit/', 5000);
    await unlockIgEmailCheckpointIfNeeded(ig, log, account);

    const detectedUser = await ig.evalJs(`(() => {
      const m = (document.body?.innerText || '').match(/Edit profile\\n([a-zA-Z0-9._]+)/);
      return m ? m[1] : '';
    })()`);
    const igUser = account.username && account.username !== 'ig_account' ? account.username : detectedUser || account.uid;

    const editLines = (await ig.readLines(40)).lines;
    const isBusiness = editLines.some((l) => /business tools and controls/i.test(l));
    if (forceConvertNew || !isBusiness) {
      await convertNewIg(ig, log, account);
    }

    const postUrl = await ensureCleanPost(ig, igUser, log, account);
    await ig.navigate(postUrl, 5000);
    await ig.clickButtonByRegex('^boost post$|^boost$', { trusted: true });
    await sleep(6000);

    const boostTabs = await listCdpTabs(igPort);
    const boostTab = boostTabs.find((t) => t.url.includes('/b/')) || igTab;
    const boostCli = boostTab.id === igTab.id ? ig : await connectCdp(boostTab.webSocketDebuggerUrl);
    let boostUrl = '';
    try {
      const bState = await boostCli.readLines(40);
      boostUrl = bState.url;
      const hasTwoNut = bState.lines.some((l) => /without a facebook ad account|không dùng tài khoản quảng cáo/i.test(l));
      if (!hasTwoNut) {
        log('Cảnh báo: Không thấy màn hình 2 Nút (IG có thể đã có sẵn TKQC cũ). Vẫn tiếp tục kiểm tra nối BM...');
      } else {
        log('Xác nhận IG có 2 Nút (Without a Facebook ad account) — DỪNG trước Continue để nối BM trước!');
      }
    } finally {
      if (boostCli !== ig) boostCli.close();
    }

    const viaTab = await findOrCreateTab(viaPort, 'business.facebook.com', 'https://business.facebook.com/');
    const via = await connectCdp(viaTab.webSocketDebuggerUrl);
    let spawnedActId = '';
    try {
      await via.navigate(`https://business.facebook.com/latest/settings/ad_accounts?business_id=${targetBmId}`, 5500);
      const baselineIds = new Set(
        await via.evalJs(`Array.from(document.querySelectorAll('tr, [role="row"]')).map(r => (r.innerText.match(/\\b(\\d{14,18})\\b/) || [])[1]).filter(Boolean)`)
      );
      log(`Snapshot BM ${targetBmId}: đang có ${baselineIds.size} TKQC.`);

      await syncInstagramCookiesBetweenPorts(igPort, viaPort);
      await via.navigate(`https://business.facebook.com/latest/settings/instagram_account?business_id=${targetBmId}`, 5500);

      await via.clickButtonByRegex('^thêm$|^add$', { trusted: true });
      await sleep(1800);
      await via.clickButtonByRegex('mạng xã hội|social', { inDialog: true });
      await sleep(1800);
      await via.clickButtonByRegex('^tài khoản instagram$|^instagram account$', { inDialog: true });
      await sleep(1800);
      const cta = await via.clickButtonByRegex('^thêm tài khoản instagram$|^add instagram account$', { inDialog: true, trusted: true });
      if (!cta) throw new Error('Không thấy nút Thêm tài khoản Instagram trên BM đích.');
      await sleep(4000);

      const viaTabs = await listCdpTabs(viaPort);
      const oauthPop = viaTabs.find((t) => t.url.includes('instagram.com/oauth/oidc'));
      if (oauthPop) {
        const pop = await connectCdp(oauthPop.webSocketDebuggerUrl);
        try {
          await sleep(1500);
          await pop.clickButtonByRegex(`log in as ${igUser}|log in as|continue as`);
        } finally {
          pop.close();
        }
      }
      await sleep(9000);

      const errCheck = await via.evalJs(`Array.from(document.querySelectorAll('[role="dialog"]')).map(d => d.innerText).join(' ')`);
      if (/không thể thêm|không hủy được quyền sở hữu|unable to add/i.test(errCheck || '')) {
        throw new Error('Meta báo lỗi IG đang dính quyền sở hữu BM cũ — hãy bật tùy chọn "Ép Convert New" rồi chạy lại.');
      }
      log(`Đã nối @${igUser} vào BM ${targetBmId} thành công!`);

      const bTab2 = (await listCdpTabs(igPort)).find((t) => t.url.includes('/b/')) || igTab;
      const bCli2 = bTab2.id === igTab.id ? ig : await connectCdp(bTab2.webSocketDebuggerUrl);
      try {
        if (boostUrl && !(await bCli2.evalJs('location.href')).includes('/b/')) {
          await bCli2.navigate(boostUrl, 5000);
        }
        await bCli2.clickButtonByRegex('without a facebook ad account|không dùng tài khoản quảng cáo', { trusted: true });
        await sleep(3000);
        await bCli2.clickButtonByRegex('^continue$|^tiếp tục$|^next$', { trusted: true });
        await sleep(9000);
        log('Đã kích nút Without a Facebook ad account → Continue trên IG để đẻ TKQC mới!');
      } finally {
        if (bCli2 !== ig) bCli2.close();
      }

      await via.navigate(`https://business.facebook.com/latest/settings/ad_accounts?business_id=${targetBmId}`, 6500);
      const afterIds = await via.evalJs(
        `Array.from(document.querySelectorAll('tr, [role="row"]')).map(r => (r.innerText.match(/\\b(\\d{14,18})\\b/) || [])[1]).filter(Boolean)`
      );
      spawnedActId = afterIds.find((id) => !baselineIds.has(id)) || '';
      if (!spawnedActId) {
        log(`Chưa thấy TKQC mới xuất hiện ngay trong BM ${targetBmId} (IG có thể đã có TKQC cũ từ trước).`);
      } else {
        log(`ĐẺ THÀNH CÔNG TKQC MỚI ${spawnedActId} TRONG BM ${targetBmId}!`);
      }
    } finally {
      via.close();
    }

    return {
      username: igUser,
      bmId: targetBmId,
      adAccountId: spawnedActId,
      status: spawnedActId ? 'success' : 'warning',
    };
  } finally {
    ig.close();
  }
}

/**
 * Shared hardened BM invitation acceptor on any Chrome Via port (9222 / 9223).
 * Uses React-safe execCommand input replacement + stale OTP dialog reload recovery + optional RAM-only password.
 */
async function acceptBmInviteOnPort({ viaPort, bmId, bmName, inviteUrl, inviteEmail, mailToken = '', excludeIds = [], viaDisplayName = 'Kenzious Admin', viaPassword = '', log }) {
  const tabs = await listCdpTabs(viaPort);
  if (tabs.length === 0) {
    return { portOpen: false, accepted: false, pausedAtPassword: false, finalUrl: '' };
  }

  const viaTab = await findOrCreateTab(viaPort, 'business.facebook.com', inviteUrl);
  const via = await connectCdp(viaTab.webSocketDebuggerUrl);
  let pausedAtPassword = false;
  let accepted = false;
  let finalUrl = '';

  try {
    await via.navigate(inviteUrl, 6000);
    const contFb = await via.clickButtonByRegex('^tiếp tục bằng facebook$|^continue with facebook$');
    if (contFb) {
      log(`Chrome ${viaPort}: Đã bấm "${contFb.text}" — đang vào trang nhận lời mời BM...`);
      await sleep(6000);
    }

    // Handle 6-digit email OTP verification dialog cleanly
    const dlgText = await via.evalJs(`Array.from(document.querySelectorAll('[role="dialog"]')).filter(d => d.offsetParent !== null).map(d => d.innerText).join('\\n')`);
    if (/xác nhận đó là bạn|confirm it's you|nhập mã xác minh|enter verification code/i.test(dlgText || '')) {
      log(`Meta yêu cầu mã OTP xác nhận email ${inviteEmail} — đang đọc tự động từ ${mailToken ? 'Mail.tm' : 'Cloudflare Inbox'}...`);
      const otpMail = await pollInviteMailbox(mailToken ? { address: inviteEmail, token: mailToken, provider: 'mail.tm' } : inviteEmail, {
        wantOtp: true,
        maxWaitMs: 65000,
        excludeIds,
      });
      if (!otpMail?.otp_code) {
        throw new Error(`Không nhận được mã OTP xác minh email ${inviteEmail} khi Via ${viaPort} nhận BM.`);
      }
      log(`Đã nhận OTP xác nhận nhận BM: ${otpMail.otp_code} — đang điền sạch và xác minh...`);
      await setReactInput(
        via,
        `() => {
          const dlgs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(d => d.offsetParent !== null);
          return dlgs[dlgs.length - 1]?.querySelector('input') || null;
        }`,
        otpMail.otp_code
      );
      await sleep(500);
      await via.clickButtonByRegex('^xác minh$|^verify$|^tiếp tục$|^continue$', { inDialog: true, trusted: false });
      await sleep(5500);

      // Recovery: if Meta accepted the OTP server-side but left a stale modal, reload once to confirm
      const stillDlg = await via.evalJs(`Array.from(document.querySelectorAll('[role="dialog"]')).filter(d => d.offsetParent !== null).map(d => d.innerText).join('\\n')`);
      if (/xác nhận đó là bạn|confirm it's you|enter verification code/i.test(stillDlg || '')) {
        log('Dialog OTP vẫn giữ trên giao diện — tải lại trang 1 lần để đồng bộ trạng thái xác minh...');
        await via.navigate(inviteUrl, 6000);
      }
    }

    // Fill First & Last name on 1/3 invitation form (strictly outside any modal dialog)
    const nameParts = String(viaDisplayName || 'Kenzious Admin').trim().split(/\s+/);
    const firstName = nameParts[0] || 'Kenzious';
    const lastName = nameParts.slice(1).join(' ') || 'Admin';
    const hasEmptyName = await via.evalJs(`Array.from(document.querySelectorAll('input[type="text"], input:not([type])')).filter(i => i.offsetParent !== null && !i.closest('[role="dialog"]') && !i.value).length >= 2`);
    if (hasEmptyName) {
      await setReactInput(
        via,
        `() => Array.from(document.querySelectorAll('input[type="text"], input:not([type])')).filter(i => i.offsetParent !== null && !i.closest('[role="dialog"]'))[0] || null`,
        firstName
      );
      await sleep(250);
      await setReactInput(
        via,
        `() => Array.from(document.querySelectorAll('input[type="text"], input:not([type])')).filter(i => i.offsetParent !== null && !i.closest('[role="dialog"]'))[1] || null`,
        lastName
      );
      await sleep(500);
    }

    let pwdSubmitted = false;
    for (let s = 0; s < 7; s++) {
      finalUrl = await via.evalJs('location.href');
      if (bmId && finalUrl.includes(bmId) && !finalUrl.includes('invitation')) {
        accepted = true;
        break;
      }
      const hasPwd = await via.evalJs(`Boolean(Array.from(document.querySelectorAll('input[type="password"]')).find(i => i.offsetParent !== null))`);
      if (hasPwd) {
        if (viaPassword && !pwdSubmitted) {
          await setReactInput(
            via,
            `() => Array.from(document.querySelectorAll('input[type="password"]')).find(i => i.offsetParent !== null) || null`,
            viaPassword
          );
          await sleep(400);
          const sub =
            (await via.clickButtonByRegex('^gửi$|^xác nhận$|^tiếp tục$|^submit$|^confirm$|^continue$', { inDialog: true, trusted: false })) ||
            (await via.clickButtonByRegex('^gửi$|^xác nhận$|^tiếp tục$|^submit$|^confirm$|^continue$', { trusted: false }));
          if (!sub) await via.pressEnter();
          pwdSubmitted = true;
          log(`Đã tự động xác nhận mật khẩu Via ${viaPort} (từ RAM cục bộ) — đang chờ vào BM ${bmName || bmId}...`);
          await sleep(6500);
          continue;
        }
        pausedAtPassword = true;
        log(`Chrome ${viaPort}: Đã bấm Accept invitation — đang chờ xác nhận mật khẩu Facebook trên cửa sổ Chrome ${viaPort}.`);
        break;
      }
      const clicked = await via.clickButtonByRegex('^tiếp$|^tiếp tục$|^chấp nhận lời mời$|^chấp nhận$|^bắt đầu$|^next$|^continue$|^accept invitation$|^accept$|^get started$', { trusted: false });
      if (!clicked) break;
      await sleep(4500);
    }

    finalUrl = await via.evalJs('location.href').catch(() => finalUrl);
    if (bmId && finalUrl.includes(bmId) && !finalUrl.includes('invitation')) {
      accepted = true;
    }
    return { portOpen: true, accepted, pausedAtPassword, finalUrl };
  } finally {
    via.close();
  }
}

/**
 * Extracts active Business Manager EAAG token + Facebook session Cookie header in-memory
 * from a running Chrome Via debug port (e.g., 9222). NEVER logs secrets.
 */
async function extractBusinessGraphAuth(port) {
  const tabs = await listCdpTabs(port);
  if (tabs.length === 0) {
    throw new Error(`Không kết nối được Chrome trên port ${port}. Hãy kiểm tra trình duyệt đang mở.`);
  }
  const bizTab =
    tabs.find((t) => (t.url || '').includes('business.facebook.com')) ||
    (await findOrCreateTab(port, 'business.facebook.com', 'https://business.facebook.com/'));

  const cli = await connectCdp(bizTab.webSocketDebuggerUrl);
  try {
    const { cookies } = await cli.send('Network.getAllCookies');
    const keepNames = new Set(['c_user', 'xs', 'datr', 'sb', 'fr', 'ps_l', 'ps_n', 'i_user']);
    const fbCookies = (cookies || []).filter((c) => (c.domain || '').includes('facebook.com') && keepNames.has(c.name));
    const cUser = fbCookies.find((c) => c.name === 'c_user')?.value || '';
    if (!cUser) {
      throw new Error(`Chrome port ${port} chưa đăng nhập Facebook (thiếu cookie c_user).`);
    }
    const cookieHeader = fbCookies.map((c) => `${c.name}=${c.value}`).join('; ');

    const token = await cli.evalJs(`(async () => {
      const urls = [
        'https://business.facebook.com/content_management',
        'https://business.facebook.com/business_locations',
      ];
      for (const u of urls) {
        try {
          const r = await fetch(u, { credentials: 'include' });
          const txt = await r.text();
          const m = txt.match(/\\b(EAAG[A-Za-z0-9]{40,350})\\b/);
          if (m) return m[1];
        } catch {}
      }
      return '';
    })()`);

    if (!token) {
      throw new Error(`Không lấy được token Business (EAAG) trên Chrome port ${port}. Hãy mở 1 tab business.facebook.com đã đăng nhập.`);
    }
    return { token, cookieHeader, cUser };
  } finally {
    cli.close();
  }
}

/**
 * Read-only Business Manager list loader on a Chrome debug port via Graph API v21.0 (cookie-bound EAAG).
 */
export async function listBmsOnPort(sourcePort = 9222) {
  const { token, cookieHeader, cUser } = await extractBusinessGraphAuth(sourcePort);
  const gGet = async (endpoint) => {
    const sep = endpoint.includes('?') ? '&' : '?';
    const r = await fetch(`https://graph.facebook.com/v21.0${endpoint}${sep}access_token=${encodeURIComponent(token)}`, {
      headers: { Cookie: cookieHeader },
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) {
      throw new Error(j?.error?.error_user_msg || j?.error?.message || `Graph API HTTP ${r.status}`);
    }
    return j;
  };

  const me = await gGet('/me?fields=id,name');
  const biz = await gGet('/me/businesses?fields=id,name,verification_status,sharing_eligibility_status,created_time&limit=100');
  return {
    port: Number(sourcePort),
    user: { id: me.id || cUser, name: me.name || `UID ${cUser}` },
    businesses: Array.isArray(biz.data) ? biz.data : [],
  };
}

/**
 * Read-only Business Manager list loader using Direct Cookie + EAAG Token (100% HTTP API, ZERO Chrome windows).
 */
export async function listBmsDirectApi({ rawLine = '', cookie = '', token = '' } = {}) {
  const auth = parseViaDirectAuth({ rawLine, cookie, token });
  if (!auth.token) {
    throw new Error('Thiếu Access Token Business (EAAG...) trong dữ liệu nhập vào.');
  }
  const headers = auth.cookieHeader ? { Cookie: auth.cookieHeader } : {};
  const gGet = async (endpoint) => {
    const sep = endpoint.includes('?') ? '&' : '?';
    const r = await fetch(`https://graph.facebook.com/v21.0${endpoint}${sep}access_token=${encodeURIComponent(auth.token)}`, { headers });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) {
      const hint = !auth.cookieHeader && j?.error?.code === 1
        ? ' (Token EAAG yêu cầu kèm Cookie phiên Facebook c_user=...; xs=...)'
        : '';
      throw new Error(`${j?.error?.error_user_msg || j?.error?.message || `Graph API HTTP ${r.status}`}${hint}`);
    }
    return j;
  };

  const me = await gGet('/me?fields=id,name');
  const biz = await gGet('/me/businesses?fields=id,name,verification_status,sharing_eligibility_status,created_time&limit=100');
  return {
    mode: 'direct_api',
    user: { id: me.id || auth.cUser, name: me.name || `UID ${auth.cUser || 'API'}` },
    businesses: Array.isArray(biz.data) ? biz.data : [],
  };
}

/**
 * MODE 3: Bulk Auto Share BM via Standard Graph API (POST /v21.0/{bm_id}/business_users)
 * Supports BOTH:
 *   - sourceAuthMode === 'direct_api': 100% HTTP API using RAM-only Cookie + EAAG token (ZERO Chrome windows needed!)
 *   - sourceAuthMode === 'cdp': extracts EAAG + session cookies from Source Chrome Port (default 9222)
 * + Cloudflare Email Routing (*@kenzious.com) + optional Auto Accept & OTP on Receiver Chrome Port (9223).
 */
export async function runAutoShareBmGraphApi(bmItem, options, log) {
  const sourceAuthMode = options.sourceAuthMode === 'direct_api' ? 'direct_api' : 'cdp';
  const sourcePort = Number(options.sourcePort || options.viaPort || 9222);
  const receiverPort = Number(options.receiverPort || 9223);
  const role = options.role === 'EMPLOYEE' ? 'EMPLOYEE' : 'ADMIN';
  const autoAcceptOnReceiver = options.autoAcceptOnReceiver !== false;
  const viaDisplayName = String(options.viaDisplayName || 'Kenzious Admin').trim();
  const bmId = String(bmItem.bmId || '').trim();
  const bmName = String(bmItem.bmName || bmId).trim();

  if (!bmId) throw new Error('Thiếu BM ID cần share.');

  let token = '';
  let cookieHeader = '';
  if (sourceAuthMode === 'direct_api') {
    const parsed = parseViaDirectAuth({
      rawLine: options._sourceRawLine || '',
      cookie: options._sourceCookie || '',
      token: options._sourceToken || '',
    });
    if (!parsed.token) {
      throw new Error('Chế độ Thuần API thiếu Access Token Business (EAAG...).');
    }
    token = parsed.token;
    cookieHeader = parsed.cookieHeader;
    log(`Chế độ Thuần API (0 Chrome): Đã sẵn sàng token ${token.slice(0, 6)}... (${cookieHeader ? 'kèm Cookie phiên' : 'không Cookie'}).`);
  } else {
    log(`Kết nối Chrome nguồn (${sourcePort}) lấy token Business (EAAG)...`);
    const auth = await extractBusinessGraphAuth(sourcePort);
    token = auth.token;
    cookieHeader = auth.cookieHeader;
  }

  const inviteMailbox = await generateInviteMailbox('kzbm');
  const inviteEmail = inviteMailbox.address;
  log(`Đã tạo hộp thư (${inviteMailbox.provider === 'mail.tm' ? 'Mail.tm' : 'Cloud Mail'}) tự nhận link & OTP: ${inviteEmail}`);

  // Standard Graph API POST /{bm_id}/business_users
  const form = new URLSearchParams();
  form.set('email', inviteEmail);
  form.set('role', role);
  form.set('access_token', token);

  const postRes = await fetch(`https://graph.facebook.com/v21.0/${bmId}/business_users`, {
    method: 'POST',
    headers: cookieHeader ? { Cookie: cookieHeader } : {},
    body: form,
  });
  const postJson = await postRes.json().catch(() => ({}));
  if (!postRes.ok || postJson.error) {
    const code = postJson?.error?.code ? ` (code ${postJson.error.code}${postJson.error.error_subcode ? `/${postJson.error.error_subcode}` : ''})` : '';
    throw new Error(`${postJson?.error?.error_user_msg || postJson?.error?.message || `Graph API HTTP ${postRes.status}`}${code}`);
  }

  const pendingUserId = String(postJson.id || '');
  log(`Graph API POST /${bmId}/business_users → HTTP 200 (pending_id=${pendingUserId}, role=${role}). Đang chờ Cloud Mail bắt link mời...`);

  const invMail = await pollInviteMailbox(inviteMailbox, { wantInvite: true, maxWaitMs: 65000 });
  if (!invMail?.invite_url) {
    throw new Error(`Đã gửi lời mời (id=${pendingUserId}) nhưng chưa nhận được email mời về ${inviteEmail} sau 65s.`);
  }
  const inviteUrl = invMail.invite_url;
  log(`${inviteMailbox.provider === 'mail.tm' ? 'Mail.tm' : 'Cloudflare Email Worker'} đã bắt được link mời BM (${invMail.subject || 'Meta Invite'})!`);

  const savedVault = await saveBmVaultEntry({
    bm_id: bmId,
    bm_name: bmName,
    creation_limit: role,
    ad_account_id: pendingUserId,
    source_type: 'graph_share_bm',
    source_label: sourceAuthMode === 'direct_api' ? 'Direct API' : `Chrome:${sourcePort}`,
    invite_email: inviteEmail,
    invite_url: inviteUrl,
    mail_token: inviteMailbox.token || '',
    status: 'pending',
    notes: `Graph API Share (${role})`,
  });
  if (savedVault?.id) {
    log(`Đã lưu link mời BM ${bmId} vào Kho BM3 (#${savedVault.id}).`);
  }

  if (!autoAcceptOnReceiver) {
    return {
      username: bmName,
      bmId,
      bmName,
      creationLimit: role,
      adAccountId: pendingUserId,
      inviteEmail,
      inviteUrl,
      vaultId: savedVault?.id || null,
      status: 'success',
    };
  }

  const accRes = await acceptBmInviteOnPort({
    viaPort: receiverPort,
    bmId,
    bmName,
    inviteUrl,
    inviteEmail,
    mailToken: inviteMailbox.token || '',
    excludeIds: [invMail.id],
    viaDisplayName,
    viaPassword: String(options._viaPassword || ''),
    log,
  });

  if (!accRes.portOpen) {
    log(`Chrome nhận port ${receiverPort} chưa mở — link mời thật đã lưu trong Kho BM3 (${inviteEmail}).`);
    return {
      username: bmName,
      bmId,
      bmName,
      creationLimit: role,
      adAccountId: pendingUserId,
      inviteEmail,
      inviteUrl,
      vaultId: savedVault?.id || null,
      status: 'warning',
    };
  }

  if (accRes.accepted && savedVault?.id) {
    await updateBmVaultStatus(savedVault.id, { status: 'claimed', claimed_by_via: `Chrome:${receiverPort}` });
  }

  log(
    accRes.pausedAtPassword
      ? `BM ${bmId} (${bmName}) đã xác minh OTP & bấm Accept — chờ xác nhận mật khẩu trên Chrome ${receiverPort}.`
      : `HOÀN TẤT SHARE BM: ${bmName} (${bmId}, ${role}) đã bàn giao thành công sang Via ${receiverPort}!`
  );

  return {
    username: bmName,
    bmId,
    bmName,
    creationLimit: role,
    adAccountId: pendingUserId,
    inviteEmail,
    inviteUrl,
    vaultId: savedVault?.id || null,
    status: accRes.pausedAtPassword ? 'warning' : 'success',
  };
}

/**
 * Hybrid Graph API attempt inside an active IG-logged-in MBS tab:
 * If Meta issued an EAAG Business token on this session, invites Admin via POST /{bm_id}/business_users (~1s),
 * skipping the 4-step Invite People UI modal. Safely returns { ok: false } for fallback if IG-only session has no EAAG.
 */
async function tryMbsGraphInviteAdmin(mbs, bmId, inviteEmail, log) {
  try {
    const { cookies } = await mbs.send('Network.getAllCookies');
    const keepNames = new Set(['c_user', 'xs', 'datr', 'sb', 'fr', 'ps_l', 'ps_n', 'i_user']);
    const fbCookies = (cookies || []).filter((c) => (c.domain || '').includes('facebook.com') && keepNames.has(c.name));
    if (fbCookies.length === 0) return { ok: false, reason: 'no_fb_cookie' };
    const cookieHeader = fbCookies.map((c) => `${c.name}=${c.value}`).join('; ');

    const token = await mbs.evalJs(`(async () => {
      const html = document.documentElement.innerHTML || '';
      const m0 = html.match(/\\b(EAAG[A-Za-z0-9]{40,350})\\b/);
      if (m0) return m0[1];
      try {
        const r = await fetch('https://business.facebook.com/content_management', { credentials: 'include' });
        const txt = await r.text();
        const m1 = txt.match(/\\b(EAAG[A-Za-z0-9]{40,350})\\b/);
        if (m1) return m1[1];
      } catch {}
      return '';
    })()`).catch(() => '');

    if (!token) return { ok: false, reason: 'no_eaag_token' };

    const form = new URLSearchParams();
    form.set('email', inviteEmail);
    form.set('role', 'ADMIN');
    form.set('access_token', token);
    const res = await fetch(`https://graph.facebook.com/v21.0/${bmId}/business_users`, {
      method: 'POST',
      headers: { Cookie: cookieHeader },
      body: form,
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json?.id) {
      log(`Hybrid Graph API mời Full Admin thành công trong 1s (pending_id=${json.id}) — bỏ qua 4 bước modal UI!`);
      return { ok: true, pendingUserId: String(json.id) };
    }
    return { ok: false, reason: json?.error?.message || `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * MODE 4 (Phase B — Vault Distributor):
 * Takes vaulted BM invite links (from kz_bm_vault) and accepts them cleanly onto a chosen Via Chrome port (9222/9223),
 * auto-handling 6-digit OTP via *@kenzious.com and marking status='claimed' in VPS DB.
 */
export async function runClaimVaultBm(vaultItem, options, log) {
  const targetPort = Number(options.receiverPort || options.viaPort || 9222);
  const viaDisplayName = String(options.viaDisplayName || 'Kenzious Admin').trim();
  const bmId = String(vaultItem.bmId || '').trim();
  const bmName = String(vaultItem.bmName || bmId).trim();
  const inviteUrl = String(vaultItem.inviteUrl || '').trim();
  const inviteEmail = String(vaultItem.inviteEmail || '').trim();
  const vaultId = Number(vaultItem.vaultId || 0);

  if (!inviteUrl) throw new Error(`BM ${bmId} thiếu link mời hợp lệ.`);
  log(`Đang mở link mời BM ${bmName} (${bmId}) từ Kho BM3 sang Chrome Via ${targetPort}...`);

  const accRes = await acceptBmInviteOnPort({
    viaPort: targetPort,
    bmId,
    bmName,
    inviteUrl,
    inviteEmail,
    mailToken: String(vaultItem.mailToken || vaultItem.mail_token || ''),
    excludeIds: [],
    viaDisplayName,
    viaPassword: String(options._viaPassword || ''),
    log,
  });

  if (!accRes.portOpen) {
    throw new Error(`Chrome Via port ${targetPort} chưa mở — hãy mở Chrome cổng ${targetPort} rồi thử lại.`);
  }

  if (accRes.accepted && vaultId) {
    await updateBmVaultStatus(vaultId, { status: 'claimed', claimed_by_via: `Chrome:${targetPort}` });
  }

  log(
    accRes.pausedAtPassword
      ? `BM ${bmId} (${bmName}) đã xác minh OTP & bấm Accept — chờ xác nhận mật khẩu trên Chrome ${targetPort}.`
      : `ĐÃ NHẬN THÀNH CÔNG BM ${bmName} (${bmId}) vào Chrome Via ${targetPort} & đánh dấu Đã nhận trong Kho!`
  );

  return {
    username: bmName,
    bmId,
    bmName,
    creationLimit: String(vaultItem.creationLimit || ''),
    adAccountId: String(vaultItem.adAccountId || ''),
    inviteEmail,
    inviteUrl,
    vaultId,
    status: accRes.pausedAtPassword ? 'warning' : 'success',
  };
}
