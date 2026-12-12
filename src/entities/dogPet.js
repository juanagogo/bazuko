import { MathUtils, Vector3 } from 'three';
import { INTERACT_RANGE, TILE_SIZE } from '../utils/constants.js';

const { clamp, smoothstep } = MathUtils;
const angle = x => Math.atan2(Math.sin(x), Math.cos(x));
const END = 2.46;

// El mismo apoyo que para bajarse del carro descarta agua, desniveles y
// objetos móviles. El rodeo opcional tampoco debe invadir la calzada.
function safeSide(dog, origin, point) {
  const nav = dog.navigation;
  const tile = nav?.district?.tileTypeAt?.(Math.round(point.x / TILE_SIZE), Math.round(point.z / TILE_SIZE));
  return tile !== 'road' && tile !== 'busway' && nav?.clearLine?.(dog.position, point) !== false &&
    nav?.clearLine?.(point, origin) !== false && Math.abs((dog._ride.ground(point.x, point.z, point.y) ?? Infinity) - point.y) <= .14;
}

/** Encuentro efímero. El jugador se gira en el sitio y El Chato camina con su ruta normal. */
export class DogPet {
  static start(dog, player) {
    if (!dog._rig || dog.sleeping || dog.guarding || dog.riding || !player?.canPetDog?.() ||
        !player.character?.fitDogPet) return null;
    const a = player.position, b = dog.position;
    if (a.distanceTo(b) > INTERACT_RANGE || Math.abs(a.y - b.y) > .18 ||
        dog.navigation?.clearLine?.(b, a) === false) return null;
    if (Math.hypot(a.x - b.x, a.z - b.z) < .38 * dog.look.tamano) {
      // Puede haber quedado debajo del jugador al detenerse. Dar un paso
      // hacia fuera antes de girar la cabeza, sin mover la raíz del jugador.
      const yaw = b.x === a.x && b.z === a.z ? dog.group.rotation.y : Math.atan2(b.x - a.x, b.z - a.z);
      const away = new Vector3(a.x + .63 * Math.sin(yaw), a.y, a.z + .63 * Math.cos(yaw));
      if (!safeSide(dog, a, away)) return null;
      return new DogPet(dog, player, away);
    }
    return new DogPet(dog, player, b);
  }

  constructor(dog, player, approach) {
    this.player = player;
    this.body = player.character;
    this.origin = player.position.clone();
    this.target = new Vector3();
    this.age = this.time = this.touch = this.stroke = 0;
    const x = approach.x - this.origin.x, z = approach.z - this.origin.z;
    let heading = Math.atan2(x, z);
    const bearing = angle(heading - player.root.rotation.y);
    this.side = bearing > 0 ? 1 : -1;
    // Si ya está entre los pies, ofrecer el costado sin cruzar las rodillas.
    const size = dog.look.tamano;
    const short = this.body === player.procedural;
    const reach = short ? .49 * this.body.look.estatura : .575;
    const shoulders = this.body.ragdollRig;
    this.shoulderY = short ? (shoulders.leftArm.getWorldPosition(this.target).y
      + shoulders.rightArm.getWorldPosition(this.target).y) * .5 : Infinity;
    const neck = .32 * size;
    const distance = Math.min(Math.hypot(x, z), reach + neck);
    const turn = Math.acos(clamp((distance * distance + neck * neck - reach * reach) / (2 * distance * neck), -.2, 1));
    // Llegando de frente, abrirse hacia la mano para que la espalda del
    // jugador no lo tape. Nunca desviarse hacia una calle o tras una pared.
    this.goal = new Vector3(this.origin.x + distance * Math.sin(heading), this.origin.y, this.origin.z + distance * Math.cos(heading));
    const nav = dog.navigation;
    if (turn < .01 && Math.abs(bearing) < .92 && nav?.clearLine) {
      const side = player.root.rotation.y + 1.13 * this.side;
      const candidate = this.target.copy(this.origin);
      candidate.x += distance * Math.sin(side);
      candidate.z += distance * Math.cos(side);
      if (safeSide(dog, this.origin, candidate)) {
        this.goal.copy(candidate);
        heading = side;
      }
    }
    dog._trail.reset();
    this.dogYaw = heading + Math.PI - turn * this.side;
    const offset = Math.atan2(neck * Math.sin(turn), distance - neck * Math.cos(turn));
    this.yaw = heading + (offset - (short ? .56 : .42)) * this.side;
    this.facePlayer();
  }

