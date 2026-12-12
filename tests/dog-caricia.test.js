import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { mock } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Dog } from '../src/entities/Dog.js';
import { Player } from '../src/entities/Player.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { CompanionNavigation } from '../src/systems/CompanionNavigation.js';
import { InteractionSystem } from '../src/systems/InteractionSystem.js';

// Los cuerpos, la ropa, el esqueleto y la animación son los de la partida.
// Solo reemplazamos las lecturas por red y la decodificación de texturas.
const asset = path => new URL('../public' + path, import.meta.url);
test.before(() => {
  globalThis.ProgressEvent ??= class { constructor(type, fields) { Object.assign(this, { type }, fields); } };
  const original = globalThis.fetch;
  mock.method(globalThis, 'fetch', async (url, ...args) => url === '/models/personaje/catalogo.json'
    ? new Response(readFileSync(asset(url))) : original(url, ...args));
  mock.method(THREE.TextureLoader.prototype, 'loadAsync', async () => new THREE.Texture());
  mock.method(GLTFLoader.prototype, 'loadAsync', async url => {
    const parser = new GLTFLoader();
    parser.register(() => ({ name: 'CHECK_TEXTURE', loadTexture: async () => new THREE.Texture() }));
    const bytes = readFileSync(asset(url));
    if (url.endsWith('.glb')) return parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    const json = JSON.parse(bytes);
    for (const key of ['extensionsUsed', 'extensionsRequired']) {
      json[key] = (json[key] ?? []).filter(name => name !== 'EXT_texture_webp');
    }
    for (const texture of json.textures ?? []) {
      texture.source = texture.extensions?.EXT_texture_webp?.source ?? texture.source;
      delete texture.extensions;
    }
    for (const buffer of json.buffers) {
      buffer.uri = 'data:application/octet-stream;base64,' + readFileSync(new URL(buffer.uri, asset(url))).toString('base64');
    }
    return parser.parseAsync(JSON.stringify(json), '');
  });
});
test.after(() => mock.restoreAll());

async function encounter(model = 'procedural', side = -1, distance = 1.63, size = 1, height = 0, accessory = 'panuelo', stature = 1) {
  globalThis.window = new EventTarget();
  const scene = new THREE.Scene(), collisions = new CollisionSystem();
  const input = { axis: { x: 0, z: 0 }, consumePress: () => false };
  const player = new Player(scene, input);
  player.position.set(0, 0, 0);
  player.root.position.copy(player.position);
  if (model === 'procedural') player.setLook({ v: 2, estatura: stature });
  await player.setModel(model);
  const dog = new Dog(scene, new THREE.Vector3(.34 * side * distance, height, .94 * distance),
    { tamano: size, accesorio: accessory });
  await dog.preloadModel();
  dog.befriend();
  dog.group.rotation.y = Math.PI + side * .35;
  dog.navigation = new CompanionNavigation({
    isWalkableAt: () => true, getGroundHeight: (x, z) => Math.hypot(x, z) < .28 ? 0 : height
  }, collisions);
  player.game = { dog };
  const stats = { saludMental: 60 }, inventory = { items: [] };
  const interactions = new InteractionSystem(player, inventory, stats);
  interactions.register(dog);
  const pet = () => interactions.update(1 / 60, { consumePress: key => key === 'KeyE' });
  const tick = (dt = 1 / 60, context) => {
    player.update(dt, null, collisions);
    dog.update(dt, player.position, [], [], context);
    scene.updateMatrixWorld(true);
  };
  for (let i = 0; i < 16; i++) tick();
  return { dog, player, stats, inventory, pet, tick, input };
}

function handVertices(player, side) {
  const rig = player.character.group;
  if (player.character === player.procedural) {
    const hand = rig.getObjectByName((side > 0 ? 'left' : 'right') + 'Hand');
    let ball;
    hand.parent.traverse(o => { if (o.geometry?.type === 'SphereGeometry') ball = o; });
    return () => Array.from({ length: ball.geometry.attributes.position.count },
      (_, i) => ball.localToWorld(ball.getVertexPosition(i, new THREE.Vector3())));
  }
  const part = side > 0 ? 'LeftHand' : 'RightHand';
  const skin = rig.getObjectByProperty('isSkinnedMesh', true);
  const { skinIndex, skinWeight } = skin.geometry.attributes, ids = [];
  for (let i = 0; i < skinIndex.count; i++) {
    const j = skinIndex.getX(i);
    if (skinWeight.getX(i) > .1 && skin.skeleton.bones[j].name.includes(part)) ids.push(i);
  }
  return () => {
    skin.skeleton.update();
    return ids.map(i => skin.localToWorld(skin.getVertexPosition(i, new THREE.Vector3())));
  };
}

