// Formulaires partagés entre les espaces : contacts, échanges, contrats, échéanciers, charges, mouvements, actions.
import { stagePill, sourceTag } from './pictos.js';
import { store } from './store.js';
import { modal, fields, field, readForm, confirmDialog, toast, badge } from './ui.js';
import { esc, uid, today, addMonths, addDays, eur, frDate, ttc, round2, sum, num } from './util.js';
import { STAGES, OPEN_STAGES, FUNNEL, EARLY_STEPS, COLUMNS, columnOf, MATURITY, PAYMENT_MODES, CONTRACT_STATUS, ACTION_CATEGORIES, MOVEMENT_KINDS, stageLabel, ACTIVITIES, activityLabel, OPPORTUNITY_KINDS, oppKindLabel, RELATION_STATUS, relationLabel } from './schema.js';
import * as C from './calc.js';
import { setStage, buildInstallments, offerById, contactById, contactName, lastExchange, installmentTTC, contractStatus } from './calc.js';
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
    if (collection === 'contacts') {
      st.contracts.forEach(k => { if (k.contactId === id && !k.deletedAt) { k.deletedAt = now(); k.deletedWithContact = true; } });
      (st.opportunities || []).forEach(o => { if (o.contactId === id && !o.deletedAt) { o.deletedAt = now(); o.deletedWithContact = true; } });
    }
  });
  toast('Élément placé dans la corbeille.', 'success');
  return true;
}

// ---------- Contacts et opportunités ----------
// Depuis la version 2.0 : le contact porte la relation (coordonnées, source, prochaine action),
// chaque affaire (nouvelle, renouvellement, extension) est une opportunité avec son étape, son offre et son montant.
const activityOpts = () => ACTIVITIES.map(a => ({ value: a.id, label: a.label }));
function openOppsOf(st, contactId) { return C.oppsOf(st, contactId).filter(C.isOpenOpp); }

// Cases « premiers pas » partagées par les fiches et la fenêtre d'avancement
function stepChecks(o, prefix = '') {
  const on = C.stepsOf(o && o.stage ? o : null);
  return `<div class="step-checks"><span class="step-title">Déjà fait avec ce contact</span>${EARLY_STEPS.map(x => { const d = on[x.id] && o.stageDates && o.stageDates[x.id]; return field({ name: `${prefix}st_${x.id}`, label: x.label + (d ? ` (${frDate(d)})` : ''), type: 'checkbox', value: on[x.id] }); }).join('')}</div>`;
}
// Retire les cases des valeurs lues et en déduit l'étape à enregistrer
function takeSteps(v) {
  const steps = {}; for (const x of EARLY_STEPS) { steps[x.id] = !!v['st_' + x.id]; delete v['st_' + x.id]; }
  if (v.stage === 'identifie') v.stage = C.furthestStep(steps);
  return steps;
}
// Fenêtre à cocher d'un contact encore en « Contact identifié »
export async function editSteps(key) {
  const op = key.startsWith('c:') ? null : C.oppById(S(), key);
  const c = contactById(S(), op ? op.contactId : key.slice(2)); if (!c) return;
  const had = C.stepsOf(op); const rdv = had.rdv_planifie ? c.nextActionDate : null;
  return modal({
    title: `Où en êtes-vous avec ${contactName(c)} ?`,
    body: `<p class="muted small">Cochez ce qui est fait, dans l'ordre que vous voulez.</p>${stepChecks(op)}<div class="rdv-date">${fields([{ name: 'rdvDate', label: 'Date du rendez-vous', type: 'date', value: rdv, hint: 'Facultatif : ajoutée à vos échéances' }])}</div><p class="small muted">Une fois le rendez-vous passé, changez l'étape en « Rendez-vous réalisé ».</p>`,
    onOpen: root => { const box = root.querySelector('[name=st_rdv_planifie]'); const t = () => { root.querySelector('.rdv-date').hidden = !box.checked; }; t(); box.addEventListener('change', t); },
    actions: [{ label: 'Annuler', value: null }, { label: 'Enregistrer', kind: 'primary', icon: 'check', onClick: async (close, root) => {
      const v = readForm(root); const steps = takeSteps(v); const any = Object.values(steps).some(Boolean);
      if (!op && !any) return close(null);
      const changed = EARLY_STEPS.filter(x => steps[x.id] !== had[x.id]);
      await store.update(st => {
        const t = st.contacts.find(x => x.id === c.id); const o = op ? st.opportunities.find(x => x.id === op.id) : newOpp(st, t);
        C.applySteps(o, steps, today()); o.updatedAt = now(); t.updatedAt = now();
        if (steps.rdv_planifie && v.rdvDate && v.rdvDate !== rdv) { t.nextAction = 'RDV découverte'; t.nextActionDate = v.rdvDate; }
        if (changed.length) { t.history = t.history || []; t.history.push({ id: uid('h'), date: today(), type: 'Étape', text: changed.map(x => `${x.label} : ${steps[x.id] ? 'fait' : 'décoché'}`).join(', ') }); }
      });
      close(true); toast(`${contactName(c)} : avancement enregistré.`, 'success');
    } }],
  });
}

