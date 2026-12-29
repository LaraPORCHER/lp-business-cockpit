// Structure des données, valeurs par défaut, migrations et contrôle d'intégrité.
// IMPORTANT : aucune donnée réelle de l'entreprise n'est inscrite ici (code public).
import { uid, ttc, round2 } from './util.js';

export const APP_VERSION = '2.0.1';
export const SCHEMA_VERSION = 2;
export const BACKUP_FORMAT = 'lp-business-cockpit-sauvegarde';

// Étapes d'une opportunité commerciale (une affaire). Depuis la version 2.0, l'étape appartient à l'opportunité,
// plus au contact : un même contact peut avoir plusieurs affaires (nouvelle, renouvellement, extension).
export const STAGES = [
  { id: 'identifie', label: 'Contact identifié', open: true },
  { id: 'relation', label: 'Relation initiée', open: true },
  { id: 'interet', label: 'Intérêt exprimé', open: true },
  { id: 'rdv_planifie', label: 'Rendez-vous planifié', open: true },
  { id: 'rdv_realise', label: 'Rendez-vous réalisé', open: true },
  { id: 'proposition', label: 'Proposition transmise', open: true },
  { id: 'reflexion', label: 'En réflexion', open: true },
  { id: 'signe', label: 'Signé', open: false },
  { id: 'non_signe', label: 'Non signé', open: false },
];
// Étape de la version 1 conservée uniquement pour lire les anciennes données
const LEGACY_STAGES = { reactiver: 'À réactiver ultérieurement' };
export const STAGE_IDS = STAGES.map(s => s.id);
export const OPEN_STAGES = STAGES.filter(s => s.open).map(s => s.id);
// Premiers pas : des cases à cocher sur chaque contact, sans colonne propre. L'étape enregistrée reste la plus avancée des cases cochées,
// donc les probabilités, les taux et les rendez-vous continuent de fonctionner, et les anciennes fiches se lisent sans conversion.
export const EARLY_STEPS = [{ id: 'relation', label: 'Relation initiée', short: 'Relation' }, { id: 'interet', label: 'Intérêt exprimé', short: 'Intérêt' }, { id: 'rdv_planifie', label: 'Rendez-vous planifié', short: 'RDV' }];
const EARLY_IDS = EARLY_STEPS.map(x => x.id);
export const columnOf = stage => (EARLY_IDS.includes(stage) ? 'identifie' : stage);
export const COLUMNS = STAGES.filter(s => !EARLY_IDS.includes(s.id));
// Étapes de l'entonnoir (atteintes dans l'ordre)
export const FUNNEL = ['rdv_planifie', 'rdv_realise', 'proposition', 'signe'];
export const stageLabel = id => (STAGES.find(s => s.id === id) || {}).label || LEGACY_STAGES[id] || id;

export const OPPORTUNITY_KINDS = [
  { id: 'nouvelle', label: 'Nouvelle affaire' },
  { id: 'renouvellement', label: 'Renouvellement' },
  { id: 'extension', label: 'Extension ou offre complémentaire' },
];
export const oppKindLabel = id => (OPPORTUNITY_KINDS.find(k => k.id === id) || {}).label || id;

// Les quatre moteurs économiques (activités). Chaque offre, opportunité et contrat est rattaché à une activité.
export const ACTIVITIES = [
  { id: 'individuel', label: 'Accompagnement individuel', short: 'Individuel' },
  { id: 'entreprises', label: 'Entreprises', short: 'Entreprises' },
  { id: 'pepites', label: 'Les Pépites', short: 'Pépites' },
  { id: 'complementaires', label: 'Activités complémentaires', short: 'Complémentaires' },
];
export const ACTIVITY_IDS = ACTIVITIES.map(a => a.id);
export const activityLabel = (id, short = false) => { const a = ACTIVITIES.find(x => x.id === id); return a ? (short ? a.short : a.label) : 'Non rattaché'; };
// Rattachement par défaut d'un type d'offre (modifiable offre par offre, puis contrat par contrat)
export const DEFAULT_ACTIVITY_BY_KIND = { individuel: 'individuel', collectif: 'pepites', formation: 'entreprises', entreprise: 'entreprises', ecole: 'complementaires', atelier: 'complementaires', autre: 'complementaires' };