/** Distancia vertical con signo de la mano dibujada a la piel, orejas o gorra ya animadas. */
function separation(dog, points) {
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const hit = new THREE.Vector3();
  let gap = Infinity;
  dog.model.traverse(mesh => {
    if (!mesh.isSkinnedMesh && mesh !== dog._accessory) return;
    mesh.skeleton?.update();
    const { attributes, index } = mesh.geometry;
    const vertices = Array.from({ length: attributes.position.count },
      (_, i) => mesh.localToWorld(mesh.getVertexPosition(i, new THREE.Vector3())));
    const vertex = i => vertices[index ? index.getX(i) : i];
    for (let i = 0; i < (index?.count ?? vertices.length); i += 3) {
      const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2);
      if (Math.max(a.y, b.y, c.y) < dog._pet.target.y - .14) continue;
      for (const p of points) {
        ray.origin.copy(p).y += 1;
        if (ray.intersectTriangle(a, b, c, false, hit)) gap = Math.min(gap, p.y - hit.y);
      }
    }
  });
  return gap;
}

for (const model of ['realista', 'procedural']) {
  test(`la caricia de ${model} llega con la mano de su lado, en ambas tallas y a distinta altura`, async () => {
    for (const [side, d, size, y, accessory] of [[-1, 1.68, 1, 0], [1, .67, .8, -.12], [-1, 1.45, 1.25, .12, 'gorra']]) {
      const { dog, player, pet, tick, stats } = await encounter(model, side, d, size, y, accessory);
      const hand = handVertices(player, side);
      const bone = name => player.character.group.getObjectByName('mixamorig' + name);
      const rig = player.character.ragdollRig;
      const foot = rig?.rightFoot ?? bone('RightFoot');
      const head = rig?.head ?? bone('Head');
      const start = new THREE.Vector3(), point = start.clone(), before = start.clone();
      const headY = head.getWorldPosition(start).y, ankleY = foot.getWorldPosition(start).y;
      pet();
      const gesture = dog._pet;
      assert.equal(gesture.side, side);
      pet();
      assert.equal(stats.saludMental, 65);
      assert.equal(dog._pet, gesture, 'el enfriamiento impide reiniciar el gesto');
      const phases = [.66, .91, 1.2, 1.52, 1.78];
      let excursion = 0, closest = Infinity;
      for (let i = 0; i < 300 && dog._pet; i++) {
        before.copy(dog.position);
        tick();
        assert.ok(dog.position.distanceTo(before) <= 2 / 60 + 1e-6, 'llega dando pasos');
        assert.equal(player.position.length(), 0);
        assert.ok(Math.abs(foot.getWorldPosition(point).y - ankleY) < .012, 'tobillo apoyado también al inclinarse y volver');
        if (!(gesture.time >= phases[0])) continue;
        phases.shift();
        assert.ok(head.getWorldPosition(point).y < headY - .018, 'mira al perro');
        assert.ok(dog._blink.value > .43, 'entrecierra los ojos');
        const gap = separation(dog, hand());
        assert.ok(gap > -.014 && gap < .016, `separación en metros ${gap}, talla ${size}, t=${gesture.time}`);
        closest = Math.min(closest, Math.abs(gap));
        const local = dog._rig.get('cabeza').bone.worldToLocal(point.copy(gesture.target));
        if (phases.length === 4) start.copy(local);
        excursion = Math.max(excursion, start.distanceTo(local));
      }
      assert.equal(phases.length, 0);
      assert.ok(closest < .008 && excursion > .045, 'hay contacto y dos pasadas sobre la coronilla');
      if (d > 1) assert.ok(dog.position.x * side > .6, 'sale de detrás de la espalda en terreno abierto');
      assert.equal(dog._pet, null);
      assert.ok(Math.abs(head.getWorldPosition(point).y - headY) < .03, 'vuelve a la altura natural');
      dog.destroy();
    }
  });
}

test('el liviano más bajo alcanza al perro grande en un bordillo sin meter la manga bajo la gorra', async () => {
  const { dog, player, tick, pet } = await encounter('procedural', -1, .63, 1.25, .12, 'gorra', .92);
  const forearm = player.character.ragdollRig.rightForeArm;
  const hand = handVertices(player, -1);
  let sleeve;
  forearm.traverse(o => { if (o.geometry?.type === 'CapsuleGeometry') sleeve = o; });
  const phases = [.66, .9, 1.2, 1.53];
  pet();
  for (let i = 0; i < 180 && phases.length; i++) {
    tick();
    if (dog._pet.time < phases[0]) continue;
    phases.shift();
    assert.ok(dog._pet.duck > .8);
    assert.ok(Math.abs(separation(dog, hand())) < .015);
    const points = Array.from({ length: sleeve.geometry.attributes.position.count },
      (_, j) => sleeve.localToWorld(sleeve.getVertexPosition(j, new THREE.Vector3())));
    assert.ok(separation(dog, points) > 0);
  }
  assert.equal(phases.length, 0);
});

