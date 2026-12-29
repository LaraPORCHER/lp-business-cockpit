// Données de démonstration FICTIVES, stockées dans une base séparée. Aucune donnée réelle.
import { store } from './store.js';
import { emptyState, migrate, hydrate } from './schema.js';
import { uid, today, addDays, addMonths, ttc } from './util.js';
import { setStage, buildInstallments, syncInstallment } from './calc.js';

export function buildDemoState(ref = today()) {
  const st = emptyState({ demo: true });
  st.meta.onboarded = true;
  const s = st.settings;
  Object.assign(s.objectives, { annualCA: 90000, weeklyLeads: 5, weeklyOutreach: 15, weeklyMeetings: 2 });
  Object.assign(s.conversion, { leadToMeeting: 30, meetingHeld: 85, meetingToProposal: 60, proposalToSign: 45, averageBasket: null });
  Object.assign(s.capacity, { maxIndividual: 10, maxHoursWeek: 25 });
  Object.assign(s.treasury, { openingBalance: 12000, openingDate: addDays(ref, -60) });
  s.drawings.monthlyPlanned = 2200;
  const prices = { individuel: [4000, 6, 12, 6], collectif: [1500, 6, 12, 8], formation: [2400, 1, 2, 10], entreprise: [7500, 4, 8, 6], ecole: [900, 1, 1, 4], atelier: [600, 1, 1, 3] };
  s.offers.forEach(o => { const p = prices[o.kind]; if (p) Object.assign(o, { priceHT: p[0], durationMonths: p[1], sessions: p[2], hoursPerMonth: p[3], paymentMode: p[1] > 1 ? 'mensuel' : 'comptant', installments: p[1] > 1 ? p[1] : 1 }); });
  const off = k => s.offers.find(o => o.kind === k);
  const people = [
    ['Camille', 'Exemple', 'Atelier Fictif', 'Architecte d\'intérieur', 'Recommandations', 'entrant'],
    ['Julien', 'Démo', 'Conseil Imaginaire', 'Consultant RH', 'LinkedIn', 'sortant'],
    ['Sophie', 'Fictive', 'Studio Test', 'Graphiste', 'Clubs d\'entreprise', 'entrant'],
    ['Thomas', 'Exemple', 'Bureau Modèle', 'Expert en assurance', 'Événements', 'sortant'],
    ['Nadia', 'Démo', 'Cabinet Fictif', 'Avocate', 'Recommandations', 'entrant'],
    ['Paul', 'Fictif', 'Agence Test', 'Agent immobilier', 'LinkedIn', 'sortant'],
    ['Léa', 'Exemple', 'Société Exemple', 'Coach sportive', 'Instagram', 'entrant'],
    ['Marc', 'Démo', 'Entreprise Fictive SA', 'Directeur commercial', 'Partenariats', 'sortant'],
    ['Inès', 'Fictive', 'Boutique Modèle', 'Commerçante', 'Site Internet', 'entrant'],
    ['Hugo', 'Exemple', 'Atelier Démo', 'Artisan', 'Clubs d\'entreprise', 'sortant'],
    ['Claire', 'Fictive', 'Conseil Test', 'Formatrice', 'Emailing', 'entrant'],
    ['Antoine', 'Démo', 'Groupe Imaginaire', 'Dirigeant PME', 'Recommandations', 'entrant'],
    ['Emma', 'Exemple', 'Studio Fictif', 'Photographe', 'LinkedIn', 'sortant'],
    ['Louis', 'Fictif', 'Cabinet Exemple', 'Expert-comptable', 'Événements', 'sortant'],
    ['Sarah', 'Démo', 'Agence Modèle', 'Consultante marketing', 'Recommandations', 'entrant'],
    ['Nicolas', 'Exemple', 'Société Test', 'Courtier', 'LinkedIn', 'sortant'],
  ];
  const stages = ['signe', 'signe', 'signe', 'signe', 'signe', 'proposition', 'reflexion', 'rdv_planifie', 'rdv_realise', 'interet', 'relation', 'identifie', 'signe', 'non_signe', 'reactiver', 'interet'];
  const ages = [200, 170, 150, 120, 95, 40, 32, 12, 20, 9, 6, 2, 60, 80, 150, 3];
  const nexts = [null, null, null, null, null, -3, 0, 2, 1, 4, -1, 1, null, null, 5, null];
  people.forEach((p, i) => {
    const first = addDays(ref, -ages[i]);
    const c = { id: uid('ct'), firstName: p[0], lastName: p[1], company: p[2], activity: p[3], email: `${p[0].toLowerCase()}@exemple${i}.invalid`, phone: '', source: p[4], direction: p[5], firstContactDate: first, need: 'Besoin fictif : structurer sa démarche commerciale', offerId: (i % 5 === 3 ? off('entreprise') : i % 4 === 2 ? off('collectif') : off('individuel')).id, amount: null, probability: null, maturity: ['Froid', 'Tiède', 'Chaud'][i % 3], stage: 'identifie', nextAction: nexts[i] === null ? '' : ['Relancer par message', 'Envoyer la proposition', 'Préparer le RDV découverte', 'Appeler'][i % 4], nextActionDate: nexts[i] === null ? null : addDays(ref, nexts[i]), history: [{ id: uid('h'), date: first, type: 'Message', text: 'Premier échange (fictif)' }], notes: 'DONNÉE FICTIVE DE DÉMONSTRATION', createdAt: new Date().toISOString(), stageDates: {} };
    const path = ['identifie', 'relation', 'interet', 'rdv_planifie', 'rdv_realise', 'proposition', 'reflexion', 'signe'];
    const target = stages[i]; const ti = path.indexOf(target);
    if (ti >= 0) path.slice(0, ti + 1).forEach((stg, j) => setStage(c, stg, addDays(first, Math.min(ages[i] - 1, j * 4))));
    else { ['identifie', 'relation', 'interet', 'rdv_planifie', 'rdv_realise'].forEach((stg, j) => setStage(c, stg, addDays(first, j * 4))); setStage(c, target, addDays(first, 25)); }
    if (i === 6) c.probability = 70;
    st.contacts.push(c);
    if (target === 'signe') {
      const o = C_offer(st, c.offerId);
      const start = addDays(first, 14);
      const amount = o.kind === 'collectif' ? [1500, 1300, 1700][i % 3] : o.priceHT;
      const inst = buildInstallments({ amountHT: amount, tvaRate: 20, startDate: start, mode: o.paymentMode, count: o.installments });
      inst.forEach(x => { if (x.dueDate < ref && !(i === 3 && x.dueDate > addDays(ref, -20))) { x.invoicedAt = x.dueDate; x.paidAt = addDays(x.dueDate, 2) < ref ? addDays(x.dueDate, 2) : x.dueDate; x.paidTTC = ttc(x.amountHT, 20); x.payments = [{ id: uid('pay'), date: x.paidAt, amountTTC: x.paidTTC }]; } });
      st.contracts.push({ id: uid('ctr'), contactId: c.id, offerId: o.id, amountHT: amount, tvaRate: 20, signDate: c.stageDates.signe, startDate: start, endDate: addDays(addMonths(start, o.durationMonths || 1), -1), paymentMode: o.paymentMode, installmentsCount: inst.length, sessionsPlanned: o.sessions, sessionsDone: Math.min(o.sessions || 0, Math.max(0, Math.floor((ages[i] - 14) / 15))), nextSession: addDays(ref, (i % 6) + 1), status: 'en_cours', groupName: o.kind === 'collectif' ? 'Pépites démo' : '', notes: 'Contrat fictif', installments: inst, createdAt: new Date().toISOString() });
    }
  });
  const rec = (label, category, amountTTC, tvaRate, frequency, kind = 'fixe') => st.recurring.push({ id: uid('rec'), label, category, amountTTC, tvaRate, frequency, kind, startDate: addMonths(ref.slice(0, 8) + '05', -6), endDate: null });
  rec('Logiciels (exemple)', 'Logiciels et abonnements', 60, 20, 'mensuel');
  rec('Téléphone et Internet (exemple)', 'Téléphone et Internet', 45, 20, 'mensuel');
  rec('Assurance RC Pro (exemple)', 'Assurances', 420, 0, 'annuel');
  rec('Expert-comptable (exemple)', 'Honoraires (expert-comptable...)', 180, 20, 'mensuel');
  st.expenses.push({ id: uid('dep'), date: addDays(ref, -18), label: 'Location de salle (exemple)', category: 'Location de salle', kind: 'variable', amountTTC: 240, tvaRate: 20 });
  st.expenses.push({ id: uid('dep'), date: addDays(ref, -40), label: 'Déplacement client (exemple)', category: 'Déplacements', kind: 'variable', amountTTC: 85, tvaRate: 0 });
  for (let m = 1; m <= 2; m++) st.movements.push({ id: uid('mvt'), kind: 'prelevement', status: 'reel', date: addDays(ref, -30 * m + 3), amount: 2200, label: 'Prélèvement (exemple)' });
  st.movements.push({ id: uid('mvt'), kind: 'urssaf', status: 'reel', date: addDays(ref, -25), amount: 950, label: 'URSSAF (exemple)' });
  st.movements.push({ id: uid('mvt'), kind: 'urssaf', status: 'prevu', date: addDays(ref, 10), amount: 950, label: 'URSSAF prévue (exemple)' });
  const act = (title, category, d, priority, impact, status = 'a_faire') => st.actions.push({ id: uid('act'), title, category, dueDate: addDays(ref, d), priority, impact, status, estMinutes: 45, objective: '', createdAt: new Date().toISOString() });
  act('Publier un témoignage client (exemple)', 'acquisition', 1, 2, 2);
  act('Contacter 3 partenaires prescripteurs (exemple)', 'acquisition', 2, 3, 3);
  act('Mettre à jour la page de vente (exemple)', 'structuration', 4, 2, 2);
  act('Préparer la déclaration de TVA (exemple)', 'admin', 3, 2, 1);
  for (let d = 0; d < 10; d++) st.activity[addDays(ref, -d)] = { outreach: (d * 7) % 5, replies: d % 3 === 0 ? 1 : 0 };
  // Les données ci-dessus sont décrites au format 1 puis converties par la migration officielle :
  // la démonstration exerce ainsi le même chemin que les données réelles.
  st.meta.schemaVersion = 1; delete st.opportunities; delete st.cohorts;
  const v2 = hydrate(migrate(st));
  return enrichV2(v2, ref);
}

