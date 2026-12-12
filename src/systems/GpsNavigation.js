// src/systems/GpsNavigation.js
// A pie usa A* con preferencia por andenes y cruces. En carro se enlaza
// la red vial con la misma ruta peatonal desde la calle del destino.
// La grilla incluye filas con Z negativa para la extensión del Portal del Centro.
import { DrivingNavigation } from './DrivingNavigation.js';
import { walkFromDoor } from './WalkingDeparture.js';
import { isWorkshop, missedTurn, onDriveway, underWorkshopRoof } from './WorkshopNavigation.js';

const SQRT2 = Math.SQRT2;
const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export const GPS_ARRIVAL_DISTANCE = 4;
export const GPS_OFF_ROUTE_DISTANCE = 6;
const REPLAN_INTERVAL = 1000;

export class GpsNavigation {
  /**
   * @param {{width: number, zMin: number, zMax: number, tileSize?: number, cost: (tx: number, tz: number) => number}} grid
   * `cost` devuelve el coste de pisar el tile (Infinity si no es transitable).
   * `barrier(ax, az, bx, bz)` (metros) prohíbe tramos que una grilla de 2 m no puede representar, como un muro delgado.
   * `aisleX(x, z)` (metros) corre el centro de un tile al único pasillo libre del lugar.
   * `destinationBarrier(to, from)` devuelve una barrera de acceso cuando ese destino necesita un paso concreto.
   */
  constructor({ width, zMin, zMax, tileSize = 2, cost, barrier = null, aisleX = null, destinationBarrier = null }) {
    this.tileSize = tileSize;
    this.barrier = barrier;
    this.aisleX = aisleX;
    this.destinationBarrier = destinationBarrier;
    this.width = width;
    this.zMin = zMin;
    this.height = zMax - zMin + 1;
    const size = this.width * this.height;
    this.cost = new Float32Array(size);
    for (let row = 0; row < this.height; row++) for (let x = 0; x < width; x++) {
      this.cost[row * width + x] = cost(x, row + zMin);
    }
    // Búfers reutilizados entre búsquedas; `stamp` evita limpiar los arreglos.
    this._g = new Float32Array(size);
    this._parent = new Int32Array(size);
    this._stamp = new Uint32Array(size);
    this._closed = new Uint32Array(size);
    this._search = 0;
    this._heap = new Int32Array(size * 8);
    this._heapF = new Float32Array(size * 8);

    this.waypoint = null;
    this.route = [];
    this.routeLength = 0;
    this._suffix = [];
    this._progress = 0;
    this._lastPlan = -Infinity;
    this.driving = false;
    this._resetWalk();
  }

  /** Las dos funciones se consultan bajo demanda. Sin destino no se prepara la red vial. */
  setVehicleSource(district, currentCar, parkedCars = null) {
    this._district = district;
    this._currentCar = currentCar;
    this._parkedCars = parkedCars;
    this._plannedCar = null;
    this._roads = null;
    this._roadOrigin = null;
  }

  _resetWalk() {
    this.toWorkshop = false;
    this.workshopTurns = null;
    this.dropOff = null;
    this.walkingRoute = [];
    this.walkingDistance = 0;
  }

  _index(tx, tz) {
    const row = tz - this.zMin;
    if (tx < 0 || tx >= this.width || row < 0 || row >= this.height) return -1;
    return row * this.width + tx;
  }

  costAt(x, z) {
    const i = this._index(Math.round(x / this.tileSize), Math.round(z / this.tileSize));
    return i < 0 ? Infinity : this.cost[i];
  }

  isRoutable(x, z) { return Number.isFinite(this.costAt(x, z)); }

