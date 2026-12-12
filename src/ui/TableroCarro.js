import { iconChar } from './icons.js';
import { COSTO_TALLER } from '../systems/TallerCarro.js';

const PANELES = { frente: 'Frente', atras: 'Parte trasera', izquierda: 'Lado izquierdo', derecha: 'Lado derecho' };

export function crearTablero() {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const hud = document.createElement('div');
  hud.id = 'carjack-hud';
  hud.className = 'carton corte-d';
  hud.hidden = true;
  hud.innerHTML = `<div class="carjack-fila">
    <span id="carjack-panel" hidden role="status"><i class="picto" aria-hidden="true" data-dibujo="${iconChar('alert')}"></i><b></b></span>
    <b id="carjack-distancia" hidden></b><b id="carjack-speed">0 km/h</b></div>
    <p id="carjack-mandos"><span class="carjack-exterior"><kbd data-k="W" data-k-mando="Stick ↑">W</kbd><kbd data-k="S" data-k-mando="Stick ↓">S</kbd> avanzar / reversa
    <kbd data-k="A" data-k-mando="Stick ←">A</kbd><kbd data-k="D" data-k-mando="Stick →">D</kbd> girar
    <kbd data-k="Espacio">Espacio</kbd> frenar <kbd data-k="G">G</kbd> pitar</span>
    <span class="carjack-cabina"><kbd data-k="Shift">Shift</kbd> mirar atrás</span>
    <kbd data-k="V">V</kbd> vista <kbd data-k="Y">Y</kbd> bajarme</p>
    <p id="carjack-taller" hidden>Mantenga <kbd data-k="E">E</kbd> para entregar 1 chatarra o <kbd data-k="Q">Q</kbd> para pagar ${COSTO_TALLER}</p>`;
  document.body?.appendChild(hud);
  return { hud, speed: hud.querySelector('#carjack-speed'), panel: hud.querySelector('#carjack-panel'),
    zona: hud.querySelector('#carjack-panel b'), mandos: hud.querySelector('#carjack-mandos'),
    distancia: hud.querySelector('#carjack-distancia'), pago: hud.querySelector('#carjack-taller') };
}

export function actualizarTablero(dom, kmh, danos, taller) {
  if (kmh !== dom.kmh) {
    dom.kmh = kmh;
    dom.speed.textContent = `${kmh} km/h`;
  }
  if (!dom.panel) return;
  const { metros, enTaller, detenido, avance, marcado } = taller;
  if (dom.metros !== metros || dom.enTaller !== enTaller || dom.detenido !== detenido || dom.marcado !== marcado) {
    dom.metros = metros;
    dom.marcado = marcado;
    dom.enTaller = enTaller;
    dom.detenido = detenido;
    dom.distancia.hidden = metros === null;
    // Con el destino marcado, los metros del radar ya cuentan las vueltas del camino.
    const indicacion = marcado ? 'Taller marcado' : `Gasolinera a ${metros} m`;
    dom.distancia.textContent = metros === null ? '' : enTaller ? (detenido ? 'Taller' : 'Frene para reparar') : indicacion;
    dom.mandos.hidden = detenido;
    dom.pago.hidden = !detenido;
  }
  const progreso = Math.floor(avance * 100);
  if (dom.progreso !== progreso) {
    dom.progreso = progreso;
    dom.pago.style.setProperty('--reparado', progreso + '%');
  }
  if (dom.ultimo === danos && dom.revision === danos?.revision) return;
  dom.ultimo = danos;
  dom.revision = danos?.revision;
  const lado = danos?.ultimo;
  dom.panel.hidden = !lado;
  if (!lado) return;
  // El costado tiene menos recorrido que el capó. Medir la chapa al terminar
  // cada golpe también refleja las abolladuras acumuladas en el mismo panel.
  const fondo = danos[lado] / (lado === 'frente' || lado === 'atras' ? .56 : .27);
  dom.panel.classList.toggle('placa', fondo >= .46);
  const estado = fondo >= .46 ? 'hundid' : fondo >= .16 ? 'abollad' : 'marcad';
  dom.zona.textContent = `${PANELES[lado]} ${estado}${lado === 'atras' ? 'a' : 'o'}`;
}
