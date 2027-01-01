export interface ApiUserProfile {
  id: number;
  username: string;
  display_name: string;
  role: 'owner' | 'customer';
  status?: string;
  expires_at?: string | null;
  max_sessions?: number;
  mail_mode?: 'cloud' | 'mail_tm';
  mail_domain?: string;
  mail_prefix?: string;
}

export interface ApiAuthMeResponse {
  ok: boolean;
  authenticated: boolean;
  has_owner: boolean;
  user?: ApiUserProfile;
  csrf_token?: string;
}

export interface AdminUserItem {
  id: number;
  username: string;
  display_name: string;
  role: 'owner' | 'customer';
  status: 'active' | 'disabled';
  is_expired: boolean;
  expires_at: string | null;
  max_sessions: number;
  mail_mode: 'cloud' | 'mail_tm';
  mail_domain: string;
  effective_mail_domain: string;
  mail_prefix: string;
  notes: string;
  last_login_at: string | null;
  created_at: string;
  vault_total: number;
  vault_bm3: number;
  active_sessions: number;
}

const API_BASE = '/api/v1';

async function apiFetch<T>(
  path: string,
  options: { method?: string; body?: unknown; csrfToken?: string } = {}
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.csrfToken) {
    headers['X-KZ-CSRF'] = options.csrfToken;
  }
  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method || 'GET',
    credentials: 'include',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = await res.json().catch(() => ({ ok: false, error: { message: `HTTP ${res.status}` } }));
  if (!res.ok || !json.ok) {
    throw new Error(json?.error?.message || `API lỗi HTTP ${res.status}`);
  }
  return json as T;
}

