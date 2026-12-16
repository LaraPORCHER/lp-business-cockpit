// Tests des règles de calcul de la version 2.0 (chantier 0) et de la migration du format 1 vers le format 2.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setToday, round2, clone } from '../../app/js/util.js';
import { emptyState, validateState, hydrate, migrate, needsMigration, SCHEMA_VERSION, syncInstallment } from '../../app/js/schema.js';
import * as C from '../../app/js/calc.js';
import { migrationReport, legacyMetrics, reportToMarkdown } from '../../app/js/report.js';
import { buildBackup, openBackup } from '../../app/js/backupfile.js';
import { buildV1Fixture } from '../fixtures/v1-fictif.mjs';

const REF = '2027-03-15';
setToday(REF);

function base() {
  const s = emptyState({ year: 2027 });
  const indiv = s.settings.offers.find(o => o.kind === 'individuel');
  Object.assign(indiv, { priceHT: 4500, durationMonths: 6, installments: 6, paymentMode: 'mensuel', hoursPerMonth: 4 });
  s.settings.objectives.annualCA = 120000;
  return { s, indiv };
}
function opp(s, contactId, o) {
  if (!s.contacts.some(c => c.id === contactId)) s.contacts.push({ id: contactId, firstName: contactId, firstContactDate: o.openedDate || '2027-03-01' });
  const x = { id: 'o_' + Math.random(), contactId, kind: 'nouvelle', status: 'ouverte', stage: 'identifie', stageDates: {}, openedDate: '2027-03-01', amount: null, probability: null, ...o };
  C.setStage(x, o.stage || 'identifie', o.date || x.openedDate);
  s.opportunities.push(x); return x;
}
function contract(s, contactId, offer, { amount = 4500, sign = '2027-01-01', start = '2027-01-01', end = '2027-06-30', n = 6, status = 'en_cours', activity = null } = {}) {
  if (!s.contacts.some(c => c.id === contactId)) s.contacts.push({ id: contactId, firstName: contactId });
  const k = { id: 'k_' + Math.random(), contactId, offerId: offer.id, amountHT: amount, tvaRate: 20, signDate: sign, startDate: start, endDate: end, paymentMode: 'mensuel', status, activity, installments: C.buildInstallments({ amountHT: amount, tvaRate: 20, startDate: start, mode: 'mensuel', count: n }) };
  s.contracts.push(k); return k;
}
const pay = (k, idx, amountTTC, date) => { const i = k.installments[idx]; i.payments = (i.payments || []).concat([{ date: date || i.dueDate, amountTTC }]); syncInstallment(i, k); return i; };

// ---------- 0.1 Prévisionnel ----------
test('0.1 : 4 500 € démarrant en octobre en 6 mensualités = 2 250 € sur l\'exercice, 2 250 € reportés', () => {
  const { s, indiv } = base();
  const k = contract(s, 'signee', indiv, { sign: '2027-09-20', start: '2027-10-01', end: '2028-03-31' });
  const ys = C.yearSummary(s, { ref: REF });
  assert.equal(ys.signedHT, 4500);
  assert.equal(ys.securedHT, 2250);
  assert.equal(ys.deferredHT, 2250);
  assert.equal(k.installments.length, 6);
});

test('0.1 : une opportunité ne compte que pour la part de son échéancier probable dans l\'exercice, pondérée', () => {
  const { s, indiv } = base();
  opp(s, 'prospect', { stage: 'proposition', offerId: indiv.id, probability: 50, expectedSignDate: '2027-09-20', expectedStartDate: '2027-10-01' });
  const ys = C.yearSummary(s, { ref: REF });
  assert.equal(ys.pipelineGross, 4500);
  assert.equal(ys.pipelineWeighted, 2250);
  assert.equal(ys.pipelineInYearGross, 2250);
  assert.equal(ys.pipelineInYearWeighted, 1125);
  assert.equal(ys.pipelineDeferredWeighted, 1125);
  assert.equal(ys.forecast, 1125, 'prévision = sécurisé (0) + part pondérée de l\'exercice');
  assert.equal(C.yearProgress(s, REF).forecast, 1125);
});