// Situation de la relation (portée par le contact, indépendante des opportunités)
export const RELATION_STATUS = [
  { id: 'non_qualifie', label: 'Prospect non qualifié' },
  { id: 'qualifie_pas_pret', label: 'Qualifié, pas encore prêt' },
  { id: 'sans_budget', label: 'Sans budget actuellement' },
  { id: 'a_reactiver', label: 'À réactiver' },
];
export const relationLabel = id => (RELATION_STATUS.find(x => x.id === id) || {}).label || '';

// Niveaux de lecture des taux selon la taille de l'échantillon (validés par l'utilisatrice)
export const SAMPLE_LEVELS = { insufficient: 5, indicative: 15 };

export const MATURITY = ['Froid', 'Tiède', 'Chaud'];
export const OFFER_KINDS = [
  { id: 'individuel', label: 'Accompagnement individuel' },
  { id: 'collectif', label: 'Coaching collectif' },
  { id: 'formation', label: 'Formation' },
  { id: 'entreprise', label: 'Accompagnement d\'équipe en entreprise' },
  { id: 'ecole', label: 'Intervention en école' },
  { id: 'atelier', label: 'Atelier ou conférence' },
  { id: 'autre', label: 'Autre' },
];
export const ACTION_CATEGORIES = [
  { id: 'acquisition', label: 'Acquisition' },
  { id: 'relance', label: 'Relance' },
  { id: 'rdv', label: 'Rendez-vous' },
  { id: 'structuration', label: 'Structuration' },
  { id: 'admin', label: 'Administratif' },
  { id: 'strategie', label: 'Stratégie' },
];
export const MOVEMENT_KINDS = [
  { id: 'urssaf', label: 'Cotisations URSSAF', dir: -1 },
  { id: 'tva', label: 'TVA reversée', dir: -1 },
  { id: 'prelevement', label: 'Prélèvement personnel', dir: -1 },
  { id: 'impot', label: 'Impôt ou taxe (CFE...)', dir: -1 },
  { id: 'apport', label: 'Apport personnel', dir: 1 },
  { id: 'autre_sortie', label: 'Autre sortie', dir: -1 },
  { id: 'autre_entree', label: 'Autre entrée', dir: 1 },
];
export const TVA_REGIMES = [
  { id: 'reel_normal_mensuel', label: 'Réel normal, déclaration mensuelle' },
  { id: 'reel_normal_trimestriel', label: 'Réel normal, déclaration trimestrielle' },
  { id: 'reel_simplifie', label: 'Réel simplifié (acomptes semestriels)' },
  { id: 'franchise', label: 'Franchise en base (pas de TVA)' },
];
export const PAYMENT_MODES = [
  { id: 'comptant', label: 'Paiement en une fois' },
  { id: 'mensuel', label: 'Mensualités' },
  { id: 'personnalise', label: 'Échéancier personnalisé' },
];
export const CONTRACT_STATUS = [
  { id: 'a_venir', label: 'À venir' },
  { id: 'en_cours', label: 'En cours' },
  { id: 'suspendu', label: 'Suspendu' },
  { id: 'termine', label: 'Terminé' },
  { id: 'annule', label: 'Annulé' },
];