// Éléments propres à la version 2 (fictifs) : objectifs par activité, cohortes, renouvellement, paiement partiel, dates prévues
function enrichV2(st, ref) {
  const s = st.settings; archiveDemo(s);
  Object.assign(s.activityTargets.individuel, { annualCA: 52000 });
  Object.assign(s.activityTargets.entreprises, { annualCA: 21000 });
  Object.assign(s.activityTargets.pepites, { annualCA: 12000 });
  Object.assign(s.activityTargets.complementaires, { annualCA: 5000 });
  s.work.weeksOffPerYear = 6;
  const co = st.cohorts.find(c => c.name === 'Pépites démo');
  if (co) Object.assign(co, { minParticipants: 3, maxParticipants: 8, notes: 'Cohorte fictive' });
  const next = { id: uid('coh'), name: 'Pépites démo printemps', startDate: addDays(ref, 40), endDate: addDays(addMonths(addDays(ref, 40), 6), -1), minParticipants: 4, maxParticipants: 8, notes: 'Cohorte fictive à remplir', createdAt: new Date().toISOString() };
  st.cohorts.push(next);
  const open = st.opportunities.filter(o => o.status === 'ouverte');
  open.forEach((o, i) => { if (i % 2 === 0) { o.expectedSignDate = addDays(ref, 10 + i * 6); o.expectedStartDate = addDays(ref, 25 + i * 6); } });
  const pepOffer = s.offers.find(o => o.kind === 'collectif');
  const inter = open.find(o => o.stage === 'interet');
  if (inter && pepOffer) Object.assign(inter, { offerId: pepOffer.id, cohortId: next.id, notes: 'Intéressée par la prochaine cohorte (fictif)' });
  // Renouvellement en discussion pour un client
  const client = st.contacts.find(c => st.contracts.some(k => k.contactId === c.id));
  if (client) {
    const k = st.contracts.find(x => x.contactId === client.id);
    const o = { id: uid('opp'), contactId: client.id, kind: 'renouvellement', offerId: k.offerId, activity: null, source: client.source, stage: 'identifie', status: 'ouverte', amount: null, probability: null, expectedSignDate: addDays(ref, 20), expectedStartDate: addDays(ref, 35), paymentMode: null, installmentsCount: null, stageDates: {}, openedDate: addDays(ref, -10), closedDate: null, lostReason: '', contractId: null, cohortId: null, notes: 'Suite d\'accompagnement (fictif)', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    setStage(o, 'proposition', addDays(ref, -4)); st.opportunities.push(o); k.renewalHandled = true;
  }
  // Historique fictif : deux anciens clients, pour consulter les années précédentes
  [['Alice', 'Exemple', 'Atelier Ancien', 'individuel', 620], ['Victor', 'Démo', 'Bureau Passé', 'entreprise', 480]].forEach(([firstName, lastName, company, kind, age]) => {
    const of = s.offers.find(o => o.kind === kind); if (!of) return;
    const sign = addDays(ref, -age), start = addDays(sign, 14), at = new Date().toISOString();
    const inst = buildInstallments({ amountHT: of.priceHT, tvaRate: 20, startDate: start, mode: of.paymentMode, count: of.installments });
    inst.forEach(x => { x.invoicedAt = x.dueDate; x.payments = [{ id: uid('pay'), date: x.dueDate, amountTTC: ttc(x.amountHT, 20) }]; x.paidAt = x.dueDate; x.paidTTC = ttc(x.amountHT, 20); });
    const c = { ...JSON.parse(JSON.stringify(st.contacts[0])), id: uid('ct'), firstName, lastName, company, email: `contact@${kind}-ancien.invalid`, firstContactDate: addDays(sign, -30), nextAction: '', nextActionDate: null, history: [], maturity: '' };
    const o = { ...JSON.parse(JSON.stringify(st.opportunities[0])), id: uid('opp'), contactId: c.id, kind: 'nouvelle', offerId: of.id, activity: null, source: c.source, amount: of.priceHT, probability: null, stageDates: {}, openedDate: addDays(sign, -30), closedDate: null, cohortId: null, notes: '' };
    setStage(o, 'signe', sign);
    const k = { id: uid('ctr'), contactId: c.id, opportunityId: o.id, offerId: of.id, activity: null, cohortId: null, amountHT: of.priceHT, tvaRate: 20, signDate: sign, startDate: start, endDate: addDays(addMonths(start, of.durationMonths || 1), -1), paymentMode: of.paymentMode, installmentsCount: inst.length, sessionsPlanned: of.sessions, sessionsDone: of.sessions || 0, nextSession: null, status: 'en_cours', groupName: '', notes: 'Contrat fictif', installments: inst, createdAt: at };
    o.contractId = k.id; st.contacts.push(c); st.opportunities.push(o); st.contracts.push(k);
  });
  clientCases(st, ref);
  // Paiement partiel sur une échéance passée
  const withPaid = st.contracts.find(k => k.installments.filter(i => i.paidAt).length >= 2);
  if (withPaid) { const i = withPaid.installments.filter(x => x.paidAt).pop(); i.payments = [{ id: uid('pay'), date: i.paidAt, amountTTC: Math.round(i.paidTTC / 2) }]; i.paidAt = null; syncInstallment(i, withPaid); }
  return st;
}
// Cas fictifs : une cliente sans affaire, et une collègue d'une entreprise déjà cliente
function clientCases(st, ref) {
  const alice = st.contacts.find(c => c.firstName === 'Alice'); const victor = st.contacts.find(c => c.firstName === 'Victor'); if (!alice || !victor) return;
  st.opportunities = st.opportunities.filter(o => o.contactId !== alice.id); st.contracts.forEach(k => { if (k.contactId === alice.id) k.opportunityId = null; });
  const c = { ...JSON.parse(JSON.stringify(victor)), id: uid('ct'), firstName: 'Zoé', lastName: 'Fictive', email: 'zoe@entreprise-ancien.invalid', firstContactDate: addDays(ref, -500) }; st.contacts.push(c);
  const o = { ...JSON.parse(JSON.stringify(st.opportunities.find(x => x.contactId === victor.id))), id: uid('opp'), contactId: c.id, contractId: null, amount: null, stageDates: {}, openedDate: addDays(ref, -500), closedDate: null }; setStage(o, 'reflexion', addDays(ref, -490)); st.opportunities.push(o);
}
function C_offer(st, id) { return st.settings.offers.find(o => o.id === id); }

// Objectif fictif de l'année précédente, tel qu'il est archivé au changement d'exercice
function archiveDemo(s) { const y = Number(s.year) - 1; s.yearArchive = { [y]: { objectives: { ...s.objectives, annualCA: 60000, monthly: null }, activityTargets: {} } }; }

export async function loadDemo(regenerate = false) {
  await store.setMode('demo');
  const hasData = store.state.contacts.length > 0;
  if (regenerate || !hasData) await store.replaceState(buildDemoState());
}
