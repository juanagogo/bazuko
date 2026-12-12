import { Vector3 } from 'three';
import { smoothstep } from '../../character/jumpMotion.js';
import { CHARACTER_SCALE } from '../../utils/constants.js';
import { withVisualRandom } from '../../world/bogota/VisualRandom.js';
import { Maqueta, PALETA as P } from './maqueta.js';

const COLUMNAS = 10, FILAS = 14, PASO = COLUMNAS + 1;
const telas = new WeakMap();

/** Guarda qué tramo de la pieza unida corresponde al paño. No es parte del techo de lluvia. */
export class MaquetaConCortina extends Maqueta {
  amarre(...tramo) {
    // Los UUID del soporte añadido no desplazan el azar de la partida.
    return withVisualRandom(() => this.palo(...tramo));
  }

  cortina(x0, x1, z, arriba, abajo, jamba = 0) {
    const inicio = this.partes.reduce((n, g) => n + g.attributes.position.count, 0);
    this.pano = { inicio, x0, x1, z, jamba, abre: 0, vuelo: 0, velocidad: 0, sentido: 0 };
    return this.tela(COLUMNAS, FILAS, (u, v) => {
      // Ancha arriba, apretada en el nudo y otra vez suelta abajo.
      const ancho = 1 - .62 * Math.sin(Math.PI * Math.min(1, v / .62) / 2) + .3 * Math.max(0, v - .62) / .38;
      const top = arriba(x0 + (x1 - x0) * u) - .06 * Math.sin(Math.PI * u);
      const ruedo = v > .93 ? .03 * Math.sin(u * 23) : 0;
      return [x0 + (x1 - x0) * u * ancho, top - (top - abajo) * v + ruedo, z + Math.sin(u * Math.PI * 5 + v * 2) * .04 * (.3 + v)];
    }, (u, v) => (v > .1 && v < .2) || (v > .8 && v < .88) ? P.raya : P.cobija,
    { tono: .12, sombra: (u, v) => (1 - .45 * Math.max(0, v - .7) / .3) * (.86 + .14 * Math.cos(u * Math.PI * 10 + v * 4)) });
  }

  geometria() {
    const g = super.geometria();
    // Incluye el vuelo del ruedo hacia fuera en los límites de descarte.
    g.boundingBox.max.z = Math.max(g.boundingBox.max.z, this.pano.z + .46);
    telas.set(g, this.pano);
    return g;
  }
}

// Maqueta.tela alterna la diagonal de cada cuadro. Volver a sus 165 puntos
// para que los triángulos coincidan incluso en los pliegues más cerrados.
const puntos = Array.from({ length: PASO * (FILAS + 1) }, () => new Vector3());
const normales = puntos.map(() => new Vector3()), du = new Vector3();
const indices = new Uint8Array(COLUMNAS * FILAS * 6), origen = new Uint16Array(puntos.length);
for (let j = 0; j < FILAS; j++) for (let i = 0; i < COLUMNAS; i++) {
  const a = i + j * PASO, b = a + PASO;
  indices.set((i + j) % 2 ? [a, b, b + 1, a, b + 1, a + 1] : [a, b, a + 1, a + 1, b, b + 1], (i + j * COLUMNAS) * 6);
}
for (let n = 0; n < indices.length; n++) origen[indices[n]] = n * 3;

function deformar(p) {
  const desnivel = p.posicion[origen[COLUMNAS] + 1] - p.posicion[origen[0] + 1];
  for (let j = 0; j <= FILAS; j++) {
    // El borde superior corre por el travesaño. El extremo libre sigue
    // al cuerpo con más inercia y gana altura al salir de la vertical.
    const v = j / FILAS, vuelo = p.vuelo + .075 * (1 - v) * p.velocidad;
    // El cartón del escaneo sobresale a media altura. Allí la cobija
    // se recoge alrededor del canto en vez de meterse dentro de la pared.
    const curva = Math.sin(Math.PI * v);
    const apoyo = p.jamba * curva * Math.max(p.abre, -vuelo);
    const ancho = 1 - p.abre * (.77 + .09 * curva - .04 * v * v - p.jamba * .65 * (1 - curva));
    const caida = desnivel * (1 - ancho) * (1 - v);
    const pliegue = 1 + 1.45 * p.abre / (1 + 2 * v);
    for (let i = 0; i <= COLUMNAS; i++) {
      const n = i + j * PASO, u = i / COLUMNAS;
      const punto = puntos[n].fromArray(p.posicion, origen[n]);
      const balanceo = vuelo * (.025 + .215 * u);
      punto.x = p.x0 + apoyo + (punto.x - p.x0) * ancho;
      punto.y += v * (.065 * p.abre * u + .42 * balanceo * balanceo) - caida * u;
      punto.z = p.z + (punto.z - p.z) * pliegue + v * balanceo;
    }
  }
  for (let j = 0; j <= FILAS; j++) for (let i = 0; i <= COLUMNAS; i++) {
    const n = i + j * PASO;
    du.subVectors(puntos[i < COLUMNAS ? n + 1 : n], puntos[i ? n - 1 : n]);
    normales[n].subVectors(puntos[j < FILAS ? n + PASO : n], puntos[j ? n - PASO : n]).cross(du).normalize();
  }
}

