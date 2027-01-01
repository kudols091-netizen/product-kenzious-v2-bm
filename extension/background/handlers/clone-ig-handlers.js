/**
 * Kenzious V2 Bridge — All 10 CLONE / INSTAGRAM Handlers
 */
import {
  cleanActId,
  fbGraphqlPost,
  formatTemplate,
  getMetaDocIds,
  graphRequest,
  igWebRequest,
  injectCookiesToDomain,
  parseLineList,
  sleep,
  stripActPrefix,
  withIgRateLimitBackoff,
} from '../meta-endpoints.js';

async function switchIgAccountType(accountType, ctx, cookieHeader = '') {
  // account_type: 1 = Personal, 2 = Business (Professional), 3 = Creator
  return igWebRequest('/api/v1/business/account/convert_account/', {
    method: 'POST',
    cookieHeader,
    csrftoken: ctx.ig?.csrftoken || '',
    body: {
      to_account_type: accountType,
      set_public: 'true',
      should_bypass_contact_check: 'true',
    },
  });
}

async function inspectIgEligibility(ctx, cookieHeader = '') {
  const user = await igWebRequest('/api/v1/accounts/current_user/?edit=true', {
    cookieHeader,
    csrftoken: ctx.ig?.csrftoken || '',
  });
  const isPro = Boolean(user?.user?.is_business || Number(user?.user?.account_type || 0) >= 2);
  const docIds = await getMetaDocIds();

  // Verified Meta 2026 WBloks probe for "Without a Facebook ad account" (2 Nút)
  let adsInfo = {};
  let hasTwoNut = false;
  try {
    const bkv = encodeURIComponent(docIds.IG_WBLOKS_BKV || '267deda8f69a9cc0fb');
    const appId = encodeURIComponent(docIds.IG_WBLOKS_BOOST_DISCLOSURE_APPID || 'com.bloks.www.pro_to_pro.framework.boost.screen.controller.fb_auth_disclosure');
    const res = await fetch(`https://www.instagram.com/async/wbloks/fetch/?appid=${appId}&type=app&__bkv=${bkv}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'X-IG-App-ID': '936619743392459',
        'X-Requested-With': 'XMLHttpRequest',
        ...(ctx.ig?.csrftoken ? { 'X-CSRFToken': ctx.ig.csrftoken } : {}),
      },
    });
    const text = await res.text();
    hasTwoNut = /without a facebook ad account|kh.ng d.ng t.i kho.n qu.ng c.o tr.n facebook|keep your facebook and instagram profiles separate/i.test(text);
    adsInfo = { wbloksStatus: res.status, hasTwoNut };
  } catch (err) {
    adsInfo = { error: err instanceof Error ? err.message : String(err) };
  }

  if (!hasTwoNut) {
    try {
      const legacy = await igWebRequest('/api/v1/ads/promote/init_promote_v2/', {
        method: 'POST',
        cookieHeader,
        csrftoken: ctx.ig?.csrftoken || '',
        body: { entry_point: 'profile', is_story_post: 'false' },
      });
      hasTwoNut = Boolean(legacy?.can_create_new_ad_account || legacy?.ad_account_creation_eligible);
      adsInfo = { ...adsInfo, ...legacy };
    } catch {
      // Keep wbloks result
    }
  }

  return { user: user?.user || {}, isPro, hasSeparateAdOption: hasTwoNut || (isPro && !adsInfo?.error), adsInfo };
}

export const cloneIgHandlers = {
  /**
   * 1. Xử Lý Instagram: Load Ads | Check Tài khoản ads (1 Nút / 2 Nút) | Convert New
   */
  async clone_ig_process(target, config, ctx) {
    const mode = String(config.mode || 'load_ads');
    const proxy = String(config.proxy || target.proxy || '').trim();
    if (proxy && mode === 'load_ads') {
      await ctx.applyProxyConfig?.(proxy);
    }

    try {
      return await withIgRateLimitBackoff(async () => {
        const cookieHeader = String(target.cookie || ctx.ig?.cookie_header || '');
        if (!cookieHeader) {
          throw new Error('Tài khoản IG chưa có Cookie (ds_user_id / sessionid) và chưa đăng nhập IG trên Chrome.');
        }

        // Automatically inject this row's IG cookies into Chrome so multi-IG batches switch sessions cleanly
        if (target.cookie) {
          const injected = await injectCookiesToDomain(target.cookie, 'instagram');
          if (injected.csrftoken && ctx.ig) {
            ctx.ig.csrftoken = injected.csrftoken;
          }
        }

        if (mode === 'convert_new') {
          await switchIgAccountType(1, ctx, cookieHeader).catch(() => null);
          await sleep(1500);
          await switchIgAccountType(2, ctx, cookieHeader);
          return {
            status: 'success',
            igAdsState: 'RESET_PRO',
            message: `Convert New thành công cho ${target.uid || target.username} (Cá nhân → Doanh nghiệp).`,
          };
        }

        if (mode === 'load_ads') {
          const checkBefore = await inspectIgEligibility(ctx, cookieHeader);
          if (!checkBefore.isPro) {
            await switchIgAccountType(2, ctx, cookieHeader);
            await sleep(1500);
          }
          const checkAfter = await inspectIgEligibility(ctx, cookieHeader);
          const live = checkAfter.isPro && !checkAfter.adsInfo?.error;
          return {
            status: live ? 'success' : 'warning',
            igAdsState: live ? 'LIVE_ADS' : 'DIE_ADS',
            message: live
              ? `Load Ads → Live Ads (${checkAfter.user?.username || target.uid}, Professional OK).`
              : `Load Ads → ${checkAfter.adsInfo?.error || 'Die Ads / Chưa đủ điều kiện quảng cáo'}.`,
          };
        }

        // mode === 'check_ads' (1 Nút vs 2 Nút — Không dùng TKQC trên Facebook)
        const info = await inspectIgEligibility(ctx, cookieHeader);
        if (!info.isPro) {
          return {
            status: 'warning',
            igAdsState: '1_NUT',
            message: `Check Ads (${target.uid}): Chưa chuyển Professional (1 Nút). Hãy chạy Load Ads trước.`,
          };
        }
        if (info.hasSeparateAdOption) {
          return {
            status: 'success',
            igAdsState: '2_NUT',
            message: `Check Ads (${target.uid}): LIVE ADS — 2 Nút (Hỗ trợ tách TKQC không dùng FB).`,
          };
        }
        return {
          status: 'warning',
          igAdsState: '1_NUT',
          message: `Check Ads (${target.uid}): Chỉ hiện 1 Nút (${info.adsInfo?.error || 'chưa mở tách TKQC'}).`,
        };
      });
    } finally {
      if (config.clearProxyAfter && mode === 'load_ads') {
        await ctx.clearProxyConfig?.();
      }
    }
  },

  /**
   * 2. Tạo vô hạn tài khoản (Snapshot -> Create/Scan 20 newest -> Assign selected_user_id -> Self-Revoke + ver2 + Setup Out IG)
   */
  async clone_ig_infinite_ads(target, config, ctx) {
    const token = ctx.fb?.access_token || '';
    const gv = ctx.graphVersion;
    const bmId = String(config.bmId || '').trim();
    const assignUserId = String(config.selectedUserId || '').trim();
    const maxCreate = Math.max(1, Math.min(100, Number(config.maxCreate || 3)));
    const delaySec = Math.max(1, Number(config.delaySec || 5));
    const currency = String(config.currency || 'USD');
    const timezoneId = Number(config.timezoneId || 1);
    const namePrefix = String(config.namePrefix || 'KZ_IG_ACT');
    const useV2Retry = config.infiniteV2 !== false;
    const setupOutIg = Boolean(config.setupOutIg);

    if (!bmId) throw new Error('Thiếu tham số BM tạo (bmId).');
    if (!assignUserId) throw new Error('Thiếu User cấp quyền tài khoản (selected_user_id).');
    if (/^1000\d{10,}$/.test(assignUserId)) {
      throw new Error('selected_user_id không được là UID cá nhân (1000...). Hãy lấy Business-scoped User ID từ mục Mọi người (People) trong BM.');
    }

    // Resolve self business_user_id automatically if not provided
    let selfBizUserId = String(config.selfBusinessUserId || '').trim();
    if (!selfBizUserId && ctx.fb?.uid) {
      try {
        const users = await graphRequest(`/${bmId}/business_users`, {
          token,
          graphVersion: gv,
          params: { fields: 'id,name,email', limit: 100 },
        });
        const match = (users.data || []).find((u) => u.id !== assignUserId);
        if (match) selfBizUserId = match.id;
      } catch {
        // Optional self-revoke lookup
      }
    }

    // Step 1: Snapshot baseline ad account IDs in BM
    const baseline = await graphRequest(`/${bmId}/owned_ad_accounts`, {
      token,
      graphVersion: gv,
      params: { fields: 'id,account_id', limit: 500 },
    });
    const knownIds = new Set((baseline.data || []).map((a) => stripActPrefix(a.account_id || a.id)));

    const createdAccounts = [];
    for (let i = 1; i <= maxCreate; i++) {
      let createdActId = '';
      const maxRounds = useV2Retry ? 2 : 1;

      for (let round = 1; round <= maxRounds; round++) {
        try {
          const created = await graphRequest(`/${bmId}/adaccount`, {
            method: 'POST',
            token,
            graphVersion: gv,
            params: {
              name: `${namePrefix}_${i}_${Date.now().toString().slice(-4)}`,
              currency,
              timezone_id: timezoneId,
              end_advertiser: bmId,
              media_agency: 'NONE',
              partner: 'NONE',
            },
          });
          createdActId = stripActPrefix(created.account_id || created.id);
        } catch {
          // Fallback: scan 20 newest ad accounts in BM excluding baseline snapshot
          const latest = await graphRequest(`/${bmId}/owned_ad_accounts`, {
            token,
            graphVersion: gv,
            params: { fields: 'id,account_id,name', limit: 20 },
          });
          const fresh = (latest.data || []).find((a) => !knownIds.has(stripActPrefix(a.account_id || a.id)));
          if (fresh) createdActId = stripActPrefix(fresh.account_id || fresh.id);
        }

        if (!createdActId || knownIds.has(createdActId)) {
          if (setupOutIg && round < maxRounds) {
            await switchIgAccountType(1, ctx, String(target.cookie || '')).catch(() => null);
            await sleep(1200);
            await switchIgAccountType(2, ctx, String(target.cookie || '')).catch(() => null);
            continue;
          }
          break;
        }

        knownIds.add(createdActId);

        // Assign to target selected_user_id
        await graphRequest(`/${cleanActId(createdActId)}/assigned_users`, {
          method: 'POST',
          token,
          graphVersion: gv,
          params: {
            business: bmId,
            user: assignUserId,
            tasks: ['MANAGE', 'ADVERTISE', 'ANALYZE'],
          },
        });

        // Self-revoke current running profile
        if (selfBizUserId && selfBizUserId !== assignUserId) {
          await graphRequest(`/${cleanActId(createdActId)}/assigned_users`, {
            method: 'DELETE',
            token,
            graphVersion: gv,
            params: { business: bmId, user: selfBizUserId },
          }).catch(() => null);
        }

        createdAccounts.push(createdActId);
        break;
      }

      if (i < maxCreate) await sleep(delaySec * 1000);
    }

    return {
      status: createdAccounts.length > 0 ? 'success' : 'warning',
      createdAccounts,
      message:
        createdAccounts.length > 0
          ? `Đã tạo & bàn giao ${createdAccounts.length}/${maxCreate} TKQC (${createdAccounts.join(', ')}) cho user ${assignUserId}.`
          : 'Không tạo thêm được TKQC trên BM này — chuyển IG sang BM dự phòng để chạy tiếp.',
    };
  },

  /**
   * 3. Tạo BM (BM350, BM50, cổng over, API 1/2/3)
   */
  async clone_create_bm(target, config, ctx) {
    const token = ctx.fb?.access_token || '';
    const uid = ctx.fb?.uid || target.uid;
    const qty = Math.max(1, Math.min(10, Number(config.quantity || 1)));
    const mode = String(config.bmMode || 'bm350');
    const docIds = await getMetaDocIds();
    const created = [];

    for (let i = 1; i <= qty; i++) {
      const bmName = formatTemplate(config.bmName || 'Kenzious Media {random}', { index: i });
      if (mode === 'over') {
        const res = await fbGraphqlPost({
          docId: docIds.BM_CREATE_OVER,
          fbDtsg: ctx.fb?.fb_dtsg,
          uid: ctx.fb?.uid,
          variables: { input: { name: bmName, vertical: 'ECOMMERCE', email: target.email || `admin_${Date.now()}@kenzious.com` } },
        });
        created.push(res?.data?.business_create?.business?.id || bmName);
      } else {
        const res = await graphRequest(`/${uid}/businesses`, {
          method: 'POST',
          token,
          graphVersion: ctx.graphVersion,
          params: {
            name: bmName,
            vertical: 'OTHER',
            email: target.email || `biz_${Date.now()}@kenzious.com`,
          },
        });
        created.push(res.id || bmName);
      }
    }
    return { status: 'success', created, message: `Đã tạo ${created.length} BM (${mode.toUpperCase()}): ${created.join(', ')}` };
  },

  /**
   * 4. Tạo TKQC Bm (+ tự động share sang BM đối tác nếu nhập)
   */
  async clone_create_bm_ads(_target, config, ctx) {
    const token = ctx.fb?.access_token || '';
    const gv = ctx.graphVersion;
    const bmIds = config.bmId
      ? parseLineList(config.bmId)
      : ((await graphRequest('/me/businesses', { token, graphVersion: gv, params: { fields: 'id', limit: 20 } })).data || []).map((b) => b.id);
    const partnerBms = parseLineList(config.partnerBmIds);
    const qty = Math.max(1, Number(config.quantity || 1));
    const created = [];

    for (const bmId of bmIds) {
      for (let i = 1; i <= qty; i++) {
        const suffix = config.suffixMode === 'datetime' ? '{datetime}' : '{random}';
        const name = formatTemplate(`${config.namePrefix || 'KZ_BM_ACT'}_${suffix}`, { index: i });
        const res = await graphRequest(`/${bmId}/adaccount`, {
          method: 'POST',
          token,
          graphVersion: gv,
          params: {
            name,
            currency: 'USD',
            timezone_id: 1,
            end_advertiser: bmId,
            media_agency: 'NONE',
            partner: 'NONE',
          },
        });
        const actId = stripActPrefix(res.account_id || res.id);
        created.push(actId);
        for (const pBm of partnerBms) {
          await graphRequest(`/${cleanActId(actId)}/agencies`, {
            method: 'POST',
            token,
            graphVersion: gv,
            params: { business: pBm, permitted_tasks: ['MANAGE', 'ADVERTISE', 'ANALYZE'] },
          }).catch(() => null);
        }
      }
    }
    return { status: 'success', created, message: `Đã tạo ${created.length} TKQC BM${partnerBms.length ? ` & share sang ${partnerBms.length} BM đối tác` : ''}.` };
  },

  /**
   * 5. Tạo Page
   */
  async clone_create_page(_target, config, ctx) {
    const token = ctx.fb?.access_token || '';
    const qty = Math.max(1, Math.min(10, Number(config.quantity || 1)));
    const created = [];
    for (let i = 1; i <= qty; i++) {
      const name = formatTemplate(config.pageName || 'Studio Creative {random}', { index: i });
      const res = await graphRequest('/me/accounts', {
        method: 'POST',
        token,
        graphVersion: ctx.graphVersion,
        params: {
          name,
          category_enum: 'DIGITAL_CREATOR',
          about: config.category || 'Digital Creator',
        },
      });
      created.push(res.id || name);
    }
    return { status: 'success', created, message: `Đã tạo ${created.length} Fanpage: ${created.join(', ')}` };
  },

  /**
   * 6. Nhận link BM (hỗ trợ vượt Very Mail qua GraphQL)
   */
  async clone_accept_bm_link(_target, config, ctx) {
    const links = parseLineList(config.links);
    if (links.length === 0) throw new Error('Chưa nhập danh sách link mời BM.');
    const docIds = await getMetaDocIds();
    const accepted = [];
    for (const url of links) {
      const inviteToken = url.match(/invitation\/([A-Za-z0-9_-]+)/)?.[1] || url.match(/token=([^&]+)/)?.[1] || url;
      await fbGraphqlPost({
        docId: docIds.BM_ACCEPT_INVITE_BYPASS,
        fbDtsg: ctx.fb?.fb_dtsg,
        uid: ctx.fb?.uid,
        variables: {
          input: {
            invitation_token: inviteToken,
            bypass_email_verification: Boolean(config.bypassVeryMail),
          },
        },
      });
      accepted.push(inviteToken);
    }
    return { status: 'success', accepted, message: `Đã gửi chấp nhận ${accepted.length} link mời BM.` };
  },

  /**
   * 7. Backup BM (tạo link mời dự phòng Admin/Employee)
   */
  async clone_backup_bm(target, config, ctx) {
    const token = ctx.fb?.access_token || '';
    const gv = ctx.graphVersion;
    const bms = target.bmId
      ? [{ id: target.bmId }]
      : (await graphRequest('/me/businesses', { token, graphVersion: gv, params: { fields: 'id,name', limit: 20 } })).data || [];
    const count = Math.max(1, Math.min(5, Number(config.count || 2)));
    const role = String(config.role || 'ADMIN');
    const inviteLinks = [];
    const inviteEmails = [];
    for (const bm of bms) {
      for (let i = 1; i <= count; i++) {
        const email = config.email?.trim() || `kzbk_${bm.id.slice(-6)}_${i}_${Date.now().toString(36).slice(-4)}@kenzious.com`;
        const res = await graphRequest(`/${bm.id}/business_users`, {
          method: 'POST',
          token,
          graphVersion: gv,
          params: { email, role },
        });
        inviteEmails.push(email);
        inviteLinks.push(res.invite_link || `pending:${res.id} (${email} — xem link trong Cloud Mail @kenzious.com)`);
      }
    }
    return {
      status: 'success',
      inviteLinks,
      inviteEmails,
      message: `Đã gửi ${inviteLinks.length} lời mời backup BM (${role}) tới ${inviteEmails.join(', ')}.`,
    };
  },

  /**
   * 8. Add TKQC Vào Dòng 2 BM
   */
  async clone_add_ads_line2(_target, config, ctx) {
    const bmId = String(config.bmId || '').trim();
    const actIds = parseLineList(config.adAccountIds);
    if (!bmId || actIds.length === 0) throw new Error('Thiếu ID BM nhận hoặc danh sách ID TKQC.');
    for (const id of actIds) {
      await graphRequest(`/${bmId}/client_ad_accounts`, {
        method: 'POST',
        token: ctx.fb?.access_token,
        graphVersion: ctx.graphVersion,
        params: { adaccount_id: cleanActId(id), access_type: 'AGENCY', permitted_tasks: ['MANAGE', 'ADVERTISE', 'ANALYZE'] },
      });
    }
    return { status: 'success', message: `Đã gửi yêu cầu đưa ${actIds.length} TKQC vào dòng 2 BM ${bmId}.` };
  },

  /**
   * 9. Share TKQC về Via
   */
  async clone_share_ads_via(target, config, ctx) {
    const uids = parseLineList(config.targetUids);
    if (uids.length === 0) throw new Error('Chưa nhập danh sách UID Via nhận.');
    const token = ctx.fb?.access_token;
    const acts = target.actId
      ? [target.actId]
      : ((await graphRequest('/me/adaccounts', { token, graphVersion: ctx.graphVersion, params: { fields: 'id', limit: 25 } })).data || []).map((a) => a.id);
    const roleNum = config.role === 'ADVERTISER' ? 1002 : 1001;
    let shared = 0;
    for (const act of acts) {
      for (const uid of uids) {
        await graphRequest(`/${cleanActId(act)}/users`, {
          method: 'POST',
          token,
          graphVersion: ctx.graphVersion,
          params: { uid, role: roleNum },
        });
        shared++;
      }
    }
    return { status: 'success', message: `Đã share ${shared} lượt quyền TKQC về ${uids.length} Via.` };
  },

  /**
   * 10. Thoát BM
   */
  async clone_leave_bm(_target, config, ctx) {
    const token = ctx.fb?.access_token;
    const gv = ctx.graphVersion;
    const filterIds = new Set(parseLineList(config.bmFilter));
    const bms = (await graphRequest('/me/businesses', { token, graphVersion: gv, params: { fields: 'id', limit: 50 } })).data || [];
    let left = 0;
    for (const bm of bms) {
      if (filterIds.size > 0 && !filterIds.has(bm.id)) continue;
      const users = (await graphRequest(`/${bm.id}/business_users`, { token, graphVersion: gv, params: { fields: 'id', limit: 50 } })).data || [];
      if (users[0]?.id) {
        await graphRequest(`/${users[0].id}`, { method: 'DELETE', token, graphVersion: gv });
        left++;
      }
    }
    return { status: 'success', message: `Đã rời khỏi ${left} Business Manager.` };
  },
};
