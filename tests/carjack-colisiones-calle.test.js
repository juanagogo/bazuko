import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Vector3 } from 'three';
import { CarjackSystem } from '../src/systems/CarjackSystem.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { Bogota } from '../src/world/districts/Bogota.js';
import { CAR_MODELS } from '../src/world/bogota/carModels.js';
import { bridgeCenter, bridgeNormal } from '../src/world/bogota/Colpatria.js';
import { buildColpatriaViaduct, viaductSurface } from '../src/world/bogota/ColpatriaViaduct.js';

const city = new Bogota(), streets = new CollisionSystem();
city.map = city._layout();
city._buildCollisions(city.map, streets);
buildColpatriaViaduct(city.map, { collisions: streets });

function vehicle(model) {
  const group = new Group();
  return { group, position: group.position, length: model.L, width: model.W };
}

function driving(collisions = streets) {
  const system = new CarjackSystem({ collisions, world: { active: city } });
  system.car = vehicle(CAR_MODELS.pickup);
  return system;
}

test('la pickup completa el giro de Calle 8 junto a Colpatria y sigue chocando contra la fachada', () => {
  const system = driving();
  const route = city.getTrafficRoutes().alternatives.find(route => route.key === '66:124:152:190:3.2');
  const position = new Vector3(), direction = new Vector3();
  for (let d = 176; d < route.length; d += .1) {
    route.sample(d, position, direction);
    const heading = Math.atan2(-direction.z, direction.x);
    assert.equal(system._bodyOverlap(position.x, position.z, 0, heading), 0, 'giro en ' + position.toArray());
  }
  assert.ok(system._bodyOverlap(70, 155.8, 0, 0) > 0, 'el frente sí entra en la esquina del edificio');
});

test('las dos curvas del viaducto dejan pasar por su carril y la baranda solo detiene en su nivel', () => {
  const system = driving();
  for (const [start, end, side] of [[101, 120, -1], [211, 230, 1]]) {
    for (let station = start; station <= end; station += .25) {
      const n = bridgeNormal(station);
      const x = bridgeCenter(station) + n.x * side * 3.5, z = station + n.z * side * 3.5;
      const heading = Math.atan2(-n.x, -n.z);
      assert.equal(system._bodyOverlap(x, z, viaductSurface(x, z), heading), 0, 'carril en Z ' + z);
    }
  }
  const n = bridgeNormal(105), x = bridgeCenter(105) - n.x * 6.75, z = 105 - n.z * 6.75;
  const heading = Math.atan2(-n.x, -n.z);
  assert.ok(system._bodyOverlap(x, z, viaductSurface(x, z), heading) > 0, 'toca la baranda');
  assert.equal(system._bodyOverlap(x, z, 0, heading), 0, 'pasa por la calle inferior');
});

test('dos carrocerías paralelas en diagonal conservan el espacio libre entre carriles', () => {
  const collisions = new CollisionSystem(), system = driving(collisions);
  const other = vehicle(CAR_MODELS.sedanPopular);
  const heading = other.group.rotation.y = Math.PI / 4;
  collisions.setVehicles([system.car, other]);
  const depthAt = side => system._bodyOverlap(Math.sin(heading) * side, Math.cos(heading) * side, 0, heading);
  const contact = (system.car.width + other.width) / 2;
  assert.equal(depthAt(contact + .1), 0);
  assert.ok(depthAt(contact - .1) > 0);
  assert.equal(system._bodyOverlap(0, 0, 5, heading), 0);
});
