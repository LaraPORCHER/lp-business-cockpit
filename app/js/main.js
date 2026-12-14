// Point d'entrée : mise en page, navigation, sauvegarde, mises à jour.
import { store } from './store.js';
import { backup } from './backup.js';
import { icon } from './icons.js';
import { esc, frDateTime, today, frDate } from './util.js';
import { toast, modal, confirmDialog, closeAllModals } from './ui.js';
import { installTooltips } from './charts.js';
import { APP_VERSION, COLLECTIONS } from './schema.js';
import { showMigrationReport } from './migrationui.js';
import * as F from './forms.js';
import dashboard from './views/dashboard.js';
import pilotage from './views/pilotage.js';
import crm from './views/crm.js';
import clients from './views/clients.js';
import finances from './views/finances.js';
import plan from './views/plan.js';
import parametres from './views/parametres.js';

const ROUTES = [
  { id: '', label: 'Tableau de bord', ic: 'dashboard', view: dashboard },
  { id: 'pilotage', label: 'Objectifs et activités', ic: 'target', view: pilotage },
  { id: 'crm', label: 'CRM et pipeline', ic: 'users', view: crm },
  { id: 'clients', label: 'Clients', ic: 'briefcase', view: clients },
  { id: 'finances', label: 'Finances', ic: 'wallet', view: finances },
  { id: 'plan', label: 'Plan d\'action', ic: 'calendar', view: plan },
  { id: 'parametres', label: 'Paramètres et sauvegardes', ic: 'settings', view: parametres },
];

function parseRoute() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  return { id: path || '', params: Object.fromEntries(new URLSearchParams(qs || '')) };
}

const LOGO = `<svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true"><circle cx="24" cy="24" r="22" fill="#063DAB"/><circle cx="24" cy="24" r="18.5" fill="none" stroke="#C3A136" stroke-width="1.4"/><text x="24" y="29.5" text-anchor="middle" font-family="Fraunces, Georgia, serif" font-weight="700" font-size="15" fill="#fff" letter-spacing=".5">LP</text></svg>`;

function shell() {
  document.body.innerHTML = `
  <div class="app">
    <aside class="sidebar">
      <div class="brand">${LOGO}<div><div class="brand-name">LP Business Cockpit 360°</div><div class="brand-sign">Piloter. Anticiper. Développer.</div></div></div>
      <nav class="nav" id="nav"></nav>
      <div class="side-bottom"><div id="backup-status"></div><div class="version">Version ${APP_VERSION}</div></div>
    </aside>
    <div class="main">
      <div id="banners"></div>
      <header class="topbar">
        <div><h1 id="page-title"></h1><div class="today">${esc(new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</div></div>
        <div class="top-actions">
          <div class="dropdown" id="new-menu"><button class="btn btn-primary" data-toggle-new>${icon('plus', 16)}Nouveau</button>
            <div class="dropdown-menu" hidden>
              <button data-new="contact">${icon('user-plus', 16)}Contact ou lead</button>
              <button data-new="contrat">${icon('briefcase', 16)}Contrat client</button>
              <button data-new="depense">${icon('euro', 16)}Dépense</button>
              <button data-new="mouvement">${icon('wallet', 16)}Mouvement (URSSAF, TVA, prélèvement)</button>
              <button data-new="action">${icon('list', 16)}Action</button>
            </div></div>
        </div>
      </header>
      <main id="view" tabindex="-1"></main>
    </div>
  </div>`;
}

function renderNav() {
  const r = parseRoute();
  document.getElementById('nav').innerHTML = ROUTES.map(x => `<a href="#/${x.id}" class="${x.id === r.id ? 'active' : ''}">${icon(x.ic, 19)}<span>${esc(x.label)}</span></a>`).join('');
}