export function defaultOffers() {
  // Noms génériques uniquement. Les prix, durées et séances sont à renseigner par l'utilisatrice.
  const o = (name, kind) => ({ id: uid('off'), name, kind, activity: DEFAULT_ACTIVITY_BY_KIND[kind] || 'complementaires', startDelayDays: null, priceHT: null, tvaRate: 20, durationMonths: null, sessions: null, hoursPerMonth: null, paymentMode: 'mensuel', installments: null, active: true });
  return [
    o('Accompagnement individuel 6 mois', 'individuel'),
    o('Les Pépites (coaching collectif 6 mois)', 'collectif'),
    o('Formation commerciale', 'formation'),
    o('Accompagnement d\'équipe commerciale', 'entreprise'),
    o('Intervention en école', 'ecole'),
    o('Atelier ou conférence', 'atelier'),
  ];
}

export function defaultActivityTargets() {
  const t = {};
  for (const id of ACTIVITY_IDS) t[id] = { annualCA: null, monthly: null, averageBasket: null, cycleDays: null, leadToMeeting: null, meetingHeld: null, meetingToProposal: null, proposalToSign: null };
  return t;
}

export function defaultSettings(year) {
  return {
    year,
    objectives: { annualCA: null, monthly: null, weeklyLeads: null, weeklyOutreach: null, weeklyMeetings: null },
    conversion: { leadToMeeting: null, meetingHeld: null, meetingToProposal: null, proposalToSign: null, averageBasket: null },
    capacity: { maxIndividual: null, maxHoursWeek: null },
    offers: defaultOffers(),
    sources: ['Clubs d\'entreprise', 'Recommandations', 'LinkedIn', 'Instagram', 'Partenariats', 'Site Internet', 'Emailing', 'Événements', 'Publicité', 'Autres'],
    expenseCategories: ['Logiciels et abonnements', 'Téléphone et Internet', 'Assurances', 'Honoraires (expert-comptable...)', 'Formation personnelle', 'Déplacements', 'Location de salle', 'Communication et publicité', 'Matériel', 'Frais bancaires', 'Autres'],
    tva: { defaultRate: 20, regime: 'reel_normal_mensuel', simplifiedMonths: [7, 12] },
    urssaf: { estimatedRate: null },
    treasury: { openingBalance: null, openingDate: null },
    drawings: { monthlyPlanned: null },
    alerts: { staleProposalDays: 7, pipelineCoverage: 2, backupReminderDays: 7, endingSoonDays: 60, overloadPct: 90, lowCashThreshold: null, noActivityDays: 21 },
    backup: { encrypt: false, keepDaily: 30, keepMonthly: 12 },
    // Probabilités utilisées quand la probabilité d'un contact n'est pas renseignée (modifiables)
    stageProbabilities: { identifie: 5, relation: 10, interet: 20, rdv_planifie: 30, rdv_realise: 40, proposition: 50, reflexion: 60, signe: 100, non_signe: 0 },
    // Objectifs et hypothèses par activité pour l'exercice piloté (vides par défaut : rien n'est inventé)
    activityTargets: defaultActivityTargets(),
    // Hypothèses du prévisionnel quand une opportunité n'a pas de dates saisies (modifiables, affichées comme estimations)
    forecast: { defaultCycleDays: 45, defaultStartDelayDays: 15 },
    // Temps de travail (version simple ; le calendrier détaillé arrive en 2.1)
    work: { weeksOffPerYear: null },
    // Objectifs et hypothèses des exercices précédents ou suivants, conservés quand l'exercice piloté change
    yearArchive: {},
  };
}

export function emptyState(opts = {}) {
  const now = new Date().toISOString();
  const year = opts.year || (new Date().getMonth() === 11 ? new Date().getFullYear() + 1 : new Date().getFullYear());
  return {
    meta: { schemaVersion: SCHEMA_VERSION, appVersion: APP_VERSION, createdAt: now, updatedAt: now, demo: !!opts.demo, onboarded: false, lastBackupAt: null, lastExportAt: null },
    settings: defaultSettings(year),
    contacts: [],
    opportunities: [],
    contracts: [],
    cohorts: [],
    expenses: [],
    recurring: [],
    movements: [],
    actions: [],
    activity: {},   // { 'AAAA-MM-JJ': { outreach: n, replies: n } }
    weekly: {},     // { 'AAAA-MM-JJ' (lundi): { priorities: ['', '', ''], dismissed: [] } }
  };
}

