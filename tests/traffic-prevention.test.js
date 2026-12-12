import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { TrafficRoute } from '../src/world/bogota/TrafficRoute.js';
import { TrafficSignals, TrafficSystem } from './helpers/traffic-world.js';

// Recta sin intersecciones. A 43 km/h los 42 m hasta el obstáculo dan para
// frenar con suavidad siempre que el conductor mire antes de llegar al cruce.
function recta(t, { derecha = 300, cantidad = 1 } = {}) {
  const route = new TrafficRoute(0, derecha, 0, 250, 3.2);
  const traffic = new TrafficSystem(new THREE.Scene(), [route], { carsPerRoute: cantidad, random: () => .5 });
  t.after(() => traffic.dispose());
  const [auto, lider] = traffic.vehicles;
  for (const vehicle of traffic.vehicles) {
    vehicle.distance = (vehicle === auto ? 15 : 57) - 3.2;
    vehicle.speed = vehicle === auto ? 12 : 7;
    vehicle.cruiseSpeed = vehicle.speed;
    route.sample(vehicle.distance, vehicle.car.position, new THREE.Vector3());
    vehicle.car.group.rotation.y = 0;
  }
  const pitos = [];
  const recibir = e => pitos.push(e.detail);
  window.addEventListener('car-honk', recibir);
  t.after(() => window.removeEventListener('car-honk', recibir));
  return { traffic, auto, lider, pitos };
}

function carroJugador(traffic, x = 57, z = 0) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  traffic.setParkedCars([{ group, position: group.position, width: 1.8, length: 4.2, driven: true }]);
  return group;
}

test('un peatón que llega al carril encuentra al carro frenando, con separación y sin latigazo a 30, 60 y 120 Hz', t => {
  const posiciones = [];
  for (const hz of [30, 60, 120]) {
    const { traffic, auto, pitos } = recta(t);
    const position = new THREE.Vector3(57, 0, -5);
    const pedestrians = [{ position }];
    let pico = 0;
    for (let i = 1; i <= 10 * hz; i++) {
      position.z = -5 + 1.2 * i / hz;
      const antes = auto.speed;
      traffic.update(1 / hz, { pedestrians });
      pico = Math.max(pico, (antes - auto.speed) * hz);
      if (i === 2 * hz) assert.ok(auto.speed < 10 && position.z < -2, 'frena antes de que pise el carril');
      if (Math.abs(position.z) < auto.car.width / 2 + .4) {
        assert.ok(position.x - auto.car.position.x > auto.car.length / 2 + .4, 'respeta al peatón');
      }
      if (i === 5 * hz) posiciones.push(auto.car.position.x);
    }
    assert.ok(pico <= auto.braking + .1, 'sin cortar la velocidad en el último cuadro, pico ' + pico);
    assert.ok(auto.speed > 4 && auto.car.position.x > position.x, 'retoma la marcha al salir el peatón');
    assert.equal(pitos.length, 0);
  }
  assert.ok(Math.max(...posiciones) - Math.min(...posiciones) < .5);
});

test('descarta al que se aleja, pasa antes, va por el viaducto o queda más allá de la esquina', t => {
  for (const [z, vz, y, derecha] of [[-5, -1.2, 0], [-4, 4, 0], [-5, 1.2, 7.82], [-5, 1.2, 0, 48]]) {
    const { traffic, auto } = recta(t, { derecha });
    const position = new THREE.Vector3(57, y, z);
    const pedestrians = [{ position }];
    for (let i = 0; i < 30; i++) {
      position.z += vz / 60;
      traffic.update(1 / 60, { pedestrians });
      assert.equal(auto.crucePrevisto, Infinity);
      if (!derecha) assert.equal(auto.speed, 12);
    }
  }
});

test('anticipa el carro del jugador que se atraviesa, sin duplicarlo como peatón ni chocarlo', t => {
  const { traffic, auto } = recta(t);
  const carro = carroJugador(traffic, 57, -11);
  carro.rotation.y = -Math.PI / 2;
  const player = carro.position;
  for (let i = 0; i < 6 * 60; i++) {
    player.z += 3 / 60;
    traffic.update(1 / 60, { player, onPlayerHit: () => assert.fail('el conductor va sentado') });
    assert.equal(auto.playerClearance, Infinity);
    if (i === 120) assert.ok(auto.speed < 10 && player.z < -4);
    if (Math.abs(player.z) < 3) assert.ok(player.x - auto.car.position.x > auto.car.length / 2 + .9);
  }
});

test('un carro atravesado recibe un solo aviso mientras bloquea la fila, un rojo ninguno', t => {
  for (const rojo of [false, true]) {
    const { traffic, auto, pitos } = recta(t);
    const carro = !rojo && carroJugador(traffic);
    if (rojo) traffic.signals = { blocks: p => p.x >= 54 };
    for (let i = 0; i < 14 * 60; i++) {
      const antes = auto.speed;
      traffic.update(1 / 60, { player: carro ? carro.position : null });
      assert.ok((antes - auto.speed) * 60 <= auto.braking + .1);
      assert.notEqual(auto._driveContext.turnSignal, 'hazard');
    }
    assert.equal(auto.speed, 0);
    assert.equal(pitos.length, rojo ? 0 : 1);
    const x = auto.car.position.x;
    if (carro) carro.position.z = 8;
    traffic.signals = null;
    traffic.update(.1);
    assert.equal(auto.car.position.x, x);
    for (let i = 0; i < 40; i++) traffic.update(.05);
    assert.ok(auto.car.position.x > x + 1);
  }
});

