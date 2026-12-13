// Formulaires partagés entre les espaces : contacts, échanges, contrats, échéanciers, charges, mouvements, actions.
import { stagePill, sourceTag } from './pictos.js';
import { store } from './store.js';
import { modal, fields, field, readForm, confirmDialog, toast, badge } from './ui.js';
import { esc, uid, today, addMonths, addDays, eur, frDate, ttc, round2, sum, num } from './util.js';
import { STAGES, MATURITY, PAYMENT_MODES, CONTRACT_STATUS, ACTION_CATEGORIES, MOVEMENT_KINDS, stageLabel } from './schema.js';
import { setStage, buildInstallments, offerById, contactById, contactName, contactProba, lastExchange, installmentTTC, contractStatus } from './calc.js';
import { icon } from './icons.js';

const S = () => store.state;
const offersOpts = (all = false) => S().settings.offers.filter(o => all || o.active !== false).map(o => ({ value: o.id, label: o.name }));
const now = () => new Date().toISOString();

// ---------- Suppression protégée (corbeille) ----------
export async function softDelete(collection, id, label) {
  const ok = await confirmDialog({ title: 'Supprimer', text: `Supprimer <strong>${esc(label)}</strong> ? L'élément part dans la corbeille (Paramètres > Corbeille) et peut être restauré pendant 30 jours.`, confirmLabel: 'Supprimer', danger: true });
  if (!ok) return false;
  await store.update(st => {
    const it = st[collection].find(x => x.id === id); if (it) it.deletedAt = now();
    if (collection === 'contacts') st.contracts.forEach(k => { if (k.contactId === id && !k.deletedAt) { k.deletedAt = now(); k.deletedWithContact = true; } });
  });
  toast('Élément placé dans la corbeille.', 'success');
  return true;
}

// ---------- Contacts ----------
export function contactFields(c = {}, compact = false) {
  const s = S().settings;
  const main = [
    { name: 'firstName', label: 'Prénom', value: c.firstName },
    { name: 'lastName', label: 'Nom', value: c.lastName },
    { name: 'company', label: 'Entreprise', value: c.company },
    { name: 'source', label: 'Source d\'acquisition', type: 'select', options: s.sources, value: c.source },
    { name: 'direction', label: 'Qui a initié le contact ?', type: 'select', empty: false, options: [{ value: 'sortant', label: 'Moi (prospection)' }, { value: 'entrant', label: 'Le contact (lead entrant)' }], value: c.direction || 'sortant' },
    { name: 'stage', label: 'Étape', type: 'select', empty: false, options: STAGES.map(x => ({ value: x.id, label: x.label })), value: c.stage || 'identifie' },
    { name: 'nextAction', label: 'Prochaine action', value: c.nextAction, placeholder: 'Ex. : envoyer la proposition' },
    { name: 'nextActionDate', label: 'Date de relance ou de RDV', type: 'date', value: c.nextActionDate },
  ];
  const more = [
    { name: 'activity', label: 'Activité', value: c.activity },
    { name: 'email', label: 'Email', type: 'email', value: c.email },
    { name: 'phone', label: 'Téléphone', type: 'tel', value: c.phone },
    { name: 'firstContactDate', label: 'Date du premier contact', type: 'date', value: c.firstContactDate || today(), required: true },
    { name: 'offerId', label: 'Offre potentiellement adaptée', type: 'select', options: offersOpts(), value: c.offerId },
    { name: 'amount', label: 'Montant potentiel HT', type: 'money', value: c.amount, hint: 'Vide = prix de l\'offre' },
    { name: 'probability', label: 'Probabilité de signature', type: 'percent', value: c.probability, hint: 'Vide = probabilité par défaut de l\'étape' },
    { name: 'maturity', label: 'Niveau de maturité', type: 'select', options: MATURITY, value: c.maturity },
    { name: 'need', label: 'Besoin identifié', type: 'textarea', value: c.need, full: true, rows: 2 },
    { name: 'notes', label: 'Notes', type: 'textarea', value: c.notes, full: true, rows: 2 },
  ];
  return fields(main) + `<details class="more" ${compact ? '' : 'open'}><summary>Coordonnées, offre, montant et notes</summary>${fields(more)}</details>`;
}
const contactRules = { firstName: (v, o) => (!o.firstName && !o.lastName && !o.company) ? 'Indiquez au moins un nom, un prénom ou une entreprise' : null };

