// Plan d'action hebdomadaire : 3 priorités stratégiques, actions par catégorie, relances et RDV issus du CRM.
import * as C from '../calc.js';
import { section, badge, toast } from '../ui.js';
import { esc, frDate, weekStart, addDays, today } from '../util.js';
import { ACTION_CATEGORIES } from '../schema.js';
import { icon } from '../icons.js';
import { actionChip } from '../pictos.js';
import { recoCards, bindReco, activeRecos } from './reco.js';

const prioLabel = { 3: 'Haute', 2: 'Moyenne', 1: 'Basse' };

function actionItem(a, ref) {
  const sc = C.actionScore(a, ref);
  return `<li class="act ${a.status === 'fait' ? 'done' : ''}"><button class="chk ${a.status === 'fait' ? 'on' : ''}" data-action-done="${a.id}" aria-label="${a.status === 'fait' ? 'Marquer à faire' : 'Marquer fait'}">${a.status === 'fait' ? icon('check', 14) : ''}</button>
    <div class="act-body"><a href="#" data-edit-action="${a.id}">${esc(a.title)}</a><div class="small muted">${a.dueDate ? `<span class="date ${a.status !== 'fait' && a.dueDate < ref ? 'late' : ''}">${frDate(a.dueDate)}</span>` : ''}${a.estMinutes ? ` · ${a.estMinutes} min` : ''}${a.objective ? ` · ${esc(a.objective)}` : ''}</div></div>
    <span class="prio prio-${a.priority || 2}" data-tip="Score ${sc.score} = urgence ${sc.urgency} x 2 + impact ${sc.impact} x 2 + priorité ${sc.prio}${sc.commercial ? ' + 1 (action commerciale)' : ''}">${prioLabel[a.priority || 2]}</span></li>`;
}

