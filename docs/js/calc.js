// Moteur de calcul : toutes les données affichées sont calculées ici à partir des saisies.
// Module pur (sans DOM), couvert par les tests automatisés.
// Version 2.0 : opportunités séparées des contacts, prévisionnel daté (échéancier probable de chaque opportunité),
// conversions par cohorte, calculateur par activité, paiements partiels, contrats suspendus, règle de couverture unique.
import { normalize, round2, sum, ttc, tvaOfTtc, today, addDays, addMonths, diffDays, monthKey, monthStart, monthEnd, addMonthKey, inRange, weekStart, parseIso } from './util.js';
import { OPEN_STAGES, FUNNEL, EARLY_STEPS, columnOf, STAGE_IDS, stageLabel, MOVEMENT_KINDS, ACTIVITY_IDS, SAMPLE_LEVELS, installmentPayments, syncInstallment } from './schema.js';

export const live = arr => (arr || []).filter(x => !x.deletedAt);
export const offerById = (state, id) => state.settings.offers.find(o => o.id === id) || null;
export const contactById = (state, id) => state.contacts.find(c => c.id === id) || null;
export const contactName = c => c ? ([c.firstName, c.lastName].filter(Boolean).join(' ') || c.company || 'Sans nom') : 'Contact supprimé';
export const filled = v => v !== null && v !== undefined && v !== '';
export { syncInstallment, installmentPayments };

export const DEFAULT_STAGE_PROBA = { identifie: 5, relation: 10, interet: 20, rdv_planifie: 30, rdv_realise: 40, proposition: 50, reflexion: 60, signe: 100, non_signe: 0 };

// ---------- Fiabilité statistique ----------
// Moins de 5 cas : insuffisant ; 5 à 14 : indicatif ; 15 et plus : exploitable, à interpréter avec prudence.
export function reliability(n) { return n < SAMPLE_LEVELS.insufficient ? 'insuffisant' : n < SAMPLE_LEVELS.indicative ? 'indicatif' : 'exploitable'; }
export const RELIABILITY_LABEL = { insuffisant: 'Données insuffisantes', indicatif: 'Indicatif', exploitable: 'Exploitable, à interpréter avec prudence' };
function rate(num, den) { const v = den > 0 ? round2(num / den * 100) : null; return { value: v, num, den, level: reliability(den) }; }

// ---------- Opportunités ----------
export function liveOpps(state) {
  const deleted = new Set(state.contacts.filter(c => c.deletedAt).map(c => c.id));
  return live(state.opportunities).filter(o => o.contactId && !deleted.has(o.contactId));
}
export const isOpenOpp = o => o.status === 'ouverte' && OPEN_STAGES.includes(o.stage);
export function openOpps(state) { return liveOpps(state).filter(isOpenOpp); }
export function oppsOf(state, contactId) { return liveOpps(state).filter(o => o.contactId === contactId).sort((a, b) => String(b.openedDate || '').localeCompare(String(a.openedDate || ''))); }
export function mainOpp(state, contactId) { const os = oppsOf(state, contactId); return os.find(isOpenOpp) || os[0] || null; }
export function oppById(state, id) { return (state.opportunities || []).find(o => o.id === id) || null; }

// Une étape atteinte date aussi les étapes précédentes de l'entonnoir (un RDV réalisé a forcément été obtenu)
export function setStage(opp, stage, date = today()) {
  opp.stage = stage;
  opp.stageDates = opp.stageDates || {};
  const fi = FUNNEL.indexOf(stage);
  if (fi >= 0) { for (let i = 0; i <= fi; i++) if (!opp.stageDates[FUNNEL[i]]) opp.stageDates[FUNNEL[i]] = date; }
  else if (!opp.stageDates[stage]) opp.stageDates[stage] = date;
  if (stage === 'signe') { opp.status = 'gagnee'; opp.closedDate = opp.closedDate || date; }
  else if (stage === 'non_signe') { opp.status = 'perdue'; opp.closedDate = date; }
  else { opp.status = 'ouverte'; opp.closedDate = null; }
  return opp;
}
// Cases « premiers pas » d'une affaire. Une case au-delà de l'étape actuelle (affaire revenue en arrière) n'est pas affichée cochée.
export function stepsOf(o) {
  const early = o && columnOf(o.stage) === 'identifie'; const at = o ? STAGE_IDS.indexOf(o.stage) : -1; const out = {};
  for (const { id } of EARLY_STEPS) out[id] = !!o && (o.stage === id || (!!(o.stageDates || {})[id] && (!early || STAGE_IDS.indexOf(id) <= at)));
  return out;
}
export function furthestStep(steps) { return EARLY_STEPS.map(x => x.id).filter(id => steps[id]).pop() || 'identifie'; }
export function applySteps(o, steps, date = today()) {
  const early = columnOf(o.stage) === 'identifie'; o.stageDates = o.stageDates || {};
  for (const { id } of EARLY_STEPS) {
    if (steps[id]) { if (!o.stageDates[id]) o.stageDates[id] = date; }
    else if (early || id !== 'rdv_planifie') delete o.stageDates[id]; // après un RDV réalisé, le RDV a forcément été planifié
  }
  if (early) { const st = furthestStep(steps); if (st !== o.stage) setStage(o, st, date); }
  return o;
}
export function oppOffer(state, o) { return o && o.offerId ? offerById(state, o.offerId) : null; }
export function oppAmount(state, o) {
  if (o.sameSaleAs) return 0;
  if (filled(o.amount)) return Number(o.amount) || 0;
  const of = oppOffer(state, o);
  return of && of.priceHT ? Number(of.priceHT) : 0;
}
export function oppProba(state, o) {
  if (o.status === 'gagnee') return 100;
  if (o.status === 'perdue') return 0;
  if (filled(o.probability)) return Number(o.probability);
  const p = (state.settings.stageProbabilities || DEFAULT_STAGE_PROBA)[o.stage];
  return p === undefined ? 0 : Number(p);
}
export function oppActivity(state, o) { if (o.activity) return o.activity; const of = oppOffer(state, o); return (of && of.activity) || 'complementaires'; }
export function contractActivity(state, k) { if (k.activity) return k.activity; const of = offerById(state, k.offerId); return (of && of.activity) || 'complementaires'; }
export function oppSource(state, o) { return o.source || (contactById(state, o.contactId) || {}).source || ''; }

// Contacts sans aucune affaire ni contrat : simples prospects (ex. contacts importés)
// Contacts ayant au moins une affaire ou un contrat (calculé une fois par appel de haut niveau)
export function engagedSet(state) { return new Set([...liveOpps(state).map(o => o.contactId), ...liveContracts(state).map(k => k.contactId)]); }
export function isProspect(state, c, engaged = null) { return !(engaged || engagedSet(state)).has(c.id); }
// Affaire rattachée au contrat d'une autre fiche (même entreprise) : une seule vente, donc comptée une seule fois
export const countable = o => !o.sameSaleAs;
// Contrats déjà saisis qui pourraient correspondre à une affaire signée : même contact d'abord, puis même entreprise ou même domaine d'email
const MAIL_PERSO = /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|orange|wanadoo|free|sfr|neuf|laposte|bbox|numericable|gmx|aol|proton|protonmail|pm)\./;
export function matchingContracts(state, contactId) {
  const me = contactById(state, contactId); if (!me) return [];
  const co = c => normalize(c && c.company); const dom = c => { const d = String((c && c.email) || '').toLowerCase().split('@')[1] || ''; return MAIL_PERSO.test(d) ? '' : d; };
  const near = k => { const c = contactById(state, k.contactId); return (co(me).length > 2 && co(c) === co(me)) || (dom(me) && dom(c) === dom(me)); };
  const ks = liveContracts(state).filter(k => k.status !== 'annule').sort((a, b) => String(b.signDate || '').localeCompare(String(a.signDate || '')));
  return [...ks.filter(k => k.contactId === contactId), ...ks.filter(k => k.contactId !== contactId && near(k))];
}
export function isClient(state, c) { return liveContracts(state).some(k => k.contactId === c.id && k.status !== 'annule'); }
// Étape affichée pour un contact : celle de son affaire en cours, sinon de sa dernière affaire, sinon « Signé » s'il a un contrat, sinon « Contact identifié »
export function contactStage(state, c) { const o = mainOpp(state, c.id); return o ? o.stage : (isClient(state, c) ? 'signe' : 'identifie'); }

export function lastExchange(c) {
  const dates = (c.history || []).map(h => h.date).filter(Boolean);
  if (c.lastExchangeDate) dates.push(c.lastExchangeDate);
  return dates.sort().pop() || c.firstContactDate || null;
}

