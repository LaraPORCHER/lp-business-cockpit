// Structure des données, valeurs par défaut, migrations et contrôle d'intégrité.
// IMPORTANT : aucune donnée réelle de l'entreprise n'est inscrite ici (code public).
import { uid } from './util.js';

export const APP_VERSION = '1.0.0';
export const SCHEMA_VERSION = 1;
export const BACKUP_FORMAT = 'lp-business-cockpit-sauvegarde';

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
  { id: 'reactiver', label: 'À réactiver ultérieurement', open: false },
];
export const STAGE_IDS = STAGES.map(s => s.id);
export const OPEN_STAGES = STAGES.filter(s => s.open).map(s => s.id);
// Étapes de l'entonnoir (atteintes dans l'ordre)
export const FUNNEL = ['rdv_planifie', 'rdv_realise', 'proposition', 'signe'];
export const stageLabel = id => (STAGES.find(s => s.id === id) || {}).label || id;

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
  const o = (name, kind) => ({ id: uid('off'), name, kind, priceHT: null, tvaRate: 20, durationMonths: null, sessions: null, hoursPerMonth: null, paymentMode: 'mensuel', installments: null, active: true });
  return [
    o('Accompagnement individuel 6 mois', 'individuel'),
    o('Les Pépites (coaching collectif 6 mois)', 'collectif'),
    o('Formation commerciale', 'formation'),
    o('Accompagnement d\'équipe commerciale', 'entreprise'),
    o('Intervention en école', 'ecole'),
    o('Atelier ou conférence', 'atelier'),
  ];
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
    tva: { defaultRate: 20, regime: 'reel_normal_mensuel' },
    urssaf: { estimatedRate: null },
    treasury: { openingBalance: null, openingDate: null },
    drawings: { monthlyPlanned: null },
    alerts: { staleProposalDays: 7, pipelineCoverage: 2, backupReminderDays: 7, endingSoonDays: 60, overloadPct: 90, lowCashThreshold: null, noActivityDays: 21 },
    backup: { encrypt: false, keepDaily: 30, keepMonthly: 12 },
    // Probabilités utilisées quand la probabilité d'un contact n'est pas renseignée (modifiables)
    stageProbabilities: { identifie: 5, relation: 10, interet: 20, rdv_planifie: 30, rdv_realise: 40, proposition: 50, reflexion: 60, signe: 100, non_signe: 0, reactiver: 0 },
  };
}

export function emptyState(opts = {}) {
  const now = new Date().toISOString();
  const year = opts.year || (new Date().getMonth() === 11 ? new Date().getFullYear() + 1 : new Date().getFullYear());
  return {
    meta: { schemaVersion: SCHEMA_VERSION, appVersion: APP_VERSION, createdAt: now, updatedAt: now, demo: !!opts.demo, onboarded: false, lastBackupAt: null, lastExportAt: null },
    settings: defaultSettings(year),
    contacts: [],
    contracts: [],
    expenses: [],
    recurring: [],
    movements: [],
    actions: [],
    activity: {},   // { 'AAAA-MM-JJ': { outreach: n, replies: n } }
    weekly: {},     // { 'AAAA-MM-JJ' (lundi): { priorities: ['', '', ''], dismissed: [] } }
  };
}

// ---------- Migrations ----------
// Chaque migration transforme l'état de la version N vers N+1. Ne jamais modifier une migration publiée.
export const MIGRATIONS = {
  // 1: state => { ...; state.meta.schemaVersion = 2; return state; },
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

// Complète un état partiel avec les valeurs par défaut (champs ajoutés au fil des versions)
export function hydrate(state) {
  const base = emptyState({ year: state?.settings?.year });
  const s = Object.assign({}, base, state);
  s.meta = Object.assign({}, base.meta, state.meta || {});
  const ds = base.settings, ss = state.settings || {};
  s.settings = Object.assign({}, ds, ss);
  for (const k of ['objectives', 'conversion', 'capacity', 'tva', 'urssaf', 'treasury', 'drawings', 'alerts', 'backup', 'stageProbabilities']) {
    s.settings[k] = Object.assign({}, ds[k], ss[k] || {});
  }
  for (const k of ['contacts', 'contracts', 'expenses', 'recurring', 'movements', 'actions']) if (!Array.isArray(s[k])) s[k] = [];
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
  for (const k of ['contacts', 'contracts', 'expenses', 'recurring', 'movements', 'actions']) {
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
  }
  return errors;
}

export function stateSummary(state) {
  const live = arr => (arr || []).filter(x => !x.deletedAt).length;
  return { contacts: live(state.contacts), contracts: live(state.contracts), expenses: live(state.expenses), recurring: live(state.recurring), movements: live(state.movements), actions: live(state.actions) };
}
