// Objectifs et activités : tableau par activité, calculateur inversé par activité, objectifs hebdomadaires ajustables,
// acquisition (conversions par cohorte, avec niveau de fiabilité), sources, relances.
import { sourceTag } from '../pictos.js';
import * as C from '../calc.js';
import { section, kpi, tabs, progress, badge, modal, fields, readForm, toast } from '../ui.js';
import { eur, pct, esc, nb, num, addDays, weekStart, frDate, periodBounds, monthLabel } from '../util.js';
import { ACTIVITIES, activityLabel } from '../schema.js';
import { funnelBars, barChart, COLORS } from '../charts.js';
import { icon } from '../icons.js';
import { followupList, counterWidget, bindCounters } from './dashboard.js';
import { recoCards, bindReco, activeRecos } from './reco.js';

const LEVEL_TONE = { insuffisant: '', indicatif: 'gold', exploitable: 'blue' };
export function rateCell(r, withLevel = true) {
  if (!r) return '<span class="muted">–</span>';
  const v = r.value === null ? '–' : pct(r.value);
  return `<span data-tip="${esc(`${r.num} sur ${r.den}. ${C.RELIABILITY_LABEL[r.level]}.`)}">${v}</span>${withLevel ? ` <span class="rel rel-${r.level}">${esc(r.level === 'exploitable' ? 'à interpréter avec prudence' : C.RELIABILITY_LABEL[r.level].toLowerCase())}</span>` : ''}`;
}
const ratioPct = r => (r === null || r === undefined ? '–' : `${Math.round(r * 100)} %`);

function calcResults(r) {
  if (!r.ok) return `<div class="empty">${icon('info', 20)}<p>Pour calculer, renseignez : <strong>${esc(r.missing.join(', '))}</strong>.</p></div>`;
  if (r.unreachable) return `<div class="calc-remaining warn">Reste à sécuriser : <b>${eur(r.remaining)} HT</b>. Avec ce cycle de vente et ce délai de démarrage, une nouvelle signature ne produirait plus de chiffre d'affaires sur l'exercice${r.deadline ? ` (date limite de signature dépassée : ${frDate(r.deadline)})` : ''}. Le reste à sécuriser ne peut venir que de contrats déjà en discussion ou d'offres à démarrage rapide.</div>`;
  const step = (label, total, week, tone = '') => `<div class="calc-step ${tone}"><span>${label}</span><b>${nb(total)}</b><small>soit ${nb(week)} / semaine</small></div>`;
  return `<div class="calc-remaining">Reste à sécuriser : <b>${eur(r.remaining)} HT</b> sur ${r.weeks} semaine${r.weeks > 1 ? 's' : ''} travaillée${r.weeks > 1 ? 's' : ''}. Chaque nouveau contrat rapporte en moyenne <b>${eur(r.usefulValue)} HT</b> sur l'exercice (${ratioPct(r.ratio)} du panier)${r.deadline ? `, à condition de signer avant le ${frDate(r.deadline)}` : ''}.</div>
  <div class="calc-chain">
    ${step('Nouveaux contacts à générer', r.leads, r.perWeek.leads)}
    ${step('Rendez-vous à obtenir', r.meetingsBooked, r.perWeek.meetingsBooked)}
    ${step('Rendez-vous à réaliser', r.meetingsHeld, r.perWeek.meetingsHeld)}
    ${step('Propositions à envoyer', r.proposals, r.perWeek.proposals)}
    ${step('Clients à signer', r.clients, r.perWeek.clients, 'gold')}
  </div>`;
}

