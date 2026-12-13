// Pilotage commercial : calculateur inversé, objectifs d'acquisition hebdomadaires, entonnoir, sources, relances.
import { sourceTag } from '../pictos.js';
import * as C from '../calc.js';
import { section, kpi, tabs, progress } from '../ui.js';
import { eur, pct, esc, nb, num, addDays, weekStart, frDate, periodBounds, round2 } from '../util.js';
import { funnelBars, barChart, COLORS } from '../charts.js';
import { icon } from '../icons.js';
import { toast } from '../ui.js';
import { followupList, counterWidget, bindCounters } from './dashboard.js';
import { recoCards, bindReco, activeRecos } from './reco.js';

function calcResults(r) {
  if (!r.ok) return `<div class="empty">${icon('info', 20)}<p>Pour calculer, renseignez : <strong>${esc(r.missing.join(', '))}</strong>.</p></div>`;
  const step = (label, total, week, tone = '') => `<div class="calc-step ${tone}"><span>${label}</span><b>${nb(total)}</b><small>soit ${nb(week)} / semaine</small></div>`;
  return `<div class="calc-remaining">Reste à sécuriser : <b>${eur(r.remaining)} HT</b> sur ${r.weeks} semaine${r.weeks > 1 ? 's' : ''}</div>
  <div class="calc-chain">
    ${step('Nouveaux contacts à générer', r.leads, r.perWeek.leads)}
    ${step('Rendez-vous à obtenir', r.meetingsBooked, r.perWeek.meetingsBooked)}
    ${step('Rendez-vous à réaliser', r.meetingsHeld, r.perWeek.meetingsHeld)}
    ${step('Propositions à envoyer', r.proposals, r.perWeek.proposals)}
    ${step('Clients à signer', r.clients, r.perWeek.clients, 'gold')}
  </div>`;
}

