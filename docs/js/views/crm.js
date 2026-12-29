// CRM : pipeline Kanban par opportunité (glisser-déposer), liste filtrable, relances.
// Une carte = une affaire (opportunité). Un contact sans affaire apparaît dans « Contact identifié ».
import * as C from '../calc.js';
import { STAGES, OPEN_STAGES, EARLY_STEPS, COLUMNS, columnOf, stageLabel, ACTIVITIES, activityLabel, oppKindLabel, relationLabel } from '../schema.js';
import { kpi, section, badge, sortTh, nextSort, sortRows } from '../ui.js';
import { eur, esc, frDate, normalize, addDays, weekStart, nb } from '../util.js';
import { icon } from '../icons.js';
import { moveCard, changeStage, editSteps } from '../forms.js';
import { stageChip, stageSelect, sourceTag, avatar } from '../pictos.js';

const F = { q: '', offer: '', source: '', stage: '', activity: '', relance: '', view: 'kanban', showClosed: false, expanded: new Set(), listMax: 200, sort: { key: 'relance', dir: 1 } };
// Tri par étape : les signés d'abord, puis les affaires de la plus avancée à la moins avancée, les non signés en dernier
const STAGE_ORDER = ['signe', ...OPEN_STAGES.slice().reverse(), 'non_signe'];
const SORTS = {
  contact: { v: (s, it) => C.contactName(it.c) },
  affaire: { v: (s, it) => (it.o ? `${oppKindLabel(it.o.kind)} ${activityLabel(C.oppActivity(s, it.o), true)}` : '') },
  source: { v: (s, it) => (it.o ? C.oppSource(s, it.o) : it.c.source) },
  etape: { v: (s, it) => STAGE_ORDER.indexOf(it.stage) },
  montant: { v: (s, it) => (it.o || it.contracts ? itemAmount(s, it) : null), dir: -1 },
  proba: { v: (s, it) => (it.o ? C.oppProba(s, it.o) : null), dir: -1 },
  action: { v: (s, it) => it.c.nextAction },
  relance: { v: (s, it) => it.c.nextActionDate },
};
// Au-delà de ce nombre, une colonne n'affiche que les cartes les plus urgentes (bouton pour tout afficher) : l'écran reste fluide
const COL_MAX = 40;

// Éléments du pipeline : affaires en cours de chaque contact, sinon sa dernière affaire, sinon le contact seul
export function pipelineItems(s) {
  const byContact = new Map();
  for (const o of C.liveOpps(s)) { if (!byContact.has(o.contactId)) byContact.set(o.contactId, []); byContact.get(o.contactId).push(o); }
  const items = [];
  const signed = new Map();
  for (const k of C.liveContracts(s)) if (k.status !== 'annule') { if (!signed.has(k.contactId)) signed.set(k.contactId, []); signed.get(k.contactId).push(k); }
  for (const c of C.live(s.contacts)) {
    const os = (byContact.get(c.id) || []).sort((a, b) => String(b.openedDate || '').localeCompare(String(a.openedDate || '')));
    const open = os.filter(C.isOpenOpp);
    if (open.length) for (const o of open) items.push({ key: o.id, c, o, stage: o.stage });
    else if (os.length) items.push({ key: os[0].id, c, o: os[0], stage: os[0].stage });
    else if (signed.has(c.id)) items.push({ key: 'c:' + c.id, c, o: null, stage: 'signe', contracts: signed.get(c.id) });
    else items.push({ key: 'c:' + c.id, c, o: null, stage: 'identifie' });
  }
  return items;
}

// Montant d'une ligne : celui de l'affaire, sinon le total des contrats du client
const itemAmount = (s, it) => (it.o ? C.oppAmount(s, it.o) : it.contracts ? it.contracts.reduce((a, k) => a + (Number(k.amountHT) || 0), 0) : 0);