function dupWarning(values, selfId) {
  const n = x => String(x || '').trim().toLowerCase();
  return S().contacts.find(x => !x.deletedAt && x.id !== selfId && ((values.email && n(x.email) === n(values.email)) || (n(values.firstName + values.lastName) && n(x.firstName + x.lastName) === n(values.firstName + values.lastName) && n(x.company) === n(values.company))));
}

export async function editContact(id = null, preset = {}) {
  const existing = id ? S().contacts.find(c => c.id === id) : null;
  const c = existing || { ...preset };
  return modal({
    title: existing ? `Modifier ${contactName(existing)}` : 'Nouveau contact', wide: true,
    body: contactFields(c, !existing),
    actions: [
      ...(existing ? [{ label: 'Supprimer', kind: 'ghost-danger', icon: 'trash', onClick: async close => { if (await softDelete('contacts', existing.id, contactName(existing))) close(null); } }] : []),
      { label: 'Annuler', value: null },
      { label: 'Enregistrer', kind: 'primary', icon: 'check', onClick: async (close, root) => {
        const v = readForm(root, contactRules);
        const dup = dupWarning(v, existing && existing.id);
        if (dup && !root.dataset.dupOk) { root.dataset.dupOk = '1'; throw new Error(`Doublon possible : « ${contactName(dup)} » existe déjà. Cliquez à nouveau sur Enregistrer pour confirmer.`); }
        let savedId = existing && existing.id; let becameSigned = false;
        await store.update(st => {
          let t = existing ? st.contacts.find(x => x.id === existing.id) : null;
          if (!t) { t = { id: uid('ct'), createdAt: now(), history: [], stageDates: {} }; st.contacts.push(t); savedId = t.id; }
          const prevStage = t.stage;
          Object.assign(t, v, { updatedAt: now() });
          t.stage = prevStage || 'identifie';
          if (v.stage !== prevStage) { setStage(t, v.stage, prevStage ? today() : (v.firstContactDate && v.firstContactDate < today() ? v.firstContactDate : today())); if (prevStage) t.history.push({ id: uid('h'), date: today(), type: 'Étape', text: `${stageLabel(prevStage)} → ${stageLabel(v.stage)}` }); becameSigned = v.stage === 'signe' && prevStage !== 'signe'; }
        });
        close(savedId);
        toast('Contact enregistré.', 'success');
        if (becameSigned) await offerContract(savedId);
      } },
    ],
  });
}

export async function moveStage(contactId, stage) {
  const c = S().contacts.find(x => x.id === contactId); if (!c || c.stage === stage) return;
  const prev = c.stage;
  await store.update(st => {
    const t = st.contacts.find(x => x.id === contactId); setStage(t, stage, today()); t.updatedAt = now();
    t.history = t.history || []; t.history.push({ id: uid('h'), date: today(), type: 'Étape', text: `${stageLabel(prev)} → ${stageLabel(stage)}` });
  });
  toast(`${contactName(c)} : ${stageLabel(stage)}`, 'success');
  if (stage === 'signe') await offerContract(contactId);
}

async function offerContract(contactId) {
  const hasContract = S().contracts.some(k => !k.deletedAt && k.contactId === contactId && contractStatus(k) !== 'termine');
  if (hasContract) return;
  const go = await confirmDialog({ title: 'Félicitations pour cette signature', text: 'Créer maintenant le contrat ? Les informations du contact sont reprises automatiquement (aucune ressaisie). Le contrat alimente le chiffre d\'affaires signé, l\'échéancier et le prévisionnel de trésorerie.', confirmLabel: 'Créer le contrat' });
  if (go) await editContract(null, { contactId });
}

export async function logExchange(contactId, preset = {}) {
  const c = S().contacts.find(x => x.id === contactId);
  return modal({
    title: `Échange avec ${contactName(c)}`,
    body: fields([
      { name: 'date', label: 'Date', type: 'date', value: today(), required: true },
      { name: 'type', label: 'Type', type: 'select', empty: false, options: ['Message', 'Appel', 'Email', 'Rendez-vous', 'Relance', 'Autre'], value: preset.type || 'Relance' },
      { name: 'text', label: 'Résumé', type: 'textarea', full: true, rows: 3, value: '' },
      { name: 'nextAction', label: 'Prochaine action', value: c.nextAction || '' },
      { name: 'nextActionDate', label: 'Prochaine date de relance', type: 'date', value: addDays(today(), 7), hint: 'Laisser vide si aucune relance prévue' },
    ]),
    actions: [{ label: 'Annuler', value: null }, { label: 'Enregistrer l\'échange', kind: 'primary', icon: 'check', onClick: async (close, root) => {
      const v = readForm(root);
      await store.update(st => { const t = st.contacts.find(x => x.id === contactId); t.history = t.history || []; t.history.push({ id: uid('h'), date: v.date, type: v.type, text: v.text }); t.lastExchangeDate = [t.lastExchangeDate, v.date].filter(Boolean).sort().pop(); t.nextAction = v.nextAction; t.nextActionDate = v.nextActionDate; t.updatedAt = now(); });
      close(true); toast('Échange enregistré.', 'success');
    } }],
  });
}