  /** Tile transitable más cercano (en espiral), útil para destinos dentro de edificios. */
  _nearestOpen(x, z, maxRadius = 16, canUse = null) {
    const tx = Math.round(x / this.tileSize), tz = Math.round(z / this.tileSize);
    const open = i => i >= 0 && Number.isFinite(this.cost[i]) && (!canUse || canUse(this._point(i)));
    const direct = this._index(tx, tz);
    if (open(direct)) return direct;
    let best = -1, bestD = Infinity;
    for (let r = 1; r <= maxRadius && best < 0; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const i = this._index(tx + dx, tz + dz);
        if (!open(i)) continue;
        let d = dx * dx + dz * dz;
        if (canUse) {
          const p = this._point(i);
          d = (p.x - x) ** 2 + (p.z - z) ** 2;
        }
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    return best;
  }

  _point(i) {
    return this._cellPoint(i % this.width, Math.floor(i / this.width));
  }

  _cellPoint(col, row) {
    const x = col * this.tileSize, z = (row + this.zMin) * this.tileSize;
    return { x: this.aisleX ? this.aisleX(x, z) : x, z };
  }

  _blocked(a, b, destinationBarrier) {
    return !!(this.barrier?.(a.x, a.z, b.x, b.z) || destinationBarrier?.(a.x, a.z, b.x, b.z));
  }

  _push(size, node, f) {
    const heap = this._heap, heapF = this._heapF;
    let i = size;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heapF[parent] <= f) break;
      heap[i] = heap[parent]; heapF[i] = heapF[parent];
      i = parent;
    }
    heap[i] = node; heapF[i] = f;
  }

  _pop(size) {
    const heap = this._heap, heapF = this._heapF;
    const top = heap[0];
    const last = heap[size - 1], lastF = heapF[size - 1];
    let i = 0;
    const n = size - 1;
    while (true) {
      let child = 2 * i + 1;
      if (child >= n) break;
      if (child + 1 < n && heapF[child + 1] < heapF[child]) child++;
      if (heapF[child] >= lastF) break;
      heap[i] = heap[child]; heapF[i] = heapF[child];
      i = child;
    }
    heap[i] = last; heapF[i] = lastF;
    return top;
  }

  /** Ruta en coordenadas del mundo, o null si no hay camino a pie. */
  findPath(from, to) {
    // Un destino atendido a pie puede indicar el nodo que conecta con su punto exacto de atención.
    const access = to.access;
    if (access && !this.isRoutable(access.x, access.z)) return null;
    if (access && Math.hypot(to.x - from.x, to.z - from.z) < (to.arrivalDistance ?? 0)
      && this._acceptsArrival(to, from)) {
      return [{ x: from.x, z: from.z }, { x: to.x, z: to.z }];
    }
    const destinationBarrier = this.destinationBarrier?.(to, from);
    // Si el jugador quedó sobre una barrera escénica en una partida anterior, puede dar el primer paso para salir.
    const blocksSpawn = destinationBarrier?.(from.x, from.z, from.x, from.z);
    const canStart = destinationBarrier && (p => !destinationBarrier(p.x, p.z, p.x, p.z) &&
      (blocksSpawn || !destinationBarrier(from.x, from.z, p.x, p.z)));
    const end = access ?? to;
    const canEnd = destinationBarrier && (p => !destinationBarrier(p.x, p.z, end.x, end.z));
    const start = this._nearestOpen(from.x, from.z, 6, canStart);
    const goal = this._nearestOpen(end.x, end.z, 16, canEnd);
    if (start < 0 || goal < 0) return null;
    const width = this.width, cost = this.cost, g = this._g, parent = this._parent;
    const stamp = this._stamp, closed = this._closed;
    const search = ++this._search;
    const gx = goal % width, gz = Math.floor(goal / width);
    const h = (i) => {
      const dx = Math.abs((i % width) - gx), dz = Math.abs(Math.floor(i / width) - gz);
      return Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz);
    };
    stamp[start] = search; g[start] = 0; parent[start] = -1;
    let size = 0;
    this._push(size++, start, h(start));
    let found = false;
    while (size > 0) {
      const current = this._pop(size--);
      if (closed[current] === search) continue;
      closed[current] = search;
      if (current === goal) { found = true; break; }
      const cx = current % width, cz = Math.floor(current / width);
      for (const [dx, dz] of NEIGHBORS) {
        const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nx >= width || nz < 0 || nz >= this.height) continue;
        const next = nz * width + nx;
        const step = cost[next];
        if (!Number.isFinite(step) || closed[next] === search) continue;
        // Sin cortar esquinas de edificios en diagonal.
        if (dx && dz && (!Number.isFinite(cost[cz * width + nx]) || !Number.isFinite(cost[nz * width + cx]))) continue;
        if ((this.barrier || destinationBarrier) && this._blocked(this._cellPoint(cx, cz), this._cellPoint(nx, nz), destinationBarrier)) continue;
        const tentative = g[current] + step * (dx && dz ? SQRT2 : 1);
        if (stamp[next] === search && tentative >= g[next]) continue;
        stamp[next] = search; g[next] = tentative; parent[next] = current;
        if (size < this._heap.length) this._push(size++, next, tentative + h(next));
      }
    }
    if (!found) return null;
    const cells = [];
    for (let i = goal; i >= 0; i = parent[i]) cells.push(i);
    cells.reverse();
    const path = this._smooth(cells, destinationBarrier);
    if (destinationBarrier && Math.hypot(path[0].x - from.x, path[0].z - from.z) > .15) {
      path.unshift({ x: from.x, z: from.z });
    }
    if (access) path.push({ x: to.x, z: to.z });
    return path;
  }

  /**
   * Línea de visión sobre la grilla: cada tile atravesado debe pertenecer a la ruta
   * original o costar como mucho lo mismo que los tiles que el atajo omite.
   */
  _clear(a, b, maxCost, destinationBarrier) {
    const pa = this._point(a), pb = this._point(b);
    if (this._blocked(pa, pb, destinationBarrier)) return false;
    const steps = Math.ceil(Math.hypot(pb.x - pa.x, pb.z - pa.z) / (this.tileSize * .35));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const i = this._index(Math.round((pa.x + (pb.x - pa.x) * t) / this.tileSize),
        Math.round((pa.z + (pb.z - pa.z) * t) / this.tileSize));
      if (i < 0 || !(this.cost[i] <= maxCost || this._closed[i] === this._pathMark)) return false;
    }
    return true;
  }

  _smooth(cells, destinationBarrier) {
    if (cells.length <= 2) return cells.map(i => this._point(i));
    // `_closed` ya no se usa tras la búsqueda; marca las celdas de la ruta con un sello propio.
    this._pathMark = ++this._search;
    for (const i of cells) this._closed[i] = this._pathMark;
    const points = [this._point(cells[0])];
    let anchor = 0;
    while (anchor < cells.length - 1) {
      let next = anchor + 1, maxCost = 0;
      for (let j = anchor + 2; j < cells.length; j++) {
        const segmentMax = Math.max(maxCost, this.cost[cells[j - 1]]);
        if (!this._clear(cells[anchor], cells[j], segmentMax, destinationBarrier)) break;
        next = j; maxCost = segmentMax;
      }
      points.push(this._point(cells[next]));
      anchor = next;
    }
    return points;
  }

  /**
   * Fija un destino y calcula la ruta desde `from`.
   * @returns {boolean} true si hay ruta en el modo actual.
   */
  setWaypoint(waypoint, from, now = performance.now()) {
    if (!waypoint || !Number.isFinite(waypoint.x) || !Number.isFinite(waypoint.z)) return false;
    this.waypoint = { name: 'Punto marcado', icon: '📍', ...waypoint };
    // El marcador, la llegada y el guardado comparten el mismo punto accesible.
    // Un clic sobre un edificio dirige a la acera que utiliza el buscador de rutas.
    if (!waypoint.access && !this.isRoutable(waypoint.x, waypoint.z)) {
      const accessible = this._nearestOpen(waypoint.x, waypoint.z);
      if (accessible >= 0) Object.assign(this.waypoint, this._point(accessible));
    }
    return this._plan(from, now);
  }

  clear() {
    this.waypoint = null;
    this.route = [];
    this.routeLength = 0;
    this._suffix = [];
    this._progress = 0;
    this.driving = false;
    this._plannedCar = null;
    this._resetWalk();
  }

  _plan(from, now, occupancyUpdated = false) {
    this._lastPlan = now;
    this._roadOrigin = null;
    this._resetWalk();
    const car = this._currentCar?.();
    const leftCar = !car && this.driving ? this._plannedCar?.deref() : null;
    this.driving = !!car;
    this._plannedCar = car ? new WeakRef(car) : null;
    let path = null;
    if (this.driving && from) {
      this.toWorkshop = isWorkshop(this._district, this.waypoint);
      if (this._district?.tileTypeAt && !this._roads?.fits(car)) this._roads = new DrivingNavigation(this._district, this, car);
      if (!occupancyUpdated && this._parkedCars) this._roads?.parking.refresh(this._parkedCars(), car);
      this._nextParkingCheck = now + REPLAN_INTERVAL;
      this._roadOrigin = this._roads?.origin(from);
      const plan = this._roads?.plan(from, this.waypoint, this._roadOrigin, car.group?.rotation?.y);
      if (plan) {
        path = plan.road;
        if (this.toWorkshop) this.workshopTurns = plan.turns;
        else {
          this.dropOff = plan.stop;
          this.walkingRoute = plan.walk;
          this.walkingDistance = plan.meters;
        }
      }
    } else if (from) {
      path = this.findPath(from, this.waypoint);
      if (leftCar && path && this._roads) {
        const { parking, collisions } = this._roads;
        const barrier = this.destinationBarrier?.(this.waypoint, from);
        path = walkFromDoor(leftCar, from, path, (x, z, y) => {
          const point = { x, z };
          const ground = this._district.getMovementGroundHeight?.(x, z, y) ?? y;
          return Math.abs(ground - y) <= .35 && !this._blocked(point, point, barrier) &&
            parking.clear(point, point, true, collisions, ground) ? ground : null;
        });
      }
    }
    if (!path) {
      this.route = [];
      this.routeLength = 0;
      this._suffix = [];
      this._progress = 0;
      return false;
    }
    // Conserva la coordenada exacta cuando el destino está dentro de un tile transitable.
    const end = path[path.length - 1];
    if (!this.driving && Math.hypot(end.x - this.waypoint.x, end.z - this.waypoint.z) > .5 && this.isRoutable(this.waypoint.x, this.waypoint.z)) {
      path.push({ x: this.waypoint.x, z: this.waypoint.z });
    }
    this.route = path;
    this._suffix = new Array(path.length).fill(0);
    for (let i = path.length - 2; i >= 0; i--) {
      this._suffix[i] = this._suffix[i + 1] + Math.hypot(path[i + 1].x - path[i].x, path[i + 1].z - path[i].z);
    }
    this.routeLength = this._suffix[0] ?? 0;
    this._progress = 0;
    return true;
  }

  /** Distancia del jugador a la ruta y avance del tramo actual. */
  _track(pos) {
    const route = this.route;
    if (this.dropOff && (pos.x - this.dropOff.x) ** 2 + (pos.z - this.dropOff.z) ** 2 <= 1) {
      this._progress = route.length - 2;
      return 0;
    }
    let best = Infinity, bestSeg = this._progress;
    // Solo se busca hacia adelante para no retroceder en rutas que se cruzan.
    for (let i = this._progress; i < route.length - 1 && i < this._progress + 12; i++) {
      const a = route[i], b = route[i + 1];
      const vx = b.x - a.x, vz = b.z - a.z, len2 = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((pos.x - a.x) * vx + (pos.z - a.z) * vz) / len2));
      const d = Math.hypot(a.x + vx * t - pos.x, a.z + vz * t - pos.z);
      if (d < best - .01) { best = d; bestSeg = i; }
    }
    this._progress = bestSeg;
    return best;
  }

  /**
   * Avanza el GPS. Devuelve 'arrived' al llegar, 'replanned' al recalcular o null.
   */
  update(pos, now = performance.now()) {
    if (!this.waypoint || !pos) return null;
    const car = this._currentCar?.() ?? null;
    const arrived = car ? this.toWorkshop && underWorkshopRoof(pos)
      : Math.hypot(pos.x - this.waypoint.x, pos.z - this.waypoint.z) < (this.waypoint.arrivalDistance ?? GPS_ARRIVAL_DISTANCE)
        && this._acceptsArrival(this.waypoint, pos);
    if (arrived) {
      const reached = this.waypoint;
      this.clear();
      this.lastArrival = reached;
      return 'arrived';
    }
    if (!!car !== this.driving || (car && (this._plannedCar?.deref() !== car || (this._roads && !this._roads.fits(car))))) {
      this._plan(pos, now);
      return 'replanned';
    }
    // Una salida de la red o un cambio de piso no deben dejar una flecha
    // que lleve por la acera. En el mismo lugar sin salida, no reintentamos.
    if (this.driving) {
      // Un carro que se movió en otra cuadra no obliga a recalcular. Si antes
      // no había paso, una calle despejada sí permite volver a intentarlo.
      if (this._roads && this._parkedCars && now >= this._nextParkingCheck) {
        this._nextParkingCheck = now + REPLAN_INTERVAL;
        if (this._roads.parking.refresh(this._parkedCars(), car) &&
            (!this.route.length || !this._roads.stillClear(pos, this.route, this._progress, this.walkingRoute))) {
          this._plan(pos, now, true);
          return 'replanned';
        }
      }
      const origin = this._roads?.origin(pos);
      const access = this.toWorkshop && onDriveway(pos);
      if (!this.route.length && origin === this._roadOrigin && !access) return null;
      if ((origin < 0 && !access) || !this.route.length) {
        if ((origin < 0 && !access) || now - this._lastPlan >= REPLAN_INTERVAL) {
          this._plan(pos, now);
          return 'replanned';
        }
        return null;
      }
    }
    const off = this.route.length > 1 ? this._track(pos) : this.dropOff
      ? Math.hypot(pos.x - this.dropOff.x, pos.z - this.dropOff.z) : Infinity;
    // Una desviación de seis metros en la entrada ya podría atravesar un surtidor.
    const atEntrance = this.toWorkshop && this._suffix[this._progress + 1] <= 30 && this.remainingDistance(pos) <= 32;
    const missed = atEntrance && (off > 2 || missedTurn(this.route[this._progress], this.route[this._progress + 1], car.group?.rotation?.y));
    if ((off > GPS_OFF_ROUTE_DISTANCE || missed) && now - this._lastPlan >= REPLAN_INTERVAL) {
      this._plan(pos, now);
      return 'replanned';
    }
    return null;
  }

  _acceptsArrival(waypoint, position) {
    return typeof waypoint.acceptsArrival !== 'function' || waypoint.acceptsArrival(position);
  }

  /** Puntos que faltan, empezando por el jugador. */
  remainingRoute(pos) {
    if (!this.route.length) return [];
    return [{ x: pos.x, z: pos.z }, ...this.route.slice(this._progress + 1)];
  }

  remainingDistance(pos) {
    if (!this.waypoint) return 0;
    if (this.driving && !this.route.length) return null;
    const next = this.route[this._progress + 1];
    const target = this.dropOff ?? this.waypoint;
    if (!next) return Math.hypot(target.x - pos.x, target.z - pos.z);
    return Math.hypot(next.x - pos.x, next.z - pos.z) + this._suffix[this._progress + 1];
  }

  /** Metros a pie hasta `to`, medidos como remainingDistance tras setWaypoint; null si no hay camino. No toca el destino activo. */
  routeLengthTo(from, to) {
    const path = this.findPath(from, to);
    if (!path) return null;
    if (path.length < 2) {
      // Si el lugar no es transitable, el destino sería este mismo tile y no el interior del edificio.
      const end = this.isRoutable(to.x, to.z) ? to : path[0] ?? to;
      return Math.hypot(end.x - from.x, end.z - from.z);
    }
    let total = 0, prev = from;
    for (let i = 1; i < path.length; i++) {
      total += Math.hypot(path[i].x - prev.x, path[i].z - prev.z);
      prev = path[i];
    }
    const tail = Math.hypot(prev.x - to.x, prev.z - to.z);
    if (tail > .5 && this.isRoutable(to.x, to.z)) total += tail;
    return total;
  }

  /** Punto de la ruta a `ahead` metros del jugador, para indicar el giro siguiente. */
  lookAhead(pos, ahead = 10) {
    if (!this.waypoint || (this.driving && !this.route.length)) return null;
    const route = this.remainingRoute(pos);
    const target = this.dropOff ?? this.waypoint;
    if (route.length < 2) return { x: target.x, z: target.z };
    let left = ahead;
    for (let i = 0; i < route.length - 1; i++) {
      const a = route[i], b = route[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len >= left) { const t = left / (len || 1); return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }; }
      left -= len;
    }
    return route[route.length - 1];
  }

  serialize() {
    if (!this.waypoint) return null;
    const { x, z, name, icon } = this.waypoint;
    return { x, z, name, icon };
  }
}