test('0.1 : dates manquantes estimées (cycle + délai de démarrage), date dépassée ramenée à aujourd\'hui', () => {
  const { s, indiv } = base();
  s.settings.forecast = { defaultCycleDays: 30, defaultStartDelayDays: 10 };
  const o = opp(s, 'p', { stage: 'interet', offerId: indiv.id, openedDate: '2027-03-01' });
  const sc = C.oppSchedule(s, o, REF);
  assert.equal(sc.signDate, '2027-03-31'); assert.equal(sc.startDate, '2027-04-10');
  assert.ok(sc.estimated.sign && sc.estimated.start);
  o.expectedSignDate = '2027-02-01';
  const sc2 = C.oppSchedule(s, o, REF);
  assert.equal(sc2.signDate, REF); assert.equal(sc2.estimated.overdue, true);
});

test('0.1 : pas de double comptage entre contrat signé et opportunité gagnée', () => {
  const { s, indiv } = base();
  const k = contract(s, 'c1', indiv, { sign: '2027-02-01', start: '2027-02-01' });
  opp(s, 'c1', { stage: 'signe', offerId: indiv.id, contractId: k.id });
  const ys = C.yearSummary(s, { ref: REF });
  assert.equal(ys.pipelineGross, 0);
  assert.equal(ys.forecast, ys.securedHT);
});

// ---------- 0.2 Conversions ----------
test('0.2 : conversions par cohorte jamais supérieures à 100 %, même en sautant des étapes ou à cheval sur deux périodes', () => {
  const { s } = base();
  // Proposition en mars, signature en avril : sur avril seul, l'ancien calcul donnait 1 signature pour 0 proposition
  opp(s, 'a', { stage: 'proposition', openedDate: '2027-03-01', date: '2027-03-20' });
  C.setStage(s.opportunities[0], 'signe', '2027-04-02');
  opp(s, 'b', { stage: 'signe', openedDate: '2027-03-05', date: '2027-03-06' }); // étapes sautées
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const st = ['identifie', 'relation', 'interet', 'rdv_planifie', 'rdv_realise', 'proposition', 'reflexion', 'signe', 'non_signe'];
  for (let i = 0; i < 300; i++) { const d = `2027-0${1 + Math.floor(rnd() * 3)}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`; opp(s, 'r' + i, { stage: st[Math.floor(rnd() * st.length)], openedDate: d, date: d }); }
  for (const [from, to] of [['2027-01-01', '2027-01-31'], ['2027-03-01', '2027-03-31'], ['2027-04-01', '2027-04-30'], ['2027-01-01', '2027-12-31']]) {
    const co = C.cohortConversion(s, { from, to });
    for (const [k, r] of Object.entries(co.rates)) if (r && r.value !== null) assert.ok(r.value >= 0 && r.value <= 100, `${k} = ${r.value} sur ${from}`);
  }
  const april = C.cohortConversion(s, { from: '2027-03-01', to: '2027-03-31' });
  assert.ok(april.rates.proposalToSign.value <= 100);
});

test('0.2 : fiabilité selon l\'échantillon (5 et 15 cas) et cohorte en cours', () => {
  assert.equal(C.reliability(4), 'insuffisant');
  assert.equal(C.reliability(5), 'indicatif');
  assert.equal(C.reliability(14), 'indicatif');
  assert.equal(C.reliability(15), 'exploitable');
  const { s } = base();
  for (let i = 0; i < 6; i++) opp(s, 'x' + i, { stage: i < 2 ? 'signe' : 'proposition' });
  const co = C.cohortConversion(s, { from: '2027-03-01', to: '2027-03-31' });
  assert.equal(co.rates.proposalToSign.den, 6); assert.equal(co.rates.proposalToSign.level, 'indicatif');
  assert.equal(co.inProgress, true, '4 opportunités sur 6 encore ouvertes');
  const obs = C.observedRates(s, REF);
  assert.equal(obs.proposalToSign, round2(2 / 6 * 100));
  assert.equal(obs.meetingHeld, round2(6 / 6 * 100));
});

test('0.2 : renouvellements exclus des conversions d\'acquisition, filtres par activité et source', () => {
  const { s, indiv } = base();
  opp(s, 'n', { stage: 'signe', offerId: indiv.id, source: 'LinkedIn' });
  opp(s, 'r', { stage: 'proposition', offerId: indiv.id, kind: 'renouvellement', source: 'Recommandations' });
  const co = C.cohortConversion(s, { from: '2027-03-01', to: '2027-03-31' });
  assert.equal(co.opportunities, 1);
  assert.equal(C.cohortConversion(s, { from: '2027-03-01', to: '2027-03-31', includeRenewals: true }).opportunities, 2);
  assert.equal(C.cohortConversion(s, { from: '2027-03-01', to: '2027-03-31', activity: 'entreprises' }).opportunities, 0);
  const li = C.cohortConversion(s, { from: '2027-03-01', to: '2027-03-31', source: 'LinkedIn' });
  assert.equal(li.opportunities, 1); assert.equal(li.rates.contactToMeeting.den, 0);
  assert.equal(C.cohortConversion(s, { from: '2027-03-01', to: '2027-03-31', activity: 'individuel' }).rates.contactToMeeting, null, 'non calculable par activité');
});

