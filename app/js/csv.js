// Lecture et écriture CSV compatibles Excel (version française) : séparateur « ; », UTF-8 avec BOM, décimales à virgule.
import { normalize, parseFrDate, num, uid, frDate, today } from './util.js';
import { STAGES, ACTIVITIES } from './schema.js';
import { addDays } from './util.js';

export function parseCSV(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const firstLine = text.split(/\r?\n/)[0] || '';
  const sep = (firstLine.match(/;/g) || []).length >= (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = []; let field = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(f => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field); if (row.some(f => f.trim() !== '')) rows.push(row);
  if (!rows.length) return { headers: [], records: [] };
  const headers = rows[0].map(h => h.trim());
  const records = rows.slice(1).map(r => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? '').trim()])));
  return { headers, records };
}

function cell(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v).replace('.', ',');
  const s = String(v);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCSV(headers, rows) {
  return '﻿' + [headers.map(cell).join(';')].concat(rows.map(r => r.map(cell).join(';'))).join('\r\n');
}

// ---------- Modèles d'import ----------
// « Secteur » (anciennement « Activité ») = secteur d'activité du contact. « Activité économique » = l'un des 4 moteurs.
export const CONTACT_COLUMNS = ['Prénom', 'Nom', 'Entreprise', 'Secteur', 'Email', 'Téléphone', 'Source', 'Entrant ou sortant', 'Date premier contact', 'Étape', 'Offre', 'Besoin', 'Montant potentiel', 'Probabilité', 'Prochaine action', 'Date de relance', 'Notes'];
export const CONTRACT_COLUMNS = ['Prénom', 'Nom', 'Entreprise', 'Email', 'Téléphone', 'Source', 'Offre', 'Activité économique', 'Montant HT', 'Taux TVA', 'Date de signature', 'Date de début', 'Date de fin', 'Modalité de paiement', 'Nombre de mensualités', 'Échéances déjà encaissées', 'Séances prévues', 'Séances réalisées', 'Groupe', 'Notes'];
export function templateCSV(kind) {
  const t = today();
  if (kind === 'contacts') return toCSV(CONTACT_COLUMNS, [['Exemple', 'Fictif', 'Société Exemple', 'Conseil', 'exemple@exemple.fr', '0600000000', 'LinkedIn', 'entrant', frDate(t), 'Intérêt exprimé', '', 'Structurer sa prospection', '3000', '30', 'Envoyer un message', frDate(t), 'Ligne d\'exemple à supprimer']]);
  return toCSV(CONTRACT_COLUMNS, [['Exemple', 'Fictif', 'Société Exemple', 'exemple@exemple.fr', '', 'Recommandations', 'Nom exact d\'une de vos offres', '', '3000', '20', frDate(addDays(t, -120)), frDate(addDays(t, -105)), '', 'mensuel', '6', '3', '12', '6', '', 'Ligne d\'exemple à supprimer (Activité économique vide = celle de l\'offre)']]);
}
function activityFromLabel(l) {
  const n = normalize(l); if (!n) return null;
  const a = ACTIVITIES.find(x => normalize(x.label) === n || normalize(x.short) === n || x.id === n);
  return a ? a.id : undefined;
}

const pick = (rec, ...names) => {
  for (const n of names) { const k = Object.keys(rec).find(h => normalize(h) === normalize(n)); if (k !== undefined && rec[k] !== '') return rec[k]; }
  return '';
};
export function duplicateKey(c) {
  if (c.email) return 'e:' + normalize(c.email);
  return 'n:' + normalize(`${c.firstName} ${c.lastName} ${c.company}`);
}
export function findDuplicate(contacts, c) {
  const email = normalize(c.email); const name = normalize(`${c.firstName} ${c.lastName}`); const comp = normalize(c.company);
  return contacts.find(x => !x.deletedAt && ((email && normalize(x.email) === email) || (name && normalize(`${x.firstName} ${x.lastName}`) === name && normalize(x.company) === comp))) || null;
}
function stageFromLabel(l) {
  const n = normalize(l); if (!n) return null;
  const s = STAGES.find(s => normalize(s.label) === n || s.id === n);
  return s ? s.id : null;
}

