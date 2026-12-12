import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Scene, Vector3 } from 'three';
import { AguaLlantas } from '../src/systems/AguaLlantas.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { perfilSalpicadura } from '../src/systems/perfilSalpicadura.js';

function escena(t, x = .08, z = 2.65) {
  const agua = new AguaLlantas(new Scene(), 15);
  t.after(() => agua.dispose());
  const car = { position: new Vector3(-3, 0, 0), group: new Group(), length: 4, width: 1.8 };
  const v = { car, speed: 12 };
  const voces = [], contactos = [], olas = [];
  const charcos = {
    material: { visible: true },
    surfaceAt: (x, y, z) => x >= 0 && x <= .22 && y < .07 && z > .4 ? 9 : 0,
    step: (...args) => olas.push(args)
  };
  const player = {
    position: new Vector3(x, .12, z),
    reactToSplash(...args) { contactos.push(args); return false; }
  };
  const game = {
    player, collisions: new CollisionSystem(), aguaLlantas: agua,
    world: { active: { streetPuddles: charcos } }, traffic: { vehicles: [v] },
    weather: { wetness: 1 }, audio: { playWheelSplash: (...args) => voces.push(args) }
  };
  function avanzar(dt = 1 / 60) {
    car.position.x += dt * v.speed;
    game.collisions.setVehicles([car]);
    agua.update(dt, game);
  }
  return { game, agua, v, car, voces, contactos, olas, avanzar, charcos };
}

for (const hz of [20, 30, 60, 120]) test(`el tráfico moja una sola vez por rueda al llegar al andén a ${hz} Hz`, t => {
  const { agua, contactos, voces, olas, avanzar } = escena(t);
  let emision, llegada;
  for (let i = 1; i <= hz * 2; i++) {
    avanzar(1 / hz);
    if (olas.length && !emision) emision = i;
    if (contactos.length && !llegada) llegada = i;
  }
  assert.equal(olas.length, 2, 'cada eje genera una sola onda en el charco de 22 cm');
  assert.equal(voces.length, 1, 'los dos ejes comparten el sonido del paso');
  assert.equal(contactos.length, 2, 'un contacto por rueda aunque el jugador no acepte el gesto');
  const [ox, oz, fuerza] = contactos[0];
  assert.ok(ox >= 0 && ox <= .11 && oz > .7 && oz < .9 && fuerza > .9 && fuerza <= 1);
  const distancia = 2.65 - oz;
  const retraso = distancia / perfilSalpicadura(.52).lateral;
  assert.ok(Math.abs((llegada - emision) / hz - retraso) <= 1 / hz + 1e-8);
  assert.equal(agua.visual.malla.visible, false);
  assert.equal(agua.enVuelo.length, 0);
});

test('una cuneta sin alcance, un pasajero y los pies a otra altura no reciben el gesto', t => {
  for (const modo of ['otro lado', 'lento', 'puente', 'cabina', 'tapia', 'otro carro']) {
    const { car, v, avanzar, contactos, game, olas } = escena(t);
    if (modo === 'otro lado') game.player.position.z *= -1;
    if (modo === 'lento') v.speed = 5;
    if (modo === 'puente') game.player.position.y = 3;
    if (modo === 'cabina') game.carjack = { car: {} };
    if (modo === 'tapia') game.collisions.addFallObstacle(-1, 1.4, 1, 1.6, .12, 1.7);
    const barrera = { position: new Vector3(0, 0, 1.6), group: new Group(), length: 4, width: 1.1 };
    if (modo === 'otro carro') {
      const set = game.collisions.setVehicles.bind(game.collisions);
      game.collisions.setVehicles = () => set([car, barrera]);
    }
    for (let i = 0; i < 120; i++) avanzar();
    assert.equal(olas.length, 2);
    assert.equal(contactos.length, 0, modo);
  }
});

test('un sardinel bajo el chorro deja pasar el agua, el tiempo de pausa no la acerca', t => {
  const { game, agua, car, contactos } = escena(t, 0, 2);
  game.collisions.addFallObstacle(-.1, 1.4, .1, 1.6, -.01, .12);
  agua.lanzar(car, 0, 0, .75, .54, 0, 2, 1);
  agua.update(.1, game);
  for (let i = 0; i < 5; i++) agua.update(0, game);
  assert.equal(contactos.length, 0);
  assert.equal(agua.enVuelo[0].tiempo, .1);
  agua.update(.21, game);
  assert.equal(contactos.length, 1);
  agua.lanzar(car, 0, 0, .75, .54, 0, 2, 1);
  agua.reset();
  for (let i = 0; i < 60; i++) agua.update(1 / 60, game);
  assert.equal(contactos.length, 1);
  assert.equal(agua.visual.malla.visible, false);
});

test('un coche reaparecido, duplicado, casi quieto o fuera de alcance no inventa una pasada', t => {
  for (const modo of ['reaparece', 'al volante', 'seco', 'sin llenar', 'despacio', 'lejano']) {
    const { car, game, charcos, avanzar, olas, contactos, voces, v } = escena(t);
    if (modo === 'al volante') game.carjack = { car };
    if (modo === 'seco') game.weather.wetness = 0;
    if (modo === 'sin llenar') charcos.material.visible = false;
    if (modo === 'despacio') v.speed = 4.4;
    if (modo === 'lejano') game.player.position.x = 72;
    avanzar();
    if (modo === 'reaparece') {
      car.position.x = 1.05;
      avanzar();
    }
    for (let i = 0; i < 100; i++) avanzar();
    assert.deepEqual([olas.length, contactos.length, voces.length], [0, 0, 0], modo);
  }
});