// ---------- 0.3 Calculateur ----------
test('0.3 : part encaissable d\'une signature selon la date, date limite utile, objectif hors d\'atteinte', () => {
  const { s, indiv } = base();
  s.settings.forecast = { defaultCycleDays: 30, defaultStartDelayDays: 15 };
  const early = C.inYearRatio(s, { activity: 'individuel', ref: '2027-01-04' });
  const late = C.inYearRatio(s, { activity: 'individuel', ref: '2027-09-01' });
  assert.ok(early.ratio > late.ratio, `${early.ratio} > ${late.ratio}`);
  assert.equal(late.deadline, '2027-12-16');
  assert.ok(late.ratio > 0 && late.ratio < 1);
  const none = C.inYearRatio(s, { activity: 'individuel', ref: '2027-12-01' });
  assert.equal(none.ratio, 0);
  const rc = C.reverseCalc({ objective: 10000, basket: 4500, leadToMeeting: 50, meetingHeld: 100, meetingToProposal: 100, proposalToSign: 50, weeks: 4, ratio: 0 });
  assert.equal(rc.unreachable, true);
  const half = C.reverseCalc({ objective: 9000, basket: 4500, leadToMeeting: 50, meetingHeld: 100, meetingToProposal: 100, proposalToSign: 50, weeks: 10, ratio: 0.5 });
  assert.equal(half.clients, 4, 'une signature ne rapporte que la moitié de son montant dans l\'exercice');
  assert.equal(indiv.activity, 'individuel');
});

test('0.3 : calculateur par activité (objectif, sécurisé, panier, semaines travaillées, capacité)', () => {
  const { s, indiv } = base();
  s.settings.activityTargets.individuel = { ...s.settings.activityTargets.individuel, annualCA: 50000, leadToMeeting: 30, meetingHeld: 80, meetingToProposal: 70, proposalToSign: 50 };
  s.settings.capacity.maxIndividual = 10;
  contract(s, 'c1', indiv, { sign: '2027-01-01', start: '2027-01-01' });
  const plan = C.activityPlan(s, 'individuel', REF);
  assert.equal(plan.inputs.objective, 50000);
  assert.equal(plan.inputs.secured, 4500);
  assert.equal(plan.inputs.basket, 4500, 'panier observé sur les contrats de l\'activité');
  assert.ok(plan.result.ok && plan.result.clients > 0);
  assert.equal(plan.capacity.known, true);
  s.settings.work.weeksOffPerYear = 26;
  assert.ok(C.workedWeeks(s, REF) < C.weeksRemaining(s, REF) * 0.6);
});

// ---------- 0.4 Vérifications complémentaires ----------
test('0.4 : paiement partiel, complément et solde volontaire', () => {
  const { s, indiv } = base();
  const k = contract(s, 'c', indiv, { sign: '2027-01-01', start: '2027-01-01', amount: 3000, n: 1, end: '2027-01-31' });
  const i = pay(k, 0, 1000, '2027-01-10');
  assert.equal(i.paidAt, null); assert.equal(C.installmentState(i), 'partiel');
  assert.equal(C.remainingTTC({ ...i, rate: 20 }), 2600);
  assert.equal(C.latePayments(s, REF).length, 1);
  assert.equal(C.finance(s, '2027-01-01', '2027-12-31').collectedTTC, 1000);
  assert.equal(C.forecast12(s, REF)[0].expectedTTC, 2600, 'le solde reste attendu');
  pay(k, 0, 2600, '2027-02-01');
  assert.equal(k.installments[0].paidAt, '2027-02-01'); assert.equal(C.latePayments(s, REF).length, 0);
  const k2 = contract(s, 'd', indiv, { sign: '2027-01-01', start: '2027-01-01', amount: 1000, n: 1, end: '2027-01-31' });
  k2.installments[0].settled = true; pay(k2, 0, 1100);
  assert.ok(k2.installments[0].paidAt, 'écart accepté : échéance soldée');
});

