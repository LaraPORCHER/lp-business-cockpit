// Clients et accompagnements : individuel, Les Pépites (collectif), autres prestations, fins de contrat, charge de travail.
import * as C from '../calc.js';
import { kpi, section, tabs, badge, progress, toast } from '../ui.js';
import { eur, esc, frDate, nb, addDays, diffDays, monthKey, addMonthKey, monthStart, monthEnd, monthLabel, uid, today } from '../util.js';
import { CONTRACT_STATUS, stageLabel } from '../schema.js';
import { barChart, COLORS } from '../charts.js';
import { icon } from '../icons.js';

const statusLabel = id => (CONTRACT_STATUS.find(x => x.id === id) || {}).label || id;
const statusTone = { en_cours: 'ok', a_venir: 'blue', termine: '', suspendu: 'warning', annule: 'danger' };

function paidInfo(k) { const n = (k.installments || []).length; const p = (k.installments || []).filter(i => i.paidAt).length; return `${p}/${n}`; }

function contractRows(s, list, ref, showGroup = false) {
  if (!list.length) return '<p class="muted">Aucun contrat dans cette catégorie.</p>';
  return `<div class="table-wrap"><table class="table"><thead><tr><th>Client et offre</th>${showGroup ? '<th>Groupe</th>' : ''}<th class="num">Montant HT</th><th>Début</th><th>Fin</th><th>Séances</th><th>Prochaine séance</th><th>Statut</th><th class="num">Payées</th><th></th></tr></thead><tbody>
  ${list.map(k => { const c = C.contactById(s, k.contactId); const st = C.contractStatus(k, ref); const o = C.offerById(s, k.offerId); const rem = k.sessionsPlanned ? Math.max(0, k.sessionsPlanned - (k.sessionsDone || 0)) : null; return `<tr>
    <td><a href="#" data-view-contact="${k.contactId}" class="nowrap"><strong>${esc(C.contactName(c))}</strong></a><div class="small muted">${esc([c && c.company, o && o.name].filter(Boolean).join(' · '))}</div></td>
    ${showGroup ? `<td>${esc(k.groupName || 'Sans groupe')}</td>` : ''}
    <td class="num">${eur(k.amountHT)}</td><td>${frDate(k.startDate)}</td><td>${frDate(k.endDate)}</td>
    <td>${k.sessionsPlanned ? `<div class="sess"><span>${k.sessionsDone || 0}/${k.sessionsPlanned}</span>${progress((k.sessionsDone || 0) / k.sessionsPlanned * 100, 'blue')}<small>${rem} restante${rem > 1 ? 's' : ''}</small></div>` : '<span class="muted">–</span>'}</td>
    <td>${k.nextSession ? `<span class="date ${k.nextSession < ref ? 'late' : ''}">${frDate(k.nextSession)}</span>` : '<span class="muted">–</span>'}</td>
    <td>${badge(statusLabel(st), statusTone[st])}</td><td class="num">${paidInfo(k)}</td>
    <td class="actions">${k.sessionsPlanned && rem > 0 ? `<button class="icon-btn" data-session="${k.id}" title="Séance réalisée (+1)">${icon('check', 15)}</button>` : ''}<button class="icon-btn" data-schedule="${k.id}" title="Échéancier">${icon('calendar', 15)}</button><button class="icon-btn" data-edit-contract="${k.id}" title="Modifier">${icon('edit', 15)}</button></td></tr>`; }).join('')}
  </tbody></table></div>`;
}

