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
  for (const [a, b] of pairs) { if (!s.includes(a)) throw new Error(`Motif introuvable dans ${file} : ${a}`); s = s.replace(a, b); }
  writeFileSync(p, s);
}
patch('js/store.js', [
  ["const DB_REAL = 'lp-business-cockpit';", "const DB_REAL = 'lp-cockpit-essai-v2';"],
  ["const DB_DEMO = 'lp-business-cockpit-demo';", "const DB_DEMO = 'lp-cockpit-essai-v2-demo';"],
]);
patch('js/main.js', [
  ['  registerSW();\n  await onboarding();', "  if (store.mode !== 'demo' || !store.state.contacts.length) { const { loadDemo } = await import('./demo.js'); await loadDemo(); }"],
  ['<strong>MODE DÉMONSTRATION :</strong> données fictives, séparées de vos données réelles.</span><button class="btn btn-sm" data-exit-demo>Revenir à mes données</button>',
   '<strong>VERSION D\'ESSAI 2.0 :</strong> données fictives uniquement. Votre appli installée et vos données ne sont pas concernées.</span>'],
]);
patch('index.html', [
  ['<link rel="manifest" href="manifest.webmanifest">', ''],
  ['<title>LP Business Cockpit 360°</title>', '<title>Essai 2.0 · LP Business Cockpit 360°</title>\n  <meta name="claude:search" content="Version d\'essai d\'un cockpit de pilotage commercial pour indépendant : tableau de bord, objectifs par activité, pipeline d\'opportunités, clients, finances et brief stratégique. Données fictives de démonstration, interface bleu roi et doré.">'],
]);
console.log(`Version d'essai générée dans ${out}`);
