import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, Group, Scene, Vector3 } from 'three';
import { Bogota, CollisionSystem } from './helpers/traffic-world.js';
import { CAR_MODELS } from '../src/world/bogota/carModels.js';
import { bridgeCenter, bridgeNormal } from '../src/world/bogota/Colpatria.js';
import { buildColpatriaViaduct } from '../src/world/bogota/ColpatriaViaduct.js';

function pickup() {
  const group = new Group();
  group.position.set(109, 0, 34);
  group.rotation.y = Math.PI / 4;
  return { group, position: group.position, length: CAR_MODELS.pickup.L, width: CAR_MODELS.pickup.W };
}

test('el peatón quieto y el que camina junto al costado girado conservan su posición y su rumbo', () => {
  const collisions = new CollisionSystem(), car = pickup();
  collisions.setVehicles([car]);
  const forward = collisions.dynamicColliders[0].obb.axes[0], side = collisions.dynamicColliders[0].obb.axes[2];
  const p = car.position.clone().addScaledVector(side, 1.55), start = p.clone();
  collisions.resolveMove(p, new Vector3(), .4, p);
  assert.deepEqual(p, start);
  const delta = forward.clone().multiplyScalar(.05);
  for (let i = 0; i < 80; i++) collisions.resolveMove(p, delta, .4, p);
  assert.ok(p.distanceTo(start.addScaledVector(forward, 4)) < 1e-8);
  // Adentro de la cara sí lo aparta, perpendicularmente a la carrocería.
  p.copy(car.position).addScaledVector(side, 1);
  collisions.resolveMove(p, new Vector3(), .4, p);
  assert.ok(p.distanceTo(car.position.clone().addScaledVector(side, car.width / 2 + .4)) < 1e-8);
});

test('un paso largo en diagonal se detiene en la esquina y un paso tangente libra el borde redondo', () => {
  const collisions = new CollisionSystem();
  collisions.colliders.push({ box: new Box3(new Vector3(3, 0, 3), new Vector3(5, 5, 5)) });
  const start = new Vector3(), end = collisions.resolveMove(start, new Vector3(8, 0, 8));
  assert.ok(Math.abs(end.x - (3 - .4 * Math.SQRT1_2)) < 1e-8 && Math.abs(end.z - end.x) < 1e-8);
  // Ambas poses caen en el cuadrado de 40 cm de la esquina, pero el radio deja libre la diagonal.
  start.set(2.55, 0, 2.82);
  const tangent = new Vector3(.27, 0, -.27);
  assert.ok(collisions.resolveMove(start, tangent).distanceTo(start.clone().add(tangent)) < 1e-8);
});

test('la baranda real del viaducto conserva la marcha tangencial al andar oblicuo contra el concreto', () => {
  const collisions = new CollisionSystem();
  buildColpatriaViaduct(null, { collisions });
  const n = bridgeNormal(105), start = new Vector3(bridgeCenter(105) + 6.4 * n.x, 7.82, 105 + 6.4 * n.z);
  const tangent = new Vector3(-n.z, 0, n.x), outward = new Vector3(n.x, 0, n.z);
  const delta = tangent.clone().addScaledVector(outward, .32).normalize().multiplyScalar(.05);
  const p = start.clone();
  for (let i = 0; i < 80; i++) collisions.resolveMove(p, delta, .4, p);
  const motion = p.clone().sub(start);
  assert.ok(motion.dot(tangent) > 3.7 && motion.length() <= 4);
  const blocked = collisions.resolveMove(p, outward.clone().multiplyScalar(.5));
  assert.ok(blocked.clone().sub(p).dot(outward) < .05);
  const below = start.clone().setY(0), step = outward.clone().multiplyScalar(.5);
  assert.ok(collisions.resolveMove(below, step).distanceTo(below.add(step)) < 1e-8);
});

test('el tronco del cambuche se puede rodear a pie y el GPS evita otro que nace en el andén de Chapinero', t => {
  const city = new Bogota(), scene = new Scene(), collisions = new CollisionSystem();
  city.build(scene, collisions);
  t.after(() => city.dispose(scene));
  const tree = city.treePlan.find(p => Math.hypot(p.x - 113.508, p.z - 108.095) < .01);
  assert.ok(tree);
  const p = new Vector3(tree.x, city.getGroundHeight(tree.x, tree.z), tree.z - 1.2);
  const advance = (x, z) => collisions.resolveMove(p, new Vector3(x, 0, z), .4, p);
  advance(0, 3);
  const trunk = collisions.queryFallObstacles(tree.x, tree.z, tree.x, tree.z).find(({ box, contactRadius }) =>
    contactRadius && box.min.y <= p.y && box.max.y > p.y &&
    box.min.x < tree.x && box.max.x > tree.x && box.min.z < tree.z && box.max.z > tree.z);
  assert.ok(trunk && p.z < tree.z);
  const axis = trunk.box.getCenter(new Vector3());
  const clearance = Math.hypot(p.x - axis.x, p.z - axis.z) - trunk.contactRadius;
  assert.ok(clearance >= .4 - 1e-7 && clearance < .41, 'los pies llegan a la corteza sin penetrarla');
  advance(1, 0); advance(0, 2); advance(tree.x - p.x, 0);
  assert.ok(Math.abs(p.x - tree.x) < 1e-8 && p.z > tree.z + 1);
  const gps = city.createGpsNavigation();
  assert.equal(gps.isRoutable(318, 164), false);
  const path = gps.findPath({ x: 310, z: 162 }, city.favorStall.gpsWaypoint);
  assert.ok(path && path.length > 1);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    assert.equal(collisions.postBlocksGroundPath(a.x, a.z, b.x, b.z, city._pedestrianGround(a.x, a.z)), false);
  }
});

test('los pies pasan bajo un fuste elevado y por los huecos del mobiliario reservado solo para caídas', () => {
  const collisions = new CollisionSystem();
  collisions.addFallObstacle(-1, -1, 1, 1, 0, 3);
  collisions.addFallObstacle(-.2, -.2, .2, .2, 3, 5, .2);
  const delta = new Vector3(0, 0, 4);
  assert.deepEqual(collisions.resolveMove(new Vector3(0, 0, -2), delta), new Vector3(0, 0, 2));
  assert.equal(collisions.postBlocksGroundPath(0, -2, 0, 2, 0), false);
  assert.equal(collisions.postBlocksGroundPath(0, -2, 0, 2, 3), true);
  assert.ok(Math.abs(collisions.resolveMove(new Vector3(0, 3, -2), delta).z + .6) < 1e-8);
});