export async function viewContact(id) {
  const c = S().contacts.find(x => x.id === id); if (!c) return;
  const ks = S().contracts.filter(k => !k.deletedAt && k.contactId === id);
  const o = offerById(S(), c.offerId);
  const hist = (c.history || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const info = (l, v) => v ? `<div class="kv"><span>${l}</span><b>${v}</b></div>` : '';
  const body = `<div class="detail-grid">
    <div>
      ${info('Entreprise', esc(c.company))}${info('Activité', esc(c.activity))}${info('Email', c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '')}${info('Téléphone', esc(c.phone))}
      ${info('Source', sourceTag(c.source))}${info('Origine', c.direction === 'entrant' ? 'Lead entrant' : 'Prospection')}${info('Premier contact', frDate(c.firstContactDate))}${info('Dernier échange', frDate(lastExchange(c)))}
      ${info('Étape', stagePill(c.stage, stageLabel(c.stage)))}${info('Offre', esc(o && o.name))}${info('Montant potentiel', c.amount ? eur(c.amount) : (o && o.priceHT ? eur(o.priceHT) + ' (prix offre)' : ''))}${info('Probabilité', contactProba(S(), c) + ' %')}${info('Maturité', esc(c.maturity))}
      ${info('Prochaine action', esc(c.nextAction))}${info('Date', frDate(c.nextActionDate))}
      ${c.need ? `<p class="note"><strong>Besoin :</strong> ${esc(c.need)}</p>` : ''}${c.notes ? `<p class="note"><strong>Notes :</strong> ${esc(c.notes)}</p>` : ''}
      <h4>Contrats</h4>${ks.length ? ks.map(k => `<div class="mini-row"><span>${esc((offerById(S(), k.offerId) || {}).name || 'Offre')}</span><span>${eur(k.amountHT)} HT</span><a href="#" data-edit-contract="${k.id}">Ouvrir</a></div>`).join('') : '<p class="muted">Aucun contrat.</p>'}
    </div>
    <div><h4>Historique des échanges</h4><ul class="timeline">${hist.length ? hist.map(h => `<li><span class="tl-date">${frDate(h.date)}</span><span class="tl-type">${esc(h.type)}</span><p>${esc(h.text)}</p></li>`).join('') : '<li class="muted">Aucun échange enregistré.</li>'}</ul></div>
  </div>`;
  return modal({
    title: contactName(c), wide: true, body,
    onOpen: (root, close) => root.addEventListener('click', e => { const a = e.target.closest('[data-edit-contract]'); if (a) { e.preventDefault(); close(); editContract(a.dataset.editContract); } }),
    actions: [
      { label: 'Créer un contrat', icon: 'briefcase', onClick: async close => { close(); await editContract(null, { contactId: id }); } },
      { label: 'Ajouter un échange', icon: 'message', onClick: async close => { close(); await logExchange(id); } },
      { label: 'Modifier', kind: 'primary', icon: 'edit', onClick: async close => { close(); await editContact(id); } },
    ],
  });
}

// ---------- Contrats et échéanciers ----------
export async function editContract(id = null, preset = {}) {
  const existing = id ? S().contracts.find(k => k.id === id) : null;
  const k = existing || { ...preset };
  const contact = contactById(S(), k.contactId);
  const offer = offerById(S(), k.offerId || (contact && contact.offerId));
  const d = {
    offerId: k.offerId || (offer && offer.id) || '', amountHT: k.amountHT ?? (contact && contact.amount) ?? (offer && offer.priceHT) ?? null,
    tvaRate: k.tvaRate ?? (offer ? offer.tvaRate : S().settings.tva.defaultRate), signDate: k.signDate || today(), startDate: k.startDate || today(),
    endDate: k.endDate || (offer && offer.durationMonths ? addDays(addMonths(k.startDate || today(), offer.durationMonths), -1) : ''),
    paymentMode: k.paymentMode || (offer && offer.paymentMode) || 'mensuel', installmentsCount: k.installmentsCount ?? (offer && (offer.installments || offer.durationMonths)) ?? 1,
    sessionsPlanned: k.sessionsPlanned ?? (offer && offer.sessions) ?? null, sessionsDone: k.sessionsDone ?? 0, nextSession: k.nextSession || '', status: k.status || 'en_cours', groupName: k.groupName || '', notes: k.notes || '', hoursPerMonth: k.hoursPerMonth ?? null,
  };
  const contactSel = existing || preset.contactId ? '' : field({ name: 'contactId', label: 'Client', type: 'select', required: true, full: true, options: S().contacts.filter(c => !c.deletedAt).map(c => ({ value: c.id, label: contactName(c) + (c.company ? ` (${c.company})` : '') })), hint: 'Pour un nouveau client, créez d\'abord le contact dans le CRM ou via « Nouveau ».' });
  const locked = existing && (existing.installments || []).some(i => i.paidAt || i.invoicedAt);
  const body = `${contact ? `<p class="lead-in">Client : <strong>${esc(contactName(contact))}</strong>${contact.company ? ` (${esc(contact.company)})` : ''}</p>` : ''}${contactSel ? `<div class="form-grid">${contactSel}</div>` : ''}
    ${fields([
      { name: 'offerId', label: 'Offre souscrite', type: 'select', required: true, options: offersOpts(true), value: d.offerId },
      { name: 'amountHT', label: 'Montant du contrat HT', type: 'money', required: true, value: d.amountHT },
      { name: 'tvaRate', label: 'Taux de TVA', type: 'percent', value: d.tvaRate },
      { name: 'signDate', label: 'Date de signature', type: 'date', required: true, value: d.signDate },
      { name: 'startDate', label: 'Date de démarrage', type: 'date', required: true, value: d.startDate },
      { name: 'endDate', label: 'Date de fin', type: 'date', value: d.endDate, hint: 'Calculée selon la durée de l\'offre, modifiable' },
      { name: 'paymentMode', label: 'Modalités de paiement', type: 'select', empty: false, options: PAYMENT_MODES.map(p => ({ value: p.id, label: p.label })), value: d.paymentMode },
      { name: 'installmentsCount', label: 'Nombre d\'échéances', type: 'number', value: d.installmentsCount, hint: locked ? 'Échéancier déjà facturé ou encaissé : modifiez-le via « Échéancier »' : 'Échéances mensuelles à partir du démarrage' },
      { name: 'status', label: 'Statut', type: 'select', empty: false, options: CONTRACT_STATUS.map(s => ({ value: s.id, label: s.label })), value: d.status },
      { name: 'sessionsPlanned', label: 'Séances prévues', type: 'number', value: d.sessionsPlanned },
      { name: 'sessionsDone', label: 'Séances réalisées', type: 'number', value: d.sessionsDone },
      { name: 'nextSession', label: 'Prochaine séance', type: 'date', value: d.nextSession },
      { name: 'groupName', label: 'Groupe (coaching collectif)', value: d.groupName, placeholder: 'Ex. : Pépites printemps 2027' },
      { name: 'hoursPerMonth', label: 'Heures par mois (si différent de l\'offre)', type: 'number', value: d.hoursPerMonth },
      { name: 'notes', label: 'Notes importantes', type: 'textarea', full: true, rows: 2, value: d.notes },
    ])}`;
  return modal({
    title: existing ? 'Modifier le contrat' : 'Nouveau contrat', wide: true, body,
    onOpen: root => {
      const sel = root.querySelector('[name=offerId]');
      sel.addEventListener('change', () => {
        const o = offerById(S(), sel.value); if (!o) return;
        const set = (n, v) => { const el = root.querySelector(`[name=${n}]`); if (el && (v !== null && v !== undefined)) el.value = String(v).replace('.', ','); };
        if (!root.querySelector('[name=amountHT]').value) set('amountHT', o.priceHT);
        set('tvaRate', o.tvaRate); if (o.sessions) set('sessionsPlanned', o.sessions); set('paymentMode', o.paymentMode); if (o.installments || o.durationMonths) set('installmentsCount', o.installments || o.durationMonths);
        const st = root.querySelector('[name=startDate]').value; if (st && o.durationMonths) root.querySelector('[name=endDate]').value = addDays(addMonths(st, o.durationMonths), -1);
      });
      root.querySelector('[name=startDate]').addEventListener('change', e => { const o = offerById(S(), sel.value); if (o && o.durationMonths && e.target.value) root.querySelector('[name=endDate]').value = addDays(addMonths(e.target.value, o.durationMonths), -1); });
    },
    actions: [
      ...(existing ? [{ label: 'Supprimer', kind: 'ghost-danger', icon: 'trash', onClick: async close => { if (await softDelete('contracts', existing.id, 'ce contrat')) close(null); } }] : []),
      ...(existing ? [{ label: 'Échéancier', icon: 'calendar', onClick: async close => { close(); await editSchedule(existing.id); } }] : []),
      { label: 'Annuler', value: null },
      { label: 'Enregistrer', kind: 'primary', icon: 'check', onClick: async (close, root) => {
        const v = readForm(root, {
          amountHT: x => (!(x > 0) ? 'Montant obligatoire et positif' : null),
          endDate: (x, o) => (x && o.startDate && x < o.startDate ? 'La fin doit être après le démarrage' : null),
          installmentsCount: (x, o) => (o.paymentMode !== 'comptant' && o.paymentMode !== 'personnalise' && !(x >= 1 && x <= 60) ? 'Entre 1 et 60 échéances' : null),
          sessionsDone: (x, o) => (x !== null && o.sessionsPlanned !== null && x > o.sessionsPlanned ? 'Supérieur aux séances prévues' : null),
        });
        if (v.tvaRate === null) v.tvaRate = 0;
        const cid = (existing && existing.contactId) || preset.contactId || v.contactId;
        let savedId = existing && existing.id;
        await store.update(st => {
          let t = existing ? st.contracts.find(x => x.id === existing.id) : null;
          const regen = !t || (!(t.installments || []).some(i => i.paidAt || i.invoicedAt) && (t.amountHT !== v.amountHT || t.startDate !== v.startDate || t.paymentMode !== v.paymentMode || t.installmentsCount !== v.installmentsCount || t.tvaRate !== v.tvaRate));
          if (!t) { t = { id: uid('ctr'), createdAt: now(), contactId: cid, installments: [] }; st.contracts.push(t); savedId = t.id; }
          delete v.contactId;
          Object.assign(t, v, { updatedAt: now() });
          if (regen && v.paymentMode !== 'personnalise') t.installments = buildInstallments({ amountHT: v.amountHT, tvaRate: v.tvaRate, startDate: v.startDate, mode: v.paymentMode, count: v.installmentsCount });
          else if (regen && !t.installments.length) t.installments = buildInstallments({ amountHT: v.amountHT, tvaRate: v.tvaRate, startDate: v.startDate, mode: 'comptant' });
          const c = st.contacts.find(x => x.id === cid);
          if (c && c.stage !== 'signe') { const prev = c.stage; setStage(c, 'signe', v.signDate || today()); c.history = c.history || []; c.history.push({ id: uid('h'), date: today(), type: 'Étape', text: `${stageLabel(prev)} → Signé (contrat créé)` }); }
          if (c && !c.offerId) c.offerId = v.offerId;
        });
        close(savedId); toast('Contrat enregistré. Chiffre d\'affaires et prévisionnel mis à jour.', 'success');
        if (v.paymentMode === 'personnalise' && !existing) await editSchedule(savedId);
      } },
    ],
  });
}

export async function editSchedule(contractId) {
  const k = S().contracts.find(x => x.id === contractId); if (!k) return;
  let rows = JSON.parse(JSON.stringify(k.installments || []));
  const render = () => {
    const total = round2(sum(rows, r => num(r.amountHT) || 0)); const diff = round2(total - k.amountHT);
    return `<p class="lead-in">${esc(contactName(contactById(S(), k.contactId)))} · contrat de ${eur(k.amountHT, true)} HT · TVA ${k.tvaRate} %</p>
    <table class="table compact sched"><thead><tr><th>Échéance</th><th>Montant HT</th><th>TTC</th><th>Facturée le</th><th>N° facture</th><th>Encaissée le</th><th>Montant encaissé TTC</th><th></th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr data-i="${i}"><td><input type="date" data-k="dueDate" value="${esc(r.dueDate)}"></td><td><input type="text" inputmode="decimal" data-k="amountHT" value="${String(r.amountHT ?? '').replace('.', ',')}"></td><td class="num">${eur(ttc(num(r.amountHT) || 0, r.tvaRate ?? k.tvaRate), true)}</td><td><input type="date" data-k="invoicedAt" value="${esc(r.invoicedAt || '')}"></td><td><input type="text" data-k="invoiceRef" value="${esc(r.invoiceRef || '')}"></td><td><input type="date" data-k="paidAt" value="${esc(r.paidAt || '')}"></td><td><input type="text" inputmode="decimal" data-k="paidTTC" value="${r.paidTTC === null || r.paidTTC === undefined ? '' : String(r.paidTTC).replace('.', ',')}" placeholder="auto"></td><td><button class="icon-btn" data-del="${i}" aria-label="Supprimer l'échéance">${icon('trash', 16)}</button></td></tr>`).join('')}
    </tbody></table>
    <div class="sched-foot"><button class="btn" data-add>${icon('plus', 16)}Ajouter une échéance</button><span class="${Math.abs(diff) > 0.01 ? 'warn-text' : 'ok-text'}">Total des échéances : ${eur(total, true)} HT ${Math.abs(diff) > 0.01 ? `(écart de ${eur(diff, true)} avec le contrat)` : '(conforme au contrat)'}</span></div>`;
  };
  const sync = root => root.querySelectorAll('tr[data-i]').forEach(tr => { const r = rows[Number(tr.dataset.i)]; tr.querySelectorAll('[data-k]').forEach(inp => { const key = inp.dataset.k; r[key] = ['amountHT', 'paidTTC'].includes(key) ? (inp.value.trim() === '' ? null : inp.value) : (inp.value || null); }); });
  return modal({
    title: 'Échéancier et encaissements', wide: true, body: `<div id="sched">${render()}</div>`,
    onOpen: root => {
      root.addEventListener('click', e => {
        if (e.target.closest('[data-add]')) { sync(root); const last = rows[rows.length - 1]; rows.push({ id: uid('ech'), dueDate: last ? addMonths(last.dueDate, 1) : (k.startDate || today()), amountHT: 0, tvaRate: k.tvaRate, invoicedAt: null, invoiceRef: '', paidAt: null, paidTTC: null }); root.querySelector('#sched').innerHTML = render(); }
        const d = e.target.closest('[data-del]'); if (d) { sync(root); rows.splice(Number(d.dataset.del), 1); root.querySelector('#sched').innerHTML = render(); }
      });
      root.addEventListener('change', () => { sync(root); const sc = root.querySelector('#sched'); const pos = document.activeElement && document.activeElement.dataset ? [document.activeElement.closest('tr')?.dataset.i, document.activeElement.dataset.k] : null; sc.innerHTML = render(); if (pos && pos[0] !== undefined) sc.querySelector(`tr[data-i="${pos[0]}"] [data-k="${pos[1]}"]`)?.focus(); });
    },
    actions: [{ label: 'Annuler', value: null }, { label: 'Enregistrer l\'échéancier', kind: 'primary', icon: 'check', onClick: async (close, root) => {
      sync(root);
      const errs = [];
      const clean = rows.map((r, i) => {
        const a = num(r.amountHT); const p = r.paidTTC === null || r.paidTTC === '' ? null : num(r.paidTTC);
        if (!r.dueDate) errs.push(`Ligne ${i + 1} : date d'échéance manquante`);
        if (a === null || a < 0) errs.push(`Ligne ${i + 1} : montant HT invalide`);
        if (r.paidTTC && p === null) errs.push(`Ligne ${i + 1} : montant encaissé invalide`);
        return { ...r, amountHT: a, paidTTC: r.paidAt ? (p ?? ttc(a, r.tvaRate ?? k.tvaRate)) : null, tvaRate: r.tvaRate ?? k.tvaRate };
      });
      if (errs.length) throw new Error(errs.join(' · '));
      clean.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      await store.update(st => { const t = st.contracts.find(x => x.id === contractId); t.installments = clean; t.updatedAt = now(); });
      close(true); toast('Échéancier enregistré.', 'success');
    } }],
  });
}

