import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { Group, Scene, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Dog } from '../src/entities/Dog.js';
import { BenchRest } from '../src/systems/BenchRest.js';
import { CompanionNavigation } from '../src/systems/CompanionNavigation.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';

beforeEach(() => { globalThis.window = new EventTarget(); });

let source;
async function mount(dog) {
  if (!source) {
    globalThis.ProgressEvent ??= class {};
    const data = readFileSync(new URL('../public/models/perro.glb', import.meta.url));
    const gltf = await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
    source = gltf.scene;
  }
  dog._mountModel(source);
}

// Mismo asiento y caja orientada que registra Bogotá, con el vecino al otro lado.
function bench({ side = 1, yaw = 0, size = 1, fps = 60, from = [0, -2] } = {}) {
  const spot = { x: 104, y: .06, z: 98, rot: yaw };
  const f = Math.sin(yaw), c = Math.cos(yaw);
  const at = (u, v) => new Vector3(spot.x + c * u + f * v, spot.y, spot.z + c * v - f * u);
  const lateral = p => (p.x - spot.x) * c - (p.z - spot.z) * f;
  const front = p => (p.z - spot.z) * c + (p.x - spot.x) * f;
  const dog = new Dog(new Scene(), at(...from), { tamano: size });
  const collisions = new CollisionSystem();
  const w = .83 * Math.abs(c) + .3 * Math.abs(f), d = .3 * Math.abs(c) + .83 * Math.abs(f);
  collisions.addFallObstacle(spot.x - w, spot.z - d, spot.x + w, spot.z + d, spot.y, spot.y + .9, 0, spot);
  const people = [{ stance: 'banca', position: at(-side * .36, .1) }];
  const district = {
    benchSpots: [spot], npcs: people, isWalkableAt: () => true,
    getMovementGroundHeight: () => spot.y, getGroundHeight: () => spot.y
  };
  dog.navigation = new CompanionNavigation(district, collisions);
  dog.befriend();
  const player = { position: at(.385 * side, 1.35), root: new Group(), velocity: new Vector3(),
    canRestOnFoot: () => true, animateScripted() {} };
  const input = { axis: { x: 0, z: 0 }, consumePress: () => false };
  const rest = new BenchRest({ world: { active: district }, player, input, collisions, dog, interaction: {}, stats: { energia: 50 } });
  assert.ok(rest.distance(player.position) < 1.5);
  rest.sit();
  for (let i = 0; i < 3 * fps && !rest.resting; i++) rest.update(1 / fps);
  assert.equal(rest.seat.side, side);
  const options = { bench: rest.seat }, pickups = [];
  function advance(seconds, check) {
    for (let i = 0; i < Math.round(seconds * fps); i++) {
      dog.update(1 / fps, player.position, pickups, people, options);
      check?.();
    }
  }
  return { dog, district, rest, input, player, people, options, at, front, lateral, pickups, advance };
}

test('acude andando por el extremo libre, también en bancas giradas y con otro vecino sentado', () => {
  for (const side of [-1, 1]) for (const [fps, yaw, size] of [[30, 0, .8], [60, Math.PI / 2, 1], [144, -.71, 1.25]]) {
    const { dog, player, people, front, lateral, advance } = bench({ side, fps, yaw, size });
    const prev = dog.position.clone();
    dog.navigation.route = () => assert.fail('el rodeo local no necesita buscar por toda la ciudad');
    advance(6, () => {
      const pos = dog.position;
      assert.ok(pos.distanceTo(prev) <= 3.051 / fps);
      assert.ok(Math.hypot(Math.max(0, Math.abs(lateral(pos)) - .83), Math.max(0, Math.abs(front(pos)) - .30)) > .42 * size);
      assert.ok(pos.distanceTo(people[0].position) > .85);
      prev.copy(pos);
    });
    assert.ok(dog._posture.sit > .98);
    assert.ok(side * lateral(dog.position) > 1.06 && front(dog.position) > .76 && front(dog.position) < .88);
    assert.ok(dog.position.distanceTo(dog._bench.feet) > .3 + .5 * size);
    assert.ok(dog.position.distanceTo(player.position) < 1.6 && dog.position.distanceTo(people[0].position) > 1.55);
  }
});

test('mira primero al jugador, luego al parque sin girar la grupa, se echa y se levanta al salir', async () => {
  const { dog, rest, player, input, options, at, advance, pickups } = bench({ from: [1.225, .82] });
  await mount(dog);
  const start = dog.position.clone();
  advance(2);
  const yaw = dog.group.rotation.y, first = dog._headYaw;
  assert.ok(dog._posture.sit > .95 && dog._lookAt === player.position);
  advance(2.8);
  assert.ok(dog._headYaw - first > 1.25);
  assert.ok(Math.abs(yaw - dog.group.rotation.y) < .01);
  // Una bolsa de basura cerca del parque provoca el aviso periódico sin
  // reiniciar la espera y tenerlo toda la tarde de pie.
  pickups.push({ position: at(3, -.5) });
  advance(6);
  assert.ok(dog._sniffLeft > 0 && dog._lookAt === pickups[0].position);
  assert.ok(Math.abs(yaw - dog.group.rotation.y) < .01);
  assert.ok(dog._posture.lie > .98 && dog.position.equals(start));
  assert.equal(dog.sleeping, false);
  input.axis.z = 1;
  rest.update(1 / 60);
  assert.equal(rest.resting, false);
  options.bench = null;
  advance(1.2);
  assert.ok(!dog._bench && dog._posture.lie < .04);
  player.position.copy(at(1.8, 6));
  advance(3);
  assert.ok(dog.position.distanceTo(player.position) < 2.23);
  dog.destroy();
});