function filtered(s, ref) {
  const q = normalize(F.q); const wkEnd = addDays(weekStart(ref), 6);
  return pipelineItems(s).filter(({ c, o, stage, contracts }) => {
    if (q && !normalize(`${c.firstName} ${c.lastName} ${c.company} ${c.sector} ${c.email} ${c.need} ${c.notes} ${o ? o.notes : ''}`).includes(q)) return false;
    if (F.offer && !(o ? o.offerId === F.offer : (contracts || []).some(k => k.offerId === F.offer))) return false;
    if (F.source && (o ? C.oppSource(s, o) : c.source) !== F.source) return false;
    if (F.activity && !(o ? C.oppActivity(s, o) === F.activity : (contracts || []).some(k => C.contractActivity(s, k) === F.activity))) return false;
    if (F.stage && !(F.stage === 'identifie' ? columnOf(stage) === 'identifie' : EARLY_STEPS.some(x => x.id === F.stage) ? columnOf(stage) === 'identifie' && C.stepsOf(o)[F.stage] : stage === F.stage)) return false;
    const open = OPEN_STAGES.includes(stage);
    if (F.relance === 'retard' && !(open && c.nextActionDate && c.nextActionDate < ref)) return false;
    if (F.relance === 'jour' && c.nextActionDate !== ref) return false;
    if (F.relance === 'semaine' && !(c.nextActionDate && c.nextActionDate <= wkEnd)) return false;
    if (F.relance === 'sans_action' && !(o && C.isOpenOpp(o) && !c.nextActionDate)) return false;
    if (F.relance === 'propositions' && !['proposition', 'reflexion'].includes(stage)) return false;
    if (F.relance === 'reactiver' && c.relationStatus !== 'a_reactiver') return false;
    return true;
  });
}

// Cases « premiers pas » : visibles d'un coup d'oeil, un clic ouvre la fenêtre à cocher
function stepsButton({ o, key, stage, c }) {
  if (columnOf(stage) !== 'identifie') return '';
  const on = C.stepsOf(o);
  return `<button type="button" class="steps-btn" data-steps="${esc(key)}" title="Cocher ce qui est fait" aria-label="Avancement de ${esc(C.contactName(c))}">${EARLY_STEPS.map(x => `<span class="${on[x.id] ? 'on' : ''}"><i aria-hidden="true">${on[x.id] ? '✓' : ''}</i>${x.short}</span>`).join('')}</button>`;
}

function card(s, it, ref) {
  const { c, o, key, stage } = it;
  const amt = itemAmount(s, it); const late = c.nextActionDate && c.nextActionDate < ref && OPEN_STAGES.includes(stage);
  const kind = o && o.kind !== 'nouvelle' ? `<span class="kind-tag">${icon('rotate-ccw', 11)}${esc(oppKindLabel(o.kind))}</span>` : '';
  const act = o && (o.offerId || o.activity) ? `<span class="act-tag">${esc(activityLabel(C.oppActivity(s, o), true))}</span>` : '';
  return `<article class="kcard ${late ? 'kcard-late' : ''}" draggable="true" data-id="${esc(key)}" tabindex="0">
    <div class="kcard-top">${avatar(c)}<div class="kcard-id"><a href="#" data-view-contact="${c.id}" class="kcard-name">${esc(C.contactName(c))}</a>${c.company ? `<div class="kcard-sub">${esc(c.company)}</div>` : ''}</div>${c.maturity === 'Chaud' ? `<span class="hot" title="Chaud">${icon('flame', 13)}</span>` : ''}</div>
    ${kind || act ? `<div class="kcard-tags">${kind}${act}</div>` : ''}
    <div class="kcard-meta">${amt ? `<span>${eur(amt)}</span>${o ? `<span class="kproba">${C.oppProba(s, o)} %</span>` : ''}` : `<span class="muted">${o ? (o.sameSaleAs ? 'Compté sur une autre fiche' : 'Montant à préciser') : it.contracts ? 'Client' : 'Pas encore d\'affaire'}</span>`}</div>
    ${(o ? C.oppSource(s, o) : c.source) ? `<div class="kcard-src">${sourceTag(o ? C.oppSource(s, o) : c.source)}</div>` : ''}
    <div class="kcard-next ${late ? 'late' : ''}">${icon('clock', 13)}${c.nextActionDate ? `${frDate(c.nextActionDate)} · ${esc(c.nextAction || 'Relance')}` : '<em>Aucune prochaine action</em>'}</div>
    ${stepsButton(it)}
    <div class="kcard-foot"><select data-move="${esc(key)}" aria-label="Déplacer vers une autre étape">${COLUMNS.map(st => `<option value="${st.id}" ${st.id === columnOf(stage) ? 'selected' : ''}>${esc(st.label)}</option>`).join('')}</select>${o ? `<button class="icon-btn" data-edit-opp="${o.id}" title="Modifier l'affaire">${icon('edit', 15)}</button>` : ''}<button class="icon-btn" data-log="${c.id}" title="Enregistrer un échange">${icon('message', 15)}</button></div>
  </article>`;
}

