// CRM : pipeline Kanban (glisser-déposer), liste filtrable, relances.
import * as C from '../calc.js';
import { STAGES, OPEN_STAGES, stageLabel } from '../schema.js';
import { kpi, section, badge } from '../ui.js';
import { eur, esc, frDate, normalize, addDays, weekStart, nb } from '../util.js';
import { icon } from '../icons.js';
import { moveStage } from '../forms.js';
import { stageChip, stagePill, sourceTag, avatar } from '../pictos.js';

const F = { q: '', offer: '', source: '', stage: '', relance: '', view: 'kanban', showClosed: false };

function filtered(s, ref) {
  const q = normalize(F.q); const wkEnd = addDays(weekStart(ref), 6);
  return C.live(s.contacts).filter(c => {
    if (q && !normalize(`${c.firstName} ${c.lastName} ${c.company} ${c.activity} ${c.email} ${c.need} ${c.notes}`).includes(q)) return false;
    if (F.offer && c.offerId !== F.offer) return false;
    if (F.source && c.source !== F.source) return false;
    if (F.stage && c.stage !== F.stage) return false;
    const open = OPEN_STAGES.includes(c.stage);
    if (F.relance === 'retard' && !(open && c.nextActionDate && c.nextActionDate < ref)) return false;
    if (F.relance === 'jour' && c.nextActionDate !== ref) return false;
    if (F.relance === 'semaine' && !(c.nextActionDate && c.nextActionDate <= wkEnd)) return false;
    if (F.relance === 'sans_action' && !(open && !c.nextActionDate)) return false;
    if (F.relance === 'propositions' && !['proposition', 'reflexion'].includes(c.stage)) return false;
    if (F.relance === 'reactiver' && c.stage !== 'reactiver') return false;
    return true;
  });
}

function card(s, c, ref) {
  const amt = C.contactAmount(s, c); const late = c.nextActionDate && c.nextActionDate < ref && OPEN_STAGES.includes(c.stage);
  return `<article class="kcard ${late ? 'kcard-late' : ''}" draggable="true" data-id="${c.id}" tabindex="0">
    <div class="kcard-top">${avatar(c)}<div class="kcard-id"><a href="#" data-view-contact="${c.id}" class="kcard-name">${esc(C.contactName(c))}</a>${c.company ? `<div class="kcard-sub">${esc(c.company)}</div>` : ''}</div>${c.maturity === 'Chaud' ? `<span class="hot" title="Chaud">${icon('flame', 13)}</span>` : ''}</div>
    <div class="kcard-meta">${amt ? `<span>${eur(amt)}</span><span class="kproba">${C.contactProba(s, c)} %</span>` : '<span class="muted">Montant à préciser</span>'}</div>
    ${c.source ? `<div class="kcard-src">${sourceTag(c.source)}</div>` : ''}
    <div class="kcard-next ${late ? 'late' : ''}">${icon('clock', 13)}${c.nextActionDate ? `${frDate(c.nextActionDate)} · ${esc(c.nextAction || 'Relance')}` : '<em>Aucune prochaine action</em>'}</div>
    <div class="kcard-foot"><select data-move="${c.id}" aria-label="Déplacer vers une autre étape">${STAGES.map(st => `<option value="${st.id}" ${st.id === c.stage ? 'selected' : ''}>${esc(st.label)}</option>`).join('')}</select><button class="icon-btn" data-log="${c.id}" title="Enregistrer un échange">${icon('message', 15)}</button></div>
  </article>`;
}