test('respeta los sitios ocupados, espera si no cabe y cede el lugar a quien se acerca', () => {
  const { dog, people, at, advance } = bench({ from: [0, 3] });
  const start = dog.position.clone();
  people.push({ position: at(1.5, 1.15) }, { position: at(-1, 1.12) });
  advance(4);
  assert.ok(dog.position.equals(start) && dog._posture.sit < .01);
  people.length = 1;
  advance(5);
  assert.ok(dog._posture.sit > .95);
  const visitor = at(2.2, 1.12);
  people.push({ position: visitor });
  advance(8, () => assert.ok(dog.position.distanceTo(visitor) > .7));
  assert.ok(dog.position.distanceTo(visitor) > 1.15 && dog._posture.sit > .95);
});

test('el sitio y el camino han de estar libres de agua, tráfico, obstáculos y desniveles', () => {
  for (const kind of ['agua', 'busway', 'road', 'muro', 'nivel', 'carro', 'viaducto']) {
    const { dog, district, at, advance } = bench({ from: [0, 3] });
    if (kind === 'viaducto') {
      dog.position.y = 5;
      district.getMovementGroundHeight = (_, z, y) => y > 3 ? 5 : .06;
    }
    const start = dog.position.clone();
    if (kind === 'agua') district.getWaterInfo = (_, z) => z < 99.83 ? { surfaceY: .36 } : null;
    if (kind === 'nivel') district.getMovementGroundHeight = (_, z) => z < 99.83 ? 5 : .06;
    if (kind === 'muro') district.isWalkableAt = (_, z) => z >= 99.83;
    if (kind === 'carro') dog.navigation.collisions.setVehicles([{ position: at(0, 1.4), group: new Group(), width: 1.8, length: 4.5 }]);
    if (kind === 'road' || kind === 'busway') district.tileTypeAt = () => kind;
    advance(4);
    assert.ok(dog.position.equals(start) && !dog._bench.settled, kind);
  }
});

test('si ya estaba cruzando termina de salir de la calzada, sin volver a entrar desde el andén', () => {
  for (const tile of ['road', 'busway']) {
    const lane = (_, z) => z === 51 ? tile : 'grass';
    const crossing = bench({ from: [1, 4.1] });
    crossing.district.tileTypeAt = lane;
    let clear = false;
    crossing.advance(6, () => {
      const z = crossing.front(crossing.dog.position);
      if (clear) assert.ok(z < 3);
      clear = z < 3;
    });
    assert.ok(clear && crossing.dog._bench.settled);
    const opposite = bench({ from: [1, 6.2] });
    opposite.district.tileTypeAt = lane;
    opposite.advance(3, () => assert.ok(opposite.front(opposite.dog.position) > 5));
    assert.ok(!opposite.dog._bench.settled);
  }
});

test('cuando el andén es más alto que el parque, deja las patas y la cola del lado del pasto', async () => {
  const v = new Vector3();
  for (const size of [.8, 1, 1.25]) for (const side of [-1, 1]) {
    const { dog, district, front, advance } = bench({ size, side, fps: 30 });
    await mount(dog);
    district.getMovementGroundHeight = (_, z) => z >= 99 ? .12 : .06;
    advance(14);
    assert.ok(dog._posture.lie > .98);
    dog.group.updateMatrixWorld(true);
    let reach = -Infinity;
    dog.model.traverse(mesh => {
      if (!mesh.isSkinnedMesh) return;
      for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
        if (v.y < .12) reach = Math.max(reach, front(v));
      }
    });
    assert.ok(reach > .7 && reach < 1);
    assert.equal(dog.position.y, .06);
    dog.destroy();
  }
});

test('la banca no trae por salto a un amigo rezagado ni conserva un destino tras viajar', () => {
  const { dog, player, options, at, advance } = bench({ from: [1.3, 52] });
  const before = dog.position.clone();
  advance(1);
  assert.ok(dog.position.distanceTo(before) < 3.1 && dog.position.distanceTo(before) > .1);
  advance(20);
  assert.ok(dog._bench.settled && dog.position.distanceTo(player.position) < 1.6);
  options.bench = null;
  dog.resetNear(at(8, 7));
  assert.equal(dog._bench, null);
});

test('la guardia, el sueño, las alarmas y el olfato tienen prioridad sobre el descanso en la banca', () => {
  const { dog, player, options, at, advance, pickups } = bench({ from: [1.385, 1.03] });
  dog.isFriend = false;
  advance(.2);
  assert.equal(dog._bench, null);
  dog.befriend();
  dog.guard();
  advance(.2);
  assert.ok(dog.guarding && !dog._bench);
  dog.stopGuarding();
  dog.restAt(player.position);
  advance(.2);
  assert.ok(dog.sleeping && !dog._bench);
  dog.wake();
  dog.resetNear(at(1.385, 1.03));
  advance(4);
  pickups.push({ position: at(1.7, 3) });
  dog._barkTimer = 11;
  advance(.3);
  assert.equal(dog._lookAt, pickups[0].position);
  const patrol = { police: true, car: { position: at(9, 4) } };
  options.patrols = [patrol];
  options.wanted = 1;
  advance(.3);
  assert.equal(dog._lookAt, patrol.car.position);
  dog.watchCrash({ ...at(0, 1.2), severity: .9 });
  advance(.3);
  assert.ok(dog._alarm && !dog._bench);
  advance(9);
  assert.ok(!dog._alarm && dog._bench?.settled);
});
