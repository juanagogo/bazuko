import { Box3, Quaternion } from 'three';
import { OrientedBox, horizontalBoxDepth } from '../utils/OrientedBox.js';
import { CURB_HEIGHT } from '../world/bogota/parkedCars.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { atBodyHeight } from '../entities/npc/bodyContact.js';
import { circleBoxContact } from './pedestrianContact.js';
import { apoyarModelo, huellaRuedas, poseDeApoyo } from './apoyoCarro.js';

const PASO = 1 / 120;
const UMBRAL = 2.3; // m/s de entrada normal. Un roce no vence el freno.
const MAX_RECORRIDO = .9;
const MAX_GIRO = 7 * Math.PI / 180;

function estacionado(s, carro) {
  return carro && carro !== s.car && carro !== s.transition?.car && !carro._disposed && !carro.driven &&
    !carro.traffic && carro.kind !== 'police' && carro.kind !== 'buseta' && s.game.cars?.includes(carro) &&
    !s.game.traffic?.vehicles?.some(v => v.car === carro);
}

// La flota no especifica masas por modelo. Los dos motores estiman la misma
// relación por el área en planta, tanto para el arrastre como para el rebote.
const masaRelativa = (origen, carro) => carro.length * carro.width / (origen.length * origen.width);

export function restitucionParqueado(sistema, carro) {
  if (!estacionado(sistema, carro)) return null;
  return Math.min(.10, Math.max(.025, .055 * masaRelativa(sistema.car, carro)));
}

export function guardarPuesto(carro) {
  const { position: p, group, vehicle } = carro;
  const tilt = vehicle?.group?.rotation.x ?? 0, lift = vehicle?.group?.position.y ?? 0;
  carro._puesto ??= { x: p.x, y: p.y, z: p.z, h: group.rotation.y, tilt, lift,
    liftFlat: lift - (tilt ? CURB_HEIGHT / 2 : 0) };
}

function sincronizar(carro, entrada) {
  if (!entrada?.obb) return;
  const { obb, box } = entrada;
  obb.setYaw(carro.group.rotation.y);
  obb.center.copy(carro.position).addScaledVector(obb.axes[1], obb.halfSize.y);
  obb.getBounds(box);
}

// Impulso rígido en el plano, con pérdida por deformación.
function movimiento(origen, carro, punto, rapidez) {
  const normal = Math.hypot(punto.nx, punto.nz);
  if (!(normal > .5) || !Number.isFinite(normal + punto.x + punto.z)) return null;
  const fx = -punto.nx / normal, fz = -punto.nz / normal;
  const { x, z } = carro.position, h = carro.group.rotation.y;
  const rx = punto.x - x, rz = punto.z - z;
  if (rx * fx + rz * fz >= 0 || Math.hypot(rx, rz) > Math.hypot(carro.length, carro.width) / 2 + .25) return null;
  const brazo = rz * fx - rx * fz;
  const inercia = (carro.length ** 2 + carro.width ** 2) / 12;
  const masas = masaRelativa(origen, carro);
  const v = .68 * (rapidez - UMBRAL) / (1 + masas + brazo * brazo / inercia);
  // Con el eje trasero bloqueado aún ruedan las delanteras. Al arrastrarlo
  // de costado rozan las cuatro ruedas y se detiene en menos espacio.
  const lateral = fx * Math.sin(h) + fz * Math.cos(h);
  const freno = 4.1 + 2.8 * lateral ** 2;
  const metros = Math.min(MAX_RECORRIDO, v * v / (2 * freno));
  if (!(metros > .01)) return null;
  const giro = Math.max(-MAX_GIRO, Math.min(MAX_GIRO, .55 * metros * brazo / inercia));
  return { carro, origen, x, z, h, dx: fx * metros, dz: fz * metros, giro,
    duracion: Math.sqrt(2 * metros / freno), t: 0, resto: 0, ruedas: huellaRuedas(carro) };
}

/** Deslizamiento corto después de un único golpe consolidado. La posición
 * que se publica es siempre la última que pudieron ocupar el chasis y las
 * ruedas. Ningún otro cuerpo se aparta para hacerle espacio. */
export class EmpujeParqueados {
  constructor(sistema) {
    this.sistema = sistema;
    this.activos = new Map();
    this.volumen = new OrientedBox();
    this.caja = new Box3();
    this.cercanos = [];
    this.roce = {};
    this.pose = { rotacion: new Quaternion() };
    this.suelo = (x, z, y) => sistema._ground(x, z, y);
    this.ruedasEnPuesto = new WeakMap();
  }