test('0.4 : contrat suspendu sorti du CA sécurisé et des encaissements prévus, part encaissée conservée', () => {
  const { s, indiv } = base();
  const k = contract(s, 'c', indiv, { sign: '2027-01-01', start: '2027-01-01', status: 'suspendu' });
  pay(k, 0, 900);
  const f = C.finance(s, '2027-01-01', '2027-12-31');
  assert.equal(f.securedHT, 750); assert.equal(f.suspendedHT, 3750); assert.equal(f.collectedTTC, 900);
  assert.equal(C.forecast12(s, REF).reduce((a, r) => a + r.expectedTTC, 0), 0);
  assert.equal(C.latePayments(s, REF).length, 0);
  assert.equal(C.capacity(s, REF).individual, 0);
});

test('0.4 : règle de couverture unique pour l\'alerte et la recommandation', () => {
  const { s, indiv } = base();
  Object.assign(s.settings.conversion, { leadToMeeting: 30, meetingHeld: 80, meetingToProposal: 60, proposalToSign: 40, averageBasket: 4500 });
  s.settings.objectives.annualCA = 20000;
  s.settings.alerts.pipelineCoverage = 1.2;
  // Pipeline pondéré dans l'exercice : 6 x 4 500 x 80 % = 21 600 pour 20 000 restant : couverture 1,08 < 1,2
  for (let i = 0; i < 6; i++) opp(s, 'p' + i, { stage: 'proposition', offerId: indiv.id, probability: 80, expectedSignDate: '2027-04-01', expectedStartDate: '2027-04-15' });
  const cov = C.coverage(s, REF);
  assert.equal(cov.ratio, 1.08); assert.equal(cov.ok, false);
  assert.ok(C.recommendations(s, REF).some(r => r.id === 'pipeline'));
  assert.ok(C.alerts(s, REF, { folder: 'x', status: 'ok' }).some(a => a.text.includes('Pipeline insuffisant')));
  s.settings.alerts.pipelineCoverage = 1;
  assert.equal(C.coverage(s, REF).ok, true);
  assert.ok(!C.recommendations(s, REF).some(r => r.id === 'pipeline'));
  assert.ok(!C.alerts(s, REF, { folder: 'x', status: 'ok' }).some(a => a.text.includes('Pipeline insuffisant')));
});

test('0.4 : mouvement prévu et réel, doublon détecté ; TVA réel simplifié jamais à 0 implicite', () => {
  const { s } = base();
  s.movements.push({ id: 'p', kind: 'urssaf', status: 'prevu', date: '2027-03-20', amount: 500 });
  const reel = { id: 'r', kind: 'urssaf', status: 'reel', date: '2027-03-18', amount: 480 };
  assert.deepEqual(C.plannedTwins(s, reel).map(m => m.id), ['p']);
  assert.deepEqual(C.plannedTwins(s, { ...reel, kind: 'tva' }), []);
  s.settings.tva.regime = 'reel_simplifie';
  const rows = C.forecast12(s, REF);
  assert.ok(rows.find(r => r.key === '2027-07').tvaToEnter);
  assert.ok(rows.find(r => r.key === '2027-12').tvaToEnter);
  assert.ok(C.alerts(s, REF, { folder: 'x', status: 'ok' }).some(a => a.text.includes('acomptes de TVA')));
  s.movements.push({ id: 't', kind: 'tva', status: 'prevu', date: '2027-07-15', amount: 800 });
  assert.equal(C.forecast12(s, REF).find(r => r.key === '2027-07').tvaToEnter, false);
});

test('0.4 : objectifs mensuels ajustés à la main, reste réparti sur les autres mois ; exercices archivés', () => {
  const { s } = base();
  s.settings.objectives.annualCA = 120000; s.settings.objectives.monthly = [null, null, null, null, null, null, null, 2000, null, null, null, null];
  assert.equal(C.monthlyObjective(s, '2027-08'), 2000);
  assert.equal(C.monthlyObjective(s, '2027-01'), round2(118000 / 11));
  s.settings.yearArchive['2026'] = { objectives: { annualCA: 60000 }, activityTargets: { individuel: { annualCA: 40000 } } };
  assert.equal(C.annualObjective(s, 2026), 60000);
  assert.equal(C.annualObjective(s, 2026, 'individuel'), 40000);
  assert.equal(C.monthlyObjective(s, '2028-01'), null);
});

