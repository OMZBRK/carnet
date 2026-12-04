// Petits outils de rendu : gabarits HTML échappés, icônes, composants visuels, notifications.

class Raw {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}
export const raw = (s) => new Raw(String(s));

export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function render(v) {
  if (v == null || v === false || v === true) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  return esc(v);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return new Raw(out);
}

const PATHS = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  layers: '<path d="M12 3.5 3 8l9 4.5L21 8l-9-4.5Z"/><path d="m3 12.5 9 4.5 9-4.5"/><path d="m3 17 9 4.5 9-4.5"/>',
  book: '<path d="M4.5 5.5A2 2 0 0 1 6.5 3.5H19.5v14H6.5a2 2 0 0 0-2 2v-14Z"/><path d="M4.5 19.5a2 2 0 0 0 2 2h13"/><path d="M9 8h6"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  refresh: '<path d="M20 11.5A8 8 0 0 0 5.3 7.5M4 4v4h4"/><path d="M4 12.5a8 8 0 0 0 14.7 4M20 20v-4h-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  chevL: '<path d="m14.5 18-6-6 6-6"/>',
  chevR: '<path d="m9.5 18 6-6-6-6"/>',
  chevD: '<path d="m6 9.5 6 6 6-6"/>',
  external: '<path d="M14 4h6v6M20 4l-8.5 8.5"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  file: '<path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8L14 3.5Z"/><path d="M14 3.5V8h4.5"/>',
  folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-9.5Z"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
  play: '<path d="M8 5.5v13l10.5-6.5L8 5.5Z" fill="currentColor"/>',
  pause: '<path d="M9 5.5v13M15 5.5v13" stroke-width="2.4"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5" stroke-width="2.4"/>',
  trash: '<path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l.8 11.5a2 2 0 0 0 2 1.5h5.4a2 2 0 0 0 2-1.5L17.5 7M9.5 7V4.5h5V7"/>',
  eyeOff: '<path d="M3.5 3.5l17 17M10.6 5.6A9 9 0 0 1 12 5.5c5 0 8.5 4.5 9.5 6.5a14 14 0 0 1-2.7 3.5M6.8 6.8A14 14 0 0 0 2.5 12c1 2 4.5 6.5 9.5 6.5a9 9 0 0 0 4.2-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  pin: '<path d="M12 21s6.5-5.8 6.5-11a6.5 6.5 0 0 0-13 0c0 5.2 6.5 11 6.5 11Z"/><circle cx="12" cy="10" r="2.3"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 13.5l5-5 5 5M5 4h14"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>',
  alert: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.5M12 16.2v.3"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  list: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.8" cy="6.5" r=".9" fill="currentColor"/><circle cx="4.8" cy="12" r=".9" fill="currentColor"/><circle cx="4.8" cy="17.5" r=".9" fill="currentColor"/>',
  arrowR: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  arrowL: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  files: '<path d="M8 3.5h6.5L19 8v10.5a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z"/><path d="M14.5 3.5V8H19M9.5 12.5h6M9.5 16h6"/>',
  sparkle: '<path d="M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  briefcase: '<rect x="3.5" y="7" width="17" height="12.5" rx="2"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3.5 12.5h17"/>',
  exam: '<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 3.5h6v2.5H9zM8.5 11l1.5 1.5 3-3M8.5 16h7"/>',
  cards: '<rect x="3.5" y="6.5" width="13" height="13" rx="2"/><path d="M8 4h10.5a2 2 0 0 1 2 2v10.5"/>',
};

export function icon(name, size = 16, cls = '') {
  return raw(
    `<svg class="i ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || ''}</svg>`,
  );
}

export const logo = () =>
  raw(
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M17 7.2a7 7 0 1 0 0 9.6"/></svg>',
  );

export function progressBar(pct) {
  const p = Math.max(0, Math.min(1, pct || 0));
  return html`<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(p * 100)}"><span style="width:${(p * 100).toFixed(1)}%"></span></div>`;
}

export function stackBar(mastered, doing, total) {
  if (!total) return html`<div class="stack"></div>`;
  return html`<div class="stack"><span class="s2" style="width:${((mastered / total) * 100).toFixed(1)}%"></span><span class="s1" style="width:${((doing / total) * 100).toFixed(1)}%"></span></div>`;
}

export function ring(pct, size = 52, stroke = 4) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, pct || 0));
  return raw(
    `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--line)" stroke-width="${stroke}"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--fg)" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - p)).toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`,
  );
}

// Rond d'état : 0 = vide, 1 = moitié, 2 = plein.
export function glyph(state, cls = '') {
  return html`<span class="glyph g-${state} ${cls}">${state === 2 ? icon('check', 9) : ''}</span>`;
}

export function segmented(items, value, action, attrs = '', cls = '') {
  return html`<div class="seg ${cls}" role="tablist">${items.map(
    ([v, label, count]) =>
      html`<button type="button" class="${v === value ? 'on' : ''}" data-action="${action}" data-value="${v}" ${raw(attrs)} role="tab" aria-selected="${String(v === value)}">${label}${count != null ? html`<span class="count">${count}</span>` : ''}</button>`,
  )}</div>`;
}

export function emptyState({ title, text, action, to, label, large = false }) {
  return html`<div class="empty ${large ? 'empty-lg' : ''}">
    ${title ? html`<h3>${title}</h3>` : ''}
    ${text ? html`<p>${text}</p>` : ''}
    ${label ? html`<button class="btn btn-secondary btn-sm" data-action="${action || 'go'}" data-to="${to || ''}">${label}</button>` : ''}
  </div>`;
}

export function toast(message, type = 'info') {
  const root = document.getElementById('toasts');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'toast-error' : ''}`;
  el.textContent = message;
  root.append(el);
  void el.offsetWidth;
  el.classList.add('in');
  setTimeout(
    () => {
      el.classList.remove('in');
      setTimeout(() => el.remove(), 260);
    },
    type === 'error' ? 5200 : 2600,
  );
}

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
let currentTheme = 'auto';
export function applyTheme(theme) {
  currentTheme = theme || 'auto';
  try {
    localStorage.setItem('carnet.theme', currentTheme);
  } catch {
    /* stockage indisponible */
  }
  document.documentElement.dataset.theme =
    currentTheme === 'auto' ? (darkQuery.matches ? 'dark' : 'light') : currentTheme;
}
darkQuery.addEventListener('change', () => applyTheme(currentTheme));
