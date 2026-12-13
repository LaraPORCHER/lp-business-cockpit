import * as C from '../calc.js';
import { kpi, progress, section, empty, badge } from '../ui.js';
import { eur, pct, esc, frDate, monthLabel, addDays, weekStart, nb, diffDays, monthKey } from '../util.js';
import { barChart, donut, COLORS } from '../charts.js';
import { icon } from '../icons.js';
import { stageLabel } from '../schema.js';
import { recoCards, bindReco, activeRecos } from './reco.js';

export function counterWidget(state, ref) {
  const a = (state.activity || {})[ref] || {};
  const wk = weekStart(ref); const f = C.funnel(state, wk, addDays(wk, 6));
  const tgt = state.settings.objectives.weeklyOutreach;
  const row = (k, label) => `<div class="counter"><span>${label}</span><div class="counter-ctl"><button class="icon-btn" data-count="${k}|-1" aria-label="Retirer">${icon('minus', 16)}</button><b>${Number(a[k]) || 0}</b><button class="icon-btn icon-btn-primary" data-count="${k}|1" aria-label="Ajouter">${icon('plus', 16)}</button></div></div>`;
  return `<div class="counters">${row('outreach', 'Prises de contact aujourd\'hui')}${row('replies', 'Réponses reçues aujourd\'hui')}</div><p class="muted small">Cette semaine : ${f.outreach} prise${f.outreach > 1 ? 's' : ''} de contact${tgt ? ` sur ${tgt} visées` : ''}, ${f.replies} réponse${f.replies > 1 ? 's' : ''}.</p>`;
}
export function bindCounters(root, ctx) {
  root.querySelectorAll('[data-count]').forEach(b => b.addEventListener('click', async () => {
    const [k, d] = b.dataset.count.split('|');
    await ctx.store.update(st => { const day = st.activity[ctx.ref] || (st.activity[ctx.ref] = { outreach: 0, replies: 0 }); day[k] = Math.max(0, (Number(day[k]) || 0) + Number(d)); });
  }));
}

export function followupList(state, list, ref, max = 8) {
  if (!list.length) return '';
  return `<ul class="list">${list.slice(0, max).map(c => `<li><div><a href="#" data-view-contact="${c.id}"><strong>${esc(C.contactName(c))}</strong></a>${c.company ? `<span class="muted"> · ${esc(c.company)}</span>` : ''}<div class="small muted">${esc(c.nextAction || 'Prochaine action à définir')} · ${esc(stageLabel(c.stage))}</div></div><div class="list-right"><span class="date ${c.nextActionDate < ref ? 'late' : 'today'}">${frDate(c.nextActionDate)}</span><button class="btn btn-sm" data-log="${c.id}">${icon('check', 14)}Fait</button></div></li>`).join('')}</ul>${list.length > max ? `<a class="more-link" href="#/crm?filtre=retard">Voir les ${list.length} relances</a>` : ''}`;
}

