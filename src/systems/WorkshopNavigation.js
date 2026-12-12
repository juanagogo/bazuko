// Últimos metros del taller de Los Barrios. El patio no se convierte en vía de paso.
import { GAS_STATION, underGasCanopy } from '../world/bogota/GasStation.js';

const RADIUS = 7;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// El mapa y las partidas antiguas solo conservan nombre, icono y coordenadas.
// Una chincheta puesta a mano, incluso sobre el mismo lote, sigue siendo peatonal.
export function isWorkshop(district, to) {
  return !!district?.gasStation && (to.taller || to.name === 'Gasolinera') &&
    to.x === GAS_STATION.x && to.z === GAS_STATION.z;
}

export function underWorkshopRoof({ x, y = 0, z }) {
  return Math.abs(y) < 1.2 && underGasCanopy(x, z, y);
}

// Al norte el último recto queda entre las islas. Por el oriente se pasa entre
// las columnas (Z 106) y la tienda (Z 112), nunca por la base de los surtidores.
function entrance(east, sign, lane) {
  const road = [], turns = [];
  const bend = (x, z, dx, dz, nx, nz) => {
    turns.push({ index: road.length, right: dx * nz - dz * nx > 0 });
    for (let i = 0; i <= 8; i++) {
      const angle = i * Math.PI / 16;
      const along = RADIUS * Math.sin(angle), shift = RADIUS * (1 - Math.cos(angle));
      road.push({ x: x + dx * along + nx * shift, z: z + dz * along + nz * shift });
    }
  };
  if (east) {
    bend(lane, 109 - sign * RADIUS, 0, sign, -1, 0);
    bend(154 + RADIUS, 109, -1, 0, 0, -1);
  } else {
    bend(154 - sign * RADIUS, lane, sign, 0, 0, 1);
    road.push({ x: GAS_STATION.x, z: GAS_STATION.z });
  }
  let meters = 0;
  for (let i = road.length - 1; i > 0; i--) {
    meters += distance(road[i], road[i - 1]);
    for (const turn of turns) if (turn.index === i - 1) turn.remaining = meters;
  }
  // Último nodo de la red que permite llegar alineado al comienzo del giro.
  const entry = east ? { x: lane, z: road[0].z - sign * 6 } : { x: road[0].x - sign * 7, z: lane };
  return { road, turns, entry, east, sign };
}

const entrances = [entrance(false, 1, 82), entrance(false, -1, 76),
  entrance(true, 1, 170), entrance(true, -1, 176)];

// Al salir de la calzada el carro aún está girando. El margen se mide sobre
// la curva, no sobre la recta final. Se estrecha al pasar junto a la tienda.
function drivewayMargin({ x, y = 0, z }) {
  if (!(Math.abs(y) < 1.2)) return 0;
  if (z >= 85 && z <= 92.5 && x >= 149.5 && x <= 157) return 2.6;
  if (x >= 153 && x <= 167 && z >= 104 && z <= 111) {
    return 1.55 + Math.min(1.05, Math.max(0, x - GAS_STATION.x1) * .5);
  }
  return 0;
}

function closestSegment(from, { entry, road }, margin, heading) {
  let a = entry, best = Infinity, next = -1;
  for (let i = 0; i < road.length; i++) {
    const b = road[i], dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((from.x - a.x) * dx + (from.z - a.z) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(from.x - a.x - t * dx, from.z - a.z - t * dz);
    if (d < best && (!Number.isFinite(heading) ||
        Math.cos(heading) * dx - Math.sin(heading) * dz > .55 * Math.hypot(dx, dz))) {
      best = d;
      next = i;
    }
    a = b;
  }
  return best <= margin ? next : -1;
}

export function onDriveway(pos) {
  const margin = drivewayMargin(pos);
  return margin > 0 && entrances.some(access => closestSegment(pos, access, margin) >= 0);
}

// Si se marca ya dentro del acceso o durante el giro se enlaza con la parte que
// falta. No se pide dar la vuelta en el andén para recuperar un nodo de la calle.
function join(from, heading, access, margin) {
  const { road } = access;
  let next = closestSegment(from, access, margin, heading);
  if (next < 0) return null;
  while (next < road.length - 1 && distance(from, road[next]) < 2) next++;
  if (missedTurn(from, road[next], heading)) return null;
  return [{ x: from.x, z: from.z }, ...road.slice(next)];
}

export function missedTurn(a, b, heading) {
  if (!b || !Number.isFinite(heading)) return false;
  const dx = b.x - a.x, dz = b.z - a.z;
  return Math.cos(heading) * dx - Math.sin(heading) * dz < .5 * Math.hypot(dx, dz);
}

function clearAccess(roads, path, index) {
  const { terrain, collisions, parking } = roads;
  let y = terrain.getGroundHeight(path[index].x, path[index].z);
  for (let i = index + 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const floor = terrain.getGroundHeight(b.x, b.z);
    if (Math.abs(floor - y) > .35 || !parking.clear(a, b, false, collisions, y) ||
        collisions?.postBlocksGroundPath?.(a.x, a.z, b.x, b.z, y, roads.halfWidth)) return false;
    y = floor;
  }
  return true;
}

export function planWorkshop(roads, start, from, heading) {
  if (underWorkshopRoof(from)) return { road: [{ x: from.x, z: from.z }], turns: [] };
  const margin = start < 0 ? drivewayMargin(from) : 1.75;
  if (!margin || roads.turnRadius > RADIUS || roads.headroom >= 4.6) return null;
  let best = null, cost = Infinity;
  for (const access of entrances) {
    const { road, turns, entry, sign, east } = access;
    let path = join(from, heading, access, margin), index = 0;
    if (!path) {
      if (start < 0) continue;
      const i = roads._index(entry.x, entry.z);
      if (!(roads.cost[i] >= 0)) continue;
      const incoming = i - roads.previous[i];
      const forward = east ? Math.round(incoming / roads.width) : incoming - roads.width * Math.round(incoming / roads.width);
      if (i !== start && sign * forward < 0) continue;
      const delta = sign * (east ? roads.width : 1);
      path = roads.streetPath({ entry: i, delta, lane: road[0] }, start, from);
      index = path.length - 2;
      path.push(...road.slice(1));
    }
    if (!clearAccess(roads, path, index) || !roads._clearPath(path)) continue;
    let score = 0;
    for (let i = 1; i < path.length; i++) score += distance(path[i - 1], path[i]);
    // Si ya pasó la boca de entrada, favorecer otro acceso por delante.
    if (missedTurn(path[0], path[1], heading)) score += 35;
    if (score < cost) {
      cost = score;
      // La aproximación al taller empieza al salir de la última curva de calle.
      // Avisar antes puede mandar a la derecha en plena curva a la izquierda.
      const approach = index > 0 ? distance(path[index], path[index + 1]) : Infinity;
      best = { road: path, turns: [{ ...turns[0], approach }, ...turns.slice(1)] };
    }
  }
  return best;
}