export default {
  render(ctx) {
    const { state: s, ref, params } = ctx; const vue = params.vue || 'individuel';
    const all = C.liveContracts(s).sort((a, b) => (a.endDate || '').localeCompare(b.endDate || ''));
    const showDone = params.termines === '1';
    const visible = all.filter(k => showDone || !['termine', 'annule'].includes(C.contractStatus(k, ref)));
    const kind = k => C.offerKind(s, k);
    const cap = C.capacity(s, ref);
    const e30 = C.endingWithin(s, 30, ref), e60 = C.endingWithin(s, 60, ref), e90 = C.endingWithin(s, 90, ref);
    const up = C.upcomingInstallments(s, 30, ref);
    const kp = `<div class="kpi-grid kpi-grid-5">
      ${kpi({ label: 'Clients actifs', value: nb(cap.activeClients), sub: `${cap.activeContracts} contrat${cap.activeContracts > 1 ? 's' : ''} en cours`, ic: 'users' })}
      ${kpi({ label: 'Places disponibles', value: cap.free === null ? '–' : nb(cap.free), sub: cap.max === null ? '<a href="#/parametres?vue=commercial">Définir ma capacité</a>' : `${cap.individual} / ${cap.max} en individuel`, ic: 'star', tone: cap.free > 0 ? 'gold' : '' })}
      ${kpi({ label: 'Charge de travail', value: cap.monthlyHours ? `${nb(cap.monthlyHours)} h/mois` : '–', sub: cap.loadPct === null ? 'heures par offre à paramétrer' : `${Math.round(cap.loadPct)} % de ma capacité`, ic: 'clock', tone: cap.loadPct >= (s.settings.alerts.overloadPct || 90) ? 'danger' : '' })}
      ${kpi({ label: 'Renouvellements potentiels', value: nb(e90.length), sub: `fins à 30 j : ${e30.length} · 60 j : ${e60.length}`, ic: 'refresh', link: '#/clients?vue=fins' })}
      ${kpi({ label: 'Paiements attendus sous 30\u00a0jours', value: eur(up.reduce((a, i) => a + C.installmentTTC(i), 0)), sub: `${up.length} échéance${up.length > 1 ? 's' : ''} TTC`, ic: 'euro', link: '#/finances?vue=echeances' })}
    </div>`;
    const t = tabs([
      { id: 'individuel', label: 'Accompagnements individuels', count: visible.filter(k => kind(k) === 'individuel').length },
      { id: 'pepites', label: 'Les Pépites (collectif)', count: visible.filter(k => kind(k) === 'collectif').length },
      { id: 'autres', label: 'Autres prestations', count: visible.filter(k => !['individuel', 'collectif'].includes(kind(k))).length },
      { id: 'fins', label: 'Fins et renouvellements', count: e90.length },
      { id: 'charge', label: 'Charge de travail' },
    ], vue, '#/clients?vue=');
    const toggle = `<label class="check small"><input type="checkbox" id="show-done" ${showDone ? 'checked' : ''}><span>Afficher les contrats terminés et annulés</span></label>`;
    let body = '';
    if (vue === 'individuel') body = section('Accompagnements individuels', contractRows(s, visible.filter(k => kind(k) === 'individuel'), ref), `<button class="btn btn-sm btn-primary" data-new="contrat">${icon('plus', 14)}Nouveau contrat</button>`) + toggle;
    else if (vue === 'autres') body = section('Formations, entreprises, écoles, ateliers', contractRows(s, visible.filter(k => !['individuel', 'collectif'].includes(kind(k))), ref), `<button class="btn btn-sm btn-primary" data-new="contrat">${icon('plus', 14)}Nouveau contrat</button>`) + toggle;
    else if (vue === 'pepites') {
      const groups = {};
      for (const k of visible.filter(k => kind(k) === 'collectif')) (groups[k.groupName || 'Sans groupe'] = groups[k.groupName || 'Sans groupe'] || []).push(k);
      const names = Object.keys(groups);
      body = names.length ? names.map(g => { const ks = groups[g]; const start = ks.map(k => k.startDate).sort()[0]; const end = ks.map(k => k.endDate).filter(Boolean).sort().pop(); const tot = ks.reduce((a, k) => a + Number(k.amountHT || 0), 0); return section(`${esc(g)} <span class="muted small">· ${ks.length} participant${ks.length > 1 ? 's' : ''} · ${eur(tot)} HT · du ${frDate(start)} au ${frDate(end)}</span>`, contractRows(s, ks, ref)); }).join('') + toggle
        : section('Les Pépites', `<p class="muted">Aucun participant. Créez un contrat avec une offre de type « Coaching collectif » et indiquez le nom du groupe : chaque participant a son propre contrat et son propre tarif.</p><button class="btn btn-primary" data-new="contrat">${icon('plus', 16)}Ajouter un participant</button>`);
    } else if (vue === 'fins') {
      const col = (title, list) => section(title, list.length ? `<ul class="list">${list.map(k => { const c = C.contactById(s, k.contactId); const d = diffDays(ref, k.endDate); return `<li><div><a href="#" data-view-contact="${k.contactId}"><strong>${esc(C.contactName(c))}</strong></a><div class="small muted">${esc((C.offerById(s, k.offerId) || {}).name || '')} · fin le ${frDate(k.endDate)} (${d} j)</div></div><div class="list-right">${k.renewalHandled ? badge('Renouvellement traité', 'ok') : `<button class="btn btn-sm" data-renew="${k.id}">${icon('refresh', 14)}Proposer la suite</button>`}</div></li>`; }).join('')}</ul>` : '<p class="muted">Aucune fin d\'accompagnement.</p>');
      body = `<div class="grid-3">${col('Dans les 30 jours', e30)}${col('Entre 31 et 60 jours', e60.filter(k => !e30.includes(k)))}${col('Entre 61 et 90 jours', e90.filter(k => !e60.includes(k)))}</div><p class="hint">« Proposer la suite » crée une opportunité de renouvellement dans le CRM (étape « Intérêt exprimé », relance dans 3 jours) et apparaît dans vos relances.</p>`;
    } else if (vue === 'charge') {
      const months = []; const startKey = monthKey(ref);
      const maxH = cap.maxMonthlyHours;
      for (let i = 0; i < 12; i++) {
        const key = addMonthKey(startKey, i); const from = monthStart(key), to = monthEnd(key);
        const act = all.filter(k => C.isActiveBetween(k, from, to));
        let h = 0; const groupsSeen = new Set();
        for (const k of act) { const o = C.offerById(s, k.offerId); const hh = Number(k.hoursPerMonth ?? (o && o.hoursPerMonth)) || 0; if (kind(k) === 'collectif') { const g = k.groupName || 'Sans groupe'; if (groupsSeen.has(g)) continue; groupsSeen.add(g); } h += hh; }
        months.push({ key, hours: h, indiv: act.filter(k => kind(k) === 'individuel').length, free: cap.max === null ? null : cap.max - act.filter(k => kind(k) === 'individuel').length });
      }
      body = section('Charge de travail prévisionnelle (12 mois)', barChart({ money: false, labels: months.map(m => monthLabel(m.key, true)), series: [{ label: 'Heures prévues', color: COLORS.blue, values: months.map(m => m.hours) }, ...(maxH ? [{ label: 'Capacité maximale', color: COLORS.gold, type: 'line', dash: true, values: months.map(() => maxH) }] : [])] }) +
        `<table class="table compact"><thead><tr><th>Mois</th>${months.map(m => `<th class="num">${monthLabel(m.key, true)}</th>`).join('')}</tr></thead><tbody><tr><td>Clients individuels</td>${months.map(m => `<td class="num">${m.indiv}</td>`).join('')}</tr><tr><td>Places libres</td>${months.map(m => `<td class="num ${m.free !== null && m.free > 0 ? 'gold' : ''}">${m.free === null ? '–' : m.free}</td>`).join('')}</tr><tr><td>Heures</td>${months.map(m => `<td class="num ${maxH && m.hours > maxH * (s.settings.alerts.overloadPct || 90) / 100 ? 'late' : ''}">${nb(m.hours)}</td>`).join('')}</tr></tbody></table>
        <p class="hint">Heures calculées avec le champ « heures par mois » de chaque offre (Paramètres > Offres), ou du contrat s'il est renseigné. Un groupe Pépites compte une seule fois. Capacité : Paramètres > Commercial.</p>`);
    }
    return kp + t + body;
  },
  bind(root, ctx) {
    const sd = root.querySelector('#show-done'); if (sd) sd.addEventListener('change', () => { const p = new URLSearchParams(location.hash.split('?')[1] || ''); if (sd.checked) p.set('termines', '1'); else p.delete('termines'); location.hash = '#/clients?' + p.toString(); });
    root.querySelectorAll('[data-session]').forEach(b => b.addEventListener('click', async () => {
      await ctx.store.update(st => { const k = st.contracts.find(x => x.id === b.dataset.session); k.sessionsDone = Math.min(k.sessionsPlanned || Infinity, (Number(k.sessionsDone) || 0) + 1); k.nextSession = null; });
      toast('Séance comptabilisée. Pensez à planifier la prochaine (Modifier le contrat).', 'success');
    }));
    root.querySelectorAll('[data-renew]').forEach(b => b.addEventListener('click', async () => {
      await ctx.store.update(st => {
        const k = st.contracts.find(x => x.id === b.dataset.renew); k.renewalHandled = true;
        const c = st.contacts.find(x => x.id === k.contactId);
        if (c) { const prev = c.stage; c.stage = 'interet'; c.nextAction = 'Proposer la suite de l\'accompagnement'; c.nextActionDate = addDays(today(), 3); c.history = c.history || []; c.history.push({ id: uid('h'), date: today(), type: 'Étape', text: `${stageLabel(prev)} → Intérêt exprimé (renouvellement)` }); }
      });
      toast('Opportunité de renouvellement créée dans le CRM.', 'success');
    }));
  },
};
