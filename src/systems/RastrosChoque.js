import * as THREE from 'three';
import { texturaHumo } from '../character/smoking.js';
import { prefiereMovimientoReducido } from '../utils/movimientoReducido.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';

const PIEZAS = 56, NUBES = 8;
const tono = new THREE.Color(), punto = new THREE.Vector3();
const colores = [0x222728, 0x94a6ac, 0x474847, 0xd5e2e5, 0x29282a, 0x706e6a, 0x393d3e];
const GRAVEDAD = 9.81;

// El suelo se mide en la misma capa de la vía. Consumir el tiempo restante
// del rebote evita que a pocos cuadros se alargue el vuelo o el arrastre.
function avanzar(p, dt, barrio) {
  const altura = barrio?.getMovementGroundHeight?.(p.x + p.vx * dt, p.z + p.vz * dt, p.suelo);
  if (Number.isFinite(altura)) p.suelo = altura + .008;
  while (dt > 0) {
    const h = Math.max(0, p.y - p.suelo);
    const cae = h + (p.vy - .5 * GRAVEDAD * dt) * dt <= 0;
    const t = cae ? Math.max(0, (p.vy + Math.sqrt(p.vy * p.vy + 2 * GRAVEDAD * h)) / GRAVEDAD) : dt;
    p.x += p.vx * t;
    p.z += p.vz * t;
    p.giro += p.omega * t;
    p.vuelco += p.rodar * t;
    p.y = p.suelo + h + (p.vy - .5 * GRAVEDAD * t) * t;
    p.vy -= GRAVEDAD * t;
    if (!cae) return;
    p.y = p.suelo;
    p.vy *= -p.rebote;
    p.vx *= .54;
    p.vz *= .54;
    p.omega *= -.53;
    p.rodar *= .68;
    if (p.vy < .37) {
      p.quieto = true;
      p.vuelco = 0;
      return;
    }
    dt -= t;
  }
}

/** Una sola reserva para los accidentes del jugador. Los trozos salen del punto
 * de contacto, rebotan en el piso y se quedan en la calle aunque se vaya el carro. */
export class RastrosChoque {
  constructor(scene) {
    this.scene = scene;
    this.piezas = [];
    this.nubes = [];
    this.cursor = 0;
    this.siguiente = 0;
  }

