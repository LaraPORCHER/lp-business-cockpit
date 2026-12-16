// Brief stratégique LP : synthèse structurée (Markdown + JSON) de la situation commerciale et financière,
// destinée à une analyse stratégique (par exemple avec Claude). Généré localement, envoyé nulle part.
// Anonymisé par défaut : le niveau est choisi avant chaque export. Jamais d'email ni de téléphone.
import * as C from './calc.js';
import { ACTIVITIES, STAGES, OPEN_STAGES, stageLabel, oppKindLabel, APP_VERSION, TVA_REGIMES } from './schema.js';
import { round2, addDays, today, periodBounds, frDate, monthLabel, normalize } from './util.js';

export const BRIEF_LEVELS = [
  { id: 'anonyme', label: 'Anonymisé', hint: 'clients, prospects et contacts remplacés par des codes ; sources portant un nom propre codées' },
  { id: 'structures', label: 'Anonymisé, structures partenaires nommées', hint: 'personnes codées, noms des sources et structures partenaires conservés' },
  { id: 'nominatif', label: 'Nominatif', hint: 'noms et entreprises conservés (usage personnel uniquement)' },
];
export const BRIEF_PERIODS = [
  { id: 'exercice', label: 'Exercice en cours (depuis le 1er janvier)' },
  { id: 'trimestre', label: 'Trimestre en cours' },
  { id: '90j', label: '90 derniers jours' },
  { id: '12m', label: '12 derniers mois' },
];

