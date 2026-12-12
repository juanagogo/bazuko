import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { Group, Scene, Vector3 } from 'three';
import * as characters from '../src/character/RealisticCharacter.js';
import { WaypointBeacon } from '../src/entities/WaypointBeacon.js';
import { Shop } from '../src/entities/Shop.js';
import { ComedorComunitario } from '../src/entities/ComedorComunitario.js';
import { InteractionSystem } from '../src/systems/InteractionSystem.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';

// La prueba pisa el mapa real sin pedirle al navegador el catálogo de personajes.
mock.module('../src/character/RealisticCharacter.js', { namedExports: {
  ...characters, createRealisticCharacter: async () => ({ group: new Group(), update() {} }),
  loadCatalog: async () => ({}), normalizeReal: (_, look) => look, optionsFor: () => [{ id: 'test' }]
} });
const { Game } = await import('../src/core/game.js');
const { Bogota } = await import('../src/world/districts/Bogota.js');

test('el juego pasa al haz la parada al conducir, el mostrador a pie y nada al llegar', t => {
  const dropOff = { x: 114, z: 74 }, waypoint = { x: 108, z: 72.45, arrivalDistance: .27 };
  const gps = { driving: true, dropOff, waypoint };
  const player = { position: new Vector3(109, .12, 73) };
  const world = { active: { getGroundHeight: (x, z) => x === dropOff.x && z === dropOff.z ? .02 : .12 } };
  const gpsBeacon = new WaypointBeacon(new Scene());
  t.after(() => gpsBeacon.dispose());
  const set = t.mock.method(gpsBeacon, 'set');
  const game = Object.assign(Object.create(Game.prototype), { gps, player, world, gpsBeacon });
  game._syncGpsBeacon();
  assert.ok(gpsBeacon.ring.scale.x >= 1.45);
  gps.driving = false;
  gps.dropOff = null;
  game._syncGpsBeacon();
  assert.ok(gpsBeacon.ring.scale.x <= waypoint.arrivalDistance);
  assert.equal(gpsBeacon.beam.visible, false);
  gps.waypoint = null;
  game._syncGpsBeacon();
  assert.equal(gpsBeacon.group.visible, false);
  assert.deepEqual(set.mock.calls.map(call => call.arguments), [
    [dropOff, .02, player.position], [waypoint, .12, player.position], [null, 0, player.position]
  ]);
});

test('al conducir al taller el haz sigue la entrada confirmada y se oculta si se bloquea', t => {
  const target = { x: 154, z: 102 };
  const gps = { driving: true, toWorkshop: true, waypoint: { ...target, name: 'Gasolinera' },
    route: [{ x: 154, z: 89 }, target], dropOff: null };
  const gpsBeacon = new WaypointBeacon(new Scene());
  t.after(() => gpsBeacon.dispose());
  const game = Object.assign(Object.create(Game.prototype), { gps, gpsBeacon,
    world: { active: { getGroundHeight: () => .12 } }, player: { position: new Vector3(140, 0, 82) } });
  game._syncGpsBeacon();
  assert.equal(gpsBeacon.group.visible, true);
  assert.deepEqual(gpsBeacon.group.position.toArray(), [154, .12, 102]);
  gps.route = [];
  game._syncGpsBeacon();
  assert.equal(gpsBeacon.group.visible, false);
});

test('todo el aro del mostrador se pisa en suelo libre y con la E disponible', async t => {
  const scene = new Scene(), city = new Bogota(), collisions = new CollisionSystem();
  city.build(scene, collisions);
  t.after(() => city.dispose(scene));
  await Promise.all(city.npcs.map(npc => npc.ready));
  const { shop, comedor } = city.reserved;
  const store = new Shop(scene, new Vector3(shop.x, 0, shop.z));
  const kitchen = new ComedorComunitario(scene, new Vector3(comedor.x, 0, comedor.z));
  kitchen.position.y = city.getGroundHeightUnder(kitchen.group);
  collisions.add(store.group, new Vector3(2.4, 2, 1.5), new Vector3(0, 1, -.7));
  collisions.add(kitchen.group, new Vector3(3.2, 2.2, 2.2), new Vector3(0, 1.1, 0));
  const beacon = new WaypointBeacon(scene);
  t.after(() => { beacon.dispose(); store.dispose(); kitchen.dispose(); });
  const position = new Vector3(), interaction = new InteractionSystem({ position });
  const input = { consumePress: () => false };
  for (const counter of [store, kitchen, city.favorStall]) {
    interaction.register(counter);
    const point = counter.gpsWaypoint, ground = city.getGroundHeight(point.x, point.z);
    beacon.set(point, ground, point);
    const center = new Vector3(point.x, ground, point.z), size = beacon.ring.scale.clone();
    assert.ok(size.x >= .25 && size.y >= .1, 'se conserva una marca visible');
    const vertices = beacon.ring.geometry.attributes.position;
    beacon.ring.updateWorldMatrix(true, false);
    for (let i = 0; i < vertices.count; i++) {
      position.fromBufferAttribute(vertices, i).applyMatrix4(beacon.ring.matrixWorld);
      const feet = city.getGroundHeight(position.x, position.z);
      assert.ok(position.y > feet && position.y - feet < .1, counter.kind);
      position.y = feet;
      assert.ok(Math.hypot(position.x - point.x, position.z - point.z) < point.arrivalDistance, counter.kind);
      const step = position.clone().sub(center);
      assert.ok(collisions.resolveMove(center, step).distanceTo(position) < 1e-6, counter.kind);
      interaction.update(0, input);
      assert.ok(counter.acceptsGpsArrival(position, interaction.currentTarget), counter.kind);
      if (counter === kitchen) assert.ok(kitchen.canReceiveBasket(position));
    }
    const opacity = beacon.ring.material.opacity;
    beacon.update(Math.PI / 6, point);
    assert.deepEqual(beacon.ring.scale, size, 'el pulso no ensancha el destino');
    assert.notEqual(beacon.ring.material.opacity, opacity);
  }
});

test('el haz se apaga antes de llegar y se recupera al alejarse o cambiar de destino', t => {
  const scene = new Scene(), beacon = new WaypointBeacon(scene);
  t.after(() => beacon.dispose());
  const player = { x: 108, z: 74 };
  const counter = { x: 108, z: 72.45, arrivalDistance: .27 };
  beacon.set(counter, .12, player);
  assert.equal(beacon.beam.visible, false, 'sin destello al marcar desde el mapa');
  assert.ok(beacon.group.visible && beacon.ring.visible);
  const opacity = distance => {
    beacon.update(0, { x: counter.x + distance, z: counter.z });
    return beacon.beam.material.opacity;
  };
  assert.equal(opacity(3), 0);
  assert.ok(opacity(6) > 0 && opacity(6) < opacity(12));
  assert.equal(opacity(15), opacity(100));
  assert.equal(beacon.beam.visible, true);
  beacon.set(null);
  assert.equal(beacon.group.visible, false);
  beacon.set(player, 0, player);
  assert.ok(beacon.ring.scale.x >= 1.45, 'la bajada del carro no hereda el tamaño de la tienda');
  assert.equal(beacon.beam.visible, false);
  beacon.set({ x: 130, z: 104 }, .5, player);
  assert.equal(beacon.beam.visible, true);
  assert.equal(beacon.group.position.y, .5);
});
