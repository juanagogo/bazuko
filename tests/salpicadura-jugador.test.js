import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Box3, Quaternion, Scene, Texture, TextureLoader, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Player } from '../src/entities/Player.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { rng } from '../src/world/bogota/textures.js';

// Esqueleto y animaciones del juego. Los glTF se leen en disco, sin decodificar imágenes.
function modelosLocales(t) {
  t.mock.method(Math, 'random', rng(3141)); // misma fase de reposo con cada ejecución
  const ruta = url => new URL('../public' + url, import.meta.url);
  const fetch = globalThis.fetch;
  globalThis.ProgressEvent ??= class {};
  t.mock.method(globalThis, 'fetch', async (url, ...args) => {
    if (url === '/models/personaje/catalogo.json') return new Response(readFileSync(ruta(url)));
    assert.ok((url.url ?? url).startsWith('data:'));
    return fetch(url, ...args);
  });
  t.mock.method(TextureLoader.prototype, 'loadAsync', async () => new Texture());
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async function (url) {
    const bytes = readFileSync(ruta(url));
    if (url.endsWith('.glb')) return this.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    const gltf = JSON.parse(bytes);
    for (const b of gltf.buffers) {
      b.uri = 'data:application/octet-stream;base64,' + readFileSync(new URL(b.uri, ruta(url))).toString('base64');
    }
    for (const mesh of gltf.meshes) for (const part of mesh.primitives) delete part.material;
    return this.parseAsync(JSON.stringify(gltf), '');
  });
}

function calle(t, hz = 60) {
  const input = { axis: { x: 0, z: 0 }, keys: new Set(),
    consumePress(key) { return this.keys.delete(key); }, isDown(key) { return this.keys.has(key); } };
  const p = new Player(new Scene(), input, { energia: 100, salud: 100, higiene: 100 });
  p.game = { cameraRig: { reducedMotion: false } };
  const space = new CollisionSystem();
  const tick = (dt = 1 / hz) => p.update(dt, null, space, () => 0);
  const advance = n => { for (let i = 0; i < n; i++) tick(); };
  const bone = name => p.character.ragdollRig?.[name] ?? p.character.group.getObjectByName(name)
    ?? p.character.group.getObjectByName('mixamorig' + name[0].toUpperCase() + name.slice(1));
  const local = name => p.root.worldToLocal(bone(name).getWorldPosition(new Vector3()));
  const spray = (side = 1, strength = 1) => p.reactToSplash(p.position.x + side * Math.cos(p.root.rotation.y),
    p.position.z - side * Math.sin(p.root.rotation.y), strength);
  t.after(() => p.dispose());
  return { p, input, tick, advance, space, bone, local, spray };
}

test('ambos cuerpos apartan la cara, recogen solo la manga mojada y se sacuden el agua', async t => {
  modelosLocales(t);
  for (const model of ['procedural', 'realista']) for (const side of [-1, 1]) {
    const { p, advance, bone, local, spray } = calle(t);
    await p.setModel(model);
    p.root.rotation.y = side * 1.92;
    p.game.weather = { isRaining: true };
    advance(60);
    const wet = side > 0 ? 'left' : 'right', dry = side > 0 ? 'right' : 'left';
    const hand = () => local(wet + 'Hand'), before = hand(), shoulder = local(wet + 'Arm');
    const head = bone('head'), neutral = head.getWorldQuaternion(new Quaternion()).invert();
    const gaze = () => new Vector3(0, 0, 1).applyQuaternion(p.root.quaternion).applyQuaternion(neutral)
      .applyQuaternion(head.getWorldQuaternion(new Quaternion())).applyQuaternion(p.root.quaternion.clone().invert());
    assert.ok(spray(side));
    advance(11);
    assert.ok(local(wet + 'Arm').y > shoulder.y + .012, model + ' eleva el hombro');
    assert.ok(hand().y > before.y + .34 && hand().y > local(dry + 'Hand').y + .32);
    assert.ok(gaze().x * side < -.21, model + ' aparta la cabeza');
    advance(17);
    assert.ok(gaze().y < -.18 && side * gaze().x > .18, model + ' mira abajo hacia la manga');
    const chest = hand();
    advance(8);
    assert.ok((hand().x - chest.x) * side > .12 && hand().y < chest.y - .075);
    advance(30);
    assert.ok(Math.abs(hand().y - before.y) < .08 && !p.movement.stride.splash);
  }
});

test('al girar en carrera conserva la manga del impacto y el mismo control, ritmo y apoyo de pies', t => {
  for (const hz of [30, 60, 144]) {
    const wet = calle(t, hz), dry = calle(t, hz);
    for (const { p, input, advance } of [wet, dry]) {
      input.axis.z = 1;
      input.isRunning = true;
      p.load = 1;
      advance(2 * hz);
    }
    assert.ok(wet.spray(-1));
    for (let i = 0; i < hz; i++) {
      if (i === hz / 6) {
        for (const { input } of [wet, dry]) input.axis = { x: 1, z: 0 };
      }
      wet.tick(); dry.tick();
      assert.deepEqual(wet.p.position, dry.p.position);
      assert.deepEqual(wet.p.velocity, dry.p.velocity);
      assert.deepEqual(wet.p.root.quaternion.toArray(), dry.p.root.quaternion.toArray());
      for (const key of ['leftFoot', 'rightFoot', 'hips']) {
        assert.ok(wet.local(key).distanceTo(dry.local(key)) < 1e-6, key);
      }
      if (i === hz / 2) assert.equal(wet.p.movement.stride.splash.side, -1);
      assert.equal(wet.p.state, 'run');
    }
    assert.ok(!wet.p.movement.stride.splash);
    assert.ok(wet.local('rightHand').distanceTo(dry.local('rightHand')) < 1e-6);
  }
});