export function pipeline(state, { activity = null } = {}) {
  const open = openOpps(state).filter(o => !activity || oppActivity(state, o) === activity);
  const total = sum(open, o => oppAmount(state, o));
  const weighted = sum(open, o => oppAmount(state, o) * oppProba(state, o) / 100);
  const byStage = {};
  for (const id of STAGE_IDS) byStage[id] = { count: 0, amount: 0 };
  for (const o of liveOpps(state)) { if (activity && oppActivity(state, o) !== activity) continue; const b = byStage[o.stage]; if (b) { b.count++; b.amount += oppAmount(state, o); } }
  return { total: round2(total), weighted: round2(weighted), openCount: open.length, byStage };
}

// Contacts que l'on suit activement : affaire en cours, ou prospect sans affaire
function followable(state, c, openSet, engaged) { return openSet.has(c.id) || isProspect(state, c, engaged); }
export function followups(state, ref = today()) {
  const cs = live(state.contacts);
  const open = openOpps(state); const openSet = new Set(open.map(o => o.contactId));
  const engaged = engagedSet(state);
  const fol = cs.filter(c => followable(state, c, openSet, engaged));
  const dueToday = fol.filter(c => c.nextActionDate === ref);
  const late = fol.filter(c => c.nextActionDate && c.nextActionDate < ref).sort((a, b) => a.nextActionDate.localeCompare(b.nextActionDate));
  const noNextOpps = open.filter(o => { const c = contactById(state, o.contactId); return c && !c.nextActionDate; });
  const noNext = [...new Set(noNextOpps.map(o => o.contactId))].map(id => contactById(state, id));
  const toReactivate = cs.filter(c => c.relationStatus === 'a_reactiver' && !openSet.has(c.id) && (c.reactivationDate || c.nextActionDate) && (c.reactivationDate || c.nextActionDate) <= addDays(ref, 7));
  const hotOpps = open.filter(o => oppProba(state, o) >= 60 || (contactById(state, o.contactId) || {}).maturity === 'Chaud')
    .sort((a, b) => oppAmount(state, b) * oppProba(state, b) - oppAmount(state, a) * oppProba(state, a));
  const hot = [...new Set(hotOpps.map(o => o.contactId))].map(id => contactById(state, id));
  const staleDays = state.settings.alerts.staleProposalDays || 7;
  const staleOpps = open.filter(o => ['proposition', 'reflexion'].includes(o.stage) && diffDays(lastExchange(contactById(state, o.contactId) || {}) || ref, ref) >= staleDays);
  const staleProposals = [...new Set(staleOpps.map(o => o.contactId))].map(id => contactById(state, id));
  return { dueToday, late, noNext, toReactivate, hot, hotOpps, staleProposals, staleOpps };
}

// ---------- Contrats, échéanciers ----------
export function buildInstallments({ amountHT, tvaRate, startDate, mode, count }) {
  const total = Number(amountHT) || 0;
  if (!startDate || total <= 0) return [];
  const n = mode === 'comptant' ? 1 : Math.max(1, Math.round(Number(count) || 1));
  const base = Math.floor((total / n) * 100) / 100;
  const out = [];
  for (let i = 0; i < n; i++) {
    const amt = i === n - 1 ? round2(total - base * (n - 1)) : base;
    out.push({ id: `ech_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 7)}`, dueDate: addMonths(startDate, i), amountHT: amt, tvaRate: Number(tvaRate) || 0, invoicedAt: null, invoiceRef: '', paidAt: null, paidTTC: null, payments: [] });
  }
  return out;
}
export function contractStatus(c, ref = today()) {
  if (c.status === 'annule' || c.status === 'suspendu') return c.status;
  if (c.endDate && c.endDate < ref) return 'termine';
  if (c.status === 'termine') return 'termine';
  if (c.startDate && c.startDate > ref) return 'a_venir';
  return 'en_cours';
}
export function isActiveBetween(c, from, to) {
  if (c.status === 'annule' || c.status === 'suspendu') return false;
  if (!c.startDate) return false;
  const end = c.endDate || '9999-12-31';
  return c.startDate <= to && end >= from;
}
export function liveContracts(state) { const deleted = new Set(state.contacts.filter(c => c.deletedAt).map(c => c.id)); return live(state.contracts).filter(c => c.contactId && !deleted.has(c.contactId)); }
export function installmentTTC(i) { return ttc(i.amountHT, i.tvaRate ?? i.rate ?? 0); }
export function paidTTCOf(i) { return round2(sum(installmentPayments(i), p => p.amountTTC)); }
// Reste dû TTC : nul si l'échéance est soldée (ou soldée volontairement malgré un écart)
export function remainingTTC(i) { if (i.paidAt) return 0; return round2(Math.max(0, installmentTTC(i) - paidTTCOf(i))); }
export function installmentState(i) { if (i.paidAt) return 'paye'; return paidTTCOf(i) > 0 ? 'partiel' : 'du'; }
const htOf = (amountTTC, r) => round2((Number(amountTTC) || 0) - tvaOfTtc(amountTTC, r));
// Un contrat suspendu ou annulé ne garantit plus ses échéances non encaissées
export const contractExcluded = k => k.status === 'annule' || k.status === 'suspendu';
export function allInstallments(state, { activity = null, includeExcluded = false } = {}) {
  const out = [];
  for (const c of liveContracts(state)) {
    if (activity && contractActivity(state, c) !== activity) continue;
    for (const i of (c.installments || [])) {
      const rate = i.tvaRate ?? c.tvaRate ?? 0;
      const x = { ...i, tvaRate: rate, rate, contract: c, excluded: contractExcluded(c) };
      if (x.excluded && !includeExcluded && paidTTCOf(x) <= 0) continue;
      out.push(x);
    }
  }
  return out;
}
// Montant HT d'une échéance compté comme « sécurisé » : tout le montant si le contrat est actif, sinon la seule part encaissée
export function securedHTOf(i) { return i.excluded ? Math.min(Number(i.amountHT) || 0, htOf(paidTTCOf(i), i.rate)) : Number(i.amountHT) || 0; }
export function latePayments(state, ref = today()) {
  return allInstallments(state).filter(i => !i.excluded && remainingTTC(i) > 0 && i.dueDate < ref).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}
export function offerKind(state, c) { const o = offerById(state, c.offerId); return o ? o.kind : 'autre'; }

// ---------- Charges ----------
export function recurringOccurrences(r, from, to) {
  if (!r.startDate) return [];
  const step = r.frequency === 'annuel' ? 12 : r.frequency === 'trimestriel' ? 3 : 1;
  const out = []; let d = r.startDate; let guard = 0;
  while (d <= to && guard++ < 600) {
    if (r.endDate && d > r.endDate) break;
    if (d >= from) out.push({ date: d, label: r.label, category: r.category, amountTTC: Number(r.amountTTC) || 0, tvaRate: Number(r.tvaRate) || 0, recurringId: r.id, kind: r.kind || 'fixe' });
    d = addMonths(r.startDate, step * guard);
  }
  return out;
}
export function expensesBetween(state, from, to) {
  const one = live(state.expenses).filter(e => inRange(e.date, from, to)).map(e => ({ date: e.date, label: e.label, category: e.category, amountTTC: Number(e.amountTTC) || 0, tvaRate: Number(e.tvaRate) || 0, kind: e.kind || 'variable', id: e.id }));
  const rec = live(state.recurring).flatMap(r => recurringOccurrences(r, from, to));
  return one.concat(rec).map(e => ({ ...e, tva: tvaOfTtc(e.amountTTC, e.tvaRate), amountHT: round2(e.amountTTC - tvaOfTtc(e.amountTTC, e.tvaRate)) }));
}
const movDir = kind => (MOVEMENT_KINDS.find(k => k.id === kind) || { dir: -1 }).dir;
export function movementsBetween(state, from, to, status = 'reel') {
  return live(state.movements).filter(m => (m.status || 'reel') === status && inRange(m.date, from, to));
}
// Mouvements prévus susceptibles de faire doublon avec un mouvement réel (même type, à 20 jours près)
export function plannedTwins(state, movement) {
  if (!movement || (movement.status || 'reel') !== 'reel' || !movement.date) return [];
  return live(state.movements).filter(m => m.id !== movement.id && m.status === 'prevu' && m.kind === movement.kind && Math.abs(diffDays(m.date, movement.date)) <= 20);
}

// ---------- Paiements reçus ----------
export function paymentsBetween(state, from, to, { activity = null } = {}) {
  const out = [];
  for (const i of allInstallments(state, { activity, includeExcluded: true })) for (const p of installmentPayments(i)) if (inRange(p.date, from, to)) out.push({ date: p.date, amountTTC: Number(p.amountTTC) || 0, rate: i.rate, inst: i });
  return out;
}

