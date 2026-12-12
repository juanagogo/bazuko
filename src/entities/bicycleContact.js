import { Euler, Quaternion, Vector3 } from 'three';
import { clearFraction } from '../utils/clearFraction.js';

// Las mismas cotas alimentan el modelo visible y su contacto con la calle.
export const WHEEL_RADIUS = .33, TIRE_TUBE_RADIUS = .024;
export const FRONT_AXLE_Z = .54, REAR_AXLE_Z = -.52;
export const HEAD_HEIGHT = .82, HEAD_Z = .40, GRIP_HALF_SPAN = .28;
const up = new Vector3(0, 1, 0);
const reach = 1.15; // incluye el giro de la dirección y el cabeceo en el sardinel
const skin = .003;
const sweepStep = .025; // menor que el diámetro del caucho o del puño

// Proyección de una rueda circular (ejes Y/Z y sección redonda de caucho) o del tubo del manubrio
// (segmento en X con extremos redondos). La rueda puede virar e inclinarse sin volverse una caja ancha.
class ContactPart {
  constructor(wheel) {
    this.wheel = wheel;
    this.center = new Vector3();
    this.up = new Vector3();
    this.along = new Vector3();
  }

  orient(rotation) {
    this.up.set(0, 1, 0).applyQuaternion(rotation);
    this.along.set(this.wheel ? 0 : 1, 0, this.wheel ? 1 : 0).applyQuaternion(rotation);
  }

  // Radio aparente sobre un eje, dados sus productos escalares con la vertical y el largo de la pieza.
  radius(vertical, along) {
    return (this.wheel ? WHEEL_RADIUS * Math.hypot(vertical, along) + TIRE_TUBE_RADIUS
      : GRIP_HALF_SPAN * Math.abs(along) + .016 * Math.sqrt(Math.max(0, 1 - along * along))) + skin;
  }

  overlap({ box, contactRadius }) {
    const { min, max } = box;
    const height = this.radius(this.up.y, this.along.y);
    if (this.center.y + height <= min.y || this.center.y - height >= max.y) return 0;
    const dx = this.center.x - (min.x + max.x) * .5, dz = this.center.z - (min.z + max.z) * .5;
    const hx = (max.x - min.x) * .5, hz = (max.z - min.z) * .5;
    const depthX = hx + this.radius(this.up.x, this.along.x) - Math.abs(dx);
    const depthZ = hz + this.radius(this.up.z, this.along.z) - Math.abs(dz);
    if (depthX <= 0 || depthZ <= 0) return 0;
    // La normal al eje largo distingue un poste al costado de la rueda de un poste en su camino.
    const length = Math.hypot(this.along.z, this.along.x);
    const nx = this.along.z / length, nz = -this.along.x / length;
    const side = this.radius(this.up.x * nx + this.up.z * nz, 0);
    if (contactRadius > 0) {
      // Un poste es redondo también al rozar la punta de la llanta o de un puño.
      const span = this.wheel ? WHEEL_RADIUS : GRIP_HALF_SPAN;
      const along = Math.max(-span, Math.min(span, -(dx * this.along.x + dz * this.along.z) / (length * length)));
      const cx = dx + along * this.along.x, cz = dz + along * this.along.z;
      const distance = Math.hypot(cx, cz);
      const sideDepth = contactRadius + side - Math.abs(dx * nx + dz * nz);
      if (distance < 1e-8) return Math.max(0, Math.min(depthX, depthZ, sideDepth));
      const axisX = cx / distance, axisZ = cz / distance;
      const radius = this.radius(this.up.x * axisX + this.up.z * axisZ, this.along.x * axisX + this.along.z * axisZ);
      return Math.max(0, Math.min(depthX, depthZ, sideDepth, contactRadius + radius - Math.abs(dx * axisX + dz * axisZ)));
    }
    return Math.max(0, Math.min(depthX, depthZ, hx * Math.abs(nx) + hz * Math.abs(nz) + side - Math.abs(dx * nx + dz * nz)));
  }
}

export class BicycleContact {
  constructor() {
    this.near = [];
    this.posts = [];
    this.depth = [];
    this.rear = new ContactPart(true);
    this.front = new ContactPart(true);
    this.bar = new ContactPart(false);
    this.frame = new Quaternion();
    this.fork = new Quaternion();
    this.rotation = new Quaternion();
    this.euler = new Euler();
    this.head = new Vector3();
    this.steering = {};
    this.slideStart = new Vector3();
    this.slideDelta = new Vector3();
    this.slideEnd = new Vector3();
  }