export function contactFields(c = {}, o = null, compact = false, multi = 0) {
  const s = S().settings;
  const main = [
    { name: 'firstName', label: 'Prénom', value: c.firstName },
    { name: 'lastName', label: 'Nom', value: c.lastName },
    { name: 'company', label: 'Entreprise', value: c.company },
    { name: 'source', label: 'Source d\'acquisition', type: 'select', options: s.sources, value: c.source },
    { name: 'direction', label: 'Qui a initié le contact ?', type: 'select', empty: false, options: [{ value: 'sortant', label: 'Moi (prospection)' }, { value: 'entrant', label: 'Le contact (lead entrant)' }], value: c.direction || 'sortant' },
    { name: 'nextAction', label: 'Prochaine action', value: c.nextAction, placeholder: 'Ex. : envoyer la proposition' },
    { name: 'nextActionDate', label: 'Date de relance ou de RDV', type: 'date', value: c.nextActionDate },
  ];
  const opp = multi > 1 ? `<p class="hint">${icon('info', 14)} Ce contact a ${multi} affaires en cours : modifiez-les depuis sa fiche.</p>` : `<h4 class="form-sub">${icon('target', 15)} Affaire en cours</h4>` + fields([
    { name: 'o_stage', label: 'Étape', type: 'select', empty: false, options: COLUMNS.map(x => ({ value: x.id, label: x.label })), value: columnOf((o && o.stage) || 'identifie') },
    { name: 'o_offerId', label: 'Offre envisagée', type: 'select', options: offersOpts(), value: o && o.offerId },
    { name: 'o_amount', label: 'Montant potentiel HT', type: 'money', value: o && o.amount, hint: 'Vide = prix de l\'offre' },
    { name: 'o_probability', label: 'Probabilité de signature', type: 'percent', value: o && o.probability, hint: 'Vide = probabilité par défaut de l\'étape' },
    { name: 'o_expectedSignDate', label: 'Signature espérée le', type: 'date', value: o && o.expectedSignDate, hint: 'Vide = estimée avec le cycle de vente' },
  ]) + stepChecks(o, 'o_');
  const more = [
    { name: 'sector', label: 'Secteur d\'activité du contact', value: c.sector },
    { name: 'email', label: 'Email', type: 'email', value: c.email },
    { name: 'phone', label: 'Téléphone', type: 'tel', value: c.phone },
    { name: 'firstContactDate', label: 'Date du premier contact', type: 'date', value: c.firstContactDate || today(), required: true },
    { name: 'maturity', label: 'Niveau de maturité', type: 'select', options: MATURITY, value: c.maturity },
    { name: 'relationStatus', label: 'Situation de la relation', type: 'select', options: RELATION_STATUS.map(r => ({ value: r.id, label: r.label })), value: c.relationStatus, emptyLabel: 'Aucune précision' },
    { name: 'reactivationDate', label: 'Date de réactivation', type: 'date', value: c.reactivationDate, hint: 'Pour un contact « À réactiver »' },
    { name: 'need', label: 'Besoin identifié', type: 'textarea', value: c.need, full: true, rows: 2 },
    { name: 'notes', label: 'Notes', type: 'textarea', value: c.notes, full: true, rows: 2 },
  ];
  return fields(main) + opp + `<details class="more" ${compact ? '' : 'open'}><summary>Coordonnées, situation et notes</summary>${fields(more)}</details>`;
}
const contactRules = { firstName: (v, o) => (!o.firstName && !o.lastName && !o.company) ? 'Indiquez au moins un nom, un prénom ou une entreprise' : null };

function dupWarning(values, selfId) {
  const n = x => String(x || '').trim().toLowerCase();
  return S().contacts.find(x => !x.deletedAt && x.id !== selfId && ((values.email && n(x.email) === n(values.email)) || (n(values.firstName + values.lastName) && n(x.firstName + x.lastName) === n(values.firstName + values.lastName) && n(x.company) === n(values.company))));
}

// Crée une opportunité (dans un brouillon d'état) avec les valeurs par défaut du contact
export function newOpp(st, contact, extra = {}) {
  const isClient = st.contracts.some(k => !k.deletedAt && k.contactId === contact.id && k.status !== 'annule');
  const o = { id: uid('opp'), contactId: contact.id, kind: isClient ? 'renouvellement' : 'nouvelle', offerId: null, activity: null, source: contact.source || '', stage: 'identifie', status: 'ouverte', amount: null, probability: null, expectedSignDate: null, expectedStartDate: null, paymentMode: null, installmentsCount: null, stageDates: {}, openedDate: today(), closedDate: null, lostReason: '', contractId: null, cohortId: null, notes: '', createdAt: now(), updatedAt: now(), ...extra };
  st.opportunities.push(o);
  return o;
}
function logStage(contact, prev, next, suffix = '') {
  contact.history = contact.history || [];
  contact.history.push({ id: uid('h'), date: today(), type: 'Étape', text: `${prev ? stageLabel(prev) + ' → ' : ''}${stageLabel(next)}${suffix}` });
}

export async function editContact(id = null, preset = {}) {
  const existing = id ? S().contacts.find(c => c.id === id) : null;
  const c = existing || { ...preset };
  const opens = existing ? openOppsOf(S(), existing.id) : [];
  const o = opens.length === 1 ? opens[0] : null;
  const presetOpp = !existing && preset.stage ? { stage: preset.stage } : null;
  return modal({
    title: existing ? `Modifier ${contactName(existing)}` : 'Nouveau contact', wide: true,
    body: contactFields(c, o || presetOpp, !existing, opens.length),
    actions: [
      ...(existing ? [{ label: 'Supprimer', kind: 'ghost-danger', icon: 'trash', onClick: async close => { if (await softDelete('contacts', existing.id, contactName(existing))) close(null); } }] : []),
      { label: 'Annuler', value: null },
      { label: 'Enregistrer', kind: 'primary', icon: 'check', onClick: async (close, root) => {
        const v = readForm(root, contactRules);
        const dup = dupWarning(v, existing && existing.id);
        if (dup && !root.dataset.dupOk) { root.dataset.dupOk = '1'; throw new Error(`Doublon possible : « ${contactName(dup)} » existe déjà. Cliquez à nouveau sur Enregistrer pour confirmer.`); }
        const ov = {}; for (const k of Object.keys(v)) if (k.startsWith('o_')) { ov[k.slice(2)] = v[k]; delete v[k]; }
        const steps = takeSteps(ov);
        let savedId = existing && existing.id; let wonOppId = null;
        await store.update(st => {
          let t = existing ? st.contacts.find(x => x.id === existing.id) : null;
          if (!t) { t = { id: uid('ct'), createdAt: now(), history: [] }; st.contacts.push(t); savedId = t.id; }
          Object.assign(t, v, { updatedAt: now() });
          if (opens.length > 1 || !('stage' in ov)) return;
          let op = o ? st.opportunities.find(x => x.id === o.id) : null;
          const wants = ov.stage !== 'identifie' || ov.offerId || C.filled(ov.amount) || C.filled(ov.probability) || ov.expectedSignDate;
          if (!op && !wants) return;
          if (!op) { op = newOpp(st, t, { openedDate: existing ? today() : (v.firstContactDate && v.firstContactDate < today() ? v.firstContactDate : today()) }); }
          const prev = op.stage;
          Object.assign(op, { offerId: ov.offerId || null, amount: ov.amount, probability: ov.probability, expectedSignDate: ov.expectedSignDate, updatedAt: now() });
          if (ov.stage !== prev || !o) {
            C.setStage(op, ov.stage, !o ? op.openedDate : today());
            if (o) logStage(t, prev, ov.stage);
            if (ov.stage === 'signe') wonOppId = op.id;
          }
          C.applySteps(op, steps, !o ? op.openedDate : today());
        });
        close(savedId);
        toast('Contact enregistré.', 'success');
        if (wonOppId) await offerContract(savedId, wonOppId);
      } },
    ],
  });
}