export default {
  render(ctx) {
    const { state: s, ref } = ctx; const vue = ctx.params.vue || 'calcul';
    const t = tabs([{ id: 'calcul', label: 'Calculateur et objectifs' }, { id: 'acquisition', label: 'Acquisition et sources' }, { id: 'relances', label: 'Relances prioritaires' }], vue, '#/pilotage?vue=');
    if (vue === 'acquisition') return t + this.acquisition(ctx);
    if (vue === 'relances') return t + this.relances(ctx);
    const inp = C.calcInputs(s, ref); const obs = C.observedRates(s, ref); const pl = C.pipeline(s);
    const f = (name, label, value, suffix, observed, hint = '') => `<label class="field"><span>${label}</span><div class="input-suffix"><input type="text" inputmode="decimal" data-calc="${name}" value="${value === null || value === undefined ? '' : String(value).replace('.', ',')}"><span>${suffix}</span></div><small>${observed !== undefined ? (observed === null ? 'Observé : pas assez de données' : `Observé sur 12 mois : ${String(observed).replace('.', ',')}${suffix === '%' ? ' %' : ' €'}`) : hint}</small></label>`;
    const r = C.reverseCalc(inp);
    const wk = weekStart(ref); const fw = C.funnel(s, wk, addDays(wk, 6));
    const o = s.settings.objectives;
    const target = (setv, calcv) => setv ? Number(setv) : (r.ok ? Math.ceil(calcv) : null);
    const tg = { contacts: target(o.weeklyLeads, r.perWeek && r.perWeek.leads), meetings: target(o.weeklyMeetings, r.perWeek && r.perWeek.meetingsBooked), outreach: o.weeklyOutreach ? Number(o.weeklyOutreach) : null };
    const line = (label, val, tgt, note = '') => `<div class="wk-line"><div class="wk-top"><span>${label}</span><b>${val}${tgt ? ` / ${tgt}` : ''}</b></div>${tgt ? progress(val / tgt * 100, val >= tgt ? 'ok' : 'gold') : '<div class="small muted">Objectif à définir</div>'}${note ? `<small class="muted">${note}</small>` : ''}</div>`;
    const weekly = section(`${icon('target', 18)} Objectifs d'acquisition de la semaine`, `<p class="muted small">Semaine du ${frDate(wk)}. Objectifs issus des Paramètres, ou à défaut du calculateur ci-contre.</p>
      ${line('Nouveaux contacts', fw.newContacts, tg.contacts, `dont ${fw.inbound} lead${fw.inbound > 1 ? 's' : ''} entrant${fw.inbound > 1 ? 's' : ''}${o.weeklyLeads ? '' : ''}`)}
      ${line('Rendez-vous découverte obtenus', fw.meetingsBooked, tg.meetings)}
      ${line('Prises de contact', fw.outreach, tg.outreach)}
      ${line('Propositions envoyées', fw.proposals, r.ok ? Math.ceil(r.perWeek.proposals) : null)}
      <div class="divider"></div>${counterWidget(s, ref)}`);
    const calc = section(`${icon('calculator', 18)} Calculateur inversé`, `<p class="muted small">Modifiez librement les hypothèses : le calcul se met à jour instantanément. Rien n'est enregistré tant que vous ne cliquez pas sur « Enregistrer comme cibles ».</p>
      <div class="form-grid calc-form">
        ${f('objective', `Objectif annuel ${s.settings.year} HT`, inp.objective, '€', undefined, 'Paramètres > Objectifs')}
        ${f('secured', 'CA déjà sécurisé', Math.round(inp.secured), '€', undefined, 'Calculé : échéances de l\'année des contrats signés')}
        ${f('basket', 'Panier moyen HT', inp.basket, '€', obs.basket)}
        ${f('weeks', 'Semaines restantes', inp.weeks, 'sem.', undefined, 'Jusqu\'au 31 décembre')}
        ${f('leadToMeeting', 'Contacts → RDV obtenus', inp.leadToMeeting, '%', obs.leadToMeeting)}
        ${f('meetingHeld', 'RDV obtenus → réalisés', inp.meetingHeld, '%', obs.meetingHeld)}
        ${f('meetingToProposal', 'RDV réalisés → propositions', inp.meetingToProposal, '%', obs.meetingToProposal)}
        ${f('proposalToSign', 'Propositions → signatures', inp.proposalToSign, '%', obs.proposalToSign)}
        <label class="check full"><input type="checkbox" data-calc="usePipeline"><span>Déduire le pipeline pondéré actuel (${eur(pl.weighted)}) du CA restant</span></label>
      </div>
      <div id="calc-out">${calcResults(r)}</div>
      <p class="hint">Le panier moyen correspond au montant total d'un contrat. Un contrat signé en fin d'année ne sera facturé qu'en partie sur l'année : prévoyez une marge.</p>
      <div class="row-end"><button class="btn" data-calc-save>${icon('save', 16)}Enregistrer comme cibles</button></div>`);
    return t + `<div class="grid-1-2">${weekly}${calc}</div>`;
  },

  acquisition(ctx) {
    const { state: s, ref } = ctx; const per = ctx.params.periode || 'annee12';
    const b = per === 'annee12' ? { from: addDays(ref, -365), to: ref, label: '12 derniers mois' } : periodBounds(per, ref);
    const f = C.funnel(s, b.from, b.to);
    const per2 = `<div class="seg">${[['week', 'Semaine'], ['month', 'Mois'], ['quarter', 'Trimestre'], ['year', 'Année civile'], ['annee12', '12 mois']].map(([k, l]) => `<a href="#/pilotage?vue=acquisition&periode=${k}" class="${k === per ? 'active' : ''}">${l}</a>`).join('')}</div>`;
    const kp = `<div class="kpi-grid kpi-grid-6">
      ${kpi({ label: 'Nouveaux contacts', value: nb(f.newContacts), sub: `dont ${f.inbound} leads entrants` })}
      ${kpi({ label: 'Prises de contact', value: nb(f.outreach), sub: `${f.replies} réponses · ${pct(f.rates.replyRate)}` })}
      ${kpi({ label: 'Signatures', value: nb(f.signed), sub: `${eur(f.signedHT)} HT signés` })}
      ${kpi({ label: 'Panier moyen', value: eur(f.basket), sub: 'contrats signés sur la période' })}
      ${kpi({ label: 'Cycle de vente moyen', value: f.avgCycleDays === null ? '–' : `${f.avgCycleDays} j`, sub: 'du 1er contact à la signature' })}
      ${kpi({ label: 'Conversion globale', value: pct(f.rates.global), sub: 'contacts → signatures' })}
    </div>`;
    const fun = section('Entonnoir de conversion', funnelBars([
      { label: 'Nouveaux contacts', value: f.newContacts },
      { label: 'RDV obtenus', value: f.meetingsBooked, rate: f.rates.leadToMeeting },
      { label: 'RDV réalisés', value: f.meetingsHeld, rate: f.rates.meetingHeld },
      { label: 'Propositions', value: f.proposals, rate: f.rates.meetingToProposal },
      { label: 'Signatures', value: f.signed, rate: f.rates.proposalToSign },
    ]) + '<p class="hint">Le pourcentage indique le taux de passage depuis l\'étape précédente. Les étapes sont datées automatiquement quand un contact avance dans le pipeline.</p>', `<span class="muted small">${esc(b.label)}</span>`);
    const src = C.sourceStats(s, b.from, b.to);
    const tbl = section('Performance par source d\'acquisition', src.length ? `<table class="table"><thead><tr><th>Source</th><th class="num">Contacts</th><th class="num">Leads entrants</th><th class="num">RDV obtenus</th><th class="num">Signatures</th><th class="num">Conversion</th><th class="num">CA signé HT</th></tr></thead><tbody>${src.map(x => `<tr><td>${sourceTag(x.source)}</td><td class="num">${x.contacts}</td><td class="num">${x.inbound}</td><td class="num">${x.meetings}</td><td class="num">${x.signed}</td><td class="num">${pct(x.conversion)}</td><td class="num"><b>${eur(x.signedHT)}</b></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Aucun contact sur la période.</p>');
    // 8 dernières semaines
    const weeks = []; let w = weekStart(addDays(ref, -49));
    for (let i = 0; i < 8; i++) { const fw = C.funnel(s, w, addDays(w, 6)); weeks.push({ w, ...fw }); w = addDays(w, 7); }
    const trend = section('Activité des 8 dernières semaines', barChart({ money: false, labels: weeks.map(x => x.w.slice(8, 10) + '/' + x.w.slice(5, 7)), highlight: 7, series: [{ label: 'Nouveaux contacts', color: COLORS.blue, values: weeks.map(x => x.newContacts) }, { label: 'RDV obtenus', color: COLORS.gold, values: weeks.map(x => x.meetingsBooked) }, { label: 'Objectif contacts', color: COLORS.goldLight, type: 'line', dash: true, values: weeks.map(() => Number(s.settings.objectives.weeklyLeads) || null) }] }));
    return `<div class="toolbar">${per2}</div>${kp}<div class="grid-2">${fun}${trend}</div>${tbl}`;
  },

  relances(ctx) {
    const { state: s, ref } = ctx; const fu = C.followups(s, ref);
    const recos = activeRecos(s, ref);
    const blk = (title, list, emptyTxt) => section(title, list.length ? followupList(s, list, ref, 50) : `<p class="muted">${emptyTxt}</p>`);
    const noNext = fu.noNext.length ? `<ul class="list">${fu.noNext.map(c => `<li><div><a href="#" data-view-contact="${c.id}"><strong>${esc(C.contactName(c))}</strong></a><div class="small muted">${esc(C.stageLabel(c.stage))}</div></div><div class="list-right"><button class="btn btn-sm" data-edit-contact="${c.id}">Définir l'action</button></div></li>`).join('')}</ul>` : '<p class="muted">Toutes les opportunités ont une prochaine action.</p>';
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
    const out = root.querySelector('#calc-out'); if (!out) return;
    const read = () => {
      const v = {}; root.querySelectorAll('[data-calc]').forEach(i => { v[i.dataset.calc] = i.type === 'checkbox' ? i.checked : num(i.value); });
      return v;
    };
    const update = () => { const v = read(); const pl = C.pipeline(ctx.state); out.innerHTML = calcResults(C.reverseCalc({ ...v, pipelineCredit: v.usePipeline ? pl.weighted : 0 })); };
    root.querySelectorAll('[data-calc]').forEach(i => i.addEventListener('input', update));
    root.querySelectorAll('[data-calc]').forEach(i => i.addEventListener('change', update));
    root.querySelector('[data-calc-save]').addEventListener('click', async () => {
      const v = read();
      for (const k of ['leadToMeeting', 'meetingHeld', 'meetingToProposal', 'proposalToSign']) if (v[k] !== null && (v[k] < 0 || v[k] > 100)) return toast('Les taux doivent être compris entre 0 et 100 %.', 'error');
      await ctx.store.update(st => {
        if (v.objective !== null) st.settings.objectives.annualCA = v.objective;
        Object.assign(st.settings.conversion, { averageBasket: v.basket, leadToMeeting: v.leadToMeeting, meetingHeld: v.meetingHeld, meetingToProposal: v.meetingToProposal, proposalToSign: v.proposalToSign });
      });
      toast('Hypothèses enregistrées comme cibles.', 'success');
    });
  },
};