export default {
  render(ctx) {
    const { state: s, ref, params } = ctx;
    if (params.filtre && F._applied !== location.hash) { F.relance = params.filtre; F._applied = location.hash; }
    const pl = C.pipeline(s); const fu = C.followups(s, ref);
    const list = filtered(s, ref);
    const kp = `<div class="kpi-grid kpi-grid-5">
      ${kpi({ label: 'Valeur du pipeline', value: eur(pl.total), sub: `${pl.openCount} opportunités ouvertes`, ic: 'target' })}
      ${kpi({ label: 'Valeur pondérée', value: eur(pl.weighted), sub: 'montant x probabilité', ic: 'trending', tone: 'gold' })}
      ${kpi({ label: 'Relances du jour', value: nb(fu.dueToday.length), ic: 'clock', link: '#/crm?filtre=jour' })}
      ${kpi({ label: 'Relances en retard', value: nb(fu.late.length), ic: 'alert', tone: fu.late.length ? 'danger' : '', link: '#/crm?filtre=retard' })}
      ${kpi({ label: 'Sans prochaine action', value: nb(fu.noNext.length), ic: 'flag', tone: fu.noNext.length ? 'warning' : '', link: '#/crm?filtre=sans_action' })}
    </div>`;
    const opt = (arr, v) => arr.map(o => `<option value="${esc(o.value)}" ${o.value === v ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
    const bar = `<div class="toolbar">
      <div class="search">${icon('search', 16)}<input type="search" id="crm-q" placeholder="Rechercher un contact..." value="${esc(F.q)}"></div>
      <select id="crm-offer"><option value="">Toutes les offres</option>${opt(s.settings.offers.map(o => ({ value: o.id, label: o.name })), F.offer)}</select>
      <select id="crm-source"><option value="">Toutes les sources</option>${opt(s.settings.sources.map(x => ({ value: x, label: x })), F.source)}</select>
      <select id="crm-stage"><option value="">Tous les statuts</option>${opt(STAGES.map(x => ({ value: x.id, label: x.label })), F.stage)}</select>
      <select id="crm-relance"><option value="">Toutes les relances</option>${opt([{ value: 'jour', label: 'Relance aujourd\'hui' }, { value: 'retard', label: 'Relance en retard' }, { value: 'semaine', label: 'Relance cette semaine' }, { value: 'sans_action', label: 'Sans prochaine action' }, { value: 'propositions', label: 'Propositions en cours' }, { value: 'reactiver', label: 'À réactiver' }], F.relance)}</select>
      ${(F.q || F.offer || F.source || F.stage || F.relance) ? `<button class="btn btn-ghost btn-sm" id="crm-reset">${icon('x', 14)}Effacer les filtres</button>` : ''}
      <div class="seg"><a href="#" data-crm-view="kanban" class="${F.view === 'kanban' ? 'active' : ''}">Pipeline</a><a href="#" data-crm-view="liste" class="${F.view === 'liste' ? 'active' : ''}">Liste</a></div>
    </div>`;
    let body;
    if (!C.live(s.contacts).length) body = `<div class="empty big">${icon('users', 28)}<p>Aucun contact pour l'instant.</p><button class="btn btn-primary" data-new="contact">${icon('user-plus', 16)}Ajouter mon premier contact</button><p class="small muted">Vous pouvez aussi <a href="#/parametres?vue=import">importer un fichier CSV</a>.</p></div>`;
    else if (F.view === 'liste') {
      body = `<div class="card table-wrap"><table class="table"><thead><tr><th>Contact</th><th>Entreprise</th><th>Source</th><th>Étape</th><th class="num">Montant</th><th class="num">Proba.</th><th>Prochaine action</th><th>Relance</th><th></th></tr></thead><tbody>
      ${list.sort((a, b) => (a.nextActionDate || '9999').localeCompare(b.nextActionDate || '9999')).map(c => `<tr><td><div class="who">${avatar(c)}<a href="#" data-view-contact="${c.id}"><strong>${esc(C.contactName(c))}</strong></a></div>${c.direction === 'entrant' ? ' ' + badge('Entrant', 'gold') : ''}</td><td>${esc(c.company)}</td><td>${sourceTag(c.source)}</td><td>${stagePill(c.stage, stageLabel(c.stage))}</td><td class="num">${eur(C.contactAmount(s, c))}</td><td class="num">${C.contactProba(s, c)} %</td><td>${esc(c.nextAction)}</td><td><span class="date ${c.nextActionDate && c.nextActionDate < ref && OPEN_STAGES.includes(c.stage) ? 'late' : ''}">${frDate(c.nextActionDate)}</span></td><td class="actions"><button class="icon-btn" data-log="${c.id}" title="Échange">${icon('message', 15)}</button><button class="icon-btn" data-edit-contact="${c.id}" title="Modifier">${icon('edit', 15)}</button></td></tr>`).join('') || '<tr><td colspan="9" class="muted">Aucun contact ne correspond aux filtres.</td></tr>'}
      </tbody></table></div>`;
    } else {
      const stages = F.showClosed ? STAGES : STAGES.filter(x => !['non_signe'].includes(x.id));
      body = `<div class="kanban" id="kanban">${stages.map(st => { const items = list.filter(c => c.stage === st.id); const tot = items.reduce((a, c) => a + C.contactAmount(s, c), 0); return `<section class="kcol ${st.id === 'signe' ? 'kcol-win' : ''}" data-stage="${st.id}"><header>${stageChip(st.id)}<h4>${esc(st.label)}</h4><span class="kcount">${items.length}</span><div class="ksum">${tot ? eur(tot) : ''}</div></header><div class="kcol-body">${items.map(c => card(s, c, ref)).join('')}</div></section>`; }).join('')}</div>
      <label class="check small"><input type="checkbox" id="crm-closed" ${F.showClosed ? 'checked' : ''}><span>Afficher la colonne « Non signé »</span></label>`;
    }
    const hot = fu.hot.slice(0, 6);
    const hotBox = hot.length ? section(`${icon('star', 18)} Opportunités susceptibles d'aboutir prochainement`, `<ul class="list">${hot.map(c => `<li><div class="who">${avatar(c)}<div><a href="#" data-view-contact="${c.id}"><strong>${esc(C.contactName(c))}</strong></a><div class="small muted">${esc(stageLabel(c.stage))} · probabilité ${C.contactProba(s, c)} %${c.maturity ? ' · ' + esc(c.maturity) : ''}</div></div></div><div class="list-right"><b>${eur(C.contactAmount(s, c))}</b><span class="date ${c.nextActionDate && c.nextActionDate < ref ? 'late' : ''}">${frDate(c.nextActionDate)}</span></div></li>`).join('')}</ul><p class="hint">Règle : probabilité d'au moins 60 % ou maturité « Chaud », classées par valeur pondérée.</p>`) : '';
    return `${kp}${bar}${body}${hotBox}`;
  },
  bind(root, ctx) {
    const rr = () => ctx.rerender();
    const on = (sel, ev, fn) => { const el = root.querySelector(sel); if (el) el.addEventListener(ev, fn); };
    let tmr; on('#crm-q', 'input', e => { F.q = e.target.value; clearTimeout(tmr); tmr = setTimeout(() => { rr(); const i = document.getElementById('crm-q'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); });
    on('#crm-offer', 'change', e => { F.offer = e.target.value; rr(); });
    on('#crm-source', 'change', e => { F.source = e.target.value; rr(); });
    on('#crm-stage', 'change', e => { F.stage = e.target.value; rr(); });
    on('#crm-relance', 'change', e => { F.relance = e.target.value; rr(); });
    on('#crm-reset', 'click', () => { Object.assign(F, { q: '', offer: '', source: '', stage: '', relance: '' }); if (location.hash.includes('filtre')) location.hash = '#/crm'; else rr(); });
    on('#crm-closed', 'change', e => { F.showClosed = e.target.checked; rr(); });
    root.querySelectorAll('[data-crm-view]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); F.view = a.dataset.crmView; rr(); }));
    root.querySelectorAll('[data-move]').forEach(sel => sel.addEventListener('change', () => moveStage(sel.dataset.move, sel.value)));
    const kb = root.querySelector('#kanban'); if (!kb) return;
    let dragId = null;
    kb.addEventListener('dragstart', e => { const c = e.target.closest('.kcard'); if (!c) return; dragId = c.dataset.id; c.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); });
    kb.addEventListener('dragend', e => { const c = e.target.closest('.kcard'); if (c) c.classList.remove('dragging'); kb.querySelectorAll('.drop').forEach(x => x.classList.remove('drop')); });
    kb.addEventListener('dragover', e => { const col = e.target.closest('.kcol'); if (!col) return; e.preventDefault(); kb.querySelectorAll('.drop').forEach(x => x !== col && x.classList.remove('drop')); col.classList.add('drop'); });
    kb.addEventListener('drop', e => { const col = e.target.closest('.kcol'); if (!col) return; e.preventDefault(); const id = e.dataTransfer.getData('text/plain') || dragId; col.classList.remove('drop'); if (id) moveStage(id, col.dataset.stage); });
  },
};