// ---------- Synthèse financière d'une période ----------
export function finance(state, from, to, { activity = null } = {}) {
  const contracts = liveContracts(state).filter(c => c.status !== 'annule' && (!activity || contractActivity(state, c) === activity));
  const signedHT = sum(contracts.filter(c => inRange(c.signDate, from, to)), c => c.amountHT);
  const inst = allInstallments(state, { activity, includeExcluded: true });
  const inPeriod = inst.filter(i => inRange(i.dueDate, from, to));
  const securedHT = sum(inPeriod, securedHTOf);
  const suspendedHT = sum(inPeriod.filter(i => i.excluded && i.contract.status === 'suspendu'), i => (Number(i.amountHT) || 0) - securedHTOf(i));
  const invoicedHT = sum(inst.filter(i => !(i.excluded && i.contract.status === 'annule' && paidTTCOf(i) <= 0) && inRange(i.invoicedAt, from, to)), i => i.amountHT);
  const paid = paymentsBetween(state, from, to, { activity });
  const collectedTTC = sum(paid, p => p.amountTTC);
  const tvaCollected = sum(paid, p => tvaOfTtc(p.amountTTC, p.rate));
  const collectedHT = round2(collectedTTC - tvaCollected);
  const exp = activity ? [] : expensesBetween(state, from, to);
  const expensesTTC = sum(exp, e => e.amountTTC);
  const tvaDeductible = sum(exp, e => e.tva);
  const expensesHT = round2(expensesTTC - tvaDeductible);
  const fixedHT = sum(exp.filter(e => e.kind === 'fixe'), e => e.amountHT);
  const mov = activity ? [] : movementsBetween(state, from, to, 'reel');
  const byKind = k => sum(mov.filter(m => m.kind === k), m => m.amount);
  const urssaf = byKind('urssaf'), tvaPaid = byKind('tva'), drawings = byKind('prelevement'), taxes = byKind('impot');
  const tvaNet = round2(tvaCollected - tvaDeductible);
  // Résultat professionnel estimé (recettes encaissées) : recettes HT - charges HT - cotisations - impôts professionnels.
  // Les prélèvements personnels ne sont PAS des charges. Base de calcul à confirmer par l'expert-comptable.
  const result = round2(collectedHT - expensesHT - urssaf - taxes);
  const r = state.settings.urssaf.estimatedRate;
  const urssafEstimate = filled(r) ? round2(Math.max(0, collectedHT - expensesHT - taxes) * Number(r) / 100) : null;
  return { from, to, signedHT: round2(signedHT), securedHT: round2(securedHT), suspendedHT: round2(suspendedHT), invoicedHT: round2(invoicedHT), collectedTTC: round2(collectedTTC), collectedHT, tvaCollected: round2(tvaCollected), tvaDeductible: round2(tvaDeductible), tvaNet, tvaPaid: round2(tvaPaid), tvaToProvision: round2(tvaNet - tvaPaid), expensesTTC: round2(expensesTTC), expensesHT, fixedHT: round2(fixedHT), variableHT: round2(expensesHT - fixedHT), urssaf: round2(urssaf), urssafEstimate, drawings: round2(drawings), taxes: round2(taxes), result };
}

// ---------- Trésorerie ----------
export function cashFlowsBetween(state, fromExcl, to, { forecast = false } = {}) {
  // Flux entre fromExcl (exclu) et to (inclus). En prévision, le reste dû des échéances compte à leur date d'échéance.
  const after = d => d && d > fromExcl && d <= to;
  let inflow = 0, outflow = 0;
  for (const i of allInstallments(state, { includeExcluded: true })) {
    for (const p of installmentPayments(i)) if (after(p.date)) inflow += Number(p.amountTTC) || 0;
    if (forecast && !i.excluded && after(i.dueDate)) inflow += remainingTTC(i);
  }
  for (const e of expensesBetween(state, addDays(fromExcl, 1), to)) outflow += e.amountTTC;
  for (const m of live(state.movements)) {
    if (!after(m.date)) continue;
    if ((m.status || 'reel') === 'prevu' && !forecast) continue;
    if (movDir(m.kind) > 0) inflow += Number(m.amount) || 0; else outflow += Number(m.amount) || 0;
  }
  return { inflow: round2(inflow), outflow: round2(outflow) };
}
export function treasury(state, asOf = today()) {
  const t = state.settings.treasury;
  if (!filled(t.openingBalance) || !t.openingDate) return null;
  if (asOf < t.openingDate) return Number(t.openingBalance);
  const f = cashFlowsBetween(state, t.openingDate, asOf);
  return round2(Number(t.openingBalance) + f.inflow - f.outflow);
}

// ---------- Objectifs ----------
function yearTargets(state, year) {
  const s = state.settings;
  if (Number(year) === Number(s.year)) return { objectives: s.objectives, activityTargets: s.activityTargets };
  return (s.yearArchive || {})[year] || { objectives: {}, activityTargets: {} };
}
export function annualObjective(state, year = state.settings.year, activity = null) {
  const t = yearTargets(state, year);
  const v = activity ? ((t.activityTargets || {})[activity] || {}).annualCA : (t.objectives || {}).annualCA;
  return filled(v) ? Number(v) : null;
}
export function activityObjectivesSum(state, year = state.settings.year) {
  const vals = ACTIVITY_IDS.map(a => annualObjective(state, year, a));
  return vals.some(v => v !== null) ? round2(sum(vals.filter(v => v !== null))) : null;
}
export function monthlyObjective(state, key, activity = null) {
  const y = Number(key.slice(0, 4)); const t = yearTargets(state, y);
  const src = activity ? ((t.activityTargets || {})[activity] || {}) : (t.objectives || {});
  if (!filled(src.annualCA) && !(Array.isArray(src.monthly) && src.monthly.some(filled))) return null;
  const m = Number(key.slice(5, 7)) - 1;
  if (Array.isArray(src.monthly) && filled(src.monthly[m])) return Number(src.monthly[m]);
  if (Array.isArray(src.monthly) && src.monthly.some(filled)) {
    // Mois non renseignés : le reste de l'objectif annuel est réparti sur eux
    const set = src.monthly.filter(filled).map(Number); const free = 12 - set.length;
    return filled(src.annualCA) && free > 0 ? round2(Math.max(0, Number(src.annualCA) - sum(set)) / free) : null;
  }
  return round2(Number(src.annualCA) / 12);
}

// ---------- Échéancier probable d'une opportunité ----------
function activityTarget(state, activity) { return (state.settings.activityTargets || {})[activity] || {}; }
export function cycleDays(state, activity = null, ref = today()) {
  const t = activity ? activityTarget(state, activity).cycleDays : null;
  if (filled(t)) return { days: Number(t), origin: 'cible' };
  const obs = observedCycle(state, activity, ref);
  if (obs.n >= SAMPLE_LEVELS.insufficient) return { days: obs.days, origin: 'observé', n: obs.n };
  return { days: Number(state.settings.forecast.defaultCycleDays) || 45, origin: 'hypothèse par défaut' };
}
export function observedCycle(state, activity = null, ref = today()) {
  const from = addDays(ref, -365);
  const won = liveOpps(state).filter(countable).filter(o => o.status === 'gagnee' && o.kind !== 'renouvellement' && inRange(o.closedDate, from, ref) && o.openedDate && (!activity || oppActivity(state, o) === activity));
  const d = won.map(o => diffDays(o.openedDate, o.closedDate)).filter(x => x !== null && x >= 0);
  return { n: d.length, days: d.length ? Math.round(sum(d) / d.length) : null };
}
export function startDelay(state, offer) { return filled(offer && offer.startDelayDays) ? Number(offer.startDelayDays) : (Number(state.settings.forecast.defaultStartDelayDays) || 0); }
// cache facultatif (Map) : évite de recalculer le cycle observé pour chaque opportunité d'une même liste
export function oppSchedule(state, o, ref = today(), cache = null) {
  const of = oppOffer(state, o); const act = oppActivity(state, o);
  const est = { sign: false, start: false, overdue: false };
  let sign = o.expectedSignDate;
  if (!sign) {
    let cy;
    if (cache) { const key = 'cy:' + (act || ''); if (!cache.has(key)) cache.set(key, cycleDays(state, act, ref).days); cy = cache.get(key); }
    else cy = cycleDays(state, act, ref).days; const base = o.openedDate || ref; sign = addDays(base, cy); est.sign = true; }
  if (sign < ref) { est.overdue = !est.sign; sign = ref; }
  let start = o.expectedStartDate;
  if (!start || start < sign) { start = addDays(sign, startDelay(state, of)); est.start = !o.expectedStartDate; }
  const mode = o.paymentMode || (of && of.paymentMode) || 'mensuel';
  const count = mode === 'comptant' ? 1 : (Number(o.installmentsCount) || Number(of && (of.installments || of.durationMonths)) || 1);
  const amount = oppAmount(state, o);
  const rows = []; const n = Math.max(1, count); const base = Math.floor(amount / n * 100) / 100;
  for (let i = 0; i < n; i++) rows.push({ date: addMonths(start, i), amountHT: i === n - 1 ? round2(amount - base * (n - 1)) : base });
  return { signDate: sign, startDate: start, mode, count: n, amount, installments: rows, estimated: est };
}
// Part du pipeline ouvert qui tomberait dans une période, pondérée par la probabilité de signature
export function pipelineBetween(state, from, to, { activity = null, ref = today() } = {}) {
  let gross = 0, weighted = 0; const items = []; const cache = new Map();
  for (const o of openOpps(state)) {
    if (activity && oppActivity(state, o) !== activity) continue;
    const sc = oppSchedule(state, o, ref, cache); const p = oppProba(state, o) / 100;
    const part = sum(sc.installments.filter(r => inRange(r.date, from, to)), r => r.amountHT);
    if (part > 0) { gross += part; weighted += part * p; items.push({ opp: o, part: round2(part), weighted: round2(part * p), schedule: sc }); }
  }
  return { gross: round2(gross), weighted: round2(weighted), items: items.sort((a, b) => b.weighted - a.weighted) };
}
export function estimatedDatesCount(state, { activity = null, ref = today() } = {}) {
  return openOpps(state).filter(o => (!activity || oppActivity(state, o) === activity) && (!o.expectedSignDate || !o.expectedStartDate)).length;
}

