import * as THREE from 'three';
import { TILE_SIZE } from '../utils/constants.js';
import { prefiereMovimientoReducido } from '../utils/movimientoReducido.js';
import { viaductSurface } from '../world/bogota/ColpatriaViaduct.js';
import { rng } from '../world/bogota/textures.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { huellaRuedas } from './apoyoCarro.js';

const PASO = .18, TRAMOS = 384, VIDA = 13;
const { smoothstep } = THREE.MathUtils;

// La banda del neumático deja dos surcos más claros, con los hombros irregulares.
function caucho() {
  const w = 32, h = 128, datos = new Uint8Array(w * h * 4).fill(255), grano = rng(0x3698);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = Math.abs((i + .5) * 2 / w - 1);
    const borde = 1 - smoothstep(u + grano() * .13, .73, 1);
    const surco = .46 + .54 * smoothstep(Math.abs(u - .35), 0, .105);
    datos[(j * w + i) * 4 + 3] = 255 * borde * surco * (.62 + .38 * grano());
  }
  const mapa = new THREE.DataTexture(datos, w, h);
  mapa.wrapT = THREE.RepeatWrapping;
  mapa.magFilter = THREE.LinearFilter;
  mapa.minFilter = THREE.LinearMipmapLinearFilter;
  mapa.generateMipmaps = mapa.needsUpdate = true;
  return mapa;
}

function crearMalla() {
  const g = new THREE.BufferGeometry(), indices = new Uint16Array(TRAMOS * 12);
  g.boundingSphere = new THREE.Sphere();
  // El índice da dos vueltas. Incluso si la cola pasa por cero se dibuja con un solo drawRange.
  for (let i = 0; i < TRAMOS * 2; i++) {
    const a = (i % TRAMOS) * 4;
    indices.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], i * 6);
  }
  g.setIndex(new THREE.BufferAttribute(indices, 1));
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAMOS * 12), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(TRAMOS * 8), 2).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(TRAMOS * 16).fill(255), 4, true).setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.MeshBasicMaterial({
    map: caucho(), color: '#0c0b0b', transparent: true, vertexColors: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2
  });
  const malla = new THREE.Mesh(g, material);
  malla.name = 'Huellas de frenada';
  malla.renderOrder = -2.5; // Encima de la pintura, debajo del agua y la luz de los faros.
  malla.raycast = () => {};
  return malla;
}

// Bajo el puente la cota de movimiento es la de la calle. Sobre él, el tile
// puede decir pasto o lago: se comprueba el propio triángulo del tablero.
function calzada(barrio, x, z, nivel) {
  const y = barrio.getMovementGroundHeight ? barrio.getMovementGroundHeight(x, z, nivel) : barrio.getGroundHeight?.(x, z);
  if (!Number.isFinite(y) || Math.abs(y - nivel) > .10) return NaN;
  const tipo = barrio.tileTypeAt && (z < 0 || !barrio.getGroundTypeAt)
    ? barrio.tileTypeAt(Math.round(x / TILE_SIZE), Math.round(z / TILE_SIZE))
    : barrio.getGroundTypeAt ? barrio.getGroundTypeAt(x, z) : 'road';
  if (tipo !== 'road' && tipo !== 'busway' && tipo !== 'road_cobbles') {
    const tablero = viaductSurface(x, z);
    if (tablero === null || Math.abs(tablero - y) > .002) return NaN;
  }
  const agua = barrio.getWaterInfo?.(x, z);
  if (agua && (Number.isFinite(agua.surfaceY) ? agua.surfaceY > y : agua.depth > 0)) return NaN;
  return barrio.streetPuddles?.surfaceAt(x, y, z) ? NaN : y;
}

function borde(barrio, punto, x, y, z, nx, nz) {
  const a = calzada(barrio, x - nx, z - nz, y), b = calzada(barrio, x + nx, z + nz, y);
  if (!Number.isFinite(a + b) || Math.abs((a + b) * .5 - y) > .014) return false;
  punto.izq.set(x - nx, a + .007, z - nz);
  punto.der.set(x + nx, b + .007, z + nz);
  return true;
}

const par = () => ({ izq: new THREE.Vector3(), der: new THREE.Vector3() });

/** Una cinta por rueda trasera. Cada tramo queda fijo en coordenadas del mundo. */
export class HuellasFrenada {
  constructor(scene) {
    this.scene = scene;
    this.contacto = new THREE.Vector3();
    this.pistas = [0, 1].map(() => ({ anterior: new THREE.Vector3(), desde: par(), hasta: par() }));
    this.reset();
  }

  reset() {
    this.car = this.barrio = this.ruedas = this.fisica = null;
    this.tiempo = this.primero = this.cantidad = 0;
    if (this.malla) {
      this.malla.visible = false;
      this.malla.geometry.setDrawRange(0, 0);
      this.malla.geometry.boundingSphere.makeEmpty();
    }
  }

