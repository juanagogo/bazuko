import { Box3 } from 'three';
import { OrientedBox, horizontalBoxDepth } from '../utils/OrientedBox.js';

export const STEPS = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];

// En cada segmento el carro barre una caja alargada en el sentido de la marcha.
// Incluye las esquinas de la trompa al cambiar de carril y distingue el piso.
function sweep(dx, dz, length, width, height, shape = new OrientedBox()) {
  shape.halfSize.set(length + Math.hypot(dx, dz) / 2, height / 2, width);
  shape.setYaw(Math.atan2(-dz, dx));
  return shape;
}

// Se consulta al planear o si se movió un estacionado. Nunca se conservan
// referencias a los carros, ni se escribe la ocupación en el mapa del barrio.
export class ParkedNavigation {
  constructor(roads) {
    this.roads = roads;
    this.cars = [];
    this.blocked = new Uint8Array(roads.open.length);
    this.bounds = new Box3();
    this.body = new OrientedBox();
    this.edges = STEPS.map(([dx, dz]) => sweep(dx * roads.size, dz * roads.size,
      roads.halfLength + .12, roads.halfWidth, roads.headroom));
  }

  refresh(cars, own) {
    let count = 0, changed = false;
    for (const car of cars ?? []) {
      if (!car || car === own || car.traffic || car._disposed || car.active === false) continue;
      const p = car.position, yaw = car.group?.rotation?.y ?? 0;
      if (!Number.isFinite(p?.x) || !Number.isFinite(p.z) || !Number.isFinite(yaw)) continue;
      const y = p.y ?? 0, l = car.length ?? 4.4, w = car.width ?? 1.85;
      const h = car.vehicle?.height ?? car.height ?? 1.65;
      const entry = this.cars[count++] ??= { box: new Box3(), obb: new OrientedBox() };
      if (entry.x === p.x && entry.y === y && entry.z === p.z && entry.yaw === yaw &&
          entry.l === l && entry.w === w && entry.h === h) continue;
      changed = true;
      Object.assign(entry, { x: p.x, y, z: p.z, yaw, l, w, h });
      entry.obb.center.set(p.x, y + h / 2, p.z);
      entry.obb.halfSize.set(l / 2, h / 2, w / 2);
      entry.obb.setYaw(yaw);
      entry.obb.getBounds(entry.box);
    }
    if (!changed && count === this.cars.length) return false;
    this.cars.length = count;
    this.blocked.fill(0);
    for (const entry of this.cars) this._mark(entry);
    return true;
  }

  _mark(entry) {
    const { width, size, gps, halfLength, halfWidth, open, floor } = this.roads;
    const { min, max } = entry.box;
    const pad = Math.hypot(halfLength + .12, halfWidth) + size;
    const x0 = Math.max(0, Math.ceil((min.x - pad) / size));
    const x1 = Math.min(width - 1, Math.floor((max.x + pad) / size));
    const z0 = Math.max(gps.zMin, Math.ceil((min.z - pad) / size));
    const z1 = Math.min(gps.zMin + gps.height - 1, Math.floor((max.z + pad) / size));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const i = gps._index(x, z);
      if (!open[i]) continue;
      for (let k = 0; k < STEPS.length; k++) {
        const [dx, dz] = STEPS[k];
        const j = i + dx + dz * width;
        if (!open[j]) continue;
        const body = this.edges[k];
        body.center.set((x + dx / 2) * size, (floor[i] + floor[j]) / 2 + body.halfSize.y, (z + dz / 2) * size);
        body.getBounds(this.bounds);
        if (horizontalBoxDepth(body, this.bounds, entry) > 0) this.blocked[i] |= 1 << k;
      }
    }
  }

  // También sirve para comprobar el arrime al sardinel, las puertas y el
  // primer trecho a pie. Las cajas fijas solo se consultan para la maniobra.
  clear(a, b, pedestrian = false, collisions = null, ground = null) {
    if (!this.cars.length && !collisions) return true;
    const { halfLength, halfWidth, headroom } = this.roads;
    const body = sweep(b.x - a.x, b.z - a.z, pedestrian ? .4 : halfLength + .12,
      pedestrian ? .4 : halfWidth, pedestrian ? 1.8 : headroom, this.body);
    const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
    const y = ground ?? this.roads.floor[this.roads._index(x, z)] ?? 0;
    body.center.set(x, y + body.halfSize.y, z);
    const bounds = body.getBounds(this.bounds);
    for (const car of this.cars) if (horizontalBoxDepth(body, bounds, car) > 0) return false;
    if (collisions) {
      const { min, max } = bounds;
      const nearby = collisions.queryStatic?.(min.x, min.z, max.x, max.z, []) ?? collisions.colliders;
      for (const entry of nearby) if (horizontalBoxDepth(body, bounds, entry) > 0) return false;
    }
    return true;
  }
}
