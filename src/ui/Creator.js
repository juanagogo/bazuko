// El creador trabaja sobre un borrador. Solo el verbo del pie entrega una apariencia a la partida.
import { PALETTES, COLOR_NAMES, NAME_IDEAS, WEAR_LEVELS, ACCESSORIES, normalizeLook, randomLook, cleanName } from '../character/look.js';
import { STREET_PRESETS, applyStreetPreset, matchesStreetPreset } from '../character/presets.js';
import { garmentAllowed } from '../character/archetypes.js';
import { dyeOptions, selectDye, randomOutfit, PRINTS } from '../character/creatorWardrobe.js';
import { createCreatorPreview } from './creatorPreview.js';
import { loadCatalog, optionsFor, normalizeReal, randomReal } from '../character/RealisticCharacter.js';
import { ORIGINS } from '../data/origins.js';
import { el, tabDaLaVuelta } from './dom.js';
import { icon, setIcon } from './icons.js';
import { LETRA } from './letra.js';
import { marcaQuieta } from './LoadingScreen.js';

const $ = (id) => document.getElementById(id);

const TABS = [
  { id: 'identidad', glyph: 'idcard', label: 'Nombre', focus: 'body' },
  { id: 'estilo', glyph: 'sparkles', label: 'Estilo', focus: 'body' },
  { id: 'cuerpo', glyph: 'body', label: 'Cuerpo', focus: 'body' },
  { id: 'pelo', glyph: 'scissors', label: 'Pelo', focus: 'face' },
  { id: 'cara', glyph: 'eye', label: 'Cara', focus: 'face' },
  { id: 'ropa', glyph: 'shirt', label: 'Ropa', focus: 'body' },
];

const SEXOS = [{ id: 'hombre', label: 'Hombre' }, { id: 'mujer', label: 'Mujer' }];
const EDADES = [{ id: 'joven', label: 'Joven' }, { id: 'adulto', label: 'Adulto' }, { id: 'mayor', label: 'Mayor' }];
const NOMBRES_DE_GRUPO = { sexo: 'Sexo', edad: 'Edad', pelo: 'Corte', barba: 'Barba', ropa: 'Ropa', calzado: 'Calzado', cabeza: 'Cabeza', origen: '¿Cómo llegó a la calle?', desgaste: 'Desgaste' };
const LETRA_NOMBRE = { mayor: 40, menor: 16 };

/** Mide cuánto se puede dejar la letra del nombre para que quepa entero, sin cortarlo: 16 W tienen que verse. */
export function letraParaNombre(texto, ancho, medir, { mayor, menor } = LETRA_NOMBRE) {
  const base = medir(texto || 'Ej: Jairo, Luz Dary…', mayor);
  if (base <= ancho) return mayor;
  return Math.max(menor, Math.floor(mayor * ancho / base));
}

