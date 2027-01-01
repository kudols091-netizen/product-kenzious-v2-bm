/**
 * Kenzious V2 — Local Authenticated Proxy Forwarder (HTTP + SOCKS5 upstream, Node.js stdlib only)
 * Exposes an unauthenticated local HTTP/CONNECT proxy on 127.0.0.1:<localPort>
 * forwarding cleanly to an authenticated HTTP or SOCKS5 upstream proxy (remote DNS, zero auth popups).
 *
 * Usage:
 *   KZ_UPSTREAM_TYPE=socks5 KZ_UPSTREAM_PROXY="host:port:user:pass" KZ_LOCAL_PORT=19224 node proxy-forwarder.mjs
 */
import http from 'node:http';
import net from 'node:net';

const rawUpstream = (process.env.KZ_UPSTREAM_PROXY || '').trim();
let upstreamType = (process.env.KZ_UPSTREAM_TYPE || 'socks5').toLowerCase(); // 'socks5' | 'http'
const localPort = Number(process.env.KZ_LOCAL_PORT || 19224);

function parseProxy(str) {
  const clean = str.replace(/^(https?|socks5h?):\/\//i, '');
  if (clean.includes('@')) {
    const [auth, hp] = clean.split('@');
    const [user, pass] = auth.split(':');
    const [host, port] = hp.split(':');
    return { host, port: Number(port), user: user || '', pass: pass || '' };
  }
  const parts = clean.split(':');
  return {
    host: parts[0] || '',
    port: Number(parts[1] || 8080),
    user: parts[2] || '',
    pass: parts.slice(3).join(':') || '',
  };
}

let upstream = parseProxy(rawUpstream);
if (!upstream.host || !upstream.port) {
  console.error('[ProxyForwarder] Missing or invalid KZ_UPSTREAM_PROXY');
  process.exit(1);
}

let basicAuth = upstream.user
  ? 'Basic ' + Buffer.from(`${upstream.user}:${upstream.pass}`, 'utf8').toString('base64')
  : '';

// Hot-swap upstream proxy via parent stdin JSON line (zero EADDRINUSE, zero Chrome restart!)
if (process.stdin && !process.stdin.isTTY) {
  let stdinBuf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    stdinBuf += chunk;
    let nl;
    while ((nl = stdinBuf.indexOf('\n')) !== -1) {
      const line = stdinBuf.slice(0, nl).trim();
      stdinBuf = stdinBuf.slice(nl + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg && msg.proxy) {
          const next = parseProxy(String(msg.proxy));
          if (next.host && next.port) {
            upstream = next;
            if (msg.type) upstreamType = String(msg.type).toLowerCase() === 'http' ? 'http' : 'socks5';
            basicAuth = upstream.user
              ? 'Basic ' + Buffer.from(`${upstream.user}:${upstream.pass}`, 'utf8').toString('base64')
              : '';
            console.log(`[ProxyForwarder] Hot-swapped 127.0.0.1:${localPort} -> ${upstreamType}://${upstream.host}:${upstream.port}`);
          }
        }
      } catch {
        // ignore malformed control line
      }
    }
  });
}

/**
 * Establishes a tunnelled TCP socket to (targetHost, targetPort) via upstream SOCKS5 proxy
 * using RFC 1928 + RFC 1929 (username/password auth) + remote DNS (ATYP=0x03).
 */
function connectViaSocks5(targetHost, targetPort) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(upstream.port, upstream.host);
    let stage = 'greeting';
    let buf = Buffer.alloc(0);

    const fail = (err) => {
      sock.destroy();
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    sock.setTimeout(15000, () => fail(new Error('SOCKS5 upstream timeout')));
    sock.on('error', fail);

    sock.on('connect', () => {
      const methods = upstream.user ? [0x05, 0x02, 0x00, 0x02] : [0x05, 0x01, 0x00];
      sock.write(Buffer.from(methods));
    });

    const sendConnectRequest = () => {
      stage = 'connect';
      const hostBuf = Buffer.from(targetHost, 'utf8');
      const req = Buffer.alloc(4 + 1 + hostBuf.length + 2);
      req[0] = 0x05; // VER
      req[1] = 0x01; // CMD = CONNECT
      req[2] = 0x00; // RSV
      req[3] = 0x03; // ATYP = DOMAINNAME (remote DNS)
      req[4] = hostBuf.length;
      hostBuf.copy(req, 5);
      req.writeUInt16BE(targetPort, 5 + hostBuf.length);
      sock.write(req);
    };

    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk]);

      if (stage === 'greeting') {
        if (buf.length < 2) return;
        const ver = buf[0];
        const method = buf[1];
        buf = buf.subarray(2);
        if (ver !== 0x05 || method === 0xff) {
          return fail(new Error(`SOCKS5 greeting rejected (ver=${ver}, method=${method})`));
        }
        if (method === 0x02) {
          stage = 'auth';
          const uBuf = Buffer.from(upstream.user, 'utf8');
          const pBuf = Buffer.from(upstream.pass, 'utf8');
          const authReq = Buffer.alloc(3 + uBuf.length + pBuf.length);
          authReq[0] = 0x01;
          authReq[1] = uBuf.length;
          uBuf.copy(authReq, 2);
          authReq[2 + uBuf.length] = pBuf.length;
          pBuf.copy(authReq, 3 + uBuf.length);
          sock.write(authReq);
        } else {
          sendConnectRequest();
        }
        return;
      }

      if (stage === 'auth') {
        if (buf.length < 2) return;
        const status = buf[1];
        buf = buf.subarray(2);
        if (status !== 0x00) {
          return fail(new Error(`SOCKS5 auth failed (status=${status})`));
        }
        sendConnectRequest();
        return;
      }

      if (stage === 'connect') {
        if (buf.length < 4) return;
        const rep = buf[1];
        const atyp = buf[3];
        let headerLen = 4;
        if (atyp === 0x01) headerLen += 4 + 2;
        else if (atyp === 0x04) headerLen += 16 + 2;
        else if (atyp === 0x03) {
          if (buf.length < 5) return;
          headerLen += 1 + buf[4] + 2;
        } else {
          return fail(new Error(`Unknown SOCKS5 ATYP=${atyp}`));
        }
        if (buf.length < headerLen) return;
        if (rep !== 0x00) {
          return fail(new Error(`SOCKS5 connect failed (rep=${rep})`));
        }
        const leftover = buf.subarray(headerLen);
        sock.setTimeout(0);
        sock.removeListener('data', onData);
        sock.removeListener('error', fail);
        resolve({ sock, leftover });
      }
    };

    sock.on('data', onData);
  });
}