  _crear() {
    this.malla = withVisualRandom(crearMalla);
    this.nacio = new Float32Array(TRAMOS);
    this.intensidad = new Uint8Array(TRAMOS * 2);
    this.scene.add(this.malla);
  }

  _alfa(i, peso) {
    const a = this.malla.geometry.attributes.color.array, k = i * 16;
    a[k + 3] = a[k + 7] = this.intensidad[i * 2] * peso;
    a[k + 11] = a[k + 15] = this.intensidad[i * 2 + 1] * peso;
  }

  _envejecer(dt) {
    this.tiempo += dt;
    while (this.cantidad && this.tiempo - this.nacio[this.primero] >= VIDA) {
      this.primero = (this.primero + 1) % TRAMOS;
      this.cantidad--;
    }
    const g = this.malla.geometry;
    this.malla.visible = this.cantidad > 0;
    g.setDrawRange(this.primero * 6, this.cantidad * 6);
    if (!this.cantidad) {
      g.boundingSphere.makeEmpty();
      this.tiempo = 0;
      return;
    }
    // Se recorren únicamente los tramos que ya se están desvaneciendo.
    for (let j = 0; j < this.cantidad; j++) {
      const i = (this.primero + j) % TRAMOS, edad = this.tiempo - this.nacio[i];
      if (edad <= VIDA - 5) break;
      this._alfa(i, 1 - smoothstep(edad, VIDA - 5, VIDA));
      if (!j) g.attributes.color.needsUpdate = true;
    }
  }

  _marcar(r, fuerza) {
    if (!this.malla) this._crear();
    const i = (this.primero + this.cantidad) % TRAMOS;
    if (this.cantidad === TRAMOS) this.primero = (this.primero + 1) % TRAMOS;
    else this.cantidad++;
    const g = this.malla.geometry, { position, uv } = g.attributes, k = i * 4;
    for (let j = 0; j < 4; j++) {
      const borde = j < 2 ? r.desde : r.hasta, p = j % 2 ? borde.der : borde.izq;
      position.setXYZ(k + j, p.x, p.y, p.z);
      uv.setXY(k + j, j % 2, r.v + (j < 2 ? 0 : PASO));
      g.boundingSphere.expandByPoint(p);
    }
    // La última punta se deja difusa hasta que llegue el siguiente apoyo.
    if (r.unida) {
      this.intensidad[r.ultimo * 2 + 1] = r.tinta;
      this._alfa(r.ultimo, 1);
    }
    this.nacio[i] = this.tiempo;
    this.intensidad[i * 2] = r.unida ? r.tinta : 0;
    this.intensidad[i * 2 + 1] = fuerza * 42;
    this._alfa(i, 1);
    r.ultimo = i;
    r.tinta = fuerza * 188;
    r.v = (r.v + PASO) % 1;
    const anterior = r.desde;
    r.desde = r.hasta;
    r.hasta = anterior;
  }

  _trazar(r, p, maximo, fuerza, dt) {
    if (!p || !Number.isFinite(p.x + p.y + p.z)) { r.apoyo = false; return false; }
    const y = calzada(this.barrio, p.x, p.z, p.y);
    if (!Number.isFinite(y)) { r.apoyo = false; return false; }
    const dx = p.x - r.x, dz = p.z - r.z, d = Math.hypot(dx, dz);
    const avance = Math.abs(p.x - r.anterior.x) + Math.abs(p.z - r.anterior.z);
    r.anterior.copy(p);
    if (!r.apoyo || d > maximo || Math.abs(y - r.y) > d * .42 + .03) {
      r.x = p.x; r.y = y; r.z = p.z;
      r.apoyo = true; r.unida = false; r.quieta = 1;
      return false;
    }
    // El sonido sigue el contacto, no la distancia entre vértices. A 144 Hz
    // puede haber cuadros sin un paso nuevo del chasis de 60 Hz.
    r.quieta = avance > .0001 ? 0 : r.quieta + dt;
    if (d < PASO - 1e-8) {
      if (r.quieta < 1 / 45) return true;
      r.unida = false;
      return false;
    }
    const nx = -dz / d * r.ancho, nz = dx / d * r.ancho;
    if (r.unida && nx * r.nx + nz * r.nz < .5 * r.ancho ** 2) r.unida = false;
    r.nx = nx; r.nz = nz;
    const sx = dx * PASO / d, sz = dz * PASO / d, sy = (y - r.y) * PASO / d;
    const pasos = Math.floor((d + 1e-8) / PASO);
    const nivel = r.y;
    for (let j = 1; j <= pasos; j++) {
      const x = r.x + sx, z = r.z + sz, altura = calzada(this.barrio, x, z, nivel + sy * j);
      const centro = calzada(this.barrio, x - sx * .5, z - sz * .5, nivel + sy * (j - .5));
      const valida = Math.abs((r.y + altura) * .5 - centro) < .012 &&
        (r.unida || borde(this.barrio, r.desde, r.x, r.y, r.z, nx, nz)) &&
        borde(this.barrio, r.hasta, x, altura, z, nx, nz);
      if (valida) this._marcar(r, fuerza);
      r.x = x; r.y = altura; r.z = z; r.unida = valida;
    }
    if (!Number.isFinite(r.y)) r.apoyo = false;
    return r.unida;
  }

