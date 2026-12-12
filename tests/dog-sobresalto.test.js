import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Box3, Group, Scene, Vector3 } from 'three';
import { Game } from '../src/core/game.js';
import { Dog } from '../src/entities/Dog.js';
import { CompanionNavigation } from '../src/systems/CompanionNavigation.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';

beforeEach(() => { globalThis.window = new EventTarget(); });
const at = (x, z, y = 0) => new Vector3(x, y, z);
const incident = { x: 10, y: 0, z: 10, severity: .82 };

function street(x = 11, z = 10) {
  const dog = new Dog(new Scene(), at(x, z));
  const player = { position: at(10, 10) }, other = { position: at(10, 9) };
  const district = {
    map: Array.from({ length: 15 }, () => Array(15).fill('sidewalk')),
    isWalkableAt: () => true, getGroundHeight: () => 0
  };
  const collisions = new CollisionSystem();
  dog.navigation = new CompanionNavigation(district, collisions);
  dog.group.rotation.y = -Math.PI / 2;
  const options = {}, people = [other];
  function tick(frames = 1, fps = 60) {
    for (let i = 0; i < frames; i++) dog.update(1 / fps, player.position, [], people, options);
  }
  return { dog, player, other, people, options, district, collisions, tick };
}

test('El Chato retrocede una vez, vigila durante el altercado y vuelve a su distancia de paseo', () => {
  for (const fps of [20, 30, 60, 120]) {
    const { dog, player, other, tick } = street();
    dog.befriend();
    const before = dog.position.clone();
    dog.watchFight(player, other);
    for (let i = 0; i < fps * 2; i++) {
      if (i === fps / 2 || i === fps) dog.watchFight(player, other);
      tick(1, fps);
      assert.ok(dog.position.distanceTo(before) <= 2.91 / fps);
      assert.ok(dog.position.x >= before.x && Math.sin(dog.group.rotation.y) < -.98);
      assert.ok(dog.position.distanceTo(player.position) < 2.46);
      before.copy(dog.position);
    }
    assert.ok(dog.position.x > 12.39 && dog.speed === 0 && dog._still === 0);
    assert.ok(dog._lookAt.z > other.position.z && dog._lookAt.z < player.position.z);
    assert.ok(dog._posture.ears > .65);
    tick(3 * fps, fps);
    assert.equal(dog._alarm, null);
    assert.ok(Math.abs(dog.position.distanceTo(player.position) - 2.2) < .02);
    assert.ok(dog._posture.ears < .01);
  }
});

test('si queda entre ambos sale de lado, sin traspasar el muro, ni empujar cuando no hay hueco', () => {
  for (const closed of [false, true]) {
    const { dog, player, other, collisions, tick } = street(10, 9.5);
    collisions.colliders.push({ box: new Box3(at(10.5, 6), at(11, 13, 2)) });
    if (closed) collisions.colliders.push({ box: new Box3(at(9, 6), at(9.5, 13, 2)) });
    dog.navigation.route = () => assert.fail('el retroceso no busca rutas en el mapa de la ciudad');
    dog.watchFight(player, other);
    for (let i = 0; i < 105; i++) {
      tick();
      assert.ok(dog.position.distanceTo(player.position) >= .5 && dog.position.distanceTo(other.position) >= .5);
      assert.ok(dog.position.x <= 10 && dog.navigation.isOpen(dog.position.x, dog.position.z));
    }
    assert.ok(closed ? dog.position.x === 10 : dog.position.x < 8);
    assert.equal(dog.isFriend, false);
    assert.equal(dog._lastBarkTime, -Infinity);
  }
});

