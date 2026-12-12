// Red local de conducción. Los circuitos de tráfico son una preferencia de
// carril y sentido. El jugador también puede girar a la izquierda o tomar
// calles que la flota no recorre, por ejemplo entre el centro y La Candelaria.
import { PORTAL_LANES, TERMINAL } from '../world/bogota/TransitTerminal.js';
import { MandosCarro } from './MandosCarro.js';
import { ParkedNavigation, STEPS } from './ParkedNavigation.js';
import { planWorkshop } from './WorkshopNavigation.js';

const WALK_WEIGHT = 7;
const MAX_WALKS = 4;
const MAX_STOPS = 24;
const ROLL = .75; // últimos centímetros paralelos al andén
const CROSSING = Math.fround(1.3); // coste de una cebra en el plano peatonal
const TURN = 3.2; // radio de los circuitos del tráfico de Bogotá
const length = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const halfLength = car => (car.length ?? 4.4) / 2;
const margin = car => (car.width ?? 1.85) / 2 + .12;
const headroom = car => (car.vehicle?.height ?? car.height ?? 1.65) + .12;
const wheelbase = car => car.vehicle?.wheelbase ?? halfLength(car) * 1.2;

export class DrivingNavigation {
  constructor(district, gps, car) {
    this.gps = gps;
    this.size = gps.tileSize;
    this.width = gps.width;
    this.halfLength = halfLength(car);
    this.halfWidth = margin(car);
    this.headroom = headroom(car);
    this.wheelbase = wheelbase(car);
    // A 3 m/s, con el mismo tope de volante del jugador. Para el cambio
    // lateral 10t³ − 15t⁴ + 6t⁵ la segunda derivada máxima es menor que 6.
    const steer = new MandosCarro(this.wheelbase).actualizar(1, 3, 0, 1, false).giro;
    this.shift = Math.min(this.size, 1.5 * this.size - this.halfWidth);
    const radius = this.wheelbase / Math.tan(steer);
    this.turnRadius = radius;
    // El eje delantero llega antes al borde. Reservamos además espacio para
    // enderezar las ruedas sin montar la banda exterior en el sardinel.
    this.span = Math.ceil(Math.max(Math.sqrt(6 * this.shift * radius), 4.5 * this.wheelbase));
    this.lead = Math.ceil((this.span + ROLL + TURN) / this.size);
    this.terrain = district;
    this.collisions = district._navigationCollisions ?? district._collisions;
    const n = gps.width * gps.height;
    this.streets = new Uint8Array(n);
    this.floor = new Float32Array(n);
    this.open = new Uint8Array(n);
    this.lane = new Uint8Array(n);
    this.stops = [];
    this.cost = new Int32Array(n);
    this.previous = new Int32Array(n);
    this.buckets = Array.from({ length: 32 }, () => []);
    this.parking = new ParkedNavigation(this);
    this._build(district);
  }

  // Conserva medidas y calzadas, nunca el vehículo ni sus recursos gráficos.
  fits(car) {
    return this.halfLength === halfLength(car) && this.halfWidth === margin(car) &&
      this.headroom === headroom(car) && this.wheelbase === wheelbase(car);
  }

  _point(i) {
    return { x: (i % this.width) * this.size, z: (Math.floor(i / this.width) + this.gps.zMin) * this.size };
  }

  _index(x, z) {
    return this.gps._index(Math.round(x / this.size), Math.round(z / this.size));
  }

