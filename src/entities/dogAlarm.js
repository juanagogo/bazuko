import { MathUtils, Vector3 } from 'three';
import { circleBoxContact, pedestrianContact } from '../systems/pedestrianContact.js';
import { TILE_SIZE } from '../utils/constants.js';
import { dogGround } from './dogStride.js';

const { clamp, smoothstep } = MathUtils;
const SIDES = [0, .52, -.52, 1.05, -1.05, 1.56, -1.56];
const BOTH_SIDES = [0, Math.PI];
const EMPTY = [];
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function inLane(district, point) {
  const tile = district?.tileTypeAt?.(Math.round(point.x / TILE_SIZE), Math.round(point.z / TILE_SIZE));
  return tile === 'road' || tile === 'busway';
}

// El paso de atrás debe quedar libre de principio a fin. Si de entrada
// estaban demasiado cerca, permitirle salir de lado o alejarse.
function crossesPerson(a, b, p, clearance) {
  if (!p || Math.abs(a.y - p.y) > 1.3) return false;
  const x = a.x - p.x, z = a.z - p.z, dx = b.x - a.x, dz = b.z - a.z;
  if (Math.abs(x) > Math.abs(dx) + clearance || Math.abs(z) > Math.abs(dz) + clearance) return false;
  const approach = -(dx * x + dz * z);
  if (approach <= 1e-8) return false;
  const t = Math.min(1, approach / (dx * dx + dz * dz));
  return (x + t * dx) ** 2 + (z + t * dz) ** 2 < clearance ** 2;
}

// Barre el trayecto en los ejes del vehículo. Comprueba también el sitio
// donde va a quedarse a mirar, aunque al principio todavía esté vacío.
function crossesVehicle(a, b, car, speed, bus, hit) {
  if (!car?.position || (bus && car.group?.visible === false) || Math.abs(a.y - car.position.y) > 1.4) return false;
  const x = a.x - car.position.x, z = a.z - car.position.z;
  if (x * x + z * z > 42 ** 2) return false;
  const h = car.group?.rotation.y ?? 0, heading = bus && car.heading;
  const fx = heading?.x ?? (bus ? -Math.sin(h) : Math.cos(h));
  const fz = heading?.z ?? (bus ? -Math.cos(h) : -Math.sin(h));
  const dx = b.x - a.x, dz = b.z - a.z;
  const along = x * fx + z * fz, side = z * fx - x * fz;
  const step = dx * fx + dz * fz, across = dz * fx - dx * fz;
  const length = (car.length ?? 4.4) / 2, width = (car.width ?? 1.9) / 2;
  const travel = speed || 0;
  if (Math.abs(side + across) < width + .8 &&
      Math.abs(along + step - travel * .65) < length + .8 + Math.abs(travel * .65)) return true;
  return circleBoxContact(along, side, step - travel, across, length, width, .5, hit) &&
    (hit.time > 0 || (step - travel) * hit.nx + across * hit.nz < 0);
}

/** Reacción breve, solo a contactos reales. No persigue a los protagonistas
 * ni conserva el suceso al viajar, dormir o cargar la partida. */
export class DogAlarm {
  static fight(dog, player, other) {
    const a = player?.position, b = other?.position;
    if (!a || !b || dog.riding || dog._ride.car || !(distance(a, b) < 3.5) ||
        !(Math.abs(a.y - b.y) < 1.3)) return;
    const point = new Vector3().lerpVectors(a, b, .5);
    if (distance(point, dog.position) > 5 || dog.navigation?.clearLine?.(dog.position, point) === false) return;
    DogAlarm.start(dog, point, a, b);
  }

  static crash(dog, impact) {
    if (!Number.isFinite(impact?.severity) || impact.severity < .5 ||
        !Number.isFinite(impact.x) || !Number.isFinite(impact.z)) return;
    const point = new Vector3(impact.x, impact.y ?? impact.car?.position?.y, impact.z);
    if (!(distance(point, dog.position) < 5 + 5 * Math.min(1, impact.severity))) return;
    DogAlarm.start(dog, point, null, null);
  }

  static start(dog, point, player, other) {
    if (!(Math.abs(point.y - dog.position.y) < 1.4) || dog.sleeping || dog.guarding || dog._pet ||
        dog._ride.launch || dog._ride.landing || dog._ride.route || dog.state === 'board') return;
    const alarm = dog._alarm ??= new DogAlarm(dog);
    alarm.look.copy(point);
    alarm.player = player;
    alarm.other = other;
    // Una sucesión de impactos prolonga la vigilancia sin reiniciar el paso.
    if (alarm.since > .36) alarm.since = 0;
    alarm.left = player ? 2.25 : 2.6;
    alarm.retry = 0;
    dog._sniffLeft = dog._still = 0;
  }

  constructor(dog) {
    this.look = new Vector3();
    this.goal = new Vector3();
    this.sample = new Vector3();
    this.hit = {};
    this.seat = dog.riding;
    this.moving = false;
    this.room = 2.5;
    this.since = Infinity;
    this.age = this.watch = this.flinch = 0;
    if (!dog._ride.car) dog._trail.reset();
  }

