'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * Resolves a request pathname safely inside the bundled dist/ directory.
 * Returns null if the path attempts directory traversal.
 */
function resolveSafeDistFile(distDir, requestPathname) {
  const safeRoot = path.resolve(distDir);
  let decodedPath = '/';
  try {
    decodedPath = decodeURIComponent(String(requestPathname || '/'));
  } catch {
    return null;
  }

  const normalizedRel = decodedPath.replace(/^\/+/, '');
  const candidate = path.resolve(safeRoot, normalizedRel || 'index.html');

  if (candidate !== safeRoot && !candidate.startsWith(safeRoot + path.sep)) {
    return null;
  }

  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }

  // SPA fallback: return index.html for client-side routes without a file extension
  const ext = path.extname(normalizedRel);
  if (!ext) {
    const indexPath = path.join(safeRoot, 'index.html');
    if (fs.existsSync(indexPath)) {
      return indexPath;
    }
  }

  return null;
}

/**
 * Starts a loopback-only (127.0.0.1) HTTP server serving the Vite dist/ bundle
 * so Firebase Auth (signInWithPopup on localhost), Firestore IndexedDB cache,
 * and root-relative assets (/src/assets/...) work reliably inside Electron.
 */
function startLocalDistServer(distDir, preferredPort = 0) {
  const safeDistDir = path.resolve(distDir);

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }

      let pathname = '/';
      try {
        const parsed = new URL(req.url || '/', 'http://localhost');
        pathname = parsed.pathname;
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }

      const filePath = resolveSafeDistFile(safeDistDir, pathname);
      if (!filePath) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      });

      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      const stream = fs.createReadStream(filePath);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        res.end('Internal Server Error');
      });
      stream.pipe(res);
    });

    server.on('error', reject);
    server.listen(preferredPort, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Failed to bind local desktop ERP server port.'));
        return;
      }
      resolve({
        server,
        port: address.port,
        url: `http://localhost:${address.port}`,
      });
    });
  });
}

module.exports = {
  MIME_TYPES,
  resolveSafeDistFile,
  startLocalDistServer,
};