  _build(district) {
    const { gps, size, width: w, streets, open, floor } = this;
    for (let row = 0; row < gps.height; row++) {
      const tz = row + gps.zMin, z = tz * size;
      for (let tx = 0; tx < w; tx++) {
        if (district.tileTypeAt(tx, tz) !== 'road') continue;
        const x = tx * size, i = row * w + tx;
        // Al norte el mapa a pie también llama calzada a los carriles exclusivos.
        if (tz < 0 && (z < TERMINAL.z0 + 4 || !PORTAL_LANES.some(([a, b]) => x >= a && x <= b))) continue;
        // La cota útil es la de la calle bajo el viaducto. Nunca enlazamos
        // dos pisos porque sus proyecciones coincidan en el mapa.
        const y = district._streetHeight?.(x, z) ?? district.getMovementGroundHeight?.(x, z, 0) ?? 0;
        if (!Number.isFinite(y) || district.getWaterInfo?.(x, z) || district._viaductOpening?.(x, z) < this.headroom) continue;
        floor[i] = y;
        streets[i] = 1;
      }
    }
    // El centro del carro necesita un margen a ambos lados de la calzada.
    for (let i = 0; i < open.length; i++) {
      if (streets[i] && i % w > 0 && i % w < w - 1 && streets[i - w] && streets[i + w] && streets[i - 1] && streets[i + 1]) open[i] = 1;
    }
    // Las cajas fijas ya distinguen alturas. Los semáforos, el B12 y los
    // carros que pasan no cierran una calle ni invalidan rutas por fotograma.
    const margin = this.halfWidth;
    for (const { box: { min, max } } of this.collisions?.colliders ?? []) {
      const left = Math.max(0, Math.ceil((min.x - margin) / size));
      const right = Math.min(w - 1, Math.floor((max.x + margin) / size));
      const top = Math.max(0, Math.ceil((min.z - margin) / size) - gps.zMin);
      const bottom = Math.min(gps.height - 1, Math.floor((max.z + margin) / size) - gps.zMin);
      for (let row = top; row <= bottom; row++) for (let x = left; x <= right; x++) {
        const i = row * w + x;
        if (max.y > floor[i] + .08 && min.y < floor[i] + this.headroom) streets[i] = open[i] = 0;
      }
    }
    this._lanes(district);
    for (let i = 0; i < open.length; i++) {
      if (!open[i]) continue;
      // En calles sin tráfico ambiental, el carril derecho se deduce del
      // sardinel. Las calles angostas no comparten el ancho de las avenidas.
      if (!this.lane[i]) {
        if (!streets[i - 2]) this.lane[i] |= 2;
        if (!streets[i + 2]) this.lane[i] |= 8;
        if (!streets[i - 2 * w]) this.lane[i] |= 4;
        if (!streets[i + 2 * w]) this.lane[i] |= 1;
      }
      if (gps.cost[i] === CROSSING || !Number.isFinite(gps.cost[i])) continue;
      // Sitio junto a un borde, con un tramo recto para detener el carro.
      // En medio del cruce hay calzada en las cuatro direcciones.
      for (const side of [-1, 1, -w, w]) {
        if (streets[i + 2 * side]) continue;
        const along = Math.abs(side) === 1 ? w : 1;
        if (!this._canStop(i, along, side)) continue;
        const lane = this._point(i), curb = this._point(i + side);
        const point = { x: lane.x + (curb.x - lane.x) * this.shift / size,
          z: lane.z + (curb.z - lane.z) * this.shift / size };
        this.stops.push({ i, along, lane, point, estimate: Infinity });
      }
    }
  }

  _canStop(i, along, side) {
    // Ni el capó ni el baúl deben alcanzar la cebra o la boca de un cruce.
    const reach = Math.floor((this.halfLength + .65) / this.size + .5);
    for (let k = -reach; k <= reach; k++) {
      const j = i + k * along;
      if (!this.open[j] || !this.streets[j + side] || this.streets[j + 2 * side] ||
          this.gps.cost[j] === CROSSING || this.gps.cost[j + side] === CROSSING) return false;
    }
    return Number.isFinite(this.gps.cost[i + side]) && Math.abs(this.floor[i] - this.floor[i + side]) < .35;
  }

