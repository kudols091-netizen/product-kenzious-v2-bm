import type { ExtensionSessionState, GridModuleKey } from '../types';

const CHANNEL_REQ = 'KZ_V2_BRIDGE_REQ';
const CHANNEL_RES = 'KZ_V2_BRIDGE_RES';
const CHANNEL_READY = 'KZ_V2_BRIDGE_READY';

interface PendingCall {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const pending = new Map<string, PendingCall>();
let listenerInitialized = false;
let onReadyCallback: ((info: { version: string }) => void) | null = null;

function ensureListener() {
  if (listenerInitialized || typeof window === 'undefined') return;
  listenerInitialized = true;
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === CHANNEL_READY && msg.payload) {
      onReadyCallback?.({ version: String(msg.payload.version || '2.0.0') });
      return;
    }

    if (msg.type === CHANNEL_RES && msg.requestId) {
      const entry = pending.get(msg.requestId);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(msg.requestId);
      if (msg.ok) {
        entry.resolve(msg.data);
      } else {
        entry.reject(new Error(String(msg.error || 'Extension Bridge returned error')));
      }
    }
  });
}

export function subscribeBridgeReady(cb: (info: { version: string }) => void) {
  ensureListener();
  onReadyCallback = cb;
}

export function callExtensionBridge<T = unknown>(
  method: string,
  params: Record<string, unknown> = {},
  timeoutMs = 30000
): Promise<T> {
  ensureListener();
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Bridge chỉ hoạt động trong môi trường trình duyệt.'));
  }

  const requestId = `kz_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error(`Hết thời gian phản hồi từ Kenzious V2 Bridge (${method}). Hãy kiểm tra Extension đã cài và bật chưa.`));
    }, timeoutMs);

    pending.set(requestId, {
      resolve: (v) => resolve(v as T),
      reject,
      timer,
    });

    window.postMessage(
      {
        type: CHANNEL_REQ,
        requestId,
        method,
        params,
      },
      window.location.origin
    );
  });
}

export async function probeExtensionSession(forceRefresh = false): Promise<ExtensionSessionState> {
  try {
    const ping = await callExtensionBridge<{ pong: boolean; version: string }>('PING', {}, 1500);
    if (!ping?.pong) throw new Error('No pong');
    const sess = await callExtensionBridge<{
      facebook: { connected: boolean; uid: string; name: string; hasToken: boolean };
      instagram: { connected: boolean; ds_user_id: string };
      version: string;
    }>('GET_SESSION', { forceRefresh }, 12000);

    return {
      extensionInstalled: true,
      extensionVersion: sess.version || ping.version || '2.0.0',
      fbConnected: Boolean(sess.facebook?.connected),
      fbUid: sess.facebook?.uid || '',
      fbName: sess.facebook?.name || '',
      fbHasToken: Boolean(sess.facebook?.hasToken),
      igConnected: Boolean(sess.instagram?.connected),
      igUid: sess.instagram?.ds_user_id || '',
    };
  } catch {
    return {
      extensionInstalled: false,
      extensionVersion: '',
      fbConnected: false,
      fbUid: '',
      fbName: '',
      fbHasToken: false,
      igConnected: false,
      igUid: '',
    };
  }
}

export async function bridgeLoadModuleData(module: GridModuleKey, options: Record<string, unknown> = {}) {
  return callExtensionBridge<Record<string, unknown>[]>('LOAD_MODULE_DATA', { module, options }, 45000);
}

export async function bridgeExecUtility(
  utilityId: string,
  target: Record<string, unknown>,
  config: Record<string, unknown>,
  timeoutSec = 60
) {
  return callExtensionBridge<{ status: string; message: string; [k: string]: unknown }>(
    'EXEC_UTILITY',
    { utilityId, target, config },
    Math.max(5000, timeoutSec * 1000)
  );
}

export async function bridgeOpenTab(url: string) {
  try {
    await callExtensionBridge('OPEN_TAB', { url }, 3000);
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export async function bridgeLoginByCookie(
  cookie: string,
  platform: 'instagram' | 'facebook' = 'instagram',
  openTab = true
) {
  return callExtensionBridge<{ platform: string; setCount: number; uid: string; tabId: number | null }>(
    'INJECT_COOKIE',
    { cookie, platform, openTab },
    8000
  );
}