  pose(bike, x, y, z, yaw, steer, lean) {
    this.frame.setFromAxisAngle(up, yaw).multiply(
      this.rotation.setFromEuler(this.euler.set(bike.bikeBody.rotation.x, 0, lean)));
    this.fork.copy(this.frame).multiply(this.rotation.setFromAxisAngle(up, steer));
    this.head.set(0, HEAD_HEIGHT, HEAD_Z).applyQuaternion(this.frame);
    this.head.x += x; this.head.y += y + bike.bikeBody.position.y; this.head.z += z;
    this.rear.orient(this.frame);
    this.rear.center.set(0, WHEEL_RADIUS - HEAD_HEIGHT, REAR_AXLE_Z - HEAD_Z).applyQuaternion(this.frame).add(this.head);
    this.front.orient(this.fork);
    this.front.center.set(0, WHEEL_RADIUS - HEAD_HEIGHT, FRONT_AXLE_Z - HEAD_Z).applyQuaternion(this.fork).add(this.head);
    this.bar.orient(this.fork);
    this.bar.center.set(0, .08, .03).applyQuaternion(this.fork).add(this.head);
  }

  overlap(entry) {
    return Math.max(this.front.overlap(entry), this.rear.overlap(entry), this.bar.overlap(entry));
  }

  hasClearance() {
    for (let i = 0; i < this.near.length; i++) {
      const depth = this.overlap(this.near[i]);
      if (depth > 0 && depth >= this.depth[i] - 1e-8) return false;
    }
    return true;
  }

  checkPath(bike, from, to, yaw, collisions, dt) {
    if (!collisions?.queryStatic) return null;
    const x0 = Math.min(from.x, to.x) - reach, x1 = Math.max(from.x, to.x) + reach;
    const z0 = Math.min(from.z, to.z) - reach, z1 = Math.max(from.z, to.z) + reach;
    const near = collisions.queryStatic(x0, z0, x1, z1, this.near);
    const posts = collisions.queryFallObstacles?.(x0, z0, x1, z1, this.posts);
    let count = 0;
    const add = entry => {
      const { min, max } = entry.box;
      if (min.x < x1 && max.x > x0 && min.z < z1 && max.z > z0 && min.y < from.y + 1.2 && max.y > from.y + .14) this.near[count++] = entry;
    };
    for (const entry of near) add(entry);
    if (posts) for (const entry of posts) if (entry.contactRadius > 0) add(entry);
    this.near.length = count;
    if (!count) return null;

    this.pose(bike, from.x, from.y, from.z, yaw, bike.steerAngle, bike.bikeBody.rotation.z);
    for (let i = 0; i < count; i++) this.depth[i] = this.overlap(this.near[i]);
    return (x, z, angle) => {
      const rolling = Math.hypot(x - from.x, z - from.z) > .1 * dt;
      bike.rideSteering(dt, rolling, dt > 0 ? (angle - yaw) / dt : 0, this.steering);
      this.pose(bike, x, from.y, z, angle, this.steering.angle, this.steering.lean);
      if (!this.hasClearance()) return false;
      if (rolling || (!this.steering.angle && !this.steering.lean)) return true;
      // Al frenar contra la pared, los puños todavía se desplazan mientras se centra la horquilla.
      this.pose(bike, x, from.y, z, angle, 0, 0);
      return this.hasClearance();
    };
  }

  limit(bike, from, to, yaw, nextYaw, collisions, dt) {
    const dx = to.x - from.x, dz = to.z - from.z, turn = nextYaw - yaw;
    if (!dx && !dz && !turn) return nextYaw;
    const clear = this.checkPath(bike, from, to, yaw, collisions, dt);
    if (!clear) return nextYaw;
    const travel = Math.hypot(dx, dz);
    const free = travel ? clearFraction(travel, sweepStep, f => clear(from.x + dx * f, from.z + dz * f, yaw)) : 1;
    if (free < 1) {
      to.x = from.x + dx * free;
      to.z = from.z + dz * free;
      // Al rozar un muro en diagonal queda un tramo por recorrer sobre su cara. Verificar también
      // el cuerpo del ciclista en ese desvío: el paso original del jugador seguía otra trayectoria.
      if (dx && dz) for (const axis of ['x', 'z']) {
        let rest = (axis === 'x' ? dx : dz) * (1 - free);
        if (bike.rider?.radius && collisions.resolveMove) {
          this.slideStart.set(to.x, from.y, to.z);
          this.slideDelta.set(axis === 'x' ? rest : 0, 0, axis === 'z' ? rest : 0);
          collisions.resolveMove(this.slideStart, this.slideDelta, bike.rider.radius, this.slideEnd);
          const other = axis === 'x' ? 'z' : 'x';
          if (Math.abs(this.slideEnd[other] - to[other]) > 1e-7) continue;
          rest = this.slideEnd[axis] - to[axis];
        }
        to[axis] += rest * clearFraction(Math.abs(rest), sweepStep, f =>
          clear(to.x + (axis === 'x' ? rest * f : 0), to.z + (axis === 'z' ? rest * f : 0), yaw));
      }
    }
    return turn ? yaw + turn * clearFraction(Math.abs(turn) * reach, sweepStep, f => clear(to.x, to.z, yaw + turn * f)) : yaw;
  }
}