  _lanes(district) {
    const routes = district.getTrafficRoutes?.() ?? [];
    for (const route of routes.alternatives ?? routes) {
      for (const s of route.segments) {
        if (s.radius) continue;
        const bit = s.dx > 0 ? 1 : s.dz > 0 ? 2 : s.dx < 0 ? 4 : 8;
        for (let d = 0; d <= s.length; d += this.size) {
          const i = this._index(s.x + d * s.dx, s.z + d * s.dz);
          if (this.open[i]) this.lane[i] |= bit;
        }
      }
    }
  }

  // Se puede arrancar estacionado contra el sardinel. Solo se enlaza con
  // un punto vecino de la misma calzada, sin saltar muros ni subir al tablero.
  origin(pos) {
    if (pos.z < 0 && !PORTAL_LANES.some(([a, b]) => pos.x >= a && pos.x <= b)) return -1;
    const i = this._index(pos.x, pos.z);
    if (!this.streets[i]) return -1;
    if (this.open[i]) return Math.abs((pos.y ?? this.floor[i]) - this.floor[i]) < .8 ? i : -1;
    const w = this.width;
    let best = -1, distance = this.size * 1.6;
    for (const j of [i - 1, i + 1, i - w, i + w]) {
      if (!this.open[j] || Math.abs((pos.y ?? this.floor[j]) - this.floor[j]) >= .8) continue;
      const d = length(pos, this._point(j));
      if (d < distance) { best = j; distance = d; }
    }
    return best;
  }

  // Dijkstra con costes enteros acotados. Las 32 colas se reutilizan en
  // anillo porque el paso más caro cuesta 21. Una pasada alcanza todas las
  // posibles bajadas, sin repetir la búsqueda por cada calle del destino.
  _drive(start) {
    const { width: w, cost, previous, buckets, open, floor, lane } = this;
    cost.fill(-1);
    cost[start] = 0;
    previous[start] = -1;
    buckets[0].push(start);
    let queued = 1, distance = 0;
    const grade = this.size * .35;
    while (queued) {
      const bucket = buckets[distance % buckets.length];
      if (!bucket.length) { distance++; continue; }
      const at = bucket.pop();
      queued--;
      if (distance !== cost[at]) continue;
      const incoming = at - previous[at];
      for (let k = 0; k < STEPS.length; k++) {
        const dx = STEPS[k][0], dz = STEPS[k][1], delta = dx + dz * w;
        const next = at + delta;
        if (!open[next] || (this.parking.blocked[at] & (1 << k)) || Math.abs(floor[at] - floor[next]) > grade) continue;
        if (k >= 4 && (!open[at + dx] || !open[at + dz * w] ||
          Math.abs(floor[at] - floor[at + dx]) > grade || Math.abs(floor[at] - floor[at + dz * w]) > grade)) continue;
        const steering = at !== start && incoming !== delta ? 3 : 0;
        const against = lane[next] && !(lane[next] & (1 << k));
        const step = k >= 4 ? 16 : against ? 18 : lane[next] ? 10 : 12;
        const score = distance + steering + step;
        if (cost[next] >= 0 && cost[next] <= score) continue;
        cost[next] = score;
        previous[next] = at;
        buckets[score % buckets.length].push(next);
        queued++;
      }
    }
  }

