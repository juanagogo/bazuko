import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, test } from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCity, loadTree } from '../tools/peatones/montaje.mjs';
import { canSee, SENSES } from '../src/entities/npc/perception.js';
import { REACT } from '../src/entities/npc/awareness.js';
import { sightClear, solidAt } from '../src/entities/npc/room.js';

// El corrillo en la ciudad montada como el juego (Bogotá, sus NPC, el tráfico), con semilla fija: una pelea a puños del
// jugador donde más gente anda junta mirones de verdad, sin poner a nadie a mano, y una en una calle sola sigue sola.
// Las reglas, una por una, van en tests/npc-corrillo.test.js.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const realRandom = Math.random, realNow = performance.now;
globalThis.window = new EventTarget();
let clock = 0;
performance.now = () => clock;
after(() => { Math.random = realRandom; performance.now = realNow; });
const tree = await loadTree(root);
const { THREE } = tree;
const DT = 1 / 60;

/** La ciudad de `seed`, andando: `step(segundos, cadaCuadro)` corre cuadros como el juego, con el jugador en `player`. */
async function cityOf(seed) {
  const { city, traffic, collisions, random } = await buildCity(tree, seed);
  const initialState = random.state;
  const player = new THREE.Vector3(112.98, 0, 97.84);
  const camera = new THREE.PerspectiveCamera(55, 1280 / 800, .1, 300);
  const step = (seconds, each = () => {}) => {
    for (let frame = Math.round(seconds / DT); frame > 0; frame--) {
      clock += DT * 1000;
      player.y = city.getMovementGroundHeight(player.x, player.z, 0);
      camera.position.set(player.x - 4, player.y + 3, player.z + 4);
      camera.lookAt(player.x, player.y + 1.4, player.z);
      camera.updateMatrixWorld();
      each();
      city.update(DT, player, camera, traffic.vehicles);
      traffic.update(DT, { player, pedestrians: city.trafficPedestrians, camera, hour: 15 });
    }
  };
  return { city, traffic, initialState, player, step, collisions };
}

// Medido antes del primer cuadro en el orden de esta prueba. Frente a
// 02eb7a2 sólo cambió el sexto parqueado de la semilla 14, que quedaba
// en el vado del taller. Se conservan los demás puestos, los peatones,
// sus destinos, el tráfico, sus velocidades y el siguiente estado del azar.
const START = {
  14: [2816984225, '5d08f52dbdfd17e99fb8b03a4c6cee0ce9d0f64d57966f92a107f11d3a958c67'],
  22: [1834897781, '40d97e32afc8effc21dbdb80ce6dc738b9934e200c6f080ea34dd3e701f23817'],
};

function checkStart({ city, traffic, initialState }, seed) {
  const mm = value => Math.round(value * 1000);
  const xyz = p => [p.x, p.y, p.z].map(mm);
  const origen = {
    peatones: city.npcs.map(n => [xyz(n.position), n.target ? xyz(n.target) : null]),
    parqueados: traffic.parkedCars.map(v => xyz(v.car.position)),
    trafico: traffic.vehicles.map(v => [v.route.key, xyz(v.car.position), mm(v.distance), mm(v.cruiseSpeed)]),
  };
  const hash = createHash('sha256').update(JSON.stringify(origen)).digest('hex');
  if (seed === 14) assert.deepEqual(origen.parqueados[5], [167740, 0, 125000], 'el parqueado deja libre la salida a la Carrera 8');
  assert.deepEqual([initialState, hash], START[seed], `semilla ${seed}: azar y población inicial de Bogotá`);
}

/**
 * Una pelea del jugador junto a `victim`: ocho golpes, uno cada 1,5 s, y lo que dura la escena después (8 s). Devuelve
 * cuántos miraban a la vez como mucho, quiénes miraron, si pararon en la calzada y si volvieron a caminar.
 */
function fightBy({ city, player, step }, victim) {
  const nav = city.pedestrianNavigation, spot = victim.position.clone();
  const people = city.npcs.filter(n => n.mind && n !== victim);
  const onRoad = n => !!nav.nodes[nav.nodeAt(n.position.x, n.position.z)]?.crossing;
  player.set(spot.x - .8, 0, spot.z);
  const watched = new Map();
  let most = 0, standingOnRoad = 0, waitingOnRoad = 0, blows = 0, next = 0, t = 0, last = null;
  // Tras dispersarse, queda tiempo para que quienes encuentren una cebra vuelvan a cruzar.
  step(45, () => {
    if (blows < 8 && t >= next) { next += 1.5; blows++; window.dispatchEvent(new CustomEvent('street-fight', { detail: { attacker: { position: player } } })); }
    let now = 0;
    for (const n of people) {
      const a = n.mind.aware;
      const record = watched.get(n);
      if (!a.watching) {
        if (record) {
          if (n.mind.waiting && onRoad(n)) waitingOnRoad++;
          if (n.moving && n.target && !n.fleeTimer && n.position.distanceTo(record.at) >= .6) record.resumed = true;
        }
        continue;
      }
      if (Math.hypot(n.position.x - spot.x, n.position.z - spot.z) > 30) continue;
      now++; last = t;
      if (!record) watched.set(n, { tipo: n.mind.temper.tipo, at: n.position.clone(), resumed: false });
      else record.at.copy(n.position);
      if ((!n.target || a.watchPass) && onRoad(n)) standingOnRoad++;
    }
    most = Math.max(most, now);
    t += DT;
  });
  const records = [...watched.values()];
  return { most, watched: records.map(r => r.tipo).sort(), standingOnRoad, waitingOnRoad, last,
    resumed: records.filter(r => r.resumed).length };
}

