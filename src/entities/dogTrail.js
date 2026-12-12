import { MathUtils, Vector3 } from 'three';
import { TILE_SIZE } from '../utils/constants.js';

const { clamp, smoothstep } = MathUtils;
const RADIUS = .24;
const MAX_SPEED = 7;
const BRAKING = 30;
const distanceSq = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

// Anticipa el cruce de dos trayectorias en el marco del vehículo. Si El Chato
// ya entró al carril, dejarlo terminar de cruzar en vez de pararlo en la vía.
function cruce(pos, dx, dz, speed, car, velocity, bus) {
  if (!(velocity > .4) || !car?.position || (bus && car.group?.visible === false)) return Infinity;
  const x = pos.x - car.position.x, z = pos.z - car.position.z;
  if (Math.abs(pos.y - car.position.y) > 1.4 || x * x + z * z > 35 * 35) return Infinity;
  const heading = bus ? car.heading : null;
  const yaw = car.group?.rotation.y ?? 0;
  const fx = heading?.x ?? Math.cos(yaw), fz = heading?.z ?? -Math.sin(yaw);
  const side = z * fx - x * fz;
  const border = (car.width ?? 1.9) / 2 + .76;
  const distance = Math.abs(side) - border;
  const across = (dx * fz - dz * fx) * Math.sign(side);
  if (distance < 0 || across <= .08 || distance > speed * across * .46) return Infinity;

  const ahead = x * fx + z * fz;
  const length = (car.length ?? 4.4) / 2 + .65;
  const closing = velocity - speed * (dx * fx + dz * fz);
  // Ni la trompa antes de que termine de cruzar, ni el baúl después de que entre.
  const enter = distance / (speed * across);
  const exit = Math.min(1.25, (Math.abs(side) + border) / (speed * across) + .14);
  const a = ahead - closing * enter, b = ahead - closing * exit;
  if (Math.min(a, b) > length || Math.max(a, b) < -length) return Infinity;
  return distance / across;
}

/** Estado efímero del camino. Los puntos de la ruta son del mapa, la
 * velocidad sigue los pasos reales del jugador, incluido un cambio de rumbo. */
export class DogTrail {
  constructor() {
    this.lastPlayer = new Vector3();
    this.planned = new Vector3();
    this.flank = new Vector3();
    this.delta = new Vector3();
    this.route = [];
    this.reset();
  }

  reset() {
    this.tracking = false;
    this.vx = this.vz = this.pace = this.bend = 0;
    this.side = 0;
    this.waitFor = null;
    this.route.length = 0;
    this.retry = 0;
  }

  track(dt, player) {
    const x = player.x - this.lastPlayer.x, z = player.z - this.lastPlayer.z;
    this.lastPlayer.copy(player);
    if (!this.tracking || dt <= 0 || x * x + z * z > (dt * 16) ** 2) {
      this.tracking = true;
      this.vx = this.vz = 0;
      return;
    }
    const weight = -Math.expm1(-10 * dt);
    this.vx += (x / dt - this.vx) * weight;
    this.vz += (z / dt - this.vz) * weight;
  }

  // Combina la velocidad de alejamiento con el terreno que falta recuperar.
  // Así puede mantener el paso sin alternar entre trote y galope en un umbral.
  followSpeed(pos, dist, gap) {
    const along = ((this.lastPlayer.x - pos.x) * this.vx + (this.lastPlayer.z - pos.z) * this.vz) / dist;
    return clamp(Math.max(0, along) + 1.65 * gap + .45, .45, MAX_SPEED);
  }

  // En espacio abierto queda a un costado. En un andén angosto se pone
  // en fila, sin cortar a través de una caja ni abrirse hacia la calzada.
  sideGoal(pos, goal, nav, gap) {
    const speed = Math.hypot(this.vx, this.vz);
    if (speed <= .25 || gap >= 6) return null;
    if (!this.side) this.side = Math.sign((pos.x - goal.x) * this.vz - (pos.z - goal.z) * this.vx) || 1;
    const bias = this.side * .95 * smoothstep(speed, .25, 1.2) * (1 - smoothstep(gap, 2, 6)) / speed;
    const point = this.flank.set(goal.x + this.vz * bias, goal.y, goal.z - this.vx * bias);
    const tile = nav?.district?.tileTypeAt?.(Math.round(point.x / TILE_SIZE), Math.round(point.z / TILE_SIZE));
    if (tile === 'road' || tile === 'busway' || (nav && !nav.clearLine?.(pos, point))) return null;
    return point;
  }

