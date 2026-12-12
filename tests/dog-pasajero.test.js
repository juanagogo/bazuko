import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Box3, Group, Scene, Vector3 } from 'three';
import { Game } from '../src/core/game.js';
import { Dog } from '../src/entities/Dog.js';
import { Car } from '../src/entities/Car.js';
import { CarjackSystem, CARJACK, distanceToCarBody } from '../src/systems/CarjackSystem.js';
import { CompanionNavigation } from '../src/systems/CompanionNavigation.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';

beforeEach(() => { globalThis.window = new EventTarget(); });
const at = (x, z) => new Vector3(x, 0, z);

function paseo({ model = 'citadino', x = 0, z = -2.85, yaw = 0 } = {}) {
  const scene = new Scene();
  const car = new Car(scene, at(10, 10), yaw, { kind: 'carro', model });
  const dog = new Dog(scene, car.group.localToWorld(at(x, z)));
  const collisions = new CollisionSystem();
  const district = {
    map: Array.from({ length: 15 }, () => Array(15).fill('sidewalk')),
    isWalkableAt: () => true, getGroundHeight: () => 0,
    trafficPedestrians: [dog], npcs: []
  };
  dog.navigation = new CompanionNavigation(district, collisions);
  collisions.setVehicles([car]);
  dog.befriend();
  const player = car.driverDoor();
  const carjack = { car, speed: 0 };
  const options = { carjack, patrols: [] };
  const tick = (count = 1) => {
    for (let i = 0; i < count; i++) dog.update(1 / 60, player, [], district.npcs, options);
  };
  return { car, dog, district, collisions, player, options, carjack, tick };
}

test('espera a que el conductor deje libre el asiento al subir por la puerta del pasajero', () => {
  const { dog, car, carjack, tick } = paseo({ z: 2.45 });
  carjack.transition = { kind: 'enter', lado: 1, phase: 'slip' };
  tick(90);
  assert.equal(dog.state, 'board');
  dog.watchCrash({ ...car.position, severity: 1 });
  assert.equal(dog._alarm, null);
  assert.ok(!dog.riding);
  carjack.transition.phase = 'close';
  tick(42);
  assert.ok(!dog.riding);
  carjack.transition = null;
  tick(36);
  assert.equal(dog.riding, car);
  dog.destroy(); car.dispose();
});

test('si quedó afuera cuando chocan deja más espacio y no sale tras el carro', () => {
  const { dog, car, player, carjack, tick, collisions } = paseo({ z: 2.45 });
  carjack.speed = 7;
  tick();
  dog.watchCrash({ ...car.position, severity: .9 });
  for (let i = 0; i < 210; i++) {
    const before = dog.position.clone();
    car.position.x += carjack.speed / 60;
    player.copy(car.position);
    collisions.setVehicles([car]);
    tick();
    assert.ok(!dog.riding && dog.position.distanceTo(before) < .05);
    assert.ok(distanceToCarBody(dog.position, car) > 1.3);
  }
  assert.equal(dog._alarm, null);
  assert.ok(dog.position.z > 13.6 && Math.abs(dog.position.x - 10) < .01);
  dog.destroy(); car.dispose();
});