test('caminar suelta el gesto sin demorar un cuadro el movimiento, y una acción toma el control', async () => {
  for (const move of [true, false]) {
    const { dog, player, pet, tick, input } = await encounter();
    pet();
    for (let i = 0; i < 180 && dog._pet.time < .8; i++) tick();
    assert.equal(dog._pet.weight, 1);
    if (move) input.axis.x = 1;
    else player.playAction('saludo', 1);
    tick();
    if (move) {
      assert.ok(player.position.x > 0);
      for (let i = 0; i < 8; i++) tick();
    } else assert.equal(player.action, 'saludo');
    assert.equal(dog._pet, null);
    assert.equal(player._faceYaw, null);
    assert.ok(dog._petCooldown > 15);
  }
});

test('se respeta la línea libre, las manos ocupadas y la prioridad de la alarma', async () => {
  const { dog, player, pet, tick } = await encounter();
  const start = dog.position.clone();
  const clear = dog.navigation.clearLine;
  dog.navigation.clearLine = () => false;
  pet();
  for (let i = 0; i < 90; i++) tick();
  assert.equal(dog._pet, null);
  assert.ok(dog.position.equals(start));
  dog.navigation.clearLine = clear;
  for (const state of [{ hasCart: true }, { atWheel: true }, { action: 'saludo' },
    { sorting: true }, { ridingBike: {} }, { smoking: {} }, { _basket: { carrying: true } }]) {
    const key = Object.keys(state)[0], previous = player[key];
    Object.assign(player, state);
    dog._petCooldown = 0;
    pet();
    assert.equal(dog._pet, null, key);
    player[key] = previous;
  }
  dog._petCooldown = 0;
  pet();
  assert.ok(dog._pet);
  dog.watchCrash({ x: 0, y: 0, z: 2, severity: .9 });
  tick();
  assert.ok(dog._pet && !dog._alarm, 'el ruido no deshace la caricia');
  const patrol = { police: true, state: 'chase', car: { position: new THREE.Vector3(0, 0, 4) } };
  tick(1 / 60, { patrols: [patrol], wanted: 1 });
  assert.equal(dog._pet, null);
  assert.equal(dog._lookAt, patrol.car.position);
});

test('el encuentro no reserva el control, ni se conserva tras viajar o montar en el carro', async () => {
  for (const interrupt of ['golpe', 'traslado', 'carro', 'guardia']) {
    const { dog, player, pet, tick } = await encounter();
    pet();
    for (let i = 0; i < 160 && dog._pet.time < .8; i++) tick(1 / 30);
    assert.equal(dog._pet.weight, 1);
    if (interrupt === 'golpe') assert.ok(player.punch());
    if (interrupt === 'traslado') dog.resetNear(new THREE.Vector3(4, 0, 1));
    if (interrupt === 'carro') player.atWheel = true;
    if (interrupt === 'guardia') dog.guard();
    tick();
    assert.equal(dog._pet, null, interrupt);
    if (interrupt === 'golpe') assert.equal(player.action, 'golpear');
    if (interrupt === 'guardia') assert.ok(dog.guarding);
  }
});

test('entre los pies da un paso hacia fuera, sin abrirse a la calzada ni atravesar un obstáculo', async () => {
  for (const obstacle of ['libre', 'calzada', 'poste']) {
    const { dog, player, pet, tick } = await encounter('procedural', 1, .11);
    if (obstacle === 'calzada') dog.navigation.district.tileTypeAt = () => 'road';
    if (obstacle === 'poste') dog.navigation.collisions.postBlocksGroundPath = (_x, _z, x, z) => z > .5;
    const start = dog.position.clone();
    pet();
    for (let i = 0; i < 80; i++) {
      const before = dog.position.clone();
      tick(1 / 30);
      assert.ok(dog.position.distanceTo(before) < .068);
      if (dog._pet?.touch > .5) break;
    }
    if (obstacle === 'libre') {
      assert.ok(dog._pet?.touch > .5);
      assert.ok(dog.position.distanceTo(player.position) > .61);
    } else {
      assert.equal(dog._pet, null);
      assert.ok(dog.position.equals(start));
    }
  }
});