// Cibles hebdomadaires : calculées, ajustables à la main pour une semaine donnée (congés, charge, saisonnalité)
export function weekTargets(s, ref) {
  const wk = weekStart(ref); const r = C.reverseCalc(C.calcInputs(s, ref)); const o = s.settings.objectives;
  const manual = ((s.weekly || {})[wk] || {}).targets || {};
  const calc = { contacts: o.weeklyLeads ? Number(o.weeklyLeads) : (r.ok && !r.unreachable ? Math.ceil(r.perWeek.leads) : null), meetings: o.weeklyMeetings ? Number(o.weeklyMeetings) : (r.ok && !r.unreachable ? Math.ceil(r.perWeek.meetingsBooked) : null), outreach: o.weeklyOutreach ? Number(o.weeklyOutreach) : null, proposals: r.ok && !r.unreachable ? Math.ceil(r.perWeek.proposals) : null };
  const pick = k => (C.filled(manual[k]) ? Number(manual[k]) : calc[k]);
  return { wk, calc, manual, contacts: pick('contacts'), meetings: pick('meetings'), outreach: pick('outreach'), proposals: pick('proposals'), adjusted: Object.values(manual).some(C.filled), note: manual.note || '' };
}

export default {
  render(ctx) {
    const { state: s, params } = ctx; const vue = params.vue || 'activites';
    const t = tabs([{ id: 'activites', label: 'Objectifs par activité' }, { id: 'calcul', label: 'Calculateur et semaine' }, { id: 'acquisition', label: 'Acquisition et sources' }, { id: 'relances', label: 'Relances prioritaires' }], vue, '#/pilotage?vue=');
    if (vue === 'acquisition') return t + this.acquisition(ctx);
    if (vue === 'relances') return t + this.relances(ctx);
    if (vue === 'calcul') return t + this.calculator(ctx);
    return t + this.activities(ctx);
  },

  activities(ctx) {
    const { state: s, ref } = ctx; const y = s.settings.year;
    const cols = [{ id: null, label: 'Consolidé' }, ...ACTIVITIES.map(a => ({ id: a.id, label: a.short }))];
    const data = cols.map(c => {
      const ys = C.yearSummary(s, { activity: c.id, ref }); const plan = C.activityPlan(s, c.id, ref);
      const co = C.cohortConversion(s, { from: addDays(ref, -365), to: ref, activity: c.id });
      const cy = C.cycleDays(s, c.id, ref);
      return { c, ys, plan, co, cy, h: [30, 60, 90].map(d => C.horizonForecast(s, d, { activity: c.id, ref })), est: C.estimatedDatesCount(s, { activity: c.id, ref }) };
    });
    const sumObj = C.activityObjectivesSum(s, y); const glob = C.annualObjective(s, y);
    const row = (label, fn, tip = '', cls = '') => `<tr class="${cls}"><td>${label}${tip ? ` <i class="tipq" data-tip="${esc(tip)}">?</i>` : ''}</td>${data.map(d => `<td class="num">${fn(d)}</td>`).join('')}</tr>`;
    const grp = label => `<tr class="grp"><td colspan="${cols.length + 1}">${label}</td></tr>`;
    const table = `<div class="table-wrap"><table class="table compact fc act-table"><thead><tr><th></th>${cols.map(c => `<th class="num">${c.id ? `<a href="#/pilotage?vue=calcul&activite=${c.id}">${esc(c.label)}</a>` : esc(c.label)}</th>`).join('')}</tr></thead><tbody>
      ${grp(`Exercice ${y} (HT)`)}
      ${row('Objectif annuel', d => (d.ys.objective === null ? '<a href="#/parametres?vue=objectifs">à définir</a>' : eur(d.ys.objective)), 'Paramètres > Objectifs. Les objectifs par activité sont indépendants de l\'objectif global : un écart est signalé ci-dessous.')}
      ${row('CA sécurisé', d => `<b>${eur(d.ys.securedHT)}</b>`, 'Échéances de l\'exercice des contrats signés (contrats suspendus et annulés exclus).', 'strong')}
      ${row('% de l\'objectif', d => (d.ys.pct === null ? '–' : `${pct(d.ys.pct)}${progress(d.ys.pct)}`))}
      ${row('Encaissé', d => eur(d.ys.collectedHT))}
      ${row('Reste à sécuriser', d => (d.ys.remaining === null ? '–' : eur(d.ys.remaining)), '', 'gold')}
      ${row('Pipeline brut', d => eur(d.ys.pipelineGross), 'Montant total des opportunités en cours.')}
      ${row('Pipeline pondéré dans l\'exercice', d => eur(d.ys.pipelineInYearWeighted), 'Part des opportunités dont l\'échéancier probable tombe dans l\'exercice, multipliée par la probabilité.')}
      ${row('Prévision fin d\'exercice', d => `<b>${eur(d.ys.forecast)}</b>`, 'CA sécurisé + pipeline pondéré dans l\'exercice.', 'strong')}
      ${row('Reporté sur l\'exercice suivant', d => eur(d.ys.deferredHT + d.ys.pipelineDeferredWeighted), 'Échéances signées et part pondérée du pipeline tombant après le 31/12.')}
      ${grp('Ce qu\'il reste à faire')}
      ${row('Panier moyen', d => (d.plan.inputs.basket ? eur(d.plan.inputs.basket) : '–'), 'Cible saisie, sinon observé sur 12 mois, sinon prix de l\'offre principale.')}
      ${row('Part d\'un nouveau contrat dans l\'exercice', d => ratioPct(d.plan.inputs.ratio), 'Selon le cycle de vente, le délai de démarrage et l\'échéancier de l\'offre principale de l\'activité.')}
      ${row('Signer au plus tard le', d => (d.plan.inputs.deadline ? frDate(d.plan.inputs.deadline) : '–'))}
      ${row('Clients restant à signer', d => (!d.plan.result.ok ? '<span class="muted">hypothèses à compléter</span>' : d.plan.result.unreachable ? '<span class="late">hors délai</span>' : `<b>${nb(d.plan.result.clients)}</b>`), '', 'strong')}
      ${row('RDV à obtenir par semaine', d => (d.plan.result.ok && !d.plan.result.unreachable ? nb(d.plan.result.perWeek.meetingsBooked) : '–'))}
      ${row('Capacité', d => (d.c.id ? `<span class="small">${d.plan.capacity.known ? (d.plan.capacity.ok === false ? `<span class="late">${d.plan.capacity.available} place(s) pour ${d.plan.capacity.needed} client(s)</span>` : `${d.plan.capacity.available} place(s)`) : '<span class="muted">à paramétrer</span>'}</span>` : '–'), 'Individuel : places libres + fins d\'accompagnement avant la date limite. Les Pépites : places des cohortes à venir.')}
      ${grp('Conversion et cycle (12 mois, renouvellements exclus)')}
      ${row('Opportunités ouvertes', d => nb(d.co.opportunities))}
      ${row('Propositions → signatures', d => rateCell(d.co.rates.proposalToSign))}
      ${row('RDV réalisés → signatures', d => rateCell(d.co.rates.meetingToSign))}
      ${row('Cycle de vente', d => `${d.cy.days} j <span class="small muted">${esc(d.cy.origin)}</span>`, 'Cible saisie, sinon observé (au moins 5 ventes), sinon hypothèse par défaut (Paramètres > Commercial).')}
      ${grp('Prévisions à court terme (signé + pipeline pondéré)')}
      ${row('30 jours', d => eur(d.h[0].total))}
      ${row('60 jours', d => eur(d.h[1].total))}
      ${row('90 jours', d => eur(d.h[2].total))}
    </tbody></table></div>`;
    const warns = [];
    if (glob !== null && sumObj !== null && Math.abs(sumObj - glob) > 0.5) warns.push(`La somme des objectifs par activité (${eur(sumObj)}) diffère de l'objectif global (${eur(glob)}). <a href="#/parametres?vue=objectifs">Ajuster</a>`);
    const est = data[0].est; if (est) warns.push(`${est} opportunité${est > 1 ? 's' : ''} sans date de signature ou de démarrage : dates estimées avec le cycle de vente. Les préciser améliore la prévision.`);
    const cov = C.coverage(s, ref);
    const covBox = cov.ratio !== null ? `<p class="small">Couverture du reste à sécuriser par le pipeline pondéré de l'exercice : <b class="${cov.ok ? 'ok-text' : 'warn-text'}">${String(cov.ratio).replace('.', ',')}</b> (seuil d'alerte ${String(cov.threshold).replace('.', ',')}).</p>` : '';
    // Objectifs du mois
    const key = ref.slice(0, 7);
    const mrow = ACTIVITIES.map(a => ({ a, obj: C.monthlyObjective(s, key, a.id), sec: C.monthlySeries(s, y, a.id).find(x => x.key === key) }));
    const gObj = C.monthlyObjective(s, key); const gSec = C.monthlySeries(s, y).find(x => x.key === key);
    const month = section(`${icon('calendar', 18)} ${monthLabel(key)} : objectif et sécurisé`, `<table class="table compact"><thead><tr><th></th><th class="num">Objectif du mois</th><th class="num">Sécurisé</th><th class="num">Encaissé HT</th></tr></thead><tbody>
      <tr class="strong"><td>Consolidé</td><td class="num">${gObj === null ? '–' : eur(gObj)}</td><td class="num">${eur(gSec ? gSec.secured : 0)}</td><td class="num">${eur(gSec ? gSec.collectedHT : 0)}</td></tr>
      ${mrow.map(x => `<tr><td>${esc(x.a.label)}</td><td class="num">${x.obj === null ? '–' : eur(x.obj)}</td><td class="num">${eur(x.sec ? x.sec.secured : 0)}</td><td class="num">${eur(x.sec ? x.sec.collectedHT : 0)}</td></tr>`).join('')}
    </tbody></table><p class="hint">Objectifs mensuels calculés (objectif annuel / 12) sauf les mois ajustés à la main dans Paramètres > Objectifs (congés, charge, saisonnalité) : le reste est réparti sur les autres mois.</p>`);
    return `${warns.length ? `<section class="alerts">${warns.map(w => `<div class="alert alert-info">${icon('info', 16)}<span>${w}</span></div>`).join('')}</section>` : ''}
      ${section(`${icon('layers', 18)} Mes activités`, table + covBox + '<p class="hint">Taux : moins de 5 cas, données insuffisantes ; de 5 à 14, indicatif ; 15 et plus, exploitable mais à interpréter avec prudence. Cliquez sur une activité pour ouvrir son calculateur.</p>')}
      ${month}`;
  },

  calculator(ctx) {
    const { state: s, ref, params } = ctx;
    const actId = params.activite || ''; const activity = actId || null;
    const inp = C.calcInputs(s, ref, activity); const obs = inp.observed;
    const f = (name, label, value, suffix, observed, hint = '') => `<label class="field"><span>${label}</span><div class="input-suffix"><input type="text" inputmode="decimal" data-calc="${name}" value="${value === null || value === undefined ? '' : String(value).replace('.', ',')}"><span>${suffix}</span></div><small>${observed !== undefined ? (observed === null ? 'Observé : données insuffisantes (moins de 5 cas)' : `Observé sur 12 mois : ${String(observed).replace('.', ',')}${suffix === '%' ? ' %' : ' €'}`) : hint}</small></label>`;
    const r = C.reverseCalc(inp);
    const wt = weekTargets(s, ref); const fw = C.funnel(s, wt.wk, addDays(wt.wk, 6));
    const line = (label, val, tgt, note = '') => `<div class="wk-line"><div class="wk-top"><span>${label}</span><b>${val}${tgt ? ` / ${tgt}` : ''}</b></div>${tgt ? progress(val / tgt * 100, val >= tgt ? 'ok' : 'gold') : '<div class="small muted">Objectif à définir</div>'}${note ? `<small class="muted">${note}</small>` : ''}</div>`;
    const weekly = section(`${icon('target', 18)} Objectifs de la semaine`, `<p class="muted small">Semaine du ${frDate(wt.wk)}. ${wt.adjusted ? `<strong>Objectifs ajustés pour cette semaine</strong>${wt.note ? ` (${esc(wt.note)})` : ''}.` : 'Objectifs calculés (consolidé) ou fixés dans les Paramètres.'}</p>
      ${line('Nouveaux contacts', fw.newContacts, wt.contacts, `dont ${fw.inbound} lead${fw.inbound > 1 ? 's' : ''} entrant${fw.inbound > 1 ? 's' : ''}`)}
      ${line('Rendez-vous découverte obtenus', fw.meetingsBooked, wt.meetings)}
      ${line('Prises de contact', fw.outreach, wt.outreach)}
      ${line('Propositions envoyées', fw.proposals, wt.proposals)}
      <div class="row-end"><button class="btn btn-sm" data-adjust-week>${icon('edit', 14)}Ajuster cette semaine</button></div>
      <div class="divider"></div>${counterWidget(s, ref)}`);
    const sel = `<div class="seg act-seg"><a href="#/pilotage?vue=calcul" class="${!actId ? 'active' : ''}">Consolidé</a>${ACTIVITIES.map(a => `<a href="#/pilotage?vue=calcul&activite=${a.id}" class="${actId === a.id ? 'active' : ''}">${esc(a.short)}</a>`).join('')}</div>`;
    const ri = inp.ratioInfo;
    const calc = section(`${icon('calculator', 18)} Calculateur inversé${activity ? ` : ${esc(activityLabel(activity))}` : ''}`, `${sel}<p class="muted small">Modifiez librement les hypothèses : le calcul se met à jour instantanément. Rien n'est enregistré tant que vous ne cliquez pas sur « Enregistrer comme cibles ».</p>
      <div class="form-grid calc-form">
        ${f('objective', `Objectif ${s.settings.year} HT${activity ? ' de l\'activité' : ''}`, inp.objective, '€', undefined, 'Paramètres > Objectifs')}
        ${f('secured', 'CA déjà sécurisé', Math.round(inp.secured), '€', undefined, 'Échéances de l\'exercice des contrats signés')}
        ${f('basket', 'Panier moyen HT', inp.basket, '€', obs.basket)}
        ${f('ratio', 'Part encaissable dans l\'exercice', inp.ratio === null ? null : Math.round(inp.ratio * 100), '%', undefined, `Cycle ${ri.cycle} j + démarrage ${ri.delay} j, ${ri.count} échéance${ri.count > 1 ? 's' : ''}. Signer avant le ${frDate(ri.deadline)}.`)}
        ${f('weeks', 'Semaines travaillées restantes', inp.weeks, 'sem.', undefined, s.settings.work.weeksOffPerYear ? `Hors ${s.settings.work.weeksOffPerYear} semaine(s) non travaillée(s) par an` : 'Semaines non travaillées : Paramètres > Commercial')}
        ${f('leadToMeeting', 'Contacts → RDV obtenus', inp.leadToMeeting, '%', activity ? undefined : obs.leadToMeeting, activity ? 'Mesuré au niveau consolidé (un contact n\'a pas d\'activité avant sa première affaire)' : '')}
        ${f('meetingHeld', 'RDV obtenus → réalisés', inp.meetingHeld, '%', obs.meetingHeld)}
        ${f('meetingToProposal', 'RDV réalisés → propositions', inp.meetingToProposal, '%', obs.meetingToProposal)}
        ${f('proposalToSign', 'Propositions → signatures', inp.proposalToSign, '%', obs.proposalToSign)}
      </div>
      <div id="calc-out">${calcResults(r)}</div>
      <p class="hint">Le CA restant à sécuriser n'est pas réduit par le pipeline : les opportunités en cours font partie des signatures à obtenir. La « part encaissable » tient compte du fait qu'un contrat signé tard dans l'année n'est encaissé qu'en partie sur l'exercice.</p>
      <div class="row-end"><button class="btn" data-calc-save>${icon('save', 16)}Enregistrer comme cibles${activity ? ' de l\'activité' : ''}</button></div>`);
    return `<div class="grid-1-2">${weekly}${calc}</div>`;
  },

  acquisition(ctx) {
    const { state: s, ref, params } = ctx; const per = params.periode || 'annee12'; const actId = params.activite || '';
    const b = per === 'annee12' ? { from: addDays(ref, -365), to: ref, label: '12 derniers mois' } : periodBounds(per, ref);
    const f = C.funnel(s, b.from, b.to, { activity: actId || null });
    const co = C.cohortConversion(s, { from: b.from, to: b.to, activity: actId || null });
    const q = k => `#/pilotage?vue=acquisition&periode=${k}${actId ? '&activite=' + actId : ''}`;
    const per2 = `<div class="seg">${[['week', 'Semaine'], ['month', 'Mois'], ['quarter', 'Trimestre'], ['year', 'Année civile'], ['annee12', '12 mois']].map(([k, l]) => `<a href="${q(k)}" class="${k === per ? 'active' : ''}">${l}</a>`).join('')}</div>
      <select id="acq-act"><option value="">Toutes les activités</option>${ACTIVITIES.map(a => `<option value="${a.id}" ${a.id === actId ? 'selected' : ''}>${esc(a.label)}</option>`).join('')}</select>`;
    const kp = `<div class="kpi-grid kpi-grid-6">
      ${kpi({ label: 'Nouveaux contacts', value: nb(f.newContacts), sub: `dont ${f.inbound} leads entrants` })}
      ${kpi({ label: 'Prises de contact', value: nb(f.outreach), sub: `${f.replies} réponses · ${pct(f.replyRate)}` })}
      ${kpi({ label: 'Signatures', value: nb(f.signed), sub: `${eur(f.signedHT)} HT signés` })}
      ${kpi({ label: 'Panier moyen', value: eur(f.basket), sub: `${f.basketCount} contrat${f.basketCount > 1 ? 's' : ''} signé${f.basketCount > 1 ? 's' : ''} sur la période` })}
      ${kpi({ label: 'Cycle de vente moyen', value: f.avgCycleDays === null ? '–' : `${f.avgCycleDays} j`, sub: `${f.cycleCount} vente${f.cycleCount > 1 ? 's' : ''} · ouverture de l'affaire à la signature` })}
      ${kpi({ label: 'Conversion globale', value: co.rates.global && co.rates.global.value !== null ? pct(co.rates.global.value) : '–', sub: co.rates.global ? `contacts → signatures · ${C.RELIABILITY_LABEL[co.rates.global.level].toLowerCase()}` : 'disponible sans filtre d\'activité' })}
    </div>`;
    const fun = section('Conversion des opportunités ouvertes sur la période', funnelBars([
      ...(co.contacts !== null ? [{ label: 'Nouveaux contacts', value: co.contacts }] : []),
      { label: 'RDV obtenus', value: co.booked, rate: co.rates.contactToMeeting ? co.rates.contactToMeeting.value : undefined },
      { label: 'RDV réalisés', value: co.held, rate: co.rates.meetingHeld.value },
      { label: 'Propositions', value: co.proposals, rate: co.rates.meetingToProposal.value },
      { label: 'Signatures', value: co.signed, rate: co.rates.proposalToSign.value },
    ]) + `<table class="table compact"><tbody>
      ${co.rates.contactToMeeting ? `<tr><td>Contacts → RDV obtenus</td><td>${rateCell(co.rates.contactToMeeting)}</td></tr>` : ''}
      <tr><td>RDV obtenus → réalisés</td><td>${rateCell(co.rates.meetingHeld)}</td></tr>
      <tr><td>RDV réalisés → propositions</td><td>${rateCell(co.rates.meetingToProposal)}</td></tr>
      <tr><td>Propositions → signatures</td><td>${rateCell(co.rates.proposalToSign)}</td></tr>
    </tbody></table>
    ${co.inProgress ? `<p class="hint warn-text">${co.stillOpen} opportunité${co.stillOpen > 1 ? 's' : ''} sur ${co.opportunities} encore en cours : les taux de cette période vont encore évoluer.</p>` : ''}
    <p class="hint">Méthode par cohorte : on suit les opportunités ouvertes pendant la période jusqu'à leur issue, donc un taux ne dépasse jamais 100 %. Renouvellements exclus.</p>`, `<span class="muted small">${esc(b.label)}</span>`);
    const src = C.sourceStats(s, b.from, b.to);
    const tbl = section('Performance par source d\'acquisition', src.length ? `<table class="table"><thead><tr><th>Source</th><th class="num">Contacts</th><th class="num">Leads entrants</th><th class="num">RDV obtenus</th><th class="num">Signatures</th><th>Conversion</th><th class="num">CA signé HT</th></tr></thead><tbody>${src.map(x => `<tr><td>${sourceTag(x.source)}</td><td class="num">${x.contacts}</td><td class="num">${x.inbound}</td><td class="num">${x.meetings}</td><td class="num">${x.signed}</td><td>${x.conversion ? rateCell(x.conversion) : '–'}</td><td class="num"><b>${eur(x.signedHT)}</b></td></tr>`).join('')}</tbody></table><p class="hint">Le CA est attribué à 100 % à la source de l'affaire qui a donné le contrat (sans double comptage). Un client revenu par un autre canal compte pour ce nouveau canal sur sa nouvelle affaire.</p>` : '<p class="muted">Aucun contact sur la période.</p>');
    const weeks = []; let w = weekStart(addDays(ref, -49));
    for (let i = 0; i < 8; i++) { const fw = C.funnel(s, w, addDays(w, 6), { activity: actId || null }); weeks.push({ w, ...fw }); w = addDays(w, 7); }
    const trend = section('Activité des 8 dernières semaines', barChart({ money: false, labels: weeks.map(x => x.w.slice(8, 10) + '/' + x.w.slice(5, 7)), highlight: 7, series: [{ label: 'Nouveaux contacts', color: COLORS.blue, values: weeks.map(x => x.newContacts) }, { label: 'RDV obtenus', color: COLORS.gold, values: weeks.map(x => x.meetingsBooked) }, { label: 'Objectif contacts', color: COLORS.goldLight, type: 'line', dash: true, values: weeks.map(() => Number(s.settings.objectives.weeklyLeads) || null) }] }));
    return `<div class="toolbar">${per2}</div>${kp}<div class="grid-2">${fun}${trend}</div>${tbl}`;
  },

  relances(ctx) {
    const { state: s, ref } = ctx; const fu = C.followups(s, ref);
    const recos = activeRecos(s, ref);
    const blk = (title, list, emptyTxt) => section(title, list.length ? followupList(s, list, ref, 50) : `<p class="muted">${emptyTxt}</p>`);
    const noNext = fu.noNext.length ? `<ul class="list">${fu.noNext.map(c => `<li><div><a href="#" data-view-contact="${c.id}"><strong>${esc(C.contactName(c))}</strong></a><div class="small muted">${esc(C.stageLabel(C.contactStage(s, c)))}</div></div><div class="list-right"><button class="btn btn-sm" data-edit-contact="${c.id}">Définir l'action</button></div></li>`).join('')}</ul>` : '<p class="muted">Toutes les opportunités ont une prochaine action.</p>';
    return `<div class="grid-2">${section(`${icon('lightbulb', 18)} Recommandations de la semaine`, recoCards(s, recos.slice(0, 5), ref))}<div>
      ${blk('Relances en retard', fu.late, 'Aucune relance en retard.')}
      ${blk('Relances du jour', fu.dueToday, 'Aucune relance aujourd\'hui.')}
      ${blk('Propositions en attente de réponse', fu.staleProposals, 'Aucune proposition en attente prolongée.')}
      ${section('Opportunités sans prochaine action', noNext)}
      ${blk('Contacts à réactiver', fu.toReactivate, 'Aucun contact à réactiver cette semaine.')}
    </div></div>`;
  },

  bind(root, ctx) {
    bindCounters(root, ctx); bindReco(root, ctx);
    const acq = root.querySelector('#acq-act');
    if (acq) acq.addEventListener('change', () => { const p = new URLSearchParams(location.hash.split('?')[1] || ''); if (acq.value) p.set('activite', acq.value); else p.delete('activite'); location.hash = '#/pilotage?' + p.toString(); });
    const adj = root.querySelector('[data-adjust-week]');
    if (adj) adj.addEventListener('click', async () => {
      const wt = weekTargets(ctx.state, ctx.ref);
      const hint = k => (wt.calc[k] === null ? 'Pas de valeur calculée' : `Calculé : ${wt.calc[k]}`);
      await modal({
        title: `Objectifs de la semaine du ${frDate(wt.wk)}`,
        body: '<p class="muted small">Ajustez pour cette semaine uniquement (congés, charge, saisonnalité). Laissez vide pour revenir à la valeur calculée.</p>' + fields([
          { name: 'contacts', label: 'Nouveaux contacts', type: 'number', value: wt.manual.contacts, hint: hint('contacts') },
          { name: 'meetings', label: 'RDV découverte obtenus', type: 'number', value: wt.manual.meetings, hint: hint('meetings') },
          { name: 'outreach', label: 'Prises de contact', type: 'number', value: wt.manual.outreach, hint: hint('outreach') },
          { name: 'proposals', label: 'Propositions envoyées', type: 'number', value: wt.manual.proposals, hint: hint('proposals') },
          { name: 'note', label: 'Raison (facultatif)', full: true, value: wt.note, placeholder: 'Ex. : 2 jours de congés' },
        ]),
        actions: [{ label: 'Annuler', value: null }, { label: 'Enregistrer', kind: 'primary', icon: 'check', onClick: async (close, r) => {
          const v = readForm(r);
          await ctx.store.update(st => { st.weekly = st.weekly || {}; const w = st.weekly[wt.wk] || (st.weekly[wt.wk] = { priorities: ['', '', ''], dismissed: [] }); w.targets = v; });
          close(true); toast('Objectifs de la semaine ajustés.', 'success');
        } }],
      });
    });
    const out = root.querySelector('#calc-out'); if (!out) return;
    const activity = ctx.params.activite || null;
    const base = C.calcInputs(ctx.state, ctx.ref, activity);
    const read = () => { const v = {}; root.querySelectorAll('[data-calc]').forEach(i => { v[i.dataset.calc] = num(i.value); }); return v; };
    const update = () => { const v = read(); out.innerHTML = calcResults(C.reverseCalc({ ...v, ratio: v.ratio === null ? 1 : v.ratio / 100, deadline: base.deadline })); };
    root.querySelectorAll('[data-calc]').forEach(i => { i.addEventListener('input', update); i.addEventListener('change', update); });
    root.querySelector('[data-calc-save]').addEventListener('click', async () => {
      const v = read();
      for (const k of ['leadToMeeting', 'meetingHeld', 'meetingToProposal', 'proposalToSign', 'ratio']) if (v[k] !== null && (v[k] < 0 || v[k] > 100)) return toast('Les pourcentages doivent être compris entre 0 et 100.', 'error');
      await ctx.store.update(st => {
        if (activity) {
          const t = st.settings.activityTargets[activity];
          if (v.objective !== null) t.annualCA = v.objective;
          Object.assign(t, { averageBasket: v.basket, meetingHeld: v.meetingHeld, meetingToProposal: v.meetingToProposal, proposalToSign: v.proposalToSign });
        } else {
          if (v.objective !== null) st.settings.objectives.annualCA = v.objective;
          Object.assign(st.settings.conversion, { averageBasket: v.basket, leadToMeeting: v.leadToMeeting, meetingHeld: v.meetingHeld, meetingToProposal: v.meetingToProposal, proposalToSign: v.proposalToSign });
        }
      });
      toast(activity ? `Hypothèses enregistrées comme cibles de l'activité ${activityLabel(activity)}.` : 'Hypothèses enregistrées comme cibles.', 'success');
    });
  },
};
