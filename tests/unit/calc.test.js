// Tests du moteur de calcul (exécutés avec : node --test tests/unit/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setToday, round2, parseFrDate, frDate, addMonths, weekStart, num, eur } from '../../app/js/util.js';
import { emptyState, validateState, hydrate } from '../../app/js/schema.js';
import * as C from '../../app/js/calc.js';

setToday('2027-03-15');
const REF = '2027-03-15';

function baseState() {
  const s = emptyState({ year: 2027 });
  s.settings.objectives.annualCA = 80000;
  s.settings.capacity.maxIndividual = 10;
  s.settings.treasury = { openingBalance: 10000, openingDate: '2027-01-01' };
  const indiv = s.settings.offers.find(o => o.kind === 'individuel');
  Object.assign(indiv, { priceHT: 4500, durationMonths: 6, sessions: 12, hoursPerMonth: 6, installments: 6 });
  return { s, indiv };
}
export function addOpp(s, contactId, { stage = 'identifie', amount = null, probability = null, offerId = null, openedDate = '2027-03-01', kind = 'nouvelle', source = null, date = null, ...rest } = {}) {
  const o = { id: 'o_' + Math.random(), contactId, kind, offerId, amount, probability, source, stage: 'identifie', status: 'ouverte', stageDates: {}, openedDate, ...rest };
  C.setStage(o, stage, date || openedDate);
  s.opportunities.push(o);
  return o;
}
function addClient(s, offer, { amount = 4500, start = '2026-11-01', end = '2027-04-30', count = 6, sign = '2026-10-20', paidUntil = null, source = 'Recommandations', name = 'Test' } = {}) {
  const c = { id: 'ct_' + Math.random(), firstName: name, lastName: 'Fictif', source, direction: 'entrant', firstContactDate: '2026-09-01', history: [] };
  s.contacts.push(c);
  const inst = C.buildInstallments({ amountHT: amount, tvaRate: 20, startDate: start, mode: 'mensuel', count });
  if (paidUntil) inst.filter(i => i.dueDate <= paidUntil).forEach(i => { i.invoicedAt = i.dueDate; i.payments = [{ date: i.dueDate, amountTTC: round2(i.amountHT * 1.2) }]; C.syncInstallment(i, { tvaRate: 20 }); });
  const k = { id: 'k_' + Math.random(), contactId: c.id, offerId: offer.id, amountHT: amount, tvaRate: 20, signDate: sign, startDate: start, endDate: end, paymentMode: 'mensuel', installments: inst, status: 'en_cours' };
  const o = addOpp(s, c.id, { stage: 'signe', offerId: offer.id, amount, openedDate: '2026-09-01', date: sign, contractId: k.id });
  k.opportunityId = o.id;
  s.contracts.push(k);
  return { c, k, o };
}

test('dates et nombres au format français', () => {
  assert.equal(parseFrDate('05/03/2027'), '2027-03-05');
  assert.equal(parseFrDate('31/02/2027'), null);
  assert.equal(frDate('2027-03-05'), '05/03/2027');
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(weekStart('2027-03-15'), '2027-03-15'); // lundi
  assert.equal(weekStart('2027-03-21'), '2027-03-15'); // dimanche
  assert.equal(num('1 500,50 €'), 1500.5);
  assert.equal(num('abc'), null);
  assert.match(eur(4500), /4\s500\s€/);
});

test('échéancier : somme exacte et mensualités', () => {
  const inst = C.buildInstallments({ amountHT: 1000, tvaRate: 20, startDate: '2027-01-31', mode: 'mensuel', count: 3 });
  assert.equal(inst.length, 3);
  assert.equal(round2(inst.reduce((a, i) => a + i.amountHT, 0)), 1000);
  assert.deepEqual(inst.map(i => i.dueDate), ['2027-01-31', '2027-02-28', '2027-03-31']);
  assert.equal(C.buildInstallments({ amountHT: 900, tvaRate: 20, startDate: '2027-01-01', mode: 'comptant', count: 6 }).length, 1);
});

