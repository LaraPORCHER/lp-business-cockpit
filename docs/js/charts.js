// Graphiques SVG légers, sans bibliothèque externe (fonctionnent hors ligne). Survol : infobulle détaillée.
import { esc, eur } from './util.js';

export const COLORS = { blue: '#063DAB', gold: '#C3A136', goldLight: '#E7CA76', blueLight: '#8FA8DC', grey: '#C9CED8', blueSoft: '#DCE5F7' };
const PALETTE = ['#063DAB', '#C3A136', '#5B7FCC', '#E7CA76', '#0A2A6B', '#9C8130', '#A9BCE5', '#7A8394', '#3E5FA8', '#D9C48A'];

function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
const short = v => Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}`.replace('.', ',') + ' k' : `${Math.round(v)}`;

// Barres groupées + lignes facultatives. series: [{label, color, values, type:'bar'|'line', format}]
export function barChart({ labels, series, height = 240, money = true, highlight = null }) {
  const W = 720, H = height, L = 48, R = 12, T = 14, B = 30;
  const all = series.flatMap(s => s.values.map(v => Number(v) || 0));
  const max = niceMax(Math.max(1, ...all));
  const rawMin = Math.min(0, ...all); const min = rawMin < 0 ? -niceMax(-rawMin) : 0;
  const iw = W - L - R, ih = H - T - B; const n = labels.length; const gw = iw / n;
  const bars = series.filter(s => s.type !== 'line'); const bw = Math.min(26, (gw * 0.72) / Math.max(1, bars.length));
  const y = v => T + ih - ((v - min) / (max - min)) * ih;
  let g = '';
  for (let t = 0; t <= 4; t++) { const v = min + (max - min) * t / 4; const yy = y(v); g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="grid"/><text x="${L - 6}" y="${yy + 4}" text-anchor="end" class="axis">${short(v)}</text>`; }
  if (min < 0) g += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" class="zero"/>`;
  labels.forEach((lab, i) => {
    const x0 = L + gw * i; const cx = x0 + gw / 2;
    if (highlight === i) g += `<rect x="${x0 + 2}" y="${T}" width="${gw - 4}" height="${ih}" class="hl"/>`;
    const tip = `<strong>${esc(lab)}</strong>` + series.map(s => `<br><i style="background:${s.color}"></i>${esc(s.label)} : ${money ? eur(Number(s.values[i]) || 0) : (s.values[i] ?? '–')}`).join('');
    bars.forEach((s, j) => { const v = Number(s.values[i]) || 0; const x = cx - (bars.length * bw) / 2 + j * bw; g += `<rect x="${x + 1}" y="${Math.min(y(v), y(0))}" width="${bw - 2}" height="${Math.abs(y(0) - y(v))}" rx="3" fill="${s.color}"/>`; });
    g += `<rect x="${x0}" y="${T}" width="${gw}" height="${ih}" fill="transparent" data-tip="${esc(tip)}"/>`;
    g += `<text x="${cx}" y="${H - 10}" text-anchor="middle" class="axis">${esc(lab)}</text>`;
  });
  series.filter(s => s.type === 'line').forEach(s => {
    const pts = s.values.map((v, i) => (v === null || v === undefined) ? null : `${L + gw * i + gw / 2},${y(Number(v))}`);
    let d = ''; let pen = false; for (const p of pts) { if (!p) { pen = false; continue; } d += (pen ? 'L' : 'M') + p; pen = true; }
    g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.2" ${s.dash ? 'stroke-dasharray="5 4"' : ''}/>`;
    pts.forEach(p => { if (p) { const [px, py] = p.split(','); g += `<circle cx="${px}" cy="${py}" r="3" fill="#fff" stroke="${s.color}" stroke-width="2" pointer-events="none"/>`; } });
  });
  const legend = `<div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join('')}</div>`;
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img">${g}</svg>${legend}</div>`;
}

export function donut({ items, money = true, centerLabel = '' }) {
  const total = items.reduce((a, b) => a + (Number(b.value) || 0), 0);
  if (!total) return '<div class="chart-empty">Pas encore de données</div>';
  const R = 70, r = 46, C = 90; let a0 = -Math.PI / 2; let g = '';
  items.forEach((it, i) => {
    const v = Number(it.value) || 0; if (!v) return; const a1 = a0 + (v / total) * Math.PI * 2; const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (rad, ang) => `${C + rad * Math.cos(ang)},${C + rad * Math.sin(ang)}`;
    const d = (a1 - a0) >= Math.PI * 2 - 1e-6 ? `M${C - R},${C}a${R},${R} 0 1,0 ${2 * R},0a${R},${R} 0 1,0 ${-2 * R},0M${C - r},${C}a${r},${r} 0 1,1 ${2 * r},0a${r},${r} 0 1,1 ${-2 * r},0` : `M${p(R, a0)}A${R},${R} 0 ${large} 1 ${p(R, a1)}L${p(r, a1)}A${r},${r} 0 ${large} 0 ${p(r, a0)}Z`;
    const col = it.color || PALETTE[i % PALETTE.length];
    g += `<path d="${d}" fill="${col}" fill-rule="evenodd" data-tip="${esc(`<strong>${esc(it.label)}</strong><br>${money ? eur(v) : v} (${Math.round(v / total * 100)} %)`)}"/>`;
    a0 = a1;
  });
  g += `<text x="${C}" y="${C - 2}" text-anchor="middle" class="donut-v">${money ? short(total) + (total >= 1000 ? '' : '') + ' €' : total}</text><text x="${C}" y="${C + 16}" text-anchor="middle" class="axis">${esc(centerLabel)}</text>`;
  const legend = `<ul class="donut-legend">${items.map((it, i) => `<li><i style="background:${it.color || PALETTE[i % PALETTE.length]}"></i><span>${esc(it.label)}</span><b>${money ? eur(it.value) : it.value}</b></li>`).join('')}</ul>`;
  return `<div class="donut-wrap"><svg viewBox="0 0 180 180" width="170" height="170" role="img">${g}</svg>${legend}</div>`;
}

// Entonnoir horizontal
export function funnelBars(steps) {
  const max = Math.max(1, ...steps.map(s => s.value || 0));
  return `<div class="funnel">${steps.map((s, i) => `<div class="funnel-row"><span class="funnel-label">${esc(s.label)}</span><div class="funnel-track"><div class="funnel-fill" style="width:${Math.max(2, (s.value || 0) / max * 100)}%;background:${i === steps.length - 1 ? COLORS.gold : COLORS.blue}"></div></div><b>${s.value ?? 0}</b>${s.rate !== undefined ? `<span class="funnel-rate">${s.rate === null ? '–' : Math.round(s.rate) + ' %'}</span>` : '<span class="funnel-rate"></span>'}</div>`).join('')}</div>`;
}

// Infobulle globale
export function installTooltips() {
  const tip = document.createElement('div'); tip.id = 'tip'; document.body.appendChild(tip);
  document.addEventListener('mouseover', e => { const t = e.target.closest('[data-tip]'); if (!t) { tip.style.display = 'none'; return; } tip.innerHTML = t.getAttribute('data-tip'); tip.style.display = 'block'; });
  document.addEventListener('mousemove', e => { if (tip.style.display !== 'block') return; const w = tip.offsetWidth; const x = Math.min(window.innerWidth - w - 10, e.clientX + 14); tip.style.left = x + 'px'; tip.style.top = (e.clientY + 16) + 'px'; });
  document.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
}