  _estimate(stop, start, from, goal) {
    const { i, along, point } = stop;
    const { cost, width, size, lead, previous } = this;
    stop.estimate = Infinity;
    if (cost[i] < 0) return;
    // Si ya está en el lugar, no pedir una vuelta a la manzana para parquear.
    if (i === start && (length(point, from) < .6 || length(goal, from) < .6)) {
      stop.entry = start;
      stop.delta = 0;
      stop.estimate = length(goal, from) * WALK_WEIGHT;
      return;
    }
    for (const sign of [-1, 1]) {
      const delta = along * sign;
      const entry = i - delta * lead;
      if (!(cost[entry] >= 0)) continue;
      // Debe quedar espacio para alinearse sin regresar en reversa.
      const incoming = entry - previous[entry];
      const forward = along === 1 ? incoming - width * Math.round(incoming / width) : Math.round(incoming / width);
      if (entry !== start && forward * sign < 0) continue;
      const bit = sign > 0 ? (along === 1 ? 1 : 2) : (along === 1 ? 4 : 8);
      let drive = cost[entry];
      for (let j = entry; j !== i; j += delta) {
        if (!this.open[j] || Math.abs(this.floor[j] - this.floor[j + delta]) > size * .35 ||
            (this.parking.blocked[j] & bit)) { drive = Infinity; break; }
        drive += this.lane[j] && !(this.lane[j] & bit) ? 18 : 10;
      }
      const score = drive * size / 10 + WALK_WEIGHT * length(goal, point);
      if (score < stop.estimate) {
        stop.entry = entry;
        stop.delta = delta;
        stop.estimate = score;
      }
    }
  }

  _doors(point, along) {
    // CarjackSystem.exit prueba ambos costados a medio ancho más 70 cm.
    const distance = this.halfWidth - .12 + .7;
    const y = this.floor[this._index(point.x, point.z)];
    for (const d of [-distance, distance]) {
      const door = { x: point.x + (along === 1 ? 0 : d), z: point.z + (along === 1 ? d : 0) };
      const floor = this.terrain.getMovementGroundHeight?.(door.x, door.z, y) ?? y;
      if (!Number.isFinite(floor) || Math.abs(y - floor) > .35 || this.terrain.getWaterInfo?.(door.x, door.z) ||
          !this.parking.clear(point, door, true, this.collisions, floor) ||
          this.collisions?.postBlocksGroundPath?.(point.x, point.z, door.x, door.z, floor)) return false;
    }
    return true;
  }

  _clearPath(points, pedestrian = false) {
    for (let i = 1; i < points.length; i++) {
      if (!this.parking.clear(points[i - 1], points[i], pedestrian)) return false;
    }
    return true;
  }

  stillClear(pos, route, index, walk) {
    return (!walk.length || this._doors(route.at(-1), this.exitAlong)) &&
      this._clearPath([pos, ...route.slice(index + 1)]) && this._clearPath(walk, true);
  }

  _dropOff(to, start, from) {
    const { gps } = this;
    const goal = to.access ?? to;
    for (const stop of this.stops) this._estimate(stop, start, from, goal);
    let best = null, walks = 0;
    for (let n = 0; n < MAX_STOPS && walks < MAX_WALKS; n++) {
      let option = null, low = best?.score ?? Infinity;
      for (const stop of this.stops) if (stop.estimate < low) { option = stop; low = stop.estimate; }
      if (!option) break;
      option.estimate = Infinity;
      const stop = option.delta ? { ...option.point } : { x: from.x, z: from.z };
      if (!this._doors(stop, option.along)) continue;
      const road = this._approach(option, start, from, stop);
      if (!road || !this._clearPath(road)) continue;
      walks++;
      const walk = gps.findPath(stop, to);
      if (!walk) continue;
      if (length(walk[0], stop) > .01) walk.unshift(stop);
      const end = walk.at(-1);
      if (length(to, end) > 1e-6 && gps.isRoutable(to.x, to.z)) walk.push({ x: to.x, z: to.z });
      if (!this._clearPath(walk, true)) continue;
      let meters = 0;
      for (let i = 1; i < walk.length; i++) meters += length(walk[i - 1], walk[i]);
      const score = low + (meters - length(goal, stop)) * WALK_WEIGHT;
      if (!best || score < best.score) best = { road, stop, along: option.along, walk, meters, score };
    }
    return best;
  }