// Canaux génériques : conservés même au niveau anonymisé (ils ne désignent personne)
const GENERIC_SOURCE = /^(linkedin|instagram|facebook|tiktok|youtube|r[ée]seaux? sociaux|recommandations?|bouche[- ]?[àa][- ]?oreille|partenariats?|partenaires?|site( internet| web)?|google|seo|email(ing)?|newsletter|prospection|t[ée]l[ée]phone|appel|salons?|[ée]v[ée]nements?|conf[ée]rences?|ateliers?|publicit[ée]|r[ée]seau( professionnel)?|clubs? d'affaires|autres?|non renseign[ée]e)$/i;

function periodOf(id, s, ref) {
  const y = Number(s.settings.year);
  if (id === 'trimestre') { const b = periodBounds('quarter', ref); return { from: b.from, to: ref, label: b.label }; }
  if (id === '90j') return { from: addDays(ref, -90), to: ref, label: '90 derniers jours' };
  if (id === '12m') return { from: addDays(ref, -365), to: ref, label: '12 derniers mois' };
  const to = ref < `${y}-12-31` ? ref : `${y}-12-31`;
  return { from: `${y}-01-01`, to, label: `exercice ${y} au ${frDate(to)}` };
}

// Table de correspondance des personnes et des sources selon le niveau choisi
function makeMasker(s, level) {
  const clients = new Set(C.liveContracts(s).map(k => k.contactId));
  const letters = i => { let x = ''; i += 1; while (i > 0) { const m = (i - 1) % 26; x = String.fromCharCode(65 + m) + x; i = Math.floor((i - 1) / 26); } return x; };
  const codes = new Map(); let nc = 0, np = 0;
  const sorted = C.live(s.contacts).slice().sort((a, b) => String(a.createdAt || a.firstContactDate || '').localeCompare(String(b.createdAt || b.firstContactDate || '')));
  for (const c of sorted) codes.set(c.id, clients.has(c.id) ? `Client ${letters(nc++)}` : `Prospect ${++np}`);
  const srcCodes = new Map(); let ns = 0;
  const person = c => {
    if (!c) return 'Contact supprimé';
    if (level === 'nominatif') return C.contactName(c) + (c.company ? ` (${c.company})` : '');
    return codes.get(c.id) || 'Contact';
  };
  const source = name => {
    const n = name || 'Non renseignée';
    if (level !== 'anonyme' || GENERIC_SOURCE.test(n.trim())) return n;
    if (!srcCodes.has(n)) srcCodes.set(n, `Source nommée ${++ns}`);
    return srcCodes.get(n);
  };
  // Remplace dans un texte libre les noms et entreprises connus (pour les alertes et recommandations)
  const needles = level === 'nominatif' ? [] : C.live(s.contacts).flatMap(c => [[C.contactName(c), codes.get(c.id)], [c.company, codes.get(c.id)], [[c.firstName, c.lastName].filter(Boolean).join(' '), codes.get(c.id)]]).filter(([n]) => n && n.length > 2 && n !== 'Sans nom').sort((a, b) => b[0].length - a[0].length);
  const srcNeedles = level === 'anonyme' ? s.settings.sources.filter(x => !GENERIC_SOURCE.test(x.trim())) : [];
  const text = t => {
    let out = String(t || '');
    for (const [n, code] of needles) out = out.split(n).join(code);
    for (const n of srcNeedles) out = out.split(n).join(source(n));
    return out;
  };
  return { person, source, text, level };
}

const eurTxt = v => (v === null || v === undefined ? 'non défini' : `${Math.round(v).toLocaleString('fr-FR')} €`);
const pctTxt = v => (v === null || v === undefined ? 'non défini' : `${String(round2(v)).replace('.', ',')} %`);
const rateTxt = r => (!r ? 'non mesuré' : r.value === null ? `pas de cas (${r.num}/${r.den})` : `${String(r.value).replace('.', ',')} % (${r.num}/${r.den}, ${C.RELIABILITY_LABEL[r.level].toLowerCase()})`);
const row = cells => `| ${cells.join(' | ')} |`;

export function buildBrief(state, { period = 'exercice', level = 'anonyme', ref = today() } = {}) {
  const s = state; const lv = BRIEF_LEVELS.some(l => l.id === level) ? level : 'anonyme';
  const M = makeMasker(s, lv); const p = periodOf(period, s, ref); const y = Number(s.settings.year);
  const yp = C.yearProgress(s, ref);
  const acts = ACTIVITIES.map(a => { const ys = C.yearSummary(s, { activity: a.id, ref }); const plan = C.activityPlan(s, a.id, ref); return { id: a.id, label: a.label, objective: ys.objective, secured: ys.securedHT, pct: ys.pct, collected: ys.collectedHT, forecast: ys.forecast, pipelineGross: ys.pipelineGross, pipelineInYearWeighted: ys.pipelineInYearWeighted, clientsToSign: plan.result.ok ? (plan.result.unreachable ? 'hors délai' : plan.result.clients) : null, inYearShare: plan.inputs.ratio, signDeadline: plan.inputs.deadline, capacity: plan.capacity.text }; });
  const pl = C.pipeline(s); const cov = C.coverage(s, ref); const fu = C.followups(s, ref);
  const open = C.openOpps(s);
  const top = open.map(o => ({ o, w: C.oppAmount(s, o) * C.oppProba(s, o) / 100 })).sort((a, b) => b.w - a.w).slice(0, 12).map(({ o }) => {
    const sc = C.oppSchedule(s, o, ref);
    return { contact: M.person(C.contactById(s, o.contactId)), kind: oppKindLabel(o.kind), activity: ACTIVITIES.find(a => a.id === C.oppActivity(s, o)).label, stage: stageLabel(o.stage), amount: C.oppAmount(s, o), probability: C.oppProba(s, o), expectedSign: sc.signDate, estimated: sc.estimated.sign, source: M.source(C.oppSource(s, o)) };
  });
  const byStage = STAGES.filter(x => OPEN_STAGES.includes(x.id)).map(x => ({ stage: x.label, count: pl.byStage[x.id].count, amount: round2(pl.byStage[x.id].amount) }));
  const co = C.cohortConversion(s, { from: p.from, to: p.to });
  const coAct = ACTIVITIES.map(a => ({ activity: a.label, co: C.cohortConversion(s, { from: p.from, to: p.to, activity: a.id }) }));
  const f = C.funnel(s, p.from, p.to);
  const src = C.sourceStats(s, p.from, p.to).map(x => ({ ...x, source: M.source(x.source) }));
  const cap = C.capacity(s, ref);
  const cohorts = C.live(s.cohorts || []).map(x => C.cohortStats(s, x, ref)).filter(x => x.status !== 'terminee').map(x => ({ name: x.cohort.name, status: x.status, start: x.cohort.startDate, participants: x.participants, min: x.min, max: x.max, revenueHT: x.revenueHT }));
  const endings = C.endingWithin(s, 90, ref).map(k => ({ client: M.person(C.contactById(s, k.contactId)), end: k.endDate, renewalInProgress: C.hasOpenRenewal(s, k) }));
  const f12 = C.forecast12(s, ref).slice(0, 6);
  const late = C.latePayments(s, ref);
  const alerts = C.alerts(s, ref, {}).map(a => ({ level: a.level, text: M.text(a.text) }));
  const recos = C.recommendations(s, ref).slice(0, 5).map(r => ({ title: M.text(r.title), why: M.text(r.why) }));
  const reg = (TVA_REGIMES.find(r => r.id === s.settings.tva.regime) || {}).label;

  const json = {
    format: 'brief-strategique-lp', version: 1, appVersion: APP_VERSION, generatedAt: new Date().toISOString(), reference: ref,
    anonymisation: BRIEF_LEVELS.find(l => l.id === lv).label, period: { ...p, id: period }, fiscalYear: y,
    year: { objective: yp.objective, secured: yp.securedHT, pctObjective: yp.pct, elapsedPct: yp.elapsedPct, signed: yp.signedHT, invoiced: yp.invoicedHT, collected: yp.collectedHT, remaining: yp.remaining, pipelineGross: yp.pipelineGross, pipelineWeighted: yp.pipelineWeighted, pipelineInYearWeighted: yp.pipelineInYearWeighted, forecast: yp.forecast, deferredToNextYear: round2(yp.deferredHT + yp.pipelineDeferredWeighted), suspendedExcluded: yp.suspendedHT, coverage: cov },
    activities: acts,
    pipeline: { openCount: pl.openCount, gross: pl.total, weighted: pl.weighted, byStage, top, staleProposals: fu.staleOpps.length, withoutNextAction: fu.noNext.length, lateFollowups: fu.late.length },
    conversion: { method: 'cohorte des opportunités ouvertes sur la période, renouvellements exclus', thresholds: 'moins de 5 : insuffisant ; 5 à 14 : indicatif ; 15 et plus : exploitable, à interpréter avec prudence', consolidated: co, byActivity: coAct.map(x => ({ activity: x.activity, opportunities: x.co.opportunities, proposalToSign: x.co.rates.proposalToSign, meetingToSign: x.co.rates.meetingToSign })), volumes: { newContacts: f.newContacts, inbound: f.inbound, outreach: f.outreach, replies: f.replies, meetingsBooked: f.meetingsBooked, meetingsHeld: f.meetingsHeld, proposals: f.proposals, signed: f.signed, signedHT: f.signedHT, basket: f.basket, avgCycleDays: f.avgCycleDays } },
    sources: src.map(x => ({ source: x.source, contacts: x.contacts, inbound: x.inbound, meetings: x.meetings, signed: x.signed, signedHT: x.signedHT, conversion: x.conversion })),
    clients: { active: cap.activeClients, individual: cap.individual, maxIndividual: cap.max, freePlaces: cap.free, monthlyHours: cap.monthlyHours, loadPct: cap.loadPct, cohorts, endings90: endings },
    treasury: { today: C.treasury(s, ref), latePayments: { count: late.length, amountTTC: round2(late.reduce((a, i) => a + C.remainingTTC(i), 0)) }, next6Months: f12.map(r => ({ month: r.key, securedHT: r.securedHT, expectedTTC: r.expectedTTC, outflow: r.outflow, cashEnd: r.cashEnd, tvaToEnter: r.tvaToEnter })) },
    alerts, recommendations: recos,
    assumptions: { tvaRegime: reg, urssafRate: s.settings.urssaf.estimatedRate, defaultCycleDays: s.settings.forecast.defaultCycleDays, defaultStartDelayDays: s.settings.forecast.defaultStartDelayDays, weeksOffPerYear: s.settings.work.weeksOffPerYear, toValidateWithAccountant: ['base de calcul des cotisations sociales', 'calendrier des acomptes de TVA', 'exercice comptable (année civile par défaut)'] },
  };

  const L = [];
  L.push('# Brief stratégique LP', '');
  L.push(`Généré le ${frDate(ref)} par LP Business Cockpit 360° (version ${APP_VERSION}). Période d'analyse : ${p.label}. Exercice : ${y}. Niveau : ${json.anonymisation}.`, '');
  L.push('> Montants en euros HT sauf mention. Les taux sont calculés par cohorte (opportunités ouvertes sur la période, suivies jusqu\'à leur issue). Moins de 5 cas : insuffisant ; 5 à 14 : indicatif ; 15 et plus : exploitable, à interpréter avec prudence.', '');
  L.push('## 1. Où j\'en suis sur l\'exercice', '');
  L.push(`- Objectif ${y} : ${eurTxt(yp.objective)} ; CA sécurisé : ${eurTxt(yp.securedHT)} (${pctTxt(yp.pct)} de l'objectif, ${pctTxt(yp.elapsedPct)} de l'année écoulée).`);
  L.push(`- Signé dans l'année : ${eurTxt(yp.signedHT)} ; facturé : ${eurTxt(yp.invoicedHT)} ; encaissé : ${eurTxt(yp.collectedHT)}.`);
  L.push(`- Reste à sécuriser : ${eurTxt(yp.remaining)}. Prévision fin d'exercice : ${eurTxt(yp.forecast)} (sécurisé + part pondérée du pipeline attendue dans l'exercice).`);
  L.push(`- Reporté sur l'exercice suivant : ${eurTxt(json.year.deferredToNextYear)}.${yp.suspendedHT ? ` Échéances de contrats suspendus exclues : ${eurTxt(yp.suspendedHT)}.` : ''}`);
  if (cov.ratio !== null) L.push(`- Couverture du reste à sécuriser par le pipeline pondéré de l'exercice : ${String(cov.ratio).replace('.', ',')} (seuil ${String(cov.threshold).replace('.', ',')}).`);
  L.push('', '## 2. Mes activités', '', row(['Activité', 'Objectif', 'Sécurisé', '% objectif', 'Prévision', 'Pipeline brut', 'Clients à signer', 'Part d\'un contrat dans l\'exercice', 'Capacité']), row(Array(9).fill('---')));
  for (const a of acts) L.push(row([a.label, eurTxt(a.objective), eurTxt(a.secured), pctTxt(a.pct), eurTxt(a.forecast), eurTxt(a.pipelineGross), a.clientsToSign === null ? 'hypothèses incomplètes' : String(a.clientsToSign), a.inYearShare === null ? '–' : `${Math.round(a.inYearShare * 100)} % (signer avant le ${frDate(a.signDeadline)})`, a.capacity]));
  L.push('', '## 3. Pipeline', '', `${pl.openCount} opportunités en cours : ${eurTxt(pl.total)} brut, ${eurTxt(pl.weighted)} pondéré. Propositions sans réponse prolongée : ${fu.staleOpps.length}. Affaires sans prochaine action : ${fu.noNext.length}. Relances en retard : ${fu.late.length}.`, '');
  L.push(row(['Étape', 'Nombre', 'Montant']), row(['---', '---', '---']), ...byStage.map(b => row([b.stage, String(b.count), eurTxt(b.amount)])), '');
  if (top.length) { L.push('Principales opportunités (par valeur pondérée) :', '', row(['Contact', 'Type', 'Activité', 'Étape', 'Montant', 'Proba.', 'Signature espérée', 'Source']), row(Array(8).fill('---'))); for (const t of top) L.push(row([t.contact, t.kind, t.activity, t.stage, eurTxt(t.amount), `${t.probability} %`, `${frDate(t.expectedSign)}${t.estimated ? ' (estimée)' : ''}`, t.source])); L.push(''); }
  L.push('## 4. Conversion et activité commerciale', '', `Sur la période : ${f.newContacts} nouveaux contacts (dont ${f.inbound} entrants), ${f.outreach} prises de contact, ${f.meetingsBooked} RDV obtenus, ${f.meetingsHeld} réalisés, ${f.proposals} propositions, ${f.signed} signatures pour ${eurTxt(f.signedHT)}. Panier moyen : ${eurTxt(f.basket)}. Cycle moyen : ${f.avgCycleDays === null ? 'non mesuré' : f.avgCycleDays + ' jours'}.`, '');
  L.push(`- Contacts → RDV obtenus : ${rateTxt(co.rates.contactToMeeting)}`, `- RDV obtenus → réalisés : ${rateTxt(co.rates.meetingHeld)}`, `- RDV réalisés → propositions : ${rateTxt(co.rates.meetingToProposal)}`, `- Propositions → signatures : ${rateTxt(co.rates.proposalToSign)}`, `- Conversion globale contacts → signatures : ${rateTxt(co.rates.global)}`);
  if (co.inProgress) L.push(`- Attention : ${co.stillOpen} opportunités sur ${co.opportunities} encore en cours, ces taux vont évoluer.`);
  L.push('', 'Par activité (propositions → signatures) : ' + coAct.map(x => `${x.activity} ${rateTxt(x.co.rates.proposalToSign)}`).join(' ; ') + '.', '');
  L.push('## 5. Sources d\'acquisition', '', row(['Source', 'Contacts', 'Entrants', 'RDV', 'Signatures', 'CA signé', 'Conversion']), row(Array(7).fill('---')));
  for (const x of src) L.push(row([x.source, String(x.contacts), String(x.inbound), String(x.meetings), String(x.signed), eurTxt(x.signedHT), rateTxt(x.conversion)]));
  L.push('', 'CA attribué à 100 % à la source de l\'affaire qui a donné le contrat, sans double comptage.', '');
  L.push('## 6. Clients, capacité et cohortes', '', `- Clients actifs : ${cap.activeClients} (dont ${cap.individual} en individuel${cap.max !== null ? ` sur ${cap.max} places, ${cap.free} libres` : ''}). Charge : ${cap.monthlyHours} h/mois${cap.loadPct !== null ? ` (${Math.round(cap.loadPct)} % de la capacité)` : ''}.`);
  for (const c of cohorts) L.push(`- Cohorte ${c.name} : ${c.participants} participant(s)${c.min ? `, minimum ${c.min}` : ''}${c.max ? `, maximum ${c.max}` : ''}, démarrage ${c.start ? frDate(c.start) : 'à définir'}, ${eurTxt(c.revenueHT)} signés.`);
  L.push(`- Fins d'accompagnement sous 90 jours : ${endings.length}${endings.length ? ' (' + endings.map(e => `${e.client} le ${frDate(e.end)}${e.renewalInProgress ? ', suite en discussion' : ''}`).join(' ; ') + ')' : ''}.`, '');
  L.push('## 7. Trésorerie', '', `- Trésorerie estimée à ce jour : ${json.treasury.today === null ? 'solde de départ non saisi' : eurTxt(json.treasury.today)}. Paiements en retard : ${late.length} (${eurTxt(json.treasury.latePayments.amountTTC)} TTC restant dus).`);
  L.push(...f12.map(r => `- ${monthLabel(r.key)} : sécurisé ${eurTxt(r.securedHT)} HT, encaissements attendus ${eurTxt(r.expectedTTC)} TTC, sorties ${eurTxt(r.outflow)}, trésorerie fin de mois ${r.cashEnd === null ? 'non calculée' : eurTxt(r.cashEnd)}${r.tvaToEnter ? ', acompte de TVA à saisir' : ''}.`), '');
  L.push('## 8. Alertes et recommandations du cockpit', '');
  L.push(...(alerts.length ? alerts.map(a => `- [${a.level}] ${a.text}`) : ['- Aucune alerte.']));
  L.push('', ...recos.map((r, i) => `${i + 1}. ${r.title} (${r.why})`), '');
  L.push('## 9. Hypothèses et points à valider', '', `- Régime de TVA : ${reg}. Taux estimatif de cotisations : ${s.settings.urssaf.estimatedRate === null || s.settings.urssaf.estimatedRate === undefined ? 'non renseigné (aucun taux inventé)' : s.settings.urssaf.estimatedRate + ' %'}.`, `- Cycle de vente par défaut : ${s.settings.forecast.defaultCycleDays} jours ; délai signature-démarrage : ${s.settings.forecast.defaultStartDelayDays} jours ; semaines non travaillées : ${s.settings.work.weeksOffPerYear ?? 'non renseigné'}.`, '- À valider avec l\'expert-comptable : base des cotisations sociales, calendrier des acomptes de TVA, exercice comptable (année civile par défaut).', '');
  L.push('## Questions pour l\'analyse', '', '1. Mon objectif est-il atteignable avec mon pipeline, mes taux et ma capacité actuels ? Où est le principal goulot ?', '2. Quelles activités et quelles sources prioriser dans les 90 prochains jours, et lesquelles réduire ?', '3. Quelles actions concrètes cette semaine pour sécuriser le reste à faire ?', '');
  return { markdown: L.join('\n'), json, level: lv, period: p };
}
