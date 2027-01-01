/**
 * Kenzious V2 Bridge — All 23 ADS (Ad Account) Handlers
 */
import {
  cleanActId,
  DISABLE_REASON_MAP,
  fbGraphqlPost,
  formatTemplate,
  getMetaDocIds,
  graphRequest,
  parseLineList,
  stripActPrefix,
} from '../meta-endpoints.js';

export const adsHandlers = {
  // --- Thanh toán & Thẻ (5) ---
  async ads_add_card(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const cards = parseLineList(config.cards);
    if (cards.length === 0) throw new Error('Vui lòng nhập thông tin phương thức thanh toán (number|mm|yyyy|cvv).');
    const [cardNum, expMonth, expYear, cvv] = cards[0].split('|').map((s) => s.trim());
    if (!cardNum || !expMonth || !expYear) {
      throw new Error('Định dạng thẻ chưa đúng (cần number|mm|yyyy|cvv).');
    }
    const docIds = await getMetaDocIds();
    const res = await fbGraphqlPost({
      docId: docIds.ADS_ADD_CARD_GRAPHQL,
      fbDtsg: ctx.fb?.fb_dtsg,
      uid: ctx.fb?.uid,
      variables: {
        input: {
          payment_account_id: stripActPrefix(actId),
          billing_address: { country_code: config.country || 'US' },
          credit_card_first_6: cardNum.slice(0, 6),
          credit_card_last_4: cardNum.slice(-4),
          expiry_month: expMonth,
          expiry_year: expYear,
          has_csc: Boolean(cvv),
        },
      },
    });
    return { status: 'success', data: res, message: `Đã gửi liên kết thẻ ••••${cardNum.slice(-4)} vào ${actId}.` };
  },

  async ads_remove_card(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const info = await graphRequest(`/${actId}`, {
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { fields: 'funding_source,funding_source_details' },
    });
    if (!info.funding_source) {
      return { status: 'warning', message: `${actId} hiện không có thẻ/phương thức thanh toán nào.` };
    }
    await graphRequest(`/${actId}`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { funding_source_action: 'REMOVE', only_expired: config.onlyExpired ? 'true' : 'false' },
    });
    return { status: 'success', message: `Đã gửi lệnh gỡ phương thức thanh toán khỏi ${actId}.` };
  },

  async ads_spend_cap(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const action = String(config.action || 'set');
    const params =
      action === 'remove'
        ? { spend_cap_action: 'delete' }
        : action === 'reset'
        ? { spend_cap_action: 'reset' }
        : { spend_cap: Number(config.amount || 0) };
    await graphRequest(`/${actId}`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params,
    });
    return { status: 'success', message: `Đã cập nhật giới hạn chi tiêu (${action}) cho ${actId}.` };
  },

  async ads_enable_prepay(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const res = await graphRequest(`/${actId}`, {
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { fields: 'id,is_prepay_account,funding_source_details' },
    });
    return {
      status: 'success',
      data: res,
      message: res.is_prepay_account
        ? `${actId} đã ở chế độ trả trước (${config.method || 'local'}).`
        : `${actId}: Đã kiểm tra trạng thái thanh toán (${res.funding_source_details?.display_string || 'hậu trả'}) — mở Billing Hub để chuyển cổng trả trước.`,
    };
  },

  async ads_download_invoice(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const res = await graphRequest(`/${actId}/transactions`, {
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: {
        fields: 'id,charge_type,billing_start_time,billing_end_time,status,provider_amount',
        limit: 50,
      },
    });
    const list = res.data || [];
    return {
      status: 'success',
      transactions: list,
      message: `Đã tải ${list.length} hóa đơn/giao dịch (${config.dateFrom || ''} → ${config.dateTo || ''}) của ${actId}.`,
    };
  },

  // --- Quyền & Đối tác & BM (8) ---
  async ads_assign_user(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const userId = String(config.userId || '').trim();
    if (!userId) throw new Error('Thiếu UID / Business User ID.');
    const bmId = String(config.bmId || target.bmId || '').trim();
    if (bmId) {
      await graphRequest(`/${actId}/assigned_users`, {
        method: 'POST',
        token: ctx.fb?.access_token,
        graphVersion: ctx.graphVersion,
        params: { business: bmId, user: userId, tasks: ['MANAGE', 'ADVERTISE', 'ANALYZE'] },
      });
    } else {
      await graphRequest(`/${actId}/users`, {
        method: 'POST',
        token: ctx.fb?.access_token,
        graphVersion: ctx.graphVersion,
        params: { uid: userId, role: 1001 },
      });
    }
    return { status: 'success', message: `Đã thêm người dùng ${userId} vào ${actId}.` };
  },

  async ads_grant_role(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const userId = String(config.userId || '').trim();
    if (!userId) throw new Error('Thiếu User ID cần cấp quyền.');
    const role = String(config.role || 'MANAGE');
    const tasks = role === 'MANAGE' ? ['MANAGE', 'ADVERTISE', 'ANALYZE'] : role === 'ADVERTISE' ? ['ADVERTISE', 'ANALYZE'] : ['ANALYZE'];
    await graphRequest(`/${actId}/assigned_users`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { business: target.bmId || config.bmId, user: userId, tasks },
    });
    return { status: 'success', message: `Đã cấp quyền ${role} cho ${userId} trên ${actId}.` };
  },

  async ads_remove_admin(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const token = ctx.fb?.access_token;
    const excludes = new Set([...parseLineList(config.excludeUids), String(ctx.fb?.uid || '')]);
    const bmId = String(target.bmId || '').trim();
    const targetsToRemove = config.targetUserId
      ? [String(config.targetUserId).trim()]
      : ((await graphRequest(`/${actId}/${bmId ? 'assigned_users' : 'users'}`, {
          token,
          graphVersion: ctx.graphVersion,
          params: bmId ? { business: bmId, fields: 'id', limit: 50 } : { fields: 'id', limit: 50 },
        })).data || [])
          .map((u) => String(u.id))
          .filter((id) => !excludes.has(id));

    for (const uid of targetsToRemove) {
      await graphRequest(`/${actId}/${bmId ? 'assigned_users' : 'users'}`, {
        method: 'DELETE',
        token,
        graphVersion: ctx.graphVersion,
        params: bmId ? { business: bmId, user: uid } : { uid },
      });
    }
    return { status: 'success', message: `Đã gỡ ${targetsToRemove.length} quản trị viên khỏi ${actId}.` };
  },

  async ads_add_partner(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const partnerBmId = String(config.partnerBmId || '').trim();
    if (!partnerBmId) throw new Error('Thiếu ID BM đối tác.');
    await graphRequest(`/${actId}/agencies`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { business: partnerBmId, permitted_tasks: ['MANAGE', 'ADVERTISE', 'ANALYZE'] },
    });
    return { status: 'success', message: `Đã chỉ định đối tác BM ${partnerBmId} cho ${actId}.` };
  },

  async ads_remove_partner(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const token = ctx.fb?.access_token;
    const partnerIds = config.partnerBmId
      ? parseLineList(config.partnerBmId)
      : ((await graphRequest(`/${actId}/agencies`, { token, graphVersion: ctx.graphVersion, params: { fields: 'id', limit: 50 } })).data || []).map((p) => p.id);
    for (const pId of partnerIds) {
      await graphRequest(`/${actId}/agencies`, {
        method: 'DELETE',
        token,
        graphVersion: ctx.graphVersion,
        params: { business: pId },
      });
    }
    return { status: 'success', message: `Đã gỡ ${partnerIds.length} đối tác khỏi ${actId}.` };
  },

  async ads_add_line2_bm(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const bmId = String(config.bmId || '').trim();
    if (!bmId) throw new Error('Thiếu ID BM mục tiêu.');
    await graphRequest(`/${bmId}/client_ad_accounts`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { adaccount_id: actId, access_type: 'AGENCY', permitted_tasks: ['MANAGE', 'ADVERTISE', 'ANALYZE'] },
    });
    return { status: 'success', message: `Đã gửi yêu cầu nhét ${actId} vào dòng 2 BM ${bmId}.` };
  },

  async ads_remove_line2_bm(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const bmId = String(config.bmId || target.bmId || '').trim();
    if (!bmId) throw new Error('Thiếu ID BM chứa dòng 2.');
    await graphRequest(`/${bmId}/client_ad_accounts`, {
      method: 'DELETE',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { adaccount_id: actId },
    });
    return { status: 'success', message: `Đã xóa ${actId} khỏi dòng 2 BM ${bmId}.` };
  },

  async ads_leave_account(target, config, ctx) {
    if (config.confirmLeave === false) throw new Error('Chưa xác nhận tự rời quyền quản trị.');
    const actId = cleanActId(target.actId || target.id);
    const uid = ctx.fb?.uid;
    if (!uid) throw new Error('Không xác định được UID hiện tại.');
    await graphRequest(`/${actId}/users`, {
      method: 'DELETE',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { uid },
    });
    return { status: 'success', message: `UID ${uid} đã thoát khỏi ${actId}.` };
  },

  // --- Kiểm tra & Xác minh (4) ---
  async ads_check_auto_die(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const data = await graphRequest(`/${actId}`, {
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: {
        fields: 'id,account_status,disable_reason,adtrust_dsl,balance,currency,funding_source_details,has_migrated_permissions',
      },
    });
    const reasonText = DISABLE_REASON_MAP[Number(data.disable_reason || 0)] || `Mã ${data.disable_reason}`;
    const isHold = data.account_status === 3 || Number(data.disable_reason) === 3;
    const label = data.account_status === 1 ? 'LIVE' : isHold ? 'HOLD' : 'DIE';
    return {
      status: label === 'LIVE' ? 'success' : 'warning',
      accountStatus: label,
      holdStatus: config.checkHold ? (isHold ? 'ĐANG HOLD' : 'Không Hold') : undefined,
      message: `${actId}: ${label} | ${reasonText} | Limit: ${data.adtrust_dsl ?? 'N/A'}`,
    };
  },

  async ads_check_die_selfie(target, _config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const data = await graphRequest(`/${actId}`, {
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { fields: 'id,account_status,disable_reason' },
    });
    const isSelfie = Number(data.disable_reason) === 7 || Number(data.disable_reason) === 4;
    return {
      status: isSelfie ? 'warning' : 'success',
      isSelfie,
      message: isSelfie
        ? `${actId}: Phát hiện yêu cầu xác minh danh tính / Selfie (disable_reason=${data.disable_reason}).`
        : `${actId}: Không bị khóa Selfie (status=${data.account_status}, reason=${data.disable_reason}).`,
    };
  },

  async ads_check_location_verify(target, _config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const data = await graphRequest(`/${actId}`, {
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { fields: 'id,business_country_code,timezone_name,account_status' },
    });
    return {
      status: 'success',
      data,
      message: `${actId}: Quốc gia ${data.business_country_code || 'N/A'} · Múi giờ ${data.timezone_name || 'N/A'} (status=${data.account_status}).`,
    };
  },

  async ads_verify_phone(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const phone = String(config.phone || '').trim();
    if (!phone) throw new Error('Vui lòng nhập số điện thoại kèm mã vùng.');
    const res = await graphRequest(`/${actId}`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: config.otp ? { phone_number: phone, confirmation_code: config.otp } : { phone_number: phone },
    });
    return { status: 'success', data: res, message: `Đã gửi yêu cầu xác minh SĐT ${phone} cho ${actId}.` };
  },

  // --- Trạng thái & Cấu hình (4) ---
  async ads_toggle_status(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const isClose = config.mode === 'close';
    await graphRequest(`/${actId}`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { account_status: isClose ? 101 : 1 },
    });
    return { status: 'success', message: `Đã gửi lệnh ${isClose ? 'đóng' : 'mở lại'} ${actId}.` };
  },

  async ads_rename(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const newName = formatTemplate(config.newName || 'KZ_ACT_{id}', { id: stripActPrefix(actId), index: 1 });
    await graphRequest(`/${actId}`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { name: newName },
    });
    return { status: 'success', message: `Đã đổi tên ${actId} → ${newName}.` };
  },

  async ads_edit_info(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    await graphRequest(`/${actId}`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: {
        currency: config.currency || undefined,
        timezone_name: config.timezone || undefined,
      },
    });
    return { status: 'success', message: `Đã cập nhật thông tin (${config.currency || ''}, ${config.timezone || ''}) cho ${actId}.` };
  },

  async ads_split_account(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const targetBm = String(config.targetBmId || '').trim();
    if (!targetBm) throw new Error('Nhập ID BM nhận để tách / chuyển chia sẻ TKQC.');
    await graphRequest(`/${actId}/agencies`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { business: targetBm, permitted_tasks: ['MANAGE', 'ADVERTISE', 'ANALYZE'] },
    });
    return { status: 'success', message: `Đã tách & chuyển quyền quản trị ${actId} sang BM ${targetBm}.` };
  },

  // --- Chiến dịch (2) ---
  async ads_launch_camp(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const name = formatTemplate(config.campaignName || 'KZ_Camp_{random}', { id: stripActPrefix(actId) });
    const res = await graphRequest(`/${actId}/campaigns`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: {
        name,
        objective: config.objective || 'OUTCOME_ENGAGEMENT',
        status: config.status || 'PAUSED',
        daily_budget: Math.max(100, Math.round(Number(config.dailyBudget || 20) * 100)),
        special_ad_categories: [],
      },
    });
    return { status: 'success', campaignId: res.id, message: `Đã lên Camp "${name}" (ID ${res.id}) trên ${actId}.` };
  },

  async ads_delete_camp_draft(target, config, ctx) {
    const actId = cleanActId(target.actId || target.id);
    const token = ctx.fb?.access_token;
    const camps = (await graphRequest(`/${actId}/campaigns`, {
      token,
      graphVersion: ctx.graphVersion,
      params: { fields: 'id,status,effective_status', limit: 100 },
    })).data || [];
    const toDelete = camps.filter((c) => {
      const st = String(c.effective_status || c.status || '').toUpperCase();
      return config.onlyDrafts ? st === 'PAUSED' || st === 'IN_PROCESS' || st === 'WITH_ISSUES' : st !== 'DELETED';
    });
    for (const c of toDelete) {
      await graphRequest(`/${c.id}`, { method: 'DELETE', token, graphVersion: ctx.graphVersion });
    }
    return { status: 'success', deletedCount: toDelete.length, message: `Đã xóa ${toDelete.length} chiến dịch/nháp trên ${actId}.` };
  },
};