// Fiche d'une opportunité (affaire)
export async function editOpportunity(id = null, preset = {}) {
  const existing = id ? (S().opportunities || []).find(x => x.id === id) : null;
  const contact = contactById(S(), (existing || preset).contactId);
  if (!contact) return;
  const isClient = C.isClient(S(), contact);
  // Nouvelle affaire d'un client : offre et activité de son dernier contrat proposées par défaut
  const lastK = !existing && isClient ? C.liveContracts(S()).filter(k => k.contactId === contact.id).sort((a, b) => String(b.signDate || '').localeCompare(String(a.signDate || '')))[0] : null;
  const o = existing || { stage: 'identifie', kind: null, offerId: lastK ? lastK.offerId : null, activity: lastK ? lastK.activity || null : null, ...preset };
  const of = offerById(S(), o.offerId);
  const cohorts = C.live(S().cohorts || []);
  const body = `<p class="lead-in">Contact : <strong>${esc(contactName(contact))}</strong>${contact.company ? ` (${esc(contact.company)})` : ''}</p>` + fields([
    { name: 'kind', label: 'Type d\'affaire', type: 'select', empty: false, options: OPPORTUNITY_KINDS.map(k => ({ value: k.id, label: k.label })), value: o.kind || (isClient ? 'renouvellement' : 'nouvelle') },
    { name: 'stage', label: 'Étape', type: 'select', empty: false, options: COLUMNS.map(x => ({ value: x.id, label: x.label })), value: columnOf(o.stage || 'identifie') },
    { name: 'offerId', label: 'Offre envisagée', type: 'select', options: offersOpts(true), value: o.offerId },
    { name: 'activity', label: 'Activité', type: 'select', options: activityOpts(), value: o.activity, emptyLabel: `Selon l'offre${of ? ` (${activityLabel(of.activity)})` : ''}`, hint: 'À préciser si la vente ne suit pas le rattachement de l\'offre' },
    { name: 'source', label: 'Source de cette affaire', type: 'select', options: S().settings.sources, value: o.source ?? contact.source, hint: 'Un client peut revenir par un autre canal' },
    { name: 'amount', label: 'Montant potentiel HT', type: 'money', value: o.amount, hint: 'Vide = prix de l\'offre' },
    { name: 'probability', label: 'Probabilité de signature', type: 'percent', value: o.probability, hint: 'Vide = probabilité par défaut de l\'étape' },
    { name: 'openedDate', label: 'Ouverte le', type: 'date', required: true, value: o.openedDate || today() },
    { name: 'expectedSignDate', label: 'Signature espérée le', type: 'date', value: o.expectedSignDate, hint: 'Vide = estimée avec le cycle de vente' },
    { name: 'expectedStartDate', label: 'Démarrage espéré le', type: 'date', value: o.expectedStartDate, hint: 'Vide = signature + délai de démarrage' },
    ...(cohorts.length ? [{ name: 'cohortId', label: 'Cohorte Les Pépites visée', type: 'select', options: cohorts.map(x => ({ value: x.id, label: x.name })), value: o.cohortId, emptyLabel: 'Aucune' }] : []),
    { name: 'lostReason', label: 'Raison si non signée', value: o.lostReason, placeholder: 'Ex. : budget, timing, choix d\'un autre prestataire' },
    { name: 'notes', label: 'Notes sur l\'affaire', type: 'textarea', full: true, rows: 2, value: o.notes },
  ]) + stepChecks(existing || preset);
  const hasContract = existing && existing.contractId && S().contracts.some(k => k.id === existing.contractId && !k.deletedAt);
  return modal({
    title: existing ? 'Modifier l\'opportunité' : 'Nouvelle opportunité', wide: true, body,
    actions: [
      ...(existing && !hasContract ? [{ label: 'Supprimer', kind: 'ghost-danger', icon: 'trash', onClick: async close => { if (await softDelete('opportunities', existing.id, 'cette opportunité')) close(null); } }] : []),
      { label: 'Annuler', value: null },
      { label: 'Enregistrer', kind: 'primary', icon: 'check', onClick: async (close, root) => {
        const v = readForm(root, { stage: x => (hasContract && x !== 'signe' ? 'Affaire liée à un contrat : elle reste « Signé »' : null) }); const steps = takeSteps(v);
        let savedId = existing && existing.id; let won = false;
        await store.update(st => {
          let t = existing ? st.opportunities.find(x => x.id === existing.id) : null;
          const ct = st.contacts.find(x => x.id === o.contactId);
          if (!t) { t = newOpp(st, ct, { openedDate: v.openedDate }); savedId = t.id; }
          const prev = existing ? t.stage : null;
          const stage = v.stage; delete v.stage;
          Object.assign(t, v, { activity: v.activity || null, cohortId: v.cohortId || null, updatedAt: now() });
          if (stage !== prev) { C.setStage(t, stage, existing ? today() : v.openedDate); if (existing) logStage(ct, prev, stage); won = stage === 'signe' && !t.contractId; }
          C.applySteps(t, steps, existing ? today() : v.openedDate);
        });
        close(savedId); toast('Opportunité enregistrée.', 'success');
        if (won) await offerContract(o.contactId, savedId);
      } },
    ],
  });
}

