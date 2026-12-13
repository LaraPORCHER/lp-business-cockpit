// Cartes de recommandations hebdomadaires (règles transparentes, modifiables manuellement)
import * as C from '../calc.js';
import { esc, weekStart, uid, addDays } from '../util.js';
import { icon } from '../icons.js';
import { toast } from '../ui.js';

export function activeRecos(state, ref) {
  const w = (state.weekly || {})[weekStart(ref)] || {};
  const dismissed = new Set(w.dismissed || []);
  return C.recommendations(state, ref).filter(r => !dismissed.has(r.id));
}

export function recoCards(state, recos, ref, compact = false) {
  if (!recos.length) return '<p class="muted">Aucune priorité détectée : vos indicateurs sont au vert, ou il manque encore des données.</p>';
  const inPlan = new Set(C.live(state.actions).filter(a => a.source && a.source.startsWith(weekStart(ref) + ':')).map(a => a.source.split(':')[1]));
  return `<ol class="recos">${recos.map((r, i) => `<li class="reco">
    <span class="reco-n">${i + 1}</span>
    <div class="reco-body"><a href="${r.link}" class="reco-title">${esc(r.title)}</a><p>${esc(r.detail)}</p>
      <details class="why"><summary>Pourquoi cette priorité ?</summary><p>${esc(r.why)} Score : ${r.score}.</p></details>
      <div class="reco-actions">${inPlan.has(r.id) ? `<span class="badge badge-ok">${icon('check', 12)}Dans mon plan</span>` : `<button class="btn btn-sm" data-reco-plan="${r.id}">${icon('plus', 14)}Ajouter à mon plan</button>`}<button class="btn btn-sm btn-ghost" data-reco-dismiss="${r.id}">Écarter cette semaine</button></div>
    </div></li>`).join('')}</ol>`;
}

export function bindReco(root, ctx) {
  root.querySelectorAll('[data-reco-plan]').forEach(b => b.addEventListener('click', async () => {
    const r = C.recommendations(ctx.state, ctx.ref).find(x => x.id === b.dataset.recoPlan); if (!r) return;
    const wk = weekStart(ctx.ref);
    await ctx.store.update(st => { st.actions.push({ id: uid('act'), createdAt: new Date().toISOString(), title: r.title, category: r.category, objective: r.detail, dueDate: addDays(wk, 4), priority: 3, impact: Math.min(3, Math.ceil(r.impact / 2)), status: 'a_faire', estMinutes: null, source: `${wk}:${r.id}` }); });
    toast('Ajoutée à votre plan d\'action de la semaine.', 'success');
  }));
  root.querySelectorAll('[data-reco-dismiss]').forEach(b => b.addEventListener('click', async () => {
    const wk = weekStart(ctx.ref);
    await ctx.store.update(st => { const w = st.weekly[wk] || (st.weekly[wk] = { priorities: ['', '', ''], dismissed: [] }); w.dismissed = (w.dismissed || []).concat(b.dataset.recoDismiss); });
    toast('Recommandation écartée pour cette semaine. Elle peut être rétablie depuis le plan d\'action.', 'info');
  }));
}
