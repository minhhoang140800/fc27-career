// Local preview of the phone web app with the sample data (no GitHub Pages needed):
//   node tools/preview.mjs [port]   ->  http://localhost:8790/  (main page)  and  /career.html  (Play Career)
// Serves mobile/ and maps /data/* to test-data/ (career-state.json, career-data.json, career-saves.json).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.argv[2] || 8790);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const base = path.join(root,p.startsWith('/data/')?'test-data':'mobile');
  let file = path.resolve(base, '.' + (p.startsWith('/data/') ? '/' + p.slice(6) : p));
  if (!file.startsWith(base + path.sep)) { res.writeHead(403); res.end('forbidden'); return; }
  if (/icon-(192|512)\.png$/.test(p)) file = path.join(root, 'src', 'assets', 'icon-mobile.png');
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`Career Deck preview: http://localhost:${server.address().port}/  and  http://localhost:${server.address().port}/career.html`));
