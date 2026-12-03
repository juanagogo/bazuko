import { Vector3 } from 'three';
import { pathClear } from '../../entities/npc/room.js';

const BODY = .24;
const SEEK = 13;
const CLEAR = .82;

/** Del centro del andén al puesto, con espacio para el cuerpo y sin bancos, bolardos ni cambios de piso. */
function clearEntry(nav, collisions, entry, spot) {
  const n = Math.ceil(entry.distanceTo(spot) / .2);
  const point = new Vector3();
  for (let i = 0; i <= n; i++) {
    point.lerpVectors(entry, spot, i / n);
    if (!nav.isSidewalkAt(point) || Math.abs(nav.groundHeight(point.x, point.z) - spot.y) > .16) return false;
  }
  const x0 = Math.min(entry.x, spot.x) - BODY, x1 = Math.max(entry.x, spot.x) + BODY;
  const z0 = Math.min(entry.z, spot.z) - BODY, z1 = Math.max(entry.z, spot.z) + BODY;
  const boxes = collisions?.queryFallRoom?.(x0, z0, x1, z1, []) ?? [];
  return !boxes.some(({ box: { min, max } }) => max.y > spot.y + .12 && min.y < spot.y + 1.85 &&
    min.x < x1 && max.x > x0 && min.z < z1 && max.z > z0);
}

/** Dos bordes de la lona dibujada, un paso libre por delante y una o dos plazas separadas de la puerta. */
export function buildRainShelters(awnings, nav, collisions) {
  const places = [], tile = nav.tileSize;
  for (const [frontLeft, frontRight, , backLeft] of awnings) {
    const outward = frontLeft.clone().sub(backLeft).setY(0), depth = outward.length();
    // Las piezas que saca el local al andén llegan a .40 m del muro. Detrás y delante han de caber los hombros.
    if (depth < .96) continue;
    outward.divideScalar(depth);
    const wide = frontLeft.distanceTo(frontRight) >= 3.8;
    for (const along of wide ? [.22, .78] : [.25]) {
      const spot = new Vector3().lerpVectors(frontLeft, frontRight, along).addScaledVector(outward, -.27);
      spot.y = nav.groundHeight(spot.x, spot.z);
      if (!nav.isSidewalkAt(spot) || !nav.isSidewalkAt(spot.clone().addScaledVector(outward, 1))) continue;
      let entry = null, best = 2.8 ** 2;
      const tx = Math.round(spot.x / tile), tz = Math.round(spot.z / tile);
      for (let z = tz - 1; z <= tz + 1; z++) for (let x = tx - 1; x <= tx + 1; x++) {
        const node = nav.nodes[nav.grid[z]?.[x]];
        if (!node?.main || node.crossing || !node.neighbors.length) continue;
        const point = new Vector3(x * tile, nav.groundHeight(x * tile, z * tile), z * tile);
        const distance = point.distanceToSquared(spot);
        if (distance >= best || (point.x - spot.x) * outward.x + (point.z - spot.z) * outward.z < .14) continue;
        if (clearEntry(nav, collisions, point, spot)) { entry = point; best = distance; }
      }
      if (entry) places.push({ spot, entry, facing: Math.atan2(outward.x, outward.z), occupant: null });
    }
  }
  return places;
}

function busy(npc) {
  return npc._disposed || npc.isDead || npc.koState || npc.fleeTimer > 0 || npc.panicTimer > 0 ||
    npc.staggerTimer > 0 || npc.action || npc._counter || npc._witness || npc.talk || npc.deathResponse || npc.mind?.busy();
}

function crowded(slot, people, npc, player) {
  return (player && slot.spot.distanceToSquared(player) < CLEAR ** 2) || people.some(other =>
    other !== npc && slot.spot.distanceToSquared(other.position) < CLEAR ** 2);
}