test('CA sécurisé de l\'année : un contrat 2026 qui se poursuit en 2027 ne compte que pour ses échéances 2027', () => {
  const { s, indiv } = baseState();
  addClient(s, indiv); // 6 x 750 de nov. 2026 à avr. 2027 : 4 échéances en 2027
  assert.equal(C.annualSecured(s, 2027), 3000);
  const f2027 = C.finance(s, '2027-01-01', '2027-12-31');
  assert.equal(f2027.signedHT, 0, 'signé en 2026, pas en 2027');
  assert.equal(f2027.securedHT, 3000);
});

test('encaissements : HT, TTC et TVA collectée distincts ; prélèvements hors résultat', () => {
  const { s, indiv } = baseState();
  addClient(s, indiv, { start: '2027-01-01', end: '2027-06-30', sign: '2027-01-01', paidUntil: '2027-03-01' });
  s.movements.push({ id: 'm1', kind: 'prelevement', status: 'reel', date: '2027-02-10', amount: 2000 });
  s.movements.push({ id: 'm2', kind: 'urssaf', status: 'reel', date: '2027-02-15', amount: 500 });
  s.expenses.push({ id: 'e1', date: '2027-02-05', label: 'Logiciel', category: 'Logiciels', kind: 'variable', amountTTC: 120, tvaRate: 20 });
  const f = C.finance(s, '2027-01-01', '2027-03-31');
  assert.equal(f.collectedTTC, 2700);
  assert.equal(f.collectedHT, 2250);
  assert.equal(f.tvaCollected, 450);
  assert.equal(f.tvaDeductible, 20);
  assert.equal(f.tvaNet, 430);
  assert.equal(f.expensesHT, 100);
  assert.equal(f.drawings, 2000);
  assert.equal(f.result, 2250 - 100 - 500, 'résultat = recettes HT - charges HT - cotisations, sans les prélèvements');
  // Solde de départ constaté le 01/01 (opérations du jour incluses) : 10000 + 1800 (févr., mars) - 120 - 2000 - 500
  assert.equal(C.treasury(s, REF), 9180);
  s.settings.treasury.openingDate = '2026-12-31';
  assert.equal(C.treasury(s, REF), 10080);
});

