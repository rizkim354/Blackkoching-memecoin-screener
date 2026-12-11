// Halaman web: menyajikan web/index.html dan folder data/ dari repo.
// Halaman membaca data/latest.json, data/signals.json, data/recap.md.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, ROOT } from './store.js';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

export function startServer({ port = 3000, dataDir = DATA_DIR } = {}) {
  const webDir = path.join(ROOT, 'web');
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400).end('bad request');
      return;
    }

    let filePath;
    if (pathname === '/' || pathname === '/index.html') {
      filePath = path.join(webDir, 'index.html');
    } else if (pathname.startsWith('/data/')) {
      filePath = path.join(dataDir, pathname.slice('/data/'.length));
    } else {
      filePath = path.join(webDir, pathname.replace(/^\/+/, ''));
    }

    const resolved = path.resolve(filePath);
    const allowed =
      resolved.startsWith(path.resolve(webDir) + path.sep) ||
      resolved === path.join(webDir, 'index.html') ||
      resolved.startsWith(path.resolve(dataDir) + path.sep);

    if (!allowed) {
      res.writeHead(403).end('forbidden');
      return;
    }

    fs.readFile(resolved, (err, body) => {
      if (err) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        if (pathname.endsWith('.json')) {
          res.end(JSON.stringify({ error: 'belum ada data. jalankan: npm run scan' }));
        } else {
          res.end('belum ada data. jalankan: npm run scan');
        }
        return;
      }
      res.writeHead(200, {
        'content-type': MIME[path.extname(resolved)] || 'application/octet-stream',
        'cache-control': 'no-store',
      });
      res.end(body);
    });
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(`halaman screener: http://localhost:${port}`);
    console.log(`data: ${dataDir}`);
  });
  return server;
}
