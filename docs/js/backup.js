// Sauvegarde automatique dans un dossier choisi (local ou OneDrive) via l'API File System Access de Chrome.
// - un fichier « actuel » réécrit à chaque modification, puis relu et vérifié ;
// - une version datée par jour (30 dernières conservées par défaut) et une version par mois (12 conservées) ;
// - des copies de sécurité « avant mise à jour / restauration / import » jamais supprimées automatiquement.
import { store } from './store.js';
import { buildBackup, openBackup, deriveKey, newSalt } from './backupfile.js';
import { pad } from './util.js';

const CURRENT = 'cockpit-sauvegarde-actuelle.json';
const VERSIONS = 'versions';

function stamp(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function stampTime(d = new Date()) { return `${stamp(d)}_${pad(d.getHours())}h${pad(d.getMinutes())}`; }

export const backup = {
  info: { supported: typeof window !== 'undefined' && 'showDirectoryPicker' in window, folder: null, status: 'none', lastOk: null, error: null, encrypted: false, lastExport: null },
  dir: null, key: null, salt: null, timer: null, listeners: new Set(), saving: false, again: false,

  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
  emit() { for (const fn of this.listeners) fn(this.info); },
  set(patch) { Object.assign(this.info, patch); this.emit(); },

  async init() {
    this.dir = await store.kvGet('backupDir') || null;
    this.key = await store.kvGet('cryptoKey') || null;
    this.salt = await store.kvGet('cryptoSalt') || null;
    this.info.encrypted = !!(this.key && this.salt);
    this.info.lastOk = await store.kvGet('lastBackupOk') || null;
    this.info.lastExport = await store.kvGet('lastExport') || null;
    if (this.dir) {
      this.info.folder = this.dir.name;
      const p = await this.dir.queryPermission({ mode: 'readwrite' }).catch(() => 'denied');
      this.info.status = p === 'granted' ? 'ok' : 'permission';
    } else this.info.status = this.info.supported ? 'none' : 'unsupported';
    if (store.mode === 'demo') this.info.status = 'demo';
    this.emit();
  },

  async chooseFolder() {
    if (!this.info.supported) throw new Error('Votre navigateur ne permet pas de choisir un dossier. Utilisez Google Chrome à jour.');
    const dir = await window.showDirectoryPicker({ id: 'lp-cockpit-sauvegardes', mode: 'readwrite', startIn: 'documents' });
    this.dir = dir; await store.kvSet('backupDir', dir);
    this.set({ folder: dir.name, status: 'ok', error: null });
    await this.saveNow('premiere');
  },
  async forgetFolder() { this.dir = null; await store.kvDel('backupDir'); this.set({ folder: null, status: this.info.supported ? 'none' : 'unsupported' }); },

  // Doit être appelée depuis un clic (exigence de sécurité du navigateur)
  async reauthorize() {
    if (!this.dir) return false;
    const p = await this.dir.requestPermission({ mode: 'readwrite' });
    if (p === 'granted') { this.set({ status: 'ok', error: null }); await this.saveNow('reprise'); return true; }
    this.set({ status: 'permission' }); return false;
  },

  schedule() {
    if (store.mode === 'demo' || !this.dir) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.saveNow('auto'), 1200);
  },

  async ensurePermission() {
    const p = await this.dir.queryPermission({ mode: 'readwrite' }).catch(() => 'denied');
    if (p !== 'granted') { this.set({ status: 'permission', error: 'Autorisation d\'accès au dossier perdue.' }); return false; }
    return true;
  },

  async writeFile(dirHandle, name, text) {
    const fh = await dirHandle.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(new Blob([text], { type: 'application/json' }));
    await w.close();
    return fh;
  },

  async saveNow(reason = 'auto') {
    if (store.mode === 'demo' || !this.dir) return false;
    if (this.saving) { this.again = true; return false; }
    this.saving = true;
    try {
      if (!(await this.ensurePermission())) return false;
      this.set({ status: 'saving' });
      const text = await buildBackup(store.state, { key: this.key, salt: this.salt, reason });
      const fh = await this.writeFile(this.dir, CURRENT, text);
      // Relecture et vérification de ce qui a réellement été écrit
      const written = await (await fh.getFile()).text();
      await openBackup(written, { key: this.key });
      const vdir = await this.dir.getDirectoryHandle(VERSIONS, { create: true });
      await this.writeFile(vdir, `cockpit-jour-${stamp()}.json`, text);
      const monthName = `cockpit-mois-${stamp().slice(0, 7)}.json`;
      let hasMonth = true; try { await vdir.getFileHandle(monthName); } catch { hasMonth = false; }
      if (!hasMonth) await this.writeFile(vdir, monthName, text);
      await this.rotate(vdir);
      const now = new Date().toISOString();
      await store.kvSet('lastBackupOk', now);
      this.set({ status: 'ok', lastOk: now, error: null });
      return true;
    } catch (e) {
      const msg = e && e.name === 'NotAllowedError' ? 'Autorisation refusée par le navigateur.' : e && e.name === 'NotFoundError' ? 'Le dossier de sauvegarde est introuvable (déplacé, renommé ou OneDrive déconnecté ?).' : (e && e.message) || String(e);
      this.set({ status: e && e.name === 'NotAllowedError' ? 'permission' : 'error', error: msg });
      return false;
    } finally {
      this.saving = false;
      if (this.again) { this.again = false; this.schedule(); }
    }
  },

  async rotate(vdir) {
    const s = store.state.settings.backup; const days = [], months = [];
    for await (const [name] of vdir.entries()) {
      if (/^cockpit-jour-\d{4}-\d{2}-\d{2}\.json$/.test(name)) days.push(name);
      else if (/^cockpit-mois-\d{4}-\d{2}\.json$/.test(name)) months.push(name);
    }
    days.sort().reverse(); months.sort().reverse();
    for (const n of days.slice(Math.max(1, Number(s.keepDaily) || 30))) await vdir.removeEntry(n).catch(() => {});
    for (const n of months.slice(Math.max(1, Number(s.keepMonthly) || 12))) await vdir.removeEntry(n).catch(() => {});
  },

  // Copie de sécurité ponctuelle (avant mise à jour, restauration, import, migration...)
  async snapshot(label, stateOverride = null) {
    const st = stateOverride || store.state;
    const text = await buildBackup(st, { key: this.key, salt: this.salt, reason: label });
    const name = `cockpit-avant-${label}-${stampTime()}.json`;
    if (store.mode !== 'demo' && this.dir && (await this.ensurePermission().catch(() => false))) {
      try { const vdir = await this.dir.getDirectoryHandle(VERSIONS, { create: true }); await this.writeFile(vdir, name, text); return { where: 'dossier', name }; } catch { /* on télécharge à la place */ }
    }
    this.downloadText(name, text);
    return { where: 'téléchargements', name };
  },

  downloadText(name, text, type = 'application/json') {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  },
  async exportNow() {
    const text = await buildBackup(store.state, { key: this.key, salt: this.salt, reason: 'export' });
    this.downloadText(`lp-cockpit-sauvegarde-${stampTime()}${store.mode === 'demo' ? '-DEMO' : ''}.json`, text);
    if (store.mode !== 'demo') { const now = new Date().toISOString(); await store.kvSet('lastExport', now); this.set({ lastExport: now }); }
  },

  async listVersions() {
    if (!this.dir || !(await this.ensurePermission())) return [];
    const out = [];
    try { const f = await (await this.dir.getFileHandle(CURRENT)).getFile(); out.push({ name: CURRENT, path: CURRENT, size: f.size, modified: f.lastModified }); } catch { /* absent */ }
    try {
      const vdir = await this.dir.getDirectoryHandle(VERSIONS);
      for await (const [name, h] of vdir.entries()) if (h.kind === 'file' && name.endsWith('.json')) { const f = await h.getFile(); out.push({ name, path: `${VERSIONS}/${name}`, size: f.size, modified: f.lastModified }); }
    } catch { /* pas encore de versions */ }
    return out.sort((a, b) => b.modified - a.modified);
  },
  async readVersion(path) {
    const parts = path.split('/'); let d = this.dir;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
    return (await (await d.getFileHandle(parts[parts.length - 1])).getFile()).text();
  },

  async enableEncryption(password) {
    if (!password || password.length < 10) throw new Error('Le mot de passe doit contenir au moins 10 caractères.');
    const salt = newSalt(); const key = await deriveKey(password, salt);
    this.key = key; this.salt = salt; await store.kvSet('cryptoKey', key); await store.kvSet('cryptoSalt', salt);
    this.set({ encrypted: true }); await this.saveNow('chiffrement');
  },
  async disableEncryption() {
    this.key = null; this.salt = null; await store.kvDel('cryptoKey'); await store.kvDel('cryptoSalt');
    this.set({ encrypted: false }); await this.saveNow('dechiffrement');
  },
};