export default {
  render(ctx) {
    const { state: s, ref, params } = ctx;
    if (params.filtre && F._applied !== location.hash) { F.relance = params.filtre; F._applied = location.hash; }
    const pl = C.pipeline(s); const fu = C.followups(s, ref);
    const list = filtered(s, ref);
    const kp = `<div class="kpi-grid kpi-grid-5">
      ${kpi({ label: 'Valeur du pipeline', value: eur(pl.total), sub: `${pl.openCount} opportunité${pl.openCount > 1 ? 's' : ''} en cours`, ic: 'target' })}
      ${kpi({ label: 'Valeur pondérée', value: eur(pl.weighted), sub: 'montant x probabilité', ic: 'trending', tone: 'gold' })}
      ${kpi({ label: 'Relances du jour', value: nb(fu.dueToday.length), ic: 'clock', link: '#/crm?filtre=jour' })}
      ${kpi({ label: 'Relances en retard', value: nb(fu.late.length), ic: 'alert', tone: fu.late.length ? 'danger' : '', link: '#/crm?filtre=retard' })}
      ${kpi({ label: 'Sans prochaine action', value: nb(fu.noNext.length), ic: 'flag', tone: fu.noNext.length ? 'warning' : '', link: '#/crm?filtre=sans_action' })}
    </div>`;
    const opt = (arr, v) => arr.map(o => `<option value="${esc(o.value)}" ${o.value === v ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
    const bar = `<div class="toolbar">
      <div class="search">${icon('search', 16)}<input type="search" id="crm-q" placeholder="Rechercher un contact..." value="${esc(F.q)}"></div>
      <select id="crm-activity"><option value="">Toutes les activités</option>${opt(ACTIVITIES.map(a => ({ value: a.id, label: a.label })), F.activity)}</select>
      <select id="crm-offer"><option value="">Toutes les offres</option>${opt(s.settings.offers.map(o => ({ value: o.id, label: o.name })), F.offer)}</select>
      <select id="crm-source"><option value="">Toutes les sources</option>${opt(s.settings.sources.map(x => ({ value: x, label: x })), F.source)}</select>
      <select id="crm-stage"><option value="">Toutes les étapes</option>${opt(STAGES.map(x => ({ value: x.id, label: EARLY_STEPS.some(e => e.id === x.id) ? `\u00a0\u00a0dont ${x.label.toLowerCase()}` : x.label })), F.stage)}</select>
      <select id="crm-relance"><option value="">Toutes les relances</option>${opt([{ value: 'jour', label: 'Relance aujourd\'hui' }, { value: 'retard', label: 'Relance en retard' }, { value: 'semaine', label: 'Relance cette semaine' }, { value: 'sans_action', label: 'Affaire sans prochaine action' }, { value: 'propositions', label: 'Propositions en cours' }, { value: 'reactiver', label: 'Contacts à réactiver' }], F.relance)}</select>
      ${(F.q || F.offer || F.source || F.stage || F.relance || F.activity) ? `<button class="btn btn-ghost btn-sm" id="crm-reset">${icon('x', 14)}Effacer les filtres</button>` : ''}
      <div class="seg"><a href="#" data-crm-view="kanban" class="${F.view === 'kanban' ? 'active' : ''}">Pipeline</a><a href="#" data-crm-view="liste" class="${F.view === 'liste' ? 'active' : ''}">Liste</a></div>
    </div>`;
    let body;
    if (!C.live(s.contacts).length) body = `<div class="empty big">${icon('users', 28)}<p>Aucun contact pour l'instant.</p><button class="btn btn-primary" data-new="contact">${icon('user-plus', 16)}Ajouter mon premier contact</button><p class="small muted">Vous pouvez aussi <a href="#/parametres?vue=import">importer un fichier CSV</a>.</p></div>`;
    else if (F.view === 'liste') {
      const sorted = sortRows(list, it => SORTS[F.sort.key].v(s, it), F.sort.dir, it => C.contactName(it.c)).slice(0, F.listMax);
      // Trié par étape : un intertitre par groupe, avec le nombre et le montant total
      const groupRow = (stage, prev) => { stage = columnOf(stage); if (F.sort.key !== 'etape' || stage === columnOf(prev)) return ''; const g = list.filter(it => columnOf(it.stage) === stage); const tot = g.reduce((a, it) => a + itemAmount(s, it), 0); return `<tr class="grp-row"><td colspan="9">${esc(stageLabel(stage))} <span class="kcount">${g.length}</span>${tot ? ` <b>${eur(tot)}</b>` : ''}</td></tr>`; };
      body = `<div class="card table-wrap"><table class="table"><thead><tr>${sortTh('Contact', 'contact', F.sort)}${sortTh('Affaire', 'affaire', F.sort)}${sortTh('Source', 'source', F.sort)}${sortTh('Étape', 'etape', F.sort)}${sortTh('Montant', 'montant', F.sort, 'num')}${sortTh('Proba.', 'proba', F.sort, 'num')}${sortTh('Prochaine action', 'action', F.sort)}${sortTh('Relance', 'relance', F.sort)}<th></th></tr></thead><tbody>
      ${sorted.map(({ c, o, stage, key, contracts }, i) => `${groupRow(stage, i && sorted[i - 1].stage)}<tr><td><div class="who">${avatar(c)}<div><a href="#" data-view-contact="${c.id}"><strong>${esc(C.contactName(c))}</strong></a>${c.company ? `<div class="small muted">${esc(c.company)}</div>` : ''}</div></div>${c.direction === 'entrant' ? ' ' + badge('Entrant', 'gold') : ''}${c.relationStatus ? ' ' + badge(relationLabel(c.relationStatus)) : ''}</td><td>${o ? `${esc(oppKindLabel(o.kind))}<div class="small muted">${esc(activityLabel(C.oppActivity(s, o), true))}</div>` : contracts ? `${contracts.length} contrat${contracts.length > 1 ? 's' : ''}` : '<span class="muted">Aucune</span>'}</td><td>${sourceTag(o ? C.oppSource(s, o) : c.source)}</td><td>${stageSelect(columnOf(stage), COLUMNS, `data-stage-of="${esc(key)}" aria-label="Étape de ${esc(C.contactName(c))}"`)}${stepsButton({ o, key, stage, c })}</td><td class="num">${o || contracts ? eur(itemAmount(s, { o, contracts })) : '–'}</td><td class="num">${o ? C.oppProba(s, o) + ' %' : '–'}</td><td>${esc(c.nextAction)}</td><td><span class="date ${c.nextActionDate && c.nextActionDate < ref && OPEN_STAGES.includes(stage) ? 'late' : ''}">${frDate(c.nextActionDate)}</span></td><td class="actions"><button class="icon-btn" data-log="${c.id}" title="Échange">${icon('message', 15)}</button>${o ? `<button class="icon-btn" data-edit-opp="${o.id}" title="Modifier l'affaire">${icon('target', 15)}</button>` : ''}<button class="icon-btn" data-edit-contact="${c.id}" title="Modifier le contact">${icon('edit', 15)}</button></td></tr>`).join('') || '<tr><td colspan="9" class="muted">Aucun contact ne correspond aux filtres.</td></tr>'}
      </tbody></table>${list.length > F.listMax ? `<div class="row-end"><button class="btn btn-sm" data-list-more>Afficher ${Math.min(200, list.length - F.listMax)} de plus (${list.length - F.listMax} restants)</button></div>` : ''}</div>`;
    } else {
      const stages = F.showClosed ? COLUMNS : COLUMNS.filter(x => !['non_signe'].includes(x.id));
      const urgency = it => it.c.nextActionDate || '9999';
      // « Contact identifié » : les contacts les plus avancés (cases cochées) en haut
      body = `<div class="kanban" id="kanban">${stages.map(st => {
        const items = list.filter(it => columnOf(it.stage) === st.id); if (st.id === 'identifie') items.sort((a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage)); const tot = items.reduce((a, it) => a + itemAmount(s, it), 0);
        const full = F.expanded.has(st.id) || items.length <= COL_MAX;
        const shown = full ? items : items.slice().sort((a, b) => (st.id === 'identifie' ? STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage) : 0) || urgency(a).localeCompare(urgency(b)) || (b.o ? C.oppAmount(s, b.o) : 0) - (a.o ? C.oppAmount(s, a.o) : 0)).slice(0, COL_MAX);
        return `<section class="kcol ${st.id === 'signe' ? 'kcol-win' : ''}" data-stage="${st.id}"><header>${stageChip(st.id)}<h4>${esc(st.label)}</h4><span class="kcount">${items.length}</span><div class="ksum">${tot ? eur(tot) : ''}</div></header><div class="kcol-body">${shown.map(it => card(s, it, ref)).join('')}${full ? '' : `<button class="btn btn-sm btn-block" data-expand="${st.id}">Afficher les ${items.length - COL_MAX} autres</button>`}</div></section>`;
      }).join('')}</div>
      <div class="kanban-foot"><label class="check small"><input type="checkbox" id="crm-closed" ${F.showClosed ? 'checked' : ''}><span>Afficher la colonne « Non signé »</span></label><span class="small muted">Déplacer un client signé vers une étape en cours crée une nouvelle affaire (renouvellement) : l'historique est conservé.</span></div>`;
    }
    const hot = fu.hotOpps.slice(0, 6);
    const hotBox = hot.length ? section(`${icon('star', 18)} Opportunités susceptibles d'aboutir prochainement`, `<ul class="list">${hot.map(o => { const c = C.contactById(s, o.contactId) || {}; return `<li><div class="who">${avatar(c)}<div><a href="#" data-view-contact="${c.id}"><strong>${esc(C.contactName(c))}</strong></a><div class="small muted">${esc(stageLabel(o.stage))} · probabilité ${C.oppProba(s, o)} %${c.maturity ? ' · ' + esc(c.maturity) : ''}${o.kind !== 'nouvelle' ? ' · ' + esc(oppKindLabel(o.kind)) : ''}</div></div></div><div class="list-right"><b>${eur(C.oppAmount(s, o))}</b><span class="date ${c.nextActionDate && c.nextActionDate < ref ? 'late' : ''}">${frDate(c.nextActionDate)}</span></div></li>`; }).join('')}</ul><p class="hint">Règle : probabilité d'au moins 60 % ou maturité « Chaud », classées par valeur pondérée.</p>`) : '';
    return `${kp}${bar}${body}${hotBox}`;
  },
  bind(root, ctx) {
    const rr = () => ctx.rerender();
    const on = (sel, ev, fn) => { const el = root.querySelector(sel); if (el) el.addEventListener(ev, fn); };
    let tmr; on('#crm-q', 'input', e => { F.q = e.target.value; clearTimeout(tmr); tmr = setTimeout(() => { rr(); const i = document.getElementById('crm-q'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); });
    on('#crm-offer', 'change', e => { F.offer = e.target.value; rr(); });
    on('#crm-activity', 'change', e => { F.activity = e.target.value; rr(); });
    on('#crm-source', 'change', e => { F.source = e.target.value; rr(); });
    on('#crm-stage', 'change', e => { F.stage = e.target.value; rr(); });
    on('#crm-relance', 'change', e => { F.relance = e.target.value; rr(); });
    on('#crm-reset', 'click', () => { Object.assign(F, { q: '', offer: '', source: '', stage: '', relance: '', activity: '' }); if (location.hash.includes('filtre')) location.hash = '#/crm'; else rr(); });
    on('#crm-closed', 'change', e => { F.showClosed = e.target.checked; rr(); });
    root.querySelectorAll('[data-crm-view]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); F.view = a.dataset.crmView; rr(); }));
    root.querySelectorAll('[data-move]').forEach(sel => sel.addEventListener('change', async () => { await moveCard(sel.dataset.move, sel.value); rr(); }));
    root.querySelectorAll('[data-stage-of]').forEach(sel => sel.addEventListener('change', async () => { await changeStage(sel.dataset.stageOf, sel.value); rr(); }));
    root.querySelectorAll('[data-sort]').forEach(b => b.addEventListener('click', () => { F.sort = nextSort(F.sort, b.dataset.sort, SORTS[b.dataset.sort].dir || 1); rr(); }));
    root.querySelectorAll('[data-steps]').forEach(b => b.addEventListener('click', () => editSteps(b.dataset.steps)));
    root.querySelectorAll('[data-expand]').forEach(b => b.addEventListener('click', () => { F.expanded.add(b.dataset.expand); rr(); }));
    on('[data-list-more]', 'click', () => { F.listMax += 200; rr(); });
    const kb = root.querySelector('#kanban'); if (!kb) return;
    let dragId = null;
    kb.addEventListener('dragstart', e => { const c = e.target.closest('.kcard'); if (!c) return; dragId = c.dataset.id; c.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); });
    kb.addEventListener('dragend', e => { const c = e.target.closest('.kcard'); if (c) c.classList.remove('dragging'); kb.querySelectorAll('.drop').forEach(x => x.classList.remove('drop')); });
    kb.addEventListener('dragover', e => { const col = e.target.closest('.kcol'); if (!col) return; e.preventDefault(); kb.querySelectorAll('.drop').forEach(x => x !== col && x.classList.remove('drop')); col.classList.add('drop'); });
    kb.addEventListener('drop', e => { const col = e.target.closest('.kcol'); if (!col) return; e.preventDefault(); const id = e.dataTransfer.getData('text/plain') || dragId; col.classList.remove('drop'); if (id) moveCard(id, col.dataset.stage); });
  },
};
