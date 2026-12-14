// Jeu de données FICTIF au format 1 (version 1.x de l'application), couvrant les cas limites de la migration.
// Aucune donnée réelle : noms, montants et dates inventés.
export function buildV1Fixture() {
  const off = (id, name, kind, priceHT, durationMonths, installments) => ({ id, name, kind, priceHT, tvaRate: 20, durationMonths, sessions: 12, hoursPerMonth: 4, paymentMode: installments > 1 ? 'mensuel' : 'comptant', installments, active: true });
  const offers = [off('off_ind', 'Accompagnement individuel 6 mois', 'individuel', 3000, 6, 6), off('off_col', 'Les Pépites (coaching collectif 6 mois)', 'collectif', 1200, 6, 6), off('off_for', 'Formation commerciale', 'formation', 2000, 1, 1), off('off_ent', 'Accompagnement d\'équipe commerciale', 'entreprise', 6000, 4, 4), off('off_eco', 'Intervention en école', 'ecole', 500, 1, 1), off('off_ate', 'Atelier ou conférence', 'atelier', 400, 1, 1)];
  const inst = (prefix, amount, start, n, paidCount = 0, partial = null) => {
    const out = []; const base = Math.floor(amount / n * 100) / 100;
    for (let i = 0; i < n; i++) {
      const d = new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)) - 1 + i, 1)).toISOString().slice(0, 10);
      const a = i === n - 1 ? Math.round((amount - base * (n - 1)) * 100) / 100 : base;
      const paid = i < paidCount;
      out.push({ id: `${prefix}_e${i}`, dueDate: d, amountHT: a, tvaRate: 20, invoicedAt: paid ? d : null, invoiceRef: '', paidAt: paid ? d : null, paidTTC: paid ? Math.round(a * 1.2 * 100) / 100 : null });
    }
    if (partial !== null) { out[paidCount].paidAt = out[paidCount].dueDate; out[paidCount].paidTTC = partial; out[paidCount].invoicedAt = out[paidCount].dueDate; }
    return out;
  };
  const k = (id, contactId, offerId, amountHT, signDate, startDate, endDate, n, extra = {}) => ({ id, contactId, offerId, amountHT, tvaRate: 20, signDate, startDate, endDate, paymentMode: n > 1 ? 'mensuel' : 'comptant', installmentsCount: n, status: 'en_cours', sessionsPlanned: 12, sessionsDone: 2, nextSession: null, groupName: '', notes: 'Contrat fictif', installments: inst(id, amountHT, startDate, n, extra.paidCount || 0, extra.partial ?? null), createdAt: '2026-10-01T10:00:00.000Z', ...extra.k });
  const c = (id, firstName, stage, stageDates, extra = {}) => ({ id, firstName, lastName: 'Fictif', company: `Société ${firstName}`, activity: 'Métier fictif', email: `${firstName.toLowerCase()}@exemple.invalid`, phone: '', source: extra.source || 'LinkedIn', direction: 'sortant', firstContactDate: extra.first || '2026-09-01', offerId: extra.offerId ?? null, amount: extra.amount ?? null, probability: extra.probability ?? null, maturity: '', stage, stageDates, nextAction: extra.nextAction || '', nextActionDate: extra.nextActionDate || null, need: '', notes: '', history: extra.history || [], createdAt: '2026-09-01T10:00:00.000Z', updatedAt: extra.updatedAt || '2026-11-01T10:00:00.000Z', ...(extra.deletedAt ? { deletedAt: extra.deletedAt } : {}) });
  const contacts = [
    c('ct_prospect', 'Prospect', 'identifie', { identifie: '2026-09-01' }),
    c('ct_offre', 'Offre', 'identifie', { identifie: '2026-09-02' }, { offerId: 'off_ind' }),
    c('ct_prop', 'Proposition', 'proposition', { relation: '2026-09-05', rdv_planifie: '2026-09-10', rdv_realise: '2026-09-20', proposition: '2026-10-01' }, { offerId: 'off_ent', amount: 7000, probability: 50, nextActionDate: '2026-12-01' }),
    c('ct_signe', 'Signee', 'signe', { rdv_planifie: '2026-09-10', rdv_realise: '2026-09-12', proposition: '2026-09-15', signe: '2026-10-01' }, { offerId: 'off_ind', source: 'Recommandations' }),
    c('ct_deux', 'Fidele', 'signe', { rdv_planifie: '2026-01-10', rdv_realise: '2026-01-12', proposition: '2026-01-15', signe: '2026-02-01' }, { offerId: 'off_ind', first: '2026-01-05' }),
    c('ct_renouv', 'Renouvelle', 'interet', { rdv_planifie: '2026-03-10', rdv_realise: '2026-03-12', proposition: '2026-03-15', signe: '2026-04-01' }, { offerId: 'off_ind', amount: 3000, first: '2026-03-01', history: [{ id: 'h1', date: '2026-11-15', type: 'Étape', text: 'Signé → Intérêt exprimé (renouvellement)' }] }),
    c('ct_perdu', 'Perdu', 'non_signe', { rdv_planifie: '2026-09-10', rdv_realise: '2026-09-12', non_signe: '2026-10-10' }, { offerId: 'off_ind' }),
    c('ct_reac', 'Plustard', 'reactiver', { rdv_planifie: '2026-09-10', reactiver: '2026-10-15' }, { nextActionDate: '2027-02-01' }),
    c('ct_reac_vide', 'Plustard2', 'reactiver', { reactiver: '2026-10-20' }, { nextActionDate: '2027-03-01' }),
    c('ct_pep1', 'Pepite1', 'signe', { signe: '2026-12-01' }, { offerId: 'off_col' }),
    c('ct_pep2', 'Pepite2', 'signe', { signe: '2026-12-02' }, { offerId: 'off_col' }),
    c('ct_suspendu', 'Suspendu', 'signe', { signe: '2026-11-01' }, { offerId: 'off_ind' }),
    c('ct_partiel', 'Partiel', 'signe', { signe: '2026-11-05' }, { offerId: 'off_for' }),
    c('ct_supprime', 'Supprime', 'signe', { signe: '2026-10-01' }, { offerId: 'off_ind', deletedAt: '2026-12-01T10:00:00.000Z' }),
    c('ct_signe_sans', 'SansContrat', 'signe', { signe: '2026-11-20' }, {}),
  ];
  const contracts = [
    k('k_signe', 'ct_signe', 'off_ind', 3000, '2026-10-01', '2026-10-15', '2027-04-14', 6, { paidCount: 2 }),
    k('k_deux1', 'ct_deux', 'off_ind', 3000, '2026-02-01', '2026-02-15', '2026-08-14', 6, { paidCount: 6 }),
    k('k_deux2', 'ct_deux', 'off_ind', 3000, '2026-09-01', '2026-09-15', '2027-03-14', 6, { paidCount: 3 }),
    k('k_renouv', 'ct_renouv', 'off_ind', 3000, '2026-04-01', '2026-04-15', '2026-10-14', 6, { paidCount: 6, k: { renewalHandled: true } }),
    k('k_pep1', 'ct_pep1', 'off_col', 1200, '2026-12-01', '2027-01-10', '2027-07-09', 6, { k: { groupName: 'Pépites hiver' } }),
    k('k_pep2', 'ct_pep2', 'off_col', 1000, '2026-12-02', '2027-01-10', '2027-07-09', 6, { k: { groupName: 'Pépites hiver' } }),
    k('k_suspendu', 'ct_suspendu', 'off_ind', 3000, '2026-11-01', '2026-11-15', '2027-05-14', 6, { paidCount: 1, k: { status: 'suspendu' } }),
    k('k_partiel', 'ct_partiel', 'off_for', 2000, '2026-11-05', '2026-11-10', '2026-11-10', 1, { partial: 1000 }),
    k('k_supprime', 'ct_supprime', 'off_ind', 3000, '2026-10-01', '2026-10-15', '2027-04-14', 6, { paidCount: 2, k: { deletedAt: '2026-12-01T10:00:00.000Z', deletedWithContact: true } }),
  ];
  return {
    meta: { schemaVersion: 1, appVersion: '1.1.0', createdAt: '2026-09-01T10:00:00.000Z', updatedAt: '2026-12-10T10:00:00.000Z', demo: false, onboarded: true, lastBackupAt: null, lastExportAt: null },
    settings: {
      year: 2027, objectives: { annualCA: 60000, monthly: null, weeklyLeads: 4, weeklyOutreach: 10, weeklyMeetings: 2 },
      conversion: { leadToMeeting: 30, meetingHeld: 80, meetingToProposal: 60, proposalToSign: 40, averageBasket: 3000 },
      capacity: { maxIndividual: 8, maxHoursWeek: 20 }, offers,
      sources: ['Recommandations', 'LinkedIn', 'Partenariats'], expenseCategories: ['Logiciels et abonnements', 'Autres'],
      tva: { defaultRate: 20, regime: 'reel_normal_mensuel' }, urssaf: { estimatedRate: null }, treasury: { openingBalance: 5000, openingDate: '2026-09-01' }, drawings: { monthlyPlanned: 1000 },
      alerts: { staleProposalDays: 7, pipelineCoverage: 2, backupReminderDays: 7, endingSoonDays: 60, overloadPct: 90, lowCashThreshold: null, noActivityDays: 21 },
      backup: { encrypt: false, keepDaily: 30, keepMonthly: 12 },
      stageProbabilities: { identifie: 5, relation: 10, interet: 20, rdv_planifie: 30, rdv_realise: 40, proposition: 50, reflexion: 60, signe: 100, non_signe: 0, reactiver: 0 },
    },
    contacts, contracts,
    expenses: [{ id: 'dep1', date: '2026-11-03', label: 'Logiciel fictif', category: 'Logiciels et abonnements', kind: 'variable', amountTTC: 60, tvaRate: 20 }],
    recurring: [{ id: 'rec1', label: 'Abonnement fictif', category: 'Logiciels et abonnements', amountTTC: 30, tvaRate: 20, frequency: 'mensuel', kind: 'fixe', startDate: '2026-09-05', endDate: null }],
    movements: [{ id: 'mvt1', kind: 'urssaf', status: 'reel', date: '2026-11-20', amount: 400, label: 'URSSAF fictive' }, { id: 'mvt2', kind: 'urssaf', status: 'prevu', date: '2027-02-20', amount: 400, label: 'URSSAF prévue fictive' }],
    actions: [{ id: 'act1', title: 'Action fictive', category: 'acquisition', dueDate: '2026-12-15', priority: 2, impact: 2, status: 'a_faire', estMinutes: 30, objective: '' }],
    activity: { '2026-12-01': { outreach: 3, replies: 1 } },
    weekly: {},
  };
}