test('Activités : rattachement par défaut des offres, modifiable par contrat ; consolidation sans double comptage', () => {
  const { s, indiv } = base();
  const form = s.settings.offers.find(o => o.kind === 'formation');
  assert.equal(form.activity, 'entreprises');
  assert.equal(s.settings.offers.find(o => o.kind === 'collectif').activity, 'pepites');
  contract(s, 'e', form, { amount: 2000, n: 1, sign: '2027-02-01', start: '2027-02-01', end: '2027-02-01' });
  contract(s, 'i', form, { amount: 1000, n: 1, sign: '2027-02-01', start: '2027-02-01', end: '2027-02-01', activity: 'complementaires' });
  contract(s, 'j', indiv, { sign: '2027-02-01', start: '2027-02-01' });
  const by = a => C.yearSummary(s, { activity: a, ref: REF }).securedHT;
  assert.equal(by('entreprises'), 2000); assert.equal(by('complementaires'), 1000); assert.equal(by('individuel'), 4500);
  assert.equal(by('entreprises') + by('complementaires') + by('individuel') + by('pepites'), C.yearSummary(s, { ref: REF }).securedHT);
  const src = C.sourceStats(s, '2027-01-01', '2027-12-31');
  assert.equal(round2(src.reduce((a, r) => a + r.signedHT, 0)), 7500, 'chaque euro signé attribué à une seule source');
});

test('Cohortes Pépites : remplissage, minimum et alerte avant démarrage', () => {
  const { s } = base();
  const col = s.settings.offers.find(o => o.kind === 'collectif');
  s.cohorts.push({ id: 'coh', name: 'Printemps', startDate: '2027-04-10', endDate: '2027-10-10', minParticipants: 5, maxParticipants: 10 });
  for (let i = 0; i < 3; i++) { const k = contract(s, 'p' + i, col, { amount: 1500, start: '2027-04-10', sign: '2027-03-01' }); k.cohortId = 'coh'; }
  const st = C.cohortStats(s, s.cohorts[0], REF);
  assert.equal(st.participants, 3); assert.equal(st.free, 7); assert.equal(st.belowMin, true); assert.equal(st.status, 'a_venir');
  assert.ok(C.alerts(s, REF, { folder: 'x', status: 'ok' }).some(a => a.text.includes('Printemps')));
  assert.equal(C.activityCapacity(s, 'pepites', REF).available, 7);
});

// ---------- Migration du format 1 vers le format 2 ----------
test('Migration 1 vers 2 : aucune perte, chaque contrat relié à une opportunité, pipeline et encaissements identiques', () => {
  const v1 = buildV1Fixture();
  const before = clone(v1);
  assert.ok(needsMigration(v1));
  assert.deepEqual(validateState(v1), [], 'une sauvegarde v1 doit rester valide');
  const v2 = hydrate(migrate(clone(v1)));
  assert.equal(v2.meta.schemaVersion, SCHEMA_VERSION);
  assert.deepEqual(validateState(v2), []);
  assert.equal(v2.contacts.length, before.contacts.length);
  assert.equal(v2.contracts.length, before.contracts.length);
  for (const k of v2.contracts) { const o = v2.opportunities.find(x => x.id === k.opportunityId); assert.ok(o, `contrat ${k.id} sans opportunité`); assert.equal(o.contractId, k.id); assert.equal(o.status, 'gagnee'); }
  const by = id => v2.opportunities.filter(o => o.contactId === id);
  assert.equal(by('ct_prospect').length, 0, 'un simple prospect reste un contact sans affaire');
  assert.equal(by('ct_offre').length, 1);
  assert.equal(by('ct_prop')[0].stage, 'proposition'); assert.equal(by('ct_prop')[0].amount, 7000);
  assert.equal(by('ct_deux').length, 2); assert.deepEqual(by('ct_deux').map(o => o.kind).sort(), ['nouvelle', 'renouvellement']);
  const renew = by('ct_renouv');
  assert.equal(renew.length, 2); assert.ok(renew.some(o => o.kind === 'renouvellement' && o.status === 'ouverte' && o.stage === 'interet'));
  assert.equal(by('ct_perdu')[0].status, 'perdue');
  const reac = v2.contacts.find(c => c.id === 'ct_reac');
  assert.equal(reac.relationStatus, 'a_reactiver'); assert.equal(reac.reactivationDate, '2027-02-01');
  assert.equal(by('ct_reac')[0].status, 'perdue');
  assert.equal(by('ct_reac_vide').length, 0);
  assert.equal(by('ct_signe_sans')[0].status, 'gagnee');
  assert.ok(v2.contacts.every(c => c.legacyV1 && c.stage === undefined), 'anciens champs conservés dans legacyV1');
  assert.equal(v2.contacts.find(c => c.id === 'ct_prop').sector, 'Métier fictif');
  assert.equal(v2.cohorts.length, 1); assert.equal(v2.cohorts[0].name, 'Pépites hiver');
  assert.ok(v2.contracts.filter(k => k.offerId === 'off_col').every(k => k.cohortId === v2.cohorts[0].id));
  assert.equal(v2.settings.offers.find(o => o.id === 'off_for').activity, 'entreprises');
  assert.equal(v2.settings.alerts.pipelineCoverage, 1.2);
  assert.ok(v2.opportunities.filter(o => o.contactId === 'ct_supprime').every(o => o.deletedAt), 'contact supprimé : affaires en corbeille');
  // Encaissements identiques, paiement partiel détecté
  const part = v2.contracts.find(k => k.id === 'k_partiel').installments[0];
  assert.equal(part.paidAt, null); assert.equal(part.paidTTC, 1000); assert.equal(part.payments.length, 1);
  const lm = legacyMetrics(before, 2026); const ys = C.yearSummary(v2, { year: 2026, ref: '2026-12-14' });
  assert.equal(ys.signedHT, lm.signedHT);
  assert.equal(ys.invoicedHT, lm.invoicedHT);
  assert.equal(round2(C.paymentsBetween(v2, '2026-01-01', '2026-12-31').reduce((a, p) => a + p.amountTTC, 0)), lm.collectedTTC);
  assert.equal(ys.pipelineGross, lm.pipelineTotal);
});