function renderBackupStatus() {
  const i = backup.info; const el = document.getElementById('backup-status'); if (!el) return;
  const map = {
    ok: ['ok', 'Sauvegarde automatique active', i.lastOk ? `Dernière réussie : ${frDateTime(i.lastOk)}` : 'En attente de la première sauvegarde'],
    saving: ['ok', 'Sauvegarde en cours...', i.lastOk ? `Dernière réussie : ${frDateTime(i.lastOk)}` : ''],
    error: ['danger', 'Échec de la sauvegarde', i.error || ''],
    permission: ['danger', 'Autorisation à renouveler', 'Cliquez pour réactiver la sauvegarde'],
    none: ['warning', 'Sauvegarde auto non configurée', i.lastExport ? `Dernier export : ${frDateTime(i.lastExport)}` : 'Aucune sauvegarde externe'],
    unsupported: ['warning', 'Sauvegarde manuelle uniquement', i.lastExport ? `Dernier export : ${frDateTime(i.lastExport)}` : 'Utilisez Google Chrome'],
    demo: ['demo', 'Mode démonstration', 'Aucune sauvegarde (données fictives)'],
  };
  const [tone, title, sub] = map[i.status] || map.none;
  el.innerHTML = `<button class="backup-pill bp-${tone}" data-backup-pill title="${esc(i.folder ? 'Dossier : ' + i.folder : '')}"><span class="dot"></span><span><strong>${esc(title)}</strong><small>${esc(sub)}</small></span></button>`;
}

function renderBanners() {
  const b = []; const i = backup.info;
  if (store.mode === 'demo') b.push(`<div class="banner banner-demo">${icon('eye', 18)}<span><strong>MODE DÉMONSTRATION :</strong> données fictives, séparées de vos données réelles.</span><button class="btn btn-sm" data-exit-demo>Revenir à mes données</button></div>`);
  if (i.status === 'permission' && store.mode !== 'demo') b.push(`<div class="banner banner-danger">${icon('alert', 18)}<span>Chrome demande de confirmer l'accès au dossier de sauvegarde « ${esc(i.folder || '')} ». Tant que ce n'est pas fait, vos modifications ne sont pas sauvegardées dans le dossier.</span><button class="btn btn-sm btn-primary" data-reauth>Réactiver la sauvegarde</button></div>`);
  if (i.status === 'error' && store.mode !== 'demo') b.push(`<div class="banner banner-danger">${icon('alert', 18)}<span>La sauvegarde automatique a échoué : ${esc(i.error || '')}</span><button class="btn btn-sm" data-retry-backup>Réessayer</button><button class="btn btn-sm" data-export>Télécharger une sauvegarde</button></div>`);
  if (window.__updateReady) b.push(`<div class="banner banner-info">${icon('refresh', 18)}<span>Une nouvelle version de l'application est disponible. Une sauvegarde de sécurité sera faite avant l'installation.</span><button class="btn btn-sm btn-primary" data-apply-update>Sauvegarder et mettre à jour</button></div>`);
  document.getElementById('banners').innerHTML = b.join('');
}

