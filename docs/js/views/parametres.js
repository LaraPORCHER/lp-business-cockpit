// Paramètres, sauvegardes, import/export, corbeille, mode démonstration.
import { chip, OFFER_STYLE } from '../pictos.js';
import * as C from '../calc.js';
import { section, tabs, fields, field, readForm, modal, confirmDialog, toast, badge } from '../ui.js';
import { esc, eur, frDate, frDateTime, uid, today, num, normalize, ttc, addDays } from '../util.js';
import { OFFER_KINDS, TVA_REGIMES, PAYMENT_MODES, STAGES, APP_VERSION, SCHEMA_VERSION, MOVEMENT_KINDS, stageLabel, ACTIVITIES, activityLabel, DEFAULT_ACTIVITY_BY_KIND, oppKindLabel } from '../schema.js';
import { reportToMarkdown } from '../report.js';
import { showMigrationReport } from '../migrationui.js';
import { buildBrief, BRIEF_LEVELS, BRIEF_PERIODS } from '../brief.js';
import { backup } from '../backup.js';
import { openBackup, readHeader } from '../backupfile.js';
import { analyseImport, templateCSV, toCSV, duplicateKey } from '../csv.js';
import { icon } from '../icons.js';

const TABS = [
  { id: 'objectifs', label: 'Objectifs' }, { id: 'offres', label: 'Offres et tarifs' }, { id: 'commercial', label: 'Commercial et capacité' },
  { id: 'finances', label: 'Finances' }, { id: 'alertes', label: 'Seuils d\'alerte' }, { id: 'sauvegardes', label: 'Sauvegardes' },
  { id: 'import', label: 'Import et export' }, { id: 'brief', label: 'Brief stratégique' }, { id: 'corbeille', label: 'Corbeille' }, { id: 'demo', label: 'Démonstration' }, { id: 'apropos', label: 'À propos et sécurité' },
];

async function saveSettings(ctx, root, fn, rules = {}) {
  const v = readForm(root, rules);
  await ctx.store.update(st => fn(st.settings, v));
  toast('Paramètres enregistrés.', 'success');
}
const formCard = (title, body, id, extra = '') => section(title, `<form data-form="${id}" novalidate>${body}<div class="row-end">${extra}<button type="submit" class="btn btn-primary">${icon('save', 16)}Enregistrer</button></div></form>`);
const lines = arr => arr.join('\n');
const unlines = txt => [...new Set(String(txt || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean))];

// ---------- Restauration ----------
async function restoreFromText(ctx, text, origin) {
  let header; try { header = readHeader(text); } catch (e) { return toast(e.message, 'error', 8000); }
  let res; let password = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const key = header.encrypted && backup.salt && header.kdf && header.kdf.salt === backup.salt && !password ? backup.key : null;
      res = await openBackup(text, { password, key }); break;
    } catch (e) {
      if (!e.needPassword) return toast(e.message, 'error', 9000);
      if (attempt > 0 || password) toast(e.message, 'error');
      password = await modal({ title: 'Sauvegarde chiffrée', body: field({ name: 'pw', label: 'Mot de passe de la sauvegarde', type: 'password', required: true }), actions: [{ label: 'Annuler', value: null }, { label: 'Déverrouiller', kind: 'primary', onClick: (close, root) => close(root.querySelector('[name=pw]').value) }] });
      if (!password) return;
    }
  }
  if (!res) return;
  const sm = res.summary;
  const ok = await confirmDialog({
    title: 'Restaurer cette sauvegarde ?', danger: true, confirmLabel: 'Restaurer', typeToConfirm: 'RESTAURER',
    text: `<strong>Contrôle d'intégrité réussi.</strong><br>Origine : ${esc(origin)}<br>Créée le ${frDateTime(header.createdAt)} (application ${esc(header.appVersion)}, format ${header.schemaVersion})${header.demo ? '<br><strong>Attention : sauvegarde du mode démonstration.</strong>' : ''}<br>Contenu : ${sm.contacts} contacts, ${sm.opportunities ? sm.opportunities + ' opportunités, ' : ''}${sm.contracts} contrats, ${sm.expenses} dépenses, ${sm.recurring} charges récurrentes, ${sm.movements} mouvements, ${sm.actions} actions.${res.migrated ? `<br>Les données seront converties au format actuel${res.report ? (res.report.ok ? ' (contrôle avant/après : aucun écart inattendu)' : ` (contrôle avant/après : ${res.report.unexpected} écart(s) inattendu(s), le rapport s'affichera)`) : ''}.` : ''}<br><br>Vos données actuelles seront <strong>remplacées</strong>. Une copie de sécurité de l'état actuel est faite juste avant.`,
  });
  if (!ok) return;
  try { const snap = await backup.snapshot('restauration'); toast(`Copie de sécurité de l'état actuel : ${snap.name} (${snap.where}).`, 'info', 7000); }
  catch (e) { if (!(await confirmDialog({ title: 'Copie de sécurité impossible', text: `${esc(e.message)}. Restaurer quand même ?`, danger: true, confirmLabel: 'Restaurer quand même' }))) return; }
  if (res.migrated && res.report) res.state.meta.lastMigrationReport = res.report;
  await ctx.store.replaceState(res.state);
  await backup.saveNow('apres-restauration');
  toast('Restauration terminée.', 'success');
  if (res.migrated && res.report) await showMigrationReport(res.report);
}