test('Migration 1 vers 2 : rapport de contrôle, écarts expliqués, migration rejouable sans effet', () => {
  const v1 = buildV1Fixture();
  const v2 = hydrate(migrate(clone(v1)));
  const r = migrationReport(v1, v2, { ref: '2026-12-14' });
  assert.equal(r.ok, true, JSON.stringify(r.money.filter(m => !m.ok)));
  assert.ok(r.counts.every(c => c.ok));
  const sec = r.money.find(m => m.label.startsWith('CA sécurisé'));
  assert.ok(sec.diff < 0 && sec.explain.includes('suspendu'));
  assert.equal(r.partials.length, 1);
  assert.ok(r.notes.some(n => n.includes('opportunité')));
  const md = reportToMarkdown(r);
  assert.ok(md.includes('Rapport de migration') && md.includes('Paiements partiels'));
  assert.equal(needsMigration(v2), false);
  assert.deepEqual(hydrate(migrate(clone(v2))).opportunities.length, v2.opportunities.length);
});

test('Migration : une ancienne sauvegarde (format 1) se restaure et se migre, rapport fourni', async () => {
  const v1 = buildV1Fixture();
  const text = await buildBackup(v1);
  const res = await openBackup(text);
  assert.equal(res.migrated, true);
  assert.equal(res.state.meta.schemaVersion, 2);
  assert.ok(res.report && res.report.ok);
  assert.equal(res.state.opportunities.filter(o => !o.deletedAt).length, res.report.opportunities);
  const again = await openBackup(await buildBackup(res.state));
  assert.equal(again.migrated, false);
  assert.equal(again.state.opportunities.length, res.state.opportunities.length);
});

test('Performances : 3 000 contacts et 600 contrats calculés rapidement', () => {
  const { s, indiv } = base();
  for (let i = 0; i < 3000; i++) { s.contacts.push({ id: 'c' + i, firstName: 'C' + i, firstContactDate: '2027-01-' + String(1 + (i % 28)).padStart(2, '0'), source: ['LinkedIn', 'Recommandations', 'Partenariats'][i % 3], nextActionDate: i % 5 ? null : '2027-03-' + String(1 + (i % 28)).padStart(2, '0') }); if (i % 3 === 0) opp(s, 'c' + i, { stage: ['interet', 'rdv_planifie', 'proposition', 'non_signe'][i % 4], offerId: indiv.id, openedDate: '2027-01-15' }); }
  for (let i = 0; i < 600; i++) contract(s, 'c' + i, indiv, { sign: '2026-12-01', start: '2027-01-01' });
  const t0 = performance.now();
  C.yearSummary(s, { ref: REF }); C.recommendations(s, REF); C.forecast12(s, REF); C.cohortConversion(s, { from: '2026-03-15', to: REF }); C.alerts(s, REF, {}); C.followups(s, REF);
  const ms = performance.now() - t0;
  assert.ok(ms < 1500, `${Math.round(ms)} ms`);
  console.log(`  calculs complets sur 3 000 contacts / 600 contrats : ${Math.round(ms)} ms`);
});