test('corrige el paso ante una persona que aparece y descarta agua, cambios de nivel y calzada', () => {
  for (const obstacle of ['persona', 'agua', 'desnivel', 'road', 'busway', 'pared']) {
    const { dog, player, other, people, district, collisions, tick } = street(10.7);
    const passerby = { position: at(11.83, 10) };
    // A 45 cm de la meta original cabe el centro del perro, pero no la cola.
    if (obstacle === 'pared') collisions.colliders.push({ box: new Box3(at(12.9, 6), at(14, 13, 2)) });
    if (obstacle === 'agua') district.getWaterInfo = x => x > 11 && x < 11.55 ? { surfaceY: .7 } : null;
    if (obstacle === 'desnivel') district.getMovementGroundHeight = x => x > 11 ? 4 : 0;
    if (obstacle === 'road' || obstacle === 'busway') district.tileTypeAt = tx => tx >= 6 ? obstacle : 'grass';
    dog.watchFight(player, other);
    for (let i = 0; i < 115; i++) {
      if (obstacle === 'persona' && i === 8) people.push(passerby);
      tick();
      if (obstacle === 'persona') assert.ok(dog.position.distanceTo(passerby.position) > .72);
      else if (obstacle === 'pared') assert.ok(dog.position.x < 12.27);
      else assert.ok(dog.position.x < 11 && dog.position.y === 0, obstacle);
    }
    assert.ok(Math.abs(dog.position.z - 10) > .7, obstacle);
  }
});

test('antes de retroceder comprueba todo el vehículo, también un articulado, y distingue el viaducto', () => {
  for (const bus of [false, true]) for (const y of [0, 5]) {
    const { dog, player, other, options, district, collisions, tick } = street();
    const car = {
      position: at(13.25, bus ? 27 : 20, y), group: new Group(), heading: at(0, -1),
      width: bus ? 2.6 : 1.92, length: bus ? 18 : 4.4, speed: 11
    };
    if (bus) district.busServices = [car];
    else {
      car.group.rotation.y = Math.PI / 2;
      options.patrols = [{ car, speed: car.speed }];
    }
    district.getGroundHeight = () => 5;
    district.getMovementGroundHeight = (x, z, current) => current;
    dog.watchFight(player, other);
    for (let i = 0; i < 80; i++) {
      car.position.z -= car.speed / 60;
      collisions.setVehicles(bus ? [] : [car], district.busServices);
      tick();
      assert.equal(dog.position.y, 0);
      if (!y) assert.ok(dog.position.x < car.position.x - car.width / 2 - .69);
    }
    if (y) assert.ok(dog.position.x > 12.39);
  }
});

test('solo reacciona a incidentes locales, se aparta de un choque fuerte y respeta dormir, guardia y viajar', () => {
  const { dog, player, other, tick } = street();
  dog.watchCrash({ ...incident, severity: .3 });
  dog.watchCrash({ ...incident, x: 42 });
  dog.watchCrash({ ...incident, y: 5 });
  dog.watchFight({ position: at(10, 10, 5) }, { position: at(10, 9, 5) });
  dog.watchFight({ position: at(10, 18) }, { position: at(10, 19) });
  assert.equal(dog._alarm, null);
  dog.watchCrash(incident);
  tick(95);
  assert.ok(dog.position.x > 13.2 && dog.position.x <= 13.5);
  assert.equal(dog.speed, 0);
  dog.befriend();
  dog.guard();
  dog.watchFight(player, other);
  assert.equal(dog._alarm, null);
  dog.stopGuarding();
  dog.restAt(player.position);
  dog.watchCrash(incident);
  assert.equal(dog._alarm, null);
  dog.wake();
  dog.watchCrash(incident);
  assert.ok(dog._alarm);
  dog.resetNear(at(20, 22));
  assert.equal(dog._alarm, null);
});

test('las señales del juego usan el único compañero y el aviso de patrulla conserva su prioridad', () => {
  const { dog, player, other, options, tick } = street();
  const game = { dog, player };
  Game.prototype._escucharSucesosDeCombate.call(game);
  const send = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));
  send('street-fight', { attacker: player, hits: [] });
  assert.equal(dog._alarm, null);
  dog.befriend();
  send('street-fight', { attacker: player, hits: [other] });
  tick(30);
  assert.ok(dog._alarm?.moving);
  send('npc-player-hit', { attacker: other, victim: player });
  assert.equal(dog._alarm.since, 0);
  const patrol = { car: { position: at(22, 10) }, police: true };
  options.wanted = 1;
  options.patrols = [patrol];
  let calls = 0;
  window.addEventListener('dog-alert', () => calls++);
  tick(60);
  assert.equal(dog._lookAt, patrol.car.position);
  assert.equal(calls, 1);
  send('vehicle-impact', incident);
  assert.ok(dog._alarm.look.equals(at(10, 10)));
  assert.deepEqual(dog.scene.children, [dog.group]);
  game._eventosCombate.abort();
  dog.destroy();
  send('vehicle-impact', incident);
  assert.equal(dog._alarm, null);
});