test('emergencia a corta distancia enciende las dos direccionales y las apaga al pasar el peligro', t => {
  const { traffic, auto } = recta(t);
  const carro = carroJugador(traffic, 35);
  traffic.update(.05, { player: carro.position });
  assert.equal(auto._driveContext.turnSignal, 'hazard');
  assert.ok(auto.speed > 11.9 && auto.speed < 12);
  for (let i = 0; i < 80; i++) traffic.update(.05, { player: carro.position });
  assert.ok(auto.speed < .1 && auto.car.position.x + auto.car.length / 2 < 35 - 2.1);
  assert.equal(auto._driveContext.turnSignal, null);
});

test('si el jugador irrumpe sin distancia para frenar, avisa hasta terminar la parada por impacto', t => {
  const { traffic, auto } = recta(t);
  const player = auto.car.position.clone();
  player.x += auto.car.length / 2 + .6;
  let impactos = 0;
  traffic.update(.05, { player, onPlayerHit: () => impactos++ });
  assert.equal(impactos, 1);
  assert.ok(auto.speed > 11, 'el contacto conserva la inercia');
  let parada = false;
  for (let i = 0; i < 10 * 20; i++) {
    if (auto.impactStop) {
      assert.equal(auto._driveContext.turnSignal, 'hazard');
      parada ||= auto.speed === 0;
    }
    traffic.update(.05);
  }
  assert.ok(parada);
  assert.equal(auto._driveContext.turnSignal, null);
  assert.ok(auto.speed > 0);
});

test('seguir a un carro en marcha mantiene el flujo sin arrancar y parar ni pitar', t => {
  const { traffic, auto, lider, pitos } = recta(t, { cantidad: 2 });
  for (let i = 0; i < 20 * 60; i++) {
    traffic.update(1 / 60);
    assert.ok(auto.speed > 5);
    assert.ok(lider.car.position.x - auto.car.position.x > (lider.car.length + auto.car.length) / 2 + 1);
  }
  assert.ok(lider.car.position.x - auto.car.position.x < 20);
  assert.ok(Math.abs(auto.speed - lider.speed) < .5);
  assert.equal(pitos.length, 0);
});

test('si el verde se acaba entre los dos cruces del desvío, espera antes del primero y despeja al siguiente verde', t => {
  const route = new TrafficRoute(22, 214, 152, 190, 3.2);
  const traffic = new TrafficSystem(new THREE.Scene(), [route], { carsPerRoute: 1, random: () => .5 });
  t.after(() => traffic.dispose());
  const signals = traffic.signals = new TrafficSignals();
  const [vehicle] = traffic.vehicles;
  vehicle.distance = route.length / 2 + (214 - 3.2 - 150);
  route.sample(vehicle.distance, vehicle.car.position, new THREE.Vector3());
  vehicle.car.group.rotation.y = Math.PI;
  vehicle.speed = 8.4;
  assert.ok(Math.abs(vehicle.car.position.x - 150) < 1e-6);
  const first = signals.nodes.find(node => node.x1 === 133 && node.z0 === 187);
  for (let i = 0; i < 31 * 20; i++) {
    const time = 119.6 + i / 20;
    signals.update(time);
    traffic.update(.05);
    if (time < 144) assert.ok(!traffic._overlapsNode(vehicle.car, first), 'mantiene libre el cruce');
  }
  assert.ok(vehicle.car.position.x < 121);
});

test('el auxilio espera al peatón que tapa el punto de parada y llega cuando se aparta a 30, 60 y 120 Hz', t => {
  for (const hz of [30, 60, 120]) {
    const route = new TrafficRoute(0, 80, 0, 55, 3);
    const traffic = new TrafficSystem(new THREE.Scene(), [route], { carsPerRoute: 0, policeCount: 1, random: () => .2 });
    t.after(() => traffic.dispose());
    const [patrulla] = traffic.vehicles;
    patrulla.distance = 2;
    route.sample(patrulla.distance, patrulla.car.position, new THREE.Vector3());
    patrulla.car.group.rotation.y = 0;
    const victim = { position: new THREE.Vector3(35, .12, 0) };
    const peaton = { position: new THREE.Vector3(32, .12, 0) };
    assert.ok(traffic.respondToEmergency({ position: victim.position, victim, accusedPlayer: false }));
    const respuesta = traffic.emergencyResponse;
    const pedestrians = [victim, peaton];
    for (let i = 0; i < 13 * hz; i++) traffic.update(1 / hz, { pedestrians });
    assert.equal(patrulla.speed, 0);
    assert.ok(patrulla.car.position.x + patrulla.car.length / 2 < peaton.position.x - .8);
    assert.equal(respuesta.onScene, false);
    peaton.position.z = 5;
    for (let i = 0; i < 12 * hz && !respuesta.onScene; i++) traffic.update(1 / hz, { pedestrians });
    assert.equal(respuesta.onScene, true, 'maniobra completa a ' + hz + ' Hz');
    assert.equal(patrulla.speed, 0);
    assert.ok(patrulla.car.position.x + patrulla.car.length / 2 < victim.position.x - .8);
    assert.equal(patrulla.car._turnSignal, 'hazard');
  }
});
