import * as THREE from 'three';
import { texturaHumo } from '../character/smoking.js';
import { prefiereMovimientoReducido } from '../utils/movimientoReducido.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';

const PIEZAS = 56, NUBES = 8;
const tono = new THREE.Color(), punto = new THREE.Vector3();
const colores = [0x303437, 0xacb9ba, 0x4e5152, 0xe9efec, 0x202123, 0xffab4b];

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

  emitir(car, { x, y, z, nx, nz, u, v, a, ancho }, fuerza) {
    if (fuerza < .32 || prefiereMovimientoReducido()) return;
    if (!this.restos) withVisualRandom(() => this._crear());
    const cantidad = Math.ceil(fuerza * fuerza * 34);
    const color = this.restos.geometry.attributes.color;
    for (let i = 0; i < cantidad; i++) {
      const indice = this.cursor++ % PIEZAS, p = this.piezas[indice];
      // Secuencia de baja discrepancia, sin tocar el azar del barrio.
      const n = this.cursor, t = n * 2.39996, k = n * .41421 % 1, w = n * .75488 % 1;
      const lateral = (w - .5) * Math.min(1.6, ancho + .24);
      p.x = x + nx * .12 - nz * lateral; p.z = z + nz * .12 + nx * lateral;
      p.y = y + .39 + k * .41; p.suelo = y + .018;
      const salida = (.6 + k * 2.6) * fuerza, lado = Math.cos(t) * fuerza * 5.8;
      p.vx = nx * salida - nz * lado; p.vz = nz * salida + nx * lado;
      p.vy = (w * 4 + .2) * fuerza;
      p.quieto = false; p.giro = t; p.base = (.022 + .067 * k) * fuerza;
      p.vida = 2.8 + k * 1.7;
      tono.setHex(colores[n % colores.length]);
      for (let j = 0; j < 3; j++) color.setXYZ(indice * 3 + j, tono.r, tono.g, tono.b);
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
      p.vida = Math.max(0, p.vida - dt);
      if (p.vida) visibles++;
      if (!p.quieto) {
        p.x += p.vx * dt; p.z += p.vz * dt;
        p.y += (p.vy - 4.905 * dt) * dt;
        p.vy -= 9.81 * dt;
        p.giro += dt * 17;
        const piso = suelo?.getMovementGroundHeight?.(p.x, p.z, p.suelo);
        if (Number.isFinite(piso)) p.suelo = piso + .018;
        p.quieto = p.y <= p.suelo && Math.abs(p.vy) < 1.4;
        if (p.y <= p.suelo) {
          p.y = p.suelo; p.vy *= -.32; p.vx *= .52; p.vz *= .52;
        }
      }
      const r = p.base * Math.min(1, p.vida * 2), c = r * Math.cos(p.giro), s = r * Math.sin(p.giro);
      posiciones.setXYZ(i * 3, p.x - c, p.y, p.z - s);
      posiciones.setXYZ(i * 3 + 1, p.x + c, p.y, p.z + s);
      posiciones.setXYZ(i * 3 + 2, p.x - .4 * s, p.y + (p.quieto ? 0 : .55 * r), p.z + .4 * c);
    }
    posiciones.needsUpdate = true;
    this.restos.visible = visibles > 0;
  }

  update(dt, barrio) {
    if (!this.restos || !(dt > 0)) return;
    if (this.restos.visible) this._piezas(dt, barrio);
    const origen = this.vapor;
    if (origen && (origen.car._disposed || (origen.vida -= dt) <= 0)) this.vapor = null;
    if (this.vapor && (origen.espera -= dt) <= 0) {
      const humo = this.nubes[this.siguiente++ % NUBES];
      origen.espera = .16;
      const { car, u, v } = origen;
      punto.set(u, car.vehicle.wheelRadius * 2 + .48, v + .13 * Math.sin(this.siguiente * 8.7));
      car.vehicle.bodyVisual.localToWorld(punto);
      humo.position.copy(punto);
      humo.userData.edad = 0;
      humo.userData.densidad = Math.min(1, origen.vida);
      humo.material.rotation = this.siguiente * 2.4;
      humo.visible = true;
    }
    for (const humo of this.nubes) {
      if (!humo.visible) continue;
      const t = humo.userData.edad += dt;
      if (t >= 1.25) { humo.visible = false; continue; }
      humo.position.y += dt * 1.95;
      humo.position.x += dt * (.12 + t * .28);
      humo.scale.setScalar(.4 + t * 1.38);
      humo.material.opacity = .77 * humo.userData.densidad * (1 - (t / 1.25) ** 2) * Math.min(1, t * 9);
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