  tick(dog, dt, driver) {
    this.left -= dt;
    if (this.left <= 0 || this.seat !== dog.riding || dog.sleeping || dog._pet || dog.guarding ||
        driver?.transition || dog._ride.route || (this.player && driver?.car)) return null;
    this.since += dt;
    this.age += dt;
    this.watch = smoothstep(this.age, 0, .13) * smoothstep(this.left, 0, .52);
    this.flinch = smoothstep(this.since, 0, .078) * (1 - smoothstep(this.since, .10, .42));
    if (this.player && distance(this.player, this.other) < 3.8) this.look.lerpVectors(this.player, this.other, .58);
    this.retry -= dt;
    return this;
  }

  walk(dog, dt, player, npcs, traffic, driver) {
    const { position: pos, _trail: trail } = dog;
    const people = dog.navigation?.district?.trafficPedestrians ?? npcs;
    if (this.moving && (distance(pos, this.goal) < .04 ||
        !this.clear(dog, player, people, traffic, driver))) {
      this.moving = false;
      this.retry = .25;
    }
    if (!this.moving && this.retry <= 0 && this.left > .85) {
      this.moving = this.findSpace(dog, player, people, traffic, driver);
      this.retry = .4;
    }
    const gap = this.moving ? distance(pos, this.goal) : 0;
    dog.state = this.moving ? 'follow' : 'idle';
    dog.speed = trail.advance(dog, dt, this.moving ? this.goal : null, Math.min(2.9, .86 + gap * 3), gap, traffic, true);
    this.room -= dog.speed * dt;
    dog._still = 0;
    if (dog._policeLook <= 0) dog._lookAt = trail.waitFor ?? this.look;
  }

  findSpace(dog, player, people, traffic, driver) {
    const { position: p } = dog;
    let x = p.x - this.look.x, z = p.z - this.look.z;
    let between = false;
    // Retroceder desde el punto más próximo entre las dos personas. En
    // mitad de ellas la salida es perpendicular, nunca a través de sus pies.
    if (this.player) {
      const dx = this.other.x - this.player.x, dz = this.other.z - this.player.z;
      x = p.x - this.player.x;
      z = p.z - this.player.z;
      const t = clamp((x * dx + z * dz) / (dx * dx + dz * dz || 1), 0, 1);
      x -= dx * t;
      z -= dz * t;
      between = x * x + z * z < 1e-8;
      if (between) { x = -dz; z = dx; }
    }
    const separation = between ? 0 : Math.hypot(x, z);
    const length = Math.min(this.room, (this.player ? 2.45 : 3.75) - separation);
    if (length < .28) return false;
    const yaw = Math.atan2(x, z);
    for (let step = length; step > .24; step *= .52) {
      for (const angle of between ? BOTH_SIDES : SIDES) {
        this.goal.set(p.x + step * Math.sin(yaw + angle), p.y, p.z + step * Math.cos(yaw + angle));
        if (!this.floor(dog) || !this.clear(dog, player, people, traffic, driver)) continue;
        return true;
      }
    }
    return false;
  }

  floor(dog) {
    const { navigation: nav, position: from } = dog, district = nav?.district, to = this.goal;
    if (inLane(district, to) || nav?.clearLine?.(from, to) === false) return false;
    const length = distance(from, to), n = Math.ceil(length / .25);
    let y = from.y, road = inLane(district, from);
    // Comprobar también el espacio para la grupa y la cola recogida. La
    // raíz sola cabe a 31 cm de una pared, pero la punta aún la atravesaría.
    for (let i = 1; i <= n + 2; i++) {
      const t = i <= n ? i / n : 1 + .19 * dog.look.tamano * (i - n) / length;
      const p = this.sample.lerpVectors(from, to, t);
      const floor = dogGround(district, p.x, p.z, y);
      const next = inLane(district, p);
      if (!(Math.abs(floor - y) < .24) || (!road && next) ||
          district?.getWaterInfo?.(p.x, p.z)?.surfaceY > floor + .04) return false;
      road = next;
      y = floor;
      if (i === n) to.y = floor;
    }
    return dog._ride.ground(to.x, to.z, to.y) !== null &&
      dog._ride.ground(this.sample.x, this.sample.z, y) !== null;
  }

  clear(dog, player, people, traffic, driver) {
    const from = dog.position, to = this.goal;
    const space = .33 + .4 * dog.look.tamano;
    if (crossesPerson(from, to, player, space) || crossesPerson(from, to, this.other, space)) return false;
    for (const npc of people) {
      if (npc && npc !== dog && !npc._disposed && crossesPerson(from, to, npc.position, space)) return false;
    }
    if (crossesVehicle(from, to, driver?.car, driver?.speed, false, this.hit)) return false;
    for (const vehicle of traffic) {
      if (crossesVehicle(from, to, vehicle?.car, vehicle?.speed, false, this.hit)) return false;
    }
    for (const bus of dog.navigation?.district?.busServices ?? EMPTY) {
      if (crossesVehicle(from, to, bus, bus.speed, true, this.hit)) return false;
    }
    for (const entry of dog.navigation?.collisions?.dynamicColliders ?? EMPTY) {
      if (pedestrianContact(from, to.x - from.x, to.z - from.z, .43, entry, this.hit) &&
          (this.hit.time > 0 || (to.x - from.x) * this.hit.nx + (to.z - from.z) * this.hit.nz < 0)) return false;
    }
    return true;
  }
}
