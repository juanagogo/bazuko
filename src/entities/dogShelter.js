import { Vector3 } from 'three';
import { INTERACT_RANGE } from '../utils/constants.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** El paso bajo el letrero mide menos que una baldosa de la red. El último
 * tramo se hace por el centro de los dos parales, también al salir. */
export class DogShelter {
  constructor(casa) {
    this.built = casa.built;
    this.complete = !!casa.model?.visible;
    this.recycle = !!casa.patio?.reciclaje?.visible;
    const fire = casa.pieces?.fogon;
    this.fire = fire?.visible ? fire.getWorldPosition(new Vector3()) : null;
    this.center = casa.position.clone();
    this.yaw = casa.group.rotation.y;
    this.heading = this.yaw + 1.12;
    this.s = Math.sin(this.yaw);
    this.c = Math.cos(this.yaw);
    const at = (x, z) => new Vector3(this.center.x + x * this.c + z * this.s,
      this.center.y, this.center.z - x * this.s + z * this.c);
    this.mat = at(-1.02, 1.56);
    this.entry = at(-1.02, 2.72);
    this.outside = at(-2.46, 2.64);
    this.front = at(.52, 2.22);
    this.exit = [this.front, at(.56, .82), at(.5, .25), this.entry];
    this.park = at(1.4, 5);
    this.cancel();
  }

  matches(casa) {
    return this.built === casa.built && this.complete === !!casa.model?.visible &&
      this.yaw === casa.group.rotation.y && this.center.equals(casa.position);
  }

  // El cartón, el colchón y las cosas bajas del patio no son paredes
  // para el jugador. El perro sí debe rodearlos aun a medio construir.
  open(x, z) {
    const dx = x - this.center.x, dz = z - this.center.z;
    if (Math.abs(dx) > 4 || Math.abs(dz) > 4) return true;
    const u = this.c * dx - this.s * dz, v = this.s * dx + this.c * dz;
    if (Math.abs(u) < 1.94 && v > -1.62 && v < 1.2) return false;
    if (this.fire && (x - this.fire.x) ** 2 + (z - this.fire.z) ** 2 < .73 ** 2) return false;
    return !this.recycle || Math.abs(u + 2.22) >= .62 || Math.abs(v - .36) >= .72;
  }

  inside(p, margin = 0) {
    const dx = p.x - this.center.x, dz = p.z - this.center.z;
    if (Math.abs(dx) > 3 || Math.abs(dz) > 3 || Math.abs(p.y - this.center.y) > 1) return false;
    const u = this.c * dx - this.s * dz, v = this.s * dx + this.c * dz;
    return Math.abs(u) < 1.7 + margin && v > -1.35 - margin &&
      (v < .95 + margin || (u > -.18 && u < 1.6 && v < 1.86 + margin));
  }

  // Desde dentro la E es del refugio, no del perro al otro lado de las tablas.
  ownsPrompt(p) {
    return this.inside(p) && p.distanceToSquared(this.center) < INTERACT_RANGE ** 2;
  }

  free(dog, point, npcs, player) {
    if (player && distance(player, point) < .85) return false;
    const y = dog._ride.ground(point.x, point.z, this.center.y);
    if (y === null || dog.navigation?.isOpen?.(point.x, point.z) === false) return false;
    point.y = y;
    for (const npc of npcs) {
      if (!npc?.position || npc.kind === 'dog' || npc._disposed || Math.abs(npc.position.y - y) > 1.2) continue;
      if ((point.x - npc.position.x) ** 2 + (point.z - npc.position.z) ** 2 < .96 ** 2) return false;
    }
    return true;
  }

  choose(dog, npcs, player) {
    if (this.free(dog, this.entry, npcs, player)) {
      if (this.free(dog, this.mat, npcs, player) &&
          dog.navigation?.clearLine?.(this.entry, this.mat) !== false) return this.mat;
      return this.entry;
    }
    return this.free(dog, this.outside, npcs, player) ? this.outside : null;
  }

  cancel() {
    this.waiting = this.settled = this.leaving = false;
    this.goal = this.place = null;
    this.check = 0;
  }

  steer(dog, dt, player, npcs) {
    const wait = !dog.guarding && this.inside(player, this.waiting ? .18 : 0);
    const pos = dog.position;
    // Una pieza puede haberse construido con el compañero todavía en el
    // solar. Guiarlo por el vano sin reubicarlo ni rebasar las paredes.
    if (!this.open(pos.x, pos.z)) {
      const inside = this.s * (pos.x - this.center.x) + this.c * (pos.z - this.center.z) < .72;
      for (const exit of this.exit) {
        if ((inside && exit === this.front) || distance(pos, exit) < .06 || !dog.navigation?.clearLine?.(pos, exit)) continue;
        this.settled = false;
        this.goal = exit;
        return true;
      }
    }
    if (!wait && !this.waiting && !this.leaving && (Math.abs(pos.x - this.mat.x) > .65 || Math.abs(pos.z - this.mat.z) > .65)) return false;
    if (wait !== this.waiting) {
      this.cancel();
      this.waiting = wait;
      dog._trail.reset();
      dog._still = 0;
    }
    const people = dog.navigation?.district?.trafficPedestrians ?? npcs;
    if (wait && (this.check -= dt) <= 0) {
      this.check = .45;
      this.place = this.choose(dog, people, player);
    }
    const toMat = distance(pos, this.mat), toEntry = distance(pos, this.entry);
    // Una vez en el pasillo no hace falta volver al extremo exterior.
    const lane = toMat + toEntry < 1.29;
    this.leaving = this.place !== this.mat && lane && toEntry > .1;
    if (!wait && !this.leaving) return false;
    // Primero se incorpora en el sitio. Girar aún echado metería la cola
    // en los bultos. Si alguien pasa entre los postes, dejarlo salir.
    if (this.leaving && (dog._posture.sit + dog._posture.lie > .05 || !this.free(dog, this.entry, people, player))) {
      this.settled = false;
      dog._still = 0;
      this.goal = null;
      if (dog._lookAt === player) dog._lookAt = null;
      return true;
    }
    const through = this.place === this.mat && !lane && toEntry > .1;
    this.goal = this.leaving || through ? this.entry : this.place;
    this.settled = !!this.place && this.goal === this.place && distance(pos, this.place) < .025;
    if (this.settled) this.goal = null;
    if (!this.goal && !dog._lookAt) dog._lookAt = player;
    if (this.settled && dog._lookAt === player && dog._still % 10 > 3) dog._lookAt = this.park;
    return true;
  }
}