// ---------- Synthèse de l'exercice (consolidée ou par activité) ----------
export function annualSecured(state, year = state.settings.year, activity = null) {
  return round2(sum(allInstallments(state, { activity, includeExcluded: true }).filter(i => inRange(i.dueDate, `${year}-01-01`, `${year}-12-31`)), securedHTOf));
}
export function yearSummary(state, { year = state.settings.year, activity = null, ref = today() } = {}) {
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const fin = finance(state, from, to, { activity });
  const objective = annualObjective(state, year, activity);
  const deferredHT = round2(sum(allInstallments(state, { activity }).filter(i => !i.excluded && i.dueDate > to), i => i.amountHT));
  const pl = pipeline(state, { activity });
  const inYear = pipelineBetween(state, from, to, { activity, ref });
  const later = pipelineBetween(state, addDays(to, 1), '9999-12-31', { activity, ref });
  const secured = fin.securedHT;
  return {
    year, activity, objective, signedHT: fin.signedHT, securedHT: secured, suspendedHT: fin.suspendedHT, invoicedHT: fin.invoicedHT, collectedHT: fin.collectedHT, collectedTTC: fin.collectedTTC,
    remaining: objective === null ? null : round2(Math.max(0, objective - secured)), pct: objective ? round2(secured / objective * 100) : null,
    pipelineGross: pl.total, pipelineWeighted: pl.weighted, openCount: pl.openCount,
    pipelineInYearGross: inYear.gross, pipelineInYearWeighted: inYear.weighted,
    forecast: round2(secured + inYear.weighted), gapToForecast: objective === null ? null : round2(objective - secured - inYear.weighted),
    deferredHT, pipelineDeferredWeighted: later.weighted,
  };
}
export function yearProgress(state, ref = today(), year = null) {
  const y = Number(year || state.settings.year);
  const ys = yearSummary(state, { year: y, ref });
  const start = parseIso(`${y}-01-01`), end = parseIso(`${y}-12-31`), r = parseIso(ref);
  const elapsed = r < start ? 0 : r > end ? 1 : (diffDays(`${y}-01-01`, ref) + 1) / (diffDays(`${y}-01-01`, `${y}-12-31`) + 1);
  // Prévision fin d'exercice = CA sécurisé + part pondérée du pipeline dont l'échéancier probable tombe dans l'exercice
  return { ...ys, year: y, secured: ys.securedHT, elapsedPct: round2(elapsed * 100), pipelineWeighted: ys.pipelineWeighted };
}
// Prévision à 30, 60, 90 jours : CA HT à échoir (contrats signés) + part pondérée du pipeline
export function horizonForecast(state, days, { activity = null, ref = today() } = {}) {
  const to = addDays(ref, days);
  const signed = round2(sum(allInstallments(state, { activity }).filter(i => !i.excluded && inRange(i.dueDate, ref, to)), i => i.amountHT));
  const pl = pipelineBetween(state, ref, to, { activity, ref });
  return { days, signed, pipelineWeighted: pl.weighted, total: round2(signed + pl.weighted) };
}

// ---------- Couverture du pipeline (règle unique, utilisée par l'alerte et la recommandation) ----------
export function coverage(state, ref = today(), activity = null) {
  const ys = yearSummary(state, { activity, ref });
  const threshold = Number(state.settings.alerts.pipelineCoverage) || 1.2;
  if (ys.remaining === null) return { ok: null, ratio: null, threshold, remaining: null, weighted: ys.pipelineInYearWeighted };
  if (ys.remaining <= 0) return { ok: true, ratio: null, threshold, remaining: 0, weighted: ys.pipelineInYearWeighted };
  const ratio = round2(ys.pipelineInYearWeighted / ys.remaining);
  return { ok: ratio >= threshold, ratio, threshold, remaining: ys.remaining, weighted: ys.pipelineInYearWeighted };
}

// ---------- Projection sur 12 mois glissants ----------
export function forecast12(state, ref = today(), months = 12) {
  const startKey = monthKey(ref);
  const cap = capacity(state, ref);
  const drawPlan = Number(state.settings.drawings.monthlyPlanned) || 0;
  const regime = state.settings.tva.regime;
  const simplifiedMonths = (state.settings.tva.simplifiedMonths || [7, 12]).map(Number);
  const rate = state.settings.urssaf.estimatedRate;
  const contracts = liveContracts(state).filter(c => !contractExcluded(c));
  const inst = allInstallments(state, { includeExcluded: true });
  let cash = treasury(state, ref);
  const rows = []; const tvaNetByMonth = {};
  const prevKey = addMonthKey(startKey, -1);
  tvaNetByMonth[prevKey] = finance(state, monthStart(prevKey), monthEnd(prevKey)).tvaNet;
  for (let k = 0; k < months; k++) {
    const key = addMonthKey(startKey, k);
    const from = monthStart(key), to = monthEnd(key);
    const isFirst = k === 0;
    const securedHT = round2(sum(inst.filter(i => inRange(i.dueDate, from, to)), securedHTOf));
    // Encaissements prévus : reste dû des échéances du mois (+ retards reportés sur le 1er mois)
    const expectedTTC = sum(inst.filter(i => !i.excluded && remainingTTC(i) > 0 && inRange(i.dueDate, isFirst ? '0000-01-01' : from, to)), remainingTTC);
    const alreadyTTC = sum(inst.flatMap(i => installmentPayments(i).filter(p => inRange(p.date, from, to))), p => p.amountTTC);
    const active = contracts.filter(c => isActiveBetween(c, from, to));
    const activeIndiv = active.filter(c => contractActivity(state, c) === 'individuel').length;
    const endings = contracts.filter(c => inRange(c.endDate, from, to));
    const objective = monthlyObjective(state, key);
    const plw = pipelineBetween(state, from, to, { ref }).weighted;
    const exp = expensesBetween(state, isFirst ? ref : from, to);
    const expTTC = sum(exp, e => e.amountTTC);
    const tvaDed = sum(expensesBetween(state, from, to), e => e.tva);
    const tvaCol = sum(inst.flatMap(i => installmentPayments(i).filter(p => inRange(p.date, from, to)).map(p => tvaOfTtc(p.amountTTC, i.rate))), x => x)
      + sum(inst.filter(i => !i.excluded && remainingTTC(i) > 0 && inRange(i.dueDate, from, to)), i => tvaOfTtc(remainingTTC(i), i.rate));
    tvaNetByMonth[key] = round2(tvaCol - tvaDed);
    const plannedMov = live(state.movements).filter(m => (m.status || 'reel') === 'prevu' && inRange(m.date, isFirst ? ref : from, to));
    const plannedOut = sum(plannedMov.filter(m => movDir(m.kind) < 0), m => m.amount);
    const plannedIn = sum(plannedMov.filter(m => movDir(m.kind) > 0), m => m.amount);
    const hasPlannedDraw = plannedMov.some(m => m.kind === 'prelevement') || live(state.movements).some(m => (m.status || 'reel') === 'reel' && m.kind === 'prelevement' && inRange(m.date, from, to));
    const drawings = hasPlannedDraw ? 0 : drawPlan;
    const hasPlannedUrssaf = plannedMov.some(m => m.kind === 'urssaf');
    const urssafEst = (!hasPlannedUrssaf && filled(rate)) ? round2(Math.max(0, securedHT - (expTTC - tvaDed)) * Number(rate) / 100) : 0;
    let tvaOut = 0; let tvaToEnter = false;
    const hasPlannedTva = plannedMov.some(m => m.kind === 'tva');
    if (!hasPlannedTva) {
      if (regime === 'reel_normal_mensuel') tvaOut = Math.max(0, tvaNetByMonth[addMonthKey(key, -1)] || 0);
      else if (regime === 'reel_normal_trimestriel' && [1, 4, 7, 10].includes(Number(key.slice(5, 7)))) tvaOut = Math.max(0, sum([1, 2, 3].map(j => tvaNetByMonth[addMonthKey(key, -j)] || 0)));
      else if (regime === 'reel_simplifie' && simplifiedMonths.includes(Number(key.slice(5, 7)))) tvaToEnter = true; // acompte à saisir : jamais 0 implicite
    }
    const outflow = round2(expTTC + plannedOut + drawings + urssafEst + tvaOut);
    const inflow = round2(expectedTTC + plannedIn);
    const cashStart = cash;
    if (cash !== null) cash = round2(cash + inflow - outflow);
    rows.push({ key, objective, securedHT, pipelineWeighted: plw, remainingHT: objective === null ? null : round2(Math.max(0, objective - securedHT)), expectedTTC: round2(expectedTTC), alreadyTTC: round2(alreadyTTC), activeClients: active.length, activeIndividual: activeIndiv, freePlaces: cap.max === null ? null : cap.max - activeIndiv, endings, endingsCount: endings.length, outflow, inflow, expensesTTC: round2(expTTC), drawings: round2(drawings + sum(plannedMov.filter(m => m.kind === 'prelevement'), m => m.amount)), urssafEst, tvaOut: round2(tvaOut), tvaToEnter, cashStart, cashEnd: cash });
  }
  return rows;
}

