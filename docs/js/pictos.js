// Pictogrammes métier : étapes du pipeline, types d'action, sources, offres.
// Purement visuel : aucune donnée n'est modifiée.
import { icon } from './icons.js';
import { esc } from './util.js';

export const STAGE_STYLE = {
  identifie: { ic: 'user-search', tone: 'slate' },
  relation: { ic: 'handshake', tone: 'blue' },
  interet: { ic: 'sparkles', tone: 'blue' },
  rdv_planifie: { ic: 'calendar-clock', tone: 'indigo' },
  rdv_realise: { ic: 'calendar-check', tone: 'indigo' },
  proposition: { ic: 'send', tone: 'gold' },
  reflexion: { ic: 'hourglass', tone: 'gold' },
  signe: { ic: 'trophy', tone: 'green' },
  non_signe: { ic: 'circle-x', tone: 'red' },
  reactiver: { ic: 'rotate-ccw', tone: 'slate' },
};

export const ACTION_STYLE = {
  acquisition: { ic: 'rocket', tone: 'blue' },
  relance: { ic: 'phone-call', tone: 'gold' },
  rdv: { ic: 'calendar-check', tone: 'indigo' },
  strategie: { ic: 'compass', tone: 'gold' },
  structuration: { ic: 'layers', tone: 'blue' },
  admin: { ic: 'file-text', tone: 'slate' },
};

export const OFFER_STYLE = {
  individuel: 'user-round', collectif: 'users', formation: 'graduation-cap', entreprise: 'building-2',
  ecole: 'school', atelier: 'presentation', autre: 'shapes',
};

// Les sources sont du texte libre : on reconnaît des mots-clés.
const SOURCE_RULES = [
  [/club|réseau d.affaires|bni/i, 'building-2'],
  [/recommand|bouche|parrain/i, 'heart-handshake'],
  [/linkedin/i, 'network'],
  [/instagram|facebook|tiktok|réseaux? sociaux/i, 'camera'],
  [/partenar/i, 'handshake'],
  [/site|web|google|seo/i, 'globe'],
  [/mail|newsletter/i, 'mail'],
  [/événement|evenement|salon|conférence|conference|atelier/i, 'ticket'],
  [/publicit|pub\b|ads/i, 'megaphone'],
  [/téléphone|telephone|appel/i, 'phone'],
];
export function sourceIcon(name) {
  for (const [re, ic] of SOURCE_RULES) if (re.test(name || '')) return ic;
  return 'share-2';
}

export function chip(ic, tone = 'blue', size = 16, cls = '') {
  return `<span class="chip-ic chip-${tone} ${cls}">${icon(ic, size)}</span>`;
}
export function stageChip(stageId, size = 15) {
  const st = STAGE_STYLE[stageId] || { ic: 'flag', tone: 'slate' };
  return chip(st.ic, st.tone, size);
}
export function stagePill(stageId, label) {
  const st = STAGE_STYLE[stageId] || { ic: 'flag', tone: 'slate' };
  return `<span class="pill pill-${st.tone}">${icon(st.ic, 13)}${esc(label)}</span>`;
}
// Étape modifiable directement dans une liste : même apparence que la pastille, avec un menu
export function stageSelect(stageId, stages, attrs = '') {
  const st = STAGE_STYLE[stageId] || { ic: 'flag', tone: 'slate' };
  return `<span class="pill pill-${st.tone} pill-select">${icon(st.ic, 13)}<select ${attrs}>${stages.map(x => `<option value="${x.id}" ${x.id === stageId ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></span>`;
}
export function actionChip(cat, size = 16) {
  const a = ACTION_STYLE[cat] || { ic: 'flag', tone: 'slate' };
  return chip(a.ic, a.tone, size);
}
export function sourceTag(name) {
  if (!name) return '';
  return `<span class="src-tag" title="Source : ${esc(name)}">${icon(sourceIcon(name), 12)}${esc(name)}</span>`;
}
export function avatar(c) {
  const a = (c.firstName || '').trim()[0] || ''; const b = (c.lastName || '').trim()[0] || '';
  const ini = (a + b) || (c.company || '?').trim()[0] || '?';
  // Couleur stable selon le nom, dans la palette de la charte
  const s = `${c.firstName}${c.lastName}${c.company}`; let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `<span class="avatar av-${h % 4}" aria-hidden="true">${esc(ini.toUpperCase())}</span>`;
}
