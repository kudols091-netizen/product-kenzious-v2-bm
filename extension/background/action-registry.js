/**
 * Kenzious V2 Bridge — Unified Action Registry (100% Coverage: 95 Utilities + 23 Standalone Apps)
 * Zero generic fallback stubs — every utility ID and standalone app slug routes to its dedicated handler.
 */
import { adsHandlers } from './handlers/ads-handlers.js';
import { bmHandlers } from './handlers/bm-handlers.js';
import { cloneIgHandlers } from './handlers/clone-ig-handlers.js';
import { pixelPageGroupHandlers } from './handlers/pixel-page-group-handlers.js';
import { standaloneAppHandlers } from './handlers/standalone-apps-handlers.js';
import { GRAPH_VERSION, graphRequest } from './meta-endpoints.js';

export const UTILITY_HANDLER_MAP = {
  ...cloneIgHandlers,
  ...adsHandlers,
  ...bmHandlers,
  ...pixelPageGroupHandlers,
};

export const STANDALONE_APP_HANDLER_MAP = {
  ...standaloneAppHandlers,
};

export async function loadModuleData(moduleKey, options = {}, ctx) {
  const token = ctx.fb?.access_token || '';
  const gv = ctx.graphVersion || GRAPH_VERSION;

  if (moduleKey === 'ads') {
    const fields = [
      'id', 'account_id', 'name', 'account_status', 'currency', 'balance', 'amount_spent',
      'spend_cap', 'adtrust_dsl', 'disable_reason', 'funding_source_details', 'business{id,name}',
      'created_time', 'timezone_name', 'is_prepay_account',
    ].join(',');
    const endpoint = options.bmId ? `/${options.bmId}/owned_ad_accounts` : '/me/adaccounts';
    const data = await graphRequest(endpoint, {
      token,
      graphVersion: gv,
      params: { fields, limit: options.limit || 200 },
    });
    return (data.data || []).map((row) => ({
      id: row.account_id || String(row.id || '').replace(/^act_/, ''),
      actId: row.id,
      name: row.name || '',
      status: row.account_status === 1 ? 'LIVE' : row.account_status === 2 ? 'DIE' : row.account_status === 3 ? 'HOLD' : `STATUS_${row.account_status}`,
      holdStatus: row.account_status === 3 || Number(row.disable_reason) === 3 ? 'ĐANG HOLD' : 'Không Hold',
      currency: row.currency || 'USD',
      balance: Number(row.balance || 0) / 100,
      spent: Number(row.amount_spent || 0) / 100,
      spendCap: Number(row.spend_cap || 0) / 100,
      limit: row.adtrust_dsl ?? -1,
      bmId: row.business?.id || '',
      bmName: row.business?.name || 'Cá nhân',
      paymentMethod: row.funding_source_details?.display_string || (row.is_prepay_account ? 'Trả trước' : 'Chưa có thẻ'),
      timezone: row.timezone_name || '',
      createdAt: row.created_time || '',
      progress: 'Đã tải',
    }));
  }

  if (moduleKey === 'bm') {
    const data = await graphRequest('/me/businesses', {
      token,
      graphVersion: gv,
      params: { fields: 'id,name,verification_status,created_time,link,permitted_roles,primary_page{id,name}', limit: 200 },
    });
    return (data.data || []).map((row) => ({
      id: row.id,
      name: row.name || '',
      status: 'LIVE',
      verification: row.verification_status || 'not_verified',
      roles: Array.isArray(row.permitted_roles) ? row.permitted_roles.join(', ') : 'ADMIN',
      primaryPage: row.primary_page?.name || '',
      createdAt: row.created_time || '',
      link: row.link || `https://business.facebook.com/settings/info?business_id=${row.id}`,
      progress: 'Đã tải',
    }));
  }

  if (moduleKey === 'pixel') {
    const bmIds = Array.isArray(options.bmIds) && options.bmIds.length
      ? options.bmIds
      : (await graphRequest('/me/businesses', { token, graphVersion: gv, params: { fields: 'id,name', limit: 50 } })).data || [];
    const results = [];
    for (const bm of bmIds) {
      const bmId = typeof bm === 'string' ? bm : bm.id;
      const bmName = typeof bm === 'string' ? bm : bm.name || bmId;
      try {
        const px = await graphRequest(`/${bmId}/owned_pixels`, {
          token,
          graphVersion: gv,
          params: { fields: 'id,name,creation_time,last_fired_time,owner_business{id,name}', limit: 100 },
        });
        for (const p of px.data || []) {
          results.push({
            id: p.id,
            name: p.name || '',
            assetId: p.id,
            bmId,
            bmName,
            ownerBmId: p.owner_business?.id || bmId,
            ownerBmName: p.owner_business?.name || bmName,
            ownership: 'Sở hữu',
            status: p.last_fired_time ? 'ACTIVE' : 'READY',
            lastFired: p.last_fired_time || '',
            progress: 'Đã tải',
          });
        }
      } catch {
        // Skip BM without pixel read permission
      }
    }
    return results;
  }

  if (moduleKey === 'page') {
    const data = await graphRequest('/me/accounts', {
      token,
      graphVersion: gv,
      params: { fields: 'id,name,category,fan_count,followers_count,is_published,instagram_business_account{id,username}', limit: 200 },
    });
    return (data.data || []).map((p) => ({
      id: p.id,
      name: p.name || '',
      category: p.category || '',
      fans: p.fan_count || 0,
      followers: p.followers_count || 0,
      status: p.is_published === false ? 'UNPUBLISHED' : 'LIVE',
      igConnected: p.instagram_business_account?.username || '',
      progress: 'Đã tải',
    }));
  }

  if (moduleKey === 'group') {
    const data = await graphRequest('/me/groups', {
      token,
      graphVersion: gv,
      params: { fields: 'id,name,privacy,member_count,administrator', limit: 200 },
    });
    return (data.data || []).map((g) => ({
      id: g.id,
      name: g.name || '',
      privacy: g.privacy || 'CLOSED',
      members: g.member_count || 0,
      role: g.administrator ? 'ADMIN' : 'MEMBER',
      status: 'JOINED',
      progress: 'Đã tải',
    }));
  }

  if (moduleKey === 'camp') {
    const actIds = Array.isArray(options.accountIds) && options.accountIds.length
      ? options.accountIds
      : ((await graphRequest('/me/adaccounts', { token, graphVersion: gv, params: { fields: 'id', limit: 15 } })).data || []).map((a) => a.id);
    const list = [];
    for (const act of actIds.slice(0, 20)) {
      const cleanAct = String(act).startsWith('act_') ? act : `act_${act}`;
      try {
        const res = await graphRequest(`/${cleanAct}/campaigns`, {
          token,
          graphVersion: gv,
          params: {
            fields: 'id,name,status,effective_status,objective,daily_budget,lifetime_budget,insights{spend,impressions,clicks,ctr}',
            limit: 100,
          },
        });
        for (const c of res.data || []) {
          const ins = c.insights?.data?.[0] || {};
          list.push({
            id: c.id,
            accountId: cleanAct.replace(/^act_/, ''),
            name: c.name || '',
            status: c.effective_status || c.status || 'UNKNOWN',
            objective: c.objective || '',
            budget: Number(c.daily_budget || c.lifetime_budget || 0) / 100,
            spend: Number(ins.spend || 0),
            impressions: Number(ins.impressions || 0),
            clicks: Number(ins.clicks || 0),
            ctr: Number(ins.ctr || 0),
            progress: 'Đã tải',
          });
        }
      } catch {
        // Continue next account
      }
    }
    return list;
  }

  return [];
}

export async function executeUtilityAction(utilityId, target = {}, config = {}, ctx = {}) {
  const handler = UTILITY_HANDLER_MAP[utilityId];
  if (typeof handler !== 'function') {
    throw new Error(`Không tìm thấy handler cho tiện ích: ${utilityId}`);
  }
  return handler(target, config, { ...ctx, graphVersion: ctx.graphVersion || GRAPH_VERSION });
}

export async function runStandaloneAppAction(appSlug, payload = {}, ctx = {}) {
  const handler = STANDALONE_APP_HANDLER_MAP[appSlug];
  if (typeof handler !== 'function') {
    throw new Error(`Không tìm thấy handler cho ứng dụng: ${appSlug}`);
  }
  return handler(payload, { ...ctx, graphVersion: ctx.graphVersion || GRAPH_VERSION });
}