export async function markPaid(contractId, instId) {
  const k = S().contracts.find(x => x.id === contractId); const i = k && k.installments.find(x => x.id === instId); if (!i) return;
  return modal({
    title: 'Enregistrer un encaissement',
    body: `<p class="lead-in">${esc(contactName(contactById(S(), k.contactId)))} · échéance du ${frDate(i.dueDate)} · ${eur(i.amountHT, true)} HT</p>` + fields([
      { name: 'paidAt', label: 'Date d\'encaissement', type: 'date', required: true, value: today() },
      { name: 'paidTTC', label: 'Montant encaissé TTC', type: 'money', required: true, value: installmentTTC({ ...i, tvaRate: i.tvaRate ?? k.tvaRate }) },
      { name: 'invoicedAt', label: 'Date de facture', type: 'date', value: i.invoicedAt || i.dueDate },
      { name: 'invoiceRef', label: 'N° de facture', value: i.invoiceRef },
    ]),
    actions: [{ label: 'Annuler', value: null }, { label: 'Valider l\'encaissement', kind: 'primary', icon: 'check', onClick: async (close, root) => {
      const v = readForm(root, { paidTTC: x => (!(x > 0) ? 'Montant obligatoire' : null) });
      await store.update(st => { const t = st.contracts.find(x => x.id === contractId).installments.find(x => x.id === instId); Object.assign(t, v); });
      close(true); toast('Encaissement enregistré : trésorerie et indicateurs mis à jour.', 'success');
    } }],
  });
}
export async function markInvoiced(contractId, instId) {
  const k = S().contracts.find(x => x.id === contractId); const i = k && k.installments.find(x => x.id === instId); if (!i) return;
  return modal({
    title: 'Marquer comme facturée', body: fields([{ name: 'invoicedAt', label: 'Date de facture', type: 'date', required: true, value: today() }, { name: 'invoiceRef', label: 'N° de facture', value: i.invoiceRef }]),
    actions: [{ label: 'Annuler', value: null }, { label: 'Valider', kind: 'primary', onClick: async (close, root) => { const v = readForm(root); await store.update(st => { Object.assign(st.contracts.find(x => x.id === contractId).installments.find(x => x.id === instId), v); }); close(true); toast('Facturation enregistrée.', 'success'); } }],
  });
}

