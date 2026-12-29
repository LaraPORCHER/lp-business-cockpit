// Clients et accompagnements : individuel, Les Pépites (collectif), autres prestations, fins de contrat, charge de travail.
import * as C from '../calc.js';
import { kpi, section, tabs, badge, progress, toast, sortTh, nextSort, sortRows, yearSeg } from '../ui.js';
import { eur, esc, frDate, nb, diffDays, monthKey, addMonthKey, monthStart, monthEnd, monthLabel } from '../util.js';
import { CONTRACT_STATUS, activityLabel } from '../schema.js';
import { editCohort, proposeRenewal, changeContractStatus } from '../forms.js';
import { barChart, COLORS } from '../charts.js';
import { icon } from '../icons.js';

const statusTone = { en_cours: 'ok', a_venir: 'blue', termine: '', suspendu: 'warning', annule: 'danger' };

function paidInfo(k) { const n = (k.installments || []).length; const p = (k.installments || []).filter(i => i.paidAt).length; const part = (k.installments || []).filter(i => C.installmentState(i) === 'partiel').length; return `${p}/${n}${part ? ` <span class="small muted">+${part} partiel${part > 1 ? 's' : ''}</span>` : ''}`; }

let SORT = { key: 'fin', dir: 1 };
const statusRank = ['en_cours', 'a_venir', 'suspendu', 'termine', 'annule'];
const SORTS = {
  client: { v: (s, k) => C.contactName(C.contactById(s, k.contactId)) },
  montant: { v: (s, k) => Number(k.amountHT) || 0, dir: -1 },
  ca: { v: (s, k, ref, yr) => (yr && yr.get(k.id)) || 0, dir: -1 },
  debut: { v: (s, k) => k.startDate },
  fin: { v: (s, k) => k.endDate },
  seances: { v: (s, k) => (k.sessionsPlanned ? k.sessionsPlanned - (k.sessionsDone || 0) : null) },
  prochaine: { v: (s, k) => k.nextSession },
  statut: { v: (s, k, ref) => statusRank.indexOf(C.contractStatus(k, ref)) },
  payees: { v: (s, k) => ((k.installments || []).length ? k.installments.filter(i => i.paidAt).length / k.installments.length : null) },
};
const statusSelect = (k, st, name) => `<span class="badge ${statusTone[st] ? 'badge-' + statusTone[st] : ''} pill-select"><select data-status-of="${k.id}" aria-label="Statut du contrat de ${esc(name)}">${CONTRACT_STATUS.map(x => `<option value="${x.id}" ${x.id === st ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></span>`;

// yr : Map(contrat -> CA de l'année) quand une année est consultée
function contractRows(s, list, ref, year = null, yr = null) {
  if (!list.length) return '<p class="muted">Aucun contrat dans cette catégorie.</p>';
  const sort = (SORT.key === 'ca' && !year) || (SORT.key === 'prochaine' && year) ? { key: 'fin', dir: 1 } : SORT;
  return `<div class="table-wrap"><table class="table"><thead><tr>${sortTh('Client et offre', 'client', sort)}${sortTh('Montant HT', 'montant', sort, 'num')}${year ? sortTh(`CA ${year} HT`, 'ca', sort, 'num') : ''}${sortTh('Début', 'debut', sort)}${sortTh('Fin', 'fin', sort)}${sortTh('Séances', 'seances', sort)}${year ? '' : sortTh('Prochaine séance', 'prochaine', sort)}${sortTh('Statut', 'statut', sort)}${sortTh('Payées', 'payees', sort, 'num')}<th></th></tr></thead><tbody>
  ${sortRows(list, k => SORTS[sort.key].v(s, k, ref, yr), sort.dir, k => C.contactName(C.contactById(s, k.contactId))).map(k => { const c = C.contactById(s, k.contactId); const st = C.contractStatus(k, ref); const o = C.offerById(s, k.offerId); const rem = k.sessionsPlanned ? Math.max(0, k.sessionsPlanned - (k.sessionsDone || 0)) : null; return `<tr>
    <td><a href="#" data-view-contact="${k.contactId}" class="nowrap"><strong>${esc(C.contactName(c))}</strong></a><div class="small muted">${esc([c && c.company, o && o.name].filter(Boolean).join(' · '))}${k.activity && o && k.activity !== o.activity ? ` · <span title="Activité choisie pour ce contrat">${esc(activityLabel(k.activity, true))}</span>` : ''}</div></td>
    <td class="num">${eur(k.amountHT)}</td>${year ? `<td class="num"><b>${eur(yr.get(k.id) || 0)}</b></td>` : ''}<td>${frDate(k.startDate)}</td><td>${frDate(k.endDate)}</td>
    <td>${k.sessionsPlanned ? `<div class="sess"><span>${k.sessionsDone || 0}/${k.sessionsPlanned}</span>${progress((k.sessionsDone || 0) / k.sessionsPlanned * 100, 'blue')}<small>${rem} restante${rem > 1 ? 's' : ''}</small></div>` : '<span class="muted">–</span>'}</td>
    ${year ? '' : `<td>${k.nextSession ? `<span class="date ${k.nextSession < ref ? 'late' : ''}">${frDate(k.nextSession)}</span>` : '<span class="muted">–</span>'}</td>`}
    <td>${statusSelect(k, st, C.contactName(c))}</td><td class="num">${paidInfo(k)}</td>
    <td class="actions">${k.sessionsPlanned && rem > 0 ? `<button class="icon-btn" data-session="${k.id}" title="Séance réalisée (+1)">${icon('check', 15)}</button>` : ''}<button class="icon-btn" data-schedule="${k.id}" title="Échéancier">${icon('calendar', 15)}</button><button class="icon-btn" data-edit-contract="${k.id}" title="Modifier">${icon('edit', 15)}</button></td></tr>`; }).join('')}
  </tbody>${year && list.length > 1 ? `<tfoot><tr><td>Total (${list.length})</td><td class="num">${eur(list.reduce((a, k) => a + (Number(k.amountHT) || 0), 0))}</td><td class="num">${eur(list.reduce((a, k) => a + (yr.get(k.id) || 0), 0))}</td><td colspan="6"></td></tr></tfoot>` : ''}</table></div>`;
}

export default {
  render(ctx) {
    const { state: s, ref, params } = ctx; const vue = params.vue || 'individuel';
    const all = C.liveContracts(s).sort((a, b) => (a.endDate || '').localeCompare(b.endDate || ''));
    const showDone = params.termines === '1';
    // Année consultée : contrats signés, actifs ou facturables dans l'année, terminés compris (l'annulé sans recette reste masqué)
    const listView = !['fins', 'charge'].includes(vue);
    const year = C.pickYear(s, params.annee, ref); const yr = year ? C.contractsOfYear(s, year) : null;
    const visible = all.filter(k => (yr ? yr.has(k.id) && (showDone || C.contractStatus(k, ref) !== 'annule' || yr.get(k.id) > 0) : showDone || !['termine', 'annule'].includes(C.contractStatus(k, ref))));
    const link = (o = {}) => { const p = new URLSearchParams({ vue, ...(year ? { annee: year } : {}), ...(showDone ? { termines: 1 } : {}) }); for (const [n, v] of Object.entries(o)) if (v === null) p.delete(n); else p.set(n, v); return '#/clients?' + p.toString(); };
    const act = k => C.contractActivity(s, k);
    const cap = C.capacity(s, ref);
    const e30 = C.endingWithin(s, 30, ref), e60 = C.endingWithin(s, 60, ref), e90 = C.endingWithin(s, 90, ref);
    const up = C.upcomingInstallments(s, 30, ref);
    const fy = year && C.finance(s, `${year}-01-01`, `${year}-12-31`);
    const kp = year && listView ? `<div class="kpi-grid kpi-grid-4">
      ${kpi({ label: `Clients ${year}`, value: nb(new Set(visible.map(k => k.contactId)).size), sub: `${visible.length} contrat${visible.length > 1 ? 's' : ''} sur l'année`, ic: 'users' })}
      ${kpi({ label: `CA sécurisé ${year}`, value: eur(fy.securedHT), sub: 'échéances de l\'année, HT', ic: 'briefcase', tone: 'gold' })}
      ${kpi({ label: `CA signé ${year}`, value: eur(fy.signedHT), sub: 'contrats signés dans l\'année, HT', ic: 'file' })}
      ${kpi({ label: `CA encaissé ${year}`, value: eur(fy.collectedHT), sub: `${eur(fy.collectedTTC)} TTC reçus`, ic: 'euro' })}
    </div>` : `<div class="kpi-grid kpi-grid-5">
      ${kpi({ label: 'Clients actifs', value: nb(cap.activeClients), sub: `${cap.activeContracts} contrat${cap.activeContracts > 1 ? 's' : ''} en cours`, ic: 'users' })}
      ${kpi({ label: 'Places disponibles', value: cap.free === null ? '–' : nb(cap.free), sub: cap.max === null ? '<a href="#/parametres?vue=commercial">Définir ma capacité</a>' : `${cap.individual} / ${cap.max} en individuel`, ic: 'star', tone: cap.free > 0 ? 'gold' : '' })}
      ${kpi({ label: 'Charge de travail', value: cap.monthlyHours ? `${nb(cap.monthlyHours)} h/mois` : '–', sub: cap.loadPct === null ? 'heures par offre à paramétrer' : `${Math.round(cap.loadPct)} % de ma capacité`, ic: 'clock', tone: cap.loadPct >= (s.settings.alerts.overloadPct || 90) ? 'danger' : '' })}
      ${kpi({ label: 'Renouvellements potentiels', value: nb(e90.length), sub: `fins à 30 j : ${e30.length} · 60 j : ${e60.length}`, ic: 'refresh', link: '#/clients?vue=fins' })}
      ${kpi({ label: 'Paiements attendus sous 30\u00a0jours', value: eur(up.reduce((a, i) => a + C.installmentTTC(i), 0)), sub: `${up.length} échéance${up.length > 1 ? 's' : ''} TTC`, ic: 'euro', link: '#/finances?vue=echeances' })}
    </div>`;
    const t = tabs([
      { id: 'individuel', label: 'Accompagnement individuel', count: visible.filter(k => act(k) === 'individuel').length },
      { id: 'entreprises', label: 'Entreprises', count: visible.filter(k => act(k) === 'entreprises').length },
      { id: 'pepites', label: 'Les Pépites', count: visible.filter(k => act(k) === 'pepites').length },
      { id: 'complementaires', label: 'Activités complémentaires', count: visible.filter(k => act(k) === 'complementaires').length },
      { id: 'fins', label: 'Fins et renouvellements', count: e90.length },
      { id: 'charge', label: 'Charge de travail' },
    ], vue === 'autres' ? 'entreprises' : vue, link({ vue: null }) + (link({ vue: null }).endsWith('?') ? '' : '&') + 'vue=');
    const years = listView ? `<div class="toolbar year-bar">${yearSeg(C.yearsWithData(s, ref), year, y => link({ annee: y }), 'En ce moment')}<span class="small muted">${year ? `Contrats signés, actifs ou facturés en ${year}, terminés compris.` : 'Choisissez une année pour voir tous ses clients, y compris les contrats terminés.'}</span></div>` : '';
    const toggle = `<label class="check small"><input type="checkbox" id="show-done" ${showDone ? 'checked' : ''}><span>${year ? 'Afficher aussi les contrats annulés' : 'Afficher les contrats terminés et annulés'}</span></label>`;
    const newBtn = `<button class="btn btn-sm btn-primary" data-new="contrat">${icon('plus', 14)}Nouveau contrat</button>`;
    let body = '';
    if (['individuel', 'entreprises', 'complementaires', 'autres'].includes(vue)) { const a = vue === 'autres' ? 'entreprises' : vue; body = section(activityLabel(a), contractRows(s, visible.filter(k => act(k) === a), ref, year, yr), newBtn) + toggle + (a === 'complementaires' ? '<p class="hint">Rattachement par offre (Paramètres > Offres), modifiable contrat par contrat : une formation vendue à une indépendante peut relever des Activités complémentaires.</p>' : ''); }
    else if (vue === 'pepites') {
      const cohorts = C.live(s.cohorts || []).map(co => C.cohortStats(s, co, ref)).sort((a, b) => String(b.cohort.startDate || '9999').localeCompare(String(a.cohort.startDate || '9999')));
      const stTone = { a_venir: 'blue', en_cours: 'ok', terminee: '', a_planifier: 'gold' }; const stLab = { a_venir: 'À venir', en_cours: 'En cours', terminee: 'Terminée', a_planifier: 'Dates à définir' };
      const pep = visible.filter(k => act(k) === 'pepites');
      const cards = cohorts.filter(x => (year ? pep.some(k => k.cohortId === x.cohort.id) : showDone || x.status !== 'terminee')).map(x => {
        const ks = pep.filter(k => k.cohortId === x.cohort.id);
        const fill = x.max ? `${progress(x.participants / x.max * 100, x.belowMin ? 'gold' : 'blue')}<small>${x.participants} / ${x.max} places${x.min ? ` · minimum ${x.min}` : ''}</small>` : `<small>${x.participants} participant${x.participants > 1 ? 's' : ''}${x.min ? ` · minimum ${x.min}` : ''} · <a href="#" data-cohort="${x.cohort.id}">places maximum à renseigner</a></small>`;
        return section(`${esc(x.cohort.name)} ${badge(stLab[x.status], stTone[x.status])}${x.belowMin && x.status !== 'terminee' ? ' ' + badge('Sous le minimum', 'warning') : ''}`,
          `<div class="cohort-head"><div class="cohort-fill">${fill}</div><div class="small muted">${x.cohort.startDate ? `du ${frDate(x.cohort.startDate)}${x.cohort.endDate ? ` au ${frDate(x.cohort.endDate)}` : ''}` : 'Dates à définir'} · ${eur(x.revenueHT)} HT signés${x.openOpps ? ` · ${x.openOpps} affaire${x.openOpps > 1 ? 's' : ''} en cours` : ''}</div></div>` + contractRows(s, ks, ref, year, yr),
          `<button class="btn btn-sm" data-cohort="${x.cohort.id}">${icon('edit', 14)}Cohorte</button>`);
      }).join('');
      const orphan = pep.filter(k => !k.cohortId || !cohorts.some(x => x.cohort.id === k.cohortId));
      body = (cohorts.length || orphan.length ? cards + (orphan.length ? section('Participants sans cohorte', contractRows(s, orphan, ref, year, yr)) : '') + toggle
        : section('Les Pépites', `<p class="muted">Aucune cohorte. Créez une cohorte (dates, places minimum et maximum), puis un contrat par participant rattaché à la cohorte : chacun garde son propre tarif.</p>`))
        + `<div class="toolbar"><button class="btn btn-primary" data-new-cohort>${icon('plus', 16)}Nouvelle cohorte</button>${newBtn}</div>`;
    } else if (vue === 'fins') {
      const col = (title, list) => section(title, list.length ? `<ul class="list">${list.map(k => { const c = C.contactById(s, k.contactId); const d = diffDays(ref, k.endDate); return `<li><div><a href="#" data-view-contact="${k.contactId}"><strong>${esc(C.contactName(c))}</strong></a><div class="small muted">${esc((C.offerById(s, k.offerId) || {}).name || '')} · fin le ${frDate(k.endDate)} (${d} j)</div></div><div class="list-right">${k.renewalHandled ? badge('Renouvellement traité', 'ok') : `<button class="btn btn-sm" data-renew="${k.id}">${icon('refresh', 14)}Proposer la suite</button>`}</div></li>`; }).join('')}</ul>` : '<p class="muted">Aucune fin d\'accompagnement.</p>');
      body = `<div class="grid-3">${col('Dans les 30 jours', e30)}${col('Entre 31 et 60 jours', e60.filter(k => !e30.includes(k)))}${col('Entre 61 et 90 jours', e90.filter(k => !e60.includes(k)))}</div><p class="hint">« Proposer la suite » crée une opportunité de renouvellement dans le CRM (colonne « Contact identifié », case « Intérêt » cochée, relance dans 3 jours) et apparaît dans vos relances.</p>`;
    } else if (vue === 'charge') {
      const months = []; const startKey = monthKey(ref);
      const maxH = cap.maxMonthlyHours;
      for (let i = 0; i < 12; i++) {
        const key = addMonthKey(startKey, i); const from = monthStart(key), to = monthEnd(key);
        const actv = all.filter(k => C.isActiveBetween(k, from, to));
        let h = 0; const groupsSeen = new Set();
        for (const k of actv) { const o = C.offerById(s, k.offerId); const hh = Number(k.hoursPerMonth ?? (o && o.hoursPerMonth)) || 0; if (act(k) === 'pepites') { const g = k.cohortId || k.groupName || 'Sans groupe'; if (groupsSeen.has(g)) continue; groupsSeen.add(g); } h += hh; }
        months.push({ key, hours: h, indiv: actv.filter(k => act(k) === 'individuel').length, free: cap.max === null ? null : cap.max - actv.filter(k => act(k) === 'individuel').length });
      }
      body = section('Charge de travail prévisionnelle (12 mois)', barChart({ money: false, labels: months.map(m => monthLabel(m.key, true)), series: [{ label: 'Heures prévues', color: COLORS.blue, values: months.map(m => m.hours) }, ...(maxH ? [{ label: 'Capacité maximale', color: COLORS.gold, type: 'line', dash: true, values: months.map(() => maxH) }] : [])] }) +
        `<table class="table compact"><thead><tr><th>Mois</th>${months.map(m => `<th class="num">${monthLabel(m.key, true)}</th>`).join('')}</tr></thead><tbody><tr><td>Clients individuels</td>${months.map(m => `<td class="num">${m.indiv}</td>`).join('')}</tr><tr><td>Places libres</td>${months.map(m => `<td class="num ${m.free !== null && m.free > 0 ? 'gold' : ''}">${m.free === null ? '–' : m.free}</td>`).join('')}</tr><tr><td>Heures</td>${months.map(m => `<td class="num ${maxH && m.hours > maxH * (s.settings.alerts.overloadPct || 90) / 100 ? 'late' : ''}">${nb(m.hours)}</td>`).join('')}</tr></tbody></table>
        <p class="hint">Heures calculées avec le champ « heures par mois » de chaque offre (Paramètres > Offres), ou du contrat s'il est renseigné. Une cohorte Pépites compte une seule fois. Capacité : Paramètres > Commercial.</p>`);
    }
    return kp + t + years + body;
  },
  bind(root, ctx) {
    const sd = root.querySelector('#show-done'); if (sd) sd.addEventListener('change', () => { const p = new URLSearchParams(location.hash.split('?')[1] || ''); if (sd.checked) p.set('termines', '1'); else p.delete('termines'); location.hash = '#/clients?' + p.toString(); });
    root.querySelectorAll('[data-sort]').forEach(b => b.addEventListener('click', () => { SORT = nextSort(SORT, b.dataset.sort, SORTS[b.dataset.sort].dir || 1); ctx.rerender(); }));
    root.querySelectorAll('[data-status-of]').forEach(sel => sel.addEventListener('change', async () => { await changeContractStatus(sel.dataset.statusOf, sel.value); ctx.rerender(); }));
    root.querySelectorAll('[data-session]').forEach(b => b.addEventListener('click', async () => {
      await ctx.store.update(st => { const k = st.contracts.find(x => x.id === b.dataset.session); k.sessionsDone = Math.min(k.sessionsPlanned || Infinity, (Number(k.sessionsDone) || 0) + 1); k.nextSession = null; });
      toast('Séance comptabilisée. Pensez à planifier la prochaine (Modifier le contrat).', 'success');
    }));
    root.querySelectorAll('[data-renew]').forEach(b => b.addEventListener('click', () => proposeRenewal(b.dataset.renew)));
    root.querySelectorAll('[data-cohort]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); editCohort(b.dataset.cohort); }));
    root.querySelectorAll('[data-new-cohort]').forEach(b => b.addEventListener('click', () => editCohort()));
  },
};