function approach(npc, slot) {
  const nav = npc.navigation, node = nav.nodes[nav.nodeAt(npc.position.x, npc.position.z)];
  if (!node?.main || node.crossing) return null;
  const x = node.x * nav.tileSize, z = node.z * nav.tileSize;
  const start = new Vector3(x, nav.groundHeight(x, z), z);
  if (!pathClear(npc, npc.position.x, npc.position.z, x - npc.position.x, z - npc.position.z)) return null;
  const route = nav.routeTo(start, slot.entry);
  if (!route.length) return null;
  // routeTo incluye el punto exacto después de su baldosa. Aquí son el mismo centro.
  if (route.length > 1 && route.at(-2).equals(slot.entry)) route.pop();
  route[route.length - 1] = slot.entry;
  if (!route[0].equals(start)) route.unshift(start);
  let length = 0, previous = npc.position;
  for (const point of route) {
    length += previous.distanceTo(point);
    if (length > SEEK + 5 || !nav.isSidewalkAt(point)) return null;
    previous = point;
  }
  route.push(slot.spot);
  return route;
}

function release(slot, resume) {
  const npc = slot.occupant, visit = npc.walkVisit;
  slot.occupant = null;
  if (visit?.rainShelter !== slot) return;
  const atEntrance = npc.target === slot.spot || npc._atVisit();
  npc.walkVisit = null;
  if (npc.route !== visit.approach) return; // La mente ya eligió una ruta de huida, un rodeo o un auxilio.
  npc.target = null;
  npc.route = [];
  npc.routeIndex = 0;
  npc.wait = 0;
  if (!resume || busy(npc)) return;
  npc.stance = null;
  // Si ya salió de la red para entrar bajo la lona, desanda el tramo comprobado antes de retomar el paseo.
  if (atEntrance) {
    npc.route = npc.navigation.createRoute(slot.entry, npc.routeRandom);
    if (!npc.route.length) npc.route.push(slot.entry);
    npc.target = npc.route[0];
  }
}

/** Solo el aguacero invita a buscar techo. Quien ya llegó aguarda también durante la llovizna final. */
export function updateRainShelters(city, rain, player) {
  const heavy = rain >= .5, ended = rain <= .1;
  if (!heavy && !city._usingRainShelters) return;
  if (!ended && city.t < (city._nextShelterCheck ?? 0)) return;
  city._nextShelterCheck = city.t + 1;
  city._usingRainShelters = heavy;
  const people = city.npcs;
  for (const slot of city.rainShelters) {
    const npc = slot.occupant;
    if (!npc) continue;
    const visit = npc.walkVisit;
    if (ended || busy(npc) || !people.includes(npc) || visit?.rainShelter !== slot || npc.route !== visit.approach ||
        (!npc._atVisit() && (!npc.target || city.t >= visit.deadline || crowded(slot, people, npc, player)))) {
      release(slot, ended);
      npc._nextRainShelter = city.t + 5;
    } else city._usingRainShelters = true;
  }
  if (!heavy) return;
  for (const npc of people) {
    if (npc.person?.paraguas !== null || npc.walkVisit || busy(npc) || !npc.canStartVisit?.() || city.t < (npc._nextRainShelter ?? 0)) continue;
    const nearby = city.rainShelters.filter(slot => !slot.occupant && slot.spot.distanceToSquared(npc.position) <= SEEK ** 2);
    nearby.sort((a, b) => a.spot.distanceToSquared(npc.position) - b.spot.distanceToSquared(npc.position));
    for (const slot of nearby) {
      if (crowded(slot, people, npc, player) || !clearEntry(npc.navigation, npc.collisions, slot.entry, slot.spot)) continue;
      const route = approach(npc, slot);
      if (!route) continue;
      const stance = npc.person.style?.carry ? 'mirar-derecha' : 'cambiar-peso';
      npc.startVisit(slot.spot, route, { entry: slot.entry, stops: [slot.entry], facing: slot.facing, stance, wait: Infinity, sheltered: true });
      Object.assign(npc.walkVisit, { rainShelter: slot, approach: route, deadline: city.t + 40 });
      slot.occupant = npc;
      break;
    }
  }
}
