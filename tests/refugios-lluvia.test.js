import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { Bogota, CollisionSystem } from './helpers/traffic-world.js';
import { PedestrianNavigation } from '../src/world/bogota/PedestrianNavigation.js';
import { buildRainShelters, updateRainShelters } from '../src/world/bogota/RainShelters.js';
import { neighborhoodAt } from '../src/world/bogota/NeighborhoodIdentity.js';

const { Npc } = await import('../src/entities/Npc.js');

const afar = new Vector3(75, 0, 75);

function street() {
  const row = Array.from({ length: 15 }, (_, x) => x === 7 ? 'road' : 'sidewalk');
  const nav = new PedestrianNavigation([row, row, row, row], 2, { isCrossing: () => true });
  const awning = [[5.4, 2.32, 1.98], [9.6, 2.32, 1.98], [9.6, 2.7, .92], [5.4, 2.7, .92]].map(p => new Vector3(...p));
  const collisions = new CollisionSystem();
  const city = { t: 0, npcs: [], rainShelters: buildRainShelters([awning], nav, collisions) };
  const person = x => {
    const npc = new Npc(new Scene(), new Vector3(x, 0, 2), { arquetipo: 'estudiante', navigation: nav, collisions,
      routeRandom: () => .5, speed: 1.5, isWalkable: (px, pz) => nav.isWalkableAt(px, pz) });
    npc.person.paraguas = null;
    npc.stance = npc.action = null;
    npc.wait = 0;
    city.npcs.push(npc);
    return npc;
  };
  const tick = (rain, seconds, player = afar) => {
    for (let i = 0; i < Math.ceil(seconds * 10); i++) {
      city.t += .1;
      updateRainShelters(city, rain, player);
      for (const npc of city.npcs) npc.update(.1, { isRaining: rain > 0, rain, player });
    }
  };
  return { nav, awning, city, person, tick };
}

test('la lona corta las gotas y cubre la cabeza en el mismo andén del centro, del comercio y de Chapinero', async () => {
  const city = new Bogota({ seed: 275 }), scene = new Scene();
  try {
    city.build(scene, new CollisionSystem());
    await Promise.all(city.npcs.map(npc => npc.ready));
    for (const npc of city.npcs) assert.equal(!!npc.clothingMoisture, !npc.isVendor, npc.stableId);
    const areas = new Set(), nav = city.pedestrianNavigation;
    assert.ok(city.rainShelters.length > 20);
    const field = city.rainCover.texture.image;
    assert.ok(field.width <= 2048 && field.height <= 2048, 'la textura cabe en el tamaño mínimo de WebGL 2');
    for (const { spot, entry, facing } of city.rainShelters) {
      const { x, y, z } = spot, roof = city.rainCover.heightAt(x, z);
      areas.add(neighborhoodAt(x, z).id);
      assert.ok(roof > y + 2 && roof < y + 3);
      assert.ok(nav.isSidewalkAt(entry) && nav.isSidewalkAt(spot));
      assert.equal(city.isRoofedAt(x, z, y), true);
      assert.equal(city.isRoofedAt(x, z, roof + .1), false);
      const outside = spot.clone().add(new Vector3(Math.sin(facing), 0, Math.cos(facing)));
      assert.ok(nav.isSidewalkAt(outside), 'queda paso por delante');
      assert.equal(city.isRoofedAt(outside.x, outside.z, y), false);
    }
    assert.deepEqual(areas, new Set(['centro', 'comercio', 'chapinero']));
    assert.equal(city.isRoofedAt(75, -16.3, 5), false);
    assert.equal(city.isRoofedAt(154, 100, 5.4), false);
  } finally { city.dispose(scene); }
});

test('el caminante entra desde su andén, espera durante la llovizna final y vuelve a salir caminando', async () => {
  const { city, person, tick } = street(), npc = person(2);
  await npc.ready;
  updateRainShelters(city, 0, afar);
  updateRainShelters(city, .3, afar);
  assert.ok(city.rainShelters.every(slot => !slot.occupant));
  tick(.72, .1);
  const slot = city.rainShelters.find(s => s.occupant === npc);
  assert.ok(slot && slot.spot.distanceTo(npc.position) > 2, 'empieza desde la calle');
  assert.equal(npc.route.at(-2), slot.entry);
  assert.equal(npc.route.at(-1), slot.spot);
  tick(.72, 10);
  assert.ok(npc._atVisit());
  assert.equal(npc.moving, false);
  assert.equal(npc._stanceNow(), npc.walkVisit.stance);
  const wet = npc.clothingMoisture.wetness;
  assert.ok(wet > 0, 'la ropa se moja camino a la lona');
  tick(.3, 3);
  assert.ok(npc.clothingMoisture.wetness < wet, 'ya bajo la lona va secándose aunque siga lloviznando');
  assert.equal(slot.occupant, npc);
  const start = npc.position.clone();
  tick(0, .1);
  assert.equal(slot.occupant, null);
  assert.equal(npc.walkVisit, null);
  assert.ok(start.distanceTo(npc.position) <= .16, 'el cambio de tiempo no mueve el cuerpo de golpe');
  tick(0, 4);
  assert.ok(start.distanceTo(npc.position) > 1);
});

test('una alarma libera la reserva; el paraguas, la calzada, un cuerpo y un obstáculo impiden tomar plaza', async () => {
  const { city, person, tick, awning, nav } = street();
  const eligible = person(2), second = person(4), umbrella = person(3), across = person(18);
  umbrella.person.paraguas = 0;
  await Promise.all(city.npcs.map(npc => npc.ready));
  const [taken, free] = city.rainShelters;
  assert.ok(taken.spot.distanceTo(free.spot) > 1.6);
  updateRainShelters(city, .72, taken.spot);
  assert.equal(taken.occupant, null, 'el jugador ya ocupa ese lugar');
  assert.equal(free.occupant, eligible);
  assert.ok(!umbrella.walkVisit && !second.walkVisit && !across.walkVisit);
  eligible._fleeFrom(free.entry);
  tick(.72, 1.1, taken.spot);
  assert.notEqual(free.occupant, eligible);
  assert.ok(eligible.fleeTimer > 0 && !eligible.walkVisit);
  const otherStreet = street();
  const walker = otherStreet.person(18);
  await walker.ready;
  otherStreet.tick(.72, .1);
  assert.ok(!walker.walkVisit, 'para llegar al toldo tendría que cruzar una calzada');
  const collisions = new CollisionSystem(), { x, z } = free.spot;
  collisions.addFallObstacle(x - .2, z - .2, x + .2, z + .2, 0, .9);
  const remaining = buildRainShelters([awning], nav, collisions);
  assert.equal(remaining.length, 1);
  assert.ok(remaining[0].spot.equals(taken.spot));
});
