// Format des fichiers de sauvegarde : empreinte d'intégrité SHA-256 et chiffrement facultatif AES-GCM 256 bits.
// Utilise uniquement l'API Web Crypto intégrée au navigateur (aucun service externe).
import { BACKUP_FORMAT, APP_VERSION, validateState, needsMigration, migrate, hydrate, stateSummary } from './schema.js';
import { migrationReport } from './report.js';

const enc = new TextEncoder(); const dec = new TextDecoder();
const b64 = buf => { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const PBKDF2_ITERATIONS = 310000;

export async function sha256(text) {
  const h = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join('');
}
export function newSalt() { return b64(crypto.getRandomValues(new Uint8Array(16))); }
export async function deriveKey(password, saltB64, iterations = PBKDF2_ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: unb64(saltB64), iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// Construit le contenu texte d'un fichier de sauvegarde
export async function buildBackup(state, { key = null, salt = null, reason = 'auto' } = {}) {
  const payload = JSON.stringify(state);
  const checksum = await sha256(payload);
  const head = { format: BACKUP_FORMAT, formatVersion: 1, appVersion: APP_VERSION, schemaVersion: state.meta.schemaVersion, createdAt: new Date().toISOString(), reason, demo: !!state.meta.demo, summary: stateSummary(state) };
  if (key && salt) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify({ checksum, payload })));
    return JSON.stringify({ ...head, encrypted: true, kdf: { name: 'PBKDF2-SHA256', salt, iterations: PBKDF2_ITERATIONS }, iv: b64(iv), data: b64(ct) });
  }
  return JSON.stringify({ ...head, encrypted: false, checksum, data: state });
}

export function readHeader(text) {
  let obj; try { obj = JSON.parse(text); } catch { throw new Error('Le fichier est illisible ou incomplet (JSON invalide). Il est peut-être corrompu.'); }
  if (!obj || obj.format !== BACKUP_FORMAT) throw new Error('Ce fichier n\'est pas une sauvegarde de LP Business Cockpit 360°.');
  return obj;
}

// Lit, déchiffre et vérifie une sauvegarde. Retourne l'état prêt à être restauré (migré si nécessaire).
export async function openBackup(text, { password = null, key = null } = {}) {
  const obj = readHeader(text);
  let state, checksum, payloadText;
  if (obj.encrypted) {
    let k = key;
    if (!k) { if (!password) { const e = new Error('Cette sauvegarde est chiffrée : saisissez le mot de passe.'); e.needPassword = true; throw e; } k = await deriveKey(password, obj.kdf.salt, obj.kdf.iterations); }
    let plain;
    try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(obj.iv) }, k, unb64(obj.data)); }
    catch { const e = new Error('Mot de passe incorrect ou fichier altéré.'); e.needPassword = true; throw e; }
    const inner = JSON.parse(dec.decode(plain)); checksum = inner.checksum; payloadText = inner.payload;
    state = JSON.parse(payloadText);
  } else {
    state = obj.data; checksum = obj.checksum; payloadText = JSON.stringify(state);
  }
  const actual = await sha256(payloadText);
  if (actual !== checksum) throw new Error('Contrôle d\'intégrité échoué : le contenu ne correspond pas à son empreinte. Le fichier a été modifié ou endommagé. Utilisez une version précédente.');
  const errors = validateState(state);
  if (errors.length) throw new Error('Sauvegarde incohérente : ' + errors.join(' '));
  let migrated = false, report = null;
  if (needsMigration(state)) {
    const original = JSON.parse(JSON.stringify(state));
    state = hydrate(migrate(state)); migrated = true;
    try { report = migrationReport(original, state); } catch (e) { report = { ok: false, error: String(e && e.message || e) }; }
  } else state = hydrate(state);
  return { state, header: obj, migrated, report, summary: stateSummary(state) };
}