// Déplacement d'une carte du pipeline. key = identifiant d'opportunité, ou « c:<contact> » pour un contact sans affaire.
export async function moveCard(key, stage) {
  const st0 = S();
  const isContact = key.startsWith('c:');
  const contactId = isContact ? key.slice(2) : (C.oppById(st0, key) || {}).contactId;
  const c = contactById(st0, contactId); if (!c) return;
  const op0 = isContact ? null : C.oppById(st0, key);
  if (op0 && op0.stage === stage) return;
  // Retour en « Contact identifié » : les cases déjà cochées sont conservées
  if (op0 && op0.status === 'ouverte' && stage === 'identifie') { if (columnOf(op0.stage) === 'identifie') return; stage = C.furthestStep(C.stepsOf(op0)); }
  const client = !op0 && C.isClient(st0, c);
  if (!op0 && stage === (client ? 'signe' : 'identifie')) return;
  if (client && !OPEN_STAGES.includes(stage)) { toast('Ce client a un contrat : pour annuler, changez le statut de son contrat dans Clients.', 'error', 6000); return; }
  if (op0 && op0.contractId && op0.status === 'gagnee' && !OPEN_STAGES.includes(stage)) { toast('Cette affaire est liée à un contrat : modifiez le contrat (statut annulé) plutôt que l\'étape.', 'error', 6000); return; }
  let targetId = null; let created = false;
  await store.update(st => {
    const t = st.contacts.find(x => x.id === contactId);
    let op = op0 ? st.opportunities.find(x => x.id === op0.id) : null;
    // une affaire close que l'on remet dans le pipeline = nouvelle affaire (renouvellement, extension...)
    if (!op || (op.status !== 'ouverte' && OPEN_STAGES.includes(stage))) {
      op = newOpp(st, t, op ? { offerId: op.offerId, activity: op.activity } : {}); created = true;
    }
    const prev = created ? null : op.stage;
    C.setStage(op, stage, today()); op.updatedAt = now(); t.updatedAt = now();
    logStage(t, prev, stage, created ? (op.kind === 'nouvelle' ? ' (nouvelle opportunité)' : ` (${oppKindLabel(op.kind).toLowerCase()})`) : '');
    targetId = op.id;
  });
  toast(`${contactName(c)} : ${stageLabel(stage)}${created ? ' (opportunité créée)' : ''}`, 'success');
  if (stage === 'signe') await offerContract(contactId, targetId);
}
// Changement d'étape depuis la liste. Une affaire déjà close demande une précision, pour ne rien créer par surprise.
export async function changeStage(key, stage) {
  const op = key.startsWith('c:') ? null : C.oppById(S(), key);
  if (!op || op.status === 'ouverte' || op.stage === stage) return moveCard(key, stage);
  const name = esc(contactName(contactById(S(), op.contactId)));
  const k = op.contractId && S().contracts.find(x => x.id === op.contractId && !x.deletedAt);
  if (k && !OPEN_STAGES.includes(stage)) {
    const go = await confirmDialog({ title: 'Cette affaire a un contrat', text: `Pour annuler la signature de <strong>${name}</strong>, passez le statut de son contrat à « Annulé » : ses échéances non payées sortiront du chiffre d'affaires.`, confirmLabel: 'Ouvrir le contrat' });
    if (go) await editContract(k.id);
    return;
  }
  const choice = await modal({
    title: `${contactName(contactById(S(), op.contactId))} : ${stageLabel(stage)}`,
    body: `<p class="confirm-text">Cette affaire est actuellement « ${esc(stageLabel(op.stage))} ». ${k ? 'Elle est liée à un contrat, elle reste donc signée. Souhaitez-vous ouvrir une nouvelle affaire pour ce client ?' : 'S\'agit-il d\'une correction ou d\'une nouvelle affaire avec ce contact ?'}</p>`,
    actions: [{ label: 'Annuler', value: null }, ...(OPEN_STAGES.includes(stage) ? [{ label: 'Nouvelle affaire', kind: k ? 'primary' : '', value: 'new' }] : []), ...(k ? [] : [{ label: 'Corriger l\'étape', kind: 'primary', value: 'fix' }])],
  });
  if (choice === 'new') return moveCard(key, stage);
  if (choice !== 'fix') return;
  await store.update(st => {
    const o = st.opportunities.find(x => x.id === key); const prev = o.stage;
    // Une correction efface les étapes franchies par erreur, sinon elles fausseraient les taux de conversion
    const keep = ['reflexion', 'non_signe'].includes(stage) ? FUNNEL.indexOf('proposition') : FUNNEL.indexOf(stage);
    if (o.stageDates) FUNNEL.slice(keep + 1).forEach(x => { delete o.stageDates[x]; });
    if (o.stageDates && stage !== 'non_signe') delete o.stageDates.non_signe;
    if (stage === 'identifie') stage = C.furthestStep(C.stepsOf(o));
    C.setStage(o, stage, today()); o.updatedAt = now();
    logStage(st.contacts.find(x => x.id === o.contactId), prev, stage, ' (correction)');
  });
  toast(`Étape corrigée : ${stageLabel(stage)}.`, 'success');
  if (stage === 'signe') await offerContract(op.contactId, key);
}

