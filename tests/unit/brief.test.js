// Brief stratégique LP : contenu, anonymisation par niveau, absence de coordonnées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setToday } from '../../app/js/util.js';
import { buildDemoState } from '../../app/js/demo.js';
import { buildBrief, BRIEF_LEVELS } from '../../app/js/brief.js';
import * as C from '../../app/js/calc.js';

const REF = '2027-03-15';
setToday(REF);

test('démonstration version 2 : opportunités, cohortes, objectifs par activité, paiement partiel', () => {
  const s = buildDemoState(REF);
  assert.equal(s.meta.schemaVersion, 2);
  assert.ok(s.opportunities.length > s.contracts.length, 'une opportunité par contrat + affaires en cours');
  // Un seul contrat volontairement sans affaire (cas « cliente sans affaire »), tous les autres sont rattachés
  assert.equal(s.contracts.filter(k => !k.opportunityId).length, 1);
  assert.ok(s.contracts.filter(k => k.opportunityId).every(k => s.opportunities.some(o => o.id === k.opportunityId)));
  assert.ok(s.cohorts.length >= 2);
  assert.ok(s.opportunities.some(o => o.kind === 'renouvellement' && o.status === 'ouverte'));
  assert.ok(C.allInstallments(s).some(i => C.installmentState(i) === 'partiel'));
  assert.equal(C.activityObjectivesSum(s), s.settings.objectives.annualCA);
  assert.ok(C.alerts(s, REF, {}).some(a => a.text.includes('Pépites démo printemps')), 'cohorte sous le minimum signalée');
});

test('Brief : anonymisé par défaut, sans noms, entreprises, emails ni téléphones', () => {
  const s = buildDemoState(REF);
  s.settings.sources.push('Club Martin Prestige'); s.contacts[1].source = 'Club Martin Prestige'; s.contacts[1].firstContactDate = '2027-03-01'; s.opportunities.filter(o => o.contactId === s.contacts[1].id).forEach(o => { o.source = 'Club Martin Prestige'; });
  const b = buildBrief(s, { ref: REF });
  assert.equal(b.level, 'anonyme');
  for (const c of s.contacts) {
    assert.ok(!b.markdown.includes(c.email), 'email');
    assert.ok(!b.markdown.includes(`${c.firstName} ${c.lastName}`), `nom ${c.firstName}`);
    if (c.company) assert.ok(!b.markdown.includes(c.company), `entreprise ${c.company}`);
  }
  assert.ok(!b.markdown.includes('Club Martin Prestige'), 'source nommée codée');
  assert.ok(b.markdown.includes('Source nommée 1'));
  assert.ok(/Client [A-Z]/.test(b.markdown) || /Prospect \d/.test(b.markdown));
  assert.ok(b.markdown.includes('LinkedIn'), 'canal générique conservé');
  assert.ok(!JSON.stringify(b.json).includes('@exemple.invalid'));
  for (const h of ['## 1.', '## 2. Mes activités', '## 3. Pipeline', '## 4.', '## 5.', '## 6.', '## 7. Trésorerie', '## 8.', '## 9.']) assert.ok(b.markdown.includes(h), h);
});

test('Brief : niveau « structures » garde les sources nommées, niveau nominatif garde les noms (jamais les emails)', () => {
  const s = buildDemoState(REF);
  s.settings.sources.push('Club Martin Prestige'); s.contacts[1].source = 'Club Martin Prestige'; s.contacts[1].firstContactDate = '2027-03-01'; s.opportunities.filter(o => o.contactId === s.contacts[1].id).forEach(o => { o.source = 'Club Martin Prestige'; });
  const st = buildBrief(s, { ref: REF, level: 'structures' });
  assert.ok(st.markdown.includes('Club Martin Prestige'));
  assert.ok(!s.contacts.some(c => st.markdown.includes(`${c.firstName} ${c.lastName}`)));
  const nm = buildBrief(s, { ref: REF, level: 'nominatif', period: '12m' });
  assert.ok(s.contacts.some(c => nm.markdown.includes(`${c.firstName} ${c.lastName}`)));
  assert.ok(!s.contacts.some(c => c.email && nm.markdown.includes(c.email)));
  assert.equal(BRIEF_LEVELS.length, 3);
  assert.equal(nm.json.period.id, '12m');
});
