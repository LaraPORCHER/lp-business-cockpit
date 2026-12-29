// Génère une version d'essai (données fictives uniquement) à partir de docs/, dans le dossier donné.
// Base de données distincte, pas de service worker, démonstration chargée d'office, bannière « Version d'essai ».
// Usage : node tools/build-sw.mjs && node tools/build-essai.mjs /chemin/sortie
import { cpSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const root = new URL('..', import.meta.url).pathname;
const out = process.argv[2];
if (!out) { console.error('Dossier de sortie manquant'); process.exit(1); }
rmSync(out, { recursive: true, force: true });
cpSync(join(root, 'docs'), out, { recursive: true });
rmSync(join(out, 'sw.js'), { force: true });

function patch(file, pairs) {
  const p = join(out, file); let s = readFileSync(p, 'utf8');
  for (const [a, b] of pairs) { if (!(a instanceof RegExp ? a.test(s) : s.includes(a))) throw new Error(`Motif introuvable dans ${file} : ${a}`); s = s.replace(a, b); }
  writeFileSync(p, s);
}
patch('js/store.js', [
  ["const DB_REAL = 'lp-business-cockpit';", "const DB_REAL = 'lp-cockpit-essai-v2';"],
  ["const DB_DEMO = 'lp-business-cockpit-demo';", "const DB_DEMO = 'lp-cockpit-essai-v2-demo';"],
  // Stockage en mémoire : la page d'essai ne dépend pas d'IndexedDB (souvent bridé dans un cadre intégré).
  ['function openDB(name) {', `const MEM = {};
function openDB(name) {
  const bases = MEM[name] || (MEM[name] = { data: new Map(), kv: new Map() });
  const cp = v => (v === undefined ? v : structuredClone(v));
  return Promise.resolve({
    close() {}, objectStoreNames: { contains: () => true },
    transaction(storeName) {
      const m = bases[storeName]; const t = {};
      const req = f => { const r = {}; Promise.resolve().then(() => { r.result = f(); r.onsuccess && r.onsuccess(); }); return r; };
      t.objectStore = () => ({ get: k => req(() => cp(m.get(k))), put: (v, k) => req(() => { m.set(k, cp(v)); return k; }), delete: k => req(() => { m.delete(k); }) });
      setTimeout(() => t.oncomplete && t.oncomplete(), 0);
      return t;
    },
  });
}
function openDBReel(name) {`],
  ["const r = indexedDB.deleteDatabase(DB_DEMO); r.onsuccess = resolve; r.onerror = () => reject(r.error); r.onblocked = resolve;", "delete MEM[DB_DEMO]; resolve();"],
]);
patch('js/main.js', [
  ["  if (navigator.storage && navigator.storage.persist) { try { const p = await navigator.storage.persist(); window.__persisted = p; } catch { /* ignore */ } }\n", ''],
  ['  registerSW();\n  await onboarding();', "  if (store.mode !== 'demo' || !store.state.contacts.length) { const { loadDemo } = await import('./demo.js'); await loadDemo(); }"],
  ['<strong>MODE DÉMONSTRATION :</strong> données fictives, séparées de vos données réelles.</span><button class="btn btn-sm" data-exit-demo>Revenir à mes données</button>',
   '<strong>VERSION D\'ESSAI 2.0.1 :</strong> données fictives uniquement. Votre appli installée et vos données ne sont pas concernées.</span>'],
]);
patch('index.html', [
  ['<link rel="manifest" href="manifest.webmanifest">', ''],
  [/<meta http-equiv="Content-Security-Policy"[^>]*>/, ''],
  ['<title>LP Business Cockpit 360°</title>', '<title>Essai 2.0.1 · LP Business Cockpit 360°</title>\n  <meta name="claude:search" content="Version d\'essai d\'un cockpit de pilotage commercial pour indépendant : tableau de bord, objectifs par activité, pipeline d\'opportunités, clients, finances et brief stratégique. Données fictives de démonstration, interface bleu roi et doré.">'],
]);
console.log(`Version d'essai générée dans ${out}`);