  _turns(path) {
    if (path.length < 3) return path;
    const result = [path[0]];
    for (let i = 1; i < path.length - 1; i++) {
      const p = path[i], a = path[i - 1], b = path[i + 1];
      const before = length(a, p), after = length(b, p);
      const trim = Math.min(TURN, .45 * before, .45 * after);
      // Canaliza el giro dentro del cruce. Cada recorte es más corto que
      // medio tramo, así dos giros seguidos no se pisan en una glorieta.
      if (trim < .5) { result.push(p); continue; }
      const enter = { x: p.x + (a.x - p.x) * trim / before, z: p.z + (a.z - p.z) * trim / before };
      const leave = { x: p.x + (b.x - p.x) * trim / after, z: p.z + (b.z - p.z) * trim / after };
      const middle = { x: (enter.x + 2 * p.x + leave.x) / 4, z: (enter.z + 2 * p.z + leave.z) / 4 };
      if (this._clear(enter, middle) && this._clear(middle, leave)) result.push(enter, middle, leave);
      else result.push(p);
    }
    result.push(path.at(-1));
    return result;
  }

  _clear(a, b) {
    if (!this.parking.clear(a, b)) return false;
    const steps = Math.ceil(length(a, b) / (this.size * .2));
    let previous = this._index(a.x, a.z);
    if (!this.open[previous]) return false;
    for (let j = 1; j <= steps; j++) {
      const i = this._index(a.x + (b.x - a.x) * j / steps, a.z + (b.z - a.z) * j / steps);
      if (!this.open[i] || Math.abs(this.floor[i] - this.floor[previous]) > this.size * .35) return false;
      previous = i;
    }
    return true;
  }

  /** Reconstruye el tramo por la calzada hasta el inicio de la maniobra final. */
  streetPath({ entry, delta, lane }, start, from) {
    const road = [lane];
    if (entry === start || entry - this.previous[entry] !== delta) road.push(this._point(entry));
    // Solo se compactan tramos colineales. El suavizado del peatón podría
    // unir dos extremos de una curva cruzando un sardinel o un separador.
    for (let i = entry; i !== start;) {
      const previous = this.previous[i];
      if (previous === start || i - previous !== previous - this.previous[previous]) road.push(this._point(previous));
      i = previous;
    }
    if (length(road.at(-1), from) > .01) {
      // El origen puede estar unos centímetros delante del centro del
      // primer tile. Conectarlo hacia atrás dibujaría un giro en U espurio.
      if (road.length > 1 && this._clear(from, road.at(-2))) road.pop();
      road.push({ x: from.x, z: from.z });
    }
    return this._turns(road.reverse());
  }

  _approach(option, start, from, stop) {
    const { delta, lane, along } = option;
    if (!delta) return [stop];
    const path = this.streetPath(option, start, from);
    path.pop();
    // Se entra de frente, con el coche paralelo al andén al principio y al
    // final. Los dos extremos también tienen curvatura nula.
    const dx = along === 1 ? Math.sign(delta) : 0, dz = along === 1 ? 0 : Math.sign(delta);
    for (let i = 0; i <= this.span; i++) {
      const t = i / this.span, shift = t ** 3 * (10 - 15 * t + 6 * t * t);
      const ahead = this.span + ROLL - i;
      const p = { x: lane.x - dx * ahead + (stop.x - lane.x) * shift,
        z: lane.z - dz * ahead + (stop.z - lane.z) * shift };
      const cell = this._index(p.x, p.z);
      if (!this.streets[cell] || !this.parking.clear(path.at(-1), p, false, this.collisions)) return null;
      path.push(p);
    }
    if (!this.parking.clear(path.at(-1), stop, false, this.collisions)) return null;
    path.push(stop);
    return path;
  }

  plan(from, to, start, heading) {
    if (start >= 0) this._drive(start);
    if (this.gps.toWorkshop) return planWorkshop(this, start, from, heading);
    if (start < 0) return null;
    const exit = this._dropOff(to, start, from);
    this.exitAlong = exit?.along;
    return exit;
  }
}