test('charges récurrentes générées par fréquence', () => {
  const occ = C.recurringOccurrences({ startDate: '2027-01-10', frequency: 'trimestriel', amountTTC: 100, tvaRate: 20 }, '2027-01-01', '2027-12-31');
  assert.deepEqual(occ.map(o => o.date), ['2027-01-10', '2027-04-10', '2027-07-10', '2027-10-10']);
  const m = C.recurringOccurrences({ startDate: '2027-01-31', frequency: 'mensuel', amountTTC: 10, tvaRate: 0, endDate: '2027-04-30' }, '2027-01-01', '2027-12-31');
  assert.deepEqual(m.map(o => o.date), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
});

test('pipeline : total, pondéré, probabilités par défaut', () => {
  const { s, indiv } = baseState();
  for (const id of ['a', 'b', 'c']) s.contacts.push({ id });
  addOpp(s, 'a', { stage: 'proposition', offerId: indiv.id });
  addOpp(s, 'b', { stage: 'interet', amount: 2000, probability: 50 });
  addOpp(s, 'c', { stage: 'non_signe', amount: 9999 });
  const p = C.pipeline(s);
  assert.equal(p.total, 6500);
  assert.equal(p.weighted, 4500 * 0.5 + 1000);
  assert.equal(p.openCount, 2);
});

test('relances : du jour, en retard, sans action', () => {
  const { s } = baseState();
  s.contacts.push({ id: 'a', nextActionDate: REF }); addOpp(s, 'a', { stage: 'interet' });
  s.contacts.push({ id: 'b', nextActionDate: '2027-03-01', history: [{ date: '2027-02-01' }] }); addOpp(s, 'b', { stage: 'proposition' });
  s.contacts.push({ id: 'c', nextActionDate: null }); addOpp(s, 'c', { stage: 'relation' });
  s.contacts.push({ id: 'd', nextActionDate: '2027-01-01' }); addOpp(s, 'd', { stage: 'signe' });
  const f = C.followups(s, REF);
  assert.deepEqual(f.dueToday.map(x => x.id), ['a']);
  assert.deepEqual(f.late.map(x => x.id), ['b']);
  assert.deepEqual(f.noNext.map(x => x.id), ['c']);
  assert.deepEqual(f.staleProposals.map(x => x.id), ['b']);
});

test('setStage date toutes les étapes franchies de l\'entonnoir', () => {
  const c = { stage: 'identifie', status: 'ouverte' };
  C.setStage(c, 'proposition', '2027-03-01');
  assert.equal(c.status, 'ouverte');
  assert.equal(c.stageDates.rdv_planifie, '2027-03-01');
  assert.equal(c.stageDates.rdv_realise, '2027-03-01');
  assert.equal(c.stageDates.proposition, '2027-03-01');
  assert.equal(c.stageDates.signe, undefined);
  C.setStage(c, 'signe', '2027-03-10');
  assert.equal(c.stageDates.proposition, '2027-03-01', 'la date initiale est conservée');
  assert.equal(c.status, 'gagnee'); assert.equal(c.closedDate, '2027-03-10');
});

test('calculateur inversé', () => {
  const r = C.reverseCalc({ objective: 80000, secured: 37000, basket: 4500, leadToMeeting: 25, meetingHeld: 80, meetingToProposal: 50, proposalToSign: 40, weeks: 40 });
  assert.equal(r.ok, true);
  assert.equal(r.remaining, 43000);
  assert.equal(r.clients, 10);
  assert.equal(r.proposals, 25);
  assert.equal(r.meetingsHeld, 50);
  assert.equal(r.meetingsBooked, 63);
  assert.equal(r.leads, 252);
  assert.equal(r.perWeek.leads, 6.3);
  const missing = C.reverseCalc({ objective: 80000, basket: null, leadToMeeting: 25, meetingHeld: 80, meetingToProposal: 50, proposalToSign: 40, weeks: 40 });
  assert.equal(missing.ok, false);
  assert.ok(missing.missing.includes('panier moyen'));
  const done = C.reverseCalc({ objective: 1000, secured: 2000, basket: 500, leadToMeeting: 10, meetingHeld: 10, meetingToProposal: 10, proposalToSign: 10, weeks: 10 });
  assert.equal(done.clients, 0);
});

test('capacité, places disponibles et fins de contrat', () => {
  const { s, indiv } = baseState();
  addClient(s, indiv, { end: '2027-04-10' });
  addClient(s, indiv, { start: '2027-01-01', end: '2027-06-30', sign: '2027-01-01' });
  const cap = C.capacity(s, REF);
  assert.equal(cap.individual, 2);
  assert.equal(cap.free, 8);
  assert.equal(cap.monthlyHours, 12);
  assert.equal(C.endingWithin(s, 30, REF).length, 1);
  assert.equal(C.endingWithin(s, 120, REF).length, 2);
});

test('projection 12 mois : CA sécurisé, encaissements, clients actifs, places, fins', () => {
  const { s, indiv } = baseState();
  addClient(s, indiv, { start: '2027-01-01', end: '2027-06-30', sign: '2027-01-01', paidUntil: '2027-02-01' }); // mars non payé = retard
  s.settings.drawings.monthlyPlanned = 1000;
  const rows = C.forecast12(s, REF);
  assert.equal(rows.length, 12);
  assert.equal(rows[0].key, '2027-03');
  assert.equal(rows[0].securedHT, 750);
  assert.equal(rows[0].expectedTTC, 900, 'mars (non payé) reporté sur le mois en cours');
  assert.equal(rows[0].activeIndividual, 1);
  assert.equal(rows[0].freePlaces, 9);
  assert.equal(rows[3].endingsCount, 1, 'fin en juin');
  assert.equal(rows[4].activeClients, 0);
  assert.equal(rows[0].objective, round2(80000 / 12));
  assert.equal(rows[10].objective, null, 'janvier 2028 hors année de pilotage');
  assert.ok(rows[0].cashEnd !== null);
  assert.equal(rows[1].drawings, 1000);
});

test('activité de la période (volumes) et sources', () => {
  const { s } = baseState();
  for (let i = 0; i < 10; i++) { const c = { id: 'c' + i, firstContactDate: '2027-03-01', source: i < 6 ? 'LinkedIn' : 'Recommandations', direction: i < 4 ? 'entrant' : 'sortant' }; s.contacts.push(c); if (i < 5) { const o = addOpp(s, c.id, { stage: 'rdv_planifie', openedDate: '2027-03-01', date: '2027-03-05' }); if (i < 4) C.setStage(o, 'rdv_realise', '2027-03-06'); if (i < 2) C.setStage(o, 'proposition', '2027-03-07'); if (i < 1) C.setStage(o, 'signe', '2027-03-10'); } }
  s.activity['2027-03-02'] = { outreach: 20, replies: 5 };
  const f = C.funnel(s, '2027-03-01', '2027-03-31');
  assert.equal(f.newContacts, 10); assert.equal(f.inbound, 4); assert.equal(f.meetingsBooked, 5); assert.equal(f.meetingsHeld, 4); assert.equal(f.proposals, 2); assert.equal(f.signed, 1);
  assert.equal(f.replyRate, 25);
  assert.equal(f.avgCycleDays, 9);
  const co = C.cohortConversion(s, { from: '2027-03-01', to: '2027-03-31' });
  assert.equal(co.rates.contactToMeeting.value, 50); assert.equal(co.rates.proposalToSign.value, 50);
  const src = C.sourceStats(s, '2027-03-01', '2027-03-31');
  assert.equal(src.find(x => x.source === 'LinkedIn').contacts, 6);
});

test('recommandations : règles transparentes et classement', () => {
  const { s, indiv } = baseState();
  Object.assign(s.settings.conversion, { leadToMeeting: 25, meetingHeld: 80, meetingToProposal: 50, proposalToSign: 40, averageBasket: 4500 });
  s.contacts.push({ id: 'late', firstName: 'Relance', nextActionDate: '2027-03-01' }); addOpp(s, 'late', { stage: 'interet' });
  addClient(s, indiv, { end: '2027-04-01' });
  const r = C.recommendations(s, REF);
  assert.ok(r.length >= 3);
  assert.ok(r.every(x => x.why && x.score === x.impact * 2 + x.urgency));
  const ids = r.map(x => x.id);
  assert.ok(ids.includes('relances_retard'));
  assert.ok(ids.includes('renouvellements'));
  assert.ok(ids.includes('pipeline'));
  for (let i = 1; i < r.length; i++) assert.ok(r[i - 1].score >= r[i].score);
});

test('base vide : aucun calcul ne plante', () => {
  const s = emptyState({ year: 2027 });
  assert.equal(C.pipeline(s).total, 0);
  assert.equal(C.treasury(s, REF), null);
  assert.equal(C.forecast12(s, REF).length, 12);
  assert.equal(C.reverseCalc(C.calcInputs(s, REF)).ok, false);
  assert.ok(Array.isArray(C.recommendations(s, REF)));
  assert.ok(Array.isArray(C.alerts(s, REF, {})));
  assert.equal(C.yearProgress(s, REF).objective, null);
  assert.deepEqual(validateState(s), []);
});

test('contrôle d\'intégrité des données', () => {
  const s = emptyState({ year: 2027 });
  s.contacts.push({ id: 'x' }, { id: 'x' });
  assert.ok(validateState(s).some(e => e.includes('double')));
  const s2 = emptyState(); s2.contracts.push({ id: 'k', contactId: 'absent' });
  assert.ok(validateState(s2).some(e => e.includes('introuvable')));
  const s3 = emptyState(); s3.meta.schemaVersion = 999;
  assert.ok(validateState(s3).some(e => e.includes('plus récente')));
  const h = hydrate({ meta: { schemaVersion: 1 }, settings: { year: 2027 } });
  assert.ok(Array.isArray(h.contacts) && h.settings.alerts.staleProposalDays === 7);
});