// ---------- Charges, mouvements ----------
export async function editExpense(id = null, recurring = false) {
  const coll = recurring ? 'recurring' : 'expenses';
  const e = id ? S()[coll].find(x => x.id === id) : {};
  const cats = S().settings.expenseCategories;
  const list = recurring ? [
    { name: 'label', label: 'Intitulé', required: true, value: e.label, full: true },
    { name: 'category', label: 'Catégorie', type: 'select', options: cats, value: e.category, required: true },
    { name: 'kind', label: 'Nature', type: 'select', empty: false, options: [{ value: 'fixe', label: 'Charge fixe' }, { value: 'variable', label: 'Charge variable' }], value: e.kind || 'fixe' },
    { name: 'amountTTC', label: 'Montant TTC', type: 'money', required: true, value: e.amountTTC },
    { name: 'tvaRate', label: 'TVA récupérable', type: 'percent', value: e.tvaRate ?? 20, hint: '0 si pas de TVA (assurance, banque...)' },
    { name: 'frequency', label: 'Fréquence', type: 'select', empty: false, options: [{ value: 'mensuel', label: 'Mensuelle' }, { value: 'trimestriel', label: 'Trimestrielle' }, { value: 'annuel', label: 'Annuelle' }], value: e.frequency || 'mensuel' },
    { name: 'startDate', label: 'Première échéance', type: 'date', required: true, value: e.startDate || today() },
    { name: 'endDate', label: 'Dernière échéance (facultatif)', type: 'date', value: e.endDate },
  ] : [
    { name: 'date', label: 'Date de paiement', type: 'date', required: true, value: e.date || today() },
    { name: 'label', label: 'Intitulé', required: true, value: e.label },
    { name: 'category', label: 'Catégorie', type: 'select', options: cats, value: e.category, required: true },
    { name: 'kind', label: 'Nature', type: 'select', empty: false, options: [{ value: 'variable', label: 'Charge variable' }, { value: 'fixe', label: 'Charge fixe' }], value: e.kind || 'variable' },
    { name: 'amountTTC', label: 'Montant TTC payé', type: 'money', required: true, value: e.amountTTC },
    { name: 'tvaRate', label: 'TVA récupérable', type: 'percent', value: e.tvaRate ?? 20 },
    { name: 'notes', label: 'Notes', full: true, value: e.notes },
  ];
  return modal({
    title: id ? 'Modifier la charge' : recurring ? 'Nouvelle charge récurrente' : 'Nouvelle dépense', body: fields(list),
    actions: [
      ...(id ? [{ label: 'Supprimer', kind: 'ghost-danger', icon: 'trash', onClick: async close => { if (await softDelete(coll, id, e.label)) close(null); } }] : []),
      { label: 'Annuler', value: null }, { label: 'Enregistrer', kind: 'primary', icon: 'check', onClick: async (close, root) => {
        const v = readForm(root, { amountTTC: x => (!(x > 0) ? 'Montant obligatoire' : null), endDate: (x, o) => (x && o.startDate && x < o.startDate ? 'Doit être après la première échéance' : null) });
        if (v.tvaRate === null) v.tvaRate = 0;
        await store.update(st => { let t = id ? st[coll].find(x => x.id === id) : null; if (!t) { t = { id: uid(recurring ? 'rec' : 'dep'), createdAt: now() }; st[coll].push(t); } Object.assign(t, v, { updatedAt: now() }); });
        close(true); toast('Charge enregistrée.', 'success');
      } }],
  });
}