test('con Y se acerca, salta, viaja con la suspensión, avisa y baja por el lado libre', () => {
  const { car, dog, district, collisions, player, options, tick } = paseo();
  const group = dog.group;
  const game = {
    cars: [car], traffic: { vehicles: [] }, collisions, world: { active: district },
    player: { position: player, root: new Group(), velocity: new Vector3() },
    cameraRig: { mode: 'third-person', yaw: 0, pitch: .22, distance: 5.5 },
    steal: { buscado: 0 }, stats: { salud: 100, addXP() {} }
  };
  const driver = options.carjack = new CarjackSystem(game);
  const pressed = new Set([CARJACK.key]);
  const input = { axis: { x: 0, z: 0 }, isDown: () => false, consumePress: key => pressed.delete(key) };
  const states = new Set();
  const step = () => {
    driver.update(1 / 60, input);
    collisions.setVehicles([car]);
    tick();
    states.add(dog.state);
  };
  for (let i = 0; i < 70; i++) {
    step();
    if (driver.transition?.phase === 'grab') assert.ok(!dog.riding, 'espera a que abra la puerta');
  }
  assert.deepEqual([...states], ['follow', 'board', 'ride']);
  assert.ok(dog.group === group && dog.riding === car && group.parent === car.vehicle.bodyVisual);
  // El Chato llega antes de que el conductor cierre la puerta. Medir los 85 pasos
  // de aceleración desde el momento en que el jugador recupera el volante.
  const origen = car.position.clone();
  input.axis.z = -1;
  for (let i = 0; driver.transition && i < 60; i++) {
    step();
    assert.ok(dog.riding === car);
    assert.ok(origen.distanceTo(car.position) < .001);
  }
  assert.equal(driver.transition, null);
  assert.equal(car.puerta, null);
  assert.ok(group.position.z > 0 && dog._posture.sit === 1);
  assert.equal(district.trafficPedestrians.length, 0);
  const local = group.position.clone();
  let alerts = 0;
  window.addEventListener('dog-alert', () => alerts++);
  options.patrols.push({ police: true, car: { position: at(21, 20) } });
  options.wanted = 1;
  for (let i = 0; i < 85; i++) {
    step();
    assert.ok(dog.position.distanceTo(car.vehicle.bodyVisual.localToWorld(local.clone())) < 1e-6);
    assert.equal(dog.speed, 0);
  }
  assert.ok(car.position.x > 15 && dog.position.x > 15);
  assert.equal(alerts, 1);
  input.axis.z = 0;
  input.isDown = key => key === 'Space';
  for (let i = 0; i < 90; i++) step();
  // El muro ocupa todo el costado del pasajero.
  collisions.colliders.push({ box: new Box3(at(0, 11.1), new Vector3(40, 3, 14)) });
  pressed.add(CARJACK.key);
  step();
  assert.ok(!driver.car && !dog.riding && dog.state === 'jump');
  assert.ok(dog.position.z < car.position.z && dog.position.distanceTo(driver.transition.to) > .8);
  for (let i = 0; i < 40; i++) {
    step();
    assert.ok(distanceToCarBody(dog.position, car) > .52);
  }
  assert.ok(dog.group === group && group.parent === dog.scene);
  assert.deepEqual(district.trafficPedestrians, [dog]);
  assert.equal(group.scale.x, dog.look.tamano);
  player.z -= 6;
  tick(150);
  assert.ok(dog.position.distanceTo(player) < 2.3);
});

test('al bajarse por el costado del pasajero rodea el carro girado para volver junto al conductor', () => {
  for (const yaw of [0, .84, -1.4]) {
    const { dog, car, carjack, tick, player } = paseo({ yaw, model: 'pickup', z: 2.6 });
    tick(120);
    assert.ok(dog.riding === car);
    carjack.car = null;
    tick(18);
    assert.ok(car.group.worldToLocal(dog.position.clone()).z > car.width / 2);
    for (let i = 0; i < 180; i++) {
      tick();
      assert.ok(distanceToCarBody(dog.position, car) > .28);
    }
    assert.ok(dog.position.distanceTo(player) < 2.3);
  }
});

test('si no hay dónde bajar espera y descarta un carril donde viene un bus', () => {
  const { dog, car, carjack, tick, district } = paseo();
  tick(120);
  carjack.car = null;
  district.isWalkableAt = () => false;
  tick(60);
  assert.ok(dog.riding === car && dog.state === 'ride');
  district.isWalkableAt = () => true;
  district.busServices = [{ position: at(2, 12), length: 7, width: 2, heading: at(1, 0), speed: 11 }];
  tick(50);
  assert.ok(!dog.riding && dog.position.z < car.position.z);
  assert.deepEqual(district.trafficPedestrians, [dog]);
});

test('conductor ya en marcha, buseta, guardia, sueño o falta de amistad impiden el viaje', () => {
  for (const reason of ['movimiento', 'buseta', 'guardia', 'dormido', 'callejero']) {
    const { dog, carjack, tick } = paseo(reason === 'buseta' ? { model: 'buseta' } : {});
    if (reason === 'movimiento') carjack.speed = 8;
    if (reason === 'guardia') dog.guard();
    if (reason === 'dormido') dog.sleeping = true;
    if (reason === 'callejero') dog.isFriend = false;
    tick(150);
    assert.ok(!dog.riding && dog.group.parent === dog.scene, reason);
  }
});

test('si no alcanzó a subir sale de la trayectoria y solo recupera la distancia al bajar el jugador', () => {
  const { dog, car, carjack, player, tick, collisions } = paseo({ x: 9, z: .35 });
  carjack.speed = 7;
  for (let i = 0; i < 600; i++) {
    car.position.x += carjack.speed / 60;
    player.copy(car.position);
    collisions.setVehicles([car]);
    tick();
    assert.ok(!dog.riding && dog.position.x < 20);
    assert.ok(distanceToCarBody(dog.position, car) > .45, 'sale antes de que pase la rueda');
  }
  assert.ok(dog.position.distanceTo(player) > 45);
  player.copy(car.driverDoor());
  carjack.car = null;
  tick();
  assert.ok(distanceToCarBody(dog.position, car) > .6 && dog.position.distanceTo(player) < 5);
  tick(180);
  assert.ok(dog.position.distanceTo(player) < 2.3);
});

