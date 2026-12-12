import { Matrix4, Plane, Vector3 } from 'three';
import { withVisualRandom } from './VisualRandom.js';

const pie = new Vector3(), punta = new Vector3(), plano = new Plane();
const radio = Math.hypot(.0035, .0035); // Media diagonal de la varilla de 7 mm.

// La apertura de una puerta cambia los índices de la carrocería. Al recortarla
// debe partir de la antena erguida, aunque en pantalla ya esté doblada.
const molduras = new WeakMap();
export const molduraSinPlegar = geometria => molduras.get(geometria) ?? geometria;

// Recorta el segmento pie–punta por las cinco caras de un triángulo de losa extruido.
// Su radio cuenta también al rozar el canto, aunque la punta quede por fuera.
function tocaLosa({ p, q, r, thickness }, margen) {
  if (Math.max(pie.y, punta.y) + margen < Math.min(p.y, q.y, r.y) - thickness ||
      Math.min(pie.y, punta.y) - margen > Math.max(p.y, q.y, r.y)) return false;
  let entrada = 0, salida = 1;
  function recortar(a, b) {
    if (a < 0 && b < 0) return false;
    if (a < 0) entrada = Math.max(entrada, a / (a - b));
    if (b < 0) salida = Math.min(salida, a / (a - b));
    return entrada <= salida;
  }
  plano.setFromCoplanarPoints(p, q, r);
  const sentido = Math.sign(-plano.normal.y), espesor = thickness * Math.abs(plano.normal.y);
  const d0 = sentido * plano.distanceToPoint(pie), d1 = sentido * plano.distanceToPoint(punta);
  if (!recortar(d0 + margen, d1 + margen) || !recortar(espesor - d0 + margen, espesor - d1 + margen)) return false;
  let previo = r;
  for (const borde of [p, q, r]) {
    const nx = (previo.z - borde.z) * sentido, nz = (borde.x - previo.x) * sentido;
    const ancho = margen * Math.hypot(nx, nz);
    if (!recortar(nx * (pie.x - previo.x) + nz * (pie.z - previo.z) + ancho,
      nx * (punta.x - previo.x) + nz * (punta.z - previo.z) + ancho)) return false;
    previo = borde;
  }
  return true;
}

function giroBajoLosa(malla, { x, y, z, alto, retroceso }, distrito) {
  const matriz = malla.matrixWorld, escala = matriz.getMaxScaleOnAxis(), margen = radio * escala;
  pie.set(x, y, z).applyMatrix4(matriz);
  const alcance = Math.hypot(alto, retroceso) * escala + margen;
  const losas = distrito.getFallDeckTriangles(pie.x - alcance, pie.z - alcance, pie.x + alcance, pie.z + alcance);
  function toca(giro) {
    const c = Math.cos(giro), s = Math.sin(giro);
    punta.set(x - retroceso * c - alto * s, y + alto * c - retroceso * s, z).applyMatrix4(matriz);
    for (const losa of losas) if (tocaLosa(losa, margen)) return true;
    return false;
  }
  if (!losas.size || !toca(0)) return 0;
  let contacto = 0, libre = Math.PI / 2;
  for (let i = 0; i < 10; i++) {
    const medio = (contacto + libre) / 2;
    if (toca(medio)) contacto = medio; else libre = medio;
  }
  return libre;
}

function soltarAntena(plegada) {
  if (plegada) {
    // Al bajarse, las ruedas pueden haberse reunido ya en otra moldura compartida.
    if (plegada.malla.geometry === plegada.propia) plegada.malla.geometry = plegada.original;
    plegada.propia.dispose();
  }
  return null;
}

// Reutilizar la misma copia de la antena al girar el volante o vibrar la chapa debajo de la losa.
// El cambio de estacionado a conducido o una marca de pintura sí invalidan la copia.
function actualizarMoldura(plegada) {
  const { original, propia, malla } = plegada;
  if (malla.geometry !== original && malla.geometry !== propia) return false;
  if (plegada.pintura !== original.attributes.color.version) return false;
  malla.geometry = propia;
  if (plegada.version === original.attributes.position.version) return true;
  plegada.version = original.attributes.position.version;
  const { inicio, fin } = original.userData.antena;
  for (const nombre of ['position', 'normal']) {
    const src = original.attributes[nombre], dst = propia.attributes[nombre];
    if (nombre === 'normal') {
      if (src.version === plegada.normales) continue;
      plegada.normales = src.version;
    }
    const { start, count } = src.updateRanges[0] ?? { start: 0, count: src.array.length };
    if (start < fin * 3 && start + count > inicio * 3) {
      dst.array.set(src.array);
      plegada.distrito = plegada.giro = null;
    } else dst.array.set(src.array.subarray(start, start + count), start);
    dst.clearUpdateRanges();
    dst.addUpdateRange(start, count);
    dst.needsUpdate = true;
  }
  return true;
}

function ajustarAntena(malla, distrito, plegada) {
  if (plegada && !actualizarMoldura(plegada)) plegada = soltarAntena(plegada);
  const original = plegada?.original ?? malla.geometry, antena = original.userData.antena;
  if (!antena || !distrito?.getFallDeckTriangles) return soltarAntena(plegada);
  malla.updateWorldMatrix(true, false);
  if (plegada?.distrito === distrito && plegada.pose.equals(malla.matrixWorld)) return plegada;
  const giro = giroBajoLosa(malla, antena, distrito);
  if (!giro) return soltarAntena(plegada);
  if (!plegada) {
    const propia = withVisualRandom(() => original.clone());
    molduras.set(propia, original);
    plegada = { malla, original, propia, pose: new Matrix4(),
      version: original.attributes.position.version, normales: original.attributes.normal.version,
      pintura: original.attributes.color.version };
    malla.geometry = propia;
  }
  plegada.pose.copy(malla.matrixWorld);
  plegada.distrito = distrito;
  if (plegada.giro === giro) return plegada;
  const { inicio, fin, x, y } = antena, c = Math.cos(giro), s = Math.sin(giro);
  for (const nombre of ['position', 'normal']) {
    const src = original.attributes[nombre], dst = plegada.propia.attributes[nombre];
    const ox = nombre === 'position' ? x : 0, oy = nombre === 'position' ? y : 0;
    for (let i = inicio; i < fin; i++) {
      const dx = src.getX(i) - ox, dy = src.getY(i) - oy;
      dst.setXY(i, ox + dx * c - dy * s, oy + dx * s + dy * c);
    }
    if (dst.updateRanges.at(-1)?.start !== inicio * 3) dst.addUpdateRange(inicio * 3, (fin - inicio) * 3);
    dst.needsUpdate = true;
  }
  plegada.giro = giro;
  return plegada;
}

/** Sigue al carro del jugador y a los que dejó tocando el concreto hasta que salgan o vuelvan a su puesto. */
export class AntenasJugador {
  carros = new Map();

  actualizar(activo, distrito) {
    if (activo?.vehicle?.trimMesh?.geometry.userData.antena && !this.carros.has(activo)) this.carros.set(activo, null);
    for (const [carro, anterior] of this.carros) {
      if (!carro.group.parent) {
        soltarAntena(anterior);
        this.carros.delete(carro);
        continue;
      }
      const actual = ajustarAntena(carro.vehicle.trimMesh, distrito, anterior);
      if (actual || carro === activo) this.carros.set(carro, actual);
      else this.carros.delete(carro);
    }
  }

  liberar() {
    for (const plegada of this.carros.values()) soltarAntena(plegada);
    this.carros.clear();
  }
}