let lastRoute = null;
function render() {
  const r = parseRoute();
  const route = ROUTES.find(x => x.id === r.id) || ROUTES[0];
  document.getElementById('page-title').textContent = route.label;
  document.title = `${route.label} · LP Business Cockpit 360°`;
  renderNav(); renderBanners(); renderBackupStatus();
  const view = document.getElementById('view');
  const sameRoute = lastRoute === location.hash; const scroll = sameRoute ? document.querySelector('.main').scrollTop : 0;
  const ctx = { state: store.state, params: r.params, ref: today(), backup: backup.info, store, rerender: render };
  try {
    view.innerHTML = route.view.render(ctx);
    if (route.view.bind) route.view.bind(view, ctx);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="card"><h3>Erreur d'affichage</h3><p>Cet écran a rencontré une erreur : ${esc(e.message)}. Vos données ne sont pas affectées. Essayez un autre espace ou rechargez l'application (touche F5).</p></div>`;
  }
  document.querySelector('.main').scrollTop = scroll;
  lastRoute = location.hash;
}

function bindGlobal() {
  document.addEventListener('click', async e => {
    const t = e.target;
    const menu = document.querySelector('#new-menu .dropdown-menu');
    if (t.closest('[data-toggle-new]')) { menu.hidden = !menu.hidden; return; }
    if (menu && !menu.hidden && !t.closest('#new-menu')) menu.hidden = true;
    const n = t.closest('[data-new]');
    if (n) {
      menu.hidden = true;
      const k = n.dataset.new;
      if (k === 'contact') return F.editContact();
      if (k === 'contrat') return F.editContract();
      if (k === 'depense') return F.editExpense();
      if (k === 'mouvement') return F.editMovement();
      if (k === 'action') return F.editAction();
    }
    const g = (sel) => t.closest(sel);
    let el;
    if ((el = g('[data-view-contact]'))) { e.preventDefault(); return F.viewContact(el.dataset.viewContact); }
    if ((el = g('[data-edit-contact]'))) { e.preventDefault(); return F.editContact(el.dataset.editContact); }
    if ((el = g('[data-log]'))) { e.preventDefault(); return F.logExchange(el.dataset.log); }
    if ((el = g('[data-edit-contract]')) && !g('.modal')) { e.preventDefault(); return F.editContract(el.dataset.editContract); }
    if ((el = g('[data-schedule]'))) { e.preventDefault(); return F.editSchedule(el.dataset.schedule); }
    if ((el = g('[data-pay]'))) { e.preventDefault(); const [c, i] = el.dataset.pay.split('|'); return F.markPaid(c, i); }
    if ((el = g('[data-invoice]'))) { e.preventDefault(); const [c, i] = el.dataset.invoice.split('|'); return F.markInvoiced(c, i); }
    if ((el = g('[data-edit-expense]'))) { e.preventDefault(); return F.editExpense(el.dataset.editExpense); }
    if ((el = g('[data-edit-recurring]'))) { e.preventDefault(); return F.editExpense(el.dataset.editRecurring, true); }
    if ((el = g('[data-new-recurring]'))) { e.preventDefault(); return F.editExpense(null, true); }
    if ((el = g('[data-edit-movement]'))) { e.preventDefault(); return F.editMovement(el.dataset.editMovement); }
    if ((el = g('[data-realize-movement]'))) { e.preventDefault(); return F.editMovement(null, { replaces: el.dataset.realizeMovement }); }
    if ((el = g('[data-edit-opp]')) && !g('.modal')) { e.preventDefault(); return F.editOpportunity(el.dataset.editOpp); }
    if ((el = g('[data-new-opp]')) && !g('.modal')) { e.preventDefault(); return F.editOpportunity(null, { contactId: el.dataset.newOpp }); }
    if ((el = g('[data-edit-action]'))) { e.preventDefault(); return F.editAction(el.dataset.editAction); }
    if ((el = g('[data-action-done]'))) {
      e.preventDefault(); const id = el.dataset.actionDone;
      await store.update(st => { const a = st.actions.find(x => x.id === id); a.status = a.status === 'fait' ? 'a_faire' : 'fait'; a.doneAt = a.status === 'fait' ? today() : null; });
      return;
    }
    if (g('[data-backup-pill]')) { if (backup.info.status === 'permission') return reauth(); location.hash = '#/parametres?vue=sauvegardes'; return; }
    if (g('[data-reauth]')) return reauth();
    if (g('[data-retry-backup]')) { const ok = await backup.saveNow('reprise'); toast(ok ? 'Sauvegarde réussie.' : 'La sauvegarde a de nouveau échoué.', ok ? 'success' : 'error'); return; }
    if (g('[data-export]')) { await backup.exportNow(); toast('Sauvegarde téléchargée dans votre dossier Téléchargements.', 'success'); return; }
    if (g('[data-exit-demo]')) { await store.setMode('real'); await backup.init(); toast('Retour à vos données réelles.', 'success'); return; }
    if (g('[data-apply-update]')) return applyUpdate();
  });
}

async function reauth() {
  try { const ok = await backup.reauthorize(); toast(ok ? 'Sauvegarde automatique réactivée.' : 'Autorisation non accordée : la sauvegarde reste suspendue.', ok ? 'success' : 'error'); }
  catch (e) { toast('Le dossier n\'est plus accessible. Choisissez-le à nouveau dans Paramètres > Sauvegardes.', 'error', 7000); }
}

// ---------- Mises à jour de l'application (service worker) ----------
let waitingWorker = null;
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('./sw.js').then(reg => {
    const check = w => { if (!w) return; if (w.state === 'installed' && navigator.serviceWorker.controller) { waitingWorker = w; window.__updateReady = true; renderBanners(); } else w.addEventListener('statechange', () => check(w)); };
    if (reg.waiting && navigator.serviceWorker.controller) check(reg.waiting);
    reg.addEventListener('updatefound', () => check(reg.installing));
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
  }).catch(err => console.warn('Service worker non enregistré', err));
  // Rechargement uniquement quand l'utilisatrice a demandé la mise à jour (pas lors de la toute première installation)
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (window.__applyingUpdate && !reloading) { reloading = true; location.reload(); } });
}
async function applyUpdate() {
  try {
    if (store.mode !== 'demo') { const r = await backup.snapshot('mise-a-jour'); toast(`Sauvegarde de sécurité créée (${r.where}).`, 'success'); }
  } catch (e) {
    const go = await confirmDialog({ title: 'Sauvegarde impossible', text: `La sauvegarde de sécurité a échoué (${esc(e.message)}). Installer quand même la mise à jour ?`, confirmLabel: 'Installer quand même', danger: true });
    if (!go) return;
  }
  window.__applyingUpdate = true;
  if (waitingWorker) waitingWorker.postMessage({ type: 'SKIP_WAITING' }); else location.reload();
}

// ---------- Premier lancement ----------
async function onboarding() {
  if (store.mode !== 'real' || store.state.meta.onboarded) return;
  const choice = await modal({
    title: 'Bienvenue dans LP Business Cockpit 360°', dismissible: false,
    body: `<p>Votre cockpit est vide : aucune donnée n'est inventée. Toutes vos informations restent sur cet ordinateur.</p>
      <ol class="steps"><li><strong>Choisissez un dossier de sauvegarde automatique</strong> (local ou OneDrive) dans Paramètres > Sauvegardes.</li><li><strong>Renseignez vos objectifs, offres et tarifs</strong> dans Paramètres.</li><li><strong>Saisissez ou importez</strong> vos clients et contrats en cours, puis vos contacts.</li></ol>
      <p class="muted">Vous pouvez aussi explorer l'application avec des données fictives : elles sont stockées à part et n'affectent jamais vos données.</p>`,
    actions: [{ label: 'Restaurer une sauvegarde', value: 'restore' }, { label: 'Voir la démonstration', value: 'demo' }, { label: 'Configurer mon cockpit', kind: 'primary', value: 'setup' }],
  });
  await store.update(st => { st.meta.onboarded = true; });
  if (choice === 'demo') { const { loadDemo } = await import('./demo.js'); await loadDemo(); await backup.init(); }
  else if (choice === 'restore') location.hash = '#/parametres?vue=sauvegardes';
  else location.hash = '#/parametres?vue=objectifs';
}

// ---------- Mise au nouveau format des données (migration protégée) ----------
// Rien n'est modifié tant qu'une copie de sécurité complète n'a pas été créée et vérifiée.
async function secureMigration() {
  const pm = store.pendingMigration;
  const view = document.getElementById('view');
  view.innerHTML = `<div class="card"><h3>Mise à jour de vos données en attente</h3><p>Vos données n'ont pas été modifiées. Suivez la fenêtre affichée pour continuer.</p></div>`;
  const done = await modal({
    title: 'Nouvelle version : mise à jour de vos données', dismissible: false,
    body: `<p>La version ${esc(APP_VERSION)} organise votre CRM par opportunité, suit vos objectifs par activité et calcule vos prévisions de façon plus juste. Vos données doivent être mises au nouveau format (format ${pm.from} vers ${pm.to}).</p>
      <ol class="steps"><li><strong>Copie de sécurité complète</strong> de vos données actuelles${backup.dir ? ` dans votre dossier « ${esc(backup.info.folder || '')} » (sous-dossier versions)` : ' dans vos Téléchargements'}, puis relecture pour vérifier qu'elle est intacte.</li><li><strong>Conversion</strong> : aucune donnée n'est supprimée. Vos contrats, échéances, paiements, dépenses et contacts sont conservés.</li><li><strong>Rapport de contrôle</strong> : comparaison des chiffres avant et après, avec l'explication de chaque écart.</li></ol>
      <p class="muted">Une deuxième copie de l'ancien format est aussi gardée dans le stockage de Chrome. Tant que vous ne cliquez pas, rien ne change.</p>`,
    actions: [{ label: 'Créer la copie de sécurité et mettre à jour', kind: 'primary', icon: 'shield', onClick: async (close, root) => {
      root.insertAdjacentHTML('beforeend', '<p class="muted" id="mig-wait">Copie de sécurité en cours...</p>');
      let where;
      try {
        if (backup.dir && backup.info.status === 'permission') await backup.dir.requestPermission({ mode: 'readwrite' }).catch(() => {});
        const r = await backup.snapshot(`migration-format-${pm.from}-vers-${pm.to}`, pm.original);
        if (r.where === 'dossier') {
          const text = await backup.readVersion(`versions/${r.name}`);
          const { openBackup } = await import('./backupfile.js');
          await openBackup(text, { key: backup.key });
        }
        where = r.where === 'dossier' ? `dans votre dossier de sauvegarde (versions/${r.name})` : `dans vos Téléchargements (${r.name})`;
      } catch (e) {
        root.querySelector('#mig-wait')?.remove();
        throw new Error(`La copie de sécurité a échoué (${e.message || e}). Vos données n'ont pas été modifiées. Réessayez, ou téléchargez d'abord une sauvegarde depuis l'ancienne version.`);
      }
      close(where);
    } }],
  });
  if (!done) return false;
  const report = await store.applyMigration();
  await showMigrationReport(report, done);
  return true;
}
async function start() {
  shell();
  installTooltips();
  try { await store.init(); }
  catch (e) {
    document.getElementById('view').innerHTML = `<div class="card"><h3>Stockage local indisponible</h3><p>L'application ne peut pas accéder au stockage de Chrome (${esc(e.message || e)}). Vérifiez que vous n'êtes pas en navigation privée et que les cookies et données de site ne sont pas bloqués pour cette application.</p></div>`;
    return;
  }
  if (navigator.storage && navigator.storage.persist) { try { const p = await navigator.storage.persist(); window.__persisted = p; } catch { /* ignore */ } }
  await backup.init();
  if (store.pendingMigration) { const ok = await secureMigration(); if (!ok) return; }
  // Purge automatique de la corbeille (éléments supprimés depuis plus de 30 jours)
  const limit = new Date(Date.now() - 30 * 86400000).toISOString();
  const old = COLLECTIONS.some(k => (store.state[k] || []).some(x => x.deletedAt && x.deletedAt < limit));
  if (old) await store.update(st => { for (const k of COLLECTIONS) st[k] = (st[k] || []).filter(x => !(x.deletedAt && x.deletedAt < limit)); const ids = new Set(st.contacts.map(c => c.id)); st.contracts = st.contracts.filter(k => ids.has(k.contactId)); st.opportunities = st.opportunities.filter(o => ids.has(o.contactId)); });
  store.onSaved = () => backup.schedule();
  store.onExternalChange = () => {};
  store.subscribe(() => render());
  backup.subscribe(() => { renderBackupStatus(); renderBanners(); });
  bindGlobal();
  window.addEventListener('hashchange', () => { closeAllModals(); render(); document.getElementById('view').focus({ preventScroll: true }); });
  render();
  registerSW();
  await onboarding();
}

start();
