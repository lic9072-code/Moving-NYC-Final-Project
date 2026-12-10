// Local preview server: `npm start`, then open http://127.0.0.1:3000 (researcher page at /research).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve('public');
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.json': 'application/json' };
const port = Number(process.env.PORT || 3000);
http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname.startsWith('/api/')) { const { default: handler } = await import('./api/study.mjs'); await handler(req, res); return; }
    const file = pathname === '/' || pathname === '/sandbox' || pathname === '/connect' ? '/index.html' : pathname === '/research' ? '/research.html' : pathname;
    const filename = path.resolve(root, '.' + file);
    if (!filename.startsWith(root + path.sep)) throw Error('Invalid path');
    const data = await readFile(filename);
    res.writeHead(200, { 'Content-Type': types[path.extname(filename)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`Ready at http://127.0.0.1:${port}`));
