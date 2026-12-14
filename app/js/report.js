// Rapport de migration : compare les chiffres clés avant et après la mise au nouveau format de données.
// Les indicateurs « avant » sont recalculés avec les règles de la version 1, figées ici pour ce seul usage.
import { round2, sum, ttc, inRange, today } from './util.js';
import * as C from './calc.js';

const live = arr => (arr || []).filter(x => !x.deletedAt);
const V1_OPEN = ['identifie', 'relation', 'interet', 'rdv_planifie', 'rdv_realise', 'proposition', 'reflexion'];
const V1_PROBA = { identifie: 5, relation: 10, interet: 20, rdv_planifie: 30, rdv_realise: 40, proposition: 50, reflexion: 60, signe: 100, non_signe: 0, reactiver: 0 };

// Indicateurs calculés exactement comme en version 1 (sur des données au format 1)
export function legacyMetrics(v1, year) {
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const deleted = new Set((v1.contacts || []).filter(c => c.deletedAt).map(c => c.id));
  const contracts = live(v1.contracts).filter(k => k.contactId && !deleted.has(k.contactId));
  const inst = [];
  for (const k of contracts) for (const i of (k.installments || [])) { if (k.status === 'annule' && !i.paidAt) continue; inst.push({ ...i, rate: i.tvaRate ?? k.tvaRate ?? 0, k }); }
  const offers = (v1.settings && v1.settings.offers) || [];
  const amount = c => (c.amount !== null && c.amount !== undefined && c.amount !== '') ? Number(c.amount) || 0 : (Number((offers.find(o => o.id === c.offerId) || {}).priceHT) || 0);
  const proba = c => (c.probability !== null && c.probability !== undefined && c.probability !== '') ? Number(c.probability) : (((v1.settings && v1.settings.stageProbabilities) || V1_PROBA)[c.stage] ?? 0);
  const open = live(v1.contacts).filter(c => V1_OPEN.includes(c.stage));
  const securedHT = round2(sum(inst.filter(i => inRange(i.dueDate, from, to)), i => i.amountHT));
  const weighted = round2(sum(open, c => amount(c) * proba(c) / 100));
  return {
    signedHT: round2(sum(contracts.filter(k => k.status !== 'annule' && inRange(k.signDate, from, to)), k => k.amountHT)),
    securedHT,
    invoicedHT: round2(sum(inst.filter(i => inRange(i.invoicedAt, from, to)), i => i.amountHT)),
    collectedTTC: round2(sum(inst.filter(i => inRange(i.paidAt, from, to)), i => i.paidTTC ?? ttc(i.amountHT, i.rate))),
    pipelineTotal: round2(sum(open, amount)), pipelineWeighted: weighted, forecast: round2(securedHT + weighted),
  };
}
function counts(st, v1) {
  const inst = live(st.contracts).flatMap(k => k.installments || []);
  return {
    contacts: live(st.contacts).length, contracts: live(st.contracts).length, installments: inst.length,
    payments: v1 ? inst.filter(i => i.paidAt).length : inst.filter(i => (i.payments || []).length).length,
    expenses: live(st.expenses).length, recurring: live(st.recurring).length, movements: live(st.movements).length, actions: live(st.actions).length,
  };
}

const eur = v => round2(v).toLocaleString('fr-FR') + ' €';
// Décompose l'écart de prévision : effet des contrats suspendus + effet de la règle « part de l'exercice »
function forecastExplain(b, ys, suspendedYear) {
  const parts = [];
  if (suspendedYear) parts.push(`${eur(suspendedYear)} HT d'échéances de contrats suspendus ne sont plus sécurisés`);
  const pipeDiff = round2(ys.pipelineInYearWeighted - b.pipelineWeighted);
  if (Math.abs(pipeDiff) >= 0.01) parts.push(`la version 1 ajoutait tout le pipeline pondéré (${eur(b.pipelineWeighted)}), la version 2 ne retient que la part dont l'échéancier probable tombe dans l'exercice (${eur(ys.pipelineInYearWeighted)}), le reste (${eur(ys.pipelineDeferredWeighted)}) étant reporté sur l'exercice suivant`);
  const residual = round2(ys.forecast - b.forecast + suspendedYear - pipeDiff);
  if (Math.abs(residual) >= 0.01 || !parts.length) return 'Écart inattendu : à signaler.';
  return parts.map((p, i) => (i ? p : p[0].toUpperCase() + p.slice(1))).join(' ; ') + '.';
}