// ---------- Encaissements d'une échéance ----------
// Depuis la version 2.0, une échéance peut recevoir plusieurs paiements (paiement partiel puis complément).
// paidAt et paidTTC restent tenus à jour pour la compatibilité : paidAt n'est renseigné que si l'échéance est soldée.
export function installmentPayments(i) {
  if (Array.isArray(i.payments)) return i.payments;
  return i.paidAt ? [{ date: i.paidAt, amountTTC: i.paidTTC }] : [];
}
export function syncInstallment(i, contract = {}) {
  const rate = i.tvaRate ?? contract.tvaRate ?? 0;
  if (!Array.isArray(i.payments)) i.payments = i.paidAt ? [{ id: uid('pay'), date: i.paidAt, amountTTC: i.paidTTC ?? ttc(i.amountHT, rate) }] : [];
  for (const p of i.payments) if (p.amountTTC === null || p.amountTTC === undefined || p.amountTTC === '') p.amountTTC = ttc(i.amountHT, rate);
  const paid = round2(i.payments.reduce((a, p) => a + (Number(p.amountTTC) || 0), 0));
  const due = ttc(i.amountHT, rate);
  const full = i.payments.length > 0 && (i.settled === true || paid >= due - 0.01);
  i.paidTTC = i.payments.length ? paid : null;
  i.paidAt = full ? i.payments.map(p => p.date).filter(Boolean).sort().pop() || null : null;
  return i;
}

// ---------- Migrations ----------
// Chaque migration transforme l'état de la version N vers N+1. Ne jamais modifier une migration publiée.
const day10 = ts => (ts ? String(ts).slice(0, 10) : null);
const filled = v => v !== null && v !== undefined && v !== '';
function backfill(stageDates, stage, date) {
  const fi = FUNNEL.indexOf(stage);
  if (fi >= 0) { for (let i = 0; i <= fi; i++) if (!stageDates[FUNNEL[i]]) stageDates[FUNNEL[i]] = date; }
  else if (!stageDates[stage]) stageDates[stage] = date;
  return stageDates;
}
function lastStageChange(c) {
  const h = (c.history || []).filter(x => x.type === 'Étape' && x.date).map(x => x.date).sort();
  return h.pop() || day10(c.updatedAt) || null;
}

