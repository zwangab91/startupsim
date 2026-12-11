#!/usr/bin/env node
// DEFAULT ALIVE — tiny static file server for the browser client. Zero dependencies.
//   node server.js [port]        → http://localhost:5173/web/
// Serves the repo root so web/app.js can import ../src/*.js as ES modules.
// Binds to localhost; set HOST=0.0.0.0 to reach it from a phone on your network.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.argv[2] || process.env.PORT || '5173', 10);
const HOST = process.env.HOST || '127.0.0.1';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};
// Only the client, the engine it imports, and the built bundle are public.
const PUBLIC = ['web', 'src', 'dist'];

function send(res, code, body, headers = {}) {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(body);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    return send(res, 400, 'Bad request');
  }
  if (pathname === '/' || pathname === '/index.html') return send(res, 302, '', { Location: '/web/' });
  const parts = pathname.split('/').filter(Boolean);
  if (pathname.includes('\0') || parts.some((p) => p === '..' || p.startsWith('.')) || !PUBLIC.includes(parts[0])) return send(res, 404, 'Not found');
  let file = path.join(ROOT, ...parts);
  if (!file.startsWith(ROOT + path.sep)) return send(res, 404, 'Not found');
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) {
      if (!pathname.endsWith('/')) return send(res, 302, '', { Location: pathname + '/' });
      file = path.join(file, 'index.html');
    }
    const type = TYPES[path.extname(file).toLowerCase()];
    if (!type) return send(res, 404, 'Not found');
    fs.readFile(file, (err2, buf) => {
      if (err2) return send(res, 404, 'Not found');
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : buf);
    });
  });
});

server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Try: node server.js ${PORT + 1}` : err.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log(`DEFAULT ALIVE is running at http://${HOST === '0.0.0.0' || HOST === '127.0.0.1' ? 'localhost' : HOST}:${PORT}/web/`);
  console.log('Ctrl+C to stop.');
});
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    if (server.closeAllConnections) server.closeAllConnections();
  });
}
