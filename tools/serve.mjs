// Petit serveur local de développement et de test (node tools/serve.mjs [dossier] [port]).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
const root = process.argv[2] || 'docs'; const port = Number(process.argv[3] || 8765);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };
createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const file = join(root, normalize(p).replace(/^(\.\.[/\\])+/, ''));
  try { await stat(file); res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); res.end(await readFile(file)); }
  catch { res.writeHead(404); res.end('Introuvable'); }
}).listen(port, '127.0.0.1', () => console.log(`Serveur : http://localhost:${port}/ (dossier ${root})`));