// Version 1 vers 2 : séparation contact / opportunité, activités, cohortes Pépites, paiements partiels.
// Aucune donnée n'est supprimée : les anciens champs du contact sont conservés dans contact.legacyV1.
export function migrateV1toV2(st) {
  const nowTs = new Date().toISOString(); const today10 = nowTs.slice(0, 10);
  const log = [];
  const set = st.settings = st.settings || {};
  set.offers = Array.isArray(set.offers) ? set.offers : [];
  for (const o of set.offers) {
    if (!o.activity) o.activity = DEFAULT_ACTIVITY_BY_KIND[o.kind] || 'complementaires';
    if (o.startDelayDays === undefined) o.startDelayDays = null;
  }
  if (set.stageProbabilities) delete set.stageProbabilities.reactiver;
  set.alerts = set.alerts || {};
  if (set.alerts.pipelineCoverage === 2 || !filled(set.alerts.pipelineCoverage)) {
    set.alerts.pipelineCoverage = 1.2;
    log.push('Seuil de couverture du pipeline : la valeur par défaut 2 (appliquée de deux façons différentes en version 1) devient 1,2 avec une règle unique.');
  }
  const offer = id => set.offers.find(o => o.id === id) || null;
  st.contacts = Array.isArray(st.contacts) ? st.contacts : [];
  st.contracts = Array.isArray(st.contracts) ? st.contracts : [];
  st.opportunities = Array.isArray(st.opportunities) ? st.opportunities : [];
  st.cohorts = Array.isArray(st.cohorts) ? st.cohorts : [];

  // Contrats : activité, cohorte Pépites, paiements
  const groups = new Map();
  let partial = 0;
  for (const k of st.contracts) {
    const o = offer(k.offerId);
    if (!k.activity) k.activity = (o && o.activity) || 'complementaires';
    if (o && o.kind === 'collectif') {
      const name = String(k.groupName || '').trim() || 'Groupe sans nom';
      if (!groups.has(name)) groups.set(name, { id: uid('coh'), name, startDate: null, endDate: null, minParticipants: null, maxParticipants: null, notes: 'Cohorte créée automatiquement à partir du nom de groupe saisi en version 1.', createdAt: nowTs });
      const g = groups.get(name); k.cohortId = g.id;
      if (k.startDate && (!g.startDate || k.startDate < g.startDate)) g.startDate = k.startDate;
      if (k.endDate && (!g.endDate || k.endDate > g.endDate)) g.endDate = k.endDate;
    }
    for (const i of (k.installments || [])) {
      const wasPaid = !!i.paidAt;
      syncInstallment(i, k);
      if (wasPaid && !i.paidAt) partial++;
    }
  }
  if (groups.size) { st.cohorts.push(...groups.values()); log.push(`${groups.size} cohorte(s) Les Pépites créée(s) à partir des noms de groupe.`); }
  if (partial) log.push(`${partial} échéance(s) marquée(s) encaissée(s) pour un montant inférieur au dû : elles passent au statut « paiement partiel » et le solde reste attendu.`);

  // Contacts : une opportunité par affaire
  const byContact = new Map();
  for (const k of st.contracts) { if (!byContact.has(k.contactId)) byContact.set(k.contactId, []); byContact.get(k.contactId).push(k); }
  let nOpp = 0, nRenew = 0, nWonNoContract = 0;
  for (const c of st.contacts) {
    const legacy = { stage: c.stage || 'identifie', stageDates: { ...(c.stageDates || {}) }, offerId: c.offerId ?? null, amount: c.amount ?? null, probability: c.probability ?? null };
    const ks = (byContact.get(c.id) || []).slice().sort((a, b) => String(a.signDate || '').localeCompare(String(b.signDate || '')));
    const del = c.deletedAt ? { deletedAt: c.deletedAt, deletedWithContact: true } : {};
    const mk = extra => {
      const o = { id: uid('opp'), contactId: c.id, kind: 'nouvelle', offerId: legacy.offerId, activity: null, source: c.source || '', stage: 'identifie', status: 'ouverte', amount: legacy.amount, probability: legacy.probability, expectedSignDate: null, expectedStartDate: null, paymentMode: null, installmentsCount: null, stageDates: {}, openedDate: c.firstContactDate || day10(c.createdAt) || today10, closedDate: null, lostReason: '', contractId: null, notes: '', createdAt: nowTs, updatedAt: nowTs, migratedFromV1: true, ...del, ...extra };
      st.opportunities.push(o); nOpp++; return o;
    };
    const stg = legacy.stage;
    const funnelReached = FUNNEL.some(f => legacy.stageDates[f]);
    if (ks.length) {
      ks.forEach((k, idx) => {
        const first = idx === 0;
        const sd = first ? { ...legacy.stageDates } : {};
        backfill(sd, 'signe', k.signDate || today10);
        const o = mk({ kind: first ? 'nouvelle' : 'renouvellement', offerId: k.offerId || legacy.offerId, activity: k.activity || null, amount: k.amountHT ?? null, probability: null, stage: 'signe', status: k.status === 'annule' ? 'gagnee' : 'gagnee', stageDates: sd, openedDate: first ? (c.firstContactDate || k.signDate || today10) : (k.signDate || today10), closedDate: k.signDate || today10, contractId: k.id, ...(k.deletedAt && !c.deletedAt ? { deletedAt: k.deletedAt } : {}) });
        if (!first) nRenew++;
        k.opportunityId = o.id;
      });
      if (OPEN_STAGES.includes(stg)) {
        const d = lastStageChange(c) || today10;
        mk({ kind: 'renouvellement', stage: stg, stageDates: backfill({}, stg, d), openedDate: d }); nRenew++;
      } else if (stg === 'non_signe' && ks.every(k => !legacy.stageDates.non_signe || legacy.stageDates.non_signe <= (k.signDate || ''))) {
        // non signé après une première signature : affaire de renouvellement perdue
        const d = legacy.stageDates.non_signe || lastStageChange(c) || today10;
        if (ks.some(k => (k.signDate || '') < d)) { mk({ kind: 'renouvellement', stage: 'non_signe', status: 'perdue', stageDates: { non_signe: d }, openedDate: d, closedDate: d }); nRenew++; }
      }
    } else if (stg === 'signe') {
      mk({ stage: 'signe', status: 'gagnee', stageDates: backfill({ ...legacy.stageDates }, 'signe', legacy.stageDates.signe || lastStageChange(c) || today10), closedDate: legacy.stageDates.signe || lastStageChange(c) || today10 });
      nWonNoContract++;
    } else if (stg === 'non_signe') {
      const d = legacy.stageDates.non_signe || lastStageChange(c) || today10;
      mk({ stage: 'non_signe', status: 'perdue', stageDates: { ...legacy.stageDates, non_signe: d }, closedDate: d });
    } else if (stg === 'reactiver') {
      if (funnelReached || legacy.offerId || filled(legacy.amount)) {
        const d = legacy.stageDates.reactiver || lastStageChange(c) || today10;
        mk({ stage: 'non_signe', status: 'perdue', lostReason: 'Reporté : contact à réactiver (reprise version 1)', stageDates: { ...legacy.stageDates, non_signe: d }, closedDate: d });
      }
    } else if (stg !== 'identifie' || legacy.offerId || filled(legacy.amount) || filled(legacy.probability)) {
      mk({ stage: stg, stageDates: { ...legacy.stageDates } });
    }
    if (stg === 'reactiver') { c.relationStatus = 'a_reactiver'; c.reactivationDate = c.nextActionDate || null; }
    if (c.activity !== undefined && c.sector === undefined) { c.sector = c.activity; }
    delete c.activity;
    c.legacyV1 = legacy;
    delete c.stage; delete c.stageDates; delete c.offerId; delete c.amount; delete c.probability;
  }
  log.push(`${nOpp} opportunité(s) créée(s) à partir des contacts et des contrats, dont ${nRenew} renouvellement(s).`);
  if (nWonNoContract) log.push(`${nWonNoContract} contact(s) au statut « Signé » sans contrat : opportunité gagnée conservée, contrat à créer si besoin.`);

  set.activityTargets = set.activityTargets || defaultActivityTargets();
  set.forecast = set.forecast || { defaultCycleDays: 45, defaultStartDelayDays: 15 };
  set.work = set.work || { weeksOffPerYear: null };
  set.yearArchive = set.yearArchive || {};
  set.tva = set.tva || {}; if (!Array.isArray(set.tva.simplifiedMonths)) set.tva.simplifiedMonths = [7, 12];
  st.meta = st.meta || {};
  st.meta.migrationLog = (st.meta.migrationLog || []).concat([{ at: nowTs, from: 1, to: 2, notes: log }]);
  st.meta.schemaVersion = 2;
  return st;
}

