// Test de bout en bout dans un vrai navigateur Chrome (headless), sur l'application construite (docs/).
// Usage : PW_DIR=/chemin/vers/node_modules/playwright-core node tests/e2e/run.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openBackup } from '../../app/js/backupfile.js';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_DIR || 'playwright-core');

const ROOT = new URL('../..', import.meta.url).pathname;
const OUT = join(ROOT, 'tests', 'e2e', 'resultats'); mkdirSync(OUT, { recursive: true });
const PORT = 8799; const URL0 = `http://localhost:${PORT}/`;
const results = []; const errors = [];
let step = 0;
async function check(name, fn) {
  step++;
  try { await fn(); results.push({ n: step, name, ok: true }); console.log(`OK   ${step}. ${name}`); }
  catch (e) { try { await page.screenshot({ path: join(OUT, `echec-${step}.png`), timeout: 5000 }); } catch { /* ignore */ } results.push({ n: step, name, ok: false, err: e.message }); console.log(`ÉCHEC ${step}. ${name}\n     ${e.message.split('\n')[0]}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

const server = spawn('node', [join(ROOT, 'tools', 'serve.mjs'), join(ROOT, 'docs'), String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 600));
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR', timezoneId: 'Europe/Paris', acceptDownloads: true });
// Le sélecteur de dossier Windows ne peut pas être piloté par un robot : on le remplace par un dossier du système
// de fichiers privé de Chrome (OPFS), qui offre exactement la même API d'écriture que le dossier réel.
await ctx.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('dossier-test-sauvegardes', { create: true }); });
const page = await ctx.newPage();
page.setDefaultTimeout(8000);
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('dialog', d => { errors.push('dialogue natif inattendu: ' + d.message()); d.dismiss(); });

const toastText = async () => (await page.locator('#toasts .toast').last().textContent({ timeout: 4000 })) || '';
const modalBtn = name => page.locator('.modal-foot button', { hasText: name });
const fill = async (name, v) => { await page.waitForTimeout(60); await page.locator(`.modal [name="${name}"]`).fill(String(v)); };
const formFill = async (name, v) => { await page.locator(`[name="${name}"]`).first().fill(String(v)); };
const shot = async n => { await page.evaluate(() => document.querySelectorAll('#toasts .toast').forEach(t => t.remove())); await page.screenshot({ path: join(OUT, `${n}.png`), fullPage: false }); };
const go = async h => { await page.evaluate(x => { location.hash = x; }, h); await page.waitForTimeout(250); };

await check('Ouverture de l\'application et écran d\'accueil (base vide)', async () => {
  await page.goto(URL0); await page.waitForSelector('.modal h2');
  assert((await page.textContent('.modal h2')).includes('Bienvenue'), 'pas d\'accueil');
  await shot('01-accueil');
  await modalBtn('Configurer mon cockpit').click(); await page.waitForTimeout(300);
  assert(page.url().includes('parametres'), 'pas redirigé vers paramètres');
});

await check('Paramètres : objectifs (validation d\'une saisie invalide puis enregistrement)', async () => {
  await formFill('annualCA', 'abc'); await page.click('form[data-form=objectifs] button[type=submit]');
  assert((await toastText()).includes('corriger'), 'erreur non signalée');
  assert(await page.locator('[name=annualCA].invalid').count() === 1, 'champ non marqué en erreur');
  await formFill('annualCA', '80 000'); await formFill('weeklyLeads', '5'); await formFill('weeklyMeetings', '2');
  await page.click('form[data-form=objectifs] button[type=submit]'); await page.waitForTimeout(300);
  const v = await page.evaluate(async () => (await import('./js/store.js')).store.state.settings.objectives);
  assert(v.annualCA === 80000 && v.weeklyLeads === 5, JSON.stringify(v));
});

await check('Paramètres : modification de l\'offre individuelle (prix, durée, séances, mensualités)', async () => {
  await go('#/parametres?vue=offres'); await page.locator('[data-offer]').nth(1).click();
  await fill('priceHT', '4500'); await fill('durationMonths', '6'); await fill('sessions', '12'); await fill('hoursPerMonth', '6'); await fill('installments', '6');
  await modalBtn('Enregistrer').click(); await page.waitForTimeout(300);
  assert(/4\s500/.test(await page.textContent('.settings-body')), 'prix non affiché');
});

await check('Paramètres : taux de conversion, capacité, trésorerie de départ', async () => {
  await go('#/parametres?vue=commercial');
  for (const [k, v] of [['leadToMeeting', 30], ['meetingHeld', 80], ['meetingToProposal', 60], ['proposalToSign', 40], ['averageBasket', 4500], ['maxIndividual', 10], ['maxHoursWeek', 25]]) await formFill(k, v);
  await page.click('form[data-form=commercial] button[type=submit]'); await page.waitForTimeout(250);
  await go('#/parametres?vue=finances');
  await formFill('openingBalance', '8000'); await page.locator('[name=openingDate]').fill('2026-12-31');
  await page.click('form[data-form=finances] button[type=submit]'); await page.waitForTimeout(250);
  const s = await page.evaluate(async () => (await import('./js/store.js')).store.state.settings);
  assert(s.capacity.maxIndividual === 10 && s.treasury.openingBalance === 8000 && s.conversion.proposalToSign === 40, 'paramètres non enregistrés');
});

await check('Sauvegarde automatique : choix du dossier, écriture, relecture et vérification', async () => {
  await go('#/parametres?vue=sauvegardes');
  await page.click('[data-bk=choose]'); await page.waitForTimeout(1200);
  const st = await page.textContent('#backup-status');
  assert(st.includes('active'), 'statut : ' + st);
  const files = await page.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('dossier-test-sauvegardes'); const out = []; for await (const [n] of d.entries()) out.push(n); const v = await d.getDirectoryHandle('versions'); for await (const [n] of v.entries()) out.push('versions/' + n); return out; });
  assert(files.includes('cockpit-sauvegarde-actuelle.json') && files.some(f => f.startsWith('versions/cockpit-jour-')) && files.some(f => f.startsWith('versions/cockpit-mois-')), files.join(','));
  await shot('02-sauvegardes');
});

await check('CRM : création d\'un contact avec contrôle des champs obligatoires', async () => {
  await go('#/crm');
  await page.click('[data-toggle-new]'); await page.click('[data-new=contact]');
  await modalBtn('Enregistrer').click();
  assert((await toastText()).includes('corriger'), 'contact vide accepté');
  await fill('firstName', 'Alice'); await fill('lastName', 'Testeuse'); await fill('company', 'Société Test');
  await page.selectOption('.modal [name=source]', 'Recommandations'); await page.selectOption('.modal [name=direction]', 'entrant');
  await page.selectOption('.modal [name=o_stage]', 'rdv_planifie'); await fill('nextAction', 'RDV découverte');
  await page.locator('.modal [name=nextActionDate]').fill(new Date().toISOString().slice(0, 10));
  await modalBtn('Enregistrer').click(); await page.waitForTimeout(300);
  assert(await page.locator('.kcol[data-stage=rdv_planifie] .kcard').count() === 1, 'carte absente du Kanban');
});

await check('CRM : détection de doublon à la saisie', async () => {
  await page.click('[data-toggle-new]'); await page.click('[data-new=contact]');
  await fill('firstName', 'Alice'); await fill('lastName', 'Testeuse'); await fill('company', 'Société Test');
  await modalBtn('Enregistrer').click();
  assert((await toastText()).includes('Doublon'), 'doublon non détecté');
  await page.locator('.modal [data-close]').click();
});

await check('CRM : glisser-déposer d\'une carte vers « Proposition transmise » (événements de glisser-déposer simulés)', async () => {
  // Chrome sans affichage ne sait pas produire un vrai geste de souris « glisser » : on envoie les mêmes événements
  // (dragstart, dragover, drop) que le navigateur, ce qui teste toute la logique de l'application.
  const dt = await page.evaluateHandle(() => new DataTransfer());
  await page.dispatchEvent('.kcol[data-stage=rdv_planifie] .kcard', 'dragstart', { dataTransfer: dt });
  await page.dispatchEvent('.kcol[data-stage=proposition] .kcol-body', 'dragover', { dataTransfer: dt });
  await page.dispatchEvent('.kcol[data-stage=proposition] .kcol-body', 'drop', { dataTransfer: dt });
  await page.waitForTimeout(400);
  assert(await page.locator('.kcol[data-stage=proposition] .kcard').count() === 1, 'carte non déplacée');
  await shot('03-crm-kanban');
});

await check('CRM : déplacement par le menu de la carte (alternative au glisser-déposer)', async () => {
  await page.selectOption('.kcol[data-stage=proposition] .kcard select', 'reflexion'); await page.waitForTimeout(400);
  assert(await page.locator('.kcol[data-stage=reflexion] .kcard').count() === 1, 'non déplacé');
  const sd = await page.evaluate(async () => (await import('./js/store.js')).store.state.opportunities[0].stageDates);
  assert(sd.rdv_planifie && sd.rdv_realise && sd.proposition && sd.reflexion, JSON.stringify(sd));
});

await check('Signature : le contact devient client sans ressaisie (contrat prérempli, échéancier généré)', async () => {
  await page.selectOption('.kcol[data-stage=reflexion] .kcard select', 'signe');
  await page.waitForSelector('.modal [name=offerId]');
  assert((await page.textContent('.modal h2')).includes('Félicitations'), 'fiche contrat non ouverte directement');
  await page.selectOption('.modal [name=offerId]', { label: 'Accompagnement individuel 6 mois' }, { timeout: 5000 }); await page.waitForTimeout(100);
  assert((await page.inputValue('.modal [name=amountHT]')) === '4500', 'montant non prérempli');
  assert((await page.inputValue('.modal [name=installmentsCount]')) === '6', 'mensualités non préremplies');
  await modalBtn('Enregistrer').click(); await page.waitForTimeout(400);
  const k = await page.evaluate(async () => (await import('./js/store.js')).store.state.contracts);
  assert(k.length === 1 && k[0].installments.length === 6, JSON.stringify(k.map(x => x.installments.length)));
});
await check('Signé puis Annuler : le client reste visible dans Clients et son contrat se saisit sans double affaire', async () => {
  await page.evaluate(async () => { const { store } = await import('./js/store.js'); const d = new Date().toISOString().slice(0, 10);
    await store.update(s => { s.contacts.push({ id: 'cx1', firstName: 'Test', lastName: 'Annulation', company: '', createdAt: d, history: [] }); s.opportunities.push({ id: 'ox1', contactId: 'cx1', kind: 'nouvelle', offerId: '', source: '', stage: 'proposition', status: 'ouverte', stageDates: { proposition: d }, openedDate: d }); }); });
  page.evaluate(async () => { (await import('./js/forms.js')).moveStage('cx1', 'signe'); });
  await page.waitForSelector('.modal [name=offerId]'); await modalBtn('Annuler').click(); await page.waitForTimeout(200);
  await go('#/clients'); await page.waitForSelector('[data-contract-for=ox1]', { timeout: 5000 });
  await page.click('[data-contract-for=ox1]'); await page.waitForSelector('.modal [name=offerId]');
  await page.selectOption('.modal [name=offerId]', { label: 'Accompagnement individuel 6 mois' }); await page.waitForTimeout(100);
  await modalBtn('Enregistrer').click(); await page.waitForTimeout(400);
  const r = await page.evaluate(async () => { const s = (await import('./js/store.js')).store.state; return { won: s.opportunities.filter(o => o.contactId === 'cx1' && o.stage === 'signe').length, k: s.contracts.filter(k => k.contactId === 'cx1').length, linked: (s.opportunities.find(o => o.id === 'ox1') || {}).contractId ? 1 : 0 }; });
  assert(r.won === 1 && r.k === 1 && r.linked === 1, JSON.stringify(r));
  assert(!(await page.$('[data-contract-for=ox1]')), 'encadré toujours affiché');
  await page.evaluate(async () => { const { store } = await import('./js/store.js'); await store.update(s => { s.contracts = s.contracts.filter(k => k.contactId !== 'cx1'); s.opportunities = s.opportunities.filter(o => o.contactId !== 'cx1'); s.contacts = s.contacts.filter(c => c.id !== 'cx1'); }); });
});

await check('Échéancier : enregistrement d\'un encaissement', async () => {
  await go('#/finances?vue=echeances&filtre=toutes');
  await page.locator('[data-pay]').first().click(); await page.waitForSelector('.modal [name=amountTTC]');
  assert((await page.inputValue('.modal [name=amountTTC]')).replace(/\s/g, '') === '900', 'TTC proposé : ' + await page.inputValue('.modal [name=amountTTC]'));
  await modalBtn('Valider').click(); await page.waitForTimeout(300);
  assert((await page.textContent('#view')).includes('Encaissée'), 'statut non mis à jour');
  await shot('04-echeances');
});

await check('Tableau de bord : indicateurs calculés et recommandations', async () => {
  await go('#/');
  const txt = await page.textContent('#view');
  assert(/80\s000/.test(txt), 'objectif absent');
  assert(txt.includes('Clients actifs'), 'KPI absent');
  assert(await page.locator('.reco').count() >= 1, 'aucune recommandation');
  await shot('05-tableau-de-bord');
});

await check('Compteurs d\'activité du jour (+1 / -1)', async () => {
  await page.click('[data-count="outreach|1"]'); await page.waitForTimeout(150); await page.click('[data-count="outreach|1"]'); await page.waitForTimeout(150); await page.click('[data-count="outreach|-1"]'); await page.waitForTimeout(200);
  const a = await page.evaluate(async () => Object.values((await import('./js/store.js')).store.state.activity)[0]);
  assert(a.outreach === 1, JSON.stringify(a));
});

await check('Pilotage : calculateur inversé interactif', async () => {
  await go('#/pilotage?vue=calcul');
  const out1 = await page.textContent('#calc-out');
  assert(out1.includes('Clients à signer'), out1.slice(0, 120));
  await page.locator('[data-calc=proposalToSign]').fill('80'); await page.waitForTimeout(100);
  const out2 = await page.textContent('#calc-out');
  assert(out1 !== out2, 'le calcul ne réagit pas');
  await shot('06-pilotage');
  await go('#/pilotage?vue=acquisition'); assert((await page.textContent('#view')).includes('Conversion des opportunités'), 'onglet acquisition');
});

await check('Plan d\'action : création d\'une action, case cochée, priorités hebdomadaires', async () => {
  await go('#/plan');
  await page.click('#view [data-new=action]'); await fill('title', 'Appeler 3 prescripteurs');
  await modalBtn('Enregistrer').click(); await page.waitForTimeout(300);
  await page.locator('[data-action-done]').first().click(); await page.waitForTimeout(300);
  const a = await page.evaluate(async () => (await import('./js/store.js')).store.state.actions[0]);
  assert(a.status === 'fait', a.status);
  await page.locator('[data-prio="0"]').fill('Signer 2 clients'); await page.click('[data-save-prios]'); await page.waitForTimeout(200);
  await shot('07-plan');
});

await check('Finances : synthèse et prévisionnel 12 mois', async () => {
  await go('#/finances'); assert((await page.textContent('#view')).includes('Résultat estimé'), 'synthèse');
  await go('#/finances?vue=previsionnel'); const t = await page.textContent('#view');
  assert(t.includes('CA déjà sécurisé') && t.includes('Places disponibles') && t.includes('Trésorerie fin de mois'), 'lignes manquantes');
  await shot('08-previsionnel');
});

await check('Persistance : fermeture et réouverture de l\'application', async () => {
  await page.reload(); await page.waitForSelector('#nav a'); await page.waitForTimeout(400);
  const n = await page.evaluate(async () => { const s = (await import('./js/store.js')).store.state; return [s.contacts.length, s.contracts.length, s.actions.length]; });
  assert(n.join() === '1,1,1', n.join());
});

let exportPath;
await check('Export complet JSON téléchargé et vérifié hors de l\'application', async () => {
  await go('#/parametres?vue=sauvegardes');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#view [data-export]')]);
  exportPath = join(OUT, dl.suggestedFilename()); await dl.saveAs(exportPath);
  const res = await openBackup(readFileSync(exportPath, 'utf8'));
  assert(res.summary.contacts === 1 && res.summary.contracts === 1, JSON.stringify(res.summary));
});

await check('Suppression protégée : confirmation, corbeille et restauration', async () => {
  await go('#/crm'); await page.locator('.kcard [data-view-contact]').first().click();
  await modalBtn('Modifier').click(); await modalBtn('Supprimer').click();
  await page.waitForSelector('.confirm-text'); await modalBtn('Supprimer').last().click(); await page.waitForTimeout(400);
  let n = await page.evaluate(async () => (await import('./js/store.js')).store.state.contracts.filter(k => !k.deletedAt).length);
  assert(n === 0, 'contrat du contact non mis en corbeille');
  await go('#/parametres?vue=corbeille'); await page.locator('[data-restore]').first().click(); await page.waitForTimeout(300);
  n = await page.evaluate(async () => (await import('./js/store.js')).store.state.contracts.filter(k => !k.deletedAt).length);
  assert(n === 1, 'contrat non restauré avec le contact');
});

await check('Restauration depuis un fichier : contrôle d\'intégrité, confirmation tapée, copie de sécurité', async () => {
  await page.evaluate(async () => { const { store } = await import('./js/store.js'); await store.update(s => { s.actions = []; }); });
  await go('#/parametres?vue=sauvegardes');
  await page.setInputFiles('[data-restore-file]', exportPath);
  await page.waitForSelector('#confirm-type'); assert((await page.textContent('.confirm-text')).includes('intégrité réussi'), 'résumé absent');
  await modalBtn('Restaurer').click(); assert((await toastText()).includes('RESTAURER'), 'confirmation non exigée');
  await page.fill('#confirm-type', 'RESTAURER'); await modalBtn('Restaurer').click(); await page.waitForTimeout(1500);
  const n = await page.evaluate(async () => (await import('./js/store.js')).store.state.actions.length);
  assert(n === 1, 'données non restaurées');
  const snaps = await page.evaluate(async () => { const v = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('dossier-test-sauvegardes')).getDirectoryHandle('versions'); const o = []; for await (const [k] of v.entries()) o.push(k); return o; });
  assert(snaps.some(x => x.startsWith('cockpit-avant-restauration')), snaps.join());
});

await check('Restauration refusée pour un fichier altéré', async () => {
  const obj = JSON.parse(readFileSync(exportPath, 'utf8')); obj.data.contacts[0].firstName = 'Modifié';
  const bad = join(OUT, 'sauvegarde-alteree.json'); writeFileSync(bad, JSON.stringify(obj));
  await page.setInputFiles('[data-restore-file]', bad);
  assert((await toastText()).includes('intégrité'), 'altération non détectée');
});

await check('Chiffrement des sauvegardes et restauration avec mot de passe', async () => {
  await page.click('[data-bk=encrypt]'); await fill('p1', 'motdepasse-test-123'); await fill('p2', 'motdepasse-test-123');
  await modalBtn('Activer').click(); await page.waitForTimeout(2500);
  const raw = await page.evaluate(async () => (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('dossier-test-sauvegardes')).getFileHandle('cockpit-sauvegarde-actuelle.json')).getFile()).text());
  assert(raw.includes('"encrypted":true') && !raw.includes('Alice'), 'fichier non chiffré');
  const p = join(OUT, 'sauvegarde-chiffree.json'); writeFileSync(p, raw);
  const r = await openBackup(raw, { password: 'motdepasse-test-123' }); assert(r.summary.contacts === 1, 'déchiffrement');
  await go('#/parametres?vue=sauvegardes'); await page.locator('[data-version]').first().click(); await page.waitForTimeout(800);
  assert(await page.locator('#confirm-type').count() === 1, 'version chiffrée non ouverte avec la clé locale');
  await page.locator('.modal [data-close]').click();
});

await check('Import CSV de contrats 2026 avec aperçu et contrôle des doublons', async () => {
  const csv = '﻿Prénom;Nom;Entreprise;Email;Téléphone;Source;Offre;Montant HT;Taux TVA;Date de signature;Date de début;Date de fin;Modalité de paiement;Nombre de mensualités;Échéances déjà encaissées;Séances prévues;Séances réalisées;Groupe;Notes\r\n'
    + 'Alice;Testeuse;Société Test;;;Recommandations;Accompagnement individuel 6 mois;4500;20;15/09/2026;01/10/2026;31/03/2027;mensuel;6;3;12;6;;\r\n'
    + 'Bob;Import;Beta;bob@exemple.fr;;LinkedIn;Accompagnement individuel 6 mois;4500;20;01/11/2026;01/12/2026;31/05/2027;mensuel;6;1;12;2;;\r\n'
    + 'Carla;Erreur;;;;LinkedIn;Offre inexistante;abc;20;;;;mensuel;;;;;;\r\n';
  const f = join(OUT, 'import-test.csv'); writeFileSync(f, csv);
  await go('#/parametres?vue=import'); await page.setInputFiles('[data-import=contrats]', f);
  await page.waitForSelector('.modal table');
  const t = await page.textContent('.modal');
  assert(t.includes('Contact existant') && t.includes('Erreur'), 'aperçu incomplet');
  assert(await page.locator('.modal [data-row="2"]').isDisabled(), 'ligne en erreur sélectionnable');
  await modalBtn('Importer la sélection').click(); await page.waitForTimeout(600);
  const s = await page.evaluate(async () => { const st = (await import('./js/store.js')).store.state; return { c: st.contacts.filter(x => !x.deletedAt).length, k: st.contracts.length, paid: st.contracts.map(k => k.installments.filter(i => i.paidAt).length), linked: st.contracts.every(k => k.opportunityId && st.opportunities.some(o => o.id === k.opportunityId && o.status === 'gagnee')) }; });
  assert(s.c === 2 && s.k === 3 && s.linked, JSON.stringify(s));
});

await check('Export CSV compatible Excel', async () => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-csv=contrats]')]);
  const p = join(OUT, dl.suggestedFilename()); await dl.saveAs(p); const txt = readFileSync(p, 'utf8');
  assert(txt.charCodeAt(0) === 0xfeff && txt.split('\r\n')[0].includes(';'), 'format CSV');
});

await check('V2 : paiement partiel puis solde d\'une échéance', async () => {
  await go('#/finances?vue=echeances&filtre=toutes');
  await page.locator('button[data-pay]', { hasText: 'Encaisser' }).first().click(); await page.waitForSelector('.modal [name=amountTTC]');
  await page.locator('.modal [name=amountTTC]').fill('400'); await modalBtn('Valider').click(); await page.waitForTimeout(300);
  assert((await page.textContent('#view')).includes('Paiement partiel'), 'statut partiel absent');
  const st1 = await page.evaluate(async () => { const s = (await import('./js/store.js')).store.state; const i = s.contracts.flatMap(k => k.installments).find(x => (x.payments || []).length && !x.paidAt); return i && { n: i.payments.length, paid: i.paidTTC }; });
  assert(st1 && st1.n === 1 && st1.paid === 400, JSON.stringify(st1));
  await page.locator('button[data-pay]', { hasText: 'Encaisser' }).first().click(); await page.waitForSelector('.modal [name=amountTTC]');
  assert((await page.inputValue('.modal [name=amountTTC]')).replace(/\s/g, '') === '500', 'reste proposé : ' + await page.inputValue('.modal [name=amountTTC]'));
  await modalBtn('Valider').click(); await page.waitForTimeout(300);
  const st2 = await page.evaluate(async () => (await import('./js/store.js')).store.state.contracts.flatMap(k => k.installments).filter(x => (x.payments || []).length === 2 && x.paidAt).length);
  assert(st2 === 1, 'échéance non soldée après deux paiements');
  await shot('16-paiement-partiel');
});

await check('V2 : nouvelle opportunité de renouvellement pour un client (fiche contact), visible dans le pipeline', async () => {
  await go('#/crm'); await page.locator('.kcol[data-stage=signe] [data-view-contact]').first().click();
  await modalBtn('Nouvelle opportunité').click(); await page.waitForSelector('.modal [name=kind]');
  assert((await page.inputValue('.modal [name=kind]')) === 'renouvellement', 'type par défaut : ' + await page.inputValue('.modal [name=kind]'));
  await page.selectOption('.modal [name=stage]', 'proposition'); await fill('amount', '3000');
  await modalBtn('Enregistrer').click(); await page.waitForTimeout(400);
  assert(await page.locator('.kcol[data-stage=proposition] .kind-tag').count() >= 1, 'carte renouvellement absente');
  const o = await page.evaluate(async () => { const s = (await import('./js/store.js')).store.state; return s.opportunities.filter(x => !x.deletedAt && x.kind === 'renouvellement').map(x => [x.status, x.stage, x.amount]); });
  assert(o.some(x => x[0] === 'ouverte' && x[1] === 'proposition' && x[2] === 3000), JSON.stringify(o));
  await shot('17-crm-renouvellement');
});

await check('V2 : objectifs par activité et tableau « Objectifs et activités »', async () => {
  await go('#/parametres?vue=objectifs');
  await page.locator('.act-details summary').first().click();
  await formFill('a_individuel_annualCA', '50000'); await page.locator('.act-details summary').nth(1).click(); await formFill('a_entreprises_annualCA', '25000');
  await page.click('form[data-form=objectifs] button[type=submit]'); await page.waitForTimeout(300);
  const t = await page.evaluate(async () => (await import('./js/store.js')).store.state.settings.activityTargets);
  assert(t.individuel.annualCA === 50000 && t.entreprises.annualCA === 25000, JSON.stringify(t));
  await go('#/pilotage'); const txt = await page.textContent('#view');
  assert(txt.includes('Mes activités') && /50\s000/.test(txt) && txt.includes('Clients restant à signer'), 'tableau par activité');
  assert(txt.includes('diffère de l\'objectif global'), 'écart objectifs non signalé');
  await shot('18-objectifs-activites');
  await go('#/pilotage?vue=calcul&activite=individuel'); assert((await page.textContent('#calc-out')).length > 20, 'calculateur activité');
});

await check('V2 : cohorte Les Pépites (création, places, alerte de minimum)', async () => {
  await go('#/clients?vue=pepites'); await page.click('[data-new-cohort]');
  await fill('name', 'Cohorte test'); await page.locator('.modal [name=startDate]').fill(new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10));
  await fill('minParticipants', '4'); await fill('maxParticipants', '8');
  await modalBtn('Enregistrer').click(); await page.waitForTimeout(300);
  assert((await page.textContent('#view')).includes('Cohorte test'), 'cohorte absente');
  await go('#/'); assert((await page.textContent('#view')).includes('Cohorte « Cohorte test »'), 'alerte de minimum absente');
});

await check('V2 : Brief stratégique anonymisé par défaut (aucun nom de client), nominatif sur choix', async () => {
  await go('#/parametres?vue=brief'); await page.waitForSelector('#brief-preview');
  const anon = await page.textContent('#brief-preview');
  assert(anon.includes('# Brief stratégique LP') && !anon.includes('Testeuse') && !anon.includes('Société Test') && !anon.includes('bob@exemple.fr'), 'anonymisation');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-brief-dl=md]')]);
  const p = join(OUT, dl.suggestedFilename()); await dl.saveAs(p); assert(!readFileSync(p, 'utf8').includes('Testeuse'), 'fichier téléchargé non anonymisé');
  await page.selectOption('[data-brief-form] [name=level]', 'nominatif'); await page.waitForTimeout(200);
  const nom = await page.textContent('#brief-preview');
  assert(nom.includes('Testeuse') && !nom.includes('bob@exemple.fr'), 'nominatif');
  await shot('19-brief');
});

await check('V2 : polices de la charte chargées (Fraunces pour les titres, Manrope pour le texte)', async () => {
  const f = await page.evaluate(async () => { await document.fonts.ready; return { h1: getComputedStyle(document.querySelector('#page-title')).fontFamily, body: getComputedStyle(document.body).fontFamily, ok: document.fonts.check('700 20px Fraunces') && document.fonts.check('400 14px Manrope') }; });
  assert(f.h1.startsWith('Fraunces') && f.body.startsWith('Manrope') && f.ok, JSON.stringify(f));
});

await check('Mode démonstration séparé : données fictives puis retour aux données réelles intactes', async () => {
  await go('#/parametres?vue=demo'); await page.click('[data-demo=enter]'); await page.waitForTimeout(800);
  assert((await page.textContent('#banners')).includes('DÉMONSTRATION'), 'bannière absente');
  const d = await page.evaluate(async () => (await import('./js/store.js')).store.state.contacts.length);
  assert(d >= 10, 'pas de données démo');
  await go('#/'); await page.waitForTimeout(300); await shot('09-demo-tableau-de-bord');
  await go('#/crm'); await shot('10-demo-crm'); await go('#/clients'); await shot('11-demo-clients'); await go('#/finances?vue=previsionnel'); await shot('12-demo-previsionnel'); await go('#/pilotage'); await shot('13-demo-pilotage'); await go('#/plan'); await shot('14-demo-plan');
  await page.click('[data-exit-demo]'); await page.waitForTimeout(600);
  const r = await page.evaluate(async () => { const st = (await import('./js/store.js')).store.state; return [st.meta.demo, st.contacts.filter(x => !x.deletedAt).length]; });
  assert(r[0] === false && r[1] === 2, JSON.stringify(r));
  await go('#/parametres?vue=demo'); await page.click('[data-demo=delete]'); await modalBtn('Supprimer').click(); await page.waitForTimeout(500);
  const dbs = await page.evaluate(async () => (await indexedDB.databases()).map(d => d.name));
  assert(!dbs.includes('lp-business-cockpit-demo'), dbs.join());
});

await check('Fonctionnement hors connexion après installation (service worker)', async () => {
  await page.reload(); await page.waitForTimeout(1200);
  const ctrl = await page.evaluate(() => !!navigator.serviceWorker.controller);
  assert(ctrl, 'service worker inactif');
  await ctx.setOffline(true);
  await page.reload(); await page.waitForSelector('#nav a', { timeout: 5000 });
  const n = await page.evaluate(async () => (await import('./js/store.js')).store.state.contacts.length);
  assert(n >= 2, 'données non chargées hors ligne');
  await go('#/finances?vue=previsionnel'); assert((await page.textContent('#view')).includes('Projection'), 'écran hors ligne');
  await ctx.setOffline(false);
});

await check('Perte d\'autorisation du dossier de sauvegarde : alerte visible', async () => {
  await page.evaluate(async () => { const { backup } = await import('./js/backup.js'); backup.dir.queryPermission = async () => 'prompt'; await backup.saveNow('test'); });
  await page.waitForTimeout(300);
  assert((await page.textContent('#banners')).includes('Réactiver la sauvegarde'), 'bannière absente');
  assert((await page.textContent('#backup-status')).includes('Autorisation'), 'statut absent');
  await shot('15-alerte-autorisation');
});

await check('V2 : migration d\'une base au format 1 (copie de sécurité vérifiée, rapport, aucune perte)', async () => {
  const { buildV1Fixture } = await import('../fixtures/v1-fictif.mjs');
  const v1 = buildV1Fixture();
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR', timezoneId: 'Europe/Paris', acceptDownloads: true });
  await ctx2.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('dossier-migration', { create: true }); });
  const p2 = await ctx2.newPage(); p2.setDefaultTimeout(8000);
  const errs2 = []; p2.on('pageerror', e => errs2.push(e.message)); p2.on('console', m => { if (m.type() === 'error') errs2.push(m.text()); });
  await p2.goto(URL0); await p2.waitForSelector('.modal h2');
  // Simule une installation version 1 existante : base au format 1 et dossier de sauvegarde déjà choisi
  await p2.evaluate(async st => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('dossier-migration', { create: true });
    const db = await new Promise((res, rej) => { const r = indexedDB.open('lp-business-cockpit', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    await new Promise((res, rej) => { const t = db.transaction(['data', 'kv'], 'readwrite'); t.objectStore('data').put(st, 'state'); t.objectStore('kv').put(dir, 'backupDir'); t.oncomplete = res; t.onerror = () => rej(t.error); });
  }, v1);
  await p2.reload(); await p2.waitForSelector('.modal h2');
  assert((await p2.textContent('.modal h2')).includes('mise à jour de vos données'), await p2.textContent('.modal h2'));
  const before = await p2.evaluate(async () => { const { store } = await import('./js/store.js'); return store.pendingMigration && store.pendingMigration.from; });
  assert(before === 1, 'migration non détectée');
  await p2.screenshot({ path: join(OUT, '20-migration-demande.png') });
  await p2.locator('.modal-foot button', { hasText: 'Créer la copie de sécurité' }).click();
  await p2.waitForSelector('.modal h2:has-text("Rapport de migration")', { timeout: 10000 });
  const rep = await p2.textContent('.modal');
  assert(rep.includes('Aucune perte de données'), rep.slice(0, 300));
  await p2.screenshot({ path: join(OUT, '21-migration-rapport.png') });
  await p2.locator('.modal-foot button', { hasText: 'Continuer' }).click();
  const r = await p2.evaluate(async () => {
    const { store } = await import('./js/store.js'); const s = store.state;
    const copy = await store.readPreMigrationCopy(1);
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('dossier-migration'); const v = await dir.getDirectoryHandle('versions'); const names = []; for await (const [n] of v.entries()) names.push(n);
    return { schema: s.meta.schemaVersion, contacts: s.contacts.length, contracts: s.contracts.length, opps: s.opportunities.length, copy: copy && copy.meta.schemaVersion, names, report: !!s.meta.lastMigrationReport };
  });
  assert(r.schema === 2 && r.contacts === v1.contacts.length && r.contracts === v1.contracts.length && r.opps > 0, JSON.stringify(r));
  assert(r.copy === 1 && r.report && r.names.some(n => n.startsWith('cockpit-avant-migration-format-1-vers-2')), JSON.stringify(r));
  await p2.evaluate(() => { location.hash = '#/crm'; }); await p2.waitForTimeout(300);
  assert(await p2.locator('.kcard').count() > 5, 'CRM vide après migration');
  for (const h of ['#/', '#/pilotage', '#/clients?vue=pepites', '#/finances?vue=echeances&filtre=toutes', '#/parametres?vue=apropos']) { await p2.evaluate(x => { location.hash = x; }, h); await p2.waitForTimeout(250); assert(!(await p2.textContent('#view')).includes('Erreur d\'affichage'), 'erreur d\'affichage ' + h); }
  assert((await p2.textContent('#view')).includes('Dernière mise au nouveau format'), 'rapport non consultable');
  assert(errs2.length === 0, errs2.join('\n'));
  await ctx2.close();
});

await check('V2 : performances avec 3 000 contacts et 600 contrats (affichage de chaque écran)', async () => {
  const ctx3 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR' });
  const p3 = await ctx3.newPage(); p3.setDefaultTimeout(15000);
  await p3.goto(URL0); await p3.waitForSelector('.modal h2');
  const times = await p3.evaluate(async () => {
    const { store } = await import('./js/store.js'); const C = await import('./js/calc.js');
    await store.update(s => {
      s.meta.onboarded = true; const off = s.settings.offers.find(o => o.kind === 'individuel'); off.priceHT = 4000; off.installments = 6; off.durationMonths = 6;
      const y = s.settings.year;
      for (let i = 0; i < 3000; i++) {
        const d = `${y}-${String(1 + (i % 11)).padStart(2, '0')}-${String(1 + (i % 27)).padStart(2, '0')}`;
        s.contacts.push({ id: 'c' + i, firstName: 'Fictif' + i, lastName: 'Perf', company: 'Société ' + (i % 200), source: s.settings.sources[i % 5], firstContactDate: d, nextActionDate: i % 4 ? null : d, history: [{ id: 'h' + i, date: d, type: 'Message', text: 'x' }] });
        if (i % 3 === 0) { const o = { id: 'o' + i, contactId: 'c' + i, kind: 'nouvelle', offerId: off.id, source: '', stage: 'identifie', status: 'ouverte', stageDates: {}, openedDate: d }; C.setStage(o, ['relation', 'interet', 'rdv_planifie', 'rdv_realise', 'proposition', 'non_signe'][i % 6], d); s.opportunities.push(o); }
      }
      for (let i = 0; i < 600; i++) { const d = `${y}-${String(1 + (i % 9)).padStart(2, '0')}-10`; const id = 'k' + i; const o = { id: 'w' + i, contactId: 'c' + (i * 5 + 1), kind: 'nouvelle', offerId: off.id, stage: 'signe', status: 'gagnee', stageDates: { signe: d }, openedDate: d, closedDate: d, contractId: id }; s.opportunities.push(o); s.contracts.push({ id, contactId: 'c' + (i * 5 + 1), opportunityId: o.id, offerId: off.id, amountHT: 4000, tvaRate: 20, signDate: d, startDate: d, endDate: null, paymentMode: 'mensuel', status: 'en_cours', installments: C.buildInstallments({ amountHT: 4000, tvaRate: 20, startDate: d, mode: 'mensuel', count: 6 }) }); }
    });
    const out = {};
    for (const h of ['#/', '#/pilotage', '#/pilotage?vue=calcul', '#/pilotage?vue=acquisition', '#/crm', '#/clients', '#/finances', '#/finances?vue=previsionnel', '#/finances?vue=echeances', '#/plan', '#/parametres?vue=brief']) {
      const t0 = performance.now(); location.hash = h; await new Promise(r => setTimeout(r, 0)); await new Promise(r => requestAnimationFrame(() => r()));
      out[h] = Math.round(performance.now() - t0);
    }
    return out;
  });
  writeFileSync(join(OUT, 'performances.json'), JSON.stringify(times, null, 1));
  console.log('     temps d\'affichage (ms) : ' + Object.entries(times).map(([k, v]) => `${k} ${v}`).join(' · '));
  const slow = Object.entries(times).filter(([, v]) => v > 600);
  assert(!slow.length, 'écrans trop lents : ' + JSON.stringify(slow));
  await ctx3.close();
});

await check('Manifeste d\'installation valide (installable dans Chrome)', async () => {
  const m = await page.evaluate(async () => (await fetch('manifest.webmanifest')).json());
  assert(m.display === 'standalone' && m.icons.some(i => i.sizes === '512x512') && m.start_url, 'manifeste');
});

await check('Aucune erreur JavaScript pendant tout le parcours', async () => { assert(errors.length === 0, errors.join('\n')); });

await browser.close(); server.kill();
const ok = results.filter(r => r.ok).length;
writeFileSync(join(OUT, 'rapport.json'), JSON.stringify({ date: new Date().toISOString(), ok, total: results.length, results, errors }, null, 1));
console.log(`\n${ok}/${results.length} vérifications réussies`);
process.exit(ok === results.length ? 0 : 1);
