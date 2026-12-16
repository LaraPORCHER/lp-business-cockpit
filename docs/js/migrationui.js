// Affichage du rapport de migration (contrôle avant / après la mise au nouveau format des données).
import { modal } from './ui.js';
import { icon } from './icons.js';
import { esc, frDate } from './util.js';
import { backup } from './backup.js';
import { reportToMarkdown } from './report.js';

export async function showMigrationReport(r, where = '') {
  if (!r) return;
  if (r.error) { await modal({ title: 'Rapport de migration', body: `<p>La conversion est faite et la copie de sécurité existe, mais le rapport n'a pas pu être calculé (${esc(r.error)}). Vérifiez vos chiffres et signalez ce message.</p>`, actions: [{ label: 'Continuer', kind: 'primary' }] }); return; }
  const e = v => (typeof v === 'number' ? v.toLocaleString('fr-FR') : esc(v));
  const body = `${where ? `<p>${icon('check', 16)} Copie de sécurité créée ${esc(where)}.</p>` : ''}
    <p class="${r.ok ? 'ok-text' : 'warn-text'}"><strong>${r.ok ? 'Aucune perte de données, aucun écart inattendu.' : `${r.unexpected} écart(s) inattendu(s) : vérifiez-les et signalez-les.`}</strong></p>
    <h4>Volumes conservés</h4><table class="table compact"><thead><tr><th>Élément</th><th class="num">Avant</th><th class="num">Après</th><th></th></tr></thead><tbody>${r.counts.map(c => `<tr><td>${esc(c.label)}</td><td class="num">${c.before}</td><td class="num">${c.after}</td><td>${c.ok ? 'identique' : '<strong>écart</strong>'}</td></tr>`).join('')}</tbody></table>
    <p>Opportunités créées à partir de vos contacts et contrats : <strong>${r.opportunities}</strong>.</p>
    <h4>Chiffres clés ${r.year} (€ HT sauf mention)</h4><table class="table compact"><thead><tr><th>Indicateur</th><th class="num">Avant</th><th class="num">Après</th><th>Explication</th></tr></thead><tbody>${r.money.map(m => `<tr><td>${esc(m.label)}</td><td class="num">${e(m.before)}</td><td class="num">${e(m.after)}</td><td>${m.ok ? 'identique' : esc(m.explain)}</td></tr>`).join('')}</tbody></table>
    ${r.partials.length ? `<h4>Paiements partiels détectés</h4><ul>${r.partials.map(p => `<li>${esc(p.client)} : échéance du ${frDate(p.dueDate)}, ${e(p.paidTTC)} € TTC reçus sur ${e(p.dueTTC)} € TTC dus.</li>`).join('')}</ul>` : ''}
    <details><summary>Transformations appliquées (${r.notes.length})</summary><ul>${r.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></details>
    <p class="muted">Ce rapport reste consultable dans Paramètres > À propos.</p>`;
  await modal({ title: 'Rapport de migration', wide: true, dismissible: false, body, actions: [
    { label: 'Télécharger le rapport', icon: 'download', onClick: () => backup.downloadText(`rapport-migration-format-${r.from}-vers-${r.to}.md`, reportToMarkdown(r), 'text/markdown') },
    { label: 'Continuer', kind: 'primary', value: true }] });
}