  golpe(punto, rapidez) {
    const s = this.sistema, carro = punto?.otro;
    if (!s.car || !Number.isFinite(rapidez) || rapidez <= UMBRAL || !estacionado(s, carro) ||
        this.activos.has(carro)) return;
    const m = movimiento(s.car, carro, punto, rapidez);
    if (m) this.activos.set(carro, m);
  }

  _persona(n) {
    const p = n?.position, b = this.volumen;
    if (!p || n._disposed || Math.abs(p.x - b.center.x) > 7 || Math.abs(p.z - b.center.z) > 7 ||
        !atBodyHeight(n, this.caja.min.y, b.halfSize.y * 2)) return false;
    const dx = p.x - b.center.x, dz = p.z - b.center.z;
    // Dejar libre también el paso inmediato del que viene por el andén.
    const vx = n.moving && n.target ? n.target.x - p.x : 0;
    const vz = n.moving && n.target ? n.target.z - p.z : 0;
    const k = Math.min(1, .45 * (n.walkSpeed ?? 1.3) / Math.max(.01, Math.hypot(vx, vz)));
    const a = b.axes[0], l = b.axes[2];
    return circleBoxContact(dx * a.x + dz * a.z, dx * l.x + dz * l.z,
      (vx * a.x + vz * a.z) * k, (vx * l.x + vz * l.z) * k,
      b.halfSize.x, b.halfSize.z, n.koState || n.isDead ? 1 : .5, this.roce);
  }

  _hayGente() {
    const { game } = this.sistema, barrio = game.world?.active;
    if (this._persona(game.player) || this._persona(game.dog)) return true;
    const lista = barrio?.trafficPedestrians;
    for (const n of lista ?? []) if (this._persona(n)) return true;
    // Bogotá incluye sus NPC al comienzo de trafficPedestrians. Hay otros
    // montajes con un registro independiente de habitantes.
    const vecinos = barrio?.npcs;
    for (let i = 0; i < (vecinos?.length ?? 0); i++) {
      if (vecinos[i] !== lista?.[i] && this._persona(vecinos[i])) return true;
    }
    return false;
  }

  ocupanPuesto(carro, puesto) {
    const b = this.volumen;
    b.setYaw(puesto.h);
    b.center.set(puesto.x, puesto.y + .825, puesto.z);
    b.halfSize.set(carro.length / 2, .825, carro.width / 2);
    b.getBounds(this.caja);
    return this._hayGente();
  }

  alVolver(carro) {
    const iniciales = this.ruedasEnPuesto.get(carro);
    for (const r of iniciales ?? []) {
      if (!r.rueda.parent) continue;
      r.rueda.parent.position.y = r.altura;
      r.rueda.rotation.z = r.giro;
    }
    this.ruedasEnPuesto.delete(carro);
    sincronizar(carro, this.sistema.game.collisions?.dynamicColliders?.find(e => e.vehicle === carro));
  }

  _libre(m, entrada, x, y, z, h) {
    const { game } = this.sistema, barrio = game.world?.active;
    const { carro, ruedas } = m, p = carro.position, b = this.volumen, caja = this.caja;
    if (!Number.isFinite(y) || Math.abs(y - p.y) > .2 || this.sistema._waterDepth(x, z, y, y) > .08) return false;
    const c = Math.cos(h), s = Math.sin(h);
    for (const r of ruedas) {
      const a = x + c * r.x + s * r.z, l = z - s * r.x + c * r.z;
      const nivel = this.suelo(a, l, r.nivel ?? y);
      if (!Number.isFinite(nivel) || Math.abs(nivel - (r.nivel ?? p.y)) > .2 ||
          Math.abs(nivel - y) > .4 || barrio?.isWalkableAt?.(a, l) === false ||
          this.sistema._waterDepth(a, l, y, nivel) > .08) return false;
      r.nivel = nivel;
      // El capó o el baúl pueden llegar al corte del terreno antes del eje.
      const u = Math.sign(r.x) * carro.length / 2, v = Math.sign(r.z) * carro.width / 2;
      const px = x + c * u + s * v, pz = z - s * u + c * v;
      const punta = this.suelo(px, pz, nivel);
      if (!Number.isFinite(punta) || Math.abs(punta - nivel) > .25 ||
          this.sistema._waterDepth(px, pz, y, punta) > .08) return false;
    }
    // Caja que contiene el barrido entero, incluido el arco de las esquinas.
    // En un paso el centro avanza menos de 3 cm.
    b.setYaw((carro.group.rotation.y + h) / 2);
    const arco = Math.hypot(carro.width, carro.length) * Math.abs(h - carro.group.rotation.y) / 4;
    const a = b.axes[0], l = b.axes[2], dx = x - p.x, dz = z - p.z;
    b.center.set((p.x + x) / 2, (p.y + y) / 2 + .9, (p.z + z) / 2);
    b.halfSize.set((carro.length + Math.abs(dx * a.x + dz * a.z)) / 2 + arco,
      .75 + Math.abs(p.y - y) / 2, (carro.width + Math.abs(dx * l.x + dz * l.z)) / 2 + arco);
    b.getBounds(caja);
    if (barrio?.getVehicleDeckDepth?.(carro, b, caja, y) > 0 || this._hayGente()) return false;
    const cerca = game.collisions.queryFallRoom(caja.min.x, caja.min.z, caja.max.x, caja.max.z, this.cercanos);
    let propio;
    for (const e of cerca) {
      if (e === entrada) continue;
      if (e.vehicle === m.origen) propio = e;
      else if (horizontalBoxDepth(b, caja, e) > 0) return false;
    }
    if (propio) {
      // El golpe puede dejar ambas defensas tocándose. Solo admitir un paso
      // que las separe, sin usar el arco conservador como solape inicial.
      b.setYaw(h);
      b.center.set(x, y + .825, z);
      b.halfSize.set(carro.length / 2, .825, carro.width / 2);
      b.getBounds(caja);
      const final = horizontalBoxDepth(b, caja, propio);
      if (final > 0 && final >= horizontalBoxDepth(entrada.obb, entrada.box, propio)) return false;
    }
    return true;
  }

