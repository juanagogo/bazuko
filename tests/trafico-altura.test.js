import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { Bogota, CollisionSystem, TrafficSystem } from './helpers/traffic-world.js';
import { PLAYER_RADIUS } from '../src/utils/constants.js';
import { viaductSurface } from '../src/world/bogota/ColpatriaViaduct.js';

const calle9 = () => new Bogota().getTrafficRoutes().alternatives.find(route => route.key === '22:124:82:146:3.2');

function trafficOn(route) {
  const traffic = new TrafficSystem(new THREE.Scene(), [route], { carsPerRoute: 1, random: () => .5 });
  const vehicle = traffic.vehicles[0];
  vehicle.distance = 36;
  vehicle.speed = 5;
  const heading = new THREE.Vector3();
  route.sample(vehicle.distance, vehicle.car.position, heading);
  vehicle.car.group.rotation.y = Math.atan2(-heading.z, heading.x);
  return { traffic, vehicle };
}

test('bajo el viaducto de Colpatria el carro sigue su curso y en la misma calle frena por el jugador o un peatón', () => {
  const route = calle9(), deck = viaductSurface(75.2, 82);
  assert.equal(deck, 7.82);
  function run(kind, y) {
    const { traffic, vehicle } = trafficOn(route);
    traffic._time = 5; // El claxon ya cumplió su intervalo mínimo.
    const pos = new THREE.Vector3(75.2, y, 82);
    const context = kind === 'jugador' ? { player: pos } : { pedestrians: kind ? [{ position: pos }] : [] };
    let blocked = false, hits = 0, honks = 0;
    context.onPlayerHit = () => { hits++; };
    const onHonk = () => { honks++; };
    window.addEventListener('car-honk', onHonk);
    for (let i = 0; i < 180; i++) {
      traffic.update(.05, context);
      blocked ||= vehicle.personBlocked;
    }
    window.removeEventListener('car-honk', onHonk);
    const result = { distance: vehicle.distance, speed: vehicle.speed, blocked, hits, honks };
    traffic.dispose();
    return result;
  }
  const free = run(null, 0);
  assert.ok(free.distance > 50);
  for (const kind of ['jugador', 'peatón']) {
    assert.deepEqual(run(kind, deck), free, kind + ': circular como por calle libre');
    const atStreet = run(kind, 0);
    assert.ok(atStreet.blocked && atStreet.distance < 50, kind + ': cede en su calzada');
    assert.equal(atStreet.speed, 0);
    assert.equal(atStreet.hits, 0);
  }
});

test('en pendiente mira la cota de la ruta delante del capó y conserva los avisos sin coordenada vertical', () => {
  const route = calle9(), flat = route.sample.bind(route);
  route.sample = (d, p, h) => {
    flat(d, p, h);
    p.y = (p.x - 61.2) * .3;
  };
  const { traffic, vehicle } = trafficOn(route);
  vehicle.speed = 9;
  const person = new THREE.Vector3(), heading = new THREE.Vector3();
  route.sample(50, person, heading);
  assert.ok(person.y > vehicle.car.position.y + 3);
  for (const obstacles of [[], [{ position: person }]]) {
    const player = obstacles.length ? null : person;
    assert.ok(Number.isFinite(traffic._clearance(vehicle, player, obstacles)), 'persona en la pendiente');
  }
  assert.ok(Number.isFinite(traffic._clearance(vehicle, { x: person.x, z: person.z }, [])), 'consulta en planta');
  const parked = new THREE.Object3D();
  parked.position.copy(person);
  traffic.setParkedCars([{ group: parked, position: parked.position, length: 4, width: 1.8 }]);
  assert.ok(Number.isFinite(traffic._clearance(vehicle, null, [])), 'carro en la pendiente');
  parked.position.y -= 7.82;
  assert.equal(traffic._clearance(vehicle, null, []), Infinity, 'carro bajo la pendiente');
  traffic.dispose();
});

test('el SUV que acelera a 14 m de un jugador quieto en la Calle 9 frena sin herirlo ni empujarlo', () => {
  const { traffic, vehicle } = trafficOn(calle9());
  vehicle.speed = 3.1;
  const initial = new THREE.Vector3(75.2, 0, 82), player = initial.clone();
  const collisions = new CollisionSystem(), zero = new THREE.Vector3();
  let hits = 0, minGap = Infinity;
  for (let frame = 0; frame < 9 * 60; frame++) {
    traffic.update(1 / 60, { player, onPlayerHit: () => { hits++; } });
    const bumper = vehicle.car.position.x + vehicle.car.length / 2;
    minGap = Math.min(minGap, player.x - PLAYER_RADIUS - bumper);
    collisions.setVehicles([vehicle.car]);
    collisions.resolveMove(player, zero, PLAYER_RADIUS, player);
  }
  assert.equal(hits, 0);
  assert.ok(minGap > 0, `separación mínima con el paragolpes: ${minGap} m`);
  assert.ok(player.distanceTo(initial) < 1e-6, 'la carrocería no desplaza al jugador');
  assert.equal(vehicle.speed, 0);
  traffic.dispose();
});

test('al retomar un carril solo ocupan el punto los cuerpos del nivel donde entrará el vehículo', () => {
  const route = calle9(), { traffic, vehicle } = trafficOn(route);
  const point = new THREE.Vector3(), direction = new THREE.Vector3(), distance = route.length / 2;
  route.sample(distance, point, direction);
  const person = { position: point.clone(), stance: 'dormido' };
  traffic._buildSpatialIndex([person]);
  person.position.y = point.y - 1.4;
  assert.equal(traffic._personNear(point, vehicle.car), false, 'el durmiente cabe bajo el borde');
  person.stance = null;
  assert.equal(traffic._personNear(point, vehicle.car), true, 'el cuerpo de pie sí alcanza la calzada');
  person.position.y = point.y + 7.82;
  traffic._playerPosition = person.position;
  assert.equal(traffic._personNear(point, vehicle.car), false, 'el jugador y el vecino están en el tablero');
  traffic._playerPosition = point;
  assert.equal(traffic._personNear(point, vehicle.car), true, 'el jugador está en la calle');

  vehicle.car.position.copy(person.position);
  traffic._viewPosition.set(-100, 0, -100);
  assert.equal(traffic._freeDistance(route), distance, 'el otro vehículo va por encima');
  assert.equal(traffic._vehicleNear(point, {}, [vehicle]), false);
  vehicle.car.position.copy(point);
  assert.equal(traffic._freeDistance(route), null, 'el otro vehículo ocupa el mismo carril');
  assert.equal(traffic._vehicleNear(point, {}, [vehicle]), true);
  traffic.dispose();
});
