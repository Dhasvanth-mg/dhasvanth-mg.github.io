// Minimal static server for local preview: node scripts/serve.mjs [dir] [port]
// Mirrors GitHub Pages behaviour: /foo/ -> /foo/index.html, 404.html for misses.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? 'dist');
const port = Number(process.argv[3] ?? 4173);
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.wav': 'audio/wav', '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.lrc': 'text/plain; charset=utf-8',
};

async function resolveFile(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  let p = path.join(dir, clean);
  if (!p.startsWith(dir)) return null;
  try {
    const s = await stat(p);
    if (s.isDirectory()) {
      if (!clean.endsWith('/')) return { redirect: clean + '/' };
      p = path.join(p, 'index.html');
      await stat(p);
    }
    return { file: p };
  } catch { return null; }
}

http.createServer(async (req, res) => {
  const r = await resolveFile(req.url);
  if (r?.redirect) { res.writeHead(301, { Location: r.redirect }); return res.end(); }
  if (r?.file) {
    res.writeHead(200, { 'Content-Type': types[path.extname(r.file)] ?? 'application/octet-stream' });
    return res.end(await readFile(r.file));
  }
  try {
    const nf = await readFile(path.join(dir, '404.html'));
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(nf);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(port, () => console.log(`Serving ${dir} at http://localhost:${port}/`));