// ---------- Activité commerciale d'une période (volumes, sans taux) ----------
export function funnel(state, from, to, { activity = null } = {}) {
  const cs = live(state.contacts);
  const within = d => inRange(d, from, to);
  const newContacts = cs.filter(c => within(c.firstContactDate)).length;
  const inbound = cs.filter(c => c.direction === 'entrant' && within(c.firstContactDate)).length;
  let outreach = 0, replies = 0;
  for (const [d, v] of Object.entries(state.activity || {})) if (within(d)) { outreach += Number(v.outreach) || 0; replies += Number(v.replies) || 0; }
  const opps = liveOpps(state).filter(countable).filter(o => !activity || oppActivity(state, o) === activity);
  const reached = s => opps.filter(o => o.stageDates && within(o.stageDates[s])).length;
  const meetingsBooked = reached('rdv_planifie'), meetingsHeld = reached('rdv_realise'), proposals = reached('proposition');
  const signed = opps.filter(o => o.status === 'gagnee' && within(o.closedDate)).length;
  const contractsSigned = liveContracts(state).filter(c => c.status !== 'annule' && within(c.signDate) && (!activity || contractActivity(state, c) === activity));
  const basket = contractsSigned.length ? round2(sum(contractsSigned, c => c.amountHT) / contractsSigned.length) : null;
  const cycles = opps.filter(o => o.status === 'gagnee' && o.kind !== 'renouvellement' && within(o.closedDate) && o.openedDate).map(o => diffDays(o.openedDate, o.closedDate)).filter(x => x !== null && x >= 0);
  return { newContacts, inbound, outreach, replies, meetingsBooked, meetingsHeld, proposals, signed, replyRate: outreach > 0 ? round2(replies / outreach * 100) : null, basket, basketCount: contractsSigned.length, signedHT: round2(sum(contractsSigned, c => c.amountHT)), avgCycleDays: cycles.length ? Math.round(sum(cycles) / cycles.length) : null, cycleCount: cycles.length };
}

// ---------- Conversions par cohorte ----------
// Une cohorte = les opportunités ouvertes sur la période (et, pour la première marche, les contacts apparus sur la période).
// Pour chacune, on regarde jusqu'où elle est allée, quelle que soit la date : un taux ne peut pas dépasser 100 %.
export function reachedIndex(o) {
  let idx = -1;
  FUNNEL.forEach((f, i) => { if (o.stageDates && o.stageDates[f]) idx = Math.max(idx, i); });
  const si = FUNNEL.indexOf(o.stage); if (si > idx) idx = si;
  if (o.status === 'gagnee') idx = 3;
  return idx;
}
export function cohortConversion(state, { from, to, activity = null, offerId = null, source = null, includeRenewals = false } = {}) {
  const kindOk = o => includeRenewals || o.kind !== 'renouvellement';
  const opps = liveOpps(state).filter(countable).filter(o => kindOk(o) && inRange(o.openedDate, from, to)
    && (!activity || oppActivity(state, o) === activity) && (!offerId || o.offerId === offerId) && (!source || oppSource(state, o) === source));
  const at = k => opps.filter(o => reachedIndex(o) >= k).length;
  const booked = at(0), held = at(1), proposals = at(2), signed = at(3);
  const stillOpen = opps.filter(isOpenOpp).length;
  const out = {
    from, to, opportunities: opps.length, booked, held, proposals, signed, stillOpen,
    inProgress: opps.length > 0 && stillOpen / opps.length > 0.3,
    rates: { meetingHeld: rate(held, booked), meetingToProposal: rate(proposals, held), proposalToSign: rate(signed, proposals), meetingToSign: rate(signed, held) },
  };
  // Première marche (contact vers RDV) et taux global : uniquement sans filtre d'activité ou d'offre,
  // car un contact n'a pas d'activité tant qu'aucune affaire n'est ouverte.
  if (!activity && !offerId) {
    const contacts = live(state.contacts).filter(c => inRange(c.firstContactDate, from, to) && (!source || c.source === source));
    const all = liveOpps(state).filter(kindOk);
    const byC = new Map(); for (const o of all) { const v = byC.get(o.contactId) || -1; byC.set(o.contactId, Math.max(v, reachedIndex(o))); }
    const cBooked = contacts.filter(c => (byC.get(c.id) ?? -1) >= 0).length;
    const cSigned = contacts.filter(c => (byC.get(c.id) ?? -1) >= 3).length;
    out.contacts = contacts.length;
    out.rates.contactToMeeting = rate(cBooked, contacts.length);
    out.rates.global = rate(cSigned, contacts.length);
  } else { out.contacts = null; out.rates.contactToMeeting = null; out.rates.global = null; }
  return out;
}

export function sourceStats(state, from, to) {
  const rows = {};
  const get = s => rows[s] || (rows[s] = { source: s, contacts: 0, inbound: 0, meetings: 0, signed: 0, signedHT: 0 });
  const within = d => inRange(d, from, to);
  for (const c of live(state.contacts)) { const s = c.source || 'Non renseignée'; if (within(c.firstContactDate)) { get(s).contacts++; if (c.direction === 'entrant') get(s).inbound++; } }
  for (const o of liveOpps(state)) {
    const s = oppSource(state, o) || 'Non renseignée';
    if (o.stageDates && within(o.stageDates.rdv_planifie)) get(s).meetings++;
    if (o.status === 'gagnee' && within(o.closedDate)) get(s).signed++;
  }
  // Attribution du CA : 100 % à la source de l'opportunité qui a donné le contrat (sinon source du contact). Aucun double comptage.
  for (const k of liveContracts(state)) if (k.status !== 'annule' && within(k.signDate)) get(contractSource(state, k)).signedHT += Number(k.amountHT) || 0;
  return Object.values(rows).map(r => { const co = cohortConversion(state, { from, to, source: r.source === 'Non renseignée' ? '' : r.source }); return { ...r, signedHT: round2(r.signedHT), conversion: r.source === 'Non renseignée' ? null : co.rates.global }; })
    .sort((a, b) => b.signedHT - a.signedHT || b.meetings - a.meetings || b.contacts - a.contacts);
}
export function contractSource(state, k) {
  const o = k.opportunityId ? oppById(state, k.opportunityId) : null;
  return (o && oppSource(state, o)) || (contactById(state, k.contactId) || {}).source || 'Non renseignée';
}

