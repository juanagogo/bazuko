import { el, tabDaLaVuelta } from './dom.js';
import { PLANOS, planoEn, irAlPlano } from './planosIntro.js';

const VISTA = 'bazuko.intro.v2';
const VIDEO = (import.meta.env?.BASE_URL ?? '/') + 'intro/bazuko.webm';
let activa = null;

export function mostrarIntro(opcion, vista, movimientoReducido) {
  if (opcion === '1') return true;
  return opcion !== '0' && !vista && !movimientoReducido;
}

// Antes de que el juego registre sus atajos en captura. La pausa permanece
// abierta al repetir el corto y recupera el foco cuando se cierra el diálogo.
function teclado(e) {
  if (!activa) return;
  e.stopImmediatePropagation();
  activa.mostrarControles();
  if (e.code === 'Tab') tabDaLaVuelta(e, activa.dialogo);
  if (e.code === 'Escape') {
    e.preventDefault();
    activa.cerrar();
  } else if (e.code === 'Space' && e.target === activa.video) {
    e.preventDefault();
    if (!e.repeat) activa.alternar();
  } else if (!e.altKey && !e.metaKey && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
    e.preventDefault();
    if (!e.repeat) activa.desplazar(e.code === 'ArrowRight' ? 1 : -1);
  }
}

export function iniciarIntro(opcion) {
  window.addEventListener('keydown', teclado, true);
  let vista = false;
  try { vista = sessionStorage.getItem(VISTA) === '1'; } catch { /* navegación privada */ }
  if (mostrarIntro(opcion, vista, matchMedia('(prefers-reduced-motion: reduce)').matches)) {
    return presentarIntro();
  }
}

export function presentarIntro({ repetir = false } = {}) {
  if (activa) return activa;
  const video = el('video', { playsinline: true, tabindex: '-1', autofocus: true,
    'aria-label': 'Amanecer en Bogotá. El metro y TransMilenio cruzan la ciudad. Pasamos por el lago, el mercado y La Candelaria hasta encontrar a El Chato.' });
  const sonido = el('button', { type: 'button', class: 'cinta intro__sonido' });
  const pausa = el('button', { type: 'button', class: 'cinta', text: 'Pausar', onclick: alternar });
  const lugares = PLANOS.map(({ nombre }, i) =>
    el('button', { type: 'button', class: 'cinta', text: nombre, onclick: e => {
      buscar(i);
      if (e.detail) video.focus();
    } }));
  const recorrido = el('nav', { class: 'intro__lugares', hidden: true, 'aria-label': 'Lugares de Bogotá' },
    el('span', { text: '← / → Cambiar de lugar' }), lugares);
  const saltar = el('button', { type: 'button', class: 'cinta', onclick: cerrar },
    'Saltar', el('kbd', { text: 'Esc', 'aria-hidden': 'true' }));
  const dialogo = el('dialog', { class: 'intro', 'aria-label': 'Intro de Bazuko' }, video,
    el('div', { class: 'intro__controles' }, sonido, pausa, recorrido, saltar));
  if (!dialogo.showModal) return;

  let terminar, reloj, ocultar;
  const fin = new Promise(resolve => { terminar = resolve; });
  // El primer tramo da tiempo a pulsar los botones antes del trabajo síncrono
  // de construir Bogotá. Al saltar, la construcción puede empezar de inmediato.
  const entrada = Promise.race([fin, new Promise(resolve => setTimeout(resolve, 1900))]);
  const sesion = { fin, entrada, cerrar, dialogo, video, alternar, mostrarControles,
    desplazar: paso => buscar(planoEn(video.currentTime) + paso) };
  activa = sesion;
  function cerrar() {
    if (activa !== sesion) return;
    activa = null;
    clearTimeout(reloj);
    clearTimeout(ocultar);
    document.removeEventListener('visibilitychange', alOcultarse);
    video.pause();
    video.removeAttribute('src');
    video.load();
    dialogo.close();
    dialogo.remove();
    try { sessionStorage.setItem(VISTA, '1'); } catch { /* sin almacenamiento */ }
    terminar();
  }

  function mostrarControles() {
    clearTimeout(ocultar);
    dialogo.classList.remove('intro--limpia');
    if (!video.paused) ocultar = setTimeout(() => dialogo.classList.add('intro--limpia'), 3500);
  }
  function buscar(indice) {
    if (!video.readyState) return;
    video.currentTime = irAlPlano(indice, video.paused);
    if (video.paused) marcarLugar();
    mostrarControles();
  }
  function marcarLugar() {
    const actual = planoEn(video.currentTime);
    lugares.forEach((b, i) => b.setAttribute('aria-current', String(i === actual)));
  }
  function alOcultarse() {
    if (document.hidden && !video.paused) alternar();
  }
  function alternar(e) {
    if (e?.detail) video.focus();
    if (video.paused) {
      recorrido.hidden = true;
      pausa.textContent = 'Pausar';
      reproducir();
    } else {
      video.pause();
      clearTimeout(reloj);
      marcarLugar();
      recorrido.hidden = false;
      pausa.textContent = 'Continuar';
    }
    mostrarControles();
  }

  // El primer arranque no requiere permiso de audio. Una repetición viene de
  // un clic explícito y respeta el silencio y el volumen general guardados.
  video.volume = .7;
  video.muted = !repetir;
  try {
    const nivel = localStorage.getItem('bazuko.audio_volume');
    if (nivel !== null && Number.isFinite(+nivel)) video.volume = Math.min(1, Math.max(0, +nivel));
    if (localStorage.getItem('bazuko.audio_muted') === 'true') video.muted = true;
  } catch { /* sin almacenamiento */ }
  const rotular = () => { sonido.textContent = video.muted ? 'Activar sonido' : 'Silenciar'; };
  sonido.hidden = video.volume === 0;
  sonido.onclick = e => {
    video.muted = !video.muted;
    rotular();
    if (e.detail) video.focus();
    mostrarControles();
  };
  rotular();
  dialogo.oncancel = cerrar;
  dialogo.onmousedown = e => e.stopPropagation();
  dialogo.onpointermove = mostrarControles;
  video.onclick = alternar;
  video.onended = video.onerror = cerrar;
  document.addEventListener('visibilitychange', alOcultarse);
  // Limitar la espera sin imponerle un tope a la duración de la película ni
  // a una pausa intencional. Un recurso que no avanza deja pasar al juego.
  function vigilar() {
    clearTimeout(reloj);
    if (activa === sesion && !video.paused) reloj = setTimeout(cerrar, 5000);
  }
  function reproducir() {
    video.play().catch(error => {
      if (error.name !== 'AbortError' || !video.paused) cerrar();
    });
    vigilar();
  }
  video.ontimeupdate = vigilar;
  video.onplaying = mostrarControles;
  document.body.append(dialogo);
  dialogo.showModal();
  video.src = VIDEO;
  reproducir();
  return sesion;
}
