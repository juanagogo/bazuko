import * as THREE from 'three';
import { pedestrianContact } from './pedestrianContact.js';

const RADIUS = .24;
const DX = [-1, 1, 0, 0], DZ = [0, 0, -1, 1];

/** Una cuadrícula compartida con el mapa; BFS solo al cambiar de destino, sin física extra. */
export class CompanionNavigation {
  constructor(district, collisions) {
    this.district = district;
    this.collisions = collisions;
    this.nearby = [];
    this.probe = new THREE.Vector3();
    this.contact = {};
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

  // Las paredes se registran después de cargar el mapa y cambian al
  // construir. Recalcular solo las baldosas del patio y sus enlaces.
  setShelter(shelter) {
    const previous = this.shelter;
    this.shelter = shelter;
    const refresh = ({ x, z }) => {
      const x0 = Math.max(0, Math.floor((x - 6) / this.step)), x1 = Math.min(this.width - 1, Math.ceil((x + 6) / this.step));
      const z0 = Math.max(0, Math.floor((z - 6) / this.step)), z1 = Math.min(this.height - 1, Math.ceil((z + 6) / this.step));
      for (let v = z0; v <= z1; v++) for (let u = x0; u <= x1; u++) {
        const i = v * this.width + u;
        this.walkable[i] = this.isOpen(u * this.step, v * this.step) ? 1 : 0;
        this.checked[i] = this.edges[i] = 0;
      }
    };
    if (previous && (!shelter || !previous.center.equals(shelter.center))) refresh(previous.center);
    if (shelter) refresh(shelter.center);
  }

  // Una consulta al índice de la ciudad por tramo, en lugar de recorrer todas las cajas cada 30 cm.
  _solids(ax, az, bx, bz) {
    return this.collisions?.queryStatic?.(Math.min(ax, bx) - RADIUS, Math.min(az, bz) - RADIUS,
      Math.max(ax, bx) + RADIUS, Math.max(az, bz) + RADIUS, this.nearby) ?? this.collisions?.colliders ?? this.nearby;
  }

  _free(x, z, solids, swept = false) {
    if (!this.district.isWalkableAt(x, z)) return false;
    for (let i = 0; i < solids.length; i++) {
      const { min, max } = solids[i].box;
      if (x > min.x - RADIUS && x < max.x + RADIUS && z > min.z - RADIUS && z < max.z + RADIUS) {
        // La caja global de una pared diagonal puede tapar el hueco real.
        if (!solids[i].cambuche || (!swept && pedestrianContact(this.probe.set(x, min.y, z), 0, 0, RADIUS, solids[i], this.contact))) return false;
      }
    }
    return true;
  }

  isOpen(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    if (this.shelter && !this.shelter.open(x, z)) return false;
    return this._free(x, z, this._solids(x, z, x, z));
  }

  clearLine(from, to) {
    if (!Number.isFinite(from.x + from.z + to.x + to.z)) return false;
    return this._clear(from.x, from.z, to.x, to.z);
  }

  _clear(ax, az, bx, bz) {
    const solids = this._solids(ax, az, bx, bz);
    const dx = bx - ax, dz = bz - az;
    for (const e of solids) if (e.cambuche &&
        pedestrianContact(this.probe.set(ax, e.box.min.y, az), dx, dz, RADIUS, e, this.contact) &&
        (this.contact.time > 0 || dx * this.contact.nx + dz * this.contact.nz < 0)) return false;
    // Si se acaba de construir alrededor del perro puede salir del
    // cartón, respetando las paredes reales durante todo el trayecto.
    let exiting = true;
    const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / .3));
    for (let i = 0; i <= count; i++) {
      const t = i / count, x = ax + dx * t, z = az + dz * t;
      if (this.shelter) {
        if (this.shelter.open(x, z)) exiting = false;
        else if (!exiting) return false;
      }
      if (!this._free(x, z, solids, true)) return false;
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
    // El nodo más cercano puede estar detrás de un bulto. En ese caso
    // tomar el siguiente solo si se llega a él sin cruzar el obstáculo.
    if (!this.clearLine(from, route[0])) {
      if (route.length < 2 || !this.clearLine(from, route[1])) return [];
      route.shift();
    }
    return route;
  }
}
