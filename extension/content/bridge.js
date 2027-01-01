/**
 * Kenzious V2 Bridge — Content Script
 * Connects v2.kenzious.com / localhost WebApp <-> Chrome MV3 Service Worker via postMessage.
 */
(() => {
  const CHANNEL_REQ = 'KZ_V2_BRIDGE_REQ';
  const CHANNEL_RES = 'KZ_V2_BRIDGE_RES';
  const CHANNEL_READY = 'KZ_V2_BRIDGE_READY';

  function announceReady() {
    window.postMessage(
      {
        type: CHANNEL_READY,
        payload: {
          name: 'Kenzious V2 Bridge',
          version: '2.0.0',
          extensionId: chrome.runtime?.id || '',
        },
      },
      window.location.origin
    );
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.type !== CHANNEL_REQ || !msg.requestId) return;

    if (msg.method === 'PING') {
      window.postMessage(
        {
          type: CHANNEL_RES,
          requestId: msg.requestId,
          ok: true,
          data: {
            pong: true,
            version: '2.0.0',
            extensionId: chrome.runtime?.id || '',
          },
        },
        window.location.origin
      );
      return;
    }

    try {
      chrome.runtime.sendMessage(
        {
          method: msg.method,
          params: msg.params || {},
        },
        (response) => {
          const lastErr = chrome.runtime.lastError;
          if (lastErr) {
            window.postMessage(
              {
                type: CHANNEL_RES,
                requestId: msg.requestId,
                ok: false,
                error: lastErr.message || 'Extension runtime error',
              },
              window.location.origin
            );
            return;
          }
          window.postMessage(
            {
              type: CHANNEL_RES,
              requestId: msg.requestId,
              ok: Boolean(response?.ok),
              data: response?.data,
              error: response?.error,
            },
            window.location.origin
          );
        }
      );
    } catch (err) {
      window.postMessage(
        {
          type: CHANNEL_RES,
          requestId: msg.requestId,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        },
        window.location.origin
      );
    }
  });

  announceReady();
  document.addEventListener('DOMContentLoaded', announceReady);
})();
