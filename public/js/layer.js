// Tiroir latéral (détail d'un projet, d'une matière, d'un cours…).
import { ui, refresh } from './store.js';

const renderers = Object.create(null);
let mounted = null;

export function registerLayer(type, fn) {
  renderers[type] = fn;
}

export function openLayer(layer) {
  ui.layer = layer;
  ui.armed = null;
  refresh();
}

export function closeLayer() {
  if (!ui.layer) return;
  ui.layer = null;
  ui.armed = null;
  refresh();
}

export function renderLayer() {
  const root = document.getElementById('layer');
  const L = ui.layer;
  if (!L) {
    if (mounted) {
      const { el } = mounted;
      mounted = null;
      el.classList.remove('open');
      setTimeout(() => el.remove(), 300);
    }
    return;
  }
  const content = renderers[L.type]?.(L);
  if (content == null) {
    ui.layer = null;
    renderLayer();
    return;
  }
  const key = `${L.type}:${L.id ?? ''}`;
  if (mounted && mounted.key === key) {
    // Contenu identique : on ne touche à rien (une vidéo en cours de lecture ne redémarre pas).
    if (mounted.html === String(content)) return;
    mounted.html = String(content);
    const body = mounted.panel.querySelector('.drawer-body');
    const scroll = body ? body.scrollTop : 0;
    mounted.panel.innerHTML = String(content);
    const nextBody = mounted.panel.querySelector('.drawer-body');
    if (nextBody) nextBody.scrollTop = scroll;
    return;
  }
  if (mounted) mounted.el.remove();
  const el = document.createElement('div');
  el.className = 'layer';
  el.innerHTML = `<div class="layer-backdrop" data-action="layer:close"></div><div class="layer-panel ${L.wide ? 'wide' : ''}" role="dialog" aria-modal="true"></div>`;
  const panel = el.querySelector('.layer-panel');
  panel.innerHTML = String(content);
  root.append(el);
  mounted = { key, el, panel, html: String(content) };
  void el.offsetWidth; // force le calcul de la position de départ pour que la transition joue
  el.classList.add('open');
  setTimeout(() => panel.querySelector('[autofocus]')?.focus(), 80);
}
