// Composants d'interface : fenêtres, confirmations, notifications, champs de formulaire.
import { esc, num, parseFrDate, frDate } from './util.js';
import { icon } from './icons.js';

export function toast(message, type = 'info', ms = 4200) {
  let box = document.getElementById('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = `${icon(type === 'error' ? 'alert' : type === 'success' ? 'check' : 'info', 18)}<span>${esc(message)}</span>`;
  box.appendChild(el);
  while (box.children.length > 3) box.firstElementChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, ms);
}

let modalStack = [];
export function modal({ title, body, actions = [], wide = false, onOpen = null, dismissible = true }) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <header class="modal-head"><h2>${esc(title)}</h2>${dismissible ? `<button class="icon-btn" data-close aria-label="Fermer">${icon('x', 20)}</button>` : ''}</header>
      <div class="modal-body">${body}</div>
      <footer class="modal-foot">${actions.map((a, i) => `<button class="btn ${a.kind ? 'btn-' + a.kind : ''}" data-act="${i}" ${a.id ? `id="${a.id}"` : ''}>${a.icon ? icon(a.icon, 16) : ''}${esc(a.label)}</button>`).join('')}</footer>
    </div>`;
    document.body.appendChild(wrap);
    modalStack.push(wrap);
    const close = (val) => { wrap.remove(); modalStack = modalStack.filter(m => m !== wrap); resolve(val); };
    wrap.addEventListener('click', async ev => {
      if (dismissible && (ev.target === wrap || ev.target.closest('[data-close]'))) return close(null);
      const b = ev.target.closest('[data-act]');
      if (b) {
        const a = actions[Number(b.dataset.act)];
        if (!a.onClick) return close(a.value ?? null);
        b.disabled = true;
        try { await a.onClick(close, wrap.querySelector('.modal-body')); }
        catch (e) { toast(e.message || String(e), 'error', 6000); }
        finally { b.disabled = false; }
      }
    });
    wrap.addEventListener('keydown', ev => {
      if (ev.key === 'Escape' && dismissible) close(null);
      if (ev.key === 'Enter' && ev.target.tagName === 'INPUT' && ev.target.type !== 'checkbox') { const p = wrap.querySelector('.modal-foot .btn-primary'); if (p) { ev.preventDefault(); p.click(); } }
    });
    const first = wrap.querySelector('.modal-body input:not([type=hidden]), .modal-body select, .modal-body textarea');
    (first || wrap.querySelector('.modal-foot .btn'))?.focus();
    if (onOpen) onOpen(wrap.querySelector('.modal-body'), close);
  });
}
export function closeAllModals() { for (const m of modalStack) m.remove(); modalStack = []; }

export async function confirmDialog({ title = 'Confirmation', text, confirmLabel = 'Confirmer', danger = false, typeToConfirm = null }) {
  const body = `<p class="confirm-text">${text}</p>${typeToConfirm ? `<label class="field"><span>Pour confirmer, tapez <strong>${esc(typeToConfirm)}</strong></span><input type="text" id="confirm-type" autocomplete="off"></label>` : ''}`;
  return modal({
    title, body, actions: [
      { label: 'Annuler', value: false },
      { label: confirmLabel, kind: danger ? 'danger' : 'primary', onClick: (close, root) => { if (typeToConfirm && root.querySelector('#confirm-type').value.trim().toUpperCase() !== typeToConfirm.toUpperCase()) throw new Error(`Tapez « ${typeToConfirm} » pour confirmer.`); close(true); } },
    ],
  }).then(v => !!v);
}

// ---------- Champs de formulaire ----------
// type : text, email, tel, number, money, percent, date, select, textarea, checkbox
export function field(f) {
  const id = `f_${f.name}_${Math.random().toString(36).slice(2, 6)}`;
  const req = f.required ? '<em class="req" aria-hidden="true">*</em>' : '';
  const v = f.value ?? '';
  const common = `id="${id}" name="${esc(f.name)}" data-type="${f.type || 'text'}" ${f.required ? 'required' : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''}`;
  let input;
  switch (f.type) {
    case 'select':
      input = `<select ${common}>${f.empty !== false ? `<option value="">${esc(f.emptyLabel || 'Choisir...')}</option>` : ''}${(f.options || []).map(o => { const val = typeof o === 'string' ? o : o.value; const lab = typeof o === 'string' ? o : o.label; return `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(lab)}</option>`; }).join('')}</select>`; break;
    case 'textarea': input = `<textarea ${common} rows="${f.rows || 3}">${esc(v)}</textarea>`; break;
    case 'checkbox': return `<label class="check ${f.full ? 'full' : ''}"><input type="checkbox" ${common} ${v ? 'checked' : ''}><span>${esc(f.label)}</span></label>`;
    case 'date': input = `<input type="date" ${common} value="${esc(v)}">`; break;
    case 'money': input = `<div class="input-suffix"><input type="text" inputmode="decimal" ${common} value="${v === null || v === '' ? '' : esc(String(v).replace('.', ','))}"><span>€</span></div>`; break;
    case 'percent': input = `<div class="input-suffix"><input type="text" inputmode="decimal" ${common} value="${v === null || v === '' ? '' : esc(String(v).replace('.', ','))}"><span>%</span></div>`; break;
    case 'number': input = `<input type="text" inputmode="decimal" ${common} value="${v === null || v === '' ? '' : esc(String(v).replace('.', ','))}">`; break;
    default: input = `<input type="${f.type || 'text'}" ${common} value="${esc(v)}" ${f.type === 'email' ? 'autocomplete="off"' : ''}>`;
  }
  return `<label class="field ${f.full ? 'full' : ''} ${f.half ? 'half' : ''}" for="${id}"><span>${esc(f.label)}${req}</span>${input}${f.hint ? `<small>${esc(f.hint)}</small>` : ''}<b class="err" data-err="${esc(f.name)}"></b></label>`;
}
export function fields(list) { return `<div class="form-grid">${list.map(field).join('')}</div>`; }

// Lit et valide un formulaire. Lève une erreur lisible en cas de saisie invalide.
export function readForm(root, rules = {}) {
  const out = {}; const errors = {};
  root.querySelectorAll('[data-err]').forEach(e => { e.textContent = ''; });
  root.querySelectorAll('.invalid').forEach(e => e.classList.remove('invalid'));
  root.querySelectorAll('[name][data-type]').forEach(el => {
    const name = el.name; const type = el.dataset.type; const raw = el.type === 'checkbox' ? el.checked : el.value.trim();
    let val = raw;
    if (type === 'checkbox') val = !!raw;
    else if (['money', 'number', 'percent'].includes(type)) {
      if (raw === '') val = null;
      else { val = num(raw); if (val === null) errors[name] = 'Nombre invalide (exemple : 1500 ou 1500,50)'; else if (val < 0 && !el.dataset.allowNegative) errors[name] = 'La valeur ne peut pas être négative'; else if (type === 'percent' && val > 100) errors[name] = 'Pourcentage entre 0 et 100'; }
    } else if (type === 'date') {
      val = raw === '' ? null : (parseFrDate(raw) || null);
      if (raw && !val) errors[name] = 'Date invalide';
    } else if (type === 'email' && raw && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(raw)) errors[name] = 'Adresse email invalide';
    if (el.required && (val === null || val === '' || val === false)) errors[name] = 'Champ obligatoire';
    out[name] = val;
  });
  for (const [name, fn] of Object.entries(rules)) { const msg = fn(out[name], out); if (msg) errors[name] = msg; }
  if (Object.keys(errors).length) {
    for (const [name, msg] of Object.entries(errors)) {
      const e = root.querySelector(`[data-err="${CSS.escape(name)}"]`); if (e) e.textContent = msg;
      const inp = root.querySelector(`[name="${CSS.escape(name)}"]`); if (inp) inp.classList.add('invalid');
    }
    const firstBad = root.querySelector('.invalid'); if (firstBad) firstBad.focus();
    throw new Error('Certains champs sont à corriger (indiqués en rouge).');
  }
  return out;
}

// ---------- Fragments ----------
export function kpi({ label, value, sub = '', tone = '', ic = null, tip = '', link = '' }) {
  const tag = link ? 'a' : 'div';
  return `<${tag} class="kpi ${tone ? 'kpi-' + tone : ''}" ${link ? `href="${link}"` : ''} ${tip ? `data-tip="${esc(tip)}"` : ''}>
    <div class="kpi-top">${ic ? `<span class="kpi-ic">${icon(ic, 18)}</span>` : ''}<span class="kpi-label">${esc(label)}</span></div>
    <div class="kpi-value">${value}</div>${sub ? `<div class="kpi-sub">${sub}</div>` : ''}</${tag}>`;
}
export function progress(pct, tone = 'gold') { const p = Math.max(0, Math.min(100, Number(pct) || 0)); return `<div class="bar"><div class="bar-fill bar-${tone}" style="width:${p}%"></div></div>`; }
export function empty(text, cta = '') { return `<div class="empty">${icon('info', 22)}<p>${text}</p>${cta}</div>`; }
export function badge(text, tone = '') { return `<span class="badge ${tone ? 'badge-' + tone : ''}">${esc(text)}</span>`; }
export function dateCell(d, ref) { if (!d) return '<span class="muted">–</span>'; const cls = ref && d < ref ? 'late' : (ref && d === ref ? 'today' : ''); return `<span class="date ${cls}">${frDate(d)}</span>`; }
export function section(title, body, extra = '') { return `<section class="card"><header class="card-head"><h3>${title}</h3>${extra}</header>${body}</section>`; }
// En-tête de colonne triable. sort = { key, dir } ; un clic trie, un second inverse l'ordre.
export function sortTh(label, key, sort, cls = '') {
  const on = sort.key === key;
  return `<th class="${cls}" aria-sort="${on ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" class="th-sort ${on ? 'on' : ''}" data-sort="${key}" title="Trier par ${esc(label.toLowerCase())}">${esc(label)}<span aria-hidden="true">${on ? (sort.dir > 0 ? '▲' : '▼') : '↕'}</span></button></th>`;
}
export function nextSort(sort, key, firstDir = 1) { return sort.key === key ? { key, dir: -sort.dir } : { key, dir: firstDir }; }
// Trie sur une valeur (texte, nombre ou date ISO). Les lignes sans valeur restent toujours en bas.
export function sortRows(list, value, dir = 1, tie = null) {
  const none = v => v === null || v === undefined || v === '';
  return list.map(x => ({ x, v: value(x) })).sort((a, b) => {
    if (none(a.v) || none(b.v)) { if (none(a.v) !== none(b.v)) return none(a.v) ? 1 : -1; }
    else { const c = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : String(a.v).localeCompare(String(b.v), 'fr', { sensitivity: 'base' }); if (c) return c * dir; }
    return tie ? String(tie(a.x)).localeCompare(String(tie(b.x)), 'fr', { sensitivity: 'base' }) : 0;
  }).map(r => r.x);
}
// Sélecteur d'année : liens qui gardent les autres réglages de l'écran. all = libellé de la vue sans filtre (facultatif)
export function yearSeg(years, active, href, all = null) {
  return `<div class="seg year-seg" role="group" aria-label="Année consultée">${all ? `<a href="${href(null)}" class="${active === null ? 'active' : ''}">${esc(all)}</a>` : ''}${years.map(y => `<a href="${href(y)}" data-year="${y}" class="${y === active ? 'active' : ''}">${y}</a>`).join('')}</div>`;
}
export function tabs(items, active, base) { return `<nav class="tabs" role="tablist">${items.map(t => `<a role="tab" href="${base}${t.id}" class="${t.id === active ? 'active' : ''}" aria-selected="${t.id === active}">${esc(t.label)}${t.count ? ` <span class="tab-count">${t.count}</span>` : ''}</a>`).join('')}</nav>`; }