// ---------- Calculateur inversé ----------
export function weeksRemaining(state, ref = today()) {
  const y = Number(state.settings.year);
  const start = ref < `${y}-01-01` ? `${y}-01-01` : ref;
  if (start > `${y}-12-31`) return 0;
  return Math.max(1, Math.ceil((diffDays(start, `${y}-12-31`) + 1) / 7));
}
// Semaines réellement travaillées : semaines restantes moins la part des semaines non travaillées de l'année
export function workedWeeks(state, ref = today(), until = null) {
  const y = Number(state.settings.year); const end = until && until < `${y}-12-31` ? until : `${y}-12-31`;
  const start = ref < `${y}-01-01` ? `${y}-01-01` : ref;
  if (start > end) return 0;
  const cal = (diffDays(start, end) + 1) / 7;
  const off = Number(state.settings.work.weeksOffPerYear) || 0;
  return Math.max(0, round2(cal * (1 - Math.min(off, 51) / 52)));
}
// Part encaissable dans l'exercice d'une nouvelle signature, selon le cycle de vente, le délai de démarrage et l'échéancier
export function inYearRatio(state, { activity = null, ref = today(), cycle = null, delay = null, count = null } = {}) {
  const y = Number(state.settings.year); const yEnd = `${y}-12-31`;
  const of = mainOffer(state, activity);
  const cy = cycle !== null ? Number(cycle) : cycleDays(state, activity, ref).days;
  const dl = delay !== null ? Number(delay) : startDelay(state, of);
  const n = count !== null ? Math.max(1, Number(count)) : Math.max(1, (of && of.paymentMode === 'comptant') ? 1 : Number(of && (of.installments || of.durationMonths)) || 1);
  const deadline = addDays(yEnd, -dl); // dernière date de signature dont le démarrage tombe encore dans l'exercice
  const firstSign = addDays(ref < `${y}-01-01` ? `${y}-01-01` : ref, cy);
  if (firstSign > deadline) return { ratio: 0, deadline, firstSign, cycle: cy, delay: dl, count: n, prospectingUntil: addDays(deadline, -cy) };
  const shares = [];
  for (let d = firstSign; d <= deadline; d = addDays(d, 7)) {
    const start = addDays(d, dl); let inYear = 0;
    for (let i = 0; i < n; i++) if (addMonths(start, i) <= yEnd) inYear++;
    shares.push(inYear / n);
  }
  return { ratio: round2(sum(shares) / shares.length), deadline, firstSign, cycle: cy, delay: dl, count: n, prospectingUntil: addDays(deadline, -cy) };
}
export function mainOffer(state, activity = null) {
  const offers = state.settings.offers.filter(o => o.active !== false && (!activity || o.activity === activity));
  if (!offers.length) return null;
  const used = {}; for (const k of liveContracts(state)) used[k.offerId] = (used[k.offerId] || 0) + 1;
  return offers.slice().sort((a, b) => (used[b.id] || 0) - (used[a.id] || 0) || (Number(!!b.priceHT) - Number(!!a.priceHT)))[0];
}
export function observedRates(state, ref = today(), activity = null) {
  const co = cohortConversion(state, { from: addDays(ref, -365), to: ref, activity });
  const ok = r => (r && r.level !== 'insuffisant' ? r.value : null);
  const f = funnel(state, addDays(ref, -365), ref, { activity });
  return {
    leadToMeeting: ok(co.rates.contactToMeeting), meetingHeld: ok(co.rates.meetingHeld), meetingToProposal: ok(co.rates.meetingToProposal), proposalToSign: ok(co.rates.proposalToSign),
    basket: f.basketCount ? f.basket : null, basketCount: f.basketCount, cohort: co,
  };
}
export function reverseCalc({ objective, secured = 0, pipelineCredit = 0, basket, leadToMeeting, meetingHeld, meetingToProposal, proposalToSign, weeks, ratio = 1, deadline = null }) {
  const missing = [];
  const need = (v, label) => { if (!filled(v) || !(Number(v) > 0)) missing.push(label); return Number(v); };
  const obj = need(objective, 'objectif de chiffre d\'affaires');
  const b = need(basket, 'panier moyen');
  const r1 = need(leadToMeeting, 'taux contact vers rendez-vous'), r2 = need(meetingHeld, 'taux de rendez-vous honorés'), r3 = need(meetingToProposal, 'taux rendez-vous vers proposition'), r4 = need(proposalToSign, 'taux de signature');
  if (missing.length) return { ok: false, missing };
  const remaining = Math.max(0, round2(obj - (Number(secured) || 0) - (Number(pipelineCredit) || 0)));
  const rr = ratio === null || ratio === undefined ? 1 : Number(ratio);
  const usefulValue = round2(b * rr);
  const up = x => Math.max(0, Math.ceil(x - 1e-9));
  if (remaining > 0 && !(usefulValue > 0)) return { ok: true, remaining, unreachable: true, deadline, usefulValue: 0, ratio: rr, progress: obj > 0 ? round2((obj - remaining) / obj * 100) : null };
  const clients = remaining > 0 ? up(remaining / usefulValue) : 0;
  const proposals = up(clients / (r4 / 100));
  const meetingsHeld = up(proposals / (r3 / 100));
  const meetingsBooked = up(meetingsHeld / (r2 / 100));
  const leads = up(meetingsBooked / (r1 / 100));
  const w = Math.max(1, Number(weeks) || 1);
  const pw = x => Math.round(x / w * 10) / 10;
  return { ok: true, remaining, clients, proposals, meetingsHeld, meetingsBooked, leads, weeks: w, ratio: rr, usefulValue, deadline, perWeek: { clients: pw(clients), proposals: pw(proposals), meetingsHeld: pw(meetingsHeld), meetingsBooked: pw(meetingsBooked), leads: pw(leads) }, progress: obj > 0 ? round2((obj - remaining) / obj * 100) : null };
}
// Hypothèses du calculateur pour une activité (ou consolidé si activity = null). Cible saisie, sinon valeur observée.
export function calcInputs(state, ref = today(), activity = null) {
  const s = state.settings; const obs = observedRates(state, ref, activity);
  const t = activity ? (s.activityTargets[activity] || {}) : {};
  const g = s.conversion;
  const pick = (...vals) => { for (const v of vals) if (filled(v)) return Number(v); return null; };
  const ratioInfo = inYearRatio(state, { activity, ref });
  const of = mainOffer(state, activity);
  return {
    activity, objective: annualObjective(state, s.year, activity), secured: annualSecured(state, s.year, activity), pipelineCredit: 0,
    // Par activité : jamais le panier global (une cohorte Pépites ne vaut pas un accompagnement individuel)
    basket: activity ? pick(t.averageBasket, obs.basket, of && of.priceHT) : pick(g.averageBasket, obs.basket),
    leadToMeeting: pick(t.leadToMeeting, g.leadToMeeting, obs.leadToMeeting), meetingHeld: pick(t.meetingHeld, g.meetingHeld, obs.meetingHeld),
    meetingToProposal: pick(t.meetingToProposal, g.meetingToProposal, obs.meetingToProposal), proposalToSign: pick(t.proposalToSign, g.proposalToSign, obs.proposalToSign),
    weeks: Math.max(1, Math.ceil(workedWeeks(state, ref, ratioInfo.prospectingUntil > ref ? ratioInfo.prospectingUntil : null) || 1)),
    ratio: ratioInfo.ratio, deadline: ratioInfo.deadline, ratioInfo, observed: obs,
  };
}
export function activityPlan(state, activity = null, ref = today()) {
  const inp = calcInputs(state, ref, activity);
  const rc = reverseCalc(inp);
  return { inputs: inp, result: rc, capacity: activityCapacity(state, activity, ref, rc.ok ? rc.clients : null, inp.deadline) };
}

