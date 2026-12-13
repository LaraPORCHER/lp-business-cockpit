// Tests : CSV (import/export Excel), sauvegardes (intégrité, chiffrement), données de démonstration.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setToday } from '../../app/js/util.js';
import { emptyState, validateState } from '../../app/js/schema.js';
import { parseCSV, toCSV, analyseImport, templateCSV } from '../../app/js/csv.js';
import { buildBackup, openBackup, deriveKey, newSalt } from '../../app/js/backupfile.js';
import { buildDemoState } from '../../app/js/demo.js';
import * as C from '../../app/js/calc.js';

setToday('2027-03-15');

test('CSV : séparateur point-virgule, guillemets, BOM, retours à la ligne', () => {
  const csv = '﻿Nom;Notes\r\nDupont;"Texte ; avec ""guillemets""\r\nsur deux lignes"\r\n\r\nMartin;ok\r\n';
  const { headers, records } = parseCSV(csv);
  assert.deepEqual(headers, ['Nom', 'Notes']);
  assert.equal(records.length, 2);
  assert.equal(records[0].Notes, 'Texte ; avec "guillemets"\r\nsur deux lignes');
  const out = toCSV(['A', 'B'], [[1.5, 'x;y'], [null, 'a"b']]);
  assert.ok(out.startsWith('﻿'));
  assert.ok(out.includes('1,5;"x;y"'));
  assert.ok(out.includes(';"a""b"'));
  assert.deepEqual(parseCSV(out).records[0], { A: '1,5', B: 'x;y' });
});

test('import de contrats : validation, rattachement et doublons', () => {
  const s = emptyState({ year: 2027 });
  const indiv = s.settings.offers.find(o => o.kind === 'individuel');
  s.contacts.push({ id: 'existant', firstName: 'Anne', lastName: 'Existe', company: 'ACME', email: 'anne@exemple.fr' });
  const header = 'Prénom;Nom;Entreprise;Email;Téléphone;Source;Offre;Montant HT;Taux TVA;Date de signature;Date de début;Date de fin;Modalité de paiement;Nombre de mensualités;Échéances déjà encaissées;Séances prévues;Séances réalisées;Groupe;Notes';
  const rows = [
    `Anne;Existe;ACME;ANNE@exemple.fr;;Recommandations;${indiv.name};4500;20;15/09/2026;01/10/2026;31/03/2027;mensuel;6;5;12;10;;`,
    `Bruno;Nouveau;Beta;bruno@exemple.fr;;Réseau BNI;${indiv.name};4 500,00;;01/12/2026;01/01/2027;30/06/2027;mensuel;6;2;12;4;;`,
    `Bruno;Nouveau;Beta;bruno@exemple.fr;;Réseau BNI;${indiv.name};1000;20;01/12/2026;01/07/2027;;comptant;;0;;;;`,
    `Chloé;Erreur;Gamma;pas-un-email;;LinkedIn;Offre inconnue;abc;20;;32/01/2027;;mensuel;6;0;;;;`,
  ];
  const res = analyseImport('contrats', [header, ...rows].join('\r\n'), s);
  assert.equal(res.length, 4);
  assert.equal(res[0].duplicate.type, 'existant');
  assert.equal(res[0].errors.length, 0);
  assert.equal(res[1].errors.length, 0);
  assert.equal(res[1].contract.amountHT, 4500);
  assert.equal(res[1].contract.tvaRate, 20, 'taux de l\'offre si vide');
  assert.ok(res[1].warn.some(w => w.includes('Réseau BNI')));
  assert.equal(res[2].duplicate.type, 'fichier', 'même client sur deux lignes');
  assert.ok(res[3].errors.length >= 4, res[3].errors.join(' | '));
});

test('import de contacts : étapes, dates et doublons', () => {
  const s = emptyState({ year: 2027 });
  s.contacts.push({ id: 'x', firstName: 'Paul', lastName: 'Doublon', company: 'Delta', email: '' });
  const csv = ['Prénom;Nom;Entreprise;Email;Source;Entrant ou sortant;Date premier contact;Étape;Montant potentiel;Probabilité;Date de relance',
    'Léa;Prospect;Epsilon;lea@exemple.fr;LinkedIn;entrant;02/03/2027;Rendez-vous planifié;3000;40 %;20/03/2027',
    'paul;doublon;delta;;Clubs d\'entreprise;sortant;;;;;',
    'Zoé;Ko;;;LinkedIn;;10/10/2027;Étape inventée;;150;'].join('\n');
  const r = analyseImport('contacts', csv, s);
  assert.equal(r[0].contact.stage, 'rdv_planifie');
  assert.equal(r[0].contact.direction, 'entrant');
  assert.equal(r[0].contact.probability, 40);
  assert.equal(r[0].contact.nextActionDate, '2027-03-20');
  assert.equal(r[1].duplicate.type, 'existant');
  assert.ok(r[2].errors.some(e => e.includes('Étape')));
  assert.ok(r[2].errors.some(e => e.includes('Probabilité')));
  assert.ok(templateCSV('contacts').includes('Date de relance'));
});

test('sauvegarde non chiffrée : aller-retour et détection d\'altération', async () => {
  const s = buildDemoState('2027-03-15');
  const text = await buildBackup(s);
  const back = await openBackup(text);
  assert.equal(back.state.contacts.length, s.contacts.length);
  assert.deepEqual(back.state.contracts, s.contracts);
  const obj = JSON.parse(text); obj.data.contacts[0].firstName = 'Pirate';
  await assert.rejects(() => openBackup(JSON.stringify(obj)), /intégrité/);
  await assert.rejects(() => openBackup(text.slice(0, text.length / 2)), /illisible/);
  await assert.rejects(() => openBackup('{"format":"autre"}'), /n'est pas une sauvegarde/);
});

test('sauvegarde chiffrée AES-GCM : bon et mauvais mot de passe', async () => {
  const s = emptyState({ year: 2027 }); s.contacts.push({ id: 'c1', firstName: 'Secret', lastName: 'Client' });
  const salt = newSalt(); const key = await deriveKey('mot-de-passe-solide', salt);
  const text = await buildBackup(s, { key, salt });
  assert.ok(!text.includes('Secret'), 'le contenu ne doit pas apparaître en clair');
  await assert.rejects(() => openBackup(text), e => e.needPassword === true);
  await assert.rejects(() => openBackup(text, { password: 'mauvais' }), /incorrect/);
  const ok = await openBackup(text, { password: 'mot-de-passe-solide' });
  assert.equal(ok.state.contacts[0].firstName, 'Secret');
  const ok2 = await openBackup(text, { key });
  assert.equal(ok2.state.contacts.length, 1);
});

test('données de démonstration : cohérentes, fictives et exploitables par tous les calculs', () => {
  const s = buildDemoState('2027-03-15');
  assert.deepEqual(validateState(s), []);
  assert.equal(s.meta.demo, true);
  assert.ok(s.contacts.every(c => /exemple\.invalid$/.test(c.email)), 'emails non routables');
  assert.ok(s.contracts.length >= 5);
  const rows = C.forecast12(s, '2027-03-15');
  assert.ok(rows.some(r => r.securedHT > 0));
  assert.ok(C.recommendations(s, '2027-03-15').length >= 3);
  assert.ok(C.pipeline(s).total > 0);
});
