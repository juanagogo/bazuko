import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Group, Scene, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Cambuche } from '../src/entities/Cambuche.js';
import { Dog } from '../src/entities/Dog.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { CompanionNavigation } from '../src/systems/CompanionNavigation.js';
import { InteractionSystem } from '../src/systems/InteractionSystem.js';
import { pedestrianContact } from '../src/systems/pedestrianContact.js';
import { modeloDelCambuche } from './helpers/modelo-cambuche.js';

const armado = { base: true, techo: true, paredes: true, cama: true, fogon: true, vela: true };
async function parque(t, modelo = true) {
  globalThis.window = new EventTarget();
  const scene = new Scene(), collisions = new CollisionSystem(), npcs = [];
  const district = { map: Array.from({ length: 64 }, () => Array(70)), npcs,
    isWalkableAt: () => true, getGroundHeight: () => .06 };
  const casa = new Cambuche(scene, new Vector3(112.98, .06, 94.64));
  casa.bindCollisions(collisions);
  const dog = new Dog(scene, new Vector3(114.98, 0, 97.64));
  dog.cambuche = casa;
  dog.navigation = new CompanionNavigation(district, collisions);
  dog.resetNear(dog.position);
  dog.befriend();
  t.after(() => { dog.destroy(); casa.dispose(); });
  if (modelo) {
    t.mock.method(GLTFLoader.prototype, 'loadAsync', modeloDelCambuche);
    await casa.preloadModel();
    casa.setBuilt(armado);
  }
  const at = (x, z) => casa.group.localToWorld(new Vector3(x, 0, z));
  const tick = (p, n = 1, hz = 60) => {
    for (let i = 0; i < n; i++) dog.update(1 / hz, p, [], npcs);
  };
  return { dog, casa, at, tick, collisions, npcs };
}

test('desde la calle busca el frente izquierdo por fuera, se echa y vuelve a seguir al salir', async t => {
  const { dog, casa, at, tick, collisions } = await parque(t);
  for (const [built, hz, size] of [[{ base: true }, 30, .8], [{ base: true, techo: true, paredes: true }, 60, 1], [armado, 144, 1.25]]) {
    casa.setBuilt(built);
    dog.setLook({ tamano: size });
    dog.resetNear(at(5, 11));
    const last = dog.position.clone(), contact = {};
    const step = p => {
      tick(p, 1, hz);
      assert.ok(dog.position.distanceTo(last) <= 7.001 / hz);
      assert.ok(dog.navigation.isOpen(dog.position.x, dog.position.z));
      for (const e of collisions.colliders) {
        assert.ok(!pedestrianContact(dog.position, 0, 0, .239, e, contact), 'pared, bulto o soporte');
      }
      last.copy(dog.position);
    };
    for (let i = 0; i < 4 * hz; i++) {
      const u = i / (4 * hz);
      step(at(5 - 4.51 * Math.min(1, u * 1.6), 9 - 8.7 * u));
    }
    const inside = at(.49, .3);
    for (let i = 0; i < 13 * hz; i++) step(inside);
    assert.ok(dog.position.distanceTo(at(-1.02, 1.56)) < .035 && dog._posture.lie > .96);
    assert.ok(!dog.sleeping && !dog.guarding);
    for (let i = 0; i < 4 * hz; i++) step(at(.49, .3 + i * 9 / (4 * hz)));
    const street = at(.49, 9.3);
    for (let i = 0; i < 3 * hz; i++) step(street);
    assert.ok(dog.position.distanceTo(street) < 2.25 && dog._posture.lie < .01);
  }
});

test('al construir se actualiza el patio y quien estaba adentro sale por la puerta', async t => {
  const { dog, casa, tick, at, collisions } = await parque(t, false);
  const nav = dog.navigation, center = at(0, 0), south = at(0, 4), north = at(0, -4);
  assert.ok(nav.clearLine(south, north));
  dog.resetNear(center, true);
  const before = dog.position.clone();
  casa.setBuilt({ base: true, techo: true, paredes: true });
  tick(at(.65, .4));
  assert.ok(dog.position.distanceTo(before) < .12);
  assert.ok(!nav.clearLine(south, north) && !nav.isOpen(center.x, center.z));
  let passed = false;
  for (let i = 0; i < 400; i++) {
    tick(at(.65, .4));
    const q = casa.group.worldToLocal(dog.position.clone());
    if (q.z > .8 && q.z < 1) { assert.ok(q.x > .34 && q.x < 1.5); passed = true; }
    assert.ok(!collisions.colliders.some(e => pedestrianContact(dog.position, 0, 0, .239, e, {})));
  }
  assert.ok(passed && dog._shelter.settled);
  const way = nav.route(south, north);
  assert.ok(way.length);
  assert.ok(way.every((p, i) => nav.clearLine(way[i - 1] ?? south, p)));
  casa.setBuilt({});
  tick(south);
  assert.ok(!dog._shelter && nav.clearLine(south, north));
});