// ---------- Capacité et accompagnements ----------
function cohortKey(k) { return k.cohortId || `nom:${k.groupName || 'Groupe sans nom'}`; }
export function capacity(state, ref = today()) {
  const max = state.settings.capacity.maxIndividual;
  const active = liveContracts(state).filter(c => contractStatus(c, ref) === 'en_cours');
  const indiv = active.filter(c => contractActivity(state, c) === 'individuel');
  const collectiveGroups = new Set(active.filter(c => contractActivity(state, c) === 'pepites').map(cohortKey));
  let hours = 0;
  for (const c of active) { if (contractActivity(state, c) === 'pepites') continue; const o = offerById(state, c.offerId); const h = c.hoursPerMonth ?? (o && o.hoursPerMonth); if (h) hours += Number(h); }
  for (const g of collectiveGroups) { const c = active.find(x => cohortKey(x) === g && contractActivity(state, x) === 'pepites'); const o = c && offerById(state, c.offerId); const h = c && (c.hoursPerMonth ?? (o && o.hoursPerMonth)); if (h) hours += Number(h); }
  const maxH = state.settings.capacity.maxHoursWeek ? round2(Number(state.settings.capacity.maxHoursWeek) * 52 / 12) : null;
  const clientIds = new Set(active.map(c => c.contactId));
  const hasMax = filled(max);
  return {
    activeClients: clientIds.size, activeContracts: active.length, individual: indiv.length, groups: collectiveGroups.size,
    max: hasMax ? Number(max) : null, free: hasMax ? Number(max) - indiv.length : null,
    monthlyHours: round2(hours), maxMonthlyHours: maxH, loadPct: maxH ? round2(hours / maxH * 100) : (hasMax ? round2(indiv.length / Number(max) * 100) : null),
  };
}
export function cohortStats(state, cohort, ref = today()) {
  const ks = liveContracts(state).filter(k => k.cohortId === cohort.id && k.status !== 'annule');
  const n = ks.length; const min = filled(cohort.minParticipants) ? Number(cohort.minParticipants) : null; const max = filled(cohort.maxParticipants) ? Number(cohort.maxParticipants) : null;
  const openOppsFor = openOpps(state).filter(o => o.cohortId === cohort.id);
  return { cohort, participants: n, contracts: ks, min, max, free: max === null ? null : Math.max(0, max - n), belowMin: min !== null && n < min, revenueHT: round2(sum(ks, k => k.amountHT)), openOpps: openOppsFor.length, daysToStart: cohort.startDate ? diffDays(ref, cohort.startDate) : null, status: !cohort.startDate ? 'a_planifier' : cohort.startDate > ref ? 'a_venir' : (cohort.endDate && cohort.endDate < ref ? 'terminee' : 'en_cours') };
}
export function activityCapacity(state, activity, ref = today(), needed = null, deadline = null) {
  if (activity === 'individuel') {
    const cap = capacity(state, ref); if (cap.max === null) return { known: false, text: 'Capacité maximale à renseigner (Paramètres > Commercial et capacité).' };
    const endings = deadline ? liveContracts(state).filter(k => !contractExcluded(k) && contractActivity(state, k) === 'individuel' && k.endDate && k.endDate >= ref && k.endDate <= deadline).length : 0;
    const available = Math.max(0, cap.free) + endings;
    return { known: true, free: cap.free, endings, available, needed, ok: needed === null ? null : needed <= available, text: `${Math.max(0, cap.free)} place(s) libre(s) aujourd'hui, ${endings} fin(s) d'accompagnement d'ici la date limite.` };
  }
  if (activity === 'pepites') {
    const coh = live(state.cohorts).map(c => cohortStats(state, c, ref)).filter(x => x.status === 'a_venir' || x.status === 'a_planifier' || x.status === 'en_cours');
    const withMax = coh.filter(x => x.max !== null);
    if (!withMax.length) return { known: false, text: 'Places maximales des cohortes à renseigner (Clients > Les Pépites).' };
    const available = sum(withMax.filter(x => x.status !== 'en_cours'), x => x.free);
    return { known: true, available, needed, ok: needed === null ? null : needed <= available, text: `${available} place(s) disponible(s) dans les cohortes à venir.` };
  }
  return { known: false, text: 'Capacité en heures détaillée en version 2.1.' };
}
export function endingWithin(state, days, ref = today()) {
  const lim = addDays(ref, days);
  return liveContracts(state).filter(c => !contractExcluded(c) && c.endDate && c.endDate >= ref && c.endDate <= lim).sort((a, b) => a.endDate.localeCompare(b.endDate));
}
export function upcomingInstallments(state, days, ref = today()) {
  const lim = addDays(ref, days);
  return allInstallments(state).filter(i => !i.excluded && remainingTTC(i) > 0 && i.dueDate >= ref && i.dueDate <= lim).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}
export function hasOpenRenewal(state, contract) { return openOpps(state).some(o => o.contactId === contract.contactId && o.kind !== 'nouvelle'); }

// ---------- Recommandations hebdomadaires (règles transparentes) ----------
// score = impact x 2 + urgence (chacun noté de 1 à 5)
export function recommendations(state, ref = today()) {
  const out = [];
  const add = (id, title, detail, why, impact, urgency, link, category = 'acquisition') => out.push({ id, title, detail, why, impact, urgency, score: impact * 2 + urgency, link, category });
  const f = followups(state, ref);
  const names = arr => arr.slice(0, 4).map(contactName).join(', ') + (arr.length > 4 ? `, +${arr.length - 4}` : '');
  if (f.late.length) add('relances_retard', `Traiter ${f.late.length} relance${f.late.length > 1 ? 's' : ''} en retard`, names(f.late), 'Règle : une relance dont la date est dépassée fait baisser la probabilité de signature. Impact 4, urgence 5.', 4, 5, '#/crm?filtre=retard', 'relance');
  if (f.staleProposals.length) add('propositions', `Relancer ${f.staleProposals.length} proposition${f.staleProposals.length > 1 ? 's' : ''} en attente`, names(f.staleProposals), `Règle : proposition ou réflexion sans échange depuis au moins ${state.settings.alerts.staleProposalDays} jours (seuil modifiable). Impact 5, urgence 4.`, 5, 4, '#/crm?filtre=propositions', 'relance');
  const hot = f.hot.filter(c => !f.late.includes(c) && !f.staleProposals.includes(c));
  if (hot.length) add('chaudes', `Faire avancer ${hot.length} opportunité${hot.length > 1 ? 's' : ''} chaude${hot.length > 1 ? 's' : ''}`, names(hot), 'Règle : probabilité de signature d\'au moins 60 % ou maturité « Chaud ». Impact 5, urgence 3.', 5, 3, '#/crm', 'relance');
  const endDays = state.settings.alerts.endingSoonDays || 60;
  const ending = endingWithin(state, endDays, ref).filter(c => !c.renewalHandled && !hasOpenRenewal(state, c));
  if (ending.length) {
    const minD = Math.min(...ending.map(c => diffDays(ref, c.endDate)));
    add('renouvellements', `Proposer la suite à ${ending.length} client${ending.length > 1 ? 's' : ''} en fin d'accompagnement`, ending.slice(0, 4).map(c => `${contactName(contactById(state, c.contactId))} (fin le ${c.endDate.split('-').reverse().join('/')})`).join(', '), `Règle : accompagnement se terminant dans moins de ${endDays} jours, renouvellement non traité. Impact 4, urgence ${minD <= 30 ? 5 : 3}.`, 4, minD <= 30 ? 5 : 3, '#/clients?vue=fins', 'relance');
  }
  const plan = activityPlan(state, null, ref); const rc = plan.result; const cov = coverage(state, ref);
  if (rc.ok && rc.remaining > 0 && cov.ok === false) {
    const src = sourceStats(state, addDays(ref, -365), ref).find(s => s.signed > 0 || s.meetings > 0);
    const nb = rc.unreachable ? 1 : Math.max(1, Math.ceil(rc.perWeek.meetingsBooked));
    add('pipeline', `Obtenir ${nb} rendez-vous découverte cette semaine`, `Il reste ${Math.round(rc.remaining).toLocaleString('fr-FR')} € HT à sécuriser ; le pipeline pondéré encaissable dans l'exercice couvre ${Math.round(cov.ratio * 100)} % de ce reste.${src ? ` Canal le plus productif sur 12 mois : ${src.source}.` : ''}`, `Règle : pipeline pondéré encaissable dans l'exercice inférieur à ${String(cov.threshold).replace('.', ',')} fois le CA restant à sécuriser (seuil modifiable, règle commune avec l'alerte). Impact 5, urgence ${cov.ratio < cov.threshold / 2 ? 4 : 3}.`, 5, cov.ratio < cov.threshold / 2 ? 4 : 3, '#/pilotage', 'acquisition');
  } else if (!rc.ok) {
    add('parametrer', 'Renseigner tes objectifs et taux de conversion', `Données manquantes : ${rc.missing.join(', ')}.`, 'Règle : sans ces hypothèses, le cockpit ne peut pas calculer le nombre de rendez-vous à générer. Impact 3, urgence 3.', 3, 3, '#/parametres', 'structuration');
  }
  const wk = weekStart(ref); const fw = funnel(state, wk, addDays(wk, 6));
  const targetLeads = Number(state.settings.objectives.weeklyLeads) || (rc.ok && !rc.unreachable ? Math.ceil(rc.perWeek.leads) : 0);
  const dayIdx = diffDays(wk, ref);
  if (targetLeads && fw.newContacts < targetLeads && dayIdx >= 2) add('leads', `Générer ${targetLeads - fw.newContacts} nouveau${targetLeads - fw.newContacts > 1 ? 'x' : ''} contact${targetLeads - fw.newContacts > 1 ? 's' : ''} d'ici dimanche`, `${fw.newContacts} sur ${targetLeads} cette semaine.`, 'Règle : objectif hebdomadaire de nouveaux contacts non atteint à partir du mercredi. Impact 4, urgence ' + (dayIdx >= 4 ? 4 : 3) + '.', 4, dayIdx >= 4 ? 4 : 3, '#/pilotage', 'acquisition');
  const cap = capacity(state, ref);
  if (cap.free !== null && cap.free > 0) add('places', `${cap.free} place${cap.free > 1 ? 's' : ''} libre${cap.free > 1 ? 's' : ''} en accompagnement individuel`, 'Chaque place libre est du chiffre d\'affaires non réalisé. Cible tes contacts « Intérêt exprimé » et tes recommandations.', 'Règle : capacité maximale non atteinte. Impact 3, urgence 2.', 3, 2, '#/crm', 'acquisition');
  if (f.noNext.length) add('sans_action', `Définir la prochaine action de ${f.noNext.length} opportunité${f.noNext.length > 1 ? 's' : ''}`, names(f.noNext), 'Règle : une opportunité ouverte sans prochaine action datée finit par être oubliée. Impact 3, urgence 3.', 3, 3, '#/crm?filtre=sans_action', 'relance');
  if (f.toReactivate.length) add('reactiver', `Réactiver ${f.toReactivate.length} contact${f.toReactivate.length > 1 ? 's' : ''}`, names(f.toReactivate), 'Règle : contact « À réactiver » dont la date de réactivation arrive dans les 7 jours. Impact 3, urgence 2.', 3, 2, '#/crm?filtre=reactiver', 'relance');
  const lp = latePayments(state, ref);
  if (lp.length) add('impayes', `Relancer ${lp.length} paiement${lp.length > 1 ? 's' : ''} en retard`, lp.slice(0, 4).map(i => contactName(contactById(state, i.contract.contactId))).join(', '), 'Règle : échéance dépassée et non encaissée en totalité. Impact 3, urgence 4.', 3, 4, '#/finances?vue=echeances', 'admin');
  return out.sort((a, b) => b.score - a.score);
}