export function createCreator({ audio }) {
  const root = $('creator-modal');
  const panel = $('creator-panel');
  const tabsEl = $('creator-tabs');
  const error = $('creator-error');
  let volverA = null;
  const preview = createCreatorPreview(root, ajustarNombre);
  const history = [];
  let catalog = null;
  let look = null;
  let tab = 'identidad';
  let resolver = null;
  const currentView = () => TABS.find(t => t.id === tab).focus;

  function apply(patch) {
    history.push(look);
    if (history.length > 24) history.shift();
    look = normalizeLook({ ...look, ...patch, v: 2 });
    look.real = normalizeReal(catalog, look.real);
    if (patch.origen === undefined || patch.real) preview.update(look);
    audio?.ui?.();
    renderPanel();
  }

  const undo = el('button', {
    type: 'button', class: 'cinta cr-undo', title: 'Deshacer el último cambio',
    'aria-keyshortcuts': 'Control+Z Meta+Z',
    onclick: () => {
      if (!history.length) return;
      look = { ...history.pop(), nombre: look.nombre };
      preview.update(look);
      preview.focus(currentView());
      renderPanel();
      if (undo.disabled && !root.contains(document.activeElement)) tabsEl.querySelector('[aria-selected="true"]').focus();
    },
  }, 'Deshacer');
  $('creator-close').before(undo);

  function applyReal(patch) {
    const real = { ...look.real, ...patch };
    if (patch.calzado) preview.focus('feet');
    else if (patch.ropa) preview.focus('body');
    apply({ real: patch.calzado && patch.calzado !== 'zapatos' ? selectDye(real, 'calzado', null) : real });
  }

  /** Elegir es círculo rojo a mano; `clave` deja volver a este botón después de redibujar el panel. */
  const chip = (clave, label, on, onclick, title = null) => el('button', {
    type: 'button',
    class: on ? 'cr-chip elegido' : 'cr-chip',
    'data-clave': clave,
    title,
    'aria-pressed': String(on),
    onclick: () => { if (!on || clave.startsWith('accesorio:')) onclick(); },
  }, label);

  function realChips(field, opts) {
    return el('div', { class: 'cr-chips cr-' + field, role: 'group', 'aria-label': NOMBRES_DE_GRUPO[field] ?? field },
      opts.map((o) => chip(`${field}:${o.id}`, o.label, look.real[field] === o.id, () => applyReal({ [field]: o.id }))));
  }

  const isPreset = preset => matchesStreetPreset(look, preset, normalizeReal(catalog, preset.look.real));

  function accessoryChips() {
    return el('div', { class: 'cr-chips', role: 'group', 'aria-label': 'Accesorios' },
      ACCESSORIES.map((a) => {
        const on = look.accesorios.includes(a.id);
        return chip(`accesorio:${a.id}`, a.label, on, () => apply({ accesorios: on ? look.accesorios.filter((id) => id !== a.id) : [...look.accesorios, a.id] }));
      }));
  }

  function presetChips() {
    return el('div', { class: 'cr-chips cr-presets', role: 'group', 'aria-label': 'Estilo de calle' },
      STREET_PRESETS.map(preset => {
        const { arriba, abajo, patron, patronColor } = preset.look.real.tonos;
        const fabric = el('span', {
          class: 'cr-sample', 'aria-hidden': 'true', 'data-patron': patron,
          style: `--tela:${arriba};--hilo:${patronColor};--bajo:${abajo}`,
        });
        const button = chip(`estilo:${preset.label}`, preset.label, isPreset(preset), () => {
          preview.focus('body');
          apply(applyStreetPreset(look, preset));
        }, preset.desc);
        button.prepend(fabric);
        return button;
      }));
  }

  const section = (title, ...children) => el('section', { class: 'cr-section' }, el('h3', { class: 'cr-section__title', text: title }), ...children);

  function chips(field, opts) {
    return el('div', { class: 'cr-chips cr-' + field, role: 'group', 'aria-label': NOMBRES_DE_GRUPO[field] ?? field },
      opts.map((o) => chip(`${field}:${o.id}`, o.label, look[field] === o.id, () => apply({ [field]: o.id }))));
  }

  // Una parada de Tab por paleta. Las flechas permiten recorrer los tonos sin salir del grupo.
  function swatches(field, palette, label, names, selected = look[field], choose = i => apply({ [field]: i })) {
    const active = typeof selected === 'number' ? selected : palette.indexOf(selected);
    const row = el('div', { class: 'cr-swatches cr-' + field, role: 'group', 'aria-label': label },
      palette.map((color, i) => el('button', {
        type: 'button',
        class: active === i ? 'swatch elegido' : 'swatch',
        'data-clave': field + ':' + i,
        style: '--c:' + color,
        'aria-label': label + ': ' + names[i],
        title: names[i],
        'aria-pressed': String(active === i),
        tabindex: i === Math.max(0, active) ? 0 : -1,
        onclick: () => { if (active !== i) choose(i); },
      })));
    row.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const i = [...row.children].indexOf(e.target);
      const next = row.children[(i + (e.key === 'ArrowRight' ? 1 : -1) + palette.length) % palette.length];
      next.focus();
      next.click();
    });
    return row;
  }

  function wardrobe(L) {
    const { real } = L;
    const tones = real.tonos;
    const dyes = dyeOptions(real);
    const tint = (field, color) => {
      preview.focus(field === 'calzado' ? 'feet' : 'body');
      apply({ real: selectDye(real, field, color) });
    };
    const colors = (field, label) => {
      const options = dyes[field];
      if (!options) return null;
      const names = Object.keys(options).filter(key => field !== 'patronColor' || options[key] !== tones.arriba);
      const palette = names.map(key => options[key]);
      const selected = tones?.[field] ?? (field === 'calzado' ? real.tonoCalzado : null);
      if (selected && !palette.includes(selected)) {
        palette.push(selected);
        names.push('Guardado');
      }
      return el('div', { class: 'cr-dye' }, el('span', { text: label }),
        swatches(field, palette, label, names, selected, i => tint(field, palette[i])),
        field === 'calzado' ? chip('cuero:original', 'Natural', !selected, () => tint(field, null)) : null);
    };
    const top = real.ropa === 'overol' ? 'Camiseta' : 'Arriba';
    const bottom = real.ropa === 'overol' ? 'Overol' : 'Abajo';
    return [
      section('Conjunto', realChips('ropa', optionsFor(catalog, 'ropa', L.real.sexo).filter((o) => garmentAllowed(o.id, L.real.edad)))),
      dyes.arriba && section('Tela',
        el('div', { class: 'cr-chips cr-patterns', role: 'group', 'aria-label': 'Tela' },
          chip('patron:original', 'Original', !tones, () => tint('patron', 'original')),
          PRINTS.map(({ id, label }) => chip('patron:' + id, label, tones?.patron === id, () => tint('patron', id)))),
        colors('arriba', top), colors('abajo', bottom), colors('patronColor', 'Dibujo')),
      section('Calzado', realChips('calzado', optionsFor(catalog, 'calzado', L.real.sexo)), colors('calzado', 'Cuero')),
    ];
  }

  /** La letra del nombre baja lo justo para que quepa: 16 W no se cortan. */
  function ajustarNombre() {
    const input = $('cr-name');
    if (!input?.clientWidth) return;
    const ctx = (ajustarNombre.ctx ??= document.createElement('canvas').getContext('2d'));
    const medir = (texto, px) => { ctx.font = `800 ${px}px ${LETRA}`; return ctx.measureText(texto).width; };
    input.style.fontSize = `${letraParaNombre(input.value, input.clientWidth - 8, medir)}px`;
  }

  function limpiarError() {
    error.hidden = true;
    const input = $('cr-name');
    input?.classList.remove('is-error');
    input?.removeAttribute('aria-invalid');
    input?.removeAttribute('aria-describedby');
  }

  function renderPanel() {
    undo.disabled = !history.length;
    panel.dataset.tab = tab;
    const L = look;
    const foco = document.activeElement;
    const volver = panel.contains(foco) ? foco.dataset.clave : null;
    let body;
    switch (tab) {
      case 'identidad': {
        const input = el('input', {
          type: 'text',
          class: 'cr-input',
          id: 'cr-name',
          'aria-label': 'Nombre del personaje',
          maxlength: '16',
          autocomplete: 'off',
          spellcheck: 'false',
          placeholder: 'Ej: Jairo, Luz Dary…',
          value: L.nombre,
        });
        input.addEventListener('input', () => {
          look.nombre = cleanName(input.value);
          if (look.nombre) limpiarError();
          ajustarNombre();
        });
        input.addEventListener('change', () => { input.value = look.nombre; });
        body = [
          section('Así me van a decir en la cuadra',
            el('div', { class: 'cr-name' },
              input,
              el('button', {
                type: 'button',
                class: 'cinta cr-icon-btn',
                'aria-label': 'Sugerir un nombre',
                onclick: () => {
                  const ideas = NAME_IDEAS.filter(name => name !== look.nombre);
                  look.nombre = ideas[Math.floor(Math.random() * ideas.length)];
                  input.value = look.nombre;
                  limpiarError();
                  ajustarNombre();
                  audio?.ui?.();
                },
              }, icon('dice', { size: 20 }))),
            el('p', { class: 'cr-help', text: 'Máximo 16 letras.' })),
          section('¿Cómo llegó a la calle?',
            chips('origen', Object.entries(ORIGINS).map(([id, o]) => ({ id, label: o.name }))),
            el('p', { class: 'cr-help cr-relato', text: ORIGINS[L.origen]?.relato ?? '' }),
            el('p', { class: 'cr-help cr-efecto', text: ORIGINS[L.origen]?.efecto ?? '' })),
        ];
        break;
      }
      case 'estilo': {
        const active = STREET_PRESETS.find(isPreset);
        body = [
          section('Estilo de calle', presetChips(),
            el('p', { class: 'cr-help', text: active?.desc ?? 'Elija un estilo y ajústelo a su gusto en las otras pestañas.' })),
          section('Desgaste', chips('desgaste', WEAR_LEVELS),
            el('p', { class: 'cr-help', text: 'Qué tanto se nota la calle en la ropa y la piel.' })),
        ];
        break;
      }
      case 'cuerpo':
        body = [
          section('Sexo', realChips('sexo', SEXOS)),
          section('Edad', realChips('edad', EDADES)),
          section('Accesorios', accessoryChips()),
        ];
        break;
      case 'pelo': {
        const hats = optionsFor(catalog, 'cabeza', L.real.sexo);
        body = [
          section('Corte', realChips('pelo', optionsFor(catalog, 'pelo', L.real.sexo))),
          section('Color del pelo', swatches('peloColor', PALETTES.pelo, 'Color de pelo', COLOR_NAMES.pelo),
            el('p', { class: 'cr-help', text: COLOR_NAMES.pelo[L.peloColor] })),
          hats.length > 1 && section('Cabeza', realChips('cabeza', hats)),
        ];
        break;
      }
      case 'cara':
        body = [
          section('Ojos', swatches('ojos', PALETTES.ojos, 'Color de ojos', COLOR_NAMES.ojos),
            el('p', { class: 'cr-help', text: COLOR_NAMES.ojos[L.ojos] })),
          section('Piel', swatches('piel', PALETTES.piel, 'Tono de piel', COLOR_NAMES.piel),
            el('p', { class: 'cr-help', text: COLOR_NAMES.piel[L.piel] })),
          L.real.sexo === 'hombre' && section('Barba', realChips('barba', optionsFor(catalog, 'barba', L.real.sexo)),
            el('p', { class: 'cr-help', text: 'La barba toma el color del pelo.' })),
        ];
        break;
      case 'ropa':
        body = wardrobe(L);
        break;
      default:
        body = [];
    }
    const scroll = panel.scrollTop;
    panel.replaceChildren(...body.filter(Boolean));
    panel.scrollTop = scroll;
    // Redibujar no puede botar el foco de quien usa teclado o mando.
    if (volver) {
      const button = panel.querySelector(`[data-clave="${volver}"]`) ?? $(`cr-tab-${tab}`);
      button.focus({ preventScroll: true });
    }
    tabsEl.querySelectorAll('.cr-tab').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      b.firstElementChild.classList.toggle('elegido', on);
    });
    panel.setAttribute('aria-labelledby', `cr-tab-${tab}`);
    ajustarNombre();
  }

  function switchTab(id) {
    tab = id;
    limpiarError();
    preview.focus(currentView());
    panel.scrollTop = 0;
    renderPanel();
  }

  tabsEl.replaceChildren(...TABS.map((t) => el('button', {
    type: 'button',
    class: 'cr-tab',
    role: 'tab',
    id: `cr-tab-${t.id}`,
    'data-tab': t.id,
    'aria-controls': 'creator-panel',
    onclick: () => switchTab(t.id),
  }, el('span', { class: 'cr-tab-label' }, icon(t.glyph, { size: 21 }), t.label))));
  tabsEl.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const i = TABS.findIndex((t) => t.id === tab);
    const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
    switchTab(TABS[n].id);
    tabsEl.querySelector(`[data-tab="${tab}"]`)?.focus();
  });

  root.querySelector('.creator__marca').innerHTML = marcaQuieta();
  setIcon($('creator-close'), 'x');
  $('creator-random').prepend(icon('dice', { size: 18 }));
  $('creator-random').addEventListener('click', () => {
    preview.focus(currentView());
    apply({ ...randomLook(look), real: randomOutfit(randomReal(catalog)) });
  });

  function close(result) {
    preview.close();
    history.length = 0;
    // Si se abrió con P, el foco anterior suele ser el body. Ocultar por sí solo conserva el
    // botón activo hasta el próximo repintado y el creador se come el siguiente atajo.
    if (root.contains(document.activeElement)) document.activeElement.blur();
    root.hidden = true;
    if (volverA?.isConnected) volverA.focus?.({ preventScroll: true });
    volverA = null;
    const r = resolver;
    resolver = null;
    r?.(result);
  }
  $('creator-close').addEventListener('click', () => close(null));
  $('creator-done').addEventListener('click', () => {
    if (!look.nombre) {
      switchTab('identidad');
      const input = $('cr-name');
      input?.focus();
      input?.classList.add('is-error');
      input?.setAttribute('aria-invalid', 'true');
      input?.setAttribute('aria-describedby', 'creator-error');
      error.hidden = false;
      return;
    }
    close({ ...look });
  });
  root.addEventListener('keydown', (e) => {
    if (root.hidden) return;
    e.stopPropagation();
    if (e.key === 'Escape') close(null);
    else if (e.key === 'Tab') tabDaLaVuelta(e, root);
    else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !e.shiftKey && e.target.tagName !== 'INPUT') {
      e.preventDefault();
      undo.click();
    }
  });

  return {
    /** Abre el editor. Devuelve una promesa con la apariencia elegida (o null si se cancela). */
    async open(current, { doneLabel = 'Listo', initialTab = null, onReady = () => {} } = {}) {
      window.__game?.cameraRig?.releaseControls?.();
      volverA = document.activeElement;
      catalog ??= await loadCatalog();
      look = normalizeLook(current);
      look.real = normalizeReal(catalog, look.real);
      tab = initialTab ?? (look.nombre ? 'cuerpo' : 'identidad');
      panel.scrollTop = 0;
      $('creator-done').textContent = doneLabel;
      error.hidden = true;
      root.hidden = false;
      renderPanel();
      preview.open(look, currentView(), tab === 'identidad');
      onReady();
      // Sin nombre, con teclado, se escribe de una; en el celular no se abre el teclado sin que lo pidan.
      const paraEscribir = tab === 'identidad' && window.matchMedia('(pointer: fine)').matches ? $('cr-name') : null;
      (paraEscribir ?? tabsEl.querySelector(`[data-tab="${tab}"]`))?.focus({ preventScroll: true });
      return await new Promise((r) => { resolver = r; });
    },
    get isOpen() { return !root.hidden; },
  };
}
