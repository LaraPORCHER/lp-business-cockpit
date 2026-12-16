// Stockage local (IndexedDB) et gestion de l'état de l'application.
import { emptyState, hydrate, needsMigration, migrate, SCHEMA_VERSION, APP_VERSION } from './schema.js';
import { migrationReport } from './report.js';
import { clone } from './util.js';

const DB_REAL = 'lp-business-cockpit';
const DB_DEMO = 'lp-business-cockpit-demo';

function openDB(name) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains('data')) db.createObjectStore('data'); if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv'); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function tx(db, store, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode); const s = t.objectStore(store); let out;
    const r = fn(s); if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => resolve(out); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error || new Error('Transaction annulée'));
  });
}

export const store = {
  state: null, mode: 'real', db: null, realDb: null, listeners: new Set(), channel: null, onSaved: null, onExternalChange: null,

  async init() {
    this.realDb = await openDB(DB_REAL);
    this.mode = (await this.kvGet('mode')) === 'demo' ? 'demo' : 'real';
    await this.load();
    try { this.channel = new BroadcastChannel('lp-cockpit'); this.channel.onmessage = async ev => { if (ev.data && ev.data.type === 'changed' && ev.data.mode === this.mode) { await this.load(); this.emit(); this.onExternalChange && this.onExternalChange(); } }; } catch { /* non disponible */ }
  },
  async load() {
    if (this.db && this.db !== this.realDb) { this.db.close(); this.db = null; }
    this.db = this.mode === 'demo' ? await openDB(DB_DEMO) : this.realDb;
    let st = await tx(this.db, 'data', 'readonly', s => s.get('state'));
    this.pendingMigration = null;
    if (!st) { st = emptyState({ demo: this.mode === 'demo' }); await tx(this.db, 'data', 'readwrite', s => s.put(st, 'state')); }
    else if (needsMigration(st)) { this.pendingMigration = { from: st.meta.schemaVersion, to: SCHEMA_VERSION, original: clone(st) }; }
    this.state = hydrate(st);
    return this.state;
  },
  // Applique la migration après qu'une sauvegarde de sécurité a été faite par l'appelant.
  // L'ancien état est aussi conservé tel quel dans le stockage local (clé « state-avant-format-N »).
  async applyMigration() {
    if (!this.pendingMigration) return null;
    const pm = this.pendingMigration;
    await tx(this.db, 'data', 'readwrite', s => s.put(pm.original, `state-avant-format-${pm.from}`));
    const migrated = hydrate(migrate(clone(pm.original)));
    let report;
    try { report = migrationReport(pm.original, migrated); } catch (e) { report = { ok: false, error: String((e && e.message) || e), at: new Date().toISOString(), from: pm.from, to: pm.to }; }
    migrated.meta.lastMigrationReport = report;
    this.state = migrated;
    this.pendingMigration = null;
    await this.persist();
    return report;
  },
  async readPreMigrationCopy(from) { return tx(this.db, 'data', 'readonly', s => s.get(`state-avant-format-${from}`)); },
  async persist() {
    this.state.meta.updatedAt = new Date().toISOString();
    this.state.meta.appVersion = APP_VERSION;
    await tx(this.db, 'data', 'readwrite', s => s.put(this.state, 'state'));
    try { this.channel && this.channel.postMessage({ type: 'changed', mode: this.mode }); } catch { /* ignore */ }
  },
  // Toute modification passe par update() : copie, modification, enregistrement, notification
  async update(fn) {
    const draft = clone(this.state);
    const res = fn(draft);
    const previous = this.state;
    this.state = draft;
    try { await this.persist(); }
    catch (e) { this.state = previous; throw new Error('Enregistrement impossible dans le stockage local : ' + (e.message || e)); }
    this.emit();
    if (this.onSaved) this.onSaved();
    return res;
  },
  async replaceState(newState) {
    this.state = hydrate(newState);
    this.state.meta.demo = this.mode === 'demo';
    await this.persist(); this.emit(); if (this.onSaved) this.onSaved();
  },
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
  emit() { for (const fn of this.listeners) fn(this.state); },

  async kvGet(key) { return tx(this.realDb, 'kv', 'readonly', s => s.get(key)); },
  async kvSet(key, val) { return tx(this.realDb, 'kv', 'readwrite', s => s.put(val, key)); },
  async kvDel(key) { return tx(this.realDb, 'kv', 'readwrite', s => s.delete(key)); },

  async setMode(mode) { await this.kvSet('mode', mode); this.mode = mode; await this.load(); this.emit(); },
  async deleteDemo() {
    if (this.mode === 'demo') await this.setMode('real');
    await new Promise((resolve, reject) => { const r = indexedDB.deleteDatabase(DB_DEMO); r.onsuccess = resolve; r.onerror = () => reject(r.error); r.onblocked = resolve; });
  },
};