function subir(atributo, inicio) {
  // Un único tramo pendiente, también si la malla queda fuera de cámara.
  if (!atributo.updateRanges.length) atributo.addUpdateRange(inicio, indices.length * 3);
  atributo.needsUpdate = true;
}

// Copia directa al Float32Array del lote. Vector3.toArray recibe también
// arreglos de otros tipos en la escena y es costoso en este bucle.
function escribir(datos, i, v) {
  datos[i] = v.x;
  datos[i + 1] = v.y;
  datos[i + 2] = v.z;
}

function plegar(g, p) {
  const { position, normal } = g.attributes;
  const inicio = p.inicio * 3, fin = inicio + indices.length * 3;
  p.posicion ??= position.array.slice(inicio, fin);
  p.normal ??= normal.array.slice(inicio, fin);
  if (p.abre || p.vuelo) {
    deformar(p);
    for (let i = 0, k = inicio; i < indices.length; i++, k += 3) {
      escribir(position.array, k, puntos[indices[i]]);
      escribir(normal.array, k, normales[indices[i]]);
    }
  } else {
    position.array.set(p.posicion, inicio);
    normal.array.set(p.normal, inicio);
  }
  subir(position, inicio);
  subir(normal, inicio);
}

// La cabeza se adelanta a los pies al agacharse. Comprobar el segmento en
// metros del grupo permite también cruzar de lado o retroceder por la puerta.
function contacto(casa, jugador, p) {
  if (!jugador?.position || jugador.atWheel || jugador.ridingBike || jugador.isSwimming) return 0;
  const dx = jugador.position.x - casa.position.x, dz = jugador.position.z - casa.position.z;
  if (dx * dx + dz * dz > 9 || Math.abs(jugador.position.y - casa.position.y) > 1.1) return 0;
  const giro = casa.group.rotation.y, c = Math.cos(giro), s = Math.sin(giro);
  const escala = casa.model?.visible ? 1 : CHARACTER_SCALE;
  const x = c * dx - s * dz, z = s * dx + c * dz - p.z * escala;
  const yaw = (jugador.root?.rotation.y ?? giro) - giro;
  const agache = 1 - smoothstep(1.44, 1.92, jugador.movement?.espacioLibre ?? Infinity);
  const largo = agache * (jugador.modelKind === 'realista' ? .34 : .55);
  const fx = .5 * largo * Math.sin(yaw), fz = .5 * largo * Math.cos(yaw);
  let fuerza = 0;
  for (let i = 0; i <= 2; i++) {
    const xx = x + i * fx, zz = z + i * fz;
    const lado = smoothstep(p.x0 * escala, p.x0 * escala + .21, xx) *
      (1 - smoothstep(p.x1 * escala - .22, p.x1 * escala + .21, xx));
    fuerza = Math.max(fuerza, lado * (1 - smoothstep(.17, .48, Math.abs(zz))));
  }
  if (fuerza && !p.sentido) p.sentido = Math.abs(z) < .02 ? (Math.cos(yaw) < 0 ? -1 : 1) : -Math.sign(z);
  return fuerza;
}

function paso(casa, marco, dt, jugador, reducido) {
  const g = marco.children[0]?.geometry, p = telas.get(g);
  if (!p) return;
  const fuerza = marco.visible ? contacto(casa, jugador, p) : 0;
  const meta = reducido ? 0 : p.sentido * fuerza;
  if (p.abre === fuerza && p.vuelo === meta && !p.velocidad) return;
  const anterior = p.abre, vuelo = p.vuelo;
  // El cuerpo abre paso inmediatamente. Al soltar, el frunce tarda un poco
  // en deshacerse y el ruedo oscila como un péndulo amortiguado.
  if (reducido || !marco.visible) {
    p.abre = fuerza;
    p.vuelo = p.velocidad = 0;
  } else {
    p.abre = Math.max(fuerza, fuerza + (anterior - fuerza) * Math.exp(-8 * dt));
    const d = vuelo - meta;
    const k = Math.exp(-4 * dt), c = Math.cos(8 * dt), s = Math.sin(8 * dt) / 8;
    p.vuelo = meta + k * (d * c + (p.velocidad + 4 * d) * s);
    p.velocidad = k * (p.velocidad * c - (80 * d + 4 * p.velocidad) * s);
    if (Math.abs(p.vuelo - meta) < .001 && Math.abs(p.velocidad) < .008) {
      p.vuelo = meta;
      p.velocidad = 0;
    }
    if (Math.abs(p.abre - fuerza) < .0005) p.abre = fuerza;
  }
  if (!fuerza) p.sentido = 0;
  if (p.abre !== anterior || p.vuelo !== vuelo) plegar(g, p);
}

/** Solo el paño visible cede. Al cambiar de etapa, el que sale de
 * pantalla recupera su forma para la vista previa o una partida nueva. */
export function actualizarCortina(casa, dt, jugador, reducido = false) {
  if (!(dt > 0)) return;
  paso(casa, casa.pieces.paredes, dt, jugador, reducido);
  if (casa.encima.children.length) paso(casa, casa.encima, dt, jugador, reducido);
}