export function migrationReport(before, after, { ref = today(), from = 1, to = 2 } = {}) {
  const year = Number((after.settings && after.settings.year) || ref.slice(0, 4));
  const b = legacyMetrics(before, year); const cb = counts(before, true); const ca = counts(after, false);
  const ys = C.yearSummary(after, { year, ref });
  const collectedTTC = round2(sum(C.paymentsBetween(after, `${year}-01-01`, `${year}-12-31`), p => p.amountTTC));
  const labels = { contacts: 'Contacts', contracts: 'Contrats', installments: 'Échéances', payments: 'Échéances ayant reçu un paiement', expenses: 'Dépenses', recurring: 'Charges récurrentes', movements: 'Mouvements de trésorerie', actions: 'Actions' };
  const countRows = Object.keys(labels).map(k => ({ label: labels[k], before: cb[k], after: ca[k], ok: cb[k] === ca[k] }));
  // Explications des écarts attendus, ligne par ligne
  const suspended = live(after.contracts).filter(k => k.status === 'suspendu');
  const suspendedYear = round2(sum(suspended.flatMap(k => (k.installments || []).filter(i => inRange(i.dueDate, `${year}-01-01`, `${year}-12-31`)).map(i => (Number(i.amountHT) || 0) - C.securedHTOf({ ...i, rate: i.tvaRate ?? k.tvaRate ?? 0, excluded: true })))));
  const partials = live(after.contracts).flatMap(k => (k.installments || []).filter(i => !i.paidAt && (i.payments || []).length).map(i => ({ k, i })));
  const moneyRow = (label, before, afterV, explain) => ({ label, before, after: afterV, diff: round2(afterV - before), ok: Math.abs(afterV - before) < 0.01, explain: Math.abs(afterV - before) < 0.01 ? '' : explain });
  const money = [
    moneyRow(`CA signé ${year}`, b.signedHT, ys.signedHT, 'Écart inattendu : à signaler.'),
    moneyRow(`CA sécurisé ${year}`, b.securedHT, ys.securedHT, suspendedYear ? `Les échéances non encaissées de ${suspended.length} contrat(s) suspendu(s) (${round2(suspendedYear).toLocaleString('fr-FR')} € HT) ne sont plus comptées comme sécurisées.` : 'Écart inattendu : à signaler.'),
    moneyRow(`CA facturé ${year}`, b.invoicedHT, ys.invoicedHT, 'Écart inattendu : à signaler.'),
    moneyRow(`Encaissé ${year} (TTC)`, b.collectedTTC, collectedTTC, 'Écart inattendu : à signaler.'),
    moneyRow('Valeur du pipeline', b.pipelineTotal, ys.pipelineGross, 'Écart inattendu : à signaler.'),
    moneyRow(`Prévision fin ${year}`, b.forecast, ys.forecast, forecastExplain(b, ys, suspendedYear)),
  ];
  const unexpected = countRows.filter(r => !r.ok).length + money.filter(r => !r.ok && r.explain.startsWith('Écart inattendu')).length;
  return {
    at: new Date().toISOString(), from, to, year, counts: countRows, money,
    partials: partials.map(({ k, i }) => ({ client: C.contactName(C.contactById(after, k.contactId)), dueDate: i.dueDate, dueTTC: C.installmentTTC({ ...i, tvaRate: i.tvaRate ?? k.tvaRate }), paidTTC: i.paidTTC })),
    opportunities: live(after.opportunities).length,
    notes: ((after.meta && after.meta.migrationLog) || []).filter(l => l.to === to).flatMap(l => l.notes),
    ok: unexpected === 0, unexpected,
  };
}

export function reportToMarkdown(r) {
  const e = v => (typeof v === 'number' ? v.toLocaleString('fr-FR') : v);
  return [`# Rapport de migration du format ${r.from} vers le format ${r.to}`, '', `Réalisé le ${new Date(r.at).toLocaleString('fr-FR')}. Exercice de référence : ${r.year}.`, '',
    r.ok ? 'Résultat : aucune perte de données, aucun écart inattendu.' : `Résultat : ${r.unexpected} écart(s) inattendu(s), à vérifier.`, '',
    '## Volumes', '', '| Élément | Avant | Après | Contrôle |', '| --- | --- | --- | --- |', ...r.counts.map(c => `| ${c.label} | ${c.before} | ${c.after} | ${c.ok ? 'identique' : 'ÉCART'} |`), '',
    `Opportunités créées : ${r.opportunities}.`, '',
    '## Chiffres clés (€ HT sauf mention)', '', '| Indicateur | Avant | Après | Explication |', '| --- | --- | --- | --- |', ...r.money.map(m => `| ${m.label} | ${e(m.before)} | ${e(m.after)} | ${m.ok ? 'identique' : m.explain} |`), '',
    ...(r.partials.length ? ['## Paiements partiels détectés', '', ...r.partials.map(p => `- ${p.client} : échéance du ${p.dueDate.split('-').reverse().join('/')}, ${e(p.paidTTC)} € TTC reçus sur ${e(p.dueTTC)} € TTC dus.`), ''] : []),
    '## Transformations appliquées', '', ...r.notes.map(n => `- ${n}`), ''].join('\n');
}
