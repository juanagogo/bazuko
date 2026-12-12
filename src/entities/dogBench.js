import { MathUtils, Vector3 } from 'three';
import { circleBoxContact } from '../systems/pedestrianContact.js';
import { TILE_SIZE } from '../utils/constants.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// Lateral desde el jugador, distancia al frente. El extremo opuesto es
// el último recurso, por si alguien ocupa la otra mitad de la banca.
const ALTERNATES = [[1.41, .76], [.99, 1.44], [-1.43, .94], [-1.19, 1.44]];

function onRoad(district, p) {
  const tile = district?.tileTypeAt?.(Math.round(p.x / TILE_SIZE), Math.round(p.z / TILE_SIZE));
  return tile === 'road' || tile === 'busway';
}

// Radio de paso entre las piernas, incluida la salida de un solape previo.
function cutsThrough(a, b, p, radius) {
  if (!p || Math.abs(p.y - a.y) > 1.2) return false;
  const x = p.x - a.x, z = p.z - a.z, dx = b.x - a.x, dz = b.z - a.z;
  if (Math.abs(x) > Math.abs(dx) + radius || Math.abs(z) > Math.abs(dz) + radius) return false;
  const toward = dx * x + dz * z;
  if (toward <= 0) return false;
  const t = Math.min(1, toward / (dx * dx + dz * dz));
  return (x - t * dx) ** 2 + (z - t * dz) ** 2 < radius ** 2;
}

/** El jugador sentado queda dentro de la banca. Para los últimos pasos
 * se usan sus extremos y su frente, con espacio para las rodillas. */
export class DogBench {
  constructor(dog, seat) {
    this.seat = seat;
    this.x = Math.sin(seat.yaw);
    this.z = Math.cos(seat.yaw);
    this.size = dog.look.tamano;
    this.goal = new Vector3();
    this.park = new Vector3();
    this.feet = seat.foot ?? this.offset(new Vector3(), seat, 0, .64);
    this.point = new Vector3();
    this.hit = {};
    this.route = [];
    this.retry = 0;
    this.settled = false;
    // Ancho de los zapatos más el largo de las patas estiradas. Si el
    // andén queda a distinta altura, recogerlas en el lado del césped.
    const lateral = .20 + .64 * this.size;
    const edge = this.offset(this.point, seat, seat.side * lateral, .72 + .23 * this.size);
    const h = dog._ride.ground(edge.x, edge.z, seat.y);
    const curb = h === null || Math.abs(h - seat.y) > .025;
    this.places = [[lateral, curb ? .60 : .72], ...ALTERNATES];
    const end = 1.22 + .33 * this.size;
    this.corners = [seat.side, -seat.side].map(side => [
      this.offset(new Vector3(), seat.spot, side * end, -.98),
      this.offset(new Vector3(), seat.spot, side * end, 1.60)
    ]);
    dog._trail.reset();
    dog._still = 0;
  }

  matches(seat, size) {
    return seat && seat.x === this.seat.x && seat.y === this.seat.y && seat.z === this.seat.z && seat.yaw === this.seat.yaw &&
      seat.side === this.seat.side && size === this.size;
  }

  offset(out, origin, side, front) {
    return out.set(origin.x + this.z * side + this.x * front, origin.y, origin.z - this.x * side + this.z * front);
  }

  occupied(people) {
    const radius = .59 + .59 * this.size;
    for (const npc of people) {
      const p = npc?.position;
      if (!p || npc.kind === 'dog' || npc._disposed || Math.abs(p.y - this.goal.y) > 1.2) continue;
      if ((p.x - this.goal.x) ** 2 + (p.z - this.goal.z) ** 2 < radius ** 2) return true;
    }
    return false;
  }

  clearOfPeople(from, to, people) {
    const space = .31 + .36 * this.size;
    if (cutsThrough(from, to, this.seat, space) || cutsThrough(from, to, this.feet, .26 + .25 * this.size)) return false;
    for (const npc of people) {
      if (npc && npc.kind !== 'dog' && !npc._disposed && cutsThrough(from, to, npc.position, space)) return false;
    }
    return true;
  }

  floor(dog, p, y, leaving = false) {
    const district = dog.navigation?.district;
    if (!leaving && onRoad(district, p)) return false;
    const h = dog._ride.ground(p.x, p.z, y);
    if (h === null || Math.abs(h - y) > .17 || district?.getWaterInfo?.(p.x, p.z)?.surfaceY > h + .04) return false;
    p.y = h;
    return true;
  }

  open(dog, people) {
    // Espacio para estirar ambas patas delanteras y recoger la cola.
    return !this.occupied(people) && this.floor(dog, this.goal, this.seat.y) &&
      this.floor(dog, this.offset(this.point, this.goal, .48 * this.size, 0), this.goal.y) &&
      this.floor(dog, this.offset(this.point, this.goal, -.48 * this.size, 0), this.goal.y);
  }

