// src/ui/PanelDock.js
// El costal y la mesa, junto a la barra rápida. Cada botón hace lo mismo que su tecla y respeta la misma pausa.
import { icon } from './icons.js';
import { teclaVisible } from '../core/modoEntrada.js';
import { openMissionsModal } from './MissionsModal.js';

const ENTRIES = [
  { id: 'inventory-open', glyph: 'backpack', label: 'Costal', key: 'I', title: 'Abrir el costal (I o Tab)' },
  { id: 'craft-open', glyph: 'hammer', label: 'Fabricar', key: 'C', title: 'Abrir la mesa (C)' },
  { id: 'missions-open', glyph: 'pin', label: 'Misiones', key: 'J', title: 'Misiones del día (J)' }
];

/** Igual que la tecla C: cierra la mesa si está abierta y solo la abre si nada pausa el juego. */
export function toggleCraft(game) {
  const hud = game?.hud;
  if (!hud) return false;
  if (!hud._craftOpen && game.paused) return false;
  hud.toggleCraftPanel();
  return true;
}

export function createPanelDock(game) {
  const nav = document.createElement('nav');
  nav.id = 'panel-dock';
  nav.setAttribute('aria-label', 'Paneles');
  nav.innerHTML = ENTRIES.map((e) => `
    <button type="button" id="${e.id}" class="dock-btn cinta" title="${e.title}" aria-label="${e.title}">
      <span class="dock-art"></span><span class="dock-label">${e.label}</span><kbd class="dock-key" data-k="${e.key}">${teclaVisible(e.key)}</kbd>
    </button>`).join('');
  ENTRIES.forEach((e) => nav.querySelector(`#${e.id} .dock-art`).append(icon(e.glyph, { size: 22 })));
  const onClick = (ev) => {
    const btn = ev.target.closest('.dock-btn');
    if (!btn) return;
    btn.blur(); // el panel que se abre toma el foco
    if (btn.id === 'inventory-open') game.inventoryUI?.toggle();
    else if (btn.id === 'craft-open') toggleCraft(game);
    else if (btn.id === 'missions-open') {
      if (game._missionsModalOpen) game.menu?.close();
      else if (!game.paused) openMissionsModal(game);
    }
  };
  nav.addEventListener('click', onClick);
  document.body.appendChild(nav);
  // La cámara y la ayuda se paran a la izquierda de la barra: su ancho real (cambia con las teclas
  // del mando o del teclado) va en --panel-dock-w y el de la cámara en --camera-w (hud.css).
  let mirar = null;
  const camara = document.getElementById('camera-controls');
  const ayuda = document.getElementById('controls-help-toggle');
  const contexto = document.getElementById('interaction-prompt');
  const barra = document.getElementById('quickbar');
  const controles = [nav, camara, ayuda].filter(Boolean);
  const medir = () => {
    const raiz = document.documentElement.style;
    if (nav.offsetWidth) raiz.setProperty('--panel-dock-w', `${Math.ceil(nav.getBoundingClientRect().width)}px`);
    if (camara?.offsetWidth) raiz.setProperty('--camera-w', `${Math.ceil(camara.getBoundingClientRect().width)}px`);
    raiz.setProperty('--ancho-barra-rapida', `${barra?.offsetWidth ?? 0}px`);
    // Dejar libres las teclas incluso si un mando cambia las leyendas o si
    // la cámara y Ayuda descansan en una segunda fila.
    const ancho = document.documentElement.clientWidth;
    const aviso = contexto?.getBoundingClientRect();
    let columna = 0, cruza = false;
    for (const control of controles) {
      const caja = control.getBoundingClientRect();
      if (!caja.width) continue;
      columna = Math.max(columna, ancho - caja.left);
      // Solo se apartan si el texto llega hasta su columna.
      if (aviso?.height && aviso.right + 6 > caja.left && aviso.left - 6 < caja.right) cruza = true;
    }
    raiz.setProperty('--columna-accesos', `${Math.ceil(columna)}px`);
    raiz.setProperty('--alto-contexto-cruzado', `${cruza ? Math.ceil(aviso.height) : 0}px`);
  };
  // Las medidas cambian el ancho del propio aviso observado. Aplicarlas al
  // comienzo del siguiente cuadro evita un segundo ciclo de observación.
  let cuadro = null;
  const programar = () => {
    if (cuadro !== null) return;
    if (!globalThis.requestAnimationFrame) return medir();
    cuadro = requestAnimationFrame(() => { cuadro = null; medir(); });
  };
  if (typeof ResizeObserver !== 'undefined') {
    mirar = new ResizeObserver(programar);
    for (const el of [...controles, contexto, barra]) if (el) mirar.observe(el);
    globalThis.addEventListener?.('resize', programar);
  }
  return {
    el: nav,
    dispose() {
      mirar?.disconnect();
      if (cuadro !== null) cancelAnimationFrame(cuadro);
      globalThis.removeEventListener?.('resize', programar);
      nav.removeEventListener('click', onClick);
      nav.remove();
    }
  };
}