// Analyse un fichier d'import et prépare un aperçu. Rien n'est enregistré à ce stade.
export function analyseImport(kind, text, state) {
  const { records } = parseCSV(text);
  const rows = []; const seen = new Map();
  records.forEach((rec, idx) => {
    const errors = []; const warn = [];
    const c = {
      firstName: pick(rec, 'Prénom', 'Prenom'), lastName: pick(rec, 'Nom'), company: pick(rec, 'Entreprise', 'Société'),
      sector: pick(rec, 'Secteur', 'Activité'), email: pick(rec, 'Email', 'E-mail', 'Mail'), phone: pick(rec, 'Téléphone', 'Tel'),
      source: pick(rec, 'Source'),
    };
    if (!c.firstName && !c.lastName && !c.company) errors.push('Nom, prénom ou entreprise obligatoire');
    if (c.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email)) errors.push('Email invalide');
    if (c.source && !state.settings.sources.some(s => normalize(s) === normalize(c.source))) warn.push(`Source « ${c.source} » ajoutée à la liste`);
    const row = { line: idx + 2, contact: c, errors, warn };
    if (kind === 'contacts') {
      const fc = pick(rec, 'Date premier contact');
      c.firstContactDate = fc ? parseFrDate(fc) : today(); if (fc && !c.firstContactDate) errors.push(`Date premier contact invalide (${fc})`);
      const dir = normalize(pick(rec, 'Entrant ou sortant')); c.direction = dir.startsWith('entr') ? 'entrant' : 'sortant';
      const st = pick(rec, 'Étape', 'Etape'); c.stage = st ? stageFromLabel(st) : 'identifie'; if (st && !c.stage) { errors.push(`Étape inconnue (${st})`); }
      c.need = pick(rec, 'Besoin');
      const offName = pick(rec, 'Offre');
      if (offName) { const of = state.settings.offers.find(o => normalize(o.name) === normalize(offName)); if (of) c.offerId = of.id; else warn.push(`Offre « ${offName} » introuvable : ignorée`); }
      const amt = pick(rec, 'Montant potentiel'); c.amount = amt ? num(amt) : null; if (amt && c.amount === null) errors.push(`Montant invalide (${amt})`);
      const pr = pick(rec, 'Probabilité'); c.probability = pr ? num(pr.replace('%', '')) : null; if (pr && (c.probability === null || c.probability < 0 || c.probability > 100)) errors.push('Probabilité entre 0 et 100');
      c.nextAction = pick(rec, 'Prochaine action');
      const nd = pick(rec, 'Date de relance'); c.nextActionDate = nd ? parseFrDate(nd) : null; if (nd && !c.nextActionDate) errors.push(`Date de relance invalide (${nd})`);
      c.notes = pick(rec, 'Notes');
    } else {
      const offerName = pick(rec, 'Offre');
      const offer = state.settings.offers.find(o => normalize(o.name) === normalize(offerName)) || state.settings.offers.find(o => offerName && normalize(o.name).includes(normalize(offerName)));
      if (!offer) errors.push(`Offre introuvable (${offerName || 'vide'}) : créez-la d'abord dans Paramètres > Offres`);
      const k = { offerId: offer ? offer.id : null };
      const actL = pick(rec, 'Activité économique'); k.activity = activityFromLabel(actL) || null; if (actL && activityFromLabel(actL) === undefined) errors.push(`Activité économique inconnue (${actL}) : ${ACTIVITIES.map(a => a.label).join(', ')}`);
      const amt = pick(rec, 'Montant HT'); k.amountHT = num(amt); if (!(k.amountHT > 0)) errors.push('Montant HT obligatoire et positif');
      const tv = pick(rec, 'Taux TVA'); k.tvaRate = tv === '' ? (offer ? offer.tvaRate : state.settings.tva.defaultRate) : num(tv.replace('%', '')); if (k.tvaRate === null) errors.push('Taux de TVA invalide');
      for (const [field, label, req] of [['signDate', 'Date de signature', false], ['startDate', 'Date de début', true], ['endDate', 'Date de fin', false]]) {
        const v = pick(rec, label); k[field] = v ? parseFrDate(v) : null;
        if (v && !k[field]) errors.push(`${label} invalide (${v})`); else if (req && !v) errors.push(`${label} obligatoire`);
      }
      if (!k.signDate) k.signDate = k.startDate;
      if (k.startDate && k.endDate && k.endDate < k.startDate) errors.push('La date de fin précède la date de début');
      const mode = normalize(pick(rec, 'Modalité de paiement')); k.paymentMode = mode.startsWith('comp') || mode.includes('une fois') ? 'comptant' : 'mensuel';
      k.installmentsCount = num(pick(rec, 'Nombre de mensualités')) || (k.paymentMode === 'comptant' ? 1 : (offer && offer.installments) || 1);
      k.paidCount = num(pick(rec, 'Échéances déjà encaissées', 'Echeances deja encaissees')) || 0;
      k.sessionsPlanned = num(pick(rec, 'Séances prévues')); k.sessionsDone = num(pick(rec, 'Séances réalisées')) || 0;
      k.groupName = pick(rec, 'Groupe'); k.notes = pick(rec, 'Notes');
      row.contract = k;
    }
    const existing = findDuplicate(state.contacts, c);
    const key = duplicateKey(c);
    if (existing) row.duplicate = { type: 'existant', contactId: existing.id };
    if (kind === 'contrats' && existing && row.contract && state.contracts.some(x => !x.deletedAt && x.contactId === existing.id && x.offerId === row.contract.offerId && x.startDate === row.contract.startDate)) row.contractDuplicate = true;
    else if (seen.has(key)) row.duplicate = { type: 'fichier', line: seen.get(key) };
    else seen.set(key, row.line);
    rows.push(row);
  });
  return rows;
}

export { uid };
