// El lote detrás del Portal mide 23 m hasta la fachada de Z −97. En cada bahía
// cabe un articulado entero, con espacio para cerrar la persiana antes de relevarlo.
import { rgb, shade } from './MeshKit.js';

const FONDO = -96.9, PORTON = -73.5, ALTO = 4.25, RADIO = 1.95;
const UP = [0, 1, 0], SUR = [0, 0, 1];

function persiana(lote, x, color) {
  const inicio = lote.vertexCount;
  const izquierda = x - RADIO - .03, derecha = x + RADIO + .03;
  const chapa = rgb('#637074'), filo = rgb('#a6b3b4');
  const tira = (a, b, z, tono) => lote.quad(
    [izquierda, a, z], [derecha, a, z], [derecha, b, z], [izquierda, b, z], tono, { facing: SUR });
  // Lama galvanizada con el filo claro arriba y el pliegue en sombra.
  for (let i = 0; i < 22; i++) {
    const a = i * ALTO / 22, b = (i + 1) * ALTO / 22;
    const bajo = shade(chapa, .48 + a * .07);
    tira(a, b - .024, PORTON, [bajo, bajo, chapa, chapa]);
    tira(b - .024, b - .012, PORTON, filo);
    tira(b - .012, b, PORTON, color.steelDark);
  }
  tira(0, .1, PORTON + .015, color.black);
  tira(.82, 1.12, PORTON + .015, color.white);
  for (let dx = -1.9; dx < 1.6; dx += .6) {
    const a = x + dx, z = PORTON + .02;
    lote.quad([a, .82, z], [a + .3, .82, z], [a + .48, 1.12, z], [a + .18, 1.12, z], color.red, { facing: SUR });
  }
  return { inicio, fin: lote.vertexCount, apertura: 0 };
}

/** Dos portones en la misma malla de los marcos. Al enrollarse actualizan
 * también su sombra y quedan dentro de la caja calculada con ellos cerrados. */
class Cochera {
  constructor(lote, saliendo, entrando) {
    this.z = -85.5;
    this.portonZ = PORTON;
    this.saliendo = saliendo;
    this.entrando = entrando;
    this.alturas = new Float32Array(entrando.fin - saliendo.inicio);
    for (let i = 0; i < this.alturas.length; i++) this.alturas[i] = lote.positions[3 * (saliendo.inicio + i) + 1];
  }

  mover(sentido, apertura) {
    const hoja = sentido > 0 ? this.saliendo : this.entrando;
    if (hoja.apertura === apertura) return;
    hoja.apertura = apertura;
    const inicio = this.saliendo.inicio, puntos = this.posicion;
    for (let i = hoja.inicio; i < hoja.fin; i++) {
      puntos.setY(i, Math.min(ALTO, this.alturas[i - inicio] + apertura * ALTO));
    }
    // Ambas pueden cambiar antes de volver a entrar en cámara.
    puntos.clearUpdateRanges();
    puntos.addUpdateRange(inicio * 3, this.alturas.length * 3);
    puntos.needsUpdate = true;
  }
}

/** La calzada continúa solo para el bus. La estructura comparte los lotes
 * y las texturas del Portal, y deja el estribo del Metro entre las dos bocas. */
export function construirCochera({ concrete, steel, roof, lamps, signs, paint, doorFrame }, terminal, color, avisos) {
  const largo = PORTON - FONDO, centro = (PORTON + FONDO) / 2;
  const [oeste, este] = [terminal.southLane, terminal.northLane];
  const oscuro = rgb('#32393b'), losa = rgb('#555b5b'), rojo = color.red;
  concrete.box(75, 2.7, FONDO, 13.4, 5.4, .12, oscuro, { bottom: .28 });
  for (const x of [68.46, 75, 81.54]) {
    concrete.box(x, 2.65, centro - .47, x === 75 ? .42 : .32, 5.3, largo - .94, color.concreteDark, { bottom: .42 });
  }
  // El techo empieza detrás del estribo de 2,5 m que ocupa el centro del cierre.
  roof.uvOf = p => [p[0], p[2] / 6];
  roof.box(75, 5.36, centro - .45, 13.4, .16, largo - .9, color.concrete);
  roof.uvOf = null;
  for (const [i, x] of [oeste, este].entries()) {
    const lado = x < 75 ? -1 : 1;
    const a = x - RADIO, b = x + RADIO;
    concrete.quad([x - 3, .02, -74], [x + 3, .02, -74], [x + 3, .02, FONDO], [x - 3, .02, FONDO],
      [losa, losa, oscuro, oscuro], { facing: UP });
    // Dintel de acero, carcasa del rollo y letrero orientado a la vía.
    steel.box(x + lado * .475, 4.85, -73.89, 5.45, 1.22, 1.12, rojo, { bottom: .52 });
    steel.box(x, ALTO + .03, -73.63, 4.16, .18, .56, color.steelDark);
    steel.box(x, 5.43, -73.84, 4.3, .1, 1.04, color.steelDark);
    signs.quad([a, 4.36, -73.32], [b, 4.36, -73.32], [b, 5.32, -73.32], [a, 5.32, -73.32],
      color.white, { facing: SUR, uv: avisos[i] });
    for (const s of [-1, 1]) {
      const ancho = s === lado ? 1.25 : .3;
      concrete.box(x + s * (RADIO + ancho / 2), 2.14, -73.9, ancho, 4.28, 1.1, color.concrete, { bottom: .65 });
      steel.box(x + s * (RADIO + .055), 2.13, -73.36, .11, 4.26, .08, color.steelDark);
      for (let j = 0; j < 6; j++) {
        steel.box(x + s * (RADIO + .158), .15 + .26 * j, -73.34, .185, .26, .045, j % 2 ? color.yellow : color.black);
      }
    }
    // Adentro se alcanzan a ver las costillas y las tiras de luz por la noche.
    for (const z of [-75, -81.5, -88, -94.5]) {
      steel.box(x, 4.91, z, 6.44, .33, .19, color.steelDark);
      lamps.box(x, 4.7, z, 2.7, .07, .14, color.white);
      for (const s of [-1, 1]) steel.box(x + s * 2.67, 2.4, z, .16, 4.8, .19, color.steel, { bottom: .54 });
    }
    paint.quad([a, .03, -73.25], [b, .03, -73.25], [b, .03, -72.96], [a, .03, -72.96], color.yellow, { facing: UP });
  }
  return new Cochera(doorFrame, persiana(doorFrame, oeste, color), persiana(doorFrame, este, color));
}