  _paso(m, entrada) {
    const { carro } = m, p = carro.position;
    const t = Math.min(m.t + PASO, m.duracion), u = t / m.duracion, k = u * (2 - u);
    const x = m.x + m.dx * k, z = m.z + m.dz * k, h = m.h + m.giro * k;
    const y = this.suelo(x, z, p.y);
    if (!this._libre(m, entrada, x, y, z, h)) return false;
    if (!m.t) {
      guardarPuesto(carro);
      const ruedas = carro.vehicle?.wheels;
      // El parqueado habitual tiene las ruedas unidas a la moldura. Mientras
      // patina, separar las cuatro sin crear conductor, luces ni haz.
      if (ruedas?.length === 0 && carro.vehicle.separarRuedas && !carro.puerta && !carro.vehicle.beam) {
        withVisualRandom(() => carro.vehicle.separarRuedas(true));
        m.separadas = true;
      } else if (ruedas?.length === 4 && !this.ruedasEnPuesto.has(carro)) {
        this.ruedasEnPuesto.set(carro, ruedas.map(rueda =>
          ({ rueda, altura: rueda.parent.position.y, giro: rueda.rotation.z })));
      }
    }
    const medio = (h + carro.group.rotation.y) / 2;
    const avance = (x - p.x) * Math.cos(medio) - (z - p.z) * Math.sin(medio);
    carro.animateDrive?.(avance, false, { cambioRumbo: h - carro.group.rotation.y, bloqueoTrasero: 1 });
    p.set(x, y, z);
    carro.group.rotation.y = h;
    sincronizar(carro, entrada);
    poseDeApoyo(carro, this.suelo, y, m.ruedas, this.pose);
    apoyarModelo(carro, this.pose, carro.vehicle?.wheels?.length === 4 ? m.ruedas : null);
    m.t = t;
    return t < m.duracion;
  }

  _terminar(m) {
    const { carro } = m;
    if (m.separadas && !carro._disposed && !carro.puerta && !carro.driven) {
      withVisualRandom(() => carro.vehicle.separarRuedas(false));
    }
    if (m.t && estacionado(this.sistema, carro)) this.sistema._leave(carro);
  }

  actualizar(dt) {
    if (!this.activos.size || !(dt > 0)) return;
    const s = this.sistema, colisiones = s.game.collisions;
    for (const [carro, m] of this.activos) {
      const entrada = colisiones?.dynamicColliders?.find(e => e.vehicle === carro);
      if (estacionado(s, carro) && entrada?.obb && !entrada.isBus && colisiones.queryFallRoom) {
        m.resto += Math.min(.1, dt);
        let sigue = true;
        while (sigue && m.resto + 1e-10 >= PASO) {
          m.resto -= PASO;
          sigue = this._paso(m, entrada);
        }
        if (sigue) continue;
      }
      this._terminar(m);
      this.activos.delete(carro);
    }
    this.cercanos.length = 0;
  }

  reset() {
    for (const m of this.activos.values()) this._terminar(m);
    this.activos.clear();
    this.cercanos.length = 0;
  }
}
