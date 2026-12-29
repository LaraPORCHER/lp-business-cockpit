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