function connectViaHttpProxy(targetHost, targetPort) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(upstream.port, upstream.host, () => {
      const target = `${targetHost}:${targetPort}`;
      const lines = [
        `CONNECT ${target} HTTP/1.1`,
        `Host: ${target}`,
        'Proxy-Connection: Keep-Alive',
      ];
      if (basicAuth) lines.push(`Proxy-Authorization: ${basicAuth}`);
      sock.write(lines.join('\r\n') + '\r\n\r\n');
    });
    let buf = Buffer.alloc(0);
    const fail = (err) => { sock.destroy(); reject(err instanceof Error ? err : new Error(String(err))); };
    sock.setTimeout(15000, () => fail(new Error('HTTP proxy upstream timeout')));
    sock.on('error', fail);
    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const idx = buf.indexOf('\r\n\r\n');
      if (idx === -1) return;
      const head = buf.subarray(0, idx).toString('utf8');
      const leftover = buf.subarray(idx + 4);
      sock.setTimeout(0);
      sock.removeListener('data', onData);
      sock.removeListener('error', fail);
      if (/^HTTP\/1\.[01]\s+200\b/i.test(head)) {
        resolve({ sock, leftover });
      } else {
        fail(new Error(`HTTP proxy CONNECT rejected: ${head.split('\r\n')[0]}`));
      }
    };
    sock.on('data', onData);
  });
}

function openUpstreamTunnel(host, port) {
  return upstreamType === 'http' ? connectViaHttpProxy(host, port) : connectViaSocks5(host, port);
}

const server = http.createServer(async (clientReq, clientRes) => {
  try {
    const parsed = new URL(clientReq.url);
    const targetHost = parsed.hostname;
    const targetPort = Number(parsed.port || 80);

    if (upstreamType === 'http') {
      const headers = { ...clientReq.headers };
      if (basicAuth) headers['proxy-authorization'] = basicAuth;
      const proxyReq = http.request(
        { host: upstream.host, port: upstream.port, method: clientReq.method, path: clientReq.url, headers },
        (proxyRes) => {
          clientRes.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
          proxyRes.pipe(clientRes);
        }
      );
      proxyReq.on('error', (err) => {
        if (!clientRes.headersSent) clientRes.writeHead(502);
        clientRes.end(err.message);
      });
      clientReq.pipe(proxyReq);
      return;
    }

    const { sock, leftover } = await openUpstreamTunnel(targetHost, targetPort);
    const reqPath = `${parsed.pathname}${parsed.search}`;
    const hdrLines = [`${clientReq.method} ${reqPath} HTTP/1.1`, `Host: ${parsed.host}`];
    for (const [k, v] of Object.entries(clientReq.headers)) {
      if (/^proxy-/i.test(k) || k.toLowerCase() === 'host') continue;
      if (Array.isArray(v)) v.forEach((x) => hdrLines.push(`${k}: ${x}`));
      else if (v !== undefined) hdrLines.push(`${k}: ${v}`);
    }
    sock.write(hdrLines.join('\r\n') + '\r\n\r\n');
    if (leftover.length > 0) clientReq.socket.write(leftover);
    clientReq.pipe(sock);
    sock.pipe(clientReq.socket);
    sock.on('error', () => clientRes.destroy());
  } catch (err) {
    if (!clientRes.headersSent) clientRes.writeHead(502, { 'Content-Type': 'text/plain' });
    clientRes.end(`Proxy error: ${err instanceof Error ? err.message : String(err)}`);
  }
});

server.on('connect', async (req, clientSocket, head) => {
  const [host, portStr] = String(req.url || '').split(':');
  const port = Number(portStr || 443);
  try {
    const { sock, leftover } = await openUpstreamTunnel(host, port);
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head && head.length > 0) sock.write(head);
    if (leftover && leftover.length > 0) clientSocket.write(leftover);
    sock.pipe(clientSocket);
    clientSocket.pipe(sock);
    sock.on('error', () => clientSocket.destroy());
    clientSocket.on('error', () => sock.destroy());
    sock.on('close', () => clientSocket.destroy());
    clientSocket.on('close', () => sock.destroy());
  } catch {
    try { clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n'); } catch {}
    clientSocket.destroy();
  }
});

server.on('error', (err) => {
  console.error(`[ProxyForwarder] Server error on 127.0.0.1:${localPort}: ${err.message}`);
  process.exit(1);
});

server.listen(localPort, '127.0.0.1', () => {
  console.log(`[ProxyForwarder] 127.0.0.1:${localPort} -> ${upstreamType}://${upstream.host}:${upstream.port} (auth=${Boolean(upstream.user)})`);
});