test('la fuerza gradúa el gesto y movimiento reducido suaviza el sobresalto y elimina la sacudida', t => {
  function amplitud(strength, reducedMotion) {
    const { p, local, advance, spray } = calle(t);
    p.game.cameraRig.reducedMotion = reducedMotion;
    advance(25);
    const before = local('leftHand');
    assert.ok(spray(1, strength));
    advance(11);
    const rise = local('leftHand').y - before.y;
    advance(17);
    const x = local('leftHand').x;
    advance(8);
    return { rise, shake: Math.abs(local('leftHand').x - x) };
  }
  const normal = amplitud(1, false), weak = amplitud(.25, false), calm = amplitud(1, true);
  assert.ok(weak.rise > .1 && weak.rise < normal.rise * .75);
  assert.ok(calm.rise > 0 && calm.rise < normal.rise * .33);
  assert.ok(calm.shake < .02 && normal.shake > .12);
});

test('un mismo carro no repite el gesto al pasar las dos ruedas y la pausa no consume su tiempo', t => {
  const { p, local, advance, tick, spray } = calle(t);
  for (const bad of [NaN, Infinity, -1, 0]) assert.equal(spray(1, bad), false);
  assert.equal(p.reactToSplash(NaN, 0, 1), false);
  assert.equal(p.reactToSplash(0, Infinity, 1), false);
  assert.ok(spray(1));
  advance(11);
  const arm = local('leftHand');
  assert.equal(spray(-1), false);
  for (let i = 0; i < 12; i++) tick(0);
  assert.ok(local('leftHand').distanceTo(arm) < 1e-8);
  advance(55);
  assert.ok(!p.movement.stride.splash);
  assert.equal(spray(-1), false);
  advance(20);
  assert.ok(spray(-1));
  tick();
  assert.equal(p.movement.stride.splash.side, -1);
});

test('cede a la banca, transporte, embarque, carga y otros gestos con las manos ocupadas', t => {
  const { p, spray, advance } = calle(t);
  for (const [target, key, value] of [
    [p, 'atWheel', true], [p, 'hasCart', true], [p, 'ridingBike', {}], [p, 'sorting', true],
    [p, 'isGrounded', false], [p, 'landing', .4], [p, 'inWater', true], [p, 'isSwimming', true],
    [p, '_impactTime', .1], [p, 'action', 'comer'], [p, 'smoking', {}], [p, 'basuco', {}],
    [p, '_basket', { carrying: true }], [p, '_basket', { gesture: {} }], [p.guardia, 'active', true],
    [p.movement, 'reply', {}], [p.game, 'bench', { active: true }], [p.game, 'transitRide', { active: true }],
    [p.game, 'carjack', { transition: {} }], [p.game, 'dog', { _pet: {} }], [p.game, 'cart', { gripWeight: .5 }]
  ]) {
    const before = target[key];
    target[key] = value;
    assert.equal(spray(), false, key);
    target[key] = before;
  }
  assert.ok(spray());
  advance(8);
  p.animateScripted(1 / 60, { bench: { player: true, rise: 0, advance: 0, yaw: 0 } });
  assert.equal(p.movement.stride, null);
  assert.equal(spray(), false);
  advance(1);
  assert.ok(!p.movement.stride.splash);
});

test('saltar, ponerse en guardia, atacar o sufrir un impacto toma el control en el cuadro de entrada', t => {
  for (const key of ['Space', 'KeyU', 'KeyG', 'impacto']) {
    const { p, input, tick, advance, spray } = calle(t);
    assert.ok(spray());
    advance(10);
    if (key === 'impacto') p.receiveHit(new Vector3(1, 0, 0));
    else input.keys.add(key);
    tick();
    assert.ok(!p.movement.stride?.splash, key);
    if (key === 'Space') assert.equal(p.isGrounded, false);
    if (key === 'KeyU') assert.ok(p.guardia.active);
    if (key === 'KeyG') assert.ok(p.attack);
    if (key === 'impacto') assert.ok(p.isStunned);
  }
});

test('al llegar a una pared el apoyo de las manos sustituye a la salpicadura', t => {
  const { p, advance, input, tick, spray, space } = calle(t);
  input.axis.z = 1; input.isRunning = true;
  advance(25);
  const wall = p.position.z + 2.2;
  space.colliders.push({ box: new Box3(new Vector3(12, 0, wall), new Vector3(20, 4, wall + .5)) });
  assert.ok(spray());
  for (let i = 0; i < 30 && !p.movement.stride.brace; i++) tick();
  assert.ok(p.movement.stride.brace);
  assert.equal(p.movement.stride.splash, null);
  assert.equal(spray(), false);
});