// Changement de statut d'un contrat depuis la liste des clients
export async function changeContractStatus(id, status) {
  const k = S().contracts.find(x => x.id === id); if (!k || contractStatus(k) === status) return;
  const lab = x => (CONTRACT_STATUS.find(c => c.id === x) || {}).label || x;
  const eff = contractStatus({ ...k, status });
  if (eff !== status) {
    const go = await confirmDialog({ title: `Statut « ${lab(status)} » impossible avec ces dates`, text: `Le contrat va du ${frDate(k.startDate)}${k.endDate ? ` au ${frDate(k.endDate)}` : ''} : le cockpit le considère donc comme « ${esc(lab(eff))} ». Pour changer ce statut, modifiez les dates du contrat.`, confirmLabel: 'Ouvrir le contrat' });
    if (go) await editContract(id);
    return;
  }
  if (status === 'annule' || status === 'suspendu') {
    const due = round2(sum((k.installments || []).filter(i => !i.paidAt), i => Number(i.amountHT) || 0));
    const ok = await confirmDialog({ title: `Passer ce contrat en « ${lab(status)} »`, text: `Contrat de <strong>${esc(contactName(contactById(S(), k.contactId)))}</strong>. ${due ? `Ses échéances non soldées (${eur(due)} HT) ne compteront plus dans votre chiffre d'affaires sécurisé.` : 'Tout est déjà encaissé : le chiffre d\'affaires ne change pas.'} Vous pourrez revenir en arrière.`, confirmLabel: 'Confirmer', danger: status === 'annule' });
    if (!ok) return;
  }
  await store.update(st => { const t = st.contracts.find(x => x.id === id); t.status = status; t.updatedAt = now(); });
  toast(`Statut du contrat : ${lab(status)}.${['annule', 'termine'].includes(status) ? ' Pour le retrouver, cochez « Afficher les contrats terminés et annulés ».' : ''}`, 'success', 6000);
}
// Compatibilité : déplacement à partir d'un contact (son affaire principale)
export async function moveStage(contactId, stage) { const o = C.mainOpp(S(), contactId); return moveCard(o && o.status === 'ouverte' ? o.id : (o ? o.id : 'c:' + contactId), stage); }

// Après une signature : la vente est peut-être déjà saisie chez les clients. Sinon, il reste à indiquer montant et paiements.
async function offerContract(contactId, opportunityId = null) {
  const o = opportunityId && C.oppById(S(), opportunityId);
  if (o && o.contractId) return;
  const name = contactName(contactById(S(), contactId));
  const found = o ? C.matchingContracts(S(), contactId) : [];
  if (found.length) {
    const label = k => `${contactName(contactById(S(), k.contactId))} · ${(offerById(S(), k.offerId) || {}).name || 'Offre'} · ${eur(k.amountHT)} HT · signé le ${frDate(k.signDate)}`;
    const choice = await modal({
      title: `${name} : vente déjà enregistrée ?`,
      body: `<p class="confirm-text">Vos clients contiennent déjà ${found.length > 1 ? 'ces ventes' : 'cette vente'}. Est-ce la même ?</p>${found.length > 1 ? fields([{ name: 'k', label: 'Vente concernée', type: 'select', empty: false, full: true, options: found.map(k => ({ value: k.id, label: label(k) })), value: found[0].id }]) : `<p class="note"><strong>${esc(label(found[0]))}</strong></p>`}<p class="small muted">Si c'est la même, il n'y a rien à ressaisir et votre chiffre d'affaires ne change pas.</p>`,
      actions: [
        { label: 'Plus tard', value: null },
        { label: 'Non, c\'est une nouvelle vente', value: 'new' },
        { label: 'Oui, c\'est la même', kind: 'primary', icon: 'check', onClick: (close, root) => { const sel = root.querySelector('[name=k]'); close({ id: sel ? sel.value : found[0].id }); } },
      ],
    });
    if (choice && choice.id) { await linkToContract(opportunityId, choice.id); toast(`${name} : c'est relié à la vente déjà enregistrée.`, 'success'); return; }
    if (choice !== 'new') return;
  } else {
    const go = await modal({
      title: 'Félicitations pour cette signature',
      body: `<p class="confirm-text"><strong>${esc(name)}</strong> est maintenant « Signé ». Pour que cette vente compte dans votre chiffre d'affaires, indiquez son montant et ses dates de paiement.</p><p class="small muted">Aucun document n'est créé ni envoyé au client.</p>`,
      actions: [{ label: 'Plus tard', value: false }, { label: 'Indiquer le montant et les paiements', kind: 'primary', value: true }],
    });
    if (!go) return;
  }
  await editContract(null, { contactId, opportunityId });
}
// Relie une affaire signée à un contrat déjà saisi, sans compter la vente deux fois
async function linkToContract(oppId, contractId) {
  await store.update(st => {
    const o = st.opportunities.find(x => x.id === oppId); const k = st.contracts.find(x => x.id === contractId);
    const main = k.opportunityId && k.opportunityId !== o.id ? st.opportunities.find(x => x.id === k.opportunityId && !x.deletedAt) : null;
    o.updatedAt = now(); o.closedDate = k.signDate || o.closedDate;
    if (!main) { Object.assign(o, { contractId: k.id, amount: k.amountHT, offerId: k.offerId || o.offerId }); k.opportunityId = o.id; return; }
    if (main.contactId !== o.contactId) { Object.assign(o, { contractId: k.id, sameSaleAs: main.id }); return; }
    // Même client, même vente : une seule affaire est gardée, avec les dates les plus anciennes de son parcours
    main.stageDates = main.stageDates || {};
    for (const [x, d] of Object.entries(o.stageDates || {})) if (x !== 'signe' && x !== 'non_signe' && d && (!main.stageDates[x] || d < main.stageDates[x])) main.stageDates[x] = d;
    if (o.openedDate && (!main.openedDate || o.openedDate < main.openedDate)) main.openedDate = o.openedDate;
    main.notes = [main.notes, o.notes].filter(Boolean).join('\n'); main.updatedAt = now(); o.deletedAt = now();
  });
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
  const st = S();
  const c = st.contacts.find(x => x.id === id); if (!c) return;
  const ks = st.contracts.filter(k => !k.deletedAt && k.contactId === id);
  const opps = C.oppsOf(st, id);
  const hist = (c.history || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const info = (l, v) => v ? `<div class="kv"><span>${l}</span><b>${v}</b></div>` : '';
  const oppRow = o => { const of = offerById(st, o.offerId); return `<div class="opp-row">${stagePill(o.stage, stageLabel(o.stage))}<div class="opp-main"><strong>${esc(oppKindLabel(o.kind))}</strong><span class="small muted">${esc((of && of.name) || 'Offre à préciser')} · ${esc(activityLabel(C.oppActivity(st, o), true))}${o.source ? ' · ' + esc(o.source) : ''}</span></div><div class="opp-num"><b>${eur(C.oppAmount(st, o))}</b><span class="small muted">${o.status === 'ouverte' ? C.oppProba(st, o) + ' %' : frDate(o.closedDate)}</span></div><a href="#" data-edit-opp="${o.id}" class="icon-btn" title="Modifier l'opportunité">${icon('edit', 15)}</a></div>`; };
  const body = `<div class="detail-grid">
    <div>
      ${info('Entreprise', esc(c.company))}${info('Secteur', esc(c.sector))}${info('Email', c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '')}${info('Téléphone', esc(c.phone))}
      ${info('Source', sourceTag(c.source))}${info('Origine', c.direction === 'entrant' ? 'Lead entrant' : 'Prospection')}${info('Premier contact', frDate(c.firstContactDate))}${info('Dernier échange', frDate(lastExchange(c)))}
      ${info('Situation', esc(relationLabel(c.relationStatus)))}${info('Réactivation', frDate(c.reactivationDate))}${info('Maturité', esc(c.maturity))}
      ${info('Prochaine action', esc(c.nextAction))}${info('Date', frDate(c.nextActionDate))}
      ${c.need ? `<p class="note"><strong>Besoin :</strong> ${esc(c.need)}</p>` : ''}${c.notes ? `<p class="note"><strong>Notes :</strong> ${esc(c.notes)}</p>` : ''}
      <h4>Opportunités</h4>${opps.length ? opps.map(oppRow).join('') : '<p class="muted">Aucune opportunité : simple contact pour l\'instant.</p>'}
      <h4>Contrats</h4>${ks.length ? ks.map(k => `<div class="mini-row"><span>${esc((offerById(st, k.offerId) || {}).name || 'Offre')}</span><span>${eur(k.amountHT)} HT</span><a href="#" data-edit-contract="${k.id}">Ouvrir</a></div>`).join('') : '<p class="muted">Aucun contrat.</p>'}
    </div>
    <div><h4>Historique des échanges</h4><ul class="timeline">${hist.length ? hist.map(h => `<li><span class="tl-date">${frDate(h.date)}</span><span class="tl-type">${esc(h.type)}</span><p>${esc(h.text)}</p></li>`).join('') : '<li class="muted">Aucun échange enregistré.</li>'}</ul></div>
  </div>`;
  return modal({
    title: contactName(c), wide: true, body,
    onOpen: (root, close) => root.addEventListener('click', e => {
      const a = e.target.closest('[data-edit-contract]'); if (a) { e.preventDefault(); close(); editContract(a.dataset.editContract); return; }
      const b = e.target.closest('[data-edit-opp]'); if (b) { e.preventDefault(); close(); editOpportunity(b.dataset.editOpp); }
    }),
    actions: [
      { label: 'Nouvelle opportunité', icon: 'target', onClick: async close => { close(); await editOpportunity(null, { contactId: id }); } },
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
  const linkOpp = (preset.opportunityId && C.oppById(S(), preset.opportunityId)) || (existing && existing.opportunityId && C.oppById(S(), existing.opportunityId)) || (!existing && contact && openOppsOf(S(), contact.id)[0]) || null;
  const offer = offerById(S(), k.offerId || (linkOpp && linkOpp.offerId));
  const cohorts = C.live(S().cohorts || []);
  const d = {
    offerId: k.offerId || (offer && offer.id) || '', amountHT: k.amountHT ?? (linkOpp && C.filled(linkOpp.amount) ? Number(linkOpp.amount) : null) ?? (offer && offer.priceHT) ?? null,
    activity: k.activity ?? (linkOpp && linkOpp.activity) ?? '', cohortId: k.cohortId || (linkOpp && linkOpp.cohortId) || '',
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
      { name: 'activity', label: 'Activité', type: 'select', options: activityOpts(), value: d.activity, emptyLabel: `Selon l'offre${offer ? ` (${activityLabel(offer.activity)})` : ''}`, hint: 'Ex. : formation vendue à une indépendante = Activités complémentaires' },
      { name: 'cohortId', label: 'Cohorte Les Pépites', type: 'select', options: [...cohorts.map(x => ({ value: x.id, label: x.name })), { value: '__new', label: 'Nouvelle cohorte...' }], value: d.cohortId, emptyLabel: 'Aucune (pas un coaching collectif)' },
      { name: 'newCohort', label: 'Nom de la nouvelle cohorte', value: '', placeholder: 'Ex. : Pépites printemps' },
      { name: 'hoursPerMonth', label: 'Heures par mois (si différent de l\'offre)', type: 'number', value: d.hoursPerMonth },
      { name: 'notes', label: 'Notes importantes', type: 'textarea', full: true, rows: 2, value: d.notes },
    ])}`;
  return modal({
    title: existing ? 'Modifier le contrat' : 'Nouveau contrat', wide: true, body,
    onOpen: root => {
      const sel = root.querySelector('[name=offerId]');
      // Les champs « cohorte » ne s'affichent que pour l'activité Les Pépites
      const toggle = () => {
        const act = root.querySelector('[name=activity]').value || ((offerById(S(), sel.value) || {}).activity);
        const show = act === 'pepites';
        root.querySelector('[name=cohortId]').closest('.field').hidden = !show;
        root.querySelector('[name=newCohort]').closest('.field').hidden = !(show && root.querySelector('[name=cohortId]').value === '__new');
        if (!show) root.querySelector('[name=cohortId]').value = '';
      };
      toggle();
      root.querySelector('[name=activity]').addEventListener('change', toggle);
      root.querySelector('[name=cohortId]').addEventListener('change', toggle);
      sel.addEventListener('change', toggle);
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
        if (v.cohortId === '__new' && !String(v.newCohort || '').trim()) throw new Error('Indiquez le nom de la nouvelle cohorte.');
        const cid = (existing && existing.contactId) || preset.contactId || v.contactId;
        let savedId = existing && existing.id;
        await store.update(st => {
          let t = existing ? st.contracts.find(x => x.id === existing.id) : null;
          const regen = !t || (!(t.installments || []).some(i => i.paidAt || i.invoicedAt || (i.payments || []).length) && (t.amountHT !== v.amountHT || t.startDate !== v.startDate || t.paymentMode !== v.paymentMode || t.installmentsCount !== v.installmentsCount || t.tvaRate !== v.tvaRate));
          if (!t) { t = { id: uid('ctr'), createdAt: now(), contactId: cid, installments: [] }; st.contracts.push(t); savedId = t.id; }
          if (v.cohortId === '__new') { const co = { id: uid('coh'), name: v.newCohort.trim(), startDate: v.startDate, endDate: v.endDate || null, minParticipants: null, maxParticipants: null, notes: '', createdAt: now() }; st.cohorts.push(co); v.cohortId = co.id; }
          delete v.contactId; delete v.newCohort;
          Object.assign(t, v, { activity: v.activity || null, cohortId: v.cohortId || null, updatedAt: now() });
          if (regen && v.paymentMode !== 'personnalise') t.installments = buildInstallments({ amountHT: v.amountHT, tvaRate: v.tvaRate, startDate: v.startDate, mode: v.paymentMode, count: v.installmentsCount });
          else if (regen && !t.installments.length) t.installments = buildInstallments({ amountHT: v.amountHT, tvaRate: v.tvaRate, startDate: v.startDate, mode: 'comptant' });
          // Chaque contrat est rattaché à une opportunité gagnée (aucune double saisie)
          const c = st.contacts.find(x => x.id === cid);
          let op = t.opportunityId ? st.opportunities.find(x => x.id === t.opportunityId) : null;
          if (!op && linkOpp && !linkOpp.contractId) op = st.opportunities.find(x => x.id === linkOpp.id);
          if (!op && c) op = newOpp(st, c, { openedDate: v.signDate });
          if (op) {
            const prev = op.status === 'gagnee' ? null : op.stage;
            if (op.stage !== 'signe') C.setStage(op, 'signe', v.signDate || today());
            Object.assign(op, { contractId: t.id, closedDate: v.signDate || op.closedDate, offerId: op.offerId || v.offerId, amount: v.amountHT, activity: v.activity || op.activity || null, cohortId: v.cohortId || op.cohortId || null, updatedAt: now() });
            t.opportunityId = op.id;
            if (prev && c) logStage(c, prev, 'signe', ' (contrat créé)');
          }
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
  const rate = r => r.tvaRate ?? k.tvaRate;
  const paidCell = r => { const p = C.installmentPayments(r); if (!p.length) return '<span class="muted">Non encaissée</span>'; const tot = round2(sum(p, x => x.amountTTC)); return `${eur(tot, true)} TTC${p.length > 1 ? ` (${p.length} paiements)` : ''}${r.paidAt ? ` ${badge('Soldée', 'green')}` : ` ${badge('Partiel', 'gold')}`}`; };
  const render = () => {
    const total = round2(sum(rows, r => num(r.amountHT) || 0)); const diff = round2(total - k.amountHT);
    return `<p class="lead-in">${esc(contactName(contactById(S(), k.contactId)))} · contrat de ${eur(k.amountHT, true)} HT · TVA ${k.tvaRate} %</p>
    <table class="table compact sched"><thead><tr><th>Échéance</th><th>Montant HT</th><th>TTC</th><th>Facturée le</th><th>N° facture</th><th>Encaissements</th><th></th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr data-i="${i}"><td><input type="date" data-k="dueDate" value="${esc(r.dueDate)}"></td><td><input type="text" inputmode="decimal" data-k="amountHT" value="${String(r.amountHT ?? '').replace('.', ',')}"></td><td class="num">${eur(ttc(num(r.amountHT) || 0, rate(r)), true)}</td><td><input type="date" data-k="invoicedAt" value="${esc(r.invoicedAt || '')}"></td><td><input type="text" data-k="invoiceRef" value="${esc(r.invoiceRef || '')}"></td><td class="small">${paidCell(r)}</td><td><button class="icon-btn" data-del="${i}" aria-label="Supprimer l'échéance">${icon('trash', 16)}</button></td></tr>`).join('')}
    </tbody></table>
    <div class="sched-foot"><button class="btn" data-add>${icon('plus', 16)}Ajouter une échéance</button><span class="${Math.abs(diff) > 0.01 ? 'warn-text' : 'ok-text'}">Total des échéances : ${eur(total, true)} HT ${Math.abs(diff) > 0.01 ? `(écart de ${eur(diff, true)} avec le contrat)` : '(conforme au contrat)'}</span></div>
    <p class="hint">Les paiements (complets ou partiels) s'enregistrent avec le bouton « Encaisser » de chaque échéance (Finances > Échéancier ou fiche Clients).</p>`;
  };
  const sync = root => root.querySelectorAll('tr[data-i]').forEach(tr => { const r = rows[Number(tr.dataset.i)]; tr.querySelectorAll('[data-k]').forEach(inp => { const key = inp.dataset.k; r[key] = key === 'amountHT' ? (inp.value.trim() === '' ? null : inp.value) : (inp.value || null); }); });
  return modal({
    title: 'Échéancier', wide: true, body: `<div id="sched">${render()}</div>`,
    onOpen: root => {
      root.addEventListener('click', e => {
        if (e.target.closest('[data-add]')) { sync(root); const last = rows[rows.length - 1]; rows.push({ id: uid('ech'), dueDate: last ? addMonths(last.dueDate, 1) : (k.startDate || today()), amountHT: 0, tvaRate: k.tvaRate, invoicedAt: null, invoiceRef: '', paidAt: null, paidTTC: null, payments: [] }); root.querySelector('#sched').innerHTML = render(); }
        const d = e.target.closest('[data-del]');
        if (d) { sync(root); const r = rows[Number(d.dataset.del)]; if (C.installmentPayments(r).length) { toast('Cette échéance a reçu un paiement : supprimez d\'abord le paiement (bouton « Encaisser »).', 'error', 6000); return; } rows.splice(Number(d.dataset.del), 1); root.querySelector('#sched').innerHTML = render(); }
      });
      root.addEventListener('change', () => { sync(root); const sc = root.querySelector('#sched'); const pos = document.activeElement && document.activeElement.dataset ? [document.activeElement.closest('tr')?.dataset.i, document.activeElement.dataset.k] : null; sc.innerHTML = render(); if (pos && pos[0] !== undefined) sc.querySelector(`tr[data-i="${pos[0]}"] [data-k="${pos[1]}"]`)?.focus(); });
    },
    actions: [{ label: 'Annuler', value: null }, { label: 'Enregistrer l\'échéancier', kind: 'primary', icon: 'check', onClick: async (close, root) => {
      sync(root);
      const errs = [];
      const clean = rows.map((r, i) => {
        const a = num(r.amountHT);
        if (!r.dueDate) errs.push(`Ligne ${i + 1} : date d'échéance manquante`);
        if (a === null || a < 0) errs.push(`Ligne ${i + 1} : montant HT invalide`);
        return C.syncInstallment({ ...r, amountHT: a, tvaRate: rate(r) }, k);
      });
      if (errs.length) throw new Error(errs.join(' · '));
      clean.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      await store.update(st => { const t = st.contracts.find(x => x.id === contractId); t.installments = clean; t.updatedAt = now(); });
      close(true); toast('Échéancier enregistré.', 'success');
    } }],
  });
}

// Encaissement d'une échéance : paiement complet ou partiel, plusieurs paiements possibles
export async function markPaid(contractId, instId) {
  const k = S().contracts.find(x => x.id === contractId); const i = k && k.installments.find(x => x.id === instId); if (!i) return;
  const due = installmentTTC({ ...i, tvaRate: i.tvaRate ?? k.tvaRate });
  let pays = JSON.parse(JSON.stringify(C.installmentPayments(i))).map(p => ({ id: p.id || uid('pay'), ...p }));
  const list = () => { const tot = round2(sum(pays, p => p.amountTTC)); return pays.length ? `<table class="table compact"><thead><tr><th>Date</th><th class="num">Montant TTC</th><th></th></tr></thead><tbody>${pays.map((p, n) => `<tr><td>${frDate(p.date)}</td><td class="num">${eur(p.amountTTC, true)}</td><td class="actions"><button class="icon-btn" data-del-pay="${n}" aria-label="Supprimer ce paiement">${icon('trash', 15)}</button></td></tr>`).join('')}</tbody></table><p class="small">Déjà reçu : <strong>${eur(tot, true)} TTC</strong> sur ${eur(due, true)} TTC. Reste : <strong>${eur(Math.max(0, round2(due - tot)), true)} TTC</strong>.</p>` : '<p class="muted small">Aucun paiement reçu pour cette échéance.</p>'; };
  const remaining = () => Math.max(0, round2(due - sum(pays, p => p.amountTTC)));
  return modal({
    title: 'Enregistrer un encaissement',
    body: `<p class="lead-in">${esc(contactName(contactById(S(), k.contactId)))} · échéance du ${frDate(i.dueDate)} · ${eur(i.amountHT, true)} HT, soit ${eur(due, true)} TTC</p><div id="pays">${list()}</div>` + fields([
      { name: 'date', label: 'Date du paiement reçu', type: 'date', value: today() },
      { name: 'amountTTC', label: 'Montant reçu TTC', type: 'money', value: remaining() || null, hint: 'Un montant inférieur au dû est enregistré comme paiement partiel' },
      { name: 'invoicedAt', label: 'Date de facture', type: 'date', value: i.invoicedAt || i.dueDate },
      { name: 'invoiceRef', label: 'N° de facture', value: i.invoiceRef },
      { name: 'settled', label: 'Considérer l\'échéance comme soldée même si le total reçu est inférieur au dû (écart accepté)', type: 'checkbox', full: true, value: !!i.settled },
    ]),
    onOpen: root => root.addEventListener('click', e => { const d = e.target.closest('[data-del-pay]'); if (d) { e.preventDefault(); pays.splice(Number(d.dataset.delPay), 1); root.querySelector('#pays').innerHTML = list(); } }),
    actions: [{ label: 'Annuler', value: null }, { label: 'Valider', kind: 'primary', icon: 'check', onClick: async (close, root) => {
      const v = readForm(root, { amountTTC: (x, o) => (x !== null && x <= 0 ? 'Montant positif attendu' : (x !== null && !o.date ? 'Date du paiement manquante' : null)) });
      if (v.amountTTC) pays.push({ id: uid('pay'), date: v.date, amountTTC: v.amountTTC });
      await store.update(st => {
        const kk = st.contracts.find(x => x.id === contractId); const t = kk.installments.find(x => x.id === instId);
        t.payments = pays; t.settled = !!v.settled; t.invoicedAt = v.invoicedAt; t.invoiceRef = v.invoiceRef;
        C.syncInstallment(t, kk); kk.updatedAt = now();
      });
      const t2 = S().contracts.find(x => x.id === contractId).installments.find(x => x.id === instId);
      close(true); toast(t2.paidAt ? 'Échéance soldée : trésorerie et indicateurs mis à jour.' : (C.installmentPayments(t2).length ? 'Paiement partiel enregistré : le solde reste attendu.' : 'Encaissements mis à jour.'), 'success');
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
  if (preset.replaces) { const p = S().movements.find(x => x.id === preset.replaces); if (p) Object.assign(m, { kind: p.kind, amount: p.amount, label: p.label, date: today(), status: 'reel' }); }
  return modal({
    title: id ? 'Modifier le mouvement' : preset.replaces ? 'Réaliser le mouvement prévu' : 'Nouveau mouvement de trésorerie',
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
        // Un mouvement réel qui correspond à un mouvement prévu (même type, à 20 jours près) le remplace : pas de double comptage
        let replace = preset.replaces ? [preset.replaces] : [];
        if (!replace.length && v.status === 'reel') {
          const twins = C.plannedTwins(S(), { ...v, id: id || '__nouveau' });
          if (twins.length) {
            const tw = twins[0];
            const ok = await confirmDialog({ title: 'Mouvement prévu correspondant', text: `Un mouvement prévu du même type existe le ${frDate(tw.date)} (${eur(tw.amount, true)}${tw.label ? ', ' + esc(tw.label) : ''}). Ce mouvement réel le remplace-t-il ? Sinon les deux seront comptés dans le prévisionnel.`, confirmLabel: 'Oui, il le remplace' });
            if (ok) replace = [tw.id];
          }
        }
        await store.update(st => {
          let t = id ? st.movements.find(x => x.id === id) : null; if (!t) { t = { id: uid('mvt'), createdAt: now() }; st.movements.push(t); }
          Object.assign(t, v, { updatedAt: now() });
          for (const rid of replace) { const p = st.movements.find(x => x.id === rid); if (p && p.id !== t.id) { p.deletedAt = now(); p.replacedBy = t.id; } }
        });
        close(true); toast(replace.length ? 'Mouvement réel enregistré, le mouvement prévu correspondant est retiré du prévisionnel.' : 'Mouvement enregistré.', 'success');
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

// ---------- Cohortes Les Pépites ----------
export async function editCohort(id = null) {
  const co = id ? (S().cohorts || []).find(x => x.id === id) : {};
  return modal({
    title: id ? `Cohorte « ${co.name} »` : 'Nouvelle cohorte Les Pépites',
    body: fields([
      { name: 'name', label: 'Nom de la cohorte', required: true, full: true, value: co.name, placeholder: 'Ex. : Pépites printemps' },
      { name: 'startDate', label: 'Démarrage', type: 'date', value: co.startDate },
      { name: 'endDate', label: 'Fin', type: 'date', value: co.endDate },
      { name: 'minParticipants', label: 'Participants minimum', type: 'number', value: co.minParticipants, hint: 'Seuil pour maintenir la cohorte' },
      { name: 'maxParticipants', label: 'Participants maximum', type: 'number', value: co.maxParticipants },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true, rows: 2, value: co.notes },
    ]) + '<p class="hint">Chaque participant a son propre contrat (et son propre tarif) rattaché à la cohorte. Une alerte s\'affiche si le minimum n\'est pas atteint 45 jours avant le démarrage.</p>',
    actions: [
      ...(id ? [{ label: 'Supprimer', kind: 'ghost-danger', icon: 'trash', onClick: async close => { if (S().contracts.some(k => !k.deletedAt && k.cohortId === id)) throw new Error('Des contrats sont rattachés à cette cohorte : rattachez-les ailleurs avant de la supprimer.'); if (await softDelete('cohorts', id, co.name)) close(null); } }] : []),
      { label: 'Annuler', value: null },
      { label: 'Enregistrer', kind: 'primary', icon: 'check', onClick: async (close, root) => {
        const v = readForm(root, { endDate: (x, o) => (x && o.startDate && x < o.startDate ? 'La fin doit être après le démarrage' : null), maxParticipants: (x, o) => (x !== null && o.minParticipants !== null && x < o.minParticipants ? 'Inférieur au minimum' : null) });
        await store.update(st => { let t = id ? st.cohorts.find(x => x.id === id) : null; if (!t) { t = { id: uid('coh'), createdAt: now() }; st.cohorts.push(t); } Object.assign(t, v, { updatedAt: now() }); });
        close(true); toast('Cohorte enregistrée.', 'success');
      } }],
  });
}

// Proposer la suite d'un accompagnement : crée une opportunité de renouvellement (l'historique reste intact)
export async function proposeRenewal(contractId) {
  const k0 = S().contracts.find(x => x.id === contractId); if (!k0) return;
  if (C.hasOpenRenewal(S(), k0)) { toast('Une affaire de renouvellement est déjà en cours pour ce client.', 'info'); return; }
  await store.update(st => {
    const k = st.contracts.find(x => x.id === contractId); k.renewalHandled = true;
    const c = st.contacts.find(x => x.id === k.contactId); if (!c) return;
    const o = newOpp(st, c, { kind: 'renouvellement', offerId: k.offerId, activity: k.activity || null });
    C.setStage(o, 'interet', today());
    c.nextAction = 'Proposer la suite de l\'accompagnement'; c.nextActionDate = addDays(today(), 3);
    logStage(c, null, 'interet', ' (renouvellement)');
  });
  toast('Opportunité de renouvellement créée dans le CRM.', 'success');
}
