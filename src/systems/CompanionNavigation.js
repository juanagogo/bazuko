import * as THREE from 'three';

const RADIUS = .24;
const DX = [-1, 1, 0, 0], DZ = [0, 0, -1, 1];

/** Una cuadrícula compartida con el mapa; BFS solo al cambiar de destino, sin física extra. */
export class CompanionNavigation {
  constructor(district, collisions) {
    this.district = district;
    this.collisions = collisions;
    this.nearby = [];
    this.step = 2;
    this.width = district.map?.[0]?.length ?? 0;
    this.height = district.map?.length ?? 0;
    this.previous = new Int32Array(this.width * this.height);
    this.queue = new Int32Array(this.previous.length);
    this.walkable = new Uint8Array(this.previous.length);
    this.edges = new Uint8Array(this.previous.length);
    this.checked = new Uint8Array(this.previous.length);
    for (let z = 0; z < this.height; z++) for (let x = 0; x < this.width; x++) {
      this.walkable[z * this.width + x] = this.isOpen(x * this.step, z * this.step) ? 1 : 0;
    }
  }

  // Una consulta al índice de la ciudad por tramo, en lugar de recorrer todas las cajas cada 30 cm.
  _solids(ax, az, bx, bz) {
    return this.collisions?.queryStatic?.(Math.min(ax, bx) - RADIUS, Math.min(az, bz) - RADIUS,
      Math.max(ax, bx) + RADIUS, Math.max(az, bz) + RADIUS, this.nearby) ?? this.collisions?.colliders ?? this.nearby;
  }

  _free(x, z, solids) {
    if (!this.district.isWalkableAt(x, z)) return false;
    for (let i = 0; i < solids.length; i++) {
      const { min, max } = solids[i].box;
      if (x > min.x - RADIUS && x < max.x + RADIUS && z > min.z - RADIUS && z < max.z + RADIUS) return false;
    }
    return true;
  }

  isOpen(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    return this._free(x, z, this._solids(x, z, x, z));
  }

  clearLine(from, to) {
    if (!Number.isFinite(from.x + from.z + to.x + to.z)) return false;
    return this._clear(from.x, from.z, to.x, to.z);
  }

  _clear(ax, az, bx, bz) {
    const solids = this._solids(ax, az, bx, bz);
    const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / .3));
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      if (!this._free(ax + (bx - ax) * t, az + (bz - az) * t, solids)) return false;
    }
    return !this.collisions?.postBlocksGroundPath?.(ax, az, bx, bz, this.district.getGroundHeight?.(ax, az) ?? 0, RADIUS);
  }

  nearest(position) {
    let id = -1, best = Infinity;
    for (let i = 0; i < this.walkable.length; i++) {
      if (!this.walkable[i]) continue;
      const dx = (i % this.width) * this.step - position.x;
      const dz = Math.floor(i / this.width) * this.step - position.z;
      const d = dx * dx + dz * dz;
      if (d < best) { id = i; best = d; }
    }
    return id;
  }

  point(id) {
    const x = (id % this.width) * this.step, z = Math.floor(id / this.width) * this.step;
    return new THREE.Vector3(x, this.district.getGroundHeight?.(x, z) ?? 0, z);
  }

  route(from, to) {
    if (this.clearLine(from, to)) return [to.clone()];
    const start = this.nearest(from), target = this.nearest(to);
    if (start < 0 || target < 0) return [];
    const previous = this.previous, queue = this.queue;
    previous.fill(-1); previous[start] = start; queue[0] = start;
    let head = 0, tail = 1;
    while (head < tail && previous[target] < 0) {
      const id = queue[head++], x = id % this.width, z = Math.floor(id / this.width);
      for (let direction = 0; direction < 4; direction++) {
        const nx = x + DX[direction], nz = z + DZ[direction];
        if (nx < 0 || nz < 0 || nx >= this.width || nz >= this.height) continue;
        const next = nz * this.width + nx;
        if (!this.walkable[next] || previous[next] >= 0) continue;
        const bit = 1 << direction;
        if (!(this.checked[id] & bit)) {
          this.checked[id] |= bit;
          if (this._clear(x * this.step, z * this.step, nx * this.step, nz * this.step)) this.edges[id] |= bit;
        }
        if (!(this.edges[id] & bit)) continue;
        previous[next] = id; queue[tail++] = next;
      }
    }
    if (previous[target] < 0) return [];
    const route = [];
    for (let id = target; id !== start; id = previous[id]) route.push(this.point(id));
    route.push(this.point(start)); route.reverse();
    if (!this.clearLine(from, route[0])) return [];
    return route;
  }
}
