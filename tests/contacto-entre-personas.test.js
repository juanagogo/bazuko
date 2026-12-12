import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Scene, Vector3 } from 'three';
import { Game } from '../src/core/game.js';
import { Player } from '../src/entities/Player.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';

const radius = .4, touch = .67;
const resident = (x, y, z, stance) => ({ person: {}, stance, position: new Vector3(x, y, z) });

// Las mismas entradas y lista de gente que usa Game en una partida de escritorio.
test('andando o corriendo, puede parar frente a la vecina y rodearla a 10 y 60 cuadros por segundo', () => {
  for (const hz of [10, 60]) for (const isRunning of [false, true]) {
    const input = { axis: { x: 1, z: 0 }, isRunning, consumePress: () => false };
    const player = new Player(new Scene(), input);
    const npc = resident(102.6, 0, 94.2, 'charlar');
    const home = npc.position.clone();
    player.position.copy(home); player.position.x -= 2.25;
    const game = Object.assign(Object.create(Game.prototype), {
      player, input, collisions: new CollisionSystem(), cameraRig: { camera: null },
      world: { active: { trafficPedestrians: [npc] } }
    });
    const walk = (x, z, seconds) => {
      input.axis.x = x; input.axis.z = z;
      for (let i = 0; i < Math.round(seconds * hz); i++) {
        game._updatePlayerMovement(1 / hz);
        assert.ok(player.position.distanceTo(npc.position) >= touch - 1e-8);
      }
    };
    walk(1, 0, 1.8);
    assert.ok(Math.abs(player.position.x - home.x + touch) < 1e-8);
    assert.ok(player.speed < 1e-8);
    walk(0, -1, .6); walk(1, 0, 1);
    assert.ok(player.position.x > home.x + 1.3);
    assert.deepEqual(npc.position, home);
    player.dispose();
  }
});

test('un paso de varios metros encuentra al primero, deja salir de un solape y respeta a quienes están en otro piso', () => {
  const ground = resident(0, 0, 0), further = resident(1, 0, 0);
  const collisions = new CollisionSystem();
  const sweep = (x, end, y, people) => {
    const from = new Vector3(x, y, 0), delta = new Vector3(end - x, 0, 0);
    return collisions.resolveMove(from, delta, radius, from, people).x;
  };
  assert.ok(Math.abs(sweep(-4, 4, 0, [further, ground]) + touch) < 1e-8);
  assert.equal(sweep(-.3, -.3, 0, [ground]), -.3);
  assert.equal(sweep(-.3, -1, 0, [ground]), -1);
  assert.ok(Math.abs(sweep(-.3, .1, 0, [ground]) + .3) < 1e-9);
  assert.equal(sweep(-4, 4, 2.5, [ground]), 4);
  assert.equal(sweep(-4, 4, 0, [resident(0, 2.5, 0)]), 4);
  assert.equal(sweep(-4, 4, 1.2, [resident(0, 0, 0, 'banca')]), 4);
  assert.ok(Math.abs(sweep(-4, 4, 1.2, [ground]) + touch) < 1e-8);
  assert.equal(sweep(-4, 4, 0, [{ position: ground.position }, { ...ground, koState: 'down' },
    { ...ground, _disposed: true }]), 4);
});

test('al bordear un hombro contra una pared o una segunda persona conserva el espacio de ambos', () => {
  const collisions = new CollisionSystem();
  collisions.colliders.push({ box: new Box3(new Vector3(-3, 0, .8), new Vector3(3, 4, 2)) });
  const people = [resident(0, 0, 0), resident(0, 0, -.9)];
  const delta = new Vector3(.21, 0, .035), from = new Vector3(), at = new Vector3(-2, 0, .05);
  for (let i = 0; i < 35; i++) {
    from.copy(at);
    collisions.resolveMove(from, delta, radius, at, people);
    for (const npc of people) assert.ok(at.distanceTo(npc.position) >= touch - 1e-8);
    assert.ok(at.z <= .4 + 1e-8);
  }
  assert.ok(at.x < 0 && at.x > -1);
  assert.ok(at.z > .25, 'conservó la parte tangencial del paso');
});

test('tras alcanzar una pared, el resto del paso tropieza con la persona situada a lo largo del muro', () => {
  const collisions = new CollisionSystem(), npc = resident(2.5, 0, .6);
  const wall = new Box3(new Vector3(-3, 0, 1), new Vector3(6, 4, 2));
  collisions.colliders.push({ box: wall });
  // En la diagonal original no está el vecino. La pared se alcanza en (0,8; 0,6)
  // y el resto del desplazamiento sí encuentra al vecino junto a ella.
  const at = collisions.resolveMove(new Vector3(), new Vector3(4, 0, 3), radius, new Vector3(), [npc]);
  assert.ok(Math.abs(at.x - (npc.position.x - touch)) < 1e-8);
  assert.ok(Math.abs(at.z - .6) < 1e-8);
  assert.deepEqual(npc.position, new Vector3(2.5, 0, .6));
});
