// Fonctions utilitaires pures (dates, montants, identifiants, échappement HTML).
// Aucune dépendance au navigateur : ce module est testable sous Node.

export function uid(prefix = 'id') {
  const rnd = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2));
  return `${prefix}_${rnd}`;
}

export function esc(v) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Nombres et montants ----------
export function num(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/\s| | |€/g, '').replace(',', '.');
  if (s === '' || !/^-?\d*\.?\d+$/.test(s)) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}
export const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
export const sum = (arr, f = x => x) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);

const eurFmt = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const eurFmt2 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nbFmt = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
export function eur(n, cents = false) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  return (cents ? eurFmt2 : eurFmt).format(n).replace(/ /g, ' ');
}
export function nb(n) { return (n === null || n === undefined || !Number.isFinite(n)) ? '–' : nbFmt.format(n).replace(/ /g, ' '); }
export function pct(n, digits = 0) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  return n.toLocaleString('fr-FR', { maximumFractionDigits: digits, minimumFractionDigits: digits }) + ' %';
}
export const ttc = (ht, rate) => round2((Number(ht) || 0) * (1 + (Number(rate) || 0) / 100));
export const tvaOfTtc = (ttcAmount, rate) => round2((Number(ttcAmount) || 0) * (Number(rate) || 0) / (100 + (Number(rate) || 0)));

// ---------- Dates (chaînes ISO AAAA-MM-JJ, heure locale) ----------
export function pad(n) { return String(n).padStart(2, '0'); }
export function iso(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
let _today = null; // surchargeable pour les tests
export function setToday(s) { _today = s; }
export function today() { return _today || iso(new Date()); }
export function parseIso(s) {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) ? dt : null;
}
export function isValidIso(s) { return parseIso(s) !== null; }
// Accepte JJ/MM/AAAA, JJ-MM-AAAA, AAAA-MM-JJ
export function parseFrDate(s) {
  if (!s) return null;
  s = String(s).trim();
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) {
    let y = Number(m[3]); if (y < 100) y += 2000;
    const out = `${y}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
    return isValidIso(out) ? out : null;
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) { const out = `${m[1]}-${m[2]}-${m[3]}`; return isValidIso(out) ? out : null; }
  return null;
}
export function frDate(s) {
  const d = parseIso(s); if (!d) return '–';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
export function frDateTime(isoTs) {
  if (!isoTs) return '–';
  const d = new Date(isoTs); if (isNaN(d)) return '–';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} à ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function addDays(s, n) { const d = parseIso(s); d.setDate(d.getDate() + n); return iso(d); }
export function addMonths(s, n) {
  const d = parseIso(s); const day = d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(day, last));
  return iso(t);
}
export function diffDays(a, b) { // b - a en jours
  const da = parseIso(a), db = parseIso(b); if (!da || !db) return null;
  return Math.round((Date.UTC(db.getFullYear(), db.getMonth(), db.getDate()) - Date.UTC(da.getFullYear(), da.getMonth(), da.getDate())) / 86400000);
}
export function monthKey(s) { return s ? s.slice(0, 7) : null; }
export function monthStart(key) { return `${key}-01`; }
export function monthEnd(key) { const [y, m] = key.split('-').map(Number); return iso(new Date(y, m, 0)); }
export function addMonthKey(key, n) { const [y, m] = key.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_C = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export function monthLabel(key, short = false) { const [y, m] = key.split('-').map(Number); return `${(short ? MOIS_C : MOIS)[m - 1]} ${short ? String(y).slice(2) : y}`; }
export function weekStart(s) { const d = parseIso(s); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return iso(d); }
export function weekKey(s) { return weekStart(s); }
export function inRange(s, from, to) { return !!s && s >= from && s <= to; }
export function periodBounds(kind, ref) {
  const d = parseIso(ref); const y = d.getFullYear(); const m = d.getMonth();
  if (kind === 'month') return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)), label: monthLabel(`${y}-${pad(m + 1)}`) };
  if (kind === 'quarter') { const q = Math.floor(m / 3); return { from: iso(new Date(y, q * 3, 1)), to: iso(new Date(y, q * 3 + 3, 0)), label: `T${q + 1} ${y}` }; }
  if (kind === 'week') { const f = weekStart(ref); return { from: f, to: addDays(f, 6), label: `semaine du ${frDate(f)}` }; }
  return { from: `${y}-01-01`, to: `${y}-12-31`, label: `année ${y}` };
}

export function normalize(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9@.]+/g, ' ').trim();
}
export function clone(o) { return JSON.parse(JSON.stringify(o)); }