// ---------- Alertes ----------
export function alerts(state, ref = today(), backup = {}) {
  const out = []; const A = state.settings.alerts;
  const push = (level, text, link) => out.push({ level, text, link });
  if (!state.meta.demo) {
    if (backup.status === 'error') push('danger', 'La dernière sauvegarde automatique a échoué.', '#/parametres?vue=sauvegardes');
    else if (backup.status === 'permission') push('danger', 'L\'autorisation d\'écrire dans le dossier de sauvegarde doit être renouvelée.', '#/parametres?vue=sauvegardes');
    const last = [backup.lastOk, backup.lastExport].filter(Boolean).sort().pop() || null;
    const days = last ? diffDays(last.slice(0, 10), ref) : null;
    if (!(backup.folder && backup.status === 'ok') && (days === null || days >= (A.backupReminderDays || 7))) push('warning', last ? `Aucune sauvegarde depuis ${days} jours.` : 'Aucune sauvegarde externe configurée.', '#/parametres?vue=sauvegardes');
  }
  const lp = latePayments(state, ref);
  if (lp.length) push('warning', `${lp.length} paiement(s) en retard pour ${Math.round(sum(lp, remainingTTC)).toLocaleString('fr-FR')} € TTC restant dus.`, '#/finances?vue=echeances');
  const f = followups(state, ref);
  if (f.late.length) push('warning', `${f.late.length} relance(s) en retard.`, '#/crm?filtre=retard');
  const cap = capacity(state, ref);
  if (cap.loadPct !== null && cap.loadPct >= (A.overloadPct || 90)) push('warning', `Charge de travail à ${Math.round(cap.loadPct)} % de ta capacité : risque de surcharge.`, '#/clients');
  const fc = (filled(A.lowCashThreshold) || state.settings.tva.regime === 'reel_simplifie') ? forecast12(state, ref) : null;
  if (filled(A.lowCashThreshold)) {
    const low = fc.find(r => r.cashEnd !== null && r.cashEnd < Number(A.lowCashThreshold));
    if (low) push('danger', `Trésorerie prévisionnelle sous le seuil d'alerte en ${low.key.split('-').reverse().join('/')}.`, '#/finances?vue=previsionnel');
  }
  if (fc && fc.some(r => r.tvaToEnter)) push('warning', 'Régime réel simplifié : saisis tes acomptes de TVA en mouvements prévus, sinon le prévisionnel de trésorerie ne les compte pas.', '#/finances?vue=mouvements');
  const cov = coverage(state, ref);
  if (cov.ok === false) push('warning', `Pipeline insuffisant : la part pondérée encaissable dans l'exercice couvre ${Math.round(cov.ratio * 100)} % du CA restant à sécuriser (seuil ${Math.round(cov.threshold * 100)} %).`, '#/pilotage');
  for (const x of live(state.cohorts).map(c => cohortStats(state, c, ref))) if (x.status === 'a_venir' && x.belowMin && x.daysToStart !== null && x.daysToStart <= 45) push('warning', `Cohorte « ${x.cohort.name} » : ${x.participants} participant(s) sur ${x.min} minimum, démarrage dans ${x.daysToStart} jours.`, '#/clients?vue=pepites');
  return out;
}

// ---------- Plan d'action ----------
export function actionScore(a, ref = today()) {
  const d = a.dueDate ? diffDays(ref, a.dueDate) : null;
  const urgency = d === null ? 1 : d < 0 ? 5 : d <= 1 ? 4 : d <= 3 ? 3 : d <= 7 ? 2 : 1;
  const impact = Number(a.impact) || 2;
  const prio = Number(a.priority) || 2;
  const commercial = ['acquisition', 'relance', 'rdv'].includes(a.category) ? 1 : 0;
  return { score: urgency * 2 + impact * 2 + prio + commercial, urgency, impact, prio, commercial };
}
export function weekAgenda(state, ref = today()) {
  const from = weekStart(ref), to = addDays(from, 6);
  const open = openOpps(state);
  const rdvContacts = new Set(open.filter(o => o.stage === 'rdv_planifie').map(o => o.contactId));
  const openSet = new Set(open.map(o => o.contactId));
  const contacts = live(state.contacts);
  const engagedW = engagedSet(state);
  const followupsWeek = contacts.filter(c => (openSet.has(c.id) || isProspect(state, c, engagedW) || c.relationStatus === 'a_reactiver') && c.nextActionDate && c.nextActionDate <= to && !rdvContacts.has(c.id)).sort((a, b) => a.nextActionDate.localeCompare(b.nextActionDate));
  const meetings = contacts.filter(c => rdvContacts.has(c.id) && c.nextActionDate && inRange(c.nextActionDate, from, to)).map(c => ({ date: c.nextActionDate, label: `RDV découverte : ${contactName(c)}`, contactId: c.id }));
  const sessions = liveContracts(state).filter(k => k.nextSession && inRange(k.nextSession, from, to)).map(k => ({ date: k.nextSession, label: `Séance : ${contactName(contactById(state, k.contactId))}`, contractId: k.id }));
  return { from, to, followups: followupsWeek, meetings: meetings.concat(sessions).sort((a, b) => a.date.localeCompare(b.date)) };
}

export function monthlySeries(state, year, activity = null) {
  const out = [];
  for (let m = 1; m <= 12; m++) {
    const key = `${year}-${String(m).padStart(2, '0')}`;
    const f = finance(state, monthStart(key), monthEnd(key), { activity });
    out.push({ key, objective: monthlyObjective(state, key, activity), secured: f.securedHT, collectedHT: f.collectedHT, signedHT: f.signedHT });
  }
  return out;
}
// ---------- Consultation par année (sans toucher à l'exercice piloté) ----------
// Années proposées : celles qui portent un contrat ou une échéance, plus l'exercice piloté et l'année en cours
export function yearsWithData(state, ref = today()) {
  const ys = new Set([Number(state.settings.year), Number(ref.slice(0, 4))]);
  for (const k of liveContracts(state)) for (const d of [k.signDate, ...(k.installments || []).map(i => i.dueDate)]) if (d) ys.add(Number(d.slice(0, 4)));
  return [...ys].filter(y => y >= 2000 && y <= 2100).sort((a, b) => a - b);
}
// Année lue dans l'adresse (#/...?annee=2026) : nulle si absente ou inconnue
export function pickYear(state, value, ref = today()) { const y = Number(value); return yearsWithData(state, ref).includes(y) ? y : null; }
// Contrats qui concernent une année : signés, échus ou actifs dans l'année. Renvoie Map(id du contrat -> CA HT sécurisé de l'année)
export function contractsOfYear(state, year) {
  const from = `${year}-01-01`, to = `${year}-12-31`; const out = new Map();
  for (const k of liveContracts(state)) if (inRange(k.signDate, from, to) || isActiveBetween(k, from, to)) out.set(k.id, 0);
  for (const i of allInstallments(state, { includeExcluded: true })) if (inRange(i.dueDate, from, to)) out.set(i.contract.id, round2((out.get(i.contract.id) || 0) + securedHTOf(i)));
  return out;
}
export function revenueByOffer(state, year) {
  const map = {};
  for (const i of allInstallments(state, { includeExcluded: true })) if (inRange(i.dueDate, `${year}-01-01`, `${year}-12-31`)) {
    const o = offerById(state, i.contract.offerId); const k = o ? o.name : 'Autre';
    map[k] = round2((map[k] || 0) + securedHTOf(i));
  }
  return Object.entries(map).map(([label, value]) => ({ label, value })).filter(x => x.value > 0).sort((a, b) => b.value - a.value);
}
export function clientsEvolution(state, ref = today(), back = 6, fwd = 6) {
  const out = []; const startKey = addMonthKey(monthKey(ref), -back);
  const cs = liveContracts(state).filter(c => !contractExcluded(c));
  for (let k = 0; k <= back + fwd; k++) {
    const key = addMonthKey(startKey, k);
    const act = cs.filter(c => isActiveBetween(c, monthStart(key), monthEnd(key)));
    out.push({ key, total: new Set(act.map(c => c.contactId)).size, individual: act.filter(c => contractActivity(state, c) === 'individuel').length, future: key > monthKey(ref) });
  }
  return out;
}

export { stageLabel };
