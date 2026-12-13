// Génère docs/ : copie de app/ avec un sw.js contenant la liste exacte des fichiers et une empreinte de version.
import { readdirSync, statSync, readFileSync, writeFileSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';
const root = new URL('..', import.meta.url).pathname;
const src = join(root, 'app'), dist = join(root, 'docs');
rmSync(dist, { recursive: true, force: true }); cpSync(src, dist, { recursive: true });
const files = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else files.push(p); } })(dist);
const assets = files.map(p => './' + relative(dist, p).split('\\').join('/')).filter(p => p !== './sw.js' && !p.endsWith('.txt')).sort();
const h = createHash('sha256'); for (const a of assets) h.update(a).update(readFileSync(join(dist, a)));
const build = h.digest('hex').slice(0, 12);
const sw = readFileSync(join(dist, 'sw.js'), 'utf8').replace('__BUILD__', build).replace('__ASSETS__', JSON.stringify(['./'].concat(assets), null, 1));
writeFileSync(join(dist, 'sw.js'), sw);
console.log(`docs/ généré : ${assets.length} fichiers, empreinte ${build}`);