  waypoint(dt, pos, goal, nav, gap) {
    this.retry -= dt;
    // Conservar el rodeo mientras dé resultado. Volver a escoger el nodo
    // más cercano a mitad de un codo podría hacerlo retroceder sin fin.
    if (!this.route.length || distanceSq(this.planned, goal) > 1 || (this.retry <= 0 && this.pace < .01)) {
      const flank = gap < Infinity && this.sideGoal(pos, goal, nav, gap);
      if (flank || !nav || nav.clearLine?.(pos, goal)) {
        this.route.length = 0;
        this.retry = 0;
        return flank || goal;
      }
      if (this.retry <= 0) {
        this.route = nav.route(pos, goal);
        this.planned.copy(goal);
        this.retry = 1;
      }
    }
    // El nodo del mapa puede estar a la altura del tablero sobre la calle.
    while (this.route.length && distanceSq(pos, this.route[0]) < .18 ** 2) this.route.shift();
    // Suaviza los codos de la cuadrícula solo cuando el tramo es transitable.
    if (this.route.length > 1 && distanceSq(pos, this.route[0]) < .6 ** 2 &&
        nav.clearLine?.(pos, this.route[1])) this.route.shift();
    return this.route[0];
  }

  advance(dog, dt, goal, speed, gap, traffic, backstep = false) {
    const { position: pos, navigation: nav, group, _posture } = dog;
    this.waitFor = null;
    this.bend *= Math.exp(-9 * dt);
    if (!goal || dt <= 0) {
      this.pace = 0;
      this.route.length = 0;
      this.retry = 0;
      return 0;
    }
    // El retroceso ya comprobó el segmento entero. Un rodeo automático
    // podría volver a meterlo entre las personas de las que se aparta.
    const target = backstep ? goal : this.waypoint(dt, pos, goal, nav, gap);
    if (!target) { this.pace = 0; return 0; }
    const delta = this.delta.copy(target).sub(pos).setY(0);
    const remaining = delta.length();
    if (remaining < .001) return 0;
    delta.divideScalar(remaining);
    let margin = Infinity;
    for (const vehicle of traffic) {
      const distance = cruce(pos, delta.x, delta.z, speed, vehicle?.car, vehicle?.speed, false);
      if (distance < margin) { margin = distance; this.waitFor = vehicle.car.position; }
    }
    for (const bus of nav?.district?.busServices ?? []) {
      const distance = cruce(pos, delta.x, delta.z, speed, bus, bus.speed, true);
      if (distance < margin) { margin = distance; this.waitFor = bus.position; }
    }
    const diff = Math.atan2(delta.x, delta.z) + (backstep ? Math.PI : 0) - group.rotation.y;
    const turn = Math.atan2(Math.sin(diff), Math.cos(diff));
    const yaw = clamp(turn * -Math.expm1(-11 * dt), -7 * dt, 7 * dt);
    if (margin > .025) {
      group.rotation.y += yaw;
      this.bend += (1 - Math.exp(-9 * dt)) * clamp(turn * 2, -1, 1);
    }
    // Primero se incorpora y orienta el pecho, después empuja con las patas.
    const push = 1 - smoothstep(_posture.lie + _posture.sit, .15, .82);
    const alignment = 1 - smoothstep(Math.abs(turn), .42, 1.65);
    const desired = speed * push * alignment;
    this.pace += (desired - this.pace) * -Math.expm1((desired > this.pace ? -5 : -9) * dt);
    // Reserva distancia para frenar si el jugador se detiene de golpe.
    // Después del paso aún debe caber el frenado v² / 2a en el hueco.
    const braking = Math.sqrt((BRAKING * dt) ** 2 + 2 * BRAKING * gap) - BRAKING * dt;
    this.pace = Math.min(this.pace, MAX_SPEED * alignment, braking, Math.max(0, margin - .025) * 5);
    if (margin < .032) this.pace = 0;
    const step = Math.min(this.pace * dt, remaining, gap, margin);
    if (step <= 0) return 0;
    const x = pos.x, z = pos.z;
    delta.multiplyScalar(step);
    if (nav?.collisions) nav.collisions.resolveMove(pos, delta, RADIUS, pos);
    else pos.add(delta);
    // El ciclo de las patas solo avanza con la distancia recorrida, incluso
    // si la caja de un vehículo le impidió completar el paso.
    const actual = Math.hypot(pos.x - x, pos.z - z) / dt;
    this.pace = Math.min(this.pace, actual);
    return Math.min(MAX_SPEED, actual);
  }
}