  _crear() {
    const geo = new THREE.BufferGeometry();
    for (const nombre of ['position', 'color']) {
      geo.setAttribute(nombre, new THREE.BufferAttribute(new Float32Array(PIEZAS * 9), 3).setUsage(THREE.DynamicDrawUsage));
    }
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: true });
    const restos = this.restos = new THREE.Mesh(geo, mat);
    restos.name = 'Fragmentos del choque';
    restos.raycast = () => {};
    restos.frustumCulled = restos.visible = false;
    this.scene.add(restos);
    for (let i = 0; i < PIEZAS; i++) this.piezas.push({ vida: 0 });
    for (let i = 0; i < NUBES; i++) {
      const nube = new THREE.Sprite(new THREE.SpriteMaterial({
        map: texturaHumo(), transparent: true, depthWrite: false, color: 0xf0f5f7
      }));
      nube.visible = false;
      nube.raycast = () => {};
      this.scene.add(nube);
      this.nubes.push(nube);
    }
  }

  emitir(car, { x, y, z, nx, nz, u, v, a, ancho = 0, otro }, fuerza) {
    if (fuerza < .32 || prefiereMovimientoReducido()) return;
    if (!this.restos) withVisualRandom(() => this._crear());
    const cantidad = Math.ceil(fuerza * fuerza * 34);
    const color = this.restos.geometry.attributes.color;
    const pintura = car?.vehicle?.bodyVisual?.material?.color;
    const luces = (a > .55 ? car : otro)?.vehicle?.beam?.material?.userData?.lucesActivas;
    const stop = luces && (luces.z === 0 || luces.w === 0);
    for (let i = 0; i < cantidad; i++) {
      const indice = this.cursor++ % PIEZAS, p = this.piezas[indice];
      // Secuencia de baja discrepancia, sin tocar el azar del barrio.
      const n = this.cursor, t = n * 2.39996, k = n * .41421 % 1, w = n * .75488 % 1;
      // Abanico a lo largo del parachoques. Contra una pared solo salen
      // por la cara libre. Entre dos chapas se desprenden de los dos lados.
      const q = n * .56984 % 1, l = n * .32849 % 1;
      const lateral = (w - .5) * Math.min(1.6, ancho + .17);
      const cara = otro && i % 2 ? -1 : 1;
      const fondo = cara * (.012 + .17 * q * fuerza);
      p.x = x + nx * fondo - nz * lateral; p.z = z + nz * fondo + nx * lateral;
      p.y = y + .34 + k * .43; p.suelo = y + .008;
      const salida = cara * (.32 + 2.65 * l) * fuerza;
      const lado = (Math.cos(t) * 3.9 + (w - .5) * 4.3) * fuerza;
      p.vx = nx * salida - nz * lado; p.vz = nz * salida + nx * lado;
      p.vy = (q * 4.3 - 1.45) * fuerza;
      p.quieto = false; p.giro = t; p.base = (.018 + .047 * l) * fuerza;
      p.omega = Math.sin(t) * 31; p.vuelco = k * Math.PI;
      p.rodar = (11 + w * 19) * cara; p.rebote = .19 + .21 * w;
      p.espera = i % 4 === 0 ? 0 : .063 * l;
      p.vida = 2.8 + k * 1.7;
      if (stop && n % 6 === 0) tono.setHex(0xa1251d);
      else if (pintura && n % 5 === 0) tono.copy(pintura).multiplyScalar(.68);
      else tono.setHex(colores[n % colores.length]);
      color.setXYZ(indice * 3, tono.r, tono.g, tono.b);
      tono.multiplyScalar(.54);
      color.setXYZ(indice * 3 + 1, tono.r, tono.g, tono.b);
      color.setXYZ(indice * 3 + 2, tono.r, tono.g, tono.b);
    }
    color.needsUpdate = true;
    this.restos.visible = true;
    if (a < -.55 && fuerza > .67) {
      this.vapor = { car, u: u * .72, v: v * .76, vida: 2 + fuerza * 4, espera: 0 };
    }
  }

  _piezas(dt, suelo) {
    const posiciones = this.restos.geometry.attributes.position;
    let visibles = 0;
    for (let i = 0; i < PIEZAS; i++) {
      const p = this.piezas[i];
      if (p.vida <= 0) continue;
      const libre = Math.max(0, dt - p.espera);
      p.espera = Math.max(0, p.espera - dt);
      p.vida = Math.max(0, p.vida - libre);
      if (p.vida) visibles++;
      if (!p.quieto && libre > 0) avanzar(p, libre, suelo);
      const r = p.espera > 0 ? 0 : p.base * Math.min(1, p.vida * 2);
      const c = r * Math.cos(p.giro), s = r * Math.sin(p.giro), lado = .63 * Math.cos(p.vuelco);
      const punta = Math.max(p.suelo, p.y + .63 * r * Math.sin(p.vuelco));
      posiciones.setXYZ(i * 3, p.x - c, p.y, p.z - s);
      posiciones.setXYZ(i * 3 + 1, p.x + c, p.y, p.z + s);
      posiciones.setXYZ(i * 3 + 2, p.x - lado * s, punta, p.z + lado * c);
    }
    posiciones.needsUpdate = true;
    this.restos.visible = visibles > 0;
  }

  update(dt, barrio, viento) {
    if (!this.restos || !(dt > 0)) return;
    if (this.restos.visible) this._piezas(dt, barrio);
    const origen = this.vapor;
    if (origen && (origen.car._disposed || (origen.vida -= dt) <= 0)) this.vapor = null;
    // Conservar la fracción del intervalo de emisión al cambiar de FPS.
    if (this.vapor) origen.espera -= dt;
    while (this.vapor && origen.espera <= 1e-8) {
      const humo = this.nubes[this.siguiente++ % NUBES];
      const datos = humo.userData, fase = this.siguiente * 2.39996;
      datos.edad = -dt - origen.espera;
      origen.espera += .16;
      const { car, u, v } = origen;
      punto.set(u + .11 * Math.sin(fase), car.vehicle.wheelRadius * 2 + .42, v + .18 * Math.cos(fase));
      car.vehicle.bodyVisual.localToWorld(punto);
      humo.position.copy(punto);
      datos.densidad = Math.min(1, origen.vida) * (.83 + .17 * Math.sin(fase));
      datos.x = .31 * Math.cos(fase);
      datos.z = .31 * Math.sin(fase);
      datos.ascenso = 1.58 + .29 * Math.sin(fase * 3);
      humo.material.rotation = fase;
      humo.visible = true;
    }
    for (const humo of this.nubes) {
      if (!humo.visible) continue;
      const datos = humo.userData;
      const libre = dt + Math.min(datos.edad, 0);
      const t = datos.edad = Math.max(0, datos.edad + dt);
      if (t >= 1.25) { humo.visible = false; continue; }
      const arrastre = 2.3 * (t - libre / 2);
      humo.position.x += libre * (datos.x + arrastre * (viento?.x ?? 0));
      humo.position.z += libre * (datos.z + arrastre * (viento?.y ?? 0));
      humo.position.y += libre * datos.ascenso;
      humo.scale.set(.49 + t * 1.48, .39 + t * 1.65, 1);
      humo.material.opacity = .82 * datos.densidad * (1 - (t / 1.25) ** 2) * Math.min(1, t * 9);
    }
  }

  reset() {
    this.vapor = null;
    if (this.restos) {
      this.restos.visible = false;
      this.restos.geometry.attributes.position.array.fill(0);
    }
    for (const p of this.piezas) p.vida = 0;
    for (const humo of this.nubes) humo.visible = false;
  }

  dispose() {
    this.reset();
    if (!this.restos) return;
    this.restos.removeFromParent();
    this.restos.geometry.dispose();
    this.restos.material.dispose();
    for (const humo of this.nubes) { humo.removeFromParent(); humo.material.dispose(); }
    this.nubes.length = this.piezas.length = 0;
    this.restos = null;
  }
}
