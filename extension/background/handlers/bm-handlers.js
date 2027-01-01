/**
 * Kenzious V2 Bridge — All 31 BM (Business Manager) Handlers
 */
import {
  cleanActId,
  fbGraphqlPost,
  formatTemplate,
  getMetaDocIds,
  graphRequest,
  parseLineList,
  sleep,
  stripActPrefix,
} from '../meta-endpoints.js';

export const bmHandlers = {
  // --- Tạo tài sản & BM (6) ---
  async bm_create_bm(_target, config, ctx) {
    const mode = String(config.mode || 'bm350');
    const name = formatTemplate(config.name || 'Kenzious BM {random}');
    const docIds = await getMetaDocIds();
    if (mode === 'over') {
      const res = await fbGraphqlPost({
        docId: docIds.BM_CREATE_OVER,
        fbDtsg: ctx.fb?.fb_dtsg,
        uid: ctx.fb?.uid,
        variables: { input: { name, vertical: 'ECOMMERCE' } },
      });
      return { status: 'success', data: res, message: `Đã tạo BM (${mode}) "${name}".` };
    }
    const res = await graphRequest(`/${ctx.fb?.uid || 'me'}/businesses`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { name, vertical: 'OTHER' },
    });
    return { status: 'success', bmId: res.id, message: `Đã tạo BM "${name}" (ID ${res.id}).` };
  },

  async bm_create_ad_account(target, config, ctx) {
    const bmId = String(target.id || config.bmId || '').trim();
    const qty = Math.max(1, Math.min(20, Number(config.quantity || 1)));
    const created = [];
    for (let i = 1; i <= qty; i++) {
      const res = await graphRequest(`/${bmId}/adaccount`, {
        method: 'POST',
        token: ctx.fb?.access_token,
        graphVersion: ctx.graphVersion,
        params: {
          name: formatTemplate(`${config.namePrefix || 'KZ_BM_ACT'}_{random}`, { index: i }),
          currency: config.currency || 'USD',
          timezone_id: 1,
          end_advertiser: bmId,
          media_agency: 'NONE',
          partner: 'NONE',
        },
      });
      created.push(stripActPrefix(res.account_id || res.id));
    }
    return { status: 'success', created, message: `Đã tạo ${created.length} TKQC trong BM ${bmId}: ${created.join(', ')}` };
  },

  async bm_create_readonly_ads(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const res = await graphRequest(`/${bmId}/adaccount`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: {
        name: formatTemplate(`${config.namePrefix || 'KZ_RO_ACT'}_{random}`),
        currency: 'USD',
        timezone_id: 1,
        end_advertiser: bmId,
        media_agency: 'NONE',
        partner: 'NONE',
      },
    });
    return { status: 'success', accountId: res.account_id || res.id, message: `Đã tạo TKQC Read-Only ${res.account_id || res.id} trong BM ${bmId}.` };
  },

  async bm_create_page(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const name = formatTemplate(config.pageName || 'Kenzious Brand {random}');
    const res = await graphRequest(`/${bmId}/owned_pages`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { name, category_enum: 'BRAND' },
    });
    return { status: 'success', pageId: res.id, message: `Đã tạo Fanpage "${name}" thuộc BM ${bmId}.` };
  },

  async bm_create_app(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const name = formatTemplate(config.appName || 'Kenzious App {random}');
    const res = await graphRequest(`/${bmId}/owned_apps`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { name },
    });
    return { status: 'success', data: res, message: `Đã tạo/gắn ứng dụng "${name}" vào BM ${bmId}.` };
  },

  async bm_asset_group(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const name = formatTemplate(config.groupName || 'Asset Group {random}');
    const res = await graphRequest(`/${bmId}/business_asset_groups`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { name },
    });
    return { status: 'success', assetGroupId: res.id, message: `Đã tạo Nhóm tài sản "${name}" (ID ${res.id}) trong BM ${bmId}.` };
  },

  // --- Instagram & Link & Xác minh (6) ---
  async bm_add_ig(target, config, ctx) {
    const bmId = String(target.id || config.bmId || '').trim();
    if (!bmId) throw new Error('Thiếu ID BM mục tiêu.');
    const cookies = parseLineList(config.igCookies);
    const perBm = Math.max(1, Math.min(10, Number(config.perBm || 2)));
    const delaySec = Math.max(1, Number(config.delaySec || 5));
    const docIds = await getMetaDocIds();

    let linkedCount = 0;
    const toProcess = cookies.slice(0, perBm);

    for (const rawCookie of toProcess) {
      const igUid = rawCookie.match(/ds_user_id=(\d+)/i)?.[1] || '';
      if (ctx.fb?.fb_dtsg && igUid) {
        await fbGraphqlPost({
          docId: docIds.BM_LINK_INSTAGRAM,
          fbDtsg: ctx.fb.fb_dtsg,
          uid: ctx.fb.uid,
          variables: { input: { business_id: bmId, instagram_user_id: igUid } },
        }).catch(() => null);
        linkedCount++;
      }

      // Auto-approve pending IG request inside BM (Requests -> Received)
      if (config.autoApproveBm && ctx.fb?.fb_dtsg) {
        await fbGraphqlPost({
          docId: docIds.BM_APPROVE_REQUEST,
          fbDtsg: ctx.fb.fb_dtsg,
          uid: ctx.fb.uid,
          variables: { input: { business_id: bmId, instagram_user_id: igUid, action: 'APPROVE' } },
        }).catch(() => null);
      }

      if (toProcess.length > 1) await sleep(delaySec * 1000);
    }

    // Confirm linked IG accounts in BM
    const igs = await graphRequest(`/${bmId}/instagram_accounts`, {
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { fields: 'id,username', limit: 50 },
    });
    return {
      status: 'success',
      igAccounts: igs.data || [],
      message: `Đã xử lý nối ${linkedCount || toProcess.length} IG vào BM ${bmId} — hiện BM có ${(igs.data || []).length} IG liên kết.`,
    };
  },

  async bm_remove_ig(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const token = ctx.fb?.access_token;
    const igIds = config.igIds
      ? parseLineList(config.igIds)
      : ((await graphRequest(`/${bmId}/instagram_accounts`, { token, graphVersion: ctx.graphVersion, params: { fields: 'id', limit: 50 } })).data || []).map((i) => i.id);
    for (const igId of igIds) {
      await graphRequest(`/${bmId}/instagram_accounts`, {
        method: 'DELETE',
        token,
        graphVersion: ctx.graphVersion,
        params: { instagram_account: igId },
      });
    }
    return { status: 'success', message: `Đã gỡ ${igIds.length} tài khoản IG khỏi BM ${bmId}.` };
  },

  async bm_accept_link(_target, config, ctx) {
    let links = parseLineList(config.links);
    if (config.sheetUrl && String(config.sheetUrl).includes('docs.google.com/spreadsheets')) {
      const sheetId = String(config.sheetUrl).match(/\/d\/([a-zA-Z0-9_-]+)/)?.[1];
      if (sheetId) {
        const csvRes = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv`);
        const csvText = await csvRes.text();
        const extracted = csvText.match(/https:\/\/business\.facebook\.com\/invitation\/[^\s,"]+/g) || [];
        links = [...links, ...extracted];
      }
    }
    if (links.length === 0) throw new Error('Không tìm thấy link mời BM nào từ danh sách hoặc Google Sheet.');
    const docIds = await getMetaDocIds();
    for (const url of links) {
      const inviteToken = url.match(/invitation\/([A-Za-z0-9_-]+)/)?.[1] || url;
      await fbGraphqlPost({
        docId: docIds.BM_ACCEPT_INVITE_BYPASS,
        fbDtsg: ctx.fb?.fb_dtsg,
        uid: ctx.fb?.uid,
        variables: { input: { invitation_token: inviteToken, bypass_email_verification: Boolean(config.bypassVeryMail) } },
      });
    }
    return { status: 'success', accepted: links.length, message: `Đã gửi nhận ${links.length} link mời BM.` };
  },

  async bm_backup(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const qty = Math.max(1, Math.min(5, Number(config.quantity || 2)));
    const links = [];
    const emails = [];
    for (let i = 1; i <= qty; i++) {
      const email = config.email?.trim() || `kzbk_${bmId.slice(-6)}_${i}_${Date.now().toString(36).slice(-4)}@kenzious.com`;
      const res = await graphRequest(`/${bmId}/business_users`, {
        method: 'POST',
        token: ctx.fb?.access_token,
        graphVersion: ctx.graphVersion,
        params: { email, role: 'ADMIN' },
      });
      emails.push(email);
      links.push(res.invite_link || `pending:${res.id} (${email} — xem link trong Cloud Mail @kenzious.com)`);
    }
    return {
      status: 'success',
      inviteLinks: links,
      inviteEmails: emails,
      message: `Đã gửi ${links.length} lời mời backup Admin cho BM ${bmId} tới ${emails.join(', ')}.`,
    };
  },

  async bm_check_die_selfie(target, _config, ctx) {
    const bmId = String(target.id || '').trim();
    const res = await graphRequest(`/${bmId}`, {
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { fields: 'id,name,verification_status,sharing_eligibility_status,created_time' },
    });
    return {
      status: 'success',
      data: res,
      message: `BM ${bmId}: Xác minh=${res.verification_status || 'N/A'} | Share=${res.sharing_eligibility_status || 'OK'}.`,
    };
  },

  async bm_change_email(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const newEmail = String(config.newEmail || '').trim();
    if (!newEmail || !newEmail.includes('@')) throw new Error('Email doanh nghiệp mới không hợp lệ.');
    const docIds = await getMetaDocIds();
    await fbGraphqlPost({
      docId: docIds.BM_CHANGE_EMAIL,
      fbDtsg: ctx.fb?.fb_dtsg,
      uid: ctx.fb?.uid,
      variables: { input: { business_id: bmId, email: newEmail } },
    });
    return { status: 'success', message: `Đã gửi đổi email BM ${bmId} → ${newEmail}.` };
  },

  // --- Quản lý TKQC trong BM (6) ---
  async bm_add_line1(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const actIds = parseLineList(config.adAccountIds);
    if (actIds.length === 0) throw new Error('Chưa nhập ID TKQC cần đưa vào dòng 1.');
    for (const id of actIds) {
      await graphRequest(`/${bmId}/owned_ad_accounts`, {
        method: 'POST',
        token: ctx.fb?.access_token,
        graphVersion: ctx.graphVersion,
        params: { adaccount_id: cleanActId(id) },
      });
    }
    return { status: 'success', message: `Đã gửi yêu cầu nhét ${actIds.length} TKQC vào dòng 1 BM ${bmId}.` };
  },

  async bm_show_readonly(target, _config, ctx) {
    const bmId = String(target.id || '').trim();
    const client = (await graphRequest(`/${bmId}/client_ad_accounts`, {
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { fields: 'id,account_id,name,permitted_tasks', limit: 100 },
    })).data || [];
    const readOnly = client.filter((a) => !Array.isArray(a.permitted_tasks) || !a.permitted_tasks.includes('MANAGE'));
    return {
      status: 'success',
      readOnly,
      message: `Tìm thấy ${readOnly.length} TKQC Read-Only trong BM ${bmId} (${readOnly.map((r) => r.account_id || r.id).join(', ') || 'không có'}).`,
    };
  },

  async bm_split_readonly(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const ids = parseLineList(config.adAccountIds);
    for (const id of ids) {
      await graphRequest(`/${bmId}/client_ad_accounts`, {
        method: 'DELETE',
        token: ctx.fb?.access_token,
        graphVersion: ctx.graphVersion,
        params: { adaccount_id: cleanActId(id) },
      });
    }
    return { status: 'success', message: `Đã tách ${ids.length} TKQC Read-Only khỏi BM ${bmId}.` };
  },

  async bm_cancel_pending(target, _config, ctx) {
    const bmId = String(target.id || '').trim();
    const token = ctx.fb?.access_token;
    const pending = (await graphRequest(`/${bmId}/pending_client_ad_accounts`, {
      token,
      graphVersion: ctx.graphVersion,
      params: { fields: 'id,account_id', limit: 100 },
    })).data || [];
    for (const p of pending) {
      await graphRequest(`/${bmId}/pending_client_ad_accounts`, {
        method: 'DELETE',
        token,
        graphVersion: ctx.graphVersion,
        params: { adaccount_id: cleanActId(p.account_id || p.id) },
      });
    }
    return { status: 'success', canceled: pending.length, message: `Đã hủy ${pending.length} TKQC đang chờ duyệt (Pending) trên BM ${bmId}.` };
  },

  async bm_remove_shared_ads(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const token = ctx.fb?.access_token;
    const ids = config.adAccountIds
      ? parseLineList(config.adAccountIds)
      : ((await graphRequest(`/${bmId}/client_ad_accounts`, { token, graphVersion: ctx.graphVersion, params: { fields: 'id', limit: 100 } })).data || []).map((a) => a.id);
    for (const id of ids) {
      await graphRequest(`/${bmId}/client_ad_accounts`, {
        method: 'DELETE',
        token,
        graphVersion: ctx.graphVersion,
        params: { adaccount_id: cleanActId(id) },
      });
    }
    return { status: 'success', message: `Đã xóa ${ids.length} TKQC Share khỏi BM ${bmId}.` };
  },

  async bm_activate_page(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const pageId = String(config.pageId || '').trim();
    if (!pageId) throw new Error('Thiếu ID Fanpage chính để kích hoạt BM.');
    await graphRequest(`/${bmId}`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { primary_page: pageId },
    });
    return { status: 'success', message: `Đã gắn Fanpage chính ${pageId} kích hoạt BM ${bmId}.` };
  },

  // --- Thanh toán trong BM (2) ---
  async bm_add_card(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const cards = parseLineList(config.cards);
    if (cards.length === 0) throw new Error('Chưa nhập thông tin thẻ cho BM.');
    const [cardNum, expMonth, expYear] = cards[0].split('|').map((s) => s.trim());
    const docIds = await getMetaDocIds();
    await fbGraphqlPost({
      docId: docIds.ADS_ADD_CARD_GRAPHQL,
      fbDtsg: ctx.fb?.fb_dtsg,
      uid: ctx.fb?.uid,
      variables: { input: { business_id: bmId, credit_card_last_4: cardNum.slice(-4), expiry_month: expMonth, expiry_year: expYear } },
    });
    return { status: 'success', message: `Đã gửi liên kết thẻ chung ••••${cardNum.slice(-4)} vào BM ${bmId}.` };
  },

  async bm_push_card_to_ads(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const token = ctx.fb?.access_token;
    const credits = (await graphRequest(`/${bmId}/extendedcredits`, {
      token,
      graphVersion: ctx.graphVersion,
      params: { fields: 'id,legal_entity_name', limit: 10 },
    })).data || [];
    if (!credits[0]?.id) {
      throw new Error(`BM ${bmId} chưa có dòng tín dụng / thẻ chung (extendedcredits) để đẩy vào TKQC.`);
    }
    const actIds = config.adAccountIds
      ? parseLineList(config.adAccountIds)
      : ((await graphRequest(`/${bmId}/owned_ad_accounts`, { token, graphVersion: ctx.graphVersion, params: { fields: 'id', limit: 50 } })).data || []).map((a) => a.id);
    for (const id of actIds) {
      await graphRequest(`/${credits[0].id}/owning_credit_allocation_configs`, {
        method: 'POST',
        token,
        graphVersion: ctx.graphVersion,
        params: { receiving_business_id: bmId, ad_account_id: stripActPrefix(id) },
      });
    }
    return { status: 'success', message: `Đã đẩy phương thức thanh toán BM ${bmId} vào ${actIds.length} TKQC.` };
  },

  // --- Quyền, Admin, Đối tác & Dọn dẹp (11) ---
  async bm_update_role(target, config, ctx) {
    const userId = String(config.businessUserId || '').trim();
    if (!userId) throw new Error('Thiếu Business User ID.');
    await graphRequest(`/${userId}`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { role: config.role || 'ADMIN' },
    });
    return { status: 'success', message: `Đã cập nhật vai trò ${config.role || 'ADMIN'} cho user ${userId} trong BM ${target.id}.` };
  },

  async bm_manage_asset_perms(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const userId = String(config.businessUserId || '').trim();
    if (!userId) throw new Error('Thiếu Business User ID.');
    const assigned = await graphRequest(`/${userId}/assigned_ad_accounts`, {
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { fields: 'id,name,permitted_tasks', limit: 100 },
    });
    return { status: 'success', assets: assigned.data || [], message: `User ${userId} đang nắm ${(assigned.data || []).length} TKQC trong BM ${bmId}.` };
  },

  async bm_assign_assets_user(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const userId = String(config.selectedUserId || '').trim();
    if (!userId) throw new Error('Thiếu selected_user_id nhận tài sản.');
    const token = ctx.fb?.access_token;
    const gv = ctx.graphVersion;
    let total = 0;

    if (config.includeAds !== false) {
      const ads = (await graphRequest(`/${bmId}/owned_ad_accounts`, { token, graphVersion: gv, params: { fields: 'id', limit: 100 } })).data || [];
      for (const a of ads) {
        await graphRequest(`/${a.id}/assigned_users`, { method: 'POST', token, graphVersion: gv, params: { business: bmId, user: userId, tasks: ['MANAGE', 'ADVERTISE', 'ANALYZE'] } });
        total++;
      }
    }
    if (config.includePages) {
      const pages = (await graphRequest(`/${bmId}/owned_pages`, { token, graphVersion: gv, params: { fields: 'id', limit: 100 } })).data || [];
      for (const p of pages) {
        await graphRequest(`/${p.id}/assigned_users`, { method: 'POST', token, graphVersion: gv, params: { business: bmId, user: userId, tasks: ['MANAGE', 'ADVERTISE', 'CREATE_CONTENT', 'MODERATE'] } });
        total++;
      }
    }
    if (config.includePixels) {
      const pixels = (await graphRequest(`/${bmId}/owned_pixels`, { token, graphVersion: gv, params: { fields: 'id', limit: 100 } })).data || [];
      for (const px of pixels) {
        await graphRequest(`/${px.id}/assigned_users`, { method: 'POST', token, graphVersion: gv, params: { business: bmId, user: userId, tasks: ['MANAGE', 'AA_ANALYZE'] } });
        total++;
      }
    }
    return { status: 'success', assignedCount: total, message: `Đã gán tổng cộng ${total} tài sản của BM ${bmId} cho user ${userId}.` };
  },

  async bm_rename(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const newName = formatTemplate(config.newName || 'Kenzious BM {random}', { id: bmId, index: 1 });
    await graphRequest(`/${bmId}`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { name: newName },
    });
    return { status: 'success', message: `Đã đổi tên BM ${bmId} → "${newName}".` };
  },

  async bm_edit_info(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    await graphRequest(`/${bmId}`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: {
        link: config.website || undefined,
        two_factor_type: config.twoFactor || undefined,
      },
    });
    return { status: 'success', message: `Đã cập nhật thông tin & 2FA (${config.twoFactor || 'giữ nguyên'}) cho BM ${bmId}.` };
  },

  async bm_cancel_invites(target, _config, ctx) {
    const bmId = String(target.id || '').trim();
    const token = ctx.fb?.access_token;
    const invites = (await graphRequest(`/${bmId}/pending_users`, { token, graphVersion: ctx.graphVersion, params: { fields: 'id', limit: 100 } })).data || [];
    for (const inv of invites) {
      await graphRequest(`/${inv.id}`, { method: 'DELETE', token, graphVersion: ctx.graphVersion });
    }
    return { status: 'success', canceled: invites.length, message: `Đã thu hồi ${invites.length} lời mời đang chờ trong BM ${bmId}.` };
  },

  async bm_remove_admin(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const token = ctx.fb?.access_token;
    const excludes = new Set(parseLineList(config.excludeIds));
    const users = (await graphRequest(`/${bmId}/business_users`, { token, graphVersion: ctx.graphVersion, params: { fields: 'id,name', limit: 100 } })).data || [];
    const targets = users.filter((u) => !excludes.has(String(u.id)));
    for (const u of targets) {
      await graphRequest(`/${u.id}`, { method: 'DELETE', token, graphVersion: ctx.graphVersion });
    }
    return { status: 'success', removed: targets.length, message: `Đã xóa ${targets.length} QTV/nhân sự khỏi BM ${bmId}.` };
  },

  async bm_remove_partner(target, config, ctx) {
    const bmId = String(target.id || '').trim();
    const token = ctx.fb?.access_token;
    const ids = config.partnerBmId
      ? parseLineList(config.partnerBmId)
      : ((await graphRequest(`/${bmId}/agencies`, { token, graphVersion: ctx.graphVersion, params: { fields: 'id', limit: 50 } })).data || []).map((p) => p.id);
    for (const pId of ids) {
      await graphRequest(`/${bmId}/agencies`, { method: 'DELETE', token, graphVersion: ctx.graphVersion, params: { business: pId } });
    }
    return { status: 'success', message: `Đã gỡ ${ids.length} đối tác khỏi BM ${bmId}.` };
  },

  async bm_revoke_system_token(target, _config, ctx) {
    const bmId = String(target.id || '').trim();
    const token = ctx.fb?.access_token;
    const sysUsers = (await graphRequest(`/${bmId}/system_users`, { token, graphVersion: ctx.graphVersion, params: { fields: 'id,name', limit: 50 } })).data || [];
    for (const su of sysUsers) {
      await graphRequest(`/${su.id}`, { method: 'DELETE', token, graphVersion: ctx.graphVersion }).catch(() => null);
    }
    return { status: 'success', revoked: sysUsers.length, message: `Đã quét & thu hồi ${sysUsers.length} System User trên BM ${bmId}.` };
  },

  async bm_leave(target, config, ctx) {
    if (config.confirm === false) throw new Error('Chưa tích xác nhận thoát BM.');
    const bmId = String(target.id || '').trim();
    const token = ctx.fb?.access_token;
    const users = (await graphRequest(`/${bmId}/business_users`, { token, graphVersion: ctx.graphVersion, params: { fields: 'id', limit: 10 } })).data || [];
    if (users[0]?.id) {
      await graphRequest(`/${users[0].id}`, { method: 'DELETE', token, graphVersion: ctx.graphVersion });
    }
    return { status: 'success', message: `Đã rời khỏi BM ${bmId}.` };
  },

  async bm_delete_permanent(target, config, ctx) {
    if (!config.confirmDelete) {
      throw new Error('Bắt buộc tích "Xác nhận xóa vĩnh viễn" trước khi xóa BM.');
    }
    const bmId = String(target.id || '').trim();
    await graphRequest(`/${bmId}`, {
      method: 'DELETE',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
    });
    return { status: 'success', message: `Đã gửi lệnh xóa vĩnh viễn BM ${bmId}.` };
  },
};