export default {
  render(ctx) {
    const { state: s, ref } = ctx;
    const yp = C.yearProgress(s, ref);
    const cap = C.capacity(s, ref);
    const pl = C.pipeline(s);
    const tre = C.treasury(s, ref);
    const fu = C.followups(s, ref);
    const rc = C.reverseCalc(C.calcInputs(s, ref));
    const m0 = ref.slice(0, 7) + '-01';
    const fm = C.funnel(s, m0, ref);
    const fw = C.funnel(s, weekStart(ref), ref);
    const f12 = C.funnel(s, addDays(ref, -365), ref);
    const alerts = C.alerts(s, ref, ctx.backup);
    const recos = activeRecos(s, ref);
    const hasData = s.contacts.some(c => !c.deletedAt) || s.contracts.some(c => !c.deletedAt);
    const y = yp.year;

    const hero = `<section class="card hero">
      <div class="hero-main">
        <div class="eyebrow">Objectif ${y}</div>
        <div class="hero-figure">${yp.objective ? eur(yp.objective) : '<a href="#/parametres?vue=objectifs">Définir mon objectif</a>'}<span>HT</span></div>
        ${yp.objective ? `<div class="hero-progress">${progress(yp.pct)}<span class="time-marker" style="left:${Math.min(100, yp.elapsedPct)}%" data-tip="Part de l'année écoulée : ${Math.round(yp.elapsedPct)} %"></span></div>
        <div class="hero-legend"><span><b>${pct(yp.pct)}</b> sécurisé</span><span>${Math.round(yp.elapsedPct)} % de l'année écoulée</span></div>` : ''}
      </div>
      <div class="hero-stats">
        <div data-tip="Montant HT des échéances ${y} des contrats signés (y compris contrats 2026 qui se poursuivent)."><span>CA sécurisé ${y}</span><b>${eur(yp.secured)}</b></div>
        <div><span>Restant à sécuriser</span><b class="gold">${yp.remaining === null ? '–' : eur(yp.remaining)}</b></div>
        <div data-tip="CA sécurisé + pipeline pondéré (montant x probabilité). Estimation."><span>Prévision fin d'année</span><b>${eur(yp.forecast)}</b></div>
        <div data-tip="Selon le calculateur inversé (Pilotage commercial)."><span>Clients restant à signer</span><b>${rc.ok ? nb(rc.clients) : '–'}</b></div>
      </div>
    </section>`;

    const kpis = `<div class="kpi-grid">
      ${kpi({ label: `CA signé ${y}`, value: eur(yp.signedHT), sub: 'contrats signés dans l\'année, HT', ic: 'briefcase' })}
      ${kpi({ label: `CA facturé ${y}`, value: eur(yp.invoicedHT), sub: 'échéances facturées, HT', ic: 'file' })}
      ${kpi({ label: `CA encaissé ${y}`, value: eur(yp.collectedHT), sub: `${eur(yp.collectedTTC)} TTC reçus`, ic: 'euro' })}
      ${kpi({ label: 'Trésorerie disponible', value: tre === null ? '<a href="#/parametres?vue=finances">À initialiser</a>' : eur(tre), sub: 'solde estimé à ce jour', ic: 'wallet', tone: tre !== null && tre < 0 ? 'danger' : '', link: '#/finances' })}
      ${kpi({ label: 'Clients actifs', value: nb(cap.activeClients), sub: `${cap.individual} en individuel · ${cap.groups} groupe${cap.groups > 1 ? 's' : ''} Pépites`, ic: 'users', link: '#/clients' })}
      ${kpi({ label: 'Places disponibles', value: cap.free === null ? '–' : nb(cap.free), sub: cap.max === null ? 'capacité à paramétrer' : `sur ${cap.max} en individuel`, ic: 'star', tone: cap.free > 0 ? 'gold' : '', link: '#/clients' })}
      ${kpi({ label: 'Leads entrants', value: nb(fw.inbound), sub: `cette semaine${s.settings.objectives.weeklyLeads ? ` · objectif ${s.settings.objectives.weeklyLeads}` : ''} · ${fm.inbound} ce mois`, ic: 'zap', link: '#/pilotage' })}
      ${kpi({ label: 'RDV découverte', value: nb(fm.meetingsBooked), sub: `obtenus ce mois · ${fm.meetingsHeld} réalisés`, ic: 'calendar', link: '#/pilotage' })}
      ${kpi({ label: 'Taux de conversion', value: pct(f12.rates.proposalToSign), sub: 'propositions signées, 12 mois', ic: 'trending', tip: 'Propositions transmises qui ont abouti à une signature sur les 12 derniers mois.' })}
      ${kpi({ label: 'Pipeline commercial', value: eur(pl.total), sub: `pondéré : ${eur(pl.weighted)} · ${pl.openCount} opportunité${pl.openCount > 1 ? 's' : ''}`, ic: 'target', link: '#/crm' })}
    </div>`;

    const alertBox = alerts.length ? `<section class="alerts">${alerts.map(a => `<a class="alert alert-${a.level}" href="${a.link}">${icon('alert', 16)}<span>${esc(a.text)}</span>${icon('arrow-right', 14)}</a>`).join('')}</section>` : '';

    const relances = fu.late.concat(fu.dueToday);
    const day = section(`${icon('clock', 18)} Ma routine du jour`, `${relances.length ? followupList(s, relances, ref, 6) : `<p class="muted">Aucune relance prévue aujourd'hui ni en retard.</p>`}<div class="divider"></div>${counterWidget(s, ref)}<button class="btn btn-block" data-new="contact">${icon('user-plus', 16)}Ajouter un contact ou un lead</button>`);

    // Prochaines échéances importantes (30 jours)
    const items = [];
    for (const k of C.endingWithin(s, 30, ref)) items.push({ d: k.endDate, t: `Fin d'accompagnement : ${C.contactName(C.contactById(s, k.contactId))}`, ic: 'flag' });
    for (const i of C.upcomingInstallments(s, 30, ref)) items.push({ d: i.dueDate, t: `Paiement attendu : ${C.contactName(C.contactById(s, i.contract.contactId))} · ${eur(C.installmentTTC(i))} TTC`, ic: 'euro' });
    for (const i of C.latePayments(s, ref)) items.push({ d: i.dueDate, t: `Paiement en retard : ${C.contactName(C.contactById(s, i.contract.contactId))} · ${eur(C.installmentTTC(i))} TTC`, ic: 'alert', late: true });
    for (const c of C.live(s.contacts)) if (c.stage === 'rdv_planifie' && c.nextActionDate && c.nextActionDate >= ref && c.nextActionDate <= addDays(ref, 14)) items.push({ d: c.nextActionDate, t: `RDV découverte : ${C.contactName(c)}`, ic: 'calendar' });
    for (const k of C.liveContracts(s)) if (k.nextSession && k.nextSession >= ref && k.nextSession <= addDays(ref, 7)) items.push({ d: k.nextSession, t: `Séance : ${C.contactName(C.contactById(s, k.contactId))}`, ic: 'users' });
    for (const m of C.live(s.movements)) if (m.status === 'prevu' && m.date >= ref && m.date <= addDays(ref, 30)) items.push({ d: m.date, t: `${m.label || 'Mouvement prévu'} · ${eur(m.amount)}`, ic: 'wallet' });
    items.sort((a, b) => a.d.localeCompare(b.d));
    const deadlines = section(`${icon('calendar', 18)} Prochaines échéances`, items.length ? `<ul class="list">${items.slice(0, 9).map(x => `<li><div class="li-ic">${icon(x.ic, 16)}</div><div>${esc(x.t)}</div><div class="list-right"><span class="date ${x.late ? 'late' : ''}">${frDate(x.d)}</span></div></li>`).join('')}</ul>` : '<p class="muted">Rien dans les 30 prochains jours.</p>');

    const series = C.monthlySeries(s, y);
    const curIdx = Number(ref.slice(5, 7)) - 1;
    const ch1 = section('Chiffre d\'affaires mensuel et objectif', barChart({ labels: series.map(x => monthLabel(x.key, true).split(' ')[0]), highlight: ref.slice(0, 4) === String(y) ? curIdx : null, series: [{ label: 'CA sécurisé (échéances HT)', color: COLORS.blue, values: series.map(x => x.secured) }, { label: 'Encaissé HT', color: COLORS.goldLight, values: series.map(x => x.collectedHT) }, { label: 'Objectif', color: COLORS.gold, type: 'line', dash: true, values: series.map(x => x.objective) }] }), `<span class="muted small">${y}</span>`);
    const byOffer = C.revenueByOffer(s, y);
    const ch2 = section('Répartition par offre', donut({ items: byOffer, centerLabel: `HT ${y}` }));
    const src = C.sourceStats(s, addDays(ref, -365), ref).filter(x => x.contacts || x.signedHT);
    const ch3 = section('Sources d\'acquisition (12 mois)', donut({ items: src.map(x => ({ label: x.source, value: x.contacts })), money: false, centerLabel: 'contacts' }));
    const ev = C.clientsEvolution(s, ref);
    const ch4 = section('Évolution du nombre de clients', barChart({ money: false, labels: ev.map(x => monthLabel(x.key, true)), highlight: 6, series: [{ label: 'Clients actifs', color: COLORS.blue, values: ev.map(x => x.total) }, { label: 'dont individuels', color: COLORS.goldLight, values: ev.map(x => x.individual) }] }), '<span class="muted small">6 mois passés et 6 mois à venir</span>');

    return `${!hasData ? `<div class="card intro">${icon('info', 20)}<div><strong>Votre cockpit est prêt.</strong> Commencez par vos <a href="#/parametres?vue=objectifs">objectifs et offres</a>, puis saisissez ou <a href="#/parametres?vue=import">importez vos clients et contrats 2026</a>.</div></div>` : ''}
      ${alertBox}
      <div class="grid-hero">${hero}${section(`${icon('lightbulb', 18)} Mes 3 priorités commerciales de la semaine`, recoCards(s, recos.slice(0, 3), ref, true), '<a class="small" href="#/plan">Plan d\'action</a>')}</div>
      ${kpis}
      <div class="grid-2">${day}${deadlines}</div>
      <div class="grid-2-1">${ch1}${ch2}</div>
      <div class="grid-2-1">${ch4}${ch3}</div>`;
  },
  bind(root, ctx) { bindCounters(root, ctx); bindReco(root, ctx); },
};
