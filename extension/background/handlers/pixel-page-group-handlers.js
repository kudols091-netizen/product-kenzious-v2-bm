/**
 * Kenzious V2 Bridge — All 7 PIXEL + 21 FANPAGE + 3 GROUP Handlers (31 total)
 */
import {
  fbGraphqlPost,
  formatTemplate,
  getMetaDocIds,
  graphRequest,
  parseLineList,
  stripActPrefix,
} from '../meta-endpoints.js';

async function resolvePageToken(pageId, userToken, graphVersion) {
  try {
    const res = await graphRequest(`/${pageId}`, {
      token: userToken,
      graphVersion,
      params: { fields: 'access_token' },
    });
    return res.access_token || userToken;
  } catch {
    return userToken;
  }
}

export const pixelPageGroupHandlers = {
  // =========================================================================
  // PIXEL (7)
  // =========================================================================
  async pixel_assign_user(target, config, ctx) {
    const userId = String(config.userId || '').trim();
    if (!userId) throw new Error('Thiếu Business User ID.');
    await graphRequest(`/${target.id}/assigned_users`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { business: target.bmId || config.bmId, user: userId, tasks: ['MANAGE', 'AA_ANALYZE'] },
    });
    return { status: 'success', message: `Đã chỉ định user ${userId} vào Pixel ${target.id}.` };
  },

  async pixel_remove_user(target, config, ctx) {
    const userId = String(config.userId || '').trim();
    if (!userId) throw new Error('Thiếu Business User ID cần gỡ.');
    await graphRequest(`/${target.id}/assigned_users`, {
      method: 'DELETE',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { business: target.bmId || config.bmId, user: userId },
    });
    return { status: 'success', message: `Đã gỡ user ${userId} khỏi Pixel ${target.id}.` };
  },

  async pixel_add_partner(target, config, ctx) {
    const partnerBmId = String(config.partnerBmId || '').trim();
    if (!partnerBmId) throw new Error('Thiếu ID BM đối tác.');
    await graphRequest(`/${target.id}/shared_agencies`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { business: target.bmId || config.bmId, agency_id: partnerBmId },
    });
    return { status: 'success', message: `Đã chia sẻ Pixel ${target.id} cho BM đối tác ${partnerBmId}.` };
  },

  async pixel_remove_partner(target, config, ctx) {
    const partnerBmId = String(config.partnerBmId || '').trim();
    if (!partnerBmId) throw new Error('Thiếu ID BM đối tác cần gỡ.');
    await graphRequest(`/${target.id}/shared_agencies`, {
      method: 'DELETE',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { business: target.bmId || config.bmId, agency_id: partnerBmId },
    });
    return { status: 'success', message: `Đã gỡ BM đối tác ${partnerBmId} khỏi Pixel ${target.id}.` };
  },

  async pixel_share_adaccount(target, config, ctx) {
    const ids = parseLineList(config.accountId);
    if (ids.length === 0) throw new Error('Chưa nhập danh sách ID TKQC.');
    for (const id of ids) {
      await graphRequest(`/${target.id}/shared_accounts`, {
        method: 'POST',
        token: ctx.fb?.access_token,
        graphVersion: ctx.graphVersion,
        params: { business: target.bmId || config.bmId, account_id: stripActPrefix(id) },
      });
    }
    return { status: 'success', message: `Đã share Pixel ${target.id} cho ${ids.length} TKQC.` };
  },

  async pixel_remove_adaccount(target, config, ctx) {
    const ids = parseLineList(config.accountId);
    if (ids.length === 0) throw new Error('Chưa nhập ID TKQC cần gỡ.');
    for (const id of ids) {
      await graphRequest(`/${target.id}/shared_accounts`, {
        method: 'DELETE',
        token: ctx.fb?.access_token,
        graphVersion: ctx.graphVersion,
        params: { business: target.bmId || config.bmId, account_id: stripActPrefix(id) },
      });
    }
    return { status: 'success', message: `Đã gỡ ${ids.length} TKQC khỏi Pixel ${target.id}.` };
  },

  async pixel_share_bulk(target, config, ctx) {
    const actIds = parseLineList(config.accountIds);
    const partnerIds = parseLineList(config.partnerBmIds);
    for (const id of actIds) {
      await graphRequest(`/${target.id}/shared_accounts`, {
        method: 'POST',
        token: ctx.fb?.access_token,
        graphVersion: ctx.graphVersion,
        params: { business: target.bmId, account_id: stripActPrefix(id) },
      });
    }
    for (const pBm of partnerIds) {
      await graphRequest(`/${target.id}/shared_agencies`, {
        method: 'POST',
        token: ctx.fb?.access_token,
        graphVersion: ctx.graphVersion,
        params: { business: target.bmId, agency_id: pBm },
      });
    }
    return { status: 'success', message: `Share Pixel ${target.id} xong (${actIds.length} TKQC, ${partnerIds.length} BM đối tác).` };
  },

  // =========================================================================
  // FANPAGE (21)
  // =========================================================================
  async page_add_to_bm(target, config, ctx) {
    const bmId = String(config.bmId || '').trim();
    if (!bmId) throw new Error('Thiếu ID BM nhận.');
    await graphRequest(`/${bmId}/owned_pages`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { page_id: target.id },
    });
    return { status: 'success', message: `Đã thêm Page ${target.id} vào BM ${bmId}.` };
  },

  async page_remove_from_bm(target, config, ctx) {
    const bmId = String(config.bmId || '').trim();
    if (!bmId) throw new Error('Thiếu ID BM.');
    await graphRequest(`/${bmId}/pages`, {
      method: 'DELETE',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { page_id: target.id },
    });
    return { status: 'success', message: `Đã xóa Page ${target.id} khỏi BM ${bmId}.` };
  },

  async page_assign_bm_user(target, config, ctx) {
    const userId = String(config.userId || '').trim();
    if (!userId) throw new Error('Thiếu Business User ID.');
    await graphRequest(`/${target.id}/assigned_users`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { business: config.bmId || target.bmId, user: userId, tasks: ['MANAGE', 'CREATE_CONTENT', 'MODERATE', 'ADVERTISE'] },
    });
    return { status: 'success', message: `Đã cấp quyền Page ${target.id} cho user ${userId}.` };
  },

  async page_accept_invite(target, _config, ctx) {
    const res = await graphRequest(`/${target.id}/roles`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { action: 'ACCEPT' },
    });
    return { status: 'success', data: res, message: `Đã chấp nhận lời mời quản trị Page ${target.id}.` };
  },

  async page_add_partner(target, config, ctx) {
    const partnerBmId = String(config.partnerBmId || '').trim();
    if (!partnerBmId) throw new Error('Thiếu ID BM đối tác.');
    await graphRequest(`/${target.id}/agencies`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { business: partnerBmId, permitted_tasks: ['MANAGE', 'ADVERTISE', 'CREATE_CONTENT'] },
    });
    return { status: 'success', message: `Đã chỉ định đối tác BM ${partnerBmId} cho Page ${target.id}.` };
  },

  async page_remove_partner(target, config, ctx) {
    const partnerBmId = String(config.partnerBmId || '').trim();
    if (!partnerBmId) throw new Error('Thiếu ID BM đối tác cần gỡ.');
    await graphRequest(`/${target.id}/agencies`, {
      method: 'DELETE',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { business: partnerBmId },
    });
    return { status: 'success', message: `Đã gỡ đối tác BM ${partnerBmId} khỏi Page ${target.id}.` };
  },

  async page_share(target, config, ctx) {
    const uids = parseLineList(config.targetUids);
    if (uids.length === 0) throw new Error('Chưa nhập danh sách UID nhận Page.');
    const pageToken = await resolvePageToken(target.id, ctx.fb?.access_token, ctx.graphVersion);
    for (const uid of uids) {
      await graphRequest(`/${target.id}/roles`, {
        method: 'POST',
        token: pageToken,
        graphVersion: ctx.graphVersion,
        params: { user: uid, role: 'ADMIN' },
      });
    }
    return { status: 'success', message: `Đã gửi lời mời QTV Page ${target.id} cho ${uids.length} UID.` };
  },

  async page_add_asset_group(target, config, ctx) {
    const groupId = String(config.assetGroupId || '').trim();
    if (!groupId) throw new Error('Thiếu ID Nhóm tài sản BM.');
    await graphRequest(`/${groupId}/contained_pages`, {
      method: 'POST',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { asset_id: target.id },
    });
    return { status: 'success', message: `Đã thêm Page ${target.id} vào Asset Group ${groupId}.` };
  },

  async page_remove_admin(target, config, ctx) {
    const excludes = new Set([...parseLineList(config.excludeUids), String(ctx.fb?.uid || '')]);
    const pageToken = await resolvePageToken(target.id, ctx.fb?.access_token, ctx.graphVersion);
    const roles = (await graphRequest(`/${target.id}/roles`, { token: pageToken, graphVersion: ctx.graphVersion, params: { limit: 50 } })).data || [];
    const toRemove = roles.filter((r) => !excludes.has(String(r.id)));
    for (const r of toRemove) {
      await graphRequest(`/${target.id}/roles`, { method: 'DELETE', token: pageToken, graphVersion: ctx.graphVersion, params: { user: r.id } });
    }
    return { status: 'success', message: `Đã gỡ ${toRemove.length} QTV khỏi Page ${target.id}.` };
  },

  async page_leave(target, _config, ctx) {
    const uid = ctx.fb?.uid;
    const pageToken = await resolvePageToken(target.id, ctx.fb?.access_token, ctx.graphVersion);
    await graphRequest(`/${target.id}/roles`, {
      method: 'DELETE',
      token: pageToken,
      graphVersion: ctx.graphVersion,
      params: { user: uid },
    });
    return { status: 'success', message: `Đã thoát khỏi quyền quản trị Page ${target.id}.` };
  },

  async page_create(_target, config, ctx) {
    const names = parseLineList(config.names);
    if (names.length === 0) throw new Error('Chưa nhập tên Fanpage cần tạo.');
    const created = [];
    for (const name of names) {
      const res = await graphRequest('/me/accounts', {
        method: 'POST',
        token: ctx.fb?.access_token,
        graphVersion: ctx.graphVersion,
        params: { name: formatTemplate(name), category_enum: 'DIGITAL_CREATOR' },
      });
      created.push(res.id || name);
    }
    return { status: 'success', created, message: `Đã tạo ${created.length} Fanpage mới.` };
  },

  async page_add_ig(target, config, ctx) {
    const igRaw = String(config.igCookie || '').trim();
    const igId = igRaw.match(/ds_user_id=(\d+)/i)?.[1] || igRaw;
    if (!igId) throw new Error('Thiếu ID hoặc Cookie tài khoản Instagram.');
    const pageToken = await resolvePageToken(target.id, ctx.fb?.access_token, ctx.graphVersion);
    await graphRequest(`/${target.id}/instagram_accounts`, {
      method: 'POST',
      token: pageToken,
      graphVersion: ctx.graphVersion,
      params: { instagram_account: igId },
    });
    return { status: 'success', message: `Đã liên kết IG ${igId} vào Fanpage ${target.id}.` };
  },

  async page_rename(target, config, ctx) {
    const newName = formatTemplate(config.newName || target.name);
    const pageToken = await resolvePageToken(target.id, ctx.fb?.access_token, ctx.graphVersion);
    await graphRequest(`/${target.id}`, {
      method: 'POST',
      token: pageToken,
      graphVersion: ctx.graphVersion,
      params: { name: newName },
    });
    return { status: 'success', message: `Đã gửi đổi tên Page ${target.id} → "${newName}".` };
  },

  async page_update_media(target, config, ctx) {
    const pageToken = await resolvePageToken(target.id, ctx.fb?.access_token, ctx.graphVersion);
    if (config.avatarUrl) {
      await graphRequest(`/${target.id}/picture`, {
        method: 'POST',
        token: pageToken,
        graphVersion: ctx.graphVersion,
        params: { picture: config.avatarUrl },
      });
    }
    if (config.coverUrl) {
      const photo = await graphRequest(`/${target.id}/photos`, {
        method: 'POST',
        token: pageToken,
        graphVersion: ctx.graphVersion,
        params: { url: config.coverUrl, published: false },
      });
      if (photo.id) {
        await graphRequest(`/${target.id}`, {
          method: 'POST',
          token: pageToken,
          graphVersion: ctx.graphVersion,
          params: { cover: photo.id },
        });
      }
    }
    return { status: 'success', message: `Đã cập nhật Avatar/Cover cho Page ${target.id}.` };
  },

  async page_edit_info(target, config, ctx) {
    const pageToken = await resolvePageToken(target.id, ctx.fb?.access_token, ctx.graphVersion);
    await graphRequest(`/${target.id}`, {
      method: 'POST',
      token: pageToken,
      graphVersion: ctx.graphVersion,
      params: {
        about: config.about || undefined,
        website: config.website || undefined,
      },
    });
    return { status: 'success', message: `Đã cập nhật thông tin Page ${target.id}.` };
  },

  async page_remove_location(target, _config, ctx) {
    const pageToken = await resolvePageToken(target.id, ctx.fb?.access_token, ctx.graphVersion);
    await graphRequest(`/${target.id}`, {
      method: 'POST',
      token: pageToken,
      graphVersion: ctx.graphVersion,
      params: { location: {} },
    });
    return { status: 'success', message: `Đã xóa mô tả vị trí trên Page ${target.id}.` };
  },

  async page_toggle_messaging(target, config, ctx) {
    const pageToken = await resolvePageToken(target.id, ctx.fb?.access_token, ctx.graphVersion);
    await graphRequest(`/${target.id}`, {
      method: 'POST',
      token: pageToken,
      graphVersion: ctx.graphVersion,
      params: { can_message: Boolean(config.enabled) },
    });
    return { status: 'success', message: `Đã ${config.enabled ? 'bật' : 'tắt'} nhận tin nhắn trên Page ${target.id}.` };
  },

  async page_unpublish(target, _config, ctx) {
    const pageToken = await resolvePageToken(target.id, ctx.fb?.access_token, ctx.graphVersion);
    await graphRequest(`/${target.id}`, {
      method: 'POST',
      token: pageToken,
      graphVersion: ctx.graphVersion,
      params: { is_published: false },
    });
    return { status: 'success', message: `Đã hủy đăng (Unpublish) Fanpage ${target.id}.` };
  },

  async page_republish(target, _config, ctx) {
    const pageToken = await resolvePageToken(target.id, ctx.fb?.access_token, ctx.graphVersion);
    await graphRequest(`/${target.id}`, {
      method: 'POST',
      token: pageToken,
      graphVersion: ctx.graphVersion,
      params: { is_published: true },
    });
    return { status: 'success', message: `Đã kích hoạt lại (Publish) Fanpage ${target.id}.` };
  },

  async page_check_quality(target, _config, ctx) {
    const pageToken = await resolvePageToken(target.id, ctx.fb?.access_token, ctx.graphVersion);
    const info = await graphRequest(`/${target.id}`, {
      token: pageToken,
      graphVersion: ctx.graphVersion,
      params: { fields: 'id,name,is_published,verification_status,fan_count,followers_count,is_permanently_closed' },
    });
    const quality = info.is_permanently_closed ? 'Bị đóng' : info.is_published ? 'Xanh (Đang hoạt động)' : 'Đã hủy đăng';
    return { status: 'success', data: info, message: `Page ${info.name}: ${quality} · ${info.followers_count || 0} followers.` };
  },

  async page_delete_posts(target, config, ctx) {
    const limit = Math.max(1, Math.min(100, Number(config.limit || 20)));
    const pageToken = await resolvePageToken(target.id, ctx.fb?.access_token, ctx.graphVersion);
    const posts = (await graphRequest(`/${target.id}/posts`, {
      token: pageToken,
      graphVersion: ctx.graphVersion,
      params: { fields: 'id', limit },
    })).data || [];
    let deleted = 0;
    for (const p of posts) {
      await graphRequest(`/${p.id}`, { method: 'DELETE', token: pageToken, graphVersion: ctx.graphVersion }).catch(() => null);
      deleted++;
    }
    return { status: 'success', deleted, message: `Đã xóa ${deleted} bài viết gần nhất trên Page ${target.id}.` };
  },

  // =========================================================================
  // GROUP (3)
  // =========================================================================
  async group_follow_settings(target, config, ctx) {
    const docIds = await getMetaDocIds();
    await fbGraphqlPost({
      docId: docIds.GROUP_SET_FOLLOW,
      fbDtsg: ctx.fb?.fb_dtsg,
      uid: ctx.fb?.uid,
      endpoint: 'https://www.facebook.com/api/graphql/',
      variables: { input: { group_id: String(target.id), follow: Boolean(config.follow) } },
    });
    return { status: 'success', message: `Đã ${config.follow ? 'bật' : 'tắt'} theo dõi Group ${target.id}.` };
  },

  async group_notification_settings(target, config, ctx) {
    const docIds = await getMetaDocIds();
    await fbGraphqlPost({
      docId: docIds.GROUP_SET_NOTIF,
      fbDtsg: ctx.fb?.fb_dtsg,
      uid: ctx.fb?.uid,
      endpoint: 'https://www.facebook.com/api/graphql/',
      variables: { input: { group_id: String(target.id), notification_setting: config.level || 'OFF' } },
    });
    return { status: 'success', message: `Đã chuyển thông báo Group ${target.id} sang ${config.level || 'OFF'}.` };
  },

  async group_leave(target, config, ctx) {
    if (config.confirmLeave === false) throw new Error('Chưa tích xác nhận rời nhóm.');
    await graphRequest(`/${target.id}/members`, {
      method: 'DELETE',
      token: ctx.fb?.access_token,
      graphVersion: ctx.graphVersion,
      params: { member: ctx.fb?.uid },
    });
    return { status: 'success', message: `Đã rời khỏi Group ${target.id}.` };
  },
};