// ---------- Import CSV ----------
async function runImport(ctx, kind, text) {
  const s = ctx.state; const rows = analyseImport(kind, text, s);
  if (!rows.length) return toast('Le fichier ne contient aucune ligne de données.', 'error');
  const status = r => r.errors.length ? badge('Erreur', 'danger') : r.contractDuplicate ? badge('Contrat déjà présent', 'warning') : r.duplicate ? (r.duplicate.type === 'existant' ? badge(kind === 'contrats' ? 'Contact existant : rattaché' : 'Doublon d\'un contact existant', 'warning') : badge(kind === 'contrats' ? 'Même client que ligne ' + r.duplicate.line : 'Doublon ligne ' + r.duplicate.line, 'warning')) : badge('Prêt', 'ok');
  const defaultOn = r => !r.errors.length && !r.contractDuplicate && (kind === 'contrats' || !r.duplicate);
  const body = `<p>${rows.length} ligne(s) analysée(s) : ${rows.filter(r => !r.errors.length).length} valide(s), ${rows.filter(r => r.errors.length).length} en erreur, ${rows.filter(r => r.duplicate || r.contractDuplicate).length} doublon(s) détecté(s). Rien n'est enregistré tant que vous ne validez pas.</p>
    <div class="table-wrap" style="max-height:48vh"><table class="table compact"><thead><tr><th>Importer</th><th>Ligne</th><th>Nom</th><th>Entreprise</th>${kind === 'contrats' ? '<th class="num">Montant HT</th><th>Début</th><th>Fin</th>' : '<th>Étape</th>'}<th>Statut</th><th>Détails</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td><input type="checkbox" data-row="${i}" ${defaultOn(r) ? 'checked' : ''} ${r.errors.length ? 'disabled' : ''}></td><td>${r.line}</td><td>${esc(`${r.contact.firstName} ${r.contact.lastName}`)}</td><td>${esc(r.contact.company)}</td>${kind === 'contrats' ? `<td class="num">${r.contract.amountHT ? eur(r.contract.amountHT) : '–'}</td><td>${frDate(r.contract.startDate)}</td><td>${frDate(r.contract.endDate)}</td>` : `<td>${esc(r.contact.stage ? stageLabel(r.contact.stage) : '')}</td>`}<td>${status(r)}</td><td class="small">${esc(r.errors.concat(r.warn).join(' · '))}</td></tr>`).join('')}
    </tbody></table></div>`;
  const picked = await modal({ title: kind === 'contrats' ? 'Import de clients et contrats' : 'Import de contacts', wide: true, body, actions: [{ label: 'Annuler', value: null }, { label: 'Importer la sélection', kind: 'primary', onClick: (close, root) => close([...root.querySelectorAll('[data-row]:checked')].map(c => Number(c.dataset.row))) }] });
  if (!picked || !picked.length) return;
  try { await backup.snapshot('import'); } catch { /* la copie est facultative ici */ }
  let nc = 0, nk = 0, no = 0;
  await ctx.store.update(st => {
    const created = new Map(); const nowTs = new Date().toISOString();
    for (const idx of picked) {
      const r = rows[idx]; const c = r.contact;
      if (c.source && !st.settings.sources.some(x => normalize(x) === normalize(c.source))) st.settings.sources.push(c.source);
      if (c.source) c.source = st.settings.sources.find(x => normalize(x) === normalize(c.source));
      let contact = r.duplicate && r.duplicate.type === 'existant' ? st.contacts.find(x => x.id === r.duplicate.contactId) : created.get(duplicateKey(c));
      if (kind === 'contacts') {
        if (contact) continue;
        const { stage, amount, probability, offerId, ...cf } = c;
        const t = { id: uid('ct'), createdAt: nowTs, updatedAt: nowTs, history: [{ id: uid('h'), date: today(), type: 'Import', text: 'Contact importé depuis un fichier CSV' }], ...cf };
        st.contacts.push(t); created.set(duplicateKey(c), t); nc++;
        // Une opportunité n'est créée que si le fichier indique une affaire (étape avancée, offre, montant ou probabilité)
        if ((stage && stage !== 'identifie') || offerId || C.filled(amount) || C.filled(probability)) {
          const o = { id: uid('opp'), contactId: t.id, kind: 'nouvelle', offerId: offerId || null, activity: null, source: t.source || '', stage: 'identifie', status: 'ouverte', amount, probability, expectedSignDate: null, expectedStartDate: null, paymentMode: null, installmentsCount: null, stageDates: {}, openedDate: t.firstContactDate || today(), closedDate: null, lostReason: '', contractId: null, cohortId: null, notes: '', createdAt: nowTs, updatedAt: nowTs, imported: true };
          C.setStage(o, stage || 'identifie', t.firstContactDate || today());
          st.opportunities.push(o); no++;
        }
      } else {
        const k = r.contract;
        const { stage, amount, probability, offerId: _o, ...cf } = c;
        if (!contact) {
          contact = { id: uid('ct'), createdAt: nowTs, updatedAt: nowTs, history: [{ id: uid('h'), date: today(), type: 'Import', text: 'Client importé depuis un fichier CSV' }], ...cf, direction: 'sortant', firstContactDate: k.signDate };
          st.contacts.push(contact); created.set(duplicateKey(c), contact); nc++;
        }
        const o = st.settings.offers.find(x => x.id === k.offerId);
        const act = k.activity || (o && o.activity) || null;
        let cohortId = null;
        if (act === 'pepites' && k.groupName) {
          let co = st.cohorts.find(x => !x.deletedAt && normalize(x.name) === normalize(k.groupName));
          if (!co) { co = { id: uid('coh'), name: k.groupName, startDate: k.startDate, endDate: k.endDate || null, minParticipants: null, maxParticipants: null, notes: 'Cohorte créée par import', createdAt: nowTs }; st.cohorts.push(co); }
          cohortId = co.id;
        }
        const inst = C.buildInstallments({ amountHT: k.amountHT, tvaRate: k.tvaRate, startDate: k.startDate, mode: k.paymentMode, count: k.installmentsCount });
        inst.slice(0, Math.min(inst.length, k.paidCount || 0)).forEach(i => { i.invoicedAt = i.dueDate; i.payments = [{ id: uid('pay'), date: i.dueDate, amountTTC: ttc(i.amountHT, i.tvaRate) }]; C.syncInstallment(i, k); });
        const isRenewal = st.contracts.some(x => !x.deletedAt && x.contactId === contact.id);
        const kid = uid('ctr');
        const opp = { id: uid('opp'), contactId: contact.id, kind: isRenewal ? 'renouvellement' : 'nouvelle', offerId: k.offerId, activity: k.activity || null, source: contact.source || '', stage: 'identifie', status: 'ouverte', amount: k.amountHT, probability: null, expectedSignDate: null, expectedStartDate: null, paymentMode: null, installmentsCount: null, stageDates: {}, openedDate: k.signDate, closedDate: null, lostReason: '', contractId: kid, cohortId, notes: '', createdAt: nowTs, updatedAt: nowTs, imported: true };
        C.setStage(opp, 'signe', k.signDate); st.opportunities.push(opp); no++;
        st.contracts.push({ id: kid, createdAt: nowTs, updatedAt: nowTs, contactId: contact.id, opportunityId: opp.id, offerId: k.offerId, activity: k.activity || null, cohortId, amountHT: k.amountHT, tvaRate: k.tvaRate, signDate: k.signDate, startDate: k.startDate, endDate: k.endDate || (o && o.durationMonths ? addDays(C.buildInstallments({ amountHT: 1, tvaRate: 0, startDate: k.startDate, mode: 'mensuel', count: o.durationMonths + 1 }).pop().dueDate, -1) : null), paymentMode: k.paymentMode, installmentsCount: inst.length, sessionsPlanned: k.sessionsPlanned, sessionsDone: k.sessionsDone, nextSession: null, status: 'en_cours', groupName: k.groupName, notes: k.notes, installments: inst, imported: true });
        nk++;
      }
    }
  });
  toast(`Import terminé : ${nc} contact(s), ${no} opportunité(s) et ${nk} contrat(s) créés.`, 'success', 7000);
}

// ---------- Exports CSV ----------
function exportCSV(ctx, what) {
  const s = ctx.state; let headers, rows;
  const cn = id => C.contactName(C.contactById(s, id)); const on = id => (C.offerById(s, id) || {}).name || '';
  const mo = c => C.mainOpp(s, c.id);
  if (what === 'contacts') { headers = ['Identifiant', 'Prénom', 'Nom', 'Entreprise', 'Secteur', 'Email', 'Téléphone', 'Source', 'Entrant ou sortant', 'Date premier contact', 'Dernier échange', 'Étape de l\'affaire principale', 'Situation', 'Besoin', 'Offre', 'Montant potentiel', 'Probabilité', 'Maturité', 'Prochaine action', 'Date de relance', 'Notes']; rows = C.live(s.contacts).map(c => { const o = mo(c); return [c.id, c.firstName, c.lastName, c.company, c.sector, c.email, c.phone, c.source, c.direction, frDate(c.firstContactDate), frDate(C.lastExchange(c)), stageLabel(o ? o.stage : 'identifie'), c.relationStatus || '', c.need, o ? on(o.offerId) : '', o ? o.amount : '', o ? o.probability : '', c.maturity, c.nextAction, frDate(c.nextActionDate), c.notes]; }); }
  else if (what === 'opportunites') { headers = ['Identifiant', 'Contact', 'Type', 'Étape', 'Statut', 'Offre', 'Activité', 'Source', 'Montant HT', 'Probabilité', 'Ouverte le', 'Signature espérée', 'Démarrage espéré', 'Clôturée le', 'Raison si non signée', 'Notes']; rows = C.liveOpps(s).map(o => [o.id, cn(o.contactId), oppKindLabel(o.kind), stageLabel(o.stage), { ouverte: 'En cours', gagnee: 'Gagnée', perdue: 'Perdue' }[o.status] || o.status, on(o.offerId), activityLabel(C.oppActivity(s, o)), C.oppSource(s, o), C.oppAmount(s, o), C.oppProba(s, o), frDate(o.openedDate), frDate(o.expectedSignDate), frDate(o.expectedStartDate), frDate(o.closedDate), o.lostReason, o.notes]); }
  else if (what === 'contrats') { headers = ['Identifiant', 'Client', 'Offre', 'Activité', 'Montant HT', 'Taux TVA', 'Signature', 'Début', 'Fin', 'Paiement', 'Échéances', 'Séances prévues', 'Séances réalisées', 'Prochaine séance', 'Statut', 'Cohorte', 'Notes']; rows = C.liveContracts(s).map(k => [k.id, cn(k.contactId), on(k.offerId), activityLabel(C.contractActivity(s, k)), k.amountHT, k.tvaRate, frDate(k.signDate), frDate(k.startDate), frDate(k.endDate), k.paymentMode, (k.installments || []).length, k.sessionsPlanned, k.sessionsDone, frDate(k.nextSession), C.contractStatus(k), ((s.cohorts || []).find(x => x.id === k.cohortId) || {}).name || k.groupName || '', k.notes]); }
  else if (what === 'echeances') { headers = ['Client', 'Offre', 'Échéance', 'Montant HT', 'Taux TVA', 'Montant TTC', 'Facturée le', 'N° facture', 'Statut', 'Soldée le', 'Encaissé TTC', 'Reste dû TTC', 'Détail des paiements']; rows = C.allInstallments(s, { includeExcluded: true }).map(i => [cn(i.contract.contactId), on(i.contract.offerId), frDate(i.dueDate), i.amountHT, i.rate, C.installmentTTC(i), frDate(i.invoicedAt), i.invoiceRef, { paye: 'Encaissée', partiel: 'Paiement partiel', du: 'À encaisser' }[C.installmentState(i)], frDate(i.paidAt), C.paidTTCOf(i), C.remainingTTC(i), C.installmentPayments(i).map(p => `${frDate(p.date)} : ${String(p.amountTTC).replace('.', ',')}`).join(' | ')]); }
  else if (what === 'charges') { headers = ['Type', 'Date ou début', 'Fin', 'Fréquence', 'Intitulé', 'Catégorie', 'Nature', 'Montant TTC', 'Taux TVA']; rows = C.live(s.expenses).map(e => ['Ponctuelle', frDate(e.date), '', '', e.label, e.category, e.kind, e.amountTTC, e.tvaRate]).concat(C.live(s.recurring).map(r => ['Récurrente', frDate(r.startDate), frDate(r.endDate), r.frequency, r.label, r.category, r.kind, r.amountTTC, r.tvaRate])); }
  else if (what === 'mouvements') { headers = ['Date', 'Type', 'Statut', 'Libellé', 'Montant']; rows = C.live(s.movements).map(m => [frDate(m.date), (MOVEMENT_KINDS.find(k => k.id === m.kind) || {}).label, m.status === 'prevu' ? 'Prévisionnel' : 'Réel', m.label, m.amount]); }
  else { headers = ['Intitulé', 'Catégorie', 'Objectif', 'Date limite', 'Temps estimé (min)', 'Priorité', 'Impact', 'Statut']; rows = C.live(s.actions).map(a => [a.title, a.category, a.objective, frDate(a.dueDate), a.estMinutes, a.priority, a.impact, a.status]); }
  backup.downloadText(`lp-cockpit-${what}-${today()}${ctx.store.mode === 'demo' ? '-DEMO' : ''}.csv`, toCSV(headers, rows), 'text/csv;charset=utf-8');
}

export default {
  render(ctx) {
    const vue = ctx.params.vue || 'objectifs';
    const body = (this[vue] || this.objectifs).call(this, ctx);
    return `<div class="settings">${tabs(TABS, vue, '#/parametres?vue=')}<div class="settings-body">${body}</div></div>`;
  },

  objectifs(ctx) {
    const s = ctx.state.settings; const o = s.objectives; const m = Array.isArray(o.monthly) ? o.monthly : Array(12).fill(null);
    const mois = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];
    const sumAct = C.activityObjectivesSum(ctx.state, s.year);
    const actBlock = ACTIVITIES.map(a => { const t = s.activityTargets[a.id] || {}; const mm = Array.isArray(t.monthly) ? t.monthly : Array(12).fill(null); return `<details class="act-details" ${C.filled(t.annualCA) ? '' : ''}><summary><strong>${esc(a.label)}</strong><span class="muted small">${C.filled(t.annualCA) ? ` · ${eur(t.annualCA)} HT` : ' · objectif à définir'}</span></summary>${fields([
      { name: `a_${a.id}_annualCA`, label: 'Objectif annuel HT', type: 'money', value: t.annualCA },
      { name: `a_${a.id}_averageBasket`, label: 'Panier moyen HT visé', type: 'money', value: t.averageBasket, hint: 'Vide = observé, sinon prix de l\'offre principale' },
      { name: `a_${a.id}_cycleDays`, label: 'Cycle de vente (jours)', type: 'number', value: t.cycleDays, hint: 'Vide = observé (5 ventes minimum), sinon valeur par défaut' },
      { name: `a_${a.id}_proposalToSign`, label: 'Propositions → signatures visé', type: 'percent', value: t.proposalToSign },
    ])}<p class="hint">Objectifs mensuels ajustables (congés, charge, saisonnalité). Mois vides : le reste de l'objectif annuel y est réparti.</p><div class="month-grid">${mois.map((l, i) => field({ name: `a_${a.id}_m${i}`, label: l, type: 'money', value: mm[i] })).join('')}</div></details>`; }).join('');
    const archived = Object.keys(s.yearArchive || {}).sort();
    return formCard('Objectifs annuels, par activité et hebdomadaires', fields([
      { name: 'year', label: 'Exercice piloté (année civile)', type: 'number', required: true, value: s.year, hint: 'Changer d\'année archive les objectifs de l\'exercice en cours' },
      { name: 'annualCA', label: 'Objectif de chiffre d\'affaires annuel HT (consolidé)', type: 'money', value: o.annualCA },
      { name: 'weeklyLeads', label: 'Nouveaux contacts ou leads par semaine', type: 'number', value: o.weeklyLeads, hint: 'Vide = calculé par le calculateur inversé' },
      { name: 'weeklyOutreach', label: 'Prises de contact par semaine', type: 'number', value: o.weeklyOutreach },
      { name: 'weeklyMeetings', label: 'Rendez-vous découverte par semaine', type: 'number', value: o.weeklyMeetings, hint: 'Vide = calculé par le calculateur inversé' },
    ]) + `<h4>Objectifs par activité</h4><p class="hint">Somme actuelle des objectifs par activité : <strong>${sumAct === null ? 'aucun objectif' : eur(sumAct)}</strong>${o.annualCA ? ` pour un objectif consolidé de ${eur(o.annualCA)}` : ''}. Chaque offre est rattachée à une activité (Offres et tarifs), modifiable contrat par contrat.</p>${actBlock}
      <h4>Objectifs mensuels consolidés HT (facultatif)</h4><p class="hint">Laissez vide pour répartir l'objectif annuel en 12 parts égales. Mois renseignés à la main : le reste est réparti sur les autres. Les objectifs de la semaine s'ajustent dans Objectifs et activités > Calculateur et semaine.</p><div class="month-grid">${mois.map((l, i) => field({ name: `m${i}`, label: l, type: 'money', value: m[i] })).join('')}</div>
      ${archived.length ? `<p class="hint">Objectifs archivés : ${archived.map(y => `${y} (${s.yearArchive[y].objectives && s.yearArchive[y].objectives.annualCA ? eur(s.yearArchive[y].objectives.annualCA) : 'sans objectif global'})`).join(', ')}. Ils restent utilisés pour les écrans portant sur ces années.</p>` : ''}`, 'objectifs');
  },

  offres(ctx) {
    const s = ctx.state.settings; const kl = id => (OFFER_KINDS.find(k => k.id === id) || {}).label;
    return section('Mes offres et tarifs', `<p class="hint">Ces paramètres préremplissent les contrats et les opportunités. Modifier un tarif ne change pas les contrats déjà signés.</p>
      <div class="table-wrap"><table class="table"><thead><tr><th>Offre</th><th>Type</th><th>Activité</th><th class="num">Prix HT</th><th class="num">TVA</th><th class="num">Durée</th><th class="num">Séances</th><th class="num">Heures / mois</th><th>Paiement</th><th>Statut</th><th></th></tr></thead><tbody>
      ${s.offers.map(o => `<tr><td><div class="who">${chip(OFFER_STYLE[o.kind] || 'shapes', 'blue', 15)}<strong>${esc(o.name)}</strong></div></td><td>${esc(kl(o.kind))}</td><td>${esc(activityLabel(o.activity, true))}</td><td class="num">${o.priceHT ? eur(o.priceHT) : '<span class="muted">à définir</span>'}</td><td class="num">${o.tvaRate ?? 0} %</td><td class="num">${o.durationMonths ? o.durationMonths + ' mois' : '–'}</td><td class="num">${o.sessions ?? '–'}</td><td class="num">${o.hoursPerMonth ?? '–'}</td><td>${esc((PAYMENT_MODES.find(p => p.id === o.paymentMode) || {}).label || '')}${o.paymentMode === 'mensuel' && o.installments ? ` (${o.installments})` : ''}</td><td>${o.active === false ? badge('Inactive') : badge('Active', 'ok')}</td><td class="actions"><button class="icon-btn" data-offer="${o.id}" title="Modifier">${icon('edit', 15)}</button></td></tr>`).join('')}
      </tbody></table></div>`, `<button class="btn btn-sm btn-primary" data-offer="new">${icon('plus', 14)}Nouvelle offre</button>`);
  },

  commercial(ctx) {
    const s = ctx.state.settings; const c = s.conversion;
    return formCard('Taux de conversion cibles', `<p class="hint">Utilisés par le calculateur inversé. Vides : le cockpit utilise vos taux observés dès qu'il y a assez de données (5 cas minimum).</p>` + fields([
      { name: 'leadToMeeting', label: 'Contacts → RDV obtenus', type: 'percent', value: c.leadToMeeting },
      { name: 'meetingHeld', label: 'RDV obtenus → réalisés', type: 'percent', value: c.meetingHeld },
      { name: 'meetingToProposal', label: 'RDV réalisés → propositions', type: 'percent', value: c.meetingToProposal },
      { name: 'proposalToSign', label: 'Propositions → signatures', type: 'percent', value: c.proposalToSign },
      { name: 'averageBasket', label: 'Panier moyen HT', type: 'money', value: c.averageBasket },
    ]) + '<h4>Capacité de travail</h4>' + fields([
      { name: 'maxIndividual', label: 'Clients individuels simultanés maximum', type: 'number', value: s.capacity.maxIndividual },
      { name: 'maxHoursWeek', label: 'Heures de prestation maximum par semaine', type: 'number', value: s.capacity.maxHoursWeek },
      { name: 'weeksOffPerYear', label: 'Semaines non travaillées par an', type: 'number', value: s.work.weeksOffPerYear, hint: 'Congés, formation... Réduit les semaines utilisées par le calculateur' },
    ]) + '<h4>Hypothèses de prévision</h4><p class="hint">Utilisées tant que vos données réelles ne suffisent pas (moins de 5 ventes), et pour estimer les dates des opportunités qui n\'en ont pas.</p>' + fields([
      { name: 'defaultCycleDays', label: 'Cycle de vente par défaut (jours)', type: 'number', value: s.forecast.defaultCycleDays, hint: 'De l\'ouverture de l\'affaire à la signature' },
      { name: 'defaultStartDelayDays', label: 'Délai entre signature et démarrage (jours)', type: 'number', value: s.forecast.defaultStartDelayDays, hint: 'Modifiable offre par offre' },
    ]) + '<h4>Sources d\'acquisition</h4>' + field({ name: 'sources', label: 'Une source par ligne', type: 'textarea', rows: 7, value: lines(s.sources), full: true }) +
      `<h4>Probabilités par défaut selon l'étape</h4><p class="hint">Utilisées quand la probabilité d'une opportunité n'est pas renseignée (valeur pondérée du pipeline).</p><div class="month-grid">${STAGES.map(st => field({ name: `p_${st.id}`, label: st.label, type: 'percent', value: s.stageProbabilities[st.id] })).join('')}</div>`, 'commercial');
  },

  finances(ctx) {
    const s = ctx.state.settings;
    return formCard('Hypothèses financières', fields([
      { name: 'defaultRate', label: 'Taux de TVA par défaut', type: 'percent', value: s.tva.defaultRate, hint: 'Modifiable par offre et par contrat' },
      { name: 'regime', label: 'Régime de TVA', type: 'select', empty: false, options: TVA_REGIMES.map(r => ({ value: r.id, label: r.label })), value: s.tva.regime },
      { name: 'simplifiedMonths', label: 'Mois des acomptes (réel simplifié)', value: (s.tva.simplifiedMonths || [7, 12]).join(', '), hint: 'Numéros de mois séparés par des virgules. À confirmer avec votre expert-comptable' },
      { name: 'estimatedRate', label: 'Taux estimatif de cotisations sociales (facultatif)', type: 'percent', value: s.urssaf.estimatedRate, hint: 'En % du résultat. Aucun taux n\'est proposé par défaut : demandez-le à votre expert-comptable.' },
      { name: 'monthlyPlanned', label: 'Prélèvement personnel mensuel prévu', type: 'money', value: s.drawings.monthlyPlanned, hint: 'Sortie de trésorerie prévisionnelle (pas une charge)' },
      { name: 'openingBalance', label: 'Solde bancaire professionnel de départ', type: 'money', value: s.treasury.openingBalance, hint: 'Montant lu sur votre compte' },
      { name: 'openingDate', label: 'Date de ce solde', type: 'date', value: s.treasury.openingDate, hint: 'Les opérations postérieures sont ajoutées' },
    ]) + '<h4>Catégories de dépenses</h4>' + field({ name: 'expenseCategories', label: 'Une catégorie par ligne', type: 'textarea', rows: 8, value: lines(s.expenseCategories), full: true }) + '<p class="hint">Pour recaler la trésorerie à tout moment, remplacez le solde et la date par ceux de votre relevé bancaire.</p><p class="hint"><strong>À valider avec votre expert-comptable</strong> : base de calcul des cotisations sociales, calendrier et montants des acomptes de TVA, exercice comptable (année civile retenue par défaut). Le cockpit n\'invente aucun taux ni montant fiscal.</p>', 'finances');
  },

  alertes(ctx) {
    const a = ctx.state.settings.alerts; const b = ctx.state.settings.backup;
    return formCard('Seuils d\'alerte', fields([
      { name: 'staleProposalDays', label: 'Proposition sans réponse après (jours)', type: 'number', value: a.staleProposalDays },
      { name: 'pipelineCoverage', label: 'Couverture minimale du pipeline (x CA restant)', type: 'number', value: a.pipelineCoverage, hint: 'Ex. 1,2 : la part pondérée du pipeline attendue dans l\'exercice doit valoir au moins 1,2 fois le CA restant à sécuriser' },
      { name: 'endingSoonDays', label: 'Anticiper les fins d\'accompagnement (jours)', type: 'number', value: a.endingSoonDays },
      { name: 'overloadPct', label: 'Alerte de surcharge à partir de (% de capacité)', type: 'percent', value: a.overloadPct },
      { name: 'lowCashThreshold', label: 'Trésorerie minimale (alerte si prévue en dessous)', type: 'money', value: a.lowCashThreshold },
      { name: 'backupReminderDays', label: 'Rappel de sauvegarde après (jours)', type: 'number', value: a.backupReminderDays },
      { name: 'keepDaily', label: 'Versions journalières conservées', type: 'number', value: b.keepDaily },
      { name: 'keepMonthly', label: 'Versions mensuelles conservées', type: 'number', value: b.keepMonthly },
    ]), 'alertes');
  },

  sauvegardes(ctx) {
    const i = backup.info; const demo = ctx.store.mode === 'demo';
    const st = { ok: badge('Active', 'ok'), saving: badge('En cours', 'blue'), error: badge('Échec', 'danger'), permission: badge('Autorisation à renouveler', 'danger'), none: badge('Non configurée', 'warning'), unsupported: badge('Non disponible dans ce navigateur', 'warning'), demo: badge('Désactivée en mode démo') }[i.status];
    const auto = section(`${icon('shield', 18)} Sauvegarde automatique`, `
      <div class="kv"><span>Statut</span><b>${st}</b></div>
      <div class="kv"><span>Dossier</span><b>${i.folder ? esc(i.folder) : '–'}</b></div>
      <div class="kv"><span>Dernière sauvegarde réussie</span><b>${frDateTime(i.lastOk)}</b></div>
      <div class="kv"><span>Dernier export manuel</span><b>${frDateTime(i.lastExport)}</b></div>
      <div class="kv"><span>Chiffrement</span><b>${i.encrypted ? badge('Activé', 'ok') : badge('Désactivé')}</b></div>
      ${i.error ? `<p class="warn-text">${esc(i.error)}</p>` : ''}
      <p class="hint">À chaque modification, l'application écrit <code>cockpit-sauvegarde-actuelle.json</code> dans le dossier choisi, le relit pour vérifier son intégrité, puis tient à jour une version par jour et une par mois dans le sous-dossier <code>versions</code>. Les copies « avant mise à jour », « avant restauration » et « avant import » ne sont jamais supprimées automatiquement.</p>
      <p class="hint"><strong>Dossier local</strong> : choisissez par exemple <code>Documents\\LP Cockpit Sauvegardes</code>. <strong>Dossier OneDrive</strong> : choisissez un dossier dans <code>OneDrive</code> ; la copie dans le cloud est alors gérée par Microsoft (activez le chiffrement ci-dessous dans ce cas).</p>
      <div class="btn-row">${demo ? '' : `<button class="btn btn-primary" data-bk="choose">${icon('folder', 16)}${i.folder ? 'Changer de dossier' : 'Choisir le dossier de sauvegarde'}</button>${i.status === 'permission' ? `<button class="btn" data-bk="reauth">${icon('lock', 16)}Réactiver l'autorisation</button>` : ''}${i.folder ? `<button class="btn" data-bk="now">${icon('save', 16)}Sauvegarder maintenant</button>` : ''}`}</div>`);
    const crypt = section(`${icon('lock', 18)} Chiffrement des sauvegardes`, `<p>Le chiffrement protège vos fichiers de sauvegarde (dossier OneDrive, clé USB, envoi par erreur) avec un mot de passe : AES-256, réalisé localement par Chrome.</p>
      <ul class="bullets"><li>Au quotidien, rien ne change : vous n'avez pas à saisir le mot de passe pour utiliser le cockpit.</li><li>Le mot de passe est demandé uniquement pour restaurer une sauvegarde (par exemple sur un nouvel ordinateur).</li><li><strong>Mot de passe perdu = sauvegardes chiffrées illisibles.</strong> Notez-le dans un gestionnaire de mots de passe ou sur papier rangé en lieu sûr.</li><li>Les données de travail dans Chrome ne sont pas chiffrées : protégez votre session Windows.</li></ul>
      <div class="btn-row">${i.encrypted ? `<button class="btn" data-bk="encpw">Changer le mot de passe</button><button class="btn btn-ghost-danger" data-bk="decrypt">Désactiver le chiffrement</button>` : `<button class="btn btn-primary" data-bk="encrypt" ${demo ? 'disabled' : ''}>${icon('lock', 16)}Activer le chiffrement</button>`}</div>`);
    const manual = section(`${icon('download', 18)} Export et restauration`, `<p>Téléchargez une sauvegarde complète (JSON) à conserver ailleurs (clé USB, disque externe). Restaurez à partir d'un fichier ou d'une version du dossier.</p>
      <div class="btn-row"><button class="btn btn-primary" data-export>${icon('download', 16)}Télécharger une sauvegarde complète</button><label class="btn">${icon('upload', 16)}Restaurer depuis un fichier<input type="file" accept=".json,application/json" data-restore-file hidden></label></div>
      <div id="versions">${i.folder && i.status !== 'permission' ? '<p class="muted small">Chargement des versions...</p>' : '<p class="muted small">Les versions apparaîtront ici une fois le dossier de sauvegarde configuré.</p>'}</div>`);
    return `<div class="grid-2">${auto}${crypt}</div>${manual}`;
  },

  import(ctx) {
    const exp = [['contacts', 'Contacts (CRM)'], ['opportunites', 'Opportunités (affaires)'], ['contrats', 'Contrats clients'], ['echeances', 'Échéances et encaissements'], ['charges', 'Charges'], ['mouvements', 'URSSAF, TVA, prélèvements'], ['actions', 'Actions']];
    return `<div class="grid-2">${section(`${icon('upload', 18)} Importer mon historique et mes données en cours`, `<ol class="steps"><li>Téléchargez le modèle (format Excel français, séparateur point-virgule).</li><li>Remplissez-le dans Excel, une ligne par contact ou par contrat, puis « Enregistrer sous » au format <strong>CSV UTF-8 (délimité par des points-virgules)</strong>.</li><li>Importez-le : l'aperçu signale les erreurs et les doublons avant tout enregistrement.</li></ol>
      <h4>Clients et contrats en cours</h4><p class="hint">Crée le client (ou le rattache s'il existe déjà), le contrat et son échéancier. Indiquez le nombre d'échéances déjà encaissées : elles seront marquées payées à leur date. Les offres doivent exister dans « Offres et tarifs ».</p>
      <div class="btn-row"><button class="btn" data-tpl="contrats">${icon('download', 16)}Modèle clients et contrats</button><label class="btn btn-primary">${icon('upload', 16)}Importer des contrats<input type="file" accept=".csv,text/csv" data-import="contrats" hidden></label></div>
      <h4>Contacts et prospects</h4><p class="hint">Une opportunité est créée seulement si la ligne indique une affaire (étape au-delà de « Contact identifié », offre, montant ou probabilité). Sinon le contact reste un simple prospect.</p>
      <div class="btn-row"><button class="btn" data-tpl="contacts">${icon('download', 16)}Modèle contacts</button><label class="btn btn-primary">${icon('upload', 16)}Importer des contacts<input type="file" accept=".csv,text/csv" data-import="contacts" hidden></label></div>
      <p class="hint">Contrôle des doublons : même email, ou même prénom, nom et entreprise. Une copie de sécurité est faite avant chaque import.</p>`)}
      ${section(`${icon('download', 18)} Exporter pour Excel (CSV)`, `<p class="hint">Fichiers compatibles Excel (UTF-8, point-virgule, décimales à virgule). Pour une sauvegarde complète restaurable, utilisez plutôt l'export JSON (onglet Sauvegardes).</p><div class="btn-col">${exp.map(([k, l]) => `<button class="btn" data-csv="${k}">${icon('file', 16)}${l}</button>`).join('')}</div>`)}</div>`;
  },

  brief(ctx) {
    return section(`${icon('file', 18)} Brief stratégique LP`, `<p>Un résumé structuré de votre situation (objectifs, activités, pipeline, conversions, sources, trésorerie, alertes) à partager avec Claude ou un conseiller pour une analyse stratégique. Il est généré sur cet ordinateur et n'est envoyé nulle part.</p>
      <form data-brief-form class="form-grid">
        <label class="field"><span>Période analysée</span><select name="period">${BRIEF_PERIODS.map(p => `<option value="${p.id}">${esc(p.label)}</option>`).join('')}</select></label>
        <label class="field"><span>Niveau d'anonymisation (à choisir à chaque export)</span><select name="level">${BRIEF_LEVELS.map(l => `<option value="${l.id}">${esc(l.label)}</option>`).join('')}</select><small>${BRIEF_LEVELS.map(l => `${esc(l.label)} : ${esc(l.hint)}`).join('<br>')}</small></label>
      </form>
      <div class="btn-row"><button class="btn btn-primary" data-brief-dl="md">${icon('download', 16)}Télécharger (Markdown)</button><button class="btn" data-brief-dl="json">${icon('download', 16)}Télécharger (JSON)</button><button class="btn" data-brief-copy>${icon('file', 16)}Copier le texte</button></div>
      <h4>Aperçu</h4><pre class="brief-preview" id="brief-preview"></pre>
      <p class="hint">Les emails et téléphones ne figurent jamais dans le Brief, quel que soit le niveau choisi. Relisez l'aperçu avant tout partage.</p>`);
  },

  corbeille(ctx) {
    const s = ctx.state; const items = [];
    const lab = { contacts: 'Contact', opportunities: 'Opportunité', contracts: 'Contrat', cohorts: 'Cohorte', expenses: 'Dépense', recurring: 'Charge récurrente', movements: 'Mouvement', actions: 'Action' };
    for (const k of Object.keys(lab)) for (const x of (s[k] || [])) if (x.deletedAt && !x.deletedWithContact && !x.replacedBy) items.push({ coll: k, x, name: k === 'contacts' ? C.contactName(x) : k === 'contracts' ? `${C.contactName(C.contactById(s, x.contactId))} · ${eur(x.amountHT)}` : k === 'opportunities' ? `${C.contactName(C.contactById(s, x.contactId))} · ${oppKindLabel(x.kind)}` : (x.label || x.title || x.name || '') });
    items.sort((a, b) => b.x.deletedAt.localeCompare(a.x.deletedAt));
    return section(`${icon('trash', 18)} Corbeille`, `<p class="hint">Les éléments supprimés restent ici 30 jours avant suppression définitive automatique. Restaurer un contact restaure aussi ses opportunités et ses contrats.</p>` + (items.length ? `<table class="table"><thead><tr><th>Type</th><th>Élément</th><th>Supprimé le</th><th></th></tr></thead><tbody>${items.map(it => `<tr><td>${lab[it.coll]}</td><td>${esc(it.name)}</td><td>${frDateTime(it.x.deletedAt)}</td><td class="actions"><button class="btn btn-sm" data-restore="${it.coll}|${it.x.id}">${icon('undo', 14)}Restaurer</button><button class="btn btn-sm btn-ghost-danger" data-purge="${it.coll}|${it.x.id}">Supprimer définitivement</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted">La corbeille est vide.</p>'));
  },

  demo(ctx) {
    const demo = ctx.store.mode === 'demo';
    return section(`${icon('eye', 18)} Mode démonstration`, `<p>Le mode démonstration utilise une <strong>base de données séparée</strong> remplie de données fictives (noms inventés, montants d'exemple). Vos données réelles ne sont ni modifiées ni mélangées, et aucune sauvegarde automatique n'est faite en mode démo.</p>
      <p>Mode actuel : <strong>${demo ? 'Démonstration' : 'Mes données réelles'}</strong></p>
      <div class="btn-row">${demo ? `<button class="btn btn-primary" data-demo="exit">Revenir à mes données</button><button class="btn" data-demo="reset">Régénérer les données fictives</button>` : `<button class="btn btn-primary" data-demo="enter">${icon('eye', 16)}Ouvrir la démonstration</button>`}<button class="btn btn-ghost-danger" data-demo="delete">Supprimer la démonstration</button></div>`);
  },

  apropos(ctx) {
    return `<div class="grid-2">${section('Application', `<div class="kv"><span>Version de l'application</span><b>${APP_VERSION}</b></div><div class="kv"><span>Version du format de données</span><b>${SCHEMA_VERSION}</b></div><div class="kv"><span>Stockage protégé contre le nettoyage automatique</span><b id="persist">vérification...</b></div><div class="kv"><span>Espace utilisé par l'application</span><b id="usage">–</b></div><div class="kv"><span>Données créées le</span><b>${frDateTime(ctx.state.meta.createdAt)}</b></div><div class="kv"><span>Dernière modification</span><b>${frDateTime(ctx.state.meta.updatedAt)}</b></div>${ctx.state.meta.lastMigrationReport ? `<div class="kv"><span>Dernière mise au nouveau format</span><b>${frDateTime(ctx.state.meta.lastMigrationReport.at)} ${ctx.state.meta.lastMigrationReport.ok ? badge('sans écart inattendu', 'ok') : badge('à vérifier', 'warning')}</b></div><div class="btn-row"><button class="btn btn-sm" data-mig="view">${icon('eye', 14)}Voir le rapport</button><button class="btn btn-sm" data-mig="dl">${icon('download', 14)}Télécharger le rapport</button></div>` : ''}`)}
      ${section('Confidentialité et limites de sécurité', `<ul class="bullets"><li>Aucune donnée n'est envoyée sur Internet : pas de serveur, pas de compte, pas de statistiques, pas de publicité. Internet sert uniquement à télécharger les mises à jour de l'application elle-même.</li><li>Les données de travail sont stockées dans Chrome (IndexedDB), <strong>non chiffrées</strong>. Toute personne ayant accès à votre session Windows peut les consulter : mot de passe Windows, verrouillage automatique et BitLocker recommandés.</li><li>Le stockage de Chrome peut être effacé (effacement des données de navigation, réinstallation, changement d'ordinateur) : la sauvegarde automatique dans un dossier et les exports réguliers sont indispensables.</li><li>Les fichiers de sauvegarde sont lisibles par quiconque y accède, sauf si le chiffrement est activé.</li><li>Les exports CSV ne sont jamais chiffrés : supprimez-les après usage.</li></ul>`)}</div>`;
  },

  bind(root, ctx) {
    const s = ctx.state;
    root.querySelectorAll('form[data-form]').forEach(form => form.addEventListener('submit', async e => {
      e.preventDefault();
      try {
        const id = form.dataset.form;
        if (id === 'objectifs') {
          const prevYear = Number(s.settings.year);
          await saveSettings(ctx, form, (st, v) => {
            const ny = Math.round(v.year);
            // Changement d'exercice : les objectifs de l'exercice quitté sont archivés (jamais perdus)
            if (ny !== prevYear) { st.yearArchive = st.yearArchive || {}; st.yearArchive[prevYear] = JSON.parse(JSON.stringify({ objectives: st.objectives, activityTargets: st.activityTargets, archivedAt: new Date().toISOString() })); }
            st.year = ny;
            Object.assign(st.objectives, { annualCA: v.annualCA, weeklyLeads: v.weeklyLeads, weeklyOutreach: v.weeklyOutreach, weeklyMeetings: v.weeklyMeetings });
            const m = Array.from({ length: 12 }, (_, i) => v[`m${i}`]); st.objectives.monthly = m.some(x => x !== null) ? m : null;
            for (const a of ACTIVITIES) {
              const t = st.activityTargets[a.id] || (st.activityTargets[a.id] = {});
              t.annualCA = v[`a_${a.id}_annualCA`]; t.averageBasket = v[`a_${a.id}_averageBasket`]; t.cycleDays = v[`a_${a.id}_cycleDays`]; t.proposalToSign = v[`a_${a.id}_proposalToSign`];
              const mm = Array.from({ length: 12 }, (_, i) => v[`a_${a.id}_m${i}`]); t.monthly = mm.some(x => x !== null) ? mm : null;
            }
          }, { year: x => (!(x >= 2020 && x <= 2100) ? 'Année invalide' : null) });
          if (Number(ctx.store.state.settings.year) !== prevYear) toast(`Objectifs ${prevYear} archivés. Exercice piloté : ${ctx.store.state.settings.year}.`, 'info', 7000);
        }
        if (id === 'commercial') await saveSettings(ctx, form, (st, v) => { Object.assign(st.conversion, { leadToMeeting: v.leadToMeeting, meetingHeld: v.meetingHeld, meetingToProposal: v.meetingToProposal, proposalToSign: v.proposalToSign, averageBasket: v.averageBasket }); Object.assign(st.capacity, { maxIndividual: v.maxIndividual, maxHoursWeek: v.maxHoursWeek }); st.work.weeksOffPerYear = v.weeksOffPerYear; st.forecast.defaultCycleDays = v.defaultCycleDays ?? 45; st.forecast.defaultStartDelayDays = v.defaultStartDelayDays ?? 15; const src = unlines(v.sources); if (src.length) st.sources = src; for (const stg of STAGES) if (v[`p_${stg.id}`] !== null) st.stageProbabilities[stg.id] = v[`p_${stg.id}`]; }, { sources: x => (!unlines(x).length ? 'Au moins une source' : null) });
        if (id === 'finances') await saveSettings(ctx, form, (st, v) => { st.tva.defaultRate = v.defaultRate ?? 0; st.tva.regime = v.regime; const sm = String(v.simplifiedMonths || '').split(/[,; ]+/).map(Number).filter(x => x >= 1 && x <= 12); st.tva.simplifiedMonths = sm.length ? [...new Set(sm)].sort((a, b) => a - b) : [7, 12]; st.urssaf.estimatedRate = v.estimatedRate; st.drawings.monthlyPlanned = v.monthlyPlanned; st.treasury.openingBalance = v.openingBalance; st.treasury.openingDate = v.openingDate; const cats = unlines(v.expenseCategories); if (cats.length) st.expenseCategories = cats; }, { openingDate: (x, o) => (o.openingBalance !== null && !x ? 'Indiquez la date du solde' : null) });
        if (id === 'alertes') await saveSettings(ctx, form, (st, v) => { for (const k of ['staleProposalDays', 'pipelineCoverage', 'endingSoonDays', 'overloadPct', 'lowCashThreshold', 'backupReminderDays']) st.alerts[k] = v[k]; st.backup.keepDaily = Math.max(3, v.keepDaily || 30); st.backup.keepMonthly = Math.max(1, v.keepMonthly || 12); });
      } catch (err) { toast(err.message, 'error'); }
    }));
    root.querySelectorAll('[data-offer]').forEach(b => b.addEventListener('click', () => editOffer(ctx, b.dataset.offer === 'new' ? null : b.dataset.offer)));
    // Sauvegardes
    root.querySelectorAll('[data-bk]').forEach(b => b.addEventListener('click', async () => {
      const a = b.dataset.bk;
      try {
        if (a === 'choose') { await backup.chooseFolder(); toast('Dossier de sauvegarde enregistré. Sauvegarde effectuée.', 'success'); }
        if (a === 'reauth') { const ok = await backup.reauthorize(); toast(ok ? 'Sauvegarde réactivée.' : 'Autorisation refusée.', ok ? 'success' : 'error'); }
        if (a === 'now') { const ok = await backup.saveNow('manuelle'); toast(ok ? 'Sauvegarde réussie et vérifiée.' : 'La sauvegarde a échoué : ' + (backup.info.error || ''), ok ? 'success' : 'error'); }
        if (a === 'encrypt' || a === 'encpw') {
          const pw = await modal({ title: a === 'encrypt' ? 'Activer le chiffrement' : 'Nouveau mot de passe', body: fields([{ name: 'p1', label: 'Mot de passe (10 caractères minimum)', type: 'password', required: true, full: true }, { name: 'p2', label: 'Confirmer le mot de passe', type: 'password', required: true, full: true }]) + '<p class="warn-text">Sans ce mot de passe, les sauvegardes chiffrées ne pourront pas être restaurées. Notez-le en lieu sûr.</p>', actions: [{ label: 'Annuler', value: null }, { label: 'Activer', kind: 'primary', onClick: (close, r) => { const p1 = r.querySelector('[name=p1]').value, p2 = r.querySelector('[name=p2]').value; if (p1.length < 10) throw new Error('10 caractères minimum.'); if (p1 !== p2) throw new Error('Les deux mots de passe ne correspondent pas.'); close(p1); } }] });
          if (pw) { await backup.enableEncryption(pw); toast('Chiffrement activé : les prochaines sauvegardes sont chiffrées.', 'success'); }
        }
        if (a === 'decrypt' && await confirmDialog({ title: 'Désactiver le chiffrement', text: 'Les prochaines sauvegardes ne seront plus chiffrées. Les anciennes versions chiffrées restent protégées par l\'ancien mot de passe.', confirmLabel: 'Désactiver', danger: true })) { await backup.disableEncryption(); toast('Chiffrement désactivé.', 'info'); }
      } catch (err) { if (err && err.name === 'AbortError') return; toast(err.message || String(err), 'error', 7000); }
      ctx.rerender();
    }));
    const rf = root.querySelector('[data-restore-file]');
    if (rf) rf.addEventListener('change', async () => { const f = rf.files[0]; rf.value = ''; if (f) await restoreFromText(ctx, await f.text(), `fichier ${f.name}`); });
    const vbox = root.querySelector('#versions');
    if (vbox && backup.info.folder && backup.info.status !== 'permission') backup.listVersions().then(list => {
      vbox.innerHTML = list.length ? `<h4>Versions disponibles dans le dossier « ${esc(backup.info.folder)} »</h4><div class="table-wrap" style="max-height:340px"><table class="table compact"><thead><tr><th>Fichier</th><th>Modifié le</th><th class="num">Taille</th><th></th></tr></thead><tbody>${list.map(v => `<tr><td>${esc(v.name)}</td><td>${frDateTime(new Date(v.modified).toISOString())}</td><td class="num">${Math.max(1, Math.round(v.size / 1024))} Ko</td><td class="actions"><button class="btn btn-sm" data-version="${esc(v.path)}">${icon('undo', 14)}Restaurer</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">Aucune version pour le moment.</p>';
      vbox.querySelectorAll('[data-version]').forEach(b => b.addEventListener('click', async () => { try { await restoreFromText(ctx, await backup.readVersion(b.dataset.version), `version ${b.dataset.version}`); } catch (e) { toast(e.message, 'error'); } }));
    }).catch(e => { vbox.innerHTML = `<p class="warn-text">Impossible de lire le dossier : ${esc(e.message)}</p>`; });
    // Import / export
    root.querySelectorAll('[data-tpl]').forEach(b => b.addEventListener('click', () => backup.downloadText(`modele-import-${b.dataset.tpl}.csv`, templateCSV(b.dataset.tpl), 'text/csv;charset=utf-8')));
    root.querySelectorAll('[data-import]').forEach(inp => inp.addEventListener('change', async () => { const f = inp.files[0]; inp.value = ''; if (!f) return; try { await runImport(ctx, inp.dataset.import, await f.text()); } catch (e) { toast('Import impossible : ' + e.message, 'error', 8000); } }));
    root.querySelectorAll('[data-csv]').forEach(b => b.addEventListener('click', () => { exportCSV(ctx, b.dataset.csv); toast('Fichier CSV téléchargé.', 'success'); }));
    // Corbeille
    root.querySelectorAll('[data-restore]').forEach(b => b.addEventListener('click', async () => { const [coll, id] = b.dataset.restore.split('|'); await ctx.store.update(st => { const x = st[coll].find(y => y.id === id); delete x.deletedAt; if (coll === 'contacts') for (const k of [...st.contracts, ...st.opportunities]) { if (k.contactId === id && k.deletedWithContact) { delete k.deletedAt; delete k.deletedWithContact; } } }); toast('Élément restauré.', 'success'); }));
    root.querySelectorAll('[data-purge]').forEach(b => b.addEventListener('click', async () => { const [coll, id] = b.dataset.purge.split('|'); if (!(await confirmDialog({ title: 'Suppression définitive', text: 'Cet élément sera définitivement supprimé (il restera dans vos anciennes sauvegardes).', confirmLabel: 'Supprimer définitivement', danger: true }))) return; await ctx.store.update(st => { st[coll] = st[coll].filter(y => y.id !== id); if (coll === 'contacts') { st.contracts = st.contracts.filter(k => k.contactId !== id); st.opportunities = st.opportunities.filter(k => k.contactId !== id); } }); toast('Supprimé définitivement.', 'success'); }));
    // Démo
    root.querySelectorAll('[data-demo]').forEach(b => b.addEventListener('click', async () => {
      const a = b.dataset.demo; const { loadDemo } = await import('../demo.js');
      if (a === 'enter') { await loadDemo(false); await backup.init(); toast('Mode démonstration : données fictives.', 'info'); }
      if (a === 'exit') { await ctx.store.setMode('real'); await backup.init(); toast('Retour à vos données réelles.', 'success'); }
      if (a === 'reset') { await loadDemo(true); toast('Données fictives régénérées.', 'success'); }
      if (a === 'delete' && await confirmDialog({ title: 'Supprimer la démonstration', text: 'Les données fictives seront effacées. Vos données réelles ne sont pas concernées.', confirmLabel: 'Supprimer', danger: true })) { await ctx.store.deleteDemo(); await backup.init(); toast('Démonstration supprimée.', 'success'); }
      ctx.rerender();
    }));
    // À propos : rapport de migration
    root.querySelectorAll('[data-mig]').forEach(b => b.addEventListener('click', async () => { const r = ctx.state.meta.lastMigrationReport; if (!r) return; if (b.dataset.mig === 'view') await showMigrationReport(r); else backup.downloadText(`rapport-migration-format-${r.from}-vers-${r.to}.md`, reportToMarkdown(r), 'text/markdown'); }));
    // Brief stratégique
    const bf = root.querySelector('[data-brief-form]');
    if (bf) {
      const preview = () => { const v = Object.fromEntries(new FormData(bf).entries()); const b = buildBrief(ctx.state, { period: v.period, level: v.level, ref: ctx.ref }); root.querySelector('#brief-preview').textContent = b.markdown; return b; };
      bf.addEventListener('change', preview); preview();
      root.querySelectorAll('[data-brief-dl]').forEach(btn => btn.addEventListener('click', () => {
        const b = preview(); const stamp = today();
        if (btn.dataset.briefDl === 'md') backup.downloadText(`brief-strategique-lp-${stamp}.md`, b.markdown, 'text/markdown');
        else backup.downloadText(`brief-strategique-lp-${stamp}.json`, JSON.stringify(b.json, null, 2), 'application/json');
        toast(`Brief téléchargé (${BRIEF_LEVELS.find(l => l.id === b.level).label.toLowerCase()}). Relisez-le avant de le partager.`, 'success', 6000);
      }));
      const cp = root.querySelector('[data-brief-copy]'); if (cp) cp.addEventListener('click', async () => { try { await navigator.clipboard.writeText(preview().markdown); toast('Brief copié dans le presse-papiers.', 'success'); } catch { toast('Copie impossible : utilisez le téléchargement.', 'error'); } });
    }
    // À propos
    const pe = root.querySelector('#persist');
    if (pe && navigator.storage) { (navigator.storage.persisted ? navigator.storage.persisted() : Promise.resolve(false)).then(p => { pe.innerHTML = p ? badge('Oui', 'ok') : badge('Non accordé par Chrome', 'warning'); }); if (navigator.storage.estimate) navigator.storage.estimate().then(e => { root.querySelector('#usage').textContent = `${Math.round((e.usage || 0) / 1024)} Ko`; }); }
  },
};

async function editOffer(ctx, id) {
  const s = ctx.state.settings; const o = id ? s.offers.find(x => x.id === id) : { tvaRate: s.tva.defaultRate, paymentMode: 'mensuel', active: true };
  const used = id && ctx.state.contracts.some(k => k.offerId === id && !k.deletedAt);
  return modal({
    title: id ? `Offre : ${o.name}` : 'Nouvelle offre', wide: true,
    body: fields([
      { name: 'name', label: 'Nom de l\'offre', required: true, value: o.name, full: true },
      { name: 'kind', label: 'Type', type: 'select', empty: false, options: OFFER_KINDS.map(k => ({ value: k.id, label: k.label })), value: o.kind || 'individuel' },
      { name: 'activity', label: 'Activité de rattachement', type: 'select', empty: false, options: ACTIVITIES.map(a => ({ value: a.id, label: a.label })), value: o.activity || DEFAULT_ACTIVITY_BY_KIND[o.kind || 'individuel'], hint: 'Modifiable contrat par contrat' },
      { name: 'priceHT', label: 'Prix de vente HT (par client)', type: 'money', value: o.priceHT, hint: 'Pour Les Pépites : tarif de référence, ajustable par participant' },
      { name: 'tvaRate', label: 'Taux de TVA', type: 'percent', value: o.tvaRate },
      { name: 'durationMonths', label: 'Durée (mois)', type: 'number', value: o.durationMonths },
      { name: 'sessions', label: 'Nombre de séances prévues', type: 'number', value: o.sessions },
      { name: 'hoursPerMonth', label: 'Heures de travail par mois', type: 'number', value: o.hoursPerMonth, hint: 'Prestation + préparation + suivi, pour la charge de travail' },
      { name: 'paymentMode', label: 'Paiement par défaut', type: 'select', empty: false, options: PAYMENT_MODES.map(p => ({ value: p.id, label: p.label })), value: o.paymentMode },
      { name: 'installments', label: 'Nombre de mensualités par défaut', type: 'number', value: o.installments },
      { name: 'startDelayDays', label: 'Délai signature → démarrage (jours)', type: 'number', value: o.startDelayDays, hint: `Vide = valeur par défaut (${s.forecast.defaultStartDelayDays} j)` },
      { name: 'active', label: 'Offre active (proposée dans les formulaires)', type: 'checkbox', value: o.active !== false, full: true },
    ]),
    actions: [
      ...(id ? [{ label: used ? 'Désactiver' : 'Supprimer', kind: 'ghost-danger', icon: 'trash', onClick: async close => {
        if (used) { await ctx.store.update(st => { st.settings.offers.find(x => x.id === id).active = false; }); toast('Offre utilisée par des contrats : elle a été désactivée.', 'info'); return close(null); }
        if (await confirmDialog({ title: 'Supprimer l\'offre', text: `Supprimer « ${esc(o.name)} » ?`, danger: true, confirmLabel: 'Supprimer' })) { await ctx.store.update(st => { st.settings.offers = st.settings.offers.filter(x => x.id !== id); }); close(null); }
      } }] : []),
      { label: 'Annuler', value: null },
      { label: 'Enregistrer', kind: 'primary', icon: 'check', onClick: async (close, root) => {
        const v = readForm(root, { installments: x => (x !== null && !(x >= 1 && x <= 60) ? 'Entre 1 et 60' : null) });
        if (v.tvaRate === null) v.tvaRate = 0;
        await ctx.store.update(st => { let t = id ? st.settings.offers.find(x => x.id === id) : null; if (!t) { t = { id: uid('off') }; st.settings.offers.push(t); } Object.assign(t, v); });
        close(true); toast('Offre enregistrée.', 'success');
      } },
    ],
  });
}