export default {
  render(ctx) {
    const { state: s, ref, params } = ctx;
    const wk = weekStart(params.semaine || ref); const wkEnd = addDays(wk, 6);
    const isCurrent = wk === weekStart(ref);
    const w = s.weekly[wk] || { priorities: ['', '', ''], dismissed: [] };
    const ag = C.weekAgenda(s, wk);
    const acts = C.live(s.actions).filter(a => (a.dueDate && a.dueDate >= wk && a.dueDate <= wkEnd) || (a.status !== 'fait' && a.dueDate && a.dueDate < wk && isCurrent) || (!a.dueDate && a.status !== 'fait'))
      .sort((a, b) => (a.status === 'fait') - (b.status === 'fait') || C.actionScore(b, ref).score - C.actionScore(a, ref).score);
    const byCat = id => acts.filter(a => a.category === id);
    const nav = `<div class="toolbar"><div class="period-nav"><a class="icon-btn" href="#/plan?semaine=${addDays(wk, -7)}" aria-label="Semaine précédente">${icon('chevron-left', 18)}</a><strong>Semaine du ${frDate(wk)} au ${frDate(wkEnd)}</strong><a class="icon-btn" href="#/plan?semaine=${addDays(wk, 7)}" aria-label="Semaine suivante">${icon('chevron-right', 18)}</a>${!isCurrent ? '<a class="btn btn-sm btn-ghost" href="#/plan">Cette semaine</a>' : ''}</div><button class="btn btn-primary" data-new="action">${icon('plus', 16)}Nouvelle action</button></div>`;
    const prios = section(`${icon('flag', 18)} Mes 3 priorités stratégiques`, `<div class="prios">${[0, 1, 2].map(i => `<label class="prio-in"><span>${i + 1}</span><input type="text" data-prio="${i}" value="${esc(w.priorities[i] || '')}" placeholder="Priorité ${i + 1} de la semaine"></label>`).join('')}</div>
      <div class="row-end"><button class="btn btn-sm btn-ghost" data-fill-prios>${icon('lightbulb', 14)}Proposer à partir des recommandations</button><button class="btn btn-sm" data-save-prios>${icon('save', 14)}Enregistrer</button></div>`);
    const recos = activeRecos(s, ref);
    const dismissed = (w.dismissed || []).length;
    const recoBox = isCurrent ? section(`${icon('lightbulb', 18)} Recommandations automatiques`, recoCards(s, recos.slice(0, 5), ref) + (dismissed ? `<button class="btn btn-sm btn-ghost" data-restore-recos>Rétablir les ${dismissed} recommandation(s) écartée(s)</button>` : '') + '<p class="hint">Calculées selon des règles transparentes : urgence, impact commercial, échéances et objectifs non atteints. Cliquez sur « Pourquoi » pour voir la règle appliquée.</p>') : '';
    const ul = (list, emptyTxt) => list.length ? `<ul class="acts">${list.map(a => actionItem(a, ref)).join('')}</ul>` : `<p class="muted small">${emptyTxt}</p>`;
    const relances = `${ag.followups.length ? `<ul class="list">${ag.followups.map(c => `<li><div><a href="#" data-view-contact="${c.id}">${esc(C.contactName(c))}</a><div class="small muted">${esc(c.nextAction || 'Relance')}</div></div><div class="list-right"><span class="date ${c.nextActionDate < today() ? 'late' : ''}">${frDate(c.nextActionDate)}</span><button class="btn btn-sm" data-log="${c.id}">Fait</button></div></li>`).join('')}</ul>` : ''}${ul(byCat('relance'), ag.followups.length ? '' : 'Aucune relance cette semaine.')}`;
    const rdv = `${ag.meetings.length ? `<ul class="list">${ag.meetings.map(m => `<li><div>${m.contactId ? `<a href="#" data-view-contact="${m.contactId}">${esc(m.label)}</a>` : esc(m.label)}</div><div class="list-right"><span class="date">${frDate(m.date)}</span></div></li>`).join('')}</ul>` : ''}${ul(byCat('rdv'), ag.meetings.length ? '' : 'Aucun rendez-vous cette semaine.')}`;
    const cols = `<div class="grid-3">
      ${section(`${actionChip('acquisition')} Acquisition`, ul(byCat('acquisition'), 'Aucune action d\'acquisition planifiée.'))}
      ${section(`${actionChip('relance')} Relances <span class="muted small">(CRM + actions)</span>`, relances)}
      ${section(`${actionChip('rdv')} Rendez-vous et séances`, rdv)}
      ${section(`${actionChip('strategie')} Stratégie`, ul(byCat('strategie'), 'Aucune action.'))}
      ${section(`${actionChip('structuration')} Structuration`, ul(byCat('structuration'), 'Aucune action.'))}
      ${section(`${actionChip('admin')} Administratif`, ul(byCat('admin'), 'Aucune tâche administrative.'))}
    </div>`;
    const totalMin = acts.filter(a => a.status !== 'fait').reduce((x, a) => x + (Number(a.estMinutes) || 0), 0);
    return nav + `<div class="grid-2">${prios}${recoBox || section('Bilan', `<p>${acts.filter(a => a.status === 'fait').length} action(s) réalisée(s) sur ${acts.length}.</p>`)}</div>` + (totalMin ? `<p class="small muted">Temps estimé restant cette semaine : ${Math.floor(totalMin / 60)} h ${String(totalMin % 60).padStart(2, '0')}.</p>` : '') + cols;
  },
  bind(root, ctx) {
    bindReco(root, ctx);
    const wk = weekStart(ctx.params.semaine || ctx.ref);
    const save = async (vals) => { await ctx.store.update(st => { const w = st.weekly[wk] || (st.weekly[wk] = { priorities: ['', '', ''], dismissed: [] }); w.priorities = vals; }); };
    const sp = root.querySelector('[data-save-prios]');
    if (sp) sp.addEventListener('click', async () => { await save([...root.querySelectorAll('[data-prio]')].map(i => i.value.trim())); toast('Priorités enregistrées.', 'success'); });
    const fp = root.querySelector('[data-fill-prios]');
    if (fp) fp.addEventListener('click', () => {
      const r = activeRecos(ctx.state, ctx.ref).slice(0, 3);
      if (!r.length) return toast('Aucune recommandation disponible pour l\'instant.', 'info');
      root.querySelectorAll('[data-prio]').forEach((i, n) => { if (r[n] && !i.value.trim()) i.value = r[n].title; });
      toast('Priorités proposées : ajustez-les puis cliquez sur Enregistrer.', 'info');
    });
    const rr = root.querySelector('[data-restore-recos]');
    if (rr) rr.addEventListener('click', async () => { await ctx.store.update(st => { if (st.weekly[wk]) st.weekly[wk].dismissed = []; }); });
  },
};
