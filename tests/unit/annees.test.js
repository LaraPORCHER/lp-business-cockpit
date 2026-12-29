import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../app/js/calc.js';
import { sortRows } from '../../app/js/ui.js';
import { buildDemoState } from '../../app/js/demo.js';
const REF = '2026-12-29';

test('années consultables : le total des contrats de chaque année égale le CA sécurisé', () => {
  const s = buildDemoState(REF); s.settings.year = 2027; const before = JSON.stringify(s.settings);
  assert.deepEqual(C.yearsWithData(s, REF), [2025, 2026, 2027]);
  for (const y of [2025, 2026, 2027]) {
    const tot = [...C.contractsOfYear(s, y).values()].reduce((a, b) => a + b, 0);
    assert.ok(tot > 0); assert.ok(Math.abs(tot - C.annualSecured(s, y)) < 0.01, String(y));
    assert.equal(C.yearProgress(s, REF, y).secured, C.annualSecured(s, y));
  }
  assert.equal(JSON.stringify(s.settings), before);
  assert.equal(C.pickYear(s, '1999', REF), null); assert.equal(C.pickYear(s, undefined, REF), null);
});
test('tri : nombres, accents, valeurs vides toujours en bas', () => {
  assert.deepEqual(sortRows([10, 9, null, 100], x => x, 1), [9, 10, 100, null]);
  assert.deepEqual(sortRows([10, 9, null, 100], x => x, -1), [100, 10, 9, null]);
  assert.deepEqual(sortRows(['Zoé', '', 'Émile', 'Fanny'], x => x), ['Émile', 'Fanny', 'Zoé', '']);
});
test('client avec contrat sans affaire : « Signé » ; rapprochement par contact, entreprise et domaine, sans confondre les messageries', () => {
  const s = buildDemoState(REF);
  const alice = s.contacts.find(c => c.firstName === 'Alice'), zoe = s.contacts.find(c => c.firstName === 'Zoé'), victor = s.contacts.find(c => c.firstName === 'Victor');
  assert.equal(C.oppsOf(s, alice.id).length, 0); assert.equal(C.contactStage(s, alice), 'signe');
  s.contacts.filter(c => c !== alice).forEach((c, i) => { c.email = `x${i}@gmail.com`; });
  assert.deepEqual(C.matchingContracts(s, zoe.id).map(k => k.contactId), [victor.id]);
  zoe.company = 'Autre'; assert.equal(C.matchingContracts(s, zoe.id).length, 0);
  zoe.email = 'zoe@cabinet.test'; victor.email = 'v@cabinet.test'; assert.equal(C.matchingContracts(s, zoe.id).length, 1);
  s.contracts.find(k => k.contactId === alice.id).status = 'annule'; assert.equal(C.contactStage(s, alice), 'identifie');
});
test('premiers pas : cases indépendantes, étape déduite, retour arrière et suivi des RDV conservés', () => {
  const o = C.setStage({ status: 'ouverte' }, 'identifie', '2026-01-01');
  C.applySteps(o, { interet: true }, '2026-01-02'); assert.equal(o.stage, 'interet'); assert.deepEqual(C.stepsOf(o), { relation: false, interet: true, rdv_planifie: false });
  C.applySteps(o, { interet: true, rdv_planifie: true }, '2026-01-03'); assert.equal(o.stage, 'rdv_planifie'); assert.equal(o.stageDates.interet, '2026-01-02'); assert.equal(C.reachedIndex(o), 0);
  C.applySteps(o, { interet: true }, '2026-01-04'); assert.equal(o.stage, 'interet'); assert.equal(o.stageDates.rdv_planifie, undefined); assert.equal(C.reachedIndex(o), -1);
  C.setStage(o, 'proposition', '2026-01-05'); C.applySteps(o, { interet: true }, '2026-01-05');
  assert.equal(o.stage, 'proposition'); assert.ok(o.stageDates.rdv_planifie); assert.equal(C.furthestStep(C.stepsOf(o)), 'rdv_planifie');
  // Fiche enregistrée par l'ancienne version : étape conservée et case cochée
  assert.equal(C.stepsOf({ stage: 'relation', stageDates: {} }).relation, true);
});
test('pipeline allégé : aucun contact ne disparaît, chaque étape a sa colonne', async () => {
  const { pipelineItems } = await import('../../app/js/views/crm.js'); const { COLUMNS, STAGES, columnOf } = await import('../../app/js/schema.js');
  const s = buildDemoState(REF); const ids = COLUMNS.map(c => c.id); const items = pipelineItems(s);
  assert.ok(STAGES.every(x => ids.includes(columnOf(x.id)))); assert.ok(items.every(i => ids.includes(columnOf(i.stage))));
  assert.deepEqual(new Set(items.map(i => i.c.id)), new Set(C.live(s.contacts).map(c => c.id)));
});