test('cancelar, descansar y destruir no dejan un perro en el carro ni duplican el peatón', () => {
  const { dog, car, carjack, tick, district, player } = paseo();
  tick(9);
  carjack.car = null;
  tick(60);
  assert.ok(!dog.riding && dog.group.parent === dog.scene);
  carjack.car = car;
  tick(120);
  assert.ok(dog.riding === car);
  assert.equal(dog.guard(), false);
  dog.setLook({ tamano: 1.25, accesorio: 'gorra' });
  dog.restAt(player);
  assert.ok(!dog.riding && dog.sleeping && dog.group.parent === dog.scene);
  assert.equal(dog.group.scale.x, 1.25);
  assert.deepEqual(district.trafficPedestrians, [dog]);
  dog.wake();
  tick(150);
  assert.ok(dog.riding === car);
  dog.destroy();
  assert.equal(dog.group.parent, null);
  assert.ok(!district.trafficPedestrians.includes(dog));
});

test('si el jugador regresa a recogerlo espera una parada estable y aprovecha el puesto libre', () => {
  const { dog, carjack, car, tick } = paseo({ z: 2.5 });
  carjack.speed = 4;
  tick(45);
  carjack.speed = 0;
  tick(23);
  assert.ok(!dog.riding, 'una frenada no lo manda a cruzar');
  tick(120);
  assert.ok(dog.riding === car);
});

test('pausar, guardar, recargar y viajar al volante nunca persiste ni arrastra el puesto de El Chato', () => {
  const { car, dog, district, player, options, tick, collisions } = paseo();
  const store = { serialize: () => ({}), deserialize() {} };
  let data;
  const game = Object.assign(Object.create(Game.prototype), {
    cars: [car], traffic: { vehicles: [] }, collisions, world: { active: district },
    player: { position: player, root: new Group(), velocity: new Vector3() }, dog,
    cameraRig: { mode: 'third-person', yaw: 0, pitch: .22, distance: 5.5, follow() {} },
    stats: { ...store, salud: 100 }, clock: { ...store, day: 1, hour: 23.8 },
    inventory: store, talents: store, diseases: store,
    save: { save: value => { data = JSON.parse(JSON.stringify(value)); } },
    interaction: {}, input: { endFrame() {} }, menu: { isOpen: true },
    performanceHUD: { update: () => false }, _effectiveQuality: 'alta',
    renderer: { effectiveQuality: 'alta', resolution: { resetWindow() {} } }
  });
  const driver = options.carjack = game.carjack = new CarjackSystem(game);
  driver.enter({ car, alVolante: true });
  tick(120);
  assert.ok(dog.riding === car && game.paused);
  const original = dog.position.clone(), time = dog.time;
  const visual = car.position.clone().add(at(.24, .16));
  game.carjack = { car, posicionVisual: visual, rumboVisual: .1 };
  game._dibujarEscena = (_, quality, active) => {
    assert.equal(active, false);
    assert.ok(dog.group.getWorldPosition(new Vector3()).distanceTo(original) > .1);
    assert.ok(dog.position.equals(original), 'la pose visual no cambia las coordenadas del juego');
  };
  game._renderFrame(1, false);
  game._renderFrame(500, false);
  assert.equal(dog.time, time);
  assert.ok(dog.group.getWorldPosition(new Vector3()).distanceTo(original) < 1e-6);
  game.carjack = driver;
  dog.setLook({ tamano: 1.25, accesorio: 'gorra', pelaje: 'crema' });
  game._save();
  assert.deepEqual(data.dog, { isFriend: true, look: dog.look, cuida: false });
  const reloaded = new Dog(new Scene(), at(12, 12));
  const next = Object.assign(Object.create(Game.prototype), {
    dog: reloaded, inventory: store, stats: store, clock: store, talents: store, diseases: store,
    player: { position: new Vector3() }, world: { active: district }
  });
  assert.equal(next._loadIfSave(data), true);
  assert.ok(reloaded.isFriend && !reloaded.riding && reloaded.group.parent === reloaded.scene);
  assert.deepEqual(reloaded.look, dog.look);
  assert.equal(reloaded.group.scale.x, 1.25);
  game.relocatePlayer({ x: 22, z: 22 }, { minutes: 20, fade: false });
  assert.ok(!driver.car && !driver.transition && !dog.riding && dog.group.parent === dog.scene);
  assert.ok(game.player.root.visible && !game.player.atWheel && dog.state === 'idle');
  assert.ok(player.equals(at(22, 22)) && dog.position.equals(player));
  assert.equal(game.clock.day, 2);
  assert.deepEqual(district.trafficPedestrians, [dog]);
  tick(30);
  assert.ok(!dog.riding && dog.position.equals(player));
});