  facePlayer() {
    const yaw = this.player.root.rotation.y;
    const next = yaw + clamp(angle(this.yaw - yaw), -.59, .59);
    this.player.faceTowards(this.target.set(this.origin.x + Math.sin(next), this.origin.y, this.origin.z + Math.cos(next)));
    this.face = this.player._faceYaw;
  }

  release() {
    if (this.player._faceYaw === this.face) this.player._faceYaw = null;
    return null;
  }

  approach(dog, dt, position, carjack) {
    this.age += dt;
    if (!position || this.body !== this.player.character || !this.player.canPetDog(true) ||
        position.distanceToSquared(this.origin) > 1 || Math.abs(position.y - dog.position.y) > .18 ||
        carjack?.car || dog._ride.car || dog.sleeping || dog.guarding || this.age > 5 || this.time > END ||
        dog.navigation?.clearLine?.(dog.position, position) === false) return this.release();
    if (this.leaving || !this.player.canPetDog() || position.distanceToSquared(this.origin) > .025 ** 2) {
      // Al caminar suelta de inmediato la orientación y el destino. La mano
      // termina su arco ya en el marco del cuerpo que empezó a andar.
      if (!this.weight) return this.release();
      this.release();
      this.leaving = true;
      this.gap = 0;
      this.time = Math.max(END - .58, this.time, END - this.time) + dt * 4.6;
      if (this.time >= END) return null;
    } else {
      this.gap = Math.hypot(this.goal.x - dog.position.x, this.goal.z - dog.position.z);
      if (Math.abs(angle(this.yaw - this.player.root.rotation.y)) >= .15) this.facePlayer();
      else if (this.gap < .008 && Math.abs(angle(this.dogYaw - dog.group.rotation.y)) < .19 &&
          dog._posture.lie + dog._posture.sit < .19) this.time += dt;
    }
    const t = this.time;
    this.phase = Math.min(t, END - t);
    this.weight = smoothstep(this.phase, 0, .58);
    // Desde un andén alto ofrece la cabeza más baja al personaje de menor talla.
    const crown = dog.position.y + (dog.look.accesorio === 'gorra' ? .815 : .77) * dog.look.tamano;
    this.duck = 1.17 * smoothstep(crown - this.shoulderY, -.07, .29) * smoothstep(this.weight, 0, .58);
    this.touch = smoothstep(t, .34, .63) * (1 - smoothstep(t, 1.8, 2.12));
    this.stroke = Math.cos((t - .58) * 9.7) * this.touch;
    return this;
  }

  turn(dog, dt) {
    const diff = angle(this.dogYaw - dog.group.rotation.y);
    dog.group.rotation.y += clamp(diff * -Math.expm1(-9 * dt), -6 * dt, 6 * dt);
  }

  /** La mano sigue la coronilla ya animada, incluso al inclinar la cabeza o al cambiar de talla. */
  pose(dog) {
    if (!this.weight) return;
    if (this.leaving) {
      this.player.root.localToWorld(this.target.copy(this.local));
      return this.body.fitDogPet(this);
    }
    const { bone, axes } = dog._rig.get('cabeza');
    const cap = dog.look.accesorio === 'gorra';
    this.target.copy(axes[1]).multiplyScalar(cap ? .213 : .176)
      .addScaledVector(axes[2], (cap ? .094 : .06) + .031 * this.stroke);
    bone.localToWorld(this.target);
    this.player.root.worldToLocal((this.local ??= new Vector3()).copy(this.target));
    this.body.fitDogPet(this);
  }
}