export const MIGRATIONS = {
  1: migrateV1toV2,
};

export function needsMigration(state) { return (state?.meta?.schemaVersion || 0) < SCHEMA_VERSION; }
export function migrate(state) {
  let v = state.meta.schemaVersion || 1;
  while (v < SCHEMA_VERSION) {
    const fn = MIGRATIONS[v];
    if (!fn) throw new Error(`Migration manquante depuis la version ${v}`);
    state = fn(state); v += 1; state.meta.schemaVersion = v;
  }
  return state;
}

export const COLLECTIONS = ['contacts', 'opportunities', 'contracts', 'cohorts', 'expenses', 'recurring', 'movements', 'actions'];

// Complète un état partiel avec les valeurs par défaut (champs ajoutés au fil des versions)
export function hydrate(state) {
  const base = emptyState({ year: state?.settings?.year });
  const s = Object.assign({}, base, state);
  s.meta = Object.assign({}, base.meta, state.meta || {});
  const ds = base.settings, ss = state.settings || {};
  s.settings = Object.assign({}, ds, ss);
  for (const k of ['objectives', 'conversion', 'capacity', 'tva', 'urssaf', 'treasury', 'drawings', 'alerts', 'backup', 'stageProbabilities', 'forecast', 'work']) {
    s.settings[k] = Object.assign({}, ds[k], ss[k] || {});
  }
  const at = {}; for (const id of ACTIVITY_IDS) at[id] = Object.assign({}, ds.activityTargets[id], (ss.activityTargets || {})[id] || {});
  s.settings.activityTargets = at;
  if (!s.settings.yearArchive || typeof s.settings.yearArchive !== 'object') s.settings.yearArchive = {};
  for (const o of s.settings.offers || []) if (!o.activity) o.activity = DEFAULT_ACTIVITY_BY_KIND[o.kind] || 'complementaires';
  for (const k of COLLECTIONS) if (!Array.isArray(s[k])) s[k] = [];
  if (!s.activity || typeof s.activity !== 'object') s.activity = {};
  if (!s.weekly || typeof s.weekly !== 'object') s.weekly = {};
  return s;
}

