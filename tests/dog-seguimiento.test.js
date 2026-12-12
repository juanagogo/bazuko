import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, Group, Scene, Vector3 } from 'three';
import { Dog } from '../src/entities/Dog.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { CompanionNavigation } from '../src/systems/CompanionNavigation.js';

const at = (x, z) => new Vector3(x, 0, z);

function companion(x, z, district = {}) {
  const dog = new Dog(new Scene(), at(x, z));
  dog.navigation = new CompanionNavigation({
    map: Array.from({ length: 36 }, () => Array(36).fill('sidewalk')),
    isWalkableAt: () => true,
    getGroundHeight: () => 0,
    ...district,
  }, new CollisionSystem());
  dog.befriend();
  return dog;
}

test('El Chato acompasa el paso a distintas frecuencias y reserva espacio para frenar', () => {
  for (const fps of [30, 60, 120]) for (const speed of [3, 6]) {
    const dog = companion(15, 15), player = at(15, 17.3);
    for (let i = 0; i < 6 * fps; i++) {
      player.z += speed / fps;
      dog.update(1 / fps, player);
    }
    const distance = dog.position.distanceTo(player);
    assert.ok(distance > 2.2 && distance < 3, `${speed} m/s, ${fps} Hz, ${distance} m`);
    assert.ok(Math.abs(dog.position.x - player.x) > .7, 'en espacio libre le deja un costado');
    assert.ok(Math.abs(dog.speed - speed) < .05);
    dog.update(1 / fps, player);
    assert.ok(dog.speed > speed * .6 && dog.speed < speed, 'frena progresivamente');
    for (let i = 0; i < fps; i++) {
      dog.update(1 / fps, player);
      assert.ok(dog.position.distanceTo(player) >= 2.199, 'sin pasar de largo');
    }
    assert.ok(dog.position.distanceTo(player) < 2.21 && dog.speed === 0);
  }
});

test('en el borde del andén se pone en fila y en el giro abandona el destino viejo', () => {
  const dog = companion(14.8, 15, { tileTypeAt: tx => tx >= 8 ? 'road' : 'sidewalk' });
  const player = at(14.8, 17.3);
  for (let i = 0; i < 180; i++) {
    player.z += .05;
    dog.update(1 / 60, player);
    assert.ok(dog.position.x < 15, 'no pisa la calzada');
  }
  assert.ok(Math.abs(dog.position.x - player.x) < .02);
  const start = dog.position.clone();
  player.copy(start).setX(start.x + 6);
  for (let i = 0; i < 24; i++) dog.update(1 / 60, player);
  assert.ok(dog.position.x > start.x + .6);
  assert.ok(Math.abs(dog.position.z - start.z) < .05);
});

test('no corre contra la carrocería ni se echa a dormir mientras espera volver a avanzar', () => {
  const dog = companion(15, 15), player = at(15, 24);
  const parked = { group: new Group(), position: at(15, 18), width: 1.8, length: 4.3 };
  dog.navigation.collisions.setVehicles([parked]);
  for (let i = 0; i < 180; i++) dog.update(.1, player);
  assert.ok(dog.position.z > 16 && dog.position.z < 17);
  assert.equal(dog.speed, 0);
  assert.equal(dog._posture.lie, 0);
  dog.navigation.collisions.setVehicles([]);
  for (let i = 0; i < 120; i++) dog.update(1 / 60, player);
  assert.ok(dog.position.z > 20, 'reanuda el paso con el camino libre');
});

test('mantiene el rodeo de una esquina sin volver al nodo de atrás o recalcular la ruta', () => {
  for (const fps of [20, 60, 90, 144]) {
    const dog = companion(2, 2), player = at(12, 3);
    const { district, collisions } = dog.navigation;
    district.isWalkableAt = (x, z) => x >= 0 && z >= 0 && x <= 70 && z <= 70;
    collisions.colliders.push({ box: new Box3(new Vector3(5, -1, 0), new Vector3(7, 5, 11)) });
    dog.navigation = new CompanionNavigation(district, collisions);
    const plan = dog.navigation.route.bind(dog.navigation);
    let plans = 0;
    dog.navigation.route = (from, to) => { plans++; return plan(from, to); };
    for (let i = 0; i < 7 * fps; i++) {
      dog.update(1 / fps, player);
      assert.ok(dog.navigation.isOpen(dog.position.x, dog.position.z));
    }
    assert.ok(dog.position.distanceTo(player) < 2.3, `se quedó en la esquina a ${fps} Hz`);
    assert.equal(plans, 1);
  }
});

test('antes de cruzar espera a que pase todo el carro o el bus y después sigue al jugador', () => {
  for (const bus of [false, true]) {
    const dog = companion(15, 10), player = at(15, 20);
    const vehicle = {
      group: new Group(), position: at(bus ? -5 : 1, 15), speed: 10,
      width: bus ? 2.6 : 1.9, length: bus ? 18 : 4.45, heading: { x: 1, z: 0 },
    };
    const patrols = bus ? [] : [{ car: vehicle, speed: vehicle.speed }];
    if (bus) dog.navigation.district.busServices = [vehicle];
    let watched = false;
    for (let i = 0; i < 6 * 60; i++) {
      vehicle.position.x += vehicle.speed / 60;
      dog.update(1 / 60, player, [], [], { patrols });
      if (Math.abs(vehicle.position.x - 15) <= vehicle.length / 2 + .5) {
        assert.ok(dog.position.z < 15 - vehicle.width / 2 - .55, 'conserva libre el carril de paso');
        watched ||= dog._lookAt === vehicle.position && dog._posture.ears > .5;
      }
    }
    assert.ok(watched);
    assert.ok(dog.position.distanceTo(player) < 2.3, 'vuelve a su lado');
  }
});

test('el tráfico sobre otra calzada o que ya pasó no lo frena', () => {
  const dog = companion(15, 10), control = companion(15, 10), player = at(15, 20);
  const patrols = [at(1, 15).setY(5), at(19, 15)].map(position =>
    ({ car: { group: new Group(), position, width: 1.9, length: 4.45 }, speed: 10 }));
  for (let i = 0; i < 120; i++) {
    for (const { car, speed } of patrols) car.position.x += speed / 60;
    dog.update(1 / 60, player, [], [], { patrols });
    control.update(1 / 60, player);
    assert.ok(dog.position.equals(control.position));
  }
});