  clear(dog, from, to, people) {
    if (!this.clearOfPeople(from, to, people) || dog.navigation?.clearLine?.(from, to) === false) return false;
    const { x, z } = this.seat.spot;
    const u = from.x - x, v = from.z - z, dx = to.x - from.x, dz = to.z - from.z;
    const side = this.z * dx - this.x * dz, forward = this.x * dx + this.z * dz;
    if (circleBoxContact(this.z * u - this.x * v, this.x * u + this.z * v, side, forward,
      .83, .30, .34 * this.size, this.hit) && (this.hit.time > 0 || side * this.hit.nx + forward * this.hit.nz < 0)) return false;
    let y = from.y;
    // Si lo llamaron a medio cruce, terminar de salir de la calzada.
    // Tras alcanzar el andén, ningún otro tramo puede volver a entrar.
    const district = dog.navigation?.district;
    let leaving = onRoad(district, from);
    const steps = Math.max(1, Math.ceil(distance(from, to) / .26));
    for (let i = 1; i <= steps; i++) {
      this.point.lerpVectors(from, to, i / steps);
      if (leaving) leaving = i < steps && onRoad(district, this.point);
      if (!this.floor(dog, this.point, y, leaving)) return false;
      y = this.point.y;
    }
    // Un tablero puede terminar en las mismas coordenadas que el césped.
    if (Math.abs(y - to.y) > .17) return false;
    to.y = y;
    return true;
  }

  plan(dog, people) {
    const { goal, seat, route } = this, from = dog.position;
    for (const [lateral, ahead] of this.places) {
      const side = lateral * seat.side;
      this.offset(goal, seat, side, ahead);
      if (!this.open(dog, people)) continue;
      this.direction = Math.sign(side);
      if (this.clear(dog, from, goal, people)) return route.push(goal);
      for (const [back, front] of this.corners) {
        const rear = this.clear(dog, from, back, people);
        if (rear && this.clear(dog, back, goal, people)) return route.push(back, goal);
        if (this.clear(dog, front, goal, people)) {
          if (this.clear(dog, from, front, people)) return route.push(front, goal);
          if (rear && this.clear(dog, back, front, people)) return route.push(back, front, goal);
        }
      }
    }
  }

  step(dog, dt, player, npcs) {
    this.player = player;
    if (distance(dog.position, player) > 7) {
      // Desde lejos usa la navegación habitual hasta un extremo accesible.
      // La propia butaca, siendo sólida, no sirve de destino para la red.
      if (!this.entry) {
        const { spot, side } = this.seat;
        const x = dog.position.x - spot.x, z = dog.position.z - spot.z;
        const end = (x * this.z - z * this.x) * side < 0 ? 1 : 0;
        this.entry = this.corners[end][x * this.x + z * this.z < 0 ? 0 : 1];
      }
      return this.entry;
    }
    if (this.entry) {
      this.entry = null;
      dog._trail.reset();
    }
    const people = dog.navigation?.district?.trafficPedestrians ?? npcs;
    const { route } = this;
    this.retry -= dt;
    if (this.retry <= 0) {
      this.retry = .4;
      if (this.settled || route.length) {
        if (!this.open(dog, people) ||
            (route.length && !this.clear(dog, dog.position, route[0], people))) {
          this.settled = false;
          route.length = 0;
        }
      }
      if (!this.settled && !route.length && !this.plan(dog, people)) this.retry = 1;
    }
    while (route.length && distance(dog.position, route[0]) <= (route.length > 1 ? .1 : .02)) {
      route.shift();
      if (!route.length) this.settled = true;
    }
    if (route.length && !this.clearOfPeople(dog.position, route[0], people)) {
      route.length = 0;
      this.retry = .28;
    }
    if (!route.length) {
      const look = dog._still % 8.3;
      if (!this.settled || look < 2.25 || look > 6.9) dog._lookAt = player;
      else dog._lookAt = this.offset(this.park, dog.position, -this.direction * (2.9 + .56 * Math.sin(dog.time)), 3.8);
    }
    return route[0] ?? null;
  }

  // Dejar la grupa apoyada al cambiar de mirada. El cuerpo se orienta una
  // sola vez al llegar, con la cabeza libre para volverse hacia ambos lados.
  face(dog, dt) {
    const diff = this.seat.yaw - this.direction * 1.49 - dog.group.rotation.y;
    const turn = Math.atan2(Math.sin(diff), Math.cos(diff)) * -Math.expm1(-7 * dt);
    dog.group.rotation.y += MathUtils.clamp(turn, -4.2 * dt, 4.2 * dt);
  }
}
