// Moteur de calcul : toutes les données affichées sont calculées ici à partir des saisies.
// Module pur (sans DOM), couvert par les tests automatisés.
import { round2, sum, ttc, tvaOfTtc, today, addDays, addMonths, diffDays, monthKey, monthStart, monthEnd, addMonthKey, inRange, weekStart, parseIso } from './util.js';
import { OPEN_STAGES, FUNNEL, STAGE_IDS, stageLabel, MOVEMENT_KINDS } from './schema.js';

export const live = arr => (arr || []).filter(x => !x.deletedAt);
export const offerById = (state, id) => state.settings.offers.find(o => o.id === id) || null;
export const contactById = (state, id) => state.contacts.find(c => c.id === id) || null;
export const contactName = c => c ? ([c.firstName, c.lastName].filter(Boolean).join(' ') || c.company || 'Sans nom') : 'Contact supprimé';

export const DEFAULT_STAGE_PROBA = { identifie: 5, relation: 10, interet: 20, rdv_planifie: 30, rdv_realise: 40, proposition: 50, reflexion: 60, signe: 100, non_signe: 0, reactiver: 0 };

// ---------- Contacts et pipeline ----------
export function setStage(contact, stage, date = today()) {
  contact.stage = stage;
  contact.stageDates = contact.stageDates || {};
  const fi = FUNNEL.indexOf(stage);
  if (fi >= 0) { for (let i = 0; i <= fi; i++) if (!contact.stageDates[FUNNEL[i]]) contact.stageDates[FUNNEL[i]] = date; }
  else if (!contact.stageDates[stage]) contact.stageDates[stage] = date;
  return contact;
}
export function contactAmount(state, c) {
  if (c.amount !== null && c.amount !== undefined && c.amount !== '') return Number(c.amount) || 0;
  const o = c.offerId ? offerById(state, c.offerId) : null;
  return o && o.priceHT ? Number(o.priceHT) : 0;
}
export function contactProba(state, c) {
  if (c.probability !== null && c.probability !== undefined && c.probability !== '') return Number(c.probability);
  const p = (state.settings.stageProbabilities || DEFAULT_STAGE_PROBA)[c.stage];
  return p === undefined ? 0 : p;
}
export function lastExchange(c) {
  const dates = (c.history || []).map(h => h.date).filter(Boolean);
  if (c.lastExchangeDate) dates.push(c.lastExchangeDate);
  return dates.sort().pop() || c.firstContactDate || null;
}
export function pipeline(state) {
  const open = live(state.contacts).filter(c => OPEN_STAGES.includes(c.stage));
  const total = sum(open, c => contactAmount(state, c));
  const weighted = sum(open, c => contactAmount(state, c) * contactProba(state, c) / 100);
  const byStage = {};
  for (const id of STAGE_IDS) byStage[id] = { count: 0, amount: 0 };
  for (const c of live(state.contacts)) { const b = byStage[c.stage]; if (b) { b.count++; b.amount += contactAmount(state, c); } }
  return { total: round2(total), weighted: round2(weighted), openCount: open.length, byStage };
}
export function followups(state, ref = today()) {
  const cs = live(state.contacts);
  const open = cs.filter(c => OPEN_STAGES.includes(c.stage));
  const dueToday = open.filter(c => c.nextActionDate === ref);
  const late = open.filter(c => c.nextActionDate && c.nextActionDate < ref).sort((a, b) => a.nextActionDate.localeCompare(b.nextActionDate));
  const noNext = open.filter(c => !c.nextActionDate);
  const toReactivate = cs.filter(c => c.stage === 'reactiver' && c.nextActionDate && c.nextActionDate <= addDays(ref, 7));
  const hot = open.filter(c => contactProba(state, c) >= 60 || c.maturity === 'Chaud')
    .sort((a, b) => contactAmount(state, b) * contactProba(state, b) - contactAmount(state, a) * contactProba(state, a));
  const staleDays = state.settings.alerts.staleProposalDays || 7;
  const staleProposals = open.filter(c => ['proposition', 'reflexion'].includes(c.stage) && (diffDays(lastExchange(c) || ref, ref) >= staleDays));
  return { dueToday, late, noNext, toReactivate, hot, staleProposals };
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
    out.push({ id: `ech_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 7)}`, dueDate: addMonths(startDate, i), amountHT: amt, tvaRate: Number(tvaRate) || 0, invoicedAt: null, invoiceRef: '', paidAt: null, paidTTC: null });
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
  if (c.status === 'annule') return false;
  if (!c.startDate) return false;
  const end = c.endDate || '9999-12-31';
  return c.startDate <= to && end >= from;
}
export function liveContracts(state) { return live(state.contracts).filter(c => c.contactId && !(contactById(state, c.contactId) || {}).deletedAt); }
export function allInstallments(state) {
  const out = [];
  for (const c of liveContracts(state)) for (const i of (c.installments || [])) {
    if (c.status === 'annule' && !i.paidAt) continue;
    out.push({ ...i, contract: c, rate: i.tvaRate ?? c.tvaRate ?? 0 });
  }
  return out;
}
export function installmentTTC(i) { return ttc(i.amountHT, i.tvaRate ?? i.rate ?? 0); }
export function latePayments(state, ref = today()) {
  return allInstallments(state).filter(i => !i.paidAt && i.dueDate < ref).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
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

// ---------- Synthèse financière d'une période ----------
export function finance(state, from, to) {
  const contracts = liveContracts(state).filter(c => c.status !== 'annule');
  const signedHT = sum(contracts.filter(c => inRange(c.signDate, from, to)), c => c.amountHT);
  const inst = allInstallments(state);
  const securedHT = sum(inst.filter(i => inRange(i.dueDate, from, to)), i => i.amountHT);
  const invoicedHT = sum(inst.filter(i => inRange(i.invoicedAt, from, to)), i => i.amountHT);
  const paid = inst.filter(i => inRange(i.paidAt, from, to));
  const collectedTTC = sum(paid, i => i.paidTTC ?? installmentTTC(i));
  const tvaCollected = sum(paid, i => tvaOfTtc(i.paidTTC ?? installmentTTC(i), i.rate));
  const collectedHT = round2(collectedTTC - tvaCollected);
  const exp = expensesBetween(state, from, to);
  const expensesTTC = sum(exp, e => e.amountTTC);
  const tvaDeductible = sum(exp, e => e.tva);
  const expensesHT = round2(expensesTTC - tvaDeductible);
  const fixedHT = sum(exp.filter(e => e.kind === 'fixe'), e => e.amountHT);
  const mov = movementsBetween(state, from, to, 'reel');
  const byKind = k => sum(mov.filter(m => m.kind === k), m => m.amount);
  const urssaf = byKind('urssaf'), tvaPaid = byKind('tva'), drawings = byKind('prelevement'), taxes = byKind('impot');
  const tvaNet = round2(tvaCollected - tvaDeductible);
  // Résultat professionnel estimé (BNC, recettes encaissées) : recettes HT - charges HT - cotisations - impôts professionnels
  // Les prélèvements personnels ne sont PAS des charges.
  const result = round2(collectedHT - expensesHT - urssaf - taxes);
  const rate = state.settings.urssaf.estimatedRate;
  const urssafEstimate = (rate !== null && rate !== undefined && rate !== '') ? round2(Math.max(0, collectedHT - expensesHT - taxes) * Number(rate) / 100) : null;
  return { from, to, signedHT: round2(signedHT), securedHT: round2(securedHT), invoicedHT: round2(invoicedHT), collectedTTC: round2(collectedTTC), collectedHT, tvaCollected: round2(tvaCollected), tvaDeductible: round2(tvaDeductible), tvaNet, tvaPaid: round2(tvaPaid), tvaToProvision: round2(tvaNet - tvaPaid), expensesTTC: round2(expensesTTC), expensesHT, fixedHT: round2(fixedHT), variableHT: round2(expensesHT - fixedHT), urssaf: round2(urssaf), urssafEstimate, drawings: round2(drawings), taxes: round2(taxes), result };
}

// ---------- Trésorerie ----------
export function cashFlowsBetween(state, fromExcl, to, { forecast = false } = {}) {
  // Flux de trésorerie entre fromExcl (exclu) et to (inclus). En prévision, les échéances non payées comptent à leur date d'échéance.
  const after = d => d && d > fromExcl && d <= to;
  let inflow = 0, outflow = 0;
  for (const i of allInstallments(state)) {
    if (i.paidAt) { if (after(i.paidAt)) inflow += i.paidTTC ?? installmentTTC(i); }
    else if (forecast && after(i.dueDate)) inflow += installmentTTC(i);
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
  if (t.openingBalance === null || t.openingBalance === undefined || t.openingBalance === '' || !t.openingDate) return null;
  if (asOf < t.openingDate) return Number(t.openingBalance);
  const f = cashFlowsBetween(state, t.openingDate, asOf);
  return round2(Number(t.openingBalance) + f.inflow - f.outflow);
}

export function monthlyObjective(state, key) {
  const o = state.settings.objectives; const y = Number(key.slice(0, 4));
  if (y !== Number(state.settings.year) || !o.annualCA) return null;
  const m = Number(key.slice(5, 7)) - 1;
  if (Array.isArray(o.monthly) && o.monthly[m] !== null && o.monthly[m] !== undefined && o.monthly[m] !== '') return Number(o.monthly[m]);
  return round2(Number(o.annualCA) / 12);
}

// Projection sur 12 mois glissants à partir du mois de référence
export function forecast12(state, ref = today(), months = 12) {
  const startKey = monthKey(ref);
  const cap = Number(state.settings.capacity.maxIndividual) || null;
  const drawPlan = Number(state.settings.drawings.monthlyPlanned) || 0;
  const regime = state.settings.tva.regime;
  const rate = state.settings.urssaf.estimatedRate;
  const contracts = liveContracts(state).filter(c => c.status !== 'annule');
  const inst = allInstallments(state);
  let cash = treasury(state, ref);
  const rows = []; const tvaNetByMonth = {};
  // TVA nette du mois précédent le début (pour le paiement en début de projection)
  const prevKey = addMonthKey(startKey, -1);
  const prevFin = finance(state, monthStart(prevKey), monthEnd(prevKey));
  tvaNetByMonth[prevKey] = prevFin.tvaNet;
  for (let k = 0; k < months; k++) {
    const key = addMonthKey(startKey, k);
    const from = monthStart(key), to = monthEnd(key);
    const isFirst = k === 0;
    const securedHT = round2(sum(inst.filter(i => inRange(i.dueDate, from, to)), i => i.amountHT));
    // Encaissements prévus : échéances non payées du mois (+ retards reportés sur le 1er mois) et paiements déjà reçus dans le mois
    let expectedTTC = sum(inst.filter(i => !i.paidAt && inRange(i.dueDate, isFirst ? '0000-01-01' : from, to)), i => installmentTTC(i));
    const alreadyTTC = sum(inst.filter(i => i.paidAt && inRange(i.paidAt, from, to)), i => i.paidTTC ?? installmentTTC(i));
    const active = contracts.filter(c => isActiveBetween(c, from, to));
    const activeIndiv = active.filter(c => offerKind(state, c) === 'individuel').length;
    const endings = contracts.filter(c => inRange(c.endDate, from, to));
    const objective = monthlyObjective(state, key);
    // Sorties prévues
    const exp = expensesBetween(state, isFirst ? ref : from, to);
    const expTTC = sum(exp, e => e.amountTTC);
    const tvaDed = sum(expensesBetween(state, from, to), e => e.tva);
    const tvaCol = sum(inst.filter(i => i.paidAt ? inRange(i.paidAt, from, to) : inRange(i.dueDate, from, to)), i => tvaOfTtc(i.paidAt ? (i.paidTTC ?? installmentTTC(i)) : installmentTTC(i), i.rate));
    tvaNetByMonth[key] = round2(tvaCol - tvaDed);
    const plannedMov = live(state.movements).filter(m => (m.status || 'reel') === 'prevu' && inRange(m.date, isFirst ? ref : from, to));
    const plannedOut = sum(plannedMov.filter(m => movDir(m.kind) < 0), m => m.amount);
    const plannedIn = sum(plannedMov.filter(m => movDir(m.kind) > 0), m => m.amount);
    const hasPlannedDraw = plannedMov.some(m => m.kind === 'prelevement') || live(state.movements).some(m => (m.status || 'reel') === 'reel' && m.kind === 'prelevement' && inRange(m.date, from, to));
    const drawings = hasPlannedDraw ? 0 : drawPlan;
    const hasPlannedUrssaf = plannedMov.some(m => m.kind === 'urssaf');
    const urssafEst = (!hasPlannedUrssaf && rate !== null && rate !== undefined && rate !== '') ? round2(Math.max(0, securedHT - (expTTC - tvaDed)) * Number(rate) / 100) : 0;
    let tvaOut = 0;
    const hasPlannedTva = plannedMov.some(m => m.kind === 'tva');
    if (!hasPlannedTva) {
      if (regime === 'reel_normal_mensuel') tvaOut = Math.max(0, tvaNetByMonth[addMonthKey(key, -1)] || 0);
      else if (regime === 'reel_normal_trimestriel' && [1, 4, 7, 10].includes(Number(key.slice(5, 7)))) tvaOut = Math.max(0, sum([1, 2, 3].map(j => tvaNetByMonth[addMonthKey(key, -j)] || 0)));
    }
    const outflow = round2(expTTC + plannedOut + drawings + urssafEst + tvaOut);
    const inflow = round2(expectedTTC + plannedIn);
    const cashStart = cash;
    if (cash !== null) cash = round2(cash + inflow - outflow);
    rows.push({ key, objective, securedHT, remainingHT: objective === null ? null : round2(Math.max(0, objective - securedHT)), expectedTTC: round2(expectedTTC), alreadyTTC: round2(alreadyTTC), activeClients: active.length, activeIndividual: activeIndiv, freePlaces: cap === null ? null : cap - activeIndiv, endings, endingsCount: endings.length, outflow, inflow, expensesTTC: round2(expTTC), drawings: round2(drawings + sum(plannedMov.filter(m => m.kind === 'prelevement'), m => m.amount)), urssafEst, tvaOut: round2(tvaOut), cashStart, cashEnd: cash });
  }
  return rows;
}

// Scénarios simples de trésorerie : encaissements prévus pondérés + CA restant à sécuriser partiellement signé
export function annualSecured(state, year = state.settings.year) {
  return round2(sum(allInstallments(state).filter(i => inRange(i.dueDate, `${year}-01-01`, `${year}-12-31`)), i => i.amountHT));
}

// ---------- Activité commerciale (entonnoir) ----------
export function funnel(state, from, to) {
  const cs = live(state.contacts);
  const within = d => inRange(d, from, to);
  const newContacts = cs.filter(c => within(c.firstContactDate)).length;
  const inbound = cs.filter(c => c.direction === 'entrant' && within(c.firstContactDate)).length;
  let outreach = 0, replies = 0;
  for (const [d, v] of Object.entries(state.activity || {})) if (within(d)) { outreach += Number(v.outreach) || 0; replies += Number(v.replies) || 0; }
  const reached = s => cs.filter(c => c.stageDates && within(c.stageDates[s])).length;
  const meetingsBooked = reached('rdv_planifie'), meetingsHeld = reached('rdv_realise'), proposals = reached('proposition'), signed = reached('signe');
  const contractsSigned = liveContracts(state).filter(c => c.status !== 'annule' && within(c.signDate));
  const basket = contractsSigned.length ? round2(sum(contractsSigned, c => c.amountHT) / contractsSigned.length) : null;
  const cycles = cs.filter(c => c.stageDates && within(c.stageDates.signe) && c.firstContactDate).map(c => diffDays(c.firstContactDate, c.stageDates.signe)).filter(x => x !== null && x >= 0);
  const r = (a, b) => b > 0 ? round2(a / b * 100) : null;
  return {
    newContacts, inbound, outreach, replies, meetingsBooked, meetingsHeld, proposals, signed,
    rates: { replyRate: r(replies, outreach), leadToMeeting: r(meetingsBooked, newContacts), meetingHeld: r(meetingsHeld, meetingsBooked), meetingToProposal: r(proposals, meetingsHeld), proposalToSign: r(signed, proposals), global: r(signed, newContacts) },
    basket, signedHT: round2(sum(contractsSigned, c => c.amountHT)), avgCycleDays: cycles.length ? Math.round(sum(cycles) / cycles.length) : null,
  };
}
export function sourceStats(state, from, to) {
  const rows = {};
  const get = s => rows[s] || (rows[s] = { source: s, contacts: 0, inbound: 0, meetings: 0, signed: 0, signedHT: 0 });
  for (const c of live(state.contacts)) {
    const s = c.source || 'Non renseignée'; const within = d => inRange(d, from, to);
    if (within(c.firstContactDate)) { get(s).contacts++; if (c.direction === 'entrant') get(s).inbound++; }
    if (c.stageDates && within(c.stageDates.rdv_planifie)) get(s).meetings++;
    if (c.stageDates && within(c.stageDates.signe)) get(s).signed++;
  }
  for (const k of liveContracts(state)) if (k.status !== 'annule' && inRange(k.signDate, from, to)) { const c = contactById(state, k.contactId); get((c && c.source) || 'Non renseignée').signedHT += Number(k.amountHT) || 0; }
  return Object.values(rows).map(r => ({ ...r, signedHT: round2(r.signedHT), conversion: r.contacts ? round2(r.signed / r.contacts * 100) : null })).sort((a, b) => b.signedHT - a.signedHT || b.meetings - a.meetings || b.contacts - a.contacts);
}

// ---------- Calculateur inversé ----------
export function weeksRemaining(state, ref = today()) {
  const y = Number(state.settings.year);
  const start = ref < `${y}-01-01` ? `${y}-01-01` : ref;
  if (start > `${y}-12-31`) return 0;
  return Math.max(1, Math.ceil((diffDays(start, `${y}-12-31`) + 1) / 7));
}
export function observedRates(state, ref = today()) {
  const f = funnel(state, addDays(ref, -365), ref);
  const ok = (rate, denom) => (denom >= 5 ? rate : null);
  return {
    leadToMeeting: ok(f.rates.leadToMeeting, f.newContacts), meetingHeld: ok(f.rates.meetingHeld, f.meetingsBooked),
    meetingToProposal: ok(f.rates.meetingToProposal, f.meetingsHeld), proposalToSign: ok(f.rates.proposalToSign, f.proposals),
    basket: f.basket, sample: f,
  };
}
export function reverseCalc({ objective, secured = 0, pipelineCredit = 0, basket, leadToMeeting, meetingHeld, meetingToProposal, proposalToSign, weeks }) {
  const missing = [];
  const need = (v, label) => { if (v === null || v === undefined || v === '' || !(Number(v) > 0)) missing.push(label); return Number(v); };
  const obj = need(objective, 'objectif de chiffre d\'affaires');
  const b = need(basket, 'panier moyen');
  const r1 = need(leadToMeeting, 'taux contact vers rendez-vous'), r2 = need(meetingHeld, 'taux de rendez-vous honorés'), r3 = need(meetingToProposal, 'taux rendez-vous vers proposition'), r4 = need(proposalToSign, 'taux de signature');
  if (missing.length) return { ok: false, missing };
  const remaining = Math.max(0, round2(obj - (Number(secured) || 0) - (Number(pipelineCredit) || 0)));
  const up = x => Math.max(0, Math.ceil(x - 1e-9));
  const clients = up(remaining / b);
  const proposals = up(clients / (r4 / 100));
  const meetingsHeld = up(proposals / (r3 / 100));
  const meetingsBooked = up(meetingsHeld / (r2 / 100));
  const leads = up(meetingsBooked / (r1 / 100));
  const w = Math.max(1, Number(weeks) || 1);
  const pw = x => Math.round(x / w * 10) / 10;
  return { ok: true, remaining, clients, proposals, meetingsHeld, meetingsBooked, leads, weeks: w, perWeek: { clients: pw(clients), proposals: pw(proposals), meetingsHeld: pw(meetingsHeld), meetingsBooked: pw(meetingsBooked), leads: pw(leads) }, progress: obj > 0 ? round2((obj - remaining) / obj * 100) : null };
}
export function calcInputs(state, ref = today()) {
  const s = state.settings; const obs = observedRates(state, ref);
  const pick = (target, observed) => (target !== null && target !== undefined && target !== '') ? Number(target) : observed;
  return {
    objective: s.objectives.annualCA, secured: annualSecured(state), pipelineCredit: 0,
    basket: pick(s.conversion.averageBasket, obs.basket),
    leadToMeeting: pick(s.conversion.leadToMeeting, obs.leadToMeeting), meetingHeld: pick(s.conversion.meetingHeld, obs.meetingHeld),
    meetingToProposal: pick(s.conversion.meetingToProposal, obs.meetingToProposal), proposalToSign: pick(s.conversion.proposalToSign, obs.proposalToSign),
    weeks: weeksRemaining(state, ref),
  };
}

// ---------- Capacité et accompagnements ----------
export function capacity(state, ref = today()) {
  const max = state.settings.capacity.maxIndividual;
  const active = liveContracts(state).filter(c => contractStatus(c, ref) === 'en_cours');
  const indiv = active.filter(c => offerKind(state, c) === 'individuel');
  const collectiveGroups = new Set(active.filter(c => offerKind(state, c) === 'collectif').map(c => c.groupName || 'Groupe sans nom'));
  let hours = 0;
  for (const c of active) { const o = offerById(state, c.offerId); const h = c.hoursPerMonth ?? (o && o.hoursPerMonth); if (h) hours += offerKind(state, c) === 'collectif' ? 0 : Number(h); }
  for (const g of collectiveGroups) { const c = active.find(x => (x.groupName || 'Groupe sans nom') === g && offerKind(state, x) === 'collectif'); const o = c && offerById(state, c.offerId); if (o && o.hoursPerMonth) hours += Number(o.hoursPerMonth); }
  const maxH = state.settings.capacity.maxHoursWeek ? round2(Number(state.settings.capacity.maxHoursWeek) * 52 / 12) : null;
  const clientIds = new Set(active.map(c => c.contactId));
  return {
    activeClients: clientIds.size, activeContracts: active.length, individual: indiv.length, groups: collectiveGroups.size,
    max: max === null || max === undefined || max === '' ? null : Number(max), free: (max === null || max === undefined || max === '') ? null : Number(max) - indiv.length,
    monthlyHours: round2(hours), maxMonthlyHours: maxH, loadPct: maxH ? round2(hours / maxH * 100) : (max ? round2(indiv.length / Number(max) * 100) : null),
  };
}
export function endingWithin(state, days, ref = today()) {
  const lim = addDays(ref, days);
  return liveContracts(state).filter(c => c.status !== 'annule' && c.endDate && c.endDate >= ref && c.endDate <= lim).sort((a, b) => a.endDate.localeCompare(b.endDate));
}
export function upcomingInstallments(state, days, ref = today()) {
  const lim = addDays(ref, days);
  return allInstallments(state).filter(i => !i.paidAt && i.dueDate >= ref && i.dueDate <= lim).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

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
  const ending = endingWithin(state, endDays, ref).filter(c => !c.renewalHandled);
  if (ending.length) {
    const minD = Math.min(...ending.map(c => diffDays(ref, c.endDate)));
    add('renouvellements', `Proposer la suite à ${ending.length} client${ending.length > 1 ? 's' : ''} en fin d'accompagnement`, ending.slice(0, 4).map(c => `${contactName(contactById(state, c.contactId))} (fin le ${c.endDate.split('-').reverse().join('/')})`).join(', '), `Règle : accompagnement se terminant dans moins de ${endDays} jours, renouvellement non traité. Impact 4, urgence ${minD <= 30 ? 5 : 3}.`, 4, minD <= 30 ? 5 : 3, '#/clients?vue=fins', 'relance');
  }
  const inp = calcInputs(state, ref); const rc = reverseCalc(inp); const pl = pipeline(state);
  if (rc.ok && rc.remaining > 0) {
    const cov = state.settings.alerts.pipelineCoverage || 2;
    const ratio = pl.weighted / rc.remaining;
    if (ratio < cov) {
      const src = sourceStats(state, addDays(ref, -365), ref).find(s => s.signed > 0 || s.meetings > 0);
      add('pipeline', `Obtenir ${Math.max(1, Math.ceil(rc.perWeek.meetingsBooked))} rendez-vous découverte cette semaine`, `Il reste ${Math.round(rc.remaining).toLocaleString('fr-FR')} € HT à sécuriser, pipeline pondéré : ${Math.round(pl.weighted).toLocaleString('fr-FR')} €.${src ? ` Canal le plus productif sur 12 mois : ${src.source}.` : ''}`, `Règle : pipeline pondéré inférieur à ${cov} fois le CA restant à sécuriser (seuil modifiable). Impact 5, urgence ${ratio < cov / 2 ? 4 : 3}.`, 5, ratio < cov / 2 ? 4 : 3, '#/pilotage', 'acquisition');
    }
  } else if (!rc.ok) {
    add('parametrer', 'Renseigner tes objectifs et taux de conversion', `Données manquantes : ${rc.missing.join(', ')}.`, 'Règle : sans ces hypothèses, le cockpit ne peut pas calculer le nombre de rendez-vous à générer. Impact 3, urgence 3.', 3, 3, '#/parametres', 'structuration');
  }
  const wk = weekStart(ref); const fw = funnel(state, wk, addDays(wk, 6));
  const targetLeads = Number(state.settings.objectives.weeklyLeads) || (rc.ok ? Math.ceil(rc.perWeek.leads) : 0);
  const dayIdx = diffDays(wk, ref);
  if (targetLeads && fw.newContacts < targetLeads && dayIdx >= 2) add('leads', `Générer ${targetLeads - fw.newContacts} nouveau${targetLeads - fw.newContacts > 1 ? 'x' : ''} contact${targetLeads - fw.newContacts > 1 ? 's' : ''} d'ici dimanche`, `${fw.newContacts} sur ${targetLeads} cette semaine.`, 'Règle : objectif hebdomadaire de nouveaux contacts non atteint à partir du mercredi. Impact 4, urgence ' + (dayIdx >= 4 ? 4 : 3) + '.', 4, dayIdx >= 4 ? 4 : 3, '#/pilotage', 'acquisition');
  const cap = capacity(state, ref);
  if (cap.free !== null && cap.free > 0) add('places', `${cap.free} place${cap.free > 1 ? 's' : ''} libre${cap.free > 1 ? 's' : ''} en accompagnement individuel`, 'Chaque place libre est du chiffre d\'affaires non réalisé. Cible tes contacts « Intérêt exprimé » et tes recommandations.', 'Règle : capacité maximale non atteinte. Impact 3, urgence 2.', 3, 2, '#/crm', 'acquisition');
  if (f.noNext.length) add('sans_action', `Définir la prochaine action de ${f.noNext.length} opportunité${f.noNext.length > 1 ? 's' : ''}`, names(f.noNext), 'Règle : une opportunité ouverte sans prochaine action datée finit par être oubliée. Impact 3, urgence 3.', 3, 3, '#/crm?filtre=sans_action', 'relance');
  if (f.toReactivate.length) add('reactiver', `Réactiver ${f.toReactivate.length} contact${f.toReactivate.length > 1 ? 's' : ''}`, names(f.toReactivate), 'Règle : contact « À réactiver » dont la date de relance arrive dans les 7 jours. Impact 3, urgence 2.', 3, 2, '#/crm?filtre=reactiver', 'relance');
  const lp = latePayments(state, ref);
  if (lp.length) add('impayes', `Relancer ${lp.length} paiement${lp.length > 1 ? 's' : ''} en retard`, lp.slice(0, 4).map(i => contactName(contactById(state, i.contract.contactId))).join(', '), 'Règle : échéance dépassée et non encaissée. Impact 3, urgence 4.', 3, 4, '#/finances?vue=echeances', 'admin');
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
  if (lp.length) push('warning', `${lp.length} paiement(s) en retard pour ${Math.round(sum(lp, installmentTTC)).toLocaleString('fr-FR')} € TTC.`, '#/finances?vue=echeances');
  const f = followups(state, ref);
  if (f.late.length) push('warning', `${f.late.length} relance(s) en retard.`, '#/crm?filtre=retard');
  const cap = capacity(state, ref);
  if (cap.loadPct !== null && cap.loadPct >= (A.overloadPct || 90)) push('warning', `Charge de travail à ${Math.round(cap.loadPct)} % de ta capacité : risque de surcharge.`, '#/clients');
  if (A.lowCashThreshold !== null && A.lowCashThreshold !== '' && A.lowCashThreshold !== undefined) {
    const fc = forecast12(state, ref); const low = fc.find(r => r.cashEnd !== null && r.cashEnd < Number(A.lowCashThreshold));
    if (low) push('danger', `Trésorerie prévisionnelle sous le seuil d'alerte en ${low.key.split('-').reverse().join('/')}.`, '#/finances?vue=previsionnel');
  }
  const inp = calcInputs(state, ref); const rc = reverseCalc(inp); const pl = pipeline(state);
  if (rc.ok && rc.remaining > 0 && pl.weighted < rc.remaining * (A.pipelineCoverage || 2) / 2) push('warning', 'Pipeline pondéré insuffisant pour sécuriser l\'objectif annuel.', '#/pilotage');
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
  const contacts = live(state.contacts);
  const followupsWeek = contacts.filter(c => (OPEN_STAGES.includes(c.stage) || c.stage === 'reactiver') && c.nextActionDate && c.nextActionDate <= to && c.stage !== 'rdv_planifie').sort((a, b) => a.nextActionDate.localeCompare(b.nextActionDate));
  const meetings = contacts.filter(c => c.stage === 'rdv_planifie' && c.nextActionDate && inRange(c.nextActionDate, from, to)).map(c => ({ date: c.nextActionDate, label: `RDV découverte : ${contactName(c)}`, contactId: c.id }));
  const sessions = liveContracts(state).filter(k => k.nextSession && inRange(k.nextSession, from, to)).map(k => ({ date: k.nextSession, label: `Séance : ${contactName(contactById(state, k.contactId))}`, contractId: k.id }));
  return { from, to, followups: followupsWeek, meetings: meetings.concat(sessions).sort((a, b) => a.date.localeCompare(b.date)) };
}

export function yearProgress(state, ref = today()) {
  const y = Number(state.settings.year); const obj = Number(state.settings.objectives.annualCA) || null;
  const secured = annualSecured(state, y);
  const fin = finance(state, `${y}-01-01`, `${y}-12-31`);
  const start = parseIso(`${y}-01-01`), end = parseIso(`${y}-12-31`), r = parseIso(ref);
  const elapsed = r < start ? 0 : r > end ? 1 : (diffDays(`${y}-01-01`, ref) + 1) / (diffDays(`${y}-01-01`, `${y}-12-31`) + 1);
  // Prévision fin d'année = CA sécurisé (échéances de l'année) + pipeline pondéré dont la clôture est réaliste dans l'année
  const pl = pipeline(state);
  return { year: y, objective: obj, secured, signedHT: fin.signedHT, invoicedHT: fin.invoicedHT, collectedHT: fin.collectedHT, collectedTTC: fin.collectedTTC, remaining: obj ? Math.max(0, round2(obj - secured)) : null, pct: obj ? round2(secured / obj * 100) : null, elapsedPct: round2(elapsed * 100), forecast: round2(secured + pl.weighted), pipelineWeighted: pl.weighted };
}

export function monthlySeries(state, year) {
  const out = [];
  for (let m = 1; m <= 12; m++) {
    const key = `${year}-${String(m).padStart(2, '0')}`;
    const f = finance(state, monthStart(key), monthEnd(key));
    out.push({ key, objective: monthlyObjective(state, key), secured: f.securedHT, collectedHT: f.collectedHT, signedHT: f.signedHT });
  }
  return out;
}
export function revenueByOffer(state, year) {
  const map = {};
  for (const i of allInstallments(state)) if (inRange(i.dueDate, `${year}-01-01`, `${year}-12-31`)) {
    const o = offerById(state, i.contract.offerId); const k = o ? o.name : 'Autre';
    map[k] = round2((map[k] || 0) + Number(i.amountHT));
  }
  return Object.entries(map).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}
export function clientsEvolution(state, ref = today(), back = 6, fwd = 6) {
  const out = []; const startKey = addMonthKey(monthKey(ref), -back);
  const cs = liveContracts(state).filter(c => c.status !== 'annule');
  for (let k = 0; k <= back + fwd; k++) {
    const key = addMonthKey(startKey, k);
    const act = cs.filter(c => isActiveBetween(c, monthStart(key), monthEnd(key)));
    out.push({ key, total: new Set(act.map(c => c.contactId)).size, individual: act.filter(c => offerKind(state, c) === 'individuel').length, future: key > monthKey(ref) });
  }
  return out;
}

export { stageLabel };
