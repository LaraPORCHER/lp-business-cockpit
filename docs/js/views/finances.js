// Pilotage financier essentiel : synthèse par période, échéances, charges, mouvements, prévisionnel 12 mois.
import * as C from '../calc.js';
import { kpi, section, tabs, badge } from '../ui.js';
import { eur, esc, frDate, periodBounds, addMonths, addDays, monthLabel, nb, today } from '../util.js';
import { MOVEMENT_KINDS, TVA_REGIMES } from '../schema.js';
import { barChart, COLORS } from '../charts.js';
import { icon } from '../icons.js';

const line = (label, value, opts = {}) => `<div class="fin-line ${opts.strong ? 'strong' : ''} ${opts.sub ? 'sub' : ''}"><span>${label}${opts.tip ? ` <i class="tipq" data-tip="${esc(opts.tip)}">?</i>` : ''}</span><b class="${opts.tone || ''}">${value}</b></div>`;

export default {
  render(ctx) {
    const { state: s, ref, params } = ctx; const vue = params.vue || 'synthese';
    const t = tabs([{ id: 'synthese', label: 'Synthèse' }, { id: 'previsionnel', label: 'Prévisionnel 12 mois' }, { id: 'echeances', label: 'Échéances et encaissements', count: C.latePayments(s, ref).length || null }, { id: 'charges', label: 'Charges' }, { id: 'mouvements', label: 'URSSAF, TVA, prélèvements' }], vue, '#/finances?vue=');
    const disclaimer = '<p class="hint">Outil de pilotage : il ne remplace pas un logiciel comptable ni votre expert-comptable. Les montants fiscaux et sociaux affichés comme « estimation » sont calculés avec vos hypothèses (Paramètres > Finances).</p>';
    if (vue === 'previsionnel') return t + this.forecast(ctx) + disclaimer;
    if (vue === 'echeances') return t + this.installments(ctx);
    if (vue === 'charges') return t + this.charges(ctx);
    if (vue === 'mouvements') return t + this.movements(ctx);
    const kind = params.periode || 'month'; const pref = params.ref || ref;
    const b = periodBounds(kind, pref);
    const step = kind === 'year' ? 12 : kind === 'quarter' ? 3 : 1;
    const f = C.finance(s, b.from, b.to);
    const treEnd = C.treasury(s, b.to < ref ? b.to : ref);
    const nav = `<div class="toolbar"><div class="seg">${[['month', 'Mois'], ['quarter', 'Trimestre'], ['year', 'Année']].map(([k, l]) => `<a href="#/finances?periode=${k}&ref=${pref}" class="${k === kind ? 'active' : ''}">${l}</a>`).join('')}</div>
      <div class="period-nav"><a class="icon-btn" href="#/finances?periode=${kind}&ref=${addMonths(b.from, -step)}" aria-label="Période précédente">${icon('chevron-left', 18)}</a><strong>${esc(b.label)}</strong><a class="icon-btn" href="#/finances?periode=${kind}&ref=${addMonths(b.from, step)}" aria-label="Période suivante">${icon('chevron-right', 18)}</a>${pref !== ref ? `<a class="btn btn-sm btn-ghost" href="#/finances?periode=${kind}">Aujourd'hui</a>` : ''}</div></div>`;
    const reg = (TVA_REGIMES.find(r => r.id === s.settings.tva.regime) || {}).label;
    const ca = section('Chiffre d\'affaires (HT)', line('CA signé', eur(f.signedHT), { tip: 'Montant HT des contrats signés pendant la période.' }) + line('CA sécurisé (échéances)', eur(f.securedHT), { tip: 'Échéances HT des contrats signés dont la date tombe dans la période. Les échéances non encaissées des contrats suspendus ou annulés en sont exclues.' }) + (f.suspendedHT ? line('dont exclu (contrats suspendus)', eur(f.suspendedHT), { sub: true, tip: 'Échéances non encaissées de contrats suspendus : elles reviennent dans le sécurisé si le contrat reprend.' }) : '') + line('CA facturé', eur(f.invoicedHT)) + line('CA encaissé', eur(f.collectedHT), { strong: true, tip: 'Partie HT des encaissements reçus. En BNC, ce sont les recettes encaissées qui comptent.' }));
    const tre = section('Trésorerie', line('Encaissements clients TTC', eur(f.collectedTTC)) + line('Dépenses professionnelles TTC', '− ' + eur(f.expensesTTC)) + line('Cotisations URSSAF payées', '− ' + eur(f.urssaf)) + line('TVA reversée', '− ' + eur(f.tvaPaid)) + line('Impôts et taxes', '− ' + eur(f.taxes)) + line('Prélèvements personnels', '− ' + eur(f.drawings), { tip: 'Sortie de trésorerie, pas une charge professionnelle.' }) + line(`Trésorerie au ${frDate(b.to < ref ? b.to : ref)}`, treEnd === null ? '<a href="#/parametres?vue=finances">Saisir le solde de départ</a>' : eur(treEnd), { strong: true, tone: treEnd !== null && treEnd < 0 ? 'late' : '' }));
    const tva = s.settings.tva.regime === 'franchise' ? section('TVA', '<p class="muted">Franchise en base : pas de TVA collectée.</p>') : section('TVA', line('TVA collectée (sur encaissements)', eur(f.tvaCollected)) + line('TVA déductible (sur dépenses)', '− ' + eur(f.tvaDeductible)) + line('TVA nette due', eur(f.tvaNet)) + line('TVA déjà reversée', '− ' + eur(f.tvaPaid)) + line('TVA à provisionner', eur(f.tvaToProvision), { strong: true, tone: 'gold', tip: 'Estimation : TVA nette de la période moins les versements saisis.' }) + `<p class="small muted">Régime : ${esc(reg)}</p>`);
    const res = section('Résultat professionnel estimé', line('Recettes encaissées HT', eur(f.collectedHT)) + line('Charges professionnelles HT', '− ' + eur(f.expensesHT)) + line('dont charges fixes', eur(f.fixedHT), { sub: true }) + line('dont charges variables', eur(f.variableHT), { sub: true }) + line('Cotisations sociales payées', '− ' + eur(f.urssaf)) + line('Impôts et taxes professionnels', '− ' + eur(f.taxes)) + line('Résultat estimé', eur(f.result), { strong: true, tone: f.result < 0 ? 'late' : 'blue' }) + (f.urssafEstimate !== null ? line('Estimation cotisations (taux paramétré)', eur(f.urssafEstimate), { tip: 'Estimation indicative avec votre taux facultatif. Les montants réels URSSAF priment.' }) : '<p class="small muted">Aucun taux URSSAF estimatif paramétré : seules les cotisations saisies sont prises en compte.</p>') + '<p class="small muted">Les prélèvements personnels ne sont pas déduits du résultat.</p>');
    return t + nav + `<div class="grid-2">${ca}${tre}</div><div class="grid-2">${res}${tva}</div>` + disclaimer;
  },

  forecast(ctx) {
    const { state: s, ref } = ctx; const rows = C.forecast12(s, ref);
    const head = `<tr><th></th>${rows.map(r => `<th class="num">${monthLabel(r.key, true)}</th>`).join('')}<th class="num">Total</th></tr>`;
    const tot = k => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    const tr = (label, k, fmt = eur, total = true, cls = '', tip = '') => `<tr class="${cls}"><td>${label}${tip ? ` <i class="tipq" data-tip="${esc(tip)}">?</i>` : ''}</td>${rows.map(r => `<td class="num ${k === 'cashEnd' && r[k] !== null && r[k] < 0 ? 'late' : ''}">${r[k] === null ? '–' : fmt(r[k])}</td>`).join('')}<td class="num"><b>${total ? fmt(tot(k)) : ''}</b></td></tr>`;
    const n = v => nb(v);
    const table = `<div class="table-wrap"><table class="table compact fc"><thead>${head}</thead><tbody>
      <tr class="grp"><td colspan="${rows.length + 2}">Chiffre d'affaires (HT)</td></tr>
      ${tr('Objectif mensuel', 'objective')}
      ${tr('CA déjà sécurisé', 'securedHT', eur, true, 'strong', 'Échéances HT des contrats signés.')}
      ${tr('CA restant à sécuriser', 'remainingHT', eur, true, 'gold')}
      ${tr('Pipeline pondéré attendu', 'pipelineWeighted', eur, true, '', 'Part des opportunités ouvertes dont l\'échéancier probable tombe dans le mois, multipliée par la probabilité. Indicatif : pas encore signé.')}
      <tr class="grp"><td colspan="${rows.length + 2}">Clients et capacité</td></tr>
      ${tr('Clients actifs', 'activeClients', n, false)}
      ${tr('dont individuels', 'activeIndividual', n, false)}
      ${tr('Places disponibles (individuel)', 'freePlaces', n, false)}
      ${tr('Fins de contrat', 'endingsCount', n, true)}
      <tr class="grp"><td colspan="${rows.length + 2}">Trésorerie (TTC)</td></tr>
      ${tr('Encaissements prévus', 'expectedTTC', eur, true, '', 'Échéances non encore payées. Le premier mois inclut les retards.')}
      ${tr('Déjà encaissé dans le mois', 'alreadyTTC')}
      ${tr('Charges prévues', 'expensesTTC', eur, true, '', 'Charges récurrentes et dépenses datées.')}
      ${tr('Prélèvements personnels', 'drawings')}
      ${tr('Cotisations (estimation)', 'urssafEst', eur, true, '', 'Uniquement si un taux estimatif est paramétré et qu\'aucune échéance URSSAF prévue n\'est saisie pour le mois.')}
      <tr><td>TVA à reverser (estimation) <i class="tipq" data-tip="Selon le régime : mensuel (mois suivant) ou trimestriel. Au réel simplifié, les acomptes ne sont pas estimés : saisissez-les en mouvements prévus (mois paramétrables dans Paramètres > Finances).">?</i></td>${rows.map(r => `<td class="num">${r.tvaToEnter ? '<span class="badge badge-gold" title="Acompte de TVA à saisir en mouvement prévu">à saisir</span>' : eur(r.tvaOut)}</td>`).join('')}<td class="num"><b>${eur(tot('tvaOut'))}</b></td></tr>
      ${tr('Trésorerie fin de mois', 'cashEnd', eur, false, 'strong')}
    </tbody></table></div>`;
    const chart = barChart({ labels: rows.map(r => monthLabel(r.key, true)), highlight: 0, series: [{ label: 'CA sécurisé HT', color: COLORS.blue, values: rows.map(r => r.securedHT) }, { label: 'Restant à sécuriser', color: COLORS.goldLight, values: rows.map(r => r.remainingHT) }, { label: 'Trésorerie fin de mois', color: COLORS.gold, type: 'line', values: rows.map(r => r.cashEnd) }] });
    const ends = rows.flatMap(r => r.endings.map(k => ({ k, key: r.key })));
    const endList = ends.length ? `<ul class="list">${ends.map(({ k }) => `<li><div><a href="#" data-view-contact="${k.contactId}">${esc(C.contactName(C.contactById(s, k.contactId)))}</a> <span class="muted small">${esc((C.offerById(s, k.offerId) || {}).name || '')}</span></div><div class="list-right"><span class="date">${frDate(k.endDate)}</span></div></li>`).join('')}</ul>` : '<p class="muted">Aucune fin de contrat sur 12 mois.</p>';
    const warn = C.treasury(s, ref) === null ? `<div class="card intro">${icon('info', 18)}<div>Pour projeter la trésorerie, saisissez votre <a href="#/parametres?vue=finances">solde bancaire de départ</a>.</div></div>` : '';
    return warn + section('Projection sur 12 mois', chart) + section('Détail mensuel', table) + section('Fins de contrat à venir', endList);
  },

  installments(ctx) {
    const { state: s, ref, params } = ctx; const flt = params.filtre || 'a_traiter';
    let list = C.allInstallments(s);
    if (flt === 'a_traiter') list = list.filter(i => !i.paidAt && i.dueDate <= addDays(ref, 45));
    else if (flt === 'retard') list = list.filter(i => !i.paidAt && i.dueDate < ref);
    else if (flt === 'avenir') list = list.filter(i => !i.paidAt && i.dueDate >= ref);
    else if (flt === 'payees') list = list.filter(i => i.paidAt);
    list.sort((a, b) => flt === 'payees' ? String(b.paidAt).localeCompare(String(a.paidAt)) : a.dueDate.localeCompare(b.dueDate));
    const late = C.latePayments(s, ref);
    const seg = `<div class="toolbar"><div class="seg">${[['a_traiter', 'À traiter (45 j)'], ['retard', `En retard (${late.length})`], ['avenir', 'À venir'], ['payees', 'Encaissées'], ['toutes', 'Toutes']].map(([k, l]) => `<a href="#/finances?vue=echeances&filtre=${k}" class="${k === flt ? 'active' : ''}">${l}</a>`).join('')}</div></div>`;
    const rows = list.map(i => {
      const c = C.contactById(s, i.contract.contactId); const state = C.installmentState(i); const pays = C.installmentPayments(i);
      const st = state === 'paye' ? badge('Encaissée', 'ok') : state === 'partiel' ? badge('Paiement partiel', 'gold') : i.dueDate < ref ? badge('En retard', 'danger') : i.invoicedAt ? badge('Facturée', 'blue') : badge('À facturer');
      const enc = pays.length ? `${i.paidAt ? frDate(i.paidAt) + ' · ' : ''}${eur(C.paidTTCOf(i), true)}${state === 'partiel' ? ` <span class="small muted">reste ${eur(C.remainingTTC(i), true)}</span>` : ''}` : '–';
      return `<tr><td><span class="date ${!i.paidAt && i.dueDate < ref ? 'late' : ''}">${frDate(i.dueDate)}</span></td><td><a href="#" data-view-contact="${i.contract.contactId}">${esc(C.contactName(c))}</a></td><td>${esc((C.offerById(s, i.contract.offerId) || {}).name || '')}</td><td class="num">${eur(i.amountHT, true)}</td><td class="num">${eur(C.installmentTTC(i), true)}</td><td>${st}</td><td>${i.invoicedAt ? frDate(i.invoicedAt) + (i.invoiceRef ? ` · ${esc(i.invoiceRef)}` : '') : '–'}</td><td>${enc}</td><td class="actions">${!i.invoicedAt && !i.paidAt ? `<button class="btn btn-sm" data-invoice="${i.contract.id}|${i.id}">Facturer</button>` : ''}${!i.paidAt ? `<button class="btn btn-sm btn-primary" data-pay="${i.contract.id}|${i.id}">Encaisser</button>` : `<button class="icon-btn" data-pay="${i.contract.id}|${i.id}" title="Voir ou corriger les paiements">${icon('wallet', 15)}</button>`}<button class="icon-btn" data-schedule="${i.contract.id}" title="Échéancier complet">${icon('calendar', 15)}</button></td></tr>`;
    }).join('');
    return seg + section('Échéancier des paiements clients', list.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Échéance</th><th>Client</th><th>Offre</th><th class="num">HT</th><th class="num">TTC</th><th>Statut</th><th>Facture</th><th>Encaissement</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">Aucune échéance dans cette vue. Les échéances sont créées automatiquement avec chaque contrat.</p>');
  },

  charges(ctx) {
    const { state: s, ref } = ctx; const y = ref.slice(0, 4);
    const rec = C.live(s.recurring); const one = C.live(s.expenses).filter(e => e.date && e.date.startsWith(y)).sort((a, b) => b.date.localeCompare(a.date));
    const freq = { mensuel: 'Mensuelle', trimestriel: 'Trimestrielle', annuel: 'Annuelle' };
    const byCat = {}; for (const e of C.expensesBetween(s, `${y}-01-01`, `${y}-12-31`)) byCat[e.category || 'Autres'] = (byCat[e.category || 'Autres'] || 0) + e.amountHT;
    const recT = rec.length ? `<table class="table"><thead><tr><th>Intitulé</th><th>Catégorie</th><th>Nature</th><th>Fréquence</th><th class="num">Montant TTC</th><th>Période</th><th></th></tr></thead><tbody>${rec.map(r => `<tr><td>${esc(r.label)}</td><td>${esc(r.category)}</td><td>${r.kind === 'variable' ? 'Variable' : 'Fixe'}</td><td>${freq[r.frequency] || ''}</td><td class="num">${eur(r.amountTTC, true)}</td><td>du ${frDate(r.startDate)}${r.endDate ? ` au ${frDate(r.endDate)}` : ''}</td><td class="actions"><button class="icon-btn" data-edit-recurring="${r.id}">${icon('edit', 15)}</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Aucune charge récurrente. Ajoutez vos abonnements, assurances, honoraires...</p>';
    const oneT = one.length ? `<table class="table"><thead><tr><th>Date</th><th>Intitulé</th><th>Catégorie</th><th>Nature</th><th class="num">TTC</th><th class="num">TVA</th><th></th></tr></thead><tbody>${one.map(e => `<tr><td>${frDate(e.date)}</td><td>${esc(e.label)}</td><td>${esc(e.category)}</td><td>${e.kind === 'fixe' ? 'Fixe' : 'Variable'}</td><td class="num">${eur(e.amountTTC, true)}</td><td class="num">${e.tvaRate || 0} %</td><td class="actions"><button class="icon-btn" data-edit-expense="${e.id}">${icon('edit', 15)}</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Aucune dépense ponctuelle cette année.</p>';
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    return `<div class="grid-2-1"><div>${section('Charges récurrentes', recT, `<button class="btn btn-sm btn-primary" data-new-recurring>${icon('plus', 14)}Charge récurrente</button>`)}${section(`Dépenses ponctuelles ${y}`, oneT, `<button class="btn btn-sm btn-primary" data-new="depense">${icon('plus', 14)}Dépense</button>`)}</div>
      ${section(`Charges HT ${y} par catégorie`, cats.length ? cats.map(([k, v]) => line(esc(k), eur(v))).join('') + line('Total', eur(cats.reduce((a, x) => a + x[1], 0)), { strong: true }) : '<p class="muted">Aucune charge.</p>')}</div>`;
  },

  movements(ctx) {
    const { state: s } = ctx; const list = C.live(s.movements).sort((a, b) => b.date.localeCompare(a.date));
    const kl = id => (MOVEMENT_KINDS.find(k => k.id === id) || {}).label || id;
    return section('Cotisations, TVA, prélèvements et autres mouvements', `<p class="hint">Saisissez ici vos cotisations URSSAF réelles (déjà payées) et prévisionnelles (échéancier URSSAF), vos versements de TVA, vos prélèvements personnels et vos apports. Les mouvements « prévisionnels » alimentent le prévisionnel de trésorerie.</p>` +
      (list.length ? `<table class="table"><thead><tr><th>Date</th><th>Type</th><th>Libellé</th><th>Statut</th><th class="num">Montant</th><th></th></tr></thead><tbody>${list.map(m => `<tr><td>${frDate(m.date)}</td><td>${esc(kl(m.kind))}</td><td>${esc(m.label)}</td><td>${m.status === 'prevu' ? badge('Prévisionnel', 'blue') : badge('Réel', 'ok')}</td><td class="num">${(MOVEMENT_KINDS.find(k => k.id === m.kind) || {}).dir > 0 ? '+ ' : '− '}${eur(m.amount, true)}</td><td class="actions">${m.status === 'prevu' ? `<button class="btn btn-sm" data-realize-movement="${m.id}" title="Enregistrer le paiement réel et retirer ce prévu">${icon('check', 14)}Réaliser</button>` : ''}<button class="icon-btn" data-edit-movement="${m.id}">${icon('edit', 15)}</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Aucun mouvement saisi.</p>'), `<button class="btn btn-sm btn-primary" data-new="mouvement">${icon('plus', 14)}Mouvement</button>`);
  },
};