export async function editMovement(id = null, preset = {}) {
  const m = id ? S().movements.find(x => x.id === id) : { ...preset };
  return modal({
    title: id ? 'Modifier le mouvement' : 'Nouveau mouvement de trésorerie',
    body: fields([
      { name: 'kind', label: 'Type', type: 'select', required: true, options: MOVEMENT_KINDS.map(k => ({ value: k.id, label: k.label })), value: m.kind },
      { name: 'status', label: 'Statut', type: 'select', empty: false, options: [{ value: 'reel', label: 'Réel (déjà payé ou reçu)' }, { value: 'prevu', label: 'Prévisionnel (à venir)' }], value: m.status || 'reel' },
      { name: 'date', label: 'Date', type: 'date', required: true, value: m.date || today() },
      { name: 'amount', label: 'Montant', type: 'money', required: true, value: m.amount },
      { name: 'label', label: 'Libellé', full: true, value: m.label, placeholder: 'Ex. : échéance URSSAF mars' },
    ]) + '<p class="hint">Les prélèvements personnels sont des sorties de trésorerie, jamais des charges professionnelles. Les cotisations URSSAF sont déduites du résultat estimé.</p>',
    actions: [
      ...(id ? [{ label: 'Supprimer', kind: 'ghost-danger', icon: 'trash', onClick: async close => { if (await softDelete('movements', id, m.label || 'ce mouvement')) close(null); } }] : []),
      { label: 'Annuler', value: null }, { label: 'Enregistrer', kind: 'primary', icon: 'check', onClick: async (close, root) => {
        const v = readForm(root, { amount: x => (!(x > 0) ? 'Montant obligatoire' : null) });
        await store.update(st => { let t = id ? st.movements.find(x => x.id === id) : null; if (!t) { t = { id: uid('mvt'), createdAt: now() }; st.movements.push(t); } Object.assign(t, v, { updatedAt: now() }); });
        close(true); toast('Mouvement enregistré.', 'success');
      } }],
  });
}