  /** Devuelve el deslizamiento actual para el sonido, independiente de las marcas antiguas. */
  update(dt, sistema) {
    if (!(dt > 0) || !Number.isFinite(dt) || this.liberada) return 0;
    const barrio = sistema?.game?.world?.active, car = sistema?.car;
    if (barrio !== this.barrio) { this.reset(); this.barrio = barrio; }
    if (this.cantidad) this._envejecer(dt);
    const lateral = Math.abs(sistema?.velocidadLateral ?? 0), rapidez = Math.hypot(sistema?.speed ?? 0, lateral);
    if (!car || !barrio || sistema.transition || !(rapidez > 3) || dt > .15) {
      this.car = this.ruedas = this.fisica = null;
      return 0;
    }
    const mano = sistema.game.input?.isDown?.('Space');
    const fuerza = Math.max(mano ? smoothstep(rapidez, 3.8, 12) : 0,
      smoothstep(lateral, 1.8, 5.5) * smoothstep(rapidez, 3, 7));
    const fisica = sistema.chasis?.vehiculo;
    if (car !== this.car || fisica !== this.fisica) {
      this.car = car; this.fisica = fisica;
      this.ruedas = sistema._ruedasApoyo ?? huellaRuedas(car);
      for (let i = 0; i < 2; i++) {
        const r = this.pistas[i], perfil = this.ruedas[i + 2].perfil;
        r.apoyo = r.rodando = false; r.v = i * .41; r.ancho = perfil?.length ? .075 : .10;
        if (perfil) for (const aro of perfil) r.ancho = Math.max(r.ancho, Math.abs(aro.z));
      }
    }
    const c = Math.cos(car.group.rotation.y), s = Math.sin(car.group.rotation.y);
    const maximo = Math.min(12 * PASO, PASO + .27 + rapidez * dt * 1.5);
    const opacidad = fuerza && Math.sqrt(fuerza) * (prefiereMovimientoReducido() ? .6 : 1);
    const antes = (this.primero + this.cantidad) % TRAMOS;
    let activa = false;
    for (let i = 2; i <= 3; i++) {
      const rueda = this.ruedas[i], r = this.pistas[i - 2];
      let p = this.contacto;
      if (fisica) p = fisica.wheelIsInContact(i) && fisica.wheelContactPoint(i, p);
      else {
        p.set(rueda.x, 0, rueda.z);
        if (car.vehicle?.group?.quaternion) p.applyQuaternion(car.vehicle.group.quaternion);
        p.set(car.position.x + p.x * c + p.z * s, rueda.cota ?? car.position.y + p.y,
          car.position.z - p.x * s + p.z * c);
      }
      // Guardar el origen sin sondear el suelo durante la marcha normal. A 30 Hz
      // perder el primer cuadro recortaría medio metro de una frenada a 54 km/h.
      if (!fuerza) {
        r.apoyo = false;
        r.rodando = !!p;
        if (p) r.anterior.copy(p);
        continue;
      }
      if (r.rodando) {
        this._trazar(r, r.anterior, maximo, 0, dt);
        r.rodando = false;
      }
      const mojado = p && !(barrio.rainCover?.heightAt(p.x, p.z) > p.y + .4) ? sistema.game.weather?.wetness ?? 0 : 0;
      if (this._trazar(r, p, maximo, opacidad * (1 - .55 * mojado), dt)) activa = true;
    }
    if ((this.primero + this.cantidad) % TRAMOS !== antes) {
      const g = this.malla.geometry;
      this.malla.visible = true;
      g.setDrawRange(this.primero * 6, this.cantidad * 6);
      g.attributes.position.needsUpdate = g.attributes.uv.needsUpdate = g.attributes.color.needsUpdate = true;
    }
    return activa ? fuerza : 0;
  }

  dispose() {
    if (this.liberada) return;
    this.liberada = true;
    this.reset();
    if (!this.malla) return;
    this.malla.removeFromParent();
    this.malla.geometry.dispose();
    this.malla.material.map.dispose();
    this.malla.material.dispose();
  }
}