// ---------- Contrôle d'intégrité ----------
export function validateState(state) {
  const errors = [];
  if (!state || typeof state !== 'object') return ['Le contenu n\'est pas un jeu de données valide.'];
  if (!state.meta || typeof state.meta.schemaVersion !== 'number') errors.push('Version du format de données absente.');
  else if (state.meta.schemaVersion > SCHEMA_VERSION) errors.push(`Cette sauvegarde provient d'une version plus récente de l'application (format ${state.meta.schemaVersion}). Mettez l'application à jour avant de la restaurer.`);
  if (!state.settings || typeof state.settings !== 'object') errors.push('Paramètres absents.');
  const v2 = state.meta && state.meta.schemaVersion >= 2;
  for (const k of COLLECTIONS) {
    if (!v2 && (k === 'opportunities' || k === 'cohorts')) continue;
    if (!Array.isArray(state[k])) { errors.push(`Collection « ${k} » absente ou invalide.`); continue; }
    const ids = new Set();
    for (const r of state[k]) {
      if (!r || typeof r !== 'object' || !r.id) { errors.push(`Un élément de « ${k} » n'a pas d'identifiant.`); break; }
      if (ids.has(r.id)) { errors.push(`Identifiant en double dans « ${k} » : ${r.id}`); break; }
      ids.add(r.id);
    }
  }
  if (Array.isArray(state.contracts) && Array.isArray(state.contacts)) {
    const cids = new Set(state.contacts.map(c => c.id));
    const orphan = state.contracts.filter(c => !cids.has(c.contactId)).length;
    if (orphan) errors.push(`${orphan} contrat(s) rattaché(s) à un contact introuvable.`);
    if (v2 && Array.isArray(state.opportunities)) {
      const o2 = state.opportunities.filter(o => !cids.has(o.contactId)).length;
      if (o2) errors.push(`${o2} opportunité(s) rattachée(s) à un contact introuvable.`);
    }
  }
  return errors;
}

export function stateSummary(state) {
  const live = arr => (arr || []).filter(x => !x.deletedAt).length;
  return { contacts: live(state.contacts), opportunities: live(state.opportunities), contracts: live(state.contracts), cohorts: live(state.cohorts), expenses: live(state.expenses), recurring: live(state.recurring), movements: live(state.movements), actions: live(state.actions) };
}