test('la E queda en el cambuche desde dentro y en el perro al arrimarse por el patio', async t => {
  const { dog, casa, tick, at } = await parque(t);
  const player = { position: at(.54, .5) };
  const interaction = new InteractionSystem(player, { items: [] }, { saludMental: 40 });
  interaction.register(casa);
  interaction.register(dog);
  dog.cambucheCerca = true;
  tick(player.position, 390);
  const prompt = (p, press = false) => {
    player.position = p;
    interaction.update(1 / 60, { consumePress: key => press && key === 'KeyE', isDown: () => false });
    return interaction.currentTargetType;
  };
  assert.equal(prompt(at(.49, .7)), 'cambuche');
  assert.equal(prompt(at(-.48, .86)), 'cambuche');
  assert.equal(prompt(at(-1.1, 2.6), true), 'dog');
  assert.ok(dog.guarding && !dog._pet);
  tick(at(8, 10), 360);
  assert.ok(dog.position.distanceTo(dog.guarding) < .17 && dog.position.distanceTo(casa.position) > 3);
  const before = dog.position.clone();
  dog.restAt(at(.54, .42));
  assert.ok(dog.position.equals(before) && !dog.sleeping);
  assert.equal(prompt(dog.guarding, true), 'dog');
  assert.equal(dog.guarding, null);
  assert.equal(interaction.stats.saludMental, 40);
});

test('espera fuera si el sitio tiene ocupante y deja pasar entre los postes', async t => {
  const { dog, at, tick, npcs } = await parque(t);
  const guest = { position: at(-1.02, 1.56) };
  npcs.push(guest);
  tick(at(.48, .3), 380);
  assert.ok(dog.position.distanceTo(guest.position) > 1);
  npcs.pop();
  tick(at(.48, .3), 380);
  assert.ok(dog.position.distanceTo(guest.position) < .03);
  guest.position.copy(at(-1, 2.67));
  npcs.push(guest);
  tick(at(5, 6), 120);
  assert.ok(dog.position.distanceTo(guest.position) > .96);
  npcs.pop();
  tick(at(5, 6), 390);
  assert.ok(dog.position.distanceTo(at(5, 6)) < 2.25);
});

test('rodea los bultos aun si la baldosa más cercana queda del otro lado', async t => {
  const { dog, at, tick } = await parque(t);
  const start = at(-2.165, 1.25);
  dog.resetNear(start, true);
  const nearest = dog.navigation.point(dog.navigation.nearest(start));
  assert.ok(!dog.navigation.clearLine(start, nearest));
  const prev = start.clone();
  for (let i = 0; i < 390; i++) {
    tick(at(.55, .25));
    assert.ok(dog.navigation.clearLine(prev, dog.position));
    prev.copy(dog.position);
  }
  assert.ok(dog.position.distanceTo(at(-1.02, 1.56)) < .03);
});

test('ni el sueño ni la salida meten la cola en un bulto o los apoyos, incluso en talla grande', async t => {
  const { dog, tick, at, collisions } = await parque(t);
  globalThis.ProgressEvent ??= class {};
  const bytes = readFileSync(new URL('../public/models/perro.glb', import.meta.url));
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  dog.setLook({ tamano: 1.25 });
  dog._mountModel(gltf.scene);
  const p = new Vector3(), hit = {};
  const free = () => {
    dog.group.updateMatrixWorld(true);
    dog.model.traverse(mesh => {
      if (!mesh.isSkinnedMesh) return;
      for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
        mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
        for (const e of collisions.colliders) {
          if (pedestrianContact(p, 0, 0, 0, e, hit) && hit.depth > .002) assert.fail('roce ' + hit.depth);
        }
      }
    });
  };
  const player = at(.27, .18);
  tick(player, 300);
  assert.ok(dog._posture.sit > .95);
  free();
  const spot = dog.position.clone();
  tick(player, 540);
  free();
  dog.restAt(player);
  assert.ok(dog.sleeping && dog.position.equals(spot) && !dog._pet);
  free();
  dog.wake();
  for (let i = 0; i < 34; i++) { tick(at(4, 7), 4); free(); }
  tick(at(4, 7), 280);
  assert.ok(dog.position.distanceTo(at(4, 7)) < 2.26);
  const friend = { position: dog.position.clone().add(new Vector3(0, 0, .95)),
    root: new Group(), character: { fitDogPet() {} }, canPetDog: () => true, faceTowards() {} };
  assert.ok(dog.pet(friend));
  tick(friend.position);
  assert.ok(dog._pet && !dog._shelter.waiting);
  assert.equal(dog.pet(friend), false, 'se conserva el enfriamiento');
});