// ---------- Actions ----------
export async function editAction(id = null, preset = {}) {
  const a = id ? S().actions.find(x => x.id === id) : { ...preset };
  return modal({
    title: id ? 'Modifier l\'action' : 'Nouvelle action',
    body: fields([
      { name: 'title', label: 'Intitulé', required: true, full: true, value: a.title },
      { name: 'category', label: 'Catégorie', type: 'select', empty: false, options: ACTION_CATEGORIES.map(c => ({ value: c.id, label: c.label })), value: a.category || 'acquisition' },
      { name: 'dueDate', label: 'Date limite', type: 'date', value: a.dueDate || today() },
      { name: 'priority', label: 'Priorité', type: 'select', empty: false, options: [{ value: '3', label: 'Haute' }, { value: '2', label: 'Moyenne' }, { value: '1', label: 'Basse' }], value: String(a.priority || 2) },
      { name: 'impact', label: 'Impact attendu', type: 'select', empty: false, options: [{ value: '3', label: 'Fort' }, { value: '2', label: 'Moyen' }, { value: '1', label: 'Faible' }], value: String(a.impact || 2) },
      { name: 'estMinutes', label: 'Temps estimé (minutes)', type: 'number', value: a.estMinutes },
      { name: 'status', label: 'Statut', type: 'select', empty: false, options: [{ value: 'a_faire', label: 'À faire' }, { value: 'en_cours', label: 'En cours' }, { value: 'fait', label: 'Fait' }], value: a.status || 'a_faire' },
      { name: 'objective', label: 'Objectif associé', full: true, value: a.objective, placeholder: 'Ex. : 5 leads par semaine' },
    ]),
    actions: [
      ...(id ? [{ label: 'Supprimer', kind: 'ghost-danger', icon: 'trash', onClick: async close => { if (await softDelete('actions', id, a.title)) close(null); } }] : []),
      { label: 'Annuler', value: null }, { label: 'Enregistrer', kind: 'primary', icon: 'check', onClick: async (close, root) => {
        const v = readForm(root); v.priority = Number(v.priority); v.impact = Number(v.impact);
        await store.update(st => { let t = id ? st.actions.find(x => x.id === id) : null; if (!t) { t = { id: uid('act'), createdAt: now(), source: preset.source || null }; st.actions.push(t); } Object.assign(t, v, { updatedAt: now(), doneAt: v.status === 'fait' ? (t.doneAt || today()) : null }); });
        close(true); toast('Action enregistrée.', 'success');
      } }],
  });
}

export { badge };