const walkers = city => city.npcs.filter(n => n.mind && !n.fijo && !n.koState);

/** Desde cualquier punto del tramo se alcanza la pelea sin atravesar la calzada. */
function sameSidewalk(nav, from, x, z, distance) {
  const steps = Math.ceil(distance / (nav.tileSize / 2));
  for (let i = 1; i < steps; i++) {
    if (!nav.isSidewalkAt({ x: from.x + (x - from.x) * i / steps, z: from.z + (z - from.z) * i / steps })) return false;
  }
  return true;
}

/** Cinco caminantes en el mismo andén con la vista despejada y dos que ya se acercan mirando al lugar. */
function busySidewalk({ city, collisions }) {
  const nav = city.pedestrianNavigation, people = walkers(city);
  const clear = (x, y, z) => {
    const node = nav.nodes[nav.nodeAt(x, z)];
    return node?.main && !node.crossing && !solidAt(collisions, x, y, z);
  };
  let best = null;
  for (const victim of people) {
    const { x, y, z } = victim.position, px = x - .8; // donde se para el jugador en fightBy
    if (!clear(px, y, z)) continue;
    let visible = 0, approaching = 0;
    for (const other of people) {
      if (other === victim || !other.target || !other.moving) continue;
      const p = other.position, dx = px - p.x, dz = z - p.z, distance = Math.hypot(dx, dz);
      if (distance <= 5 || distance >= SENSES.sight || !clear(p.x, p.y, p.z)
        || !sameSidewalk(nav, p, px, z, distance) || !sightClear(collisions, p.y, p.x, p.z, px, z)) continue;
      visible++;
      const towards = (other.target.x - p.x) * dx + (other.target.z - p.z) * dz;
      if (towards > 0 && distance <= REACT.passBy && canSee(p.x, p.z, other.root.rotation.y, px, z, SENSES.sight)) approaching++;
    }
    if (visible < 5 || approaching < 2) continue;
    if (!best || approaching > best.approaching || (approaching === best.approaching && visible > best.visible)) {
      best = { victim, visible, approaching };
    }
  }
  return best;
}

test('en la ciudad, una pelea donde anda gente junta mirones sin que nadie los ponga: dos o más a la vez, ninguno parado en la calzada, y se van cuando se acaba', async () => {
  // Las dos ciudades se montan en este orden y en este proceso: así dan siempre lo mismo.
  let total = 0;
  for (const seed of [14, 22]) {
    const world = await cityOf(seed);
    checkStart(world, seed);
    // Un primer turno de los caminantes lejanos. Luego, cada cuarto de segundo se observa el andén.
    // El primer grupo numeroso puede durar menos de un segundo antes de dispersarse por los cruces.
    // No se consulta el temperamento ni se mueve a nadie. Se provoca una sola pelea en cada ciudad.
    world.step(1);
    let site = busySidewalk(world);
    for (let s = 1; s < 150 && !site; s += .25) {
      world.step(.25);
      site = busySidewalk(world);
    }
    assert.ok(site?.visible >= 5 && site.approaching >= 2, `semilla ${seed}: faltó el encuentro de caminantes en el andén`);
    const result = fightBy(world, site.victim);
    assert.ok(result.most >= 2, `semilla ${seed}: miraron ${result.most} a la vez (${result.watched.join(', ') || 'nadie'})`);
    total += result.watched.length;
    assert.equal(result.standingOnRoad, 0, `semilla ${seed}: nadie mira parado en la calzada`);
    assert.equal(result.waitingOnRoad, 0, `semilla ${seed}: al volver a andar se espera en el andén`);
    assert.ok(result.resumed >= 2, `semilla ${seed}: retomaron el paseo ${result.resumed} mirones`);
    // La escena acaba a los 18,5 s (8 s después del último golpe) y se van de 1 a 4 s después.
    assert.ok(result.last < 18.5 + 4.6, `semilla ${seed}: el último dejó de mirar a los ${result.last?.toFixed(1)} s`);
  }
  assert.ok(total >= 5, `entre las dos peleas miraron ${total}`);
});

test('en la ciudad, una pelea en una calle sola sigue sola: nadie llega de lejos a mirarla', async () => {
  const world = await cityOf(14);
  world.step(30);
  // Junto al peatón con menos gente a 25 m.
  const people = world.city.npcs.filter(n => n.mind);
  const around = n => people.filter(o => o !== n && Math.hypot(o.position.x - n.position.x, o.position.z - n.position.z) < 25).length;
  const victim = walkers(world.city).reduce((best, n) => (around(n) < around(best) ? n : best));
  assert.equal(around(victim), 0, 'no hay nadie a 25 m');
  const result = fightBy(world, victim);
  assert.equal(result.most, 0, `miraron ${result.watched.join(', ')}`);
});