export const kzApi = {
  health: () => apiFetch<{ ok: boolean; service: string; has_owner: boolean; driver: string }>('/health'),
  me: () => apiFetch<ApiAuthMeResponse>('/auth/me'),
  setupOwner: (username: string, password: string, displayName: string) =>
    apiFetch<{ ok: boolean; user: ApiUserProfile; csrf_token: string }>(
      '/auth/setup',
      { method: 'POST', body: { username, password, display_name: displayName } }
    ),
  login: (username: string, password: string) =>
    apiFetch<{ ok: boolean; user: ApiUserProfile; csrf_token: string }>(
      '/auth/login',
      { method: 'POST', body: { username, password } }
    ),
  logout: () => apiFetch<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  putSyncBucket: (bucket: string, data: unknown, csrfToken: string) =>
    apiFetch<{ ok: boolean; revision: number }>(`/sync/${encodeURIComponent(bucket)}`, {
      method: 'PUT',
      body: { data },
      csrfToken,
    }),
  getSyncBucket: <T = unknown>(bucket: string) =>
    apiFetch<{ ok: boolean; data: T | null; revision: number }>(`/sync/${encodeURIComponent(bucket)}`),
  resolveUid: (input: string, csrfToken: string) =>
    apiFetch<{ ok: boolean; uid: string | null; needs_extension_lookup: boolean }>('/tools/resolve-uid', {
      method: 'POST',
      body: { input },
      csrfToken,
    }),
  createTempEmail: (csrfToken: string) =>
    apiFetch<{ ok: boolean; address: string; token: string; provider: string }>('/tools/temp-email', {
      method: 'POST',
      body: {},
      csrfToken,
    }),
  readTempMessages: (token: string, csrfToken: string) =>
    apiFetch<{
      ok: boolean;
      messages: { id: string; from: string; subject: string; intro: string; otp: string | null; created_at: string }[];
    }>('/tools/temp-email/messages', {
      method: 'POST',
      body: { token },
      csrfToken,
    }),
  readTempmailPlus: (email: string, csrfToken: string, epin = '') =>
    apiFetch<{
      ok: boolean;
      email: string;
      count: number;
      messages: {
        id: string;
        from: string;
        subject: string;
        otp_code: string | null;
        invite_url: string | null;
        text_preview: string;
        received_at: string;
      }[];
    }>('/tools/tempmail-plus', {
      method: 'POST',
      body: { email, epin, limit: 12 },
      csrfToken,
    }),
  generateCloudEmail: (prefix: string, csrfToken: string) =>
    apiFetch<{ ok: boolean; address: string; domain: string; provider: string }>('/tools/mail-generate', {
      method: 'POST',
      body: { prefix },
      csrfToken,
    }),
  readCloudInbox: (address = '', limit = 30) =>
    apiFetch<{
      ok: boolean;
      domain: string;
      address: string;
      messages: {
        id: number;
        to_address: string;
        from_address: string;
        subject: string;
        otp_code: string | null;
        invite_url: string | null;
        text_preview: string;
        received_at: string;
      }[];
    }>(`/tools/mail-inbox?address=${encodeURIComponent(address)}&limit=${limit}`),
  listBmVault: (status = '', limitFilter = '', limit = 200) =>
    apiFetch<{
      ok: boolean;
      items: {
        id: number;
        bm_id: string;
        bm_name: string;
        creation_limit: string;
        ad_account_id: string;
        source_type: string;
        source_label: string;
        invite_email: string;
        invite_url: string;
        status: 'pending' | 'claimed' | 'expired';
        claimed_by_via: string;
        notes: string;
        created_at: string;
        updated_at: string;
      }[];
      stats: { total: number; pending: number; claimed: number; bm3_pending: number };
    }>(`/tools/bm-vault?status=${encodeURIComponent(status)}&limit_filter=${encodeURIComponent(limitFilter)}&limit=${limit}`),
  updateBmVaultStatus: (
    id: number,
    payload: { status?: 'pending' | 'claimed' | 'expired'; claimed_by_via?: string; notes?: string; action?: 'update' | 'delete' },
    csrfToken: string
  ) =>
    apiFetch<{ ok: boolean; item: { id: number; status?: string; deleted?: boolean } }>('/tools/bm-vault/status', {
      method: 'POST',
      body: { id, ...payload },
      csrfToken,
    }),
  getRunnerPairConfig: () =>
    apiFetch<{
      ok: boolean;
      apiBase: string;
      runnerApiKey: string;
      mailMode: 'cloud' | 'mail_tm';
      mailDomain: string;
      mailPrefix: string;
      username: string;
      role: 'owner' | 'customer';
      expiresAt: string | null;
    }>('/tools/runner-config'),
  listAdminUsers: () =>
    apiFetch<{
      ok: boolean;
      users: AdminUserItem[];
      settings: { owner_mail_domain: string; customer_mail_domain: string };
    }>('/admin/users'),
  createAdminUser: (
    payload: {
      username: string;
      password: string;
      display_name?: string;
      days?: number;
      max_sessions?: number;
      mail_mode?: 'cloud' | 'mail_tm';
      mail_domain?: string;
      notes?: string;
    },
    csrfToken: string
  ) =>
    apiFetch<{ ok: boolean; user: AdminUserItem }>('/admin/users', {
      method: 'POST',
      body: payload,
      csrfToken,
    }),
  updateAdminUser: (
    payload: {
      id: number;
      action?: 'update' | 'rotate_key' | 'delete';
      display_name?: string;
      status?: 'active' | 'disabled';
      add_days?: number;
      expires_at?: string;
      max_sessions?: number;
      mail_mode?: 'cloud' | 'mail_tm';
      mail_domain?: string;
      notes?: string;
      new_password?: string;
    },
    csrfToken: string
  ) =>
    apiFetch<{ ok: boolean; id?: number; updated?: boolean; rotated?: boolean; deleted?: number }>('/admin/users/update', {
      method: 'POST',
      body: payload,
      csrfToken,
    }),
  saveAdminSettings: (customerMailDomain: string, csrfToken: string) =>
    apiFetch<{ ok: boolean; customer_mail_domain: string }>('/admin/settings', {
      method: 'POST',
      body: { customer_mail_domain: customerMailDomain },
      csrfToken,
    }),
  resolveVideoInfo: (url: string, csrfToken: string) =>
    apiFetch<{ ok: boolean; title: string; direct_url: string | null; found: boolean }>('/tools/video-info', {
      method: 'POST',
      body: { url },
      csrfToken,
    }),
};
