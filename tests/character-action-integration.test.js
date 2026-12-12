import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createRealisticCharacter } from '../src/character/RealisticCharacter.js';
import { blinkWeight, FacialMotion } from '../src/character/FacialMotion.js';
import { createCharacter } from '../src/character/character.js';
import { createSkinSupport } from '../src/character/mixamoGrounding.js';
import { Npc } from '../src/entities/Npc.js';
import { Player } from '../src/entities/Player.js';
import { Bicycle } from '../src/entities/Bicycle.js';
import { Car } from '../src/entities/Car.js';
import { CarjackSystem } from '../src/systems/CarjackSystem.js';
import { CAR_MODELS, CAR_MODEL_IDS } from '../src/world/bogota/carModels.js';
import { CarBody } from '../src/world/bogota/carLoft.js';
import { TrafficDriverDetail } from '../src/world/bogota/TrafficDriverDetail.js';
import { Batch } from '../src/world/bogota/carParts.js';
import { cabinFirewall } from '../src/world/bogota/cabinaCarro.js';
import { getCarGeometry } from '../src/world/bogota/VehicleBody.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { StatsSystem } from '../src/systems/StatsSystem.js';
import { SangreGolpes } from '../src/systems/SangreGolpes.js';
import { CHARACTER_SCALE } from '../src/utils/constants.js';
import { CHURCH, CHURCH_STEPS, churchFootSupport, churchStepHeight } from '../src/world/bogota/EastZones.js';

globalThis.ProgressEvent ??= class { constructor(type, values) { Object.assign(this, { type }, values); } };
const models = fileURLToPath(new URL('../public/models/', import.meta.url));
const originalFetch = globalThis.fetch;
const sources = new Map();

test.before(() => {
  mock.method(globalThis, 'fetch', (url, ...rest) => url === '/models/personaje/catalogo.json'
    ? Promise.resolve(new Response(readFileSync(path.join(models, 'personaje/catalogo.json'))))
    : originalFetch(url, ...rest));
  mock.method(GLTFLoader.prototype, 'loadAsync', async url => {
    const file = path.join(models, url.replace(/^\/models\//, ''));
    const parser = new GLTFLoader();
    parser.register(() => ({ name: 'CHECK_TEXTURE', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
    let result;
    if (file.endsWith('.glb')) {
      const bytes = readFileSync(file);
      result = await parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    } else {
      const json = JSON.parse(readFileSync(file));
      json.extensionsUsed = (json.extensionsUsed ?? []).filter(name => name !== 'EXT_texture_webp');
      json.extensionsRequired = (json.extensionsRequired ?? []).filter(name => name !== 'EXT_texture_webp');
      for (const texture of json.textures ?? []) {
        texture.source = texture.extensions?.EXT_texture_webp?.source ?? texture.source;
        delete texture.extensions;
      }
      for (const buffer of json.buffers) buffer.uri = 'data:application/octet-stream;base64,' + readFileSync(path.join(path.dirname(file), buffer.uri)).toString('base64');
      result = await parser.parseAsync(JSON.stringify(json), '');
    }
    if (file.endsWith('/cuerpo.gltf')) sources.set(result.scene, bonePose(result.scene));
    return result;
  });
});
test.after(() => mock.restoreAll());

test('los seis rostros cierran ambos párpados, vuelven a abrirlos y articulan la frase sin mover la nariz', async () => {
  for (const sexo of ['hombre', 'mujer']) for (const edad of ['joven', 'adulto', 'mayor']) {
    const persona = await createRealisticCharacter({ real: { sexo, edad } });
    const body = persona.group.getObjectByProperty('isSkinnedMesh', true);
    const { position, _vid } = body.geometry.attributes;
    const y = id => position.getY(_vid.array.indexOf(id));
    const apertura = () => [y(6785) - y(6828), y(1) - y(44)];
    const boca = () => y(474) - y(493);
    const labios = boca(), nariz = y(294);
    const natural = apertura();
    assert.ok(natural.every(d => d > .006 && d < .011));
    for (let i = 0; i < 30; i++) persona.update(1 / 60, { stance: 'dormido', speaking: true });
    assert.ok(apertura().every(d => d < .00025 && d > -.0012), sexo + ' ' + edad);
    assert.equal(boca(), labios);
    let pico = 0;
    for (let i = 0; i < 36; i++) {
      persona.update(1 / 60, { speaking: true });
      pico = Math.max(pico, boca() - labios);
    }
    assert.deepEqual(apertura(), natural);
    assert.ok(pico > .003 && pico < .008, 'movimiento de los labios en metros ' + pico);
    for (let i = 0; i < 15; i++) persona.update(1 / 60);
    assert.equal(boca(), labios);
    assert.equal(y(294), nariz);
    const comisura = y(7191), x = () => position.getX(_vid.array.indexOf(7191));
    const ancho = x();
    for (let i = 0; i < 24; i++) persona.update(1 / 60, { action: 'saludo', actionProgress: i / 48 });
    assert.ok(y(7191) - comisura > .0025 && x() - ancho > .0016, 'sonrisa durante el saludo');
    assert.equal(boca(), labios, 'una sonrisa sin frase no abre los labios');
    assert.ok(position.updateRanges.length > 0 && position.updateRanges.length <= 8);
    assert.ok(position.updateRanges.reduce((n, r) => n + r.count, 0) < position.array.length * .4,
      'al cambiar la expresión se sube solo la región facial');
    for (let i = 0; i < 12; i++) persona.update(1 / 60, { startle: .9, action: 'saludo' });
    assert.equal(y(7191), comisura, 'el susto interrumpe el saludo');
    assert.equal(x(), ancho);
    persona.dispose();
  }
});

test('los párpados y pestañas son de cada vecino y sus gestos no alteran el glTF compartido', async () => {
  const a = await createRealisticCharacter(), b = await createRealisticCharacter();
  const own = new Set();
  a.group.traverse(mesh => {
    if (mesh.isSkinnedMesh && /eyelash|eyebrow|body|scruffy_beard/i.test(mesh.name)) own.add(mesh.geometry);
  });
  assert.ok(own.size >= 3);
  let freed = 0;
  own.forEach(geometry => geometry.addEventListener('dispose', () => freed++));
  const other = [];
  b.group.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    assert.ok(!own.has(mesh.geometry));
    other.push([mesh.geometry.attributes.position, mesh.geometry.attributes.position.version]);
  });
  a.update(.05, { startle: .9, speaking: true, stance: 'hablar' });
  a.update(.08, { action: 'recibirGolpe', actionProgress: .1 });
  assert.ok([...own].filter(shape => shape.attributes.position.version).length >= 3);
  a.dispose();
  assert.equal(freed, own.size);
  for (const [attr, version] of other) assert.equal(attr.version, version);
  b.dispose();
});

test('la fijación se anticipa al giro, el iris queda acotado y la duración del parpadeo no depende del refresco', () => {
  for (const hz of [30, 60, 120, 144]) {
    const iris = { value: new THREE.Vector2() };
    const pose = new FacialMotion(0, iris);
    let area = 0, max = 0;
    for (let i = 0; i < 2 * hz; i++) {
      pose.update(1 / hz, { active: true, eyeYaw: 1.6, eyePitch: -.42 });
      area += pose.lids / hz;
      max = Math.max(max, pose.lids);
    }
    assert.ok(iris.value.x < -.059 && iris.value.x >= -.061 && iris.value.y >= .035 && iris.value.y <= .036);
    assert.ok(area > .101 && area < .109 && max > .96);
    assert.equal(pose.lids, 0);
  }
  assert.equal(blinkWeight(-1), 0);
  assert.equal(blinkWeight(.07), 1);
  assert.equal(blinkWeight(.2), 0);
});

function bonePose(root) {
  const pose = {};
  root.traverse(bone => {
    if (bone.isBone) pose[bone.name] = [...bone.position.toArray(), ...bone.quaternion.toArray()];
  });
  return pose;
}

function joint(root, name) {
  let found;
  root.traverse(bone => { if (bone.isBone && bone.name.endsWith(name)) found = bone; });
  assert.ok(found, name);
  return found;
}

function handSurfaces(character, side) {
  const patches = [];
  const rig = character.ragdollRig;
  const region = rig ? rig[`${side.toLowerCase()}ForeArm`] : character.group;
  region.traverse(mesh => {
    if (!mesh.isMesh || (rig && mesh.geometry.type !== 'SphereGeometry')) return;
    if (!rig && (!mesh.isSkinnedMesh || mesh.material.userData.streetSurface !== 'skin')) return;
    const { index, attributes, drawRange } = mesh.geometry;
    const handBone = mesh.skeleton?.bones.map(bone => bone.name.includes(`${side}Hand`));
    const end = Math.min(index?.count ?? attributes.position.count, drawRange.start + drawRange.count);
    const triangles = [];
    for (let i = drawRange.start; i + 2 < end; i += 3) {
      const triangle = [i, i + 1, i + 2].map(at => index?.getX(at) ?? at);
      if (handBone && !triangle.every(vertex => [0, 1, 2, 3].some(n =>
        attributes.skinWeight.getComponent(vertex, n) > .3 && handBone[attributes.skinIndex.getComponent(vertex, n)]))) continue;
      triangles.push(triangle);
    }
    if (triangles.length) patches.push({ mesh, triangles });
  });
  assert.ok(patches.length, `superficie de la mano ${side}`);
  return patches;
}

function gripDistance(grip, patches) {
  const { radiusTop, height } = grip.geometry.parameters;
  const samples = [-.45, -.2, 0, .2, .45].flatMap(t => [0, 1, 2, 3, 4, 5].map(i => {
    const angle = i * Math.PI / 3;
    return grip.localToWorld(new THREE.Vector3(radiusTop * Math.cos(angle), t * height, radiusTop * Math.sin(angle)));
  }));
  const triangle = new THREE.Triangle(), point = new THREE.Vector3();
  const vertices = [triangle.a, triangle.b, triangle.c];
  let gap = Infinity;
  for (const { mesh, triangles } of patches) {
    mesh.skeleton?.update();
    for (const indices of triangles) {
      for (let i = 0; i < 3; i++) mesh.getVertexPosition(indices[i], vertices[i]).applyMatrix4(mesh.matrixWorld);
      for (const sample of samples) gap = Math.min(gap, triangle.closestPointToPoint(sample, point).distanceToSquared(sample));
    }
  }
  return Math.sqrt(gap);
}

test('los dos cuerpos agarran la dirección final de la bicicleta y giran con los pedales', async () => {
  const scene = new THREE.Scene();
  const input = { axis: { x: 0, z: 0 }, isRunning: false, consumePress: () => false, isDown: () => false };
  const player = new Player(scene, input);
  const bike = new Bicycle(scene, player.position, 0, { locked: false });
  const point = new THREE.Vector3(), grip = new THREE.Vector3();
  try {
    bike.mount(player);
    const realistas = ['hombre', 'mujer'].flatMap(sexo => ['joven', 'adulto', 'mayor'].map(edad => ({ sexo, edad, model: 'realista' })));
    for (const { sexo, edad, model } of [...realistas, { model: 'procedural' }]) {
      await player.setLook({ v: 2, real: { sexo, edad } });
      await player.setModel(model);
      const { character } = player;
      const part = (key, name) => character.ragdollRig?.[key] ?? character.group.getObjectByName(key) ?? joint(character.group, name);
      const hips = part('hips', 'Hips');
      const palms = ['Right', 'Left'].map(name => handSurfaces(character, name));
      for (const direction of [3, -3]) {
        player.root.rotation.y += direction * .6;
        player.speed = 8.5;
        player.movement.turnRate = direction;
        for (let i = 0; i < 25; i++) {
          character.update(1 / 60, {});
          bike.update(1 / 60, player);
          player.updateBicyclePose();
          bike.saddle.worldToLocal(hips.getWorldPosition(point));
          assert.ok(Math.abs(point.x) < .002 && point.y > .03 && point.y < .14, model);
          for (const [index, side, name] of [[0, 'right', 'Right'], [1, 'left', 'Left']]) {
            if ([0, 12, 24].includes(i)) {
              scene.updateMatrixWorld(true);
              const handGap = gripDistance(bike.grips[index], palms[index]);
              assert.ok(handGap < .02, `${model} ${sexo ?? ''} ${edad ?? ''} ${side}, giro ${direction}, cuadro ${i}: mano a ${handGap} m del puño`);
            }
            const foot = part(`${side}Foot`, `${name}Foot`);
            assert.ok(foot.getWorldPosition(point).distanceTo(bike.pedals[index].getWorldPosition(grip)) < .17, `${model} ${side}`);
          }
        }
      }
      player.speed = 0;
      const phase = bike.pedalRotation;
      bike.update(.2, player);
      player.updateBicyclePose();
      assert.equal(bike.pedalRotation, phase);
    }
    bike.dismount();
    player.update(1 / 60, null, null, () => 0);
    assert.ok(player.character.ragdollRig.hips.position.y < .55, 'la pose de pie vuelve tras desmontar');
  } finally { bike.dispose(); player.dispose(); }
});

test('el liviano de menor estatura alcanza los pedales con chanclas', () => {
  const scene = new THREE.Scene();
  const model = createCharacter({ v: 2, estatura: .92, zapatos: 'chanclas' });
  scene.add(model.group);
  const rider = { position: new THREE.Vector3(), root: new THREE.Object3D(), speed: 8.5, movement: { turnRate: -1 } };
  const bike = new Bicycle(scene, rider.position, 0, { locked: false });
  const point = new THREE.Vector3(), platform = new THREE.Vector3();
  try {
    bike.mount(rider);
    for (let i = 0; i < 90; i++) {
      model.update(1 / 60);
      bike.update(1 / 60, rider);
      model.fitBicycle(bike);
      for (const [index, side, sign] of [[0, 'right', -1], [1, 'left', 1]]) {
        model.ragdollRig[`${side}Foot`].localToWorld(point.set(0, -.0425, .112));
        bike.pedals[index].localToWorld(platform.set(sign * .021, .01, 0));
        assert.ok(point.distanceTo(platform) < .008, 'la suela acompaña el pedal por toda la vuelta');
      }
    }
    assert.ok(Math.abs(bike.wheelRotation - (90 / 60 * 8.5 / .354)) < 1e-8);
    assert.ok(Math.abs(bike.pedalRotation - bike.wheelRotation / 2.8) < 1e-8);
    assert.ok(Math.abs(bike.pedals[1].position.y - .06) < 1e-8);
    bike.dismount();
    assert.equal(bike.pedals[1].position.y, .11, 'la posición de parqueo se recupera');
  } finally { model.dispose(); bike.dispose(); }
});

test('E deja la bicicleta quieta y solo se baja por un lado libre con apoyo', () => {
  const scene = new THREE.Scene();
  let pressed = 'KeyE';
  const input = { axis: { x: 0, z: 0 }, isRunning: false, consumePress: key => {
    if (key !== pressed) return false;
    pressed = null;
    return true;
  } };
  const player = new Player(scene, input);
  const start = player.position.clone();
  const bike = new Bicycle(scene, start, 0, { locked: false });
  const collisions = new CollisionSystem();
  const wall = new THREE.Object3D();
  wall.position.copy(start).add(new THREE.Vector3(-.85, 0, 0));
  collisions.add(wall, new THREE.Vector3(.2, 2, 2));
  const floor = x => ({ height: x > start.x + .4 ? .12 : 0, layer: 'ground' });
  try {
    bike.mount(player);
    player.update(1 / 60, null, collisions, floor);
    assert.equal(player.ridingBike, null);
    assert.ok(Math.abs(player.position.x - start.x - .57) < 1e-6);
    assert.equal(player.position.y, .12, 'libra el muro y apoya en el andén');
    assert.deepEqual(bike.position.toArray(), start.toArray());

    player.position.copy(start);
    bike.mount(player);
    pressed = 'KeyE';
    player.update(1 / 60, null, collisions, floor, [], x => x > start.x + .4 ? { surfaceY: .5 } : null);
    assert.equal(player.ridingBike, null);
    assert.deepEqual(player.position.toArray(), start.toArray(), 'se queda donde hay apoyo si el otro lado está inundado');
  } finally { bike.dispose(); player.dispose(); }
});

test('al salir de la banca el cuerpo vestido se apoya, recupera su paso y vuelve al asiento', async t => {
  const scene = new THREE.Scene(), point = new THREE.Vector3(), player = new THREE.Vector3();
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async () => new THREE.Texture());
  const dt = 1 / 60;
  for (const [arquetipo, portal, ground, top, halfDepth] of [['abuelo', false, .06, .469, .24], ['senora', true, .92, .493, .21]]) {
    // En el Portal la vecina se sienta 36 cm al lado del centro longitudinal de la banca.
    const home = new THREE.Vector3(portal ? -.36 : 0, ground, .1);
    const roll = t.mock.method(Math, 'random', () => portal ? .62 : .49);
    const npc = new Npc(scene, home, { arquetipo, facing: 0, fijo: { stance: 'banca', techo: portal } });
    roll.mock.restore();
    try {
      await npc.preload();
      assert.equal(npc.look.real.edad, 'mayor');
      for (const distance of [2.8, 12.5]) {
        const step = (frames, gap = distance) => {
          for (let i = 0; i < frames; i++) {
            player.copy(npc.position).z += gap;
            npc.update(dt, { player });
          }
        };
        step(90);
        assert.equal(npc.character, distance < 4 ? npc.fullChar : npc.lodChar);
        const { group } = npc.character, hip = joint(group, 'Hips');
        const shoes = createSkinSupport(group, { bones: /(?:Foot|ToeBase)$/ });
        assert.ok(shoes.vertexCount > 0);
        const measureSupport = () => {
          scene.updateMatrixWorld(true);
          let gap = Infinity;
          const soles = [Infinity, Infinity];
          group.traverse(mesh => {
            if (!mesh.visible || !mesh.isSkinnedMesh) return;
            const kind = mesh.material.userData.streetSurface;
            if (kind !== 'fabric' && kind !== 'shoes') return;
            mesh.skeleton.update();
            const { index, attributes, drawRange } = mesh.geometry;
            const end = Math.min(index?.count ?? attributes.position.count, drawRange.start + drawRange.count);
            for (let i = drawRange.start; i < end; i++) {
              mesh.getVertexPosition(index?.getX(i) ?? i, point).applyMatrix4(mesh.matrixWorld);
              if (kind === 'shoes') {
                const side = point.x < home.x ? 0 : 1;
                soles[side] = Math.min(soles[side], point.y - ground);
                continue;
              }
              if (Math.abs(point.x - home.x) < .22 && Math.abs(point.z) < halfDepth && Math.abs(point.y - ground - top) < .13) {
                // Entre los nervios la chapa de acero queda 8 mm más abajo.
                const ribX = Math.round(point.x / .125) * .125;
                const onRib = Math.abs(point.x - ribX) <= .025 && Math.abs(point.z) <= .2;
                const surface = portal && !onRib ? top - .008 : top;
                gap = Math.min(gap, point.y - ground - surface);
              }
            }
          });
          return { gap, soles };
        };
        const seated = hip.getWorldPosition(point).y;
        const { gap: contact, soles } = measureSupport();
        assert.ok(Math.abs(contact) < .008, `${arquetipo}: ropa a ${contact} m del asiento`);
        assert.ok(Math.abs(shoes.minimumY()) < .02, `${arquetipo}: plantas junto al suelo al sentarse`);
        if (portal) {
          assert.equal(npc.look.real.calzado, 'zapatos');
          assert.ok(soles.every(y => Math.abs(y) < .002), `suelas de cuero a ${soles} m del piso`);
        }
        npc.alarmedByTheft(new THREE.Vector3(home.x, ground, -2), true);
        let firstStepHipZ = null;
        for (let frame = 0; frame < 34; frame++) {
          step(1);
          if (npc.moving) {
            const hipZ = hip.getWorldPosition(point).z;
            assert.ok(hipZ > halfDepth, `${arquetipo}: primer paso delante del asiento`);
            firstStepHipZ ??= hipZ;
            if (portal && npc.position.z - home.z > .25) {
              assert.ok(hipZ - firstStepHipZ > .08, 'la cadera acompaña el primer paso y deja pasar la pierna frente a la chapa');
            }
          } else {
            const sole = shoes.minimumY();
            assert.ok(sole > -.018 && sole < .032, `${arquetipo}: suelas a ${sole} m del piso al levantarse`);
          }
        }
        assert.equal(npc.moving, true);
        const standing = hip.getWorldPosition(point).y;
        const rise = standing - seated;
        // Un asiento más alto reduce el recorrido. La marcha debe recuperar también la altura sobre el suelo.
        assert.ok(rise > .23 - (top - .469) && standing - ground > .89,
          `${arquetipo}: la cadera subió ${rise} m hasta quedar a ${standing - ground} m del suelo`);
        step(40);
        assert.ok(npc.position.z > home.z + 1 && npc._bench.advance === 0, `${arquetipo}: continúa su marcha sin desplazamiento de la pose`);
        for (let frame = 0; frame < 2400 && npc.fijo.out; frame++) step(1, 60);
        assert.ok(!npc.fijo.out && npc.stance === 'banca' && npc.position.equals(home), `${arquetipo}: recupera su lugar`);
        step(90); // se asienta y termina de orientarse después de tomar su sitio
        const { gap: returned, soles: returnedSoles } = measureSupport();
        assert.ok(Math.abs(returned - contact) < .006, `${arquetipo}: ropa a ${returned} m al volver, antes a ${contact} m`);
        if (portal) assert.ok(returnedSoles.every(y => Math.abs(y) < .002), `suelas al regresar: ${returnedSoles}`);
      }
    } finally { npc.dispose(); }
  }
});

test('cambiar de modelo a mitad de levantarse no deja al realista a medio acostar cuando vuelve', async () => {
  const input = { axis: { x: 0, z: 0 }, isRunning: false, consumePress: () => false, isDown: () => false };
  const player = new Player(new THREE.Scene(), input, new StatsSystem(), null);
  await player.setModel('realista');
  const character = player.character;
  const hips = joint(character.group, 'Hips');
  character.update(.2, { speed: 0, movement: { grounded: true } });
  const standing = hips.quaternion.clone();
  for (let frame = 0; frame < 90; frame++) character.update(1 / 60, { action: 'dormir', movement: { grounded: true } });
  character.update(1 / 60, { speed: 3, movement: { grounded: true } });
  assert.ok(character.sleepWeight > .9 && character.sleepWeight < 1, `se está levantando: ${character.sleepWeight}`);
  assert.ok(hips.quaternion.angleTo(standing) > .7, 'aún casi acostado');
  await player.setModel('procedural');
  await player.setModel('realista');
  assert.equal(player.character, character);
  assert.equal(character.sleepWeight, 0);
  character.update(1 / 60, { speed: 0, movement: { grounded: true } });
  assert.ok(hips.quaternion.angleTo(standing) < .2, 'de pie de una vez');
});

test('salto y puñetazo se componen sobre el cuerpo vestido también con velocidad horizontal', async () => {
  const character = await createRealisticCharacter();
  const { group } = character;
  const rightArm = joint(group, 'RightArm');
  const rightHand = joint(group, 'RightHand');
  for (let frame = 0; frame < 60; frame++) character.update(1 / 60, { speed: 3, movement: { grounded: true } });
  // Saltar corriendo no vuelve al reposo: la zancada sigue y llega a la pisada justo al tocar el suelo,
  // con el pie de delante abajo.
  const foot = name => joint(group, name).getWorldPosition(new THREE.Vector3());
  for (let ttg = .5; ttg > 1e-6; ttg -= 1 / 60) {
    character.update(1 / 60, { speed: 3, action: 'saltar', movement: { grounded: false, verticalVelocity: -2, airTime: .6 - ttg, launchSpeed: 5.45, groundGap: .3 * ttg, timeToGround: Math.max(ttg - 1 / 60, 0) } });
  }
  // Tobillos: al pisar, el de delante entra de talón y el de atrás ya despega.
  const [left, right] = [foot('LeftFoot'), foot('RightFoot')];
  const [front, back] = left.z > right.z ? [left, right] : [right, left];
  assert.ok(front.z - back.z > .2, `las piernas van abiertas en zancada: ${front.z - back.z}`);
  assert.ok(front.y < back.y, `apoya con el pie de delante: ${front.y.toFixed(3)} / ${back.y.toFixed(3)}`);
  character.update(1 / 60, { speed: 3, action: 'golpear', actionProgress: .22 / .58, movement: { grounded: true } });
  const hand = rightHand.getWorldPosition(new THREE.Vector3());
  const shoulder = rightArm.getWorldPosition(new THREE.Vector3());
  assert.ok(hand.z - shoulder.z > .3, 'el puño se extiende hacia delante al llegar el impacto');
  assert.deepEqual(group.position.toArray(), [0, 0, 0], 'ninguna pose desplaza la raíz física');
  for (const [source, original] of sources) assert.deepEqual(bonePose(source), original, 'el banco permanece intacto');
  const bones = new Set();
  group.traverse(object => { if (object.isBone) bones.add(object); });
  group.traverse(object => {
    if (object.isSkinnedMesh) assert.ok(object.skeleton.bones.every(bone => bones.has(bone)), 'ropa y cuerpo comparten huesos de esta instancia');
  });
  character.dispose();
});

test('el gancho izquierdo barre desde fuera y llega al frente con el codo abierto hacia su lado', async () => {
  for (const [sexo, edad, lod] of [['hombre', 'adulto', false], ['mujer', 'mayor', true]]) {
    const character = await createRealisticCharacter({ real: { sexo, edad } }, { andar: 'trote', lod });
    try {
      const dt = 1 / 60, { group } = character;
      const point = name => group.worldToLocal(joint(group, name).getWorldPosition(new THREE.Vector3()));
      const pose = (phase, progress) => {
        character.update(dt, { action: 'golpear', attack: { weapon: 'punos', step: 2, phase, progress }, movement: { grounded: true } });
        return point('LeftHandMiddle1').sub(point('Neck'));
      };
      for (let i = 0; i < 60; i++) character.update(dt, {});
      const load = pose('windup', .6);
      const hit = pose('active', 0);
      const elbow = point('LeftForeArm');
      const upper = point('LeftArm').sub(elbow), forearm = point('LeftHand').sub(elbow);
      const length = upper.length() + forearm.length();
      assert.ok(load.x - hit.x > length * .5, 'la mano parte desde el costado izquierdo');
      assert.ok(Math.abs(hit.x) < .16 * length && hit.z > .85 * length, 'los nudillos llegan delante del pecho');
      assert.ok(elbow.x - point('Neck').x > .35 * length, 'el codo queda fuera de la silueta del tronco');
      const angle = THREE.MathUtils.radToDeg(upper.angleTo(forearm));
      assert.ok(angle > 70 && angle < 110, `el arco conserva la flexión del codo: ${angle}°`);
    } finally { character.dispose(); }
  }
});

test('a 0,25× el trazo de cada golpe nace con la mano visible de los dos modelos y se queda en ese punto', async t => {
  const escena = new THREE.Scene(), dt = .25 / 60;
  const camara = new THREE.PerspectiveCamera(45, 16 / 10, .05, 50);
  camara.position.set(-3.2, 1.4, .6);
  camara.lookAt(0, 1, .5); camara.updateMatrixWorld();
  const input = { axis: { x: 0, z: 0 }, consumePress: () => false, isDown: () => false };
  const jugador = new Player(escena, input);
  const sangre = new SangreGolpes(escena, {}, jugador, null);
  t.after(() => { sangre.dispose(); jugador.dispose(); });
  sangre.setNivel('discreta', false);
  jugador.position.set(0, 0, 0);
  jugador.root.position.copy(jugador.position);
  jugador.root.rotation.y = 0;
  const victima = { position: new THREE.Vector3(0, 0, .82) };
  for (const modelo of ['realista', 'procedural']) {
    await jugador.setModel(modelo);
    const cuerpo = jugador.character;
    for (const [paso, lado] of [[0, 'Left'], [1, 'Right'], [2, 'Left']]) {
      sangre.limpiar();
      const ataque = { id: 10 + paso, step: paso, weapon: 'punos', phase: 'windup', progress: 0 };
      const pose = () => cuerpo.update(dt, { attack: ataque, action: 'golpear', movement: { grounded: true } });
      for (let cuadro = 0; cuadro <= 20; cuadro++) { ataque.progress = cuadro / 24; pose(); }
      const atacante = { root: jugador.root, position: jugador.position, character: cuerpo, attack: ataque };
      sangre.contacto(atacante, victima, 'punos', 12, ataque.id);
      const marca = sangre.contactos.children[0];
      const ancla = modelo === 'realista' ? joint(cuerpo.group, lado + 'HandMiddle1')
        : cuerpo.group.getObjectByName(lado.toLowerCase() + 'Hand');
      const anterior = ancla.getWorldPosition(new THREE.Vector3());
      ataque.phase = 'active'; ataque.progress = 0; pose();
      const contacto = ancla.getWorldPosition(new THREE.Vector3());
      assert.ok(anterior.distanceTo(contacto) > .012);
      marca.onBeforeRender(null, escena, camara);
      const pixelY = p => p.clone().project(camara).y * 400; // mitad de una ventana de 800 px de alto
      assert.ok(Math.abs(pixelY(marca.position) - pixelY(contacto)) < 3, `${modelo}, altura del golpe ${paso + 1}`);
      assert.ok(marca.position.distanceTo(contacto) < .13);
      assert.ok(camara.position.distanceTo(marca.position) < camara.position.distanceTo(contacto), 'sale a la superficie visible de la mano');
      assert.equal(marca.material.depthTest, true);
      const fijada = marca.position.clone();
      ataque.phase = 'recovery'; ataque.progress = 1; pose();
      marca.onBeforeRender(null, escena, camara);
      assert.deepEqual(marca.position, fijada);
    }
  }
});

test('el cruzado coincide con el contacto a 30, 60 y 144 FPS y transfiere la guardia al cambiar de LOD', async t => {
  const look = { real: { sexo: 'mujer', edad: 'mayor', ropa: 'saco' } };
  const close = await createRealisticCharacter(look, { andar: 'trote' });
  const far = await createRealisticCharacter(look, { andar: 'trote', lod: true });
  t.after(() => { close.dispose(); far.dispose(); });
  const movement = { grounded: true };
  const punch = (id, phase, progress) => ({ action: 'golpear', attack: { id, weapon: 'punos', step: 1, phase, progress }, movement });
  const points = ['Spine2', 'RightArm', 'RightForeArm', 'RightHand', 'LeftForeArm'];
  const upper = figure => points.map(name => joint(figure.group, name).quaternion.clone().normalize());
  const same = (first, second) => first.every((q, i) => q.angleTo(second[i]) < .0001);
  const world = (figure, name) => joint(figure.group, name).getWorldPosition(new THREE.Vector3());
  const arm = (figure, side) => world(figure, side + 'HandMiddle1').sub(world(figure, 'Neck'));
  let reference;
  for (const fps of [30, 60, 144]) {
    for (let i = 0; i / fps < .12; i++) close.update(1 / fps, punch(fps, 'windup', i / fps / .12));
    close.update(0, punch(fps, 'windup', 1));
    const end = upper(close), feet = ['LeftToeBase', 'RightToeBase'].map(name => world(close, name));
    close.update(0, punch(fps, 'active', 0));
    const contact = upper(close);
    reference ??= contact;
    assert.ok(same(contact, reference) && same(contact, end), 'el contacto siempre muestrea el mismo cuadro del clip');
    assert.ok(arm(close, 'Right').z > .50 && arm(close, 'Right').y > -.03, 'los nudillos llegan al frente a la altura del cuello');
    for (let i = 0; i < 5; i++) close.update(0, punch(fps, 'active', 0));
    assert.ok(same(upper(close), contact), 'durante la pausa se mantiene la extensión');
    assert.ok(['LeftToeBase', 'RightToeBase'].every((name, i) => feet[i].distanceTo(world(close, name)) < 1e-7));
    close.update(0, punch(fps, 'recovery', 1));
    close.update(.25, { combatGuard: true, movement });
    for (const side of ['Left', 'Right']) assert.ok(arm(close, side).y > -.16, 'ambas manos siguen delante del pecho');
    far.applyMotion(close.motionState());
    far.update(0, { combatGuard: true, movement });
    assert.ok(same(upper(far), upper(close)), 'el modelo lejano sigue en la misma fase de la guardia');
    for (let i = 0; i < fps / 3; i++) close.update(1 / fps, { movement });
    for (const side of ['Left', 'Right']) assert.ok(arm(close, side).y < -.40, 'al terminar la ventana las manos vuelven al andar');
  }
});

test('en guardia se dobla la rodilla y los pies dejan espacio para dar un paso de lado sin cruzarse', async t => {
  const figura = await createRealisticCharacter({ real: { sexo: 'hombre', edad: 'adulto' } }, { andar: 'trote' });
  t.after(() => figura.dispose());
  const mundo = nombre => joint(figura.group, nombre).getWorldPosition(new THREE.Vector3());
  const m = { grounded: true, guardWeight: 1, guardSide: 0 };
  figura.update(.3, { movement: { grounded: true } });
  const reposo = mundo('Hips').y;
  figura.update(.2, { combatGuard: true, movement: m });
  assert.ok(mundo('Hips').y < reposo - .025);
  for (const lado of [-1, 1]) {
    m.guardSide = lado;
    let ancho = 0, estrecho = 1;
    for (let i = 0; i < 90; i++) {
      figura.update(1 / 60, { speed: 1.55, combatGuard: true, movement: m });
      const d = mundo('LeftFoot').sub(mundo('RightFoot'));
      assert.ok(d.x > .145 && d.x < .66, 'separación de pies ' + d.x);
      assert.ok(d.z > .06 && d.z < .31, 'un pie adelantado ' + d.z);
      ancho = Math.max(ancho, d.x); estrecho = Math.min(estrecho, d.x);
    }
    assert.ok(ancho - estrecho > .14, 'se abren y se recogen las piernas al avanzar');
  }
});

test('solo la mano que golpea sin arma recoge los dedos y el pulgar hasta el contacto', async () => {
  const character = await createRealisticCharacter({ real: { sexo: 'mujer', edad: 'joven' } }, { andar: 'trote' });
  try {
    const dt = 1 / 60;
    for (let i = 0; i < 60; i++) character.update(dt, {});
    const pose = (step, phase, progress, weapon = 'punos') => {
      character.update(dt, { action: 'golpear', attack: { weapon, step, phase, progress }, movement: { grounded: true } });
    };
    for (const [side, other, step] of [['Left', 'Right', 0], ['Right', 'Left', 1], ['Left', 'Right', 2]]) {
      const jointOf = name => joint(character.group, name);
      const hand = jointOf(side + 'Hand'), knuckle = jointOf(side + 'HandMiddle1').position;
      const forward = knuckle.clone().normalize();
      const width = jointOf(side + 'HandIndex1').position.distanceTo(jointOf(side + 'HandPinky1').position);
      const digits = ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'];
      const rotations = owner => digits.flatMap(digit => [1, 2, 3].map(i => jointOf(owner + 'Hand' + digit + i).quaternion.clone()));
      const match = (actual, expected) => actual.every((q, i) => Math.abs(q.dot(expected[i])) > .999999);
      pose(step, 'windup', 0);
      const open = rotations(side), guard = rotations(other);
      pose(step, 'windup', .6);
      const loaded = rotations(side);
      pose(step, 'active', 0);
      assert.ok(match(rotations(side), loaded), 'el puño ya se cerró antes de tocar');
      assert.ok(match(rotations(other), guard), 'la mano libre conserva el gesto del clip');
      for (const digit of digits) {
        const end = jointOf(side + 'Hand' + digit + '3');
        const tip = hand.worldToLocal(end.localToWorld(new THREE.Vector3(0, end.position.length() * .7, 0)));
        assert.ok(tip.clone().sub(knuckle).dot(forward) < 0, side + digit + ' queda detrás de los nudillos');
        assert.ok(tip.distanceTo(knuckle.clone().multiplyScalar(.6)) < width * (digit === 'Thumb' ? .95 : .70),
          side + digit + ' queda junto a la palma');
      }
      pose(step, 'recovery', 1);
      assert.ok(match(rotations(side), open), 'suelta la mano al terminar la recuperación');
      pose(step, 'active', 0);
      pose(0, 'active', 0, 'cuchillo');
      assert.ok(match(rotations(side), open), 'al cambiar de arma el agarre vuelve al del clip');
    }
  } finally { character.dispose(); }
});

test('las cinco yemas envuelven cada objeto en reposo y al contactar, y sueltan los dedos al desequiparlo', async t => {
  for (const [sexo, edad, lod] of [['hombre', 'adulto', false], ['mujer', 'mayor', true]]) {
    const character = await createRealisticCharacter({ real: { sexo, edad } }, { lod });
    t.after(() => character.dispose());
    const movement = { grounded: true };
    character.update(0, { movement });
    const digits = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
    const fingers = digits.map(digit => [1, 2, 3].map(i => joint(character.group, 'RightHand' + digit + i)));
    const neutral = fingers.flat().map(bone => bone.quaternion.clone().normalize());
    for (const weapon of ['cuchillo', 'botella_picada', 'arma']) {
      character.setWeapon(weapon);
      const item = character.group.getObjectByName('weapon-' + weapon);
      const mesh = item.children[0], { index, attributes } = mesh.geometry;
      const triangle = new THREE.Triangle(), closest = new THREE.Vector3();
      for (const attack of [null, { weapon, step: 0, phase: 'active', progress: 0 }]) {
        character.update(0, { attack, movement });
        for (const chain of fingers) {
          const last = chain[2];
          const tip = mesh.worldToLocal(last.localToWorld(new THREE.Vector3(0, last.position.length() * .7, 0)));
          let gap = Infinity;
          for (let i = 0; i < (index?.count ?? attributes.position.count); i += 3) {
            triangle.a.fromBufferAttribute(attributes.position, index?.getX(i) ?? i);
            triangle.b.fromBufferAttribute(attributes.position, index?.getX(i + 1) ?? i + 1);
            triangle.c.fromBufferAttribute(attributes.position, index?.getX(i + 2) ?? i + 2);
            gap = Math.min(gap, triangle.closestPointToPoint(tip, closest).distanceTo(tip));
          }
          assert.ok(gap < .008, `${weapon} en ${sexo}, ${last.name}: yema a ${gap} m`);
        }
      }
      character.setWeapon(null);
      character.update(0, { movement });
      fingers.flat().forEach((bone, i) => {
        assert.ok(bone.quaternion.clone().normalize().angleTo(neutral[i]) < .0001, 'devuelve cada falange a su clip');
      });
    }
  }
});

test('las suelas vestidas conservan el piso al arrancar, correr y frenar en distintas fases', async () => {
  for (const [sexo, edad, calzado, lod, fps] of [['hombre', 'adulto', 'tenis', false, 60], ['mujer', 'mayor', 'botas', true, 30]]) {
    const character = await createRealisticCharacter({ real: { sexo, edad, calzado } }, { andar: 'trote', lod });
    try {
      const { group } = character, dt = 1 / fps;
      group.position.set(7, .6, -3);
      group.rotation.y = .7;
      const support = createSkinSupport(group, { bones: /(?:Foot|ToeBase)$/ });
      assert.ok(support.vertexCount > 0);
      const style = { limp: .75, sway: .7 };
      const stride = speed => {
        character.update(dt, { speed: speed / group.scale.z, running: speed > 3, style, movement: { grounded: true } });
        const sole = support.minimumY() * group.scale.y;
        assert.ok(sole >= -.0025, `${sexo}/${calzado}: planta a ${sole} m del piso`);
        return sole;
      };
      for (const phase of [.15, .45, .72]) {
        character.applyMotion({ ...character.motionState(), phase });
        let flight = 0;
        for (let i = 0; i < fps * 1.5; i++) flight = Math.max(flight, stride(Math.min(6, i * dt * 16)));
        assert.ok(flight > .06, 'la carrera conserva cuadros en los que despegan ambos pies');
        for (let i = 0; i < fps; i++) stride(Math.max(0, 6 - i * dt * 18));
        assert.ok(stride(0) < .025, 'en reposo apoya sin quedar suspendido');
      }
      assert.deepEqual(group.position.toArray(), [7, .6, -3]);
    } finally { character.dispose(); }
  }
});

test('nadar deja de caminar, vuelve a tierra y los NPC LOD muestran el golpe recibido', async () => {
  const character = await createRealisticCharacter();
  const hips = joint(character.group, 'Hips');
  character.update(.2, { speed: 0 });
  const standing = hips.quaternion.clone();
  for (let frame = 0; frame < 20; frame++) character.update(1 / 60, { speed: 2, movement: { swimming: true, waterDepth: 1.5, surfaceY: 1.05 } });
  assert.ok(hips.quaternion.angleTo(standing) > .7, 'el cuerpo se orienta para nadar');
  assert.ok(joint(character.group, 'Head').getWorldPosition(new THREE.Vector3()).y > 1.1, 'la cara queda sobre el agua al flotar los pies 1.05 m bajo la superficie');
  for (let frame = 0; frame < 60; frame++) character.update(1 / 60, { speed: 0, movement: { grounded: true } });
  assert.ok(hips.quaternion.angleTo(standing) < .15, 'no queda inclinación de agua al salir');
  const npc = await createRealisticCharacter({}, { lod: true });
  const chest = joint(npc.group, 'Spine2');
  npc.update(0, { speed: 0 });
  const before = chest.quaternion.clone();
  npc.update(0, { speed: 0, action: 'recibirGolpe', actionProgress: .2 });
  assert.ok(chest.quaternion.angleTo(before) > .2, 'la reacción funciona también en el modelo liviano');
  character.dispose(); npc.dispose();
});

test('en el esqueleto del peatón el cuello se aparta en el sentido del golpe mientras los brazos se protegen', async () => {
  const direcciones = [new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)];
  for (const completo of [false, true]) for (const dir of direcciones) {
    const npc = new Npc(new THREE.Scene(), new THREE.Vector3(), { look: {}, facing: 0 });
    await npc.ready;
    assert.ifError(npc.loadError);
    if (completo) await npc.preload();
    else npc.fullChar = npc.lodChar;
    npc.update(1 / 60);
    const cadera = joint(npc.character.group, 'Hips'), cuello = joint(npc.character.group, 'Neck');
    const brazo = joint(npc.character.group, 'RightArm'), guardia = brazo.quaternion.clone();
    const eje = () => cuello.getWorldPosition(new THREE.Vector3()).sub(cadera.getWorldPosition(new THREE.Vector3())).normalize();
    const recto = eje();
    npc.takeHit({ damage: 1, dir, knockback: 1.6 });
    for (let i = 0; i < 5; i++) npc.update(1 / 60);
    const cambio = eje().sub(recto.applyQuaternion(npc.root.quaternion)).setY(0);
    assert.ok(cambio.dot(dir) > .06 && cambio.normalize().dot(dir) > .9, `dirección ${dir.toArray()}, torso ${cambio.toArray()}`);
    assert.ok(brazo.quaternion.angleTo(guardia) > .15, 'el brazo conserva el gesto de protegerse');
    npc.dispose();
  }
});

// Picos en grados durante la reacción al golpe. El peatón de pie recibe el muelle en el grupo entero.
for (const [postura, ejeEsperado, columnaEsperada, cabezaEsperada, cuerpoEsperado] of [
  ['sentado',      12.49, 13.34, 18.90, 0],
  ['acurrucado',   38.49, 28.03, 15.16, 0],
  ['pedir',        28.19,  5.82, 13.10, 0],
  ['banca',        12.12,  6.14, 11.13, 0],
  ['dormido',      89.71, 13.03,  7.40, 0],
  ['levantándose', 30.29, 22.09, 13.09, 0],
  [null,             .07,   .17,   .84, 4.31]
]) {
  test(`retroceso del peatón al recibir un golpe de frente, ${postura ?? 'de pie'}`, async t => {
    const paso = 1 / 60;
    const inicial = postura === 'levantándose' ? 'acurrucado' : postura;
    const npc = new Npc(new THREE.Scene(), new THREE.Vector3(), { look: {}, facing: 0, stance: inicial });
    t.after(() => npc.dispose());
    await npc.ready;
    assert.ifError(npc.loadError);
    npc.fullChar = npc.lodChar;
    // El juego arranca cada peatón en una fase distinta. Aquí todos parten del mismo reposo.
    const movimiento = npc.character.motionState();
    npc.character.applyMotion({ ...movimiento, phase: 0, poseTime: 0, times: { idle: 0 } });
    for (let cuadro = 0; cuadro < 90; cuadro++) npc.update(paso);
    if (postura === 'levantándose') {
      npc._stopCowering();
      for (let cuadro = 0; cuadro < 6; cuadro++) npc.update(paso);
      assert.equal(npc.stance, null);
      assert.ok(npc._riseLeft > 0, 'ya dejó la postura y sigue subiendo');
    }

    const grupo = npc.character.group;
    const cadera = joint(grupo, 'Hips'), cuello = joint(grupo, 'Neck');
    const columna = joint(grupo, 'Spine'), cabeza = joint(grupo, 'Head');
    const ejeDelTronco = () => {
      const base = grupo.worldToLocal(cadera.getWorldPosition(new THREE.Vector3()));
      return grupo.worldToLocal(cuello.getWorldPosition(new THREE.Vector3())).sub(base).normalize();
    };
    const medidas = [
      ['eje cadera-cuello', ejeDelTronco, ejeEsperado],
      ['columna', () => columna.quaternion, columnaEsperada],
      ['cabeza', () => cabeza.quaternion, cabezaEsperada],
      ['cuerpo entero', () => grupo.quaternion, cuerpoEsperado]
    ].map(([nombre, leer, esperado]) => ({ nombre, leer, esperado, reposo: leer().clone(), maximo: 0 }));

    npc.takeHit({ damage: 1, dir: { x: 0, z: -1 }, knockback: .9 });
    for (let cuadro = 0; cuadro < 28; cuadro++) {
      npc.update(paso);
      for (const medida of medidas) {
        const grados = THREE.MathUtils.radToDeg(medida.leer().angleTo(medida.reposo));
        medida.maximo = Math.max(medida.maximo, grados);
      }
    }
    for (const { nombre, maximo, esperado } of medidas) {
      assert.ok(Math.abs(maximo - esperado) < .1, `${nombre} llegó a ${maximo.toFixed(2)}°, se esperaban ${esperado}°`);
    }
  });
}

test('el personaje procedural recibe salto y nado con el mismo contrato de movimiento', () => {
  const character = createCharacter();
  character.group.scale.setScalar(CHARACTER_SCALE);
  character.update(.2, { speed: 0 });
  const before = character.ragdollRig.rightLeg.quaternion.clone();
  // En el ápice de un salto parado recoge las rodillas.
  character.update(.1, { speed: 0, action: 'saltar', movement: { grounded: false, verticalVelocity: 0, airTime: .28, launchSpeed: 5.45, groundGap: .78, timeToGround: .3 } });
  assert.ok(character.ragdollRig.rightLeg.quaternion.angleTo(before) > .5);
  for (let frame = 0; frame < 20; frame++) character.update(1 / 60, { speed: 2, movement: { swimming: true, surfaceY: 1.05 } });
  assert.ok(Math.abs(character.ragdollRig.hips.rotation.x) > .7);
  assert.ok(character.ragdollRig.head.getWorldPosition(new THREE.Vector3()).y > 1.1, 'el modelo liviano mantiene la cara sobre el agua');
  assert.deepEqual(character.group.position.toArray(), [0, 0, 0]);
});

test('modelo liviano: al caer corriendo de 5 m la cadera no salta a la altura de la carrera en el cuadro del contacto', () => {
  const input = { axis: { x: 0, z: 0 }, isRunning: true, consumePress: () => false };
  const player = new Player(new THREE.Scene(), input);
  assert.equal(player.modelKind, 'procedural');
  const rig = player.character.ragdollRig, ground = x => (x < 0 ? 5 : 0);
  player.position.set(-6.5, 5, 0); player.root.position.copy(player.position);
  // Quieto un momento (la pose mide dónde quedan los tobillos de pie) y después corre hacia el borde.
  for (let frame = 0; frame < 10; frame++) player.update(1 / 60, null, null, ground);
  input.axis.x = 1;
  const hip = () => rig.hips.getWorldPosition(new THREE.Vector3()).y - player.position.y;
  let before = null, knee = null, contact = null;
  for (let frame = 0; frame < 170 && contact === null; frame++) {
    const wasGrounded = player.isGrounded;
    player.update(1 / 60, null, null, ground);
    player.character.group.updateMatrixWorld(true);
    if (!wasGrounded && player.isGrounded && player.landingSpeed > 10) {
      contact = { drop: before - hip(), turn: rig.rightLeg.quaternion.angleTo(knee) * 180 / Math.PI };
    }
    before = hip(); knee = rig.rightLeg.quaternion.clone();
  }
  assert.ok(contact, 'llegó al suelo de abajo');
  assert.ok(contact.drop < .03, `en el cuadro del contacto la cadera baja ${(100 * contact.drop).toFixed(1)} cm`);
  assert.ok(contact.turn < 30, `y la rodilla gira ${contact.turn.toFixed(0)}° en ese cuadro`);
});

test('modelo liviano: en un golpe fuerte los tobillos quedan a la altura de pie aunque nunca haya estado quieto', () => {
  const ankles = still => {
    const input = { axis: { x: still ? 0 : 1, z: 0 }, isRunning: true, consumePress: () => false };
    const player = new Player(new THREE.Scene(), input), rig = player.character.ragdollRig, ground = x => (x < 0 ? 5 : 0);
    player.position.set(-6.5, 5, 0); player.root.position.copy(player.position);
    // Quieto, la pose mide dónde quedan los tobillos de pie; corriendo desde el primer cuadro, no.
    if (still) for (let frame = 0; frame < 10; frame++) player.update(1 / 60, null, null, ground);
    input.axis.x = 1;
    let after = -1;
    for (let frame = 0; frame < 240 && after < 8; frame++) {
      const wasGrounded = player.isGrounded;
      player.update(1 / 60, null, null, ground);
      if (after >= 0 || (!wasGrounded && player.isGrounded && player.landingSpeed > 10)) after++;
    }
    player.character.group.updateMatrixWorld(true);
    return Math.min(rig.leftFoot.getWorldPosition(new THREE.Vector3()).y, rig.rightFoot.getWorldPosition(new THREE.Vector3()).y);
  };
  const measured = ankles(true), unmeasured = ankles(false);
  assert.ok(Math.abs(unmeasured - measured) < .01, `tobillos a ${(100 * unmeasured).toFixed(1)} cm sin medir y a ${(100 * measured).toFixed(1)} cm medidos`);
});

test('en el modelo liviano calentarse sube las manos y echar a andar las baja', () => {
  const character = createCharacter();
  const arm = () => character.ragdollRig.rightArm.rotation.x;
  for (let frame = 0; frame < 30; frame++) character.update(1 / 60, { speed: 0, action: 'calentarse', actionProgress: .5 });
  const warming = arm();
  assert.ok(warming < -1, 'las manos van al frente');
  for (let frame = 0; frame < 30; frame++) character.update(1 / 60, { speed: 2, action: 'calentarse', actionProgress: .5 });
  assert.ok(Math.abs(arm()) < .7, 'andando los brazos vuelven a su balanceo');
  character.dispose();
});

test('la estatura corta personalizada mantiene cabeza fuera del agua sin elevar la raíz física', () => {
  const character = createCharacter({ estatura: .92 });
  for (let frame = 0; frame < 30; frame++) character.update(1 / 60, { speed: 2.6, movement: { swimming: true, surfaceY: 1.05 } });
  assert.ok(character.ragdollRig.head.getWorldPosition(new THREE.Vector3()).y > 1.1);
  assert.deepEqual(character.group.position.toArray(), [0, 0, 0]);
  for (let frame = 0; frame < 60; frame++) character.update(1 / 60, { speed: 0, movement: { grounded: true } });
  assert.ok(Math.abs(character.ragdollRig.hips.position.y - .52) < .01, 'al salir no queda elevación de la pelvis');
});

test('ambos modelos muestran armas y ocultan objetos ocupados al nadar', async () => {
  for (const character of [createCharacter(), await createRealisticCharacter()]) {
    character.setWeapon('cuchillo'); character.setSmoking(true); character.setBasuco(true);
    const knife = character.group.getObjectByName('weapon-cuchillo');
    const cigarette = character.group.getObjectByName('prop-cigarrillo');
    const pipe = character.group.getObjectByName('prop-pipa');
    assert.ok(knife && cigarette && pipe);
    character.update(.1, { action: 'basuco', basuco: 2 });
    assert.equal(pipe.visible, true); assert.equal(knife.visible, false); assert.equal(cigarette.visible, false);
    character.update(.1, { speed: 2, movement: { swimming: true, surfaceY: 1.05 }, basuco: 2, smoke: { puff: 1 } });
    for (const object of [knife, cigarette, pipe]) assert.equal(object.visible, false);
    character.update(.1, { speed: 0, movement: { grounded: true } });
    assert.equal(knife.visible, true);
    character.dispose();
  }
});

test('cambiar de ropa sosteniendo la pipa libera su geometría propia y conserva la compartida', async () => {
  const character = await createRealisticCharacter();
  character.setWeapon('cuchillo'); character.setSmoking(true); character.setBasuco(true);
  const own = new Set(), shared = new Set();
  for (const name of ['prop-pipa', 'prop-encendedor']) character.group.getObjectByName(name).traverse(object => { if (object.geometry) own.add(object.geometry); });
  for (const name of ['weapon-cuchillo', 'prop-cigarrillo']) character.group.getObjectByName(name).traverse(object => { if (object.geometry) shared.add(object.geometry); });
  let freed = 0, sharedFreed = 0;
  for (const geometry of own) geometry.addEventListener('dispose', () => freed++);
  for (const geometry of shared) geometry.addEventListener('dispose', () => sharedFreed++);
  await character.setLook({ piel: 3 });
  assert.equal(freed, own.size);
  assert.equal(sharedFreed, 0);
  assert.ok(character.group.getObjectByName('prop-pipa'), 'se vuelve a equipar sobre el cuerpo nuevo');
  character.dispose(); character.dispose();
  assert.equal(freed, own.size);
  assert.equal(sharedFreed, 0);
});

test('NPC LOD conserva arma y gesto de señalar; el golpe por fases llega al impacto', async () => {
  const npc = await createRealisticCharacter({}, { lod: true });
  npc.setWeapon('pistola');
  const arm = joint(npc.group, 'LeftArm');
  npc.update(0, {}); const original = arm.quaternion.clone();
  for (let frame = 0; frame < 30; frame++) npc.update(1 / 60, { point: 1 });
  assert.ok(arm.quaternion.angleTo(original) > .7);
  assert.ok(npc.group.getObjectByName('weapon-pistola'));
  npc.update(1 / 60, { action: 'golpear', actionProgress: .1, attack: { weapon: 'punos', step: 1, phase: 'active', progress: 0 } });
  const hand = joint(npc.group, 'RightHand').getWorldPosition(new THREE.Vector3());
  const shoulder = joint(npc.group, 'RightArm').getWorldPosition(new THREE.Vector3());
  assert.ok(hand.z - shoulder.z > .3, 'el impacto no espera el filtro de suavizado');
  npc.dispose();
});

test('las acciones cortas del cuerpo real conservan la fase y pueden repetirse sin mover el jugador', async () => {
  const character = await createRealisticCharacter();
  const hand = joint(character.group, 'RightHand');
  for (const action of ['comer', 'beber', 'lanzar']) {
    for (let frame = 0; frame < 120; frame++) character.update(1 / 60, { action, actionProgress: .4 });
    const atPhase = hand.getWorldPosition(new THREE.Vector3());
    for (let frame = 0; frame < 180; frame++) character.update(1 / 60, { action, actionProgress: .4 });
    assert.ok(hand.getWorldPosition(new THREE.Vector3()).distanceTo(atPhase) < .001,
      `${action}: la mano no avanza por otro reloj después de alcanzar su fase`);
    character.update(1 / 60, { action, actionProgress: .95 });
    const finished = hand.getWorldPosition(new THREE.Vector3());
    character.update(1 / 60, { action, actionProgress: .1 });
    assert.ok(hand.getWorldPosition(new THREE.Vector3()).distanceTo(finished) > .01,
      `${action}: repetir la acción no deja el último fotograma congelado`);
    assert.deepEqual(character.group.position.toArray(), [0, 0, 0]);
  }
  character.dispose();
});

test('los dos modelos del peatón conservan la zancada mientras se asienta y vuelve a andar', async t => {
  const scene = new THREE.Scene();
  const npc = new Npc(scene, new THREE.Vector3(), { arquetipo: 'oficinista', facing: 0, speed: 1.25, wander: 5 });
  t.after(() => npc.dispose());
  npc.wait = 10;
  await npc.preload();
  const dt = 1 / 60, player = new THREE.Vector3();
  const walk = () => { npc.target = npc.position.clone().add(new THREE.Vector3(0, 0, 4)); };
  const tick = (frames, distance) => {
    for (let i = 0; i < frames; i++) {
      player.copy(npc.position).z += distance;
      npc.update(dt, { player });
    }
    return npc.character.motionState();
  };
  tick(30, 12);
  walk();
  const walking = tick(42, 12);
  assert.equal(npc.character, npc.lodChar);
  assert.ok(walking.weights.locomocion > .99);
  npc.target = null;
  const beforeStop = npc.position.clone();
  const braking = tick(3, 12);
  const full = tick(1, 3);
  assert.equal(npc.character, npc.fullChar);
  assert.ok(full.weights.locomocion < braking.weights.locomocion && full.weights.locomocion > .4);
  const advance = (from, to) => (to.phase - from.phase + 1) % 1;
  assert.ok(advance(walking, braking) > .015, 'la zancada termina de asentarse al parar');
  assert.ok(advance(braking, full) > 0 && advance(braking, full) < .022, 'el modelo nuevo toma la fase y la transición del anterior');

  walk();
  const firstStep = tick(1, 3);
  assert.ok(firstStep.weights.locomocion > 0 && firstStep.weights.locomocion < .85);
  assert.ok(advance(full, firstStep) > 0 && advance(full, firstStep) < .05);
  assert.ok(Math.abs(npc.position.distanceTo(beforeStop) - 1.25 * dt) < 1e-8, 'la ruta reanuda de inmediato');
  assert.ok(npc.root.position.equals(npc.position));
  assert.ok(tick(24, 3).weights.locomocion > .99);
});

test('lejos lo transparente va en una pasada; de cerca barbas y cejas conservan las dos', async () => {
  const transparent = character => {
    const materials = [];
    character.group.traverse(mesh => { if (mesh.isMesh && mesh.material.transparent) materials.push(mesh.material); });
    return materials;
  };
  const look = { barba: 'media' };
  const far = await createRealisticCharacter(look, { lod: true }), close = await createRealisticCharacter(look);
  assert.ok(transparent(far).length > 0 && transparent(far).every(material => material.forceSinglePass));
  assert.ok(transparent(close).length > 0 && transparent(close).every(material => !material.forceSinglePass), 'no se contagia al modelo completo');
  far.dispose(); close.dispose();
});

test('al frenar contra una persiana quedan fuera hasta las puntas de los dedos del cuerpo realista', async () => {
  const input = { axis: { x: 0, z: 1 }, isRunning: true };
  const player = new Player(new THREE.Scene(), input);
  await player.setModel('realista');
  const hands = ['Left', 'Right'].flatMap(side => handSurfaces(player.character, side))
    .map(({ mesh, triangles }) => ({ mesh, vertices: new Set(triangles.flat()) }));
  const point = new THREE.Vector3(), collisions = new CollisionSystem();
  const wall = 7;
  collisions.colliders.push({ box: new THREE.Box3(new THREE.Vector3(-10, 0, wall), new THREE.Vector3(10, 4, wall + 1)) });
  let closest = Infinity;
  player.position.set(0, 0, 0);
  for (let frame = 0; frame < 110; frame++) {
    player.update(1 / 60, null, collisions, () => 0);
    if (player.position.z < wall - 1) continue;
    player.root.updateMatrixWorld(true);
    for (const { mesh, vertices } of hands) {
      mesh.skeleton.update();
      for (const id of vertices) {
        mesh.getVertexPosition(id, point).applyMatrix4(mesh.matrixWorld);
        closest = Math.min(closest, wall - point.z);
      }
    }
  }
  // La chapa ondulada sobresale 58 mm de la caja del edificio.
  assert.ok(closest > .058 && closest < .16, `dedos a ${closest} m de la caja`);
  player.dispose();
});

test('los tenis franquean las dos gradas del atrio sin hundir la punta ni el talón', async () => {
  const input = { axis: { x: 1, z: 0 }, isRunning: false };
  const player = new Player(new THREE.Scene(), input);
  await player.setLook({ v: 2, real: { sexo: 'hombre', edad: 'adulto', calzado: 'tenis-rotos' } });
  await player.setModel('realista');
  let shoes;
  player.character.group.traverse(m => { if (m.isSkinnedMesh && m.material.userData.streetSurface === 'shoes') shoes = m; });
  const vertices = new Set(shoes.geometry.index.array), point = new THREE.Vector3();
  const height = (x, z) => churchStepHeight(x, z) ?? .12;
  const floor = (x, z) => ({ height: height(x, z), layer: 'ground', footSupport: churchFootSupport(x, z) });
  const gap = () => {
    let lowest = Infinity;
    player.root.updateMatrixWorld(true);
    shoes.skeleton.update();
    for (const id of vertices) {
      shoes.getVertexPosition(id, point).applyMatrix4(shoes.matrixWorld);
      lowest = Math.min(lowest, point.y - height(point.x, point.z));
    }
    return lowest;
  };
  const facade = CHURCH.x0 * 2 - 1, edge = facade - CHURCH_STEPS[0].depth;
  player.position.set(edge - 1.3, .12, CHURCH.z0 + CHURCH.z1);
  player.root.rotation.y = Math.PI / 2;
  let lowest = Infinity;
  for (let frame = 0; frame < 120 && player.position.x < facade - CHURCH_STEPS[1].depth + .6; frame++) {
    player.update(1 / 60, null, null, floor);
    if (player.movement.footSupport) lowest = Math.min(lowest, gap());
  }
  assert.equal(player.position.y, CHURCH_STEPS[1].top);
  assert.ok(lowest > -.015 && lowest < .025, `la suela más baja queda a ${lowest} m`);
  input.axis.x = 0;
  for (const [yaw, distance] of [[Math.PI / 2, .25], [0, .15], [-Math.PI / 2, .05]]) {
    player.resetGrounding();
    player.velocity.set(0, 0, 0);
    player.position.set(edge - distance, .12, CHURCH.z0 + CHURCH.z1);
    player.root.rotation.set(0, yaw, 0);
    for (let frame = 0; frame < 40; frame++) player.update(1 / 60, null, null, floor);
    const d = gap();
    assert.ok(d > -.015 && d < .025, `en reposo a ${distance} m del borde, suela a ${d} m`);
  }
  player.dispose();
});

test('el conductor real conserva la ropa, agarra el aro de cada cabina y recupera todos los huesos al bajar', async () => {
  const scene = new THREE.Scene(), player = new Player(scene, { axis: { x: 0, z: 0 } });
  player.setLook({ v: 2, real: { sexo: 'hombre', edad: 'joven', pelo: 'crespo', barba: 'descuidada', ropa: 'buzo' } });
  await player.setModel('realista');
  const avatar = player.character.group, modelRoot = avatar.children[0];
  const initial = bonePose(modelRoot), world = player.position.clone();
  const head = joint(modelRoot, 'Head');
  const clothing = [], layers = new Map();
  modelRoot.traverse(m => {
    if (m.isMesh && m.material.transparent) layers.set(m, m.renderOrder);
    if (m.isSkinnedMesh) clothing.push({ mesh: m, vertices: new Set(m.geometry.index.array) });
  });
  const hands = ['Left', 'Right'].map(name => ({ joint: joint(modelRoot, name + 'Hand'), sign: name === 'Left' ? 1 : -1,
    patches: handSurfaces(player.character, name).map(({ mesh, triangles }) => ({ mesh, vertices: new Set(triangles.flat()) })) }));
  const local = new THREE.Matrix4(), point = new THREE.Vector3();
  for (const model of CAR_MODEL_IDS) {
    const car = new Car(scene, new THREE.Vector3(12, .21, 5), 1.1, { kind: model === 'buseta' ? 'buseta' : 'carro', model, variant: 4 });
    const cabin = car.vehicle.bodyVisual, spec = CAR_MODELS[model], shape = new CarBody(spec);
    const { belt } = spec.interior, { wheel } = car.driverCabin;
    cabin.rotation.x = .07;
    car.setPlayerDriver(true);
    car.updatePlayerDriver(player.character, 0, 0, null);
    assert.equal(modelRoot.parent, car._playerDriver);
    assert.equal(car._playerDriver.children[0].visible, false);
    for (const mesh of layers.keys()) assert.ok(mesh.renderOrder < 0, 'el vidrio se compone después de la barba');
    const evaluate = () => {
      car.group.updateMatrixWorld(true);
      local.copy(cabin.matrixWorld).invert();
      let headroom = Infinity, side = Infinity, lowest = Infinity;
      for (const { mesh, vertices } of clothing) {
        mesh.skeleton.update();
        for (const id of vertices) {
          mesh.getVertexPosition(id, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(local);
          lowest = Math.min(lowest, point.y);
          if (point.y < belt - .22) continue;
          headroom = Math.min(headroom, shape.topY(point.x, point.z) - point.y);
          side = Math.min(side, shape.sideZ(point.x, point.y) - Math.abs(point.z));
        }
      }
      // Se reserva el espacio del forro del techo y de la puerta.
      assert.ok(headroom > .04 && side > .03, `${model}, techo ${headroom} m, lado ${side} m`);
      assert.ok(lowest >= spec.interior.floor - .08, `${model}, el calzado queda por encima del piso`);
      for (const { patches, sign } of hands) {
        const angle = sign * .28 - car.steeringWheelTurn, rise = sign * wheel.radius * Math.sin(angle);
        const grip = new THREE.Vector3(wheel.x - rise * Math.sin(wheel.tilt), wheel.y + rise * Math.cos(wheel.tilt),
          wheel.z - sign * wheel.radius * Math.cos(angle));
        let gap = Infinity;
        for (const { mesh, vertices } of patches) for (const id of vertices) {
          mesh.getVertexPosition(id, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(local);
          gap = Math.min(gap, point.distanceTo(grip));
        }
        assert.ok(gap < .016, `${model}, distancia al agarre que gira con el aro ${gap} m`);
      }
      return hands[0].joint.getWorldPosition(point).applyMatrix4(local).y;
    };
    const neutral = evaluate();
    const eyes = car.localDriverEyes(new THREE.Vector3());
    assert.ok(eyes.distanceTo(player.character.eyePosition(point).applyMatrix4(local)) < .0001);
    assert.ok(eyes.x < wheel.x - .2 && eyes.y > wheel.y + wheel.radius, `${model}, ojos detrás y por encima del volante`);
    const lookingForward = head.quaternion.clone();
    car._steering = .48;
    for (let i = 0; i < 14; i++) car.updatePlayerDriver(player.character, 1 / 60, 8, null);
    assert.ok(evaluate() < neutral - .045, `${model}, la izquierda baja al girar`);
    assert.ok(head.quaternion.angleTo(lookingForward) > .14, `${model}, mira hacia la curva`);
    const lean = head.getWorldPosition(point).applyMatrix4(local).x;
    car.updatePlayerDriver(player.character, 1 / 60, 0, { nx: -Math.cos(1.1), nz: Math.sin(1.1), t: .055, fuerza: 1 });
    evaluate();
    assert.ok(head.getWorldPosition(point).applyMatrix4(local).x > lean + .05, `${model}, reacción al impacto frontal`);
    assert.ok(world.equals(player.position) && world.equals(player.root.position));
    car.setPlayerDriver(false);
    assert.equal(modelRoot.parent, avatar);
    assert.deepEqual(bonePose(modelRoot), initial);
    for (const [mesh, order] of layers) assert.equal(mesh.renderOrder, order);
    car.dispose();
  }
  player.dispose();
});

test('al volante, cambiar ropa o modelo, bajarse y reiniciar dejan un solo cuerpo activo', async () => {
  const scene = new THREE.Scene(), input = { axis: { x: 0, z: 0 }, isDown: () => false, consumePress: () => false };
  const player = new Player(scene, input);
  const car = new Car(scene, new THREE.Vector3(7, 0, 2), .5, { kind: 'carro', model: 'sedanDeportivo', variant: 3 });
  const system = new CarjackSystem({ player, cars: [car], world: { active: { getMovementGroundHeight: () => 0 } } });
  const settle = () => { for (let i = 0; i < 150 && system.transition; i++) system.update(1 / 60, input); };
  await player.setModel('realista');
  const avatar = player.character.group, before = avatar.children[0];
  player.position.copy(car.driverDoor());
  player.root.position.copy(player.position);
  system.enter({ car });
  settle();
  const seat = car._playerDriver;
  assert.equal(before.parent, seat);
  assert.equal(player.root.visible, false);
  // Sigue un vértice de la parte alta del volante real, también cuando las abolladuras
  // y la reparación sustituyen la geometría de las molduras.
  const { x, y, z, tilt, radius } = car.driverCabin.wheel;
  const center = new THREE.Vector3(x, y, z), axis = new THREE.Vector3(Math.cos(tilt), Math.sin(tilt), 0);
  const top = center.clone().addScaledVector(new THREE.Vector3(-axis.y, axis.x, 0), radius);
  const vertices = () => car.vehicle.trimMesh.geometry.attributes.position;
  const point = new THREE.Vector3();
  let nearest = Infinity, id;
  for (let i = 0; i < vertices().count; i++) {
    const d = point.fromBufferAttribute(vertices(), i).distanceTo(top);
    if (d < nearest) { id = i; nearest = d; }
  }
  assert.ok(nearest < .02);
  const rest = point.fromBufferAttribute(vertices(), id).clone();
  const checkWheel = () => {
    const expected = rest.clone().sub(center).applyAxisAngle(axis, -car.steeringWheelTurn).add(center);
    assert.ok(expected.distanceTo(point.fromBufferAttribute(vertices(), id)) < .0001, 'el aro gira con las manos');
  };
  await player.setLook({ v: 2, real: { sexo: 'mujer', edad: 'joven', pelo: 'cola', ropa: 'blusa' } });
  system.update(1 / 60, input);
  assert.equal(before.parent, null);
  assert.deepEqual(seat.children.map(item => item.visible), [false, true]);
  const after = seat.children[1];
  await player.setModel('procedural');
  assert.equal(after.parent, avatar);
  assert.deepEqual(seat.children.map(item => item.visible), [true]);
  car._steering = .4;
  car.updatePlayerDriver(player.character, 1 / 30, 8, null);
  const turning = car.steeringWheelTurn;
  assert.ok(turning > 0 && turning < .4);
  assert.equal(car.localDriverEyes(point), null, 'en modo ligero no toma los ojos del cuerpo a pie');
  checkWheel();
  await player.setModel('realista');
  car.updatePlayerDriver(player.character, 0, 8, null);
  assert.equal(car.steeringWheelTurn, turning, 'cambiar de modelo conserva el giro');
  car.recibirChoque({ u: car.length / 2, v: 0, a: -1, b: 0, ancho: car.width }, .65);
  checkWheel();
  system.update(1 / 60, input);
  checkWheel();
  assert.equal(car.reparar(), true);
  checkWheel();
  assert.equal(after.parent, seat);
  assert.equal(system.exit(), true);
  assert.equal(car.steeringWheelTurn, 0);
  checkWheel();
  assert.equal(after.parent, avatar);
  assert.equal(player.root.visible, true);
  settle();
  system.enter({ car });
  settle();
  assert.equal(after.parent, seat);
  system.reset();
  assert.equal(seat.visible, false);
  assert.equal(after.parent, avatar);
  assert.equal(player.root.visible, true);
  system.dispose();
  // Al descargar una zona se puede eliminar el carro sin pasar por la animación de bajarse.
  car.setPlayerDriver(true);
  car.updatePlayerDriver(player.character, 1 / 60, 0, null);
  assert.equal(after.parent, seat);
  car.dispose();
  assert.equal(after.parent, avatar);
  player.dispose();
});

test('al subir se agacha, pasa un pie tras el otro y al salir por la derecha cruza desde su silla', async t => {
  const scene = new THREE.Scene(), input = { axis: { x: 0, z: 0 }, isDown: () => false, consumePress: () => false };
  const player = new Player(scene, input);
  t.after(() => player.dispose());
  await player.setModel('realista');
  for (const [model, yaw, salidaDerecha] of [['citadino', .77, false], ['pickup', -2.1, true]]) {
    const car = new Car(scene, new THREE.Vector3(6, 0, -4), yaw, { kind: 'carro', model, variant: 3 });
    t.after(() => car.dispose());
    const system = new CarjackSystem({ player, cars: [car], world: { active: { getMovementGroundHeight: () => 0 } } });
    const avatar = player.character.group.children[0];
    const joints = ['Hips', 'Head', 'LeftFoot', 'RightFoot', 'LeftLeg', 'RightLeg', 'LeftHand', 'RightHand'].map(name => joint(avatar, name));
    const sample = () => joints.map(bone => car.group.worldToLocal(bone.getWorldPosition(new THREE.Vector3())));
    const move = () => { system.update(1 / 60, input); car.update(1 / 60, player.position); };
    const step = (last, next) => {
      // Atrapar un cambio de silla instantáneo o una rodilla que invierte su flexión.
      if (last) next.forEach((p, i) => {
        const d = p.distanceTo(last[i]);
        const limite = i === 0 ? .095 : i === 1 ? .145 : .235;
        assert.ok(d < limite, model + ' ' + joints[i].name + ' desplazamiento ' + d);
      });
      return next;
    };
    player.position.copy(car.driverDoor()); player.root.position.copy(player.position);
    system.enter({ car });
    let cabeza = Infinity, inicio, intermedio = false, anterior;
    for (let i = 0; i < 180 && system.transition; i++) {
      move();
      if (!car.puerta || system.transition?.phase === 'grab') continue;
      anterior = step(anterior, sample());
      const [, head, left, right] = anterior;
      inicio ??= head.y;
      cabeza = Math.min(cabeza, head.y);
      if (left.z < -car.width / 2 && right.z > -car.width / 2) intermedio = true;
    }
    assert.ok(cabeza < inicio - .16, model);
    assert.ok(intermedio && system.driving && !car.puerta, model);
    if (salidaDerecha) {
      // Pared continua al lado del conductor, alineada con el carro en el mundo.
      system._pointBlocked = (x, z) => car.group.worldToLocal(new THREE.Vector3(x, 0, z)).z < -car.width / 2;
    }
    anterior = sample();
    assert.ok(system.exit());
    assert.equal(car.puerta.lado, salidaDerecha ? 1 : -1);
    anterior = step(anterior, sample());
    let cruce = false;
    for (let i = 0; i < 120 && system.transition; i++) {
      move();
      anterior = step(anterior, sample());
      if (Math.abs(anterior[0].z) < .05 && car.puerta?.pivote.rotation.y === 0) cruce = true;
    }
    assert.equal(cruce, salidaDerecha);
    assert.equal(car.puerta, null);
    assert.ok(anterior[0].z * (salidaDerecha ? 1 : -1) > car.width / 2);
  }
});

function footwell(model) {
  const { spec, body, lamp, trim } = getCarGeometry(model);
  const { interior } = spec, bottom = interior.floor - .08;
  const floor = model === 'buseta' ? interior.floor : bottom;
  const wall = new Batch();
  cabinFirewall(wall, body, interior.front ?? spec.windshield[1] - .03, bottom);
  function triangles({ index, attributes }, horizontal) {
    const result = [];
    for (let i = 0; i < index.count; i += 3) {
      const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (horizontal && !ids.every(j => Math.abs(attributes.position.getY(j) - floor) < 1e-5)) continue;
      result.push(new THREE.Triangle().setFromAttributeAndIndices(attributes.position, ...ids));
    }
    return result;
  }
  return { floor, ground: triangles(model === 'buseta' ? lamp : trim, true), panel: triangles(wall.toGeometry()) };
}

test('las suelas del jugador y de los civiles quedan sobre el piso y detrás del cortafuegos al frenar', async t => {
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async () => new THREE.Texture());
  const ray = new THREE.Ray(), hit = new THREE.Vector3(), p = new THREE.Vector3(), local = new THREE.Matrix4();
  const vehicles = CAR_MODEL_IDS.map(model => {
    const kind = model === 'buseta' ? 'buseta' : 'carro';
    const car = new Car(new THREE.Scene(), new THREE.Vector3(4, .12, -3), 1.3, { kind, model, traffic: true });
    t.after(() => car.dispose());
    return { car, model, ...footwell(model) };
  });
  for (const [sexo, edad, alto, calzado, lod = false] of [
    ['hombre', 'joven', 1.06, 'botas'], ['mujer', 'adulto', .94, 'tenis'],
    ['hombre', 'mayor', .94, 'zapatos'], ['mujer', 'joven', 1.06, 'tenis-rotos'],
    ['hombre', 'joven', 1, 'descalzo', true], ['mujer', 'adulto', 1, 'descalzo', true]
  ]) {
    const real = { sexo, edad, calzado, talla: { alto, ancho: alto > 1 ? 1.1 : alto }, ropa: sexo === 'mujer' ? 'blusa' : 'buzo' };
    const character = await createRealisticCharacter({ real }, { lod, acabadoCivil: lod, poseBicicleta: true });
    const feet = [];
    character.group.traverseVisible(mesh => {
      if (!mesh.isSkinnedMesh || !['skin', 'fabric', 'shoes'].includes(mesh.material.userData.streetSurface)) return;
      const { attributes, index } = mesh.geometry;
      const vertices = [];
      for (const id of new Set(index.array)) {
        const bone = mesh.skeleton.bones[attributes.skinIndex.getX(id)].name;
        // Algunos talones de las botas están ligados a la pantorrilla.
        if (/Foot|Toe/.test(bone) || mesh.material.userData.streetSurface === 'shoes' || attributes.position.getY(id) < .08)
          vertices.push({ id, side: bone.includes('Right') ? 1 : 0 });
      }
      if (vertices.length) feet.push({ mesh, vertices });
    });
    for (const { car, model, floor, ground, panel } of vehicles) {
      const label = [model, sexo, alto, calzado].join(' ');
      for (const brake of [false, true]) {
        const impact = brake ? { fuerza: 1, nx: -1, nz: 0, t: .061 } : null;
        character.drivePose(car.driver, car, 1 / 30, brake ? 0 : 3, impact);
        car.group.updateMatrixWorld(true);
        local.copy(car.vehicle.bodyVisual.matrixWorld).invert();
        const heels = [new THREE.Vector3(0, Infinity), new THREE.Vector3(0, Infinity)];
        let clearance = Infinity;
        for (const { mesh, vertices } of feet) {
          mesh.skeleton.update();
          for (const { id, side } of vertices) {
            mesh.getVertexPosition(id, p).applyMatrix4(mesh.matrixWorld).applyMatrix4(local);
            if (p.y < heels[side].y) heels[side].copy(p);
            ray.origin.set(car.driverCabin.interior.seat, p.y, p.z);
            ray.direction.set(1, 0, 0);
            for (const { a, b, c } of panel) if (ray.intersectTriangle(a, b, c, false, hit))
              clearance = Math.min(clearance, hit.x - p.x);
          }
        }
        assert.ok(clearance > 0 && Number.isFinite(clearance), label + ' separación del panel ' + clearance);
        for (const heel of heels) {
          assert.ok(heel.y >= floor && heel.y < floor + .03, label + ' altura del talón ' + (heel.y - floor));
          ray.origin.copy(heel);
          ray.direction.set(0, -1, 0);
          assert.ok(ground.some(({ a, b, c }) => ray.intersectTriangle(a, b, c, false, hit)), label + ' sin apoyo');
        }
      }
      character.leaveDriver(car.driver);
    }
    character.dispose();
  }
});

test('la postura, las muñecas y la frenada responden igual a 30, 60 y 120 Hz', async () => {
  const scene = new THREE.Scene(), player = new Player(scene, { axis: { x: 0, z: 0 } });
  player.setLook({ v: 2, real: { sexo: 'mujer', edad: 'joven', pelo: 'cola' } });
  await player.setModel('realista');
  const root = player.character.group.children[0];
  const car = new Car(scene, new THREE.Vector3(), 0, { kind: 'carro', model: 'hatchPopular', variant: 4 });
  const at = name => joint(root, name).getWorldPosition(new THREE.Vector3());
  for (const turn of [-.54, .54]) {
    let reference;
    for (const hz of [30, 60, 120]) {
      car.setPlayerDriver(true);
      car._steering = turn;
      car.updatePlayerDriver(player.character, 0, 8, null);
      for (let i = 0; i < hz / 2; i++) car.updatePlayerDriver(player.character, 1 / hz, 8, null);
      const before = at('Head'), pose = [before, at('LeftHand'), at('RightHand')];
      for (const name of ['Left', 'Right']) {
        const wrist = at(name + 'Hand');
        const angle = wrist.clone().sub(at(name + 'ForeArm')).angleTo(at(name + 'HandMiddle1').sub(wrist));
        assert.ok(angle < .82, `muñeca ${name}, ángulo ${angle} rad`);
      }
      for (let i = 1; i <= hz / 2; i++) car.updatePlayerDriver(player.character, 1 / hz, 8 - 10 * i / hz, null);
      const stop = at('Head');
      pose.push(stop);
      assert.ok(stop.x > before.x + .025, `frenada a ${hz} Hz`);
      if (reference) pose.forEach((point, i) => assert.ok(point.distanceTo(reference[i]) < .003, `${hz} Hz, articulación ${i}`));
      reference = pose;
      car.setPlayerDriver(false);
    }
  }
  car.dispose();
  player.dispose();
});

test('cruce de cabina en ambos sentidos bajo techo y tras el vidrio, incluso con talla extrema', async t => {
  const input = { axis: { x: 0, z: 0 }, consumePress: () => false, isDown: () => false };
  for (const [model, sexo, alto, ancho, light] of [
    ['citadino', 'hombre', 1.06, 1.1], ['citadino', 'mujer', .94, .94],
    ['furgon', 'hombre', 1.06, 1.1], ['citadino', 'mujer', 1.06, 1.1, true]
  ]) {
    const scene = new THREE.Scene(), player = new Player(scene, input);
    const car = new Car(scene, new THREE.Vector3(), 0, { model, kind: 'carro', variant: 3 });
    const system = new CarjackSystem({ player, cars: [car], world: { active: { getMovementGroundHeight: () => 0 } } },
      { tablero: false, fisica: false });
    t.after(() => { system.dispose(); car.dispose(); player.dispose(); });
    await player.setLook({ v: 2, estatura: alto, cabeza: 'sombrero', real: { sexo, edad: 'adulto', ropa: 'chaqueta', barba: 'descuidada',
      pelo: sexo === 'mujer' ? 'crespo' : 'desordenado', talla: { alto, ancho } } });
    if (!light) await player.setModel('realista');
    const home = player.character.group, root = home.children[0], scale = root.scale.clone();
    const shape = new CarBody(CAR_MODELS[model]), cabin = car.vehicle.bodyVisual, { wheel, interior } = car.driverCabin;
    const label = [model, sexo, alto, light ? 'ligero' : 'real'].join(' ');
    const layers = new Map(), meshes = [], point = new THREE.Vector3();
    root.traverseVisible(mesh => {
      if (!mesh.isMesh) return;
      if (mesh.material.transparent) layers.set(mesh, mesh.renderOrder);
      if (!light && !mesh.isSkinnedMesh) return;
      const legs = mesh.skeleton?.bones.map(b => /Leg$/.test(b.name));
      const { skinIndex, position } = mesh.geometry.attributes;
      const vertices = new Set(mesh.geometry.index?.array ?? Array.from({ length: position.count }, (_, i) => i));
      meshes.push({ mesh, vertices, isLeg: i => legs?.[skinIndex.getX(i)] });
    });
    assert.ok(meshes.length && (light || layers.size));
    const measure = () => {
      scene.updateMatrixWorld(true);
      const inverse = cabin.matrixWorld.clone().invert();
      let roof = Infinity, side = Infinity, rim = Infinity;
      for (const { mesh, vertices, isLeg } of meshes) {
        mesh.skeleton?.update();
        const local = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
        for (const i of vertices) {
          const { x, y, z } = mesh.getVertexPosition(i, point).applyMatrix4(local);
          if (y >= interior.belt - .04) {
            roof = Math.min(roof, shape.topY(x, z) - y);
            side = Math.min(side, shape.sideZ(x, y) - Math.abs(z));
          }
          if (!isLeg(i)) continue;
          const dx = x - wheel.x, dy = y - wheel.y, c = Math.cos(wheel.tilt), s = Math.sin(wheel.tilt);
          const radius = Math.hypot(dy * c - dx * s, z - wheel.z);
          rim = Math.min(rim, Math.hypot(dx * c + dy * s, radius - wheel.radius));
        }
      }
      assert.ok(roof > .035 && side > .025, label + ' techo ' + roof + ' vidrio ' + side);
      assert.ok(light || Number.isFinite(rim) && rim > .016, label + ' distancia de la pierna al aro ' + rim);
    };
    system._pointBlocked = (x, z) => z < -car.width / 2;
    player.position.copy(car.driverDoor(undefined, 1));
    player.root.position.copy(player.position);
    const move = () => { system.update(1 / 60, input); car.update(1 / 60, player.position); };
    const cross = abort => {
      let checked = false;
      for (let i = 0; i < 200 && system.transition; i++) {
        move();
        if (light && system.transition?.phase === 'grab' && system.transition.contact.weight > .999) {
          const hand = player.character.anclaGolpe('L').getWorldPosition(point);
          assert.ok(hand.distanceTo(car.driverDoorHandle(new THREE.Vector3(), 1)) < .02, 'al retirar el sombrero conserva el agarre');
        }
        const c = system.transition?.cruce;
        if (!(c > 0 && c < 1)) continue;
        for (const mesh of layers.keys()) assert.ok(mesh.renderOrder < 0, label + ' tintado de mechones y barba');
        if (!checked && Math.abs(c - .5) < .035) {
          measure();
          checked = true;
          if (abort) { system.reset(); break; }
        }
      }
      assert.ok(checked && !system.transition, label + ' cruce por el centro');
    };
    system.enter({ car });
    cross(false);
    assert.ok(system.driving);
    if (!light) measure();
    const sample = () => ['Head', 'LeftHand', 'RightHand', 'LeftLeg', 'RightLeg'].map(name =>
      joint(root, name).getWorldPosition(new THREE.Vector3()));
    const before = !light && sample();
    assert.ok(system.exit());
    if (!light) sample().forEach((p, i) => assert.ok(p.distanceTo(before[i]) < .012, label + ' salto de postura al soltar el volante ' + i));
    cross(model === 'furgon');
    assert.equal(root.parent, home);
    assert.ok(root.scale.equals(scale), label + ' restaura la escala original');
    for (const [mesh, order] of layers) assert.equal(mesh.renderOrder, order);
  }
});

test('la mirada del conductor real no arrastra manos ni cadera y al bajar recupera cara y huesos', async t => {
  const scene = new THREE.Scene(), player = new Player(scene, { axis: { x: 0, z: 0 } });
  const car = new Car(scene, new THREE.Vector3(), 0, { kind: 'carro', model: 'sedanDeportivo', variant: 3 });
  t.after(() => { car.dispose(); player.dispose(); });
  await player.setModel('realista');
  for (const sexo of ['hombre', 'mujer']) {
    await player.setLook({ v: 2, real: { sexo, edad: 'adulto', pelo: 'crespo' } });
    const root = player.character.group.children[0], initial = bonePose(root);
    const { position, _vid } = root.getObjectByProperty('isSkinnedMesh', true).geometry.attributes;
    const upper = _vid.array.indexOf(6785), lower = _vid.array.indexOf(6828);
    const opening = () => position.getY(upper) - position.getY(lower);
    const neutral = opening();
    const head = joint(root, 'Head'), joints = ['Hips', 'LeftHand', 'RightHand'].map(name => joint(root, name));
    const local = bone => car.vehicle.bodyVisual.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
    const step = hit => car.updatePlayerDriver(player.character, 1 / 60, 6, hit);
    car.setPlayerDriver(true);
    step();
    const rest = joints.map(local), front = head.quaternion.clone();
    for (let i = 0; i < 32; i++) {
      car.group.rotation.y += .012;
      step();
    }
    assert.ok(head.quaternion.angleTo(front) > .07);
    joints.forEach((bone, i) => assert.ok(local(bone).distanceTo(rest[i]) < .001, sexo + ' ' + bone.name));
    const hit = { t: .07, fuerza: 1, nx: -1, nz: 0 };
    step(hit);
    assert.ok(opening() < .05 * neutral, sexo + ' cierra ambos párpados');
    for (let i = 0; i < 20; i++) { hit.t += 1 / 60; step(hit); }
    assert.equal(opening(), neutral);
    step({ ...hit, t: .07 });
    assert.ok(opening() < .05 * neutral);
    car.setPlayerDriver(false);
    assert.equal(opening(), neutral, sexo + ' sale del carro sin retener la expresión de choque');
    assert.deepEqual(bonePose(root), initial);
  }
});

async function trafficPortraits(t) {
  const detail = new TrafficDriverDetail(), npcs = [];
  for (const [sexo, edad, ropa, pelo] of [
    ['hombre', 'joven', 'buzo', 'corto'], ['hombre', 'mayor', 'saco', 'rapado'],
    ['hombre', 'adulto', 'rota', 'crespo'], ['mujer', 'adulto', 'saco', 'melena']
  ]) {
    const real = { sexo, edad, ropa, pelo, barba: 'ninguna', calzado: 'tenis', cabeza: 'sin-sombrero' };
    const lodChar = await createRealisticCharacter({ real }, { lod: true });
    npcs.push({ lodChar, initial: bonePose(lodChar.group) });
  }
  t.after(() => { detail.dispose(); for (const { lodChar } of npcs) lodChar.dispose(); });
  const original = Math.random;
  let rolls = 0;
  Math.random = () => { rolls++; return original(); };
  try { await detail.preload(npcs); } finally { Math.random = original; }
  assert.equal(rolls, 0, 'reutiliza piezas cargadas sin gastar azar del barrio');
  assert.equal(detail.models.length, 4);
  return { detail, npcs };
}

test('los conductores cercanos se reparten según la cámara aun en pausa y conservan el color de su figura lejana', async t => {
  const { detail, npcs } = await trafficPortraits(t);
  const clothes = new Map();
  for (const model of detail.models) model.traverse(m => {
    if (m.material?.userData.streetSurface !== 'fabric') return;
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    m.material.onBeforeCompile(shader);
    clothes.set(m.material, shader.uniforms);
  });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1.8, .01, 300);
  const list = ['carro', 'carro', 'carro', 'taxi', 'carro', 'police'].map((kind, i) => ({
    car: new Car(scene, new THREE.Vector3(0, 0, (i - 2.5) * 1.5), 0, { kind, model: 'sedanPopular', traffic: true, variant: 4 }),
    speed: 5
  }));
  t.after(() => list.forEach(v => v.car.dispose()));
  camera.position.set(4, 1.5, 0);
  camera.lookAt(0, 1.2, 0);
  const taxi = list[3].car, base = taxi.driver.children[0];
  const selected = () => list.filter(v => v.car.driver.children.length > 1);
  for (const [quality, count] of [['baja', 2], ['media', 3], ['alta', 4]]) {
    detail.update(camera, list, quality, 0);
    assert.equal(selected().length, count, quality);
    assert.ok(!base.visible && taxi.driver.children.length === 2);
    for (const { car } of selected()) {
      assert.notEqual(car.kind, 'police');
      const [proxy, close] = car.driver.children;
      assert.ok(!proxy.visible && close.visible);
      let triangles = 0, shirt = 0, meshes = 0;
      close.traverseVisible(m => {
        if (!m.isMesh) return;
        triangles += m.geometry.index.count / 3;
        meshes++;
        assert.ok(!m.castShadow);
        if (m.material.userData.streetSurface !== 'fabric') return;
        const u = clothes.get(m.material);
        assert.equal(u.uStreetTint.value, 1);
        assert.equal('#' + u.uStreetTop.value.getHexString(), proxy.geometry.userData.trafficLook.shirt);
        assert.notEqual(u.uStreetTop.value.getHex(), u.uStreetBottom.value.getHex());
        shirt++;
      });
      assert.ok(shirt && triangles <= 6800 && meshes <= 5);
    }
  }
  const portrait = taxi.driver.children[1], pose = bonePose(portrait);
  detail.update(camera, list, 'alta', 0);
  assert.deepEqual(bonePose(portrait), pose);
  camera.lookAt(9, 1, 0);
  detail.update(camera, list, 'alta', 0);
  assert.ok(!selected().length && base.visible);
  camera.lookAt(0, 1, 0);
  detail.update(camera, [list[3]], 'alta', 0);
  assert.ok(taxi.driver.children[1] === portrait);
  taxi.setDriverInside(false);
  detail.update(camera, list, 'alta', 0);
  assert.ok(!taxi.driver.visible && taxi.driver.children.length === 1);
  detail.dispose();
  assert.ok(!selected().length);
  for (const { lodChar, initial } of npcs) assert.deepEqual(bonePose(lodChar.group), initial);
});

test('los conductores cercanos mantienen ambas sisas cubiertas al alzar los brazos al volante', async t => {
  const { detail, npcs } = await trafficPortraits(t);
  const { character } = detail.slots.find(slot => slot.character.look.real.ropa === 'rota');
  const { lodChar } = npcs.find(n => n.lodChar.look.real.ropa === 'rota');
  const body = c => c.group.getObjectByName('personajebody_lod').geometry.attributes.position;
  assert.notEqual(body(character).array.buffer, body(lodChar).array.buffer);
  const car = new Car(new THREE.Scene(), new THREE.Vector3(), 0, { kind: 'carro', model: 'sedanPopular', traffic: true });
  t.after(() => { character.leaveDriver(car.driver); car.dispose(); });
  character.drivePose(car.driver, car, 0, 0, null);
  car.group.updateMatrixWorld(true);
  const shirt = car.driver.children[1], camera = new THREE.PerspectiveCamera(32, 1.6, .035, 300);
  const local = (x, y, z) => car.driver.localToWorld(new THREE.Vector3(x, car.vehicle.driverHeight + y, z));
  camera.position.copy(local(1.12, .041, -.081));
  camera.lookAt(local(.015, -.327, -.022));
  camera.updateMatrixWorld();
  const ray = new THREE.Raycaster();
  // Rayos desde el panorámico a los bordes interiores de ambas mangas.
  for (const [x, y] of [[488, 566], [485, 577], [491, 553], [878, 572]]) {
    ray.setFromCamera(new THREE.Vector2(x / 720 - 1, 1 - y / 450), camera);
    const hit = ray.intersectObject(shirt, true)[0];
    assert.equal(hit?.object.material.userData.streetSurface, 'fabric');
  }
});

test('los conductores cercanos de melena dejan ambos ojos a la vista sin peinar a la peatona original', async t => {
  const { detail, npcs } = await trafficPortraits(t);
  const { character } = detail.slots.find(slot => slot.character.look.real.pelo === 'melena');
  const source = npcs.find(n => n.lodChar.look.real.pelo === 'melena').lodChar;
  const original = source.group.getObjectByName('personajebob02').geometry;
  const hair = character.group.getObjectByName('personajebob02').geometry;
  assert.notEqual(hair, original);
  assert.equal(hair.index.count, original.index.count);
  let freed = 0;
  hair.addEventListener('dispose', () => freed++);
  const car = new Car(new THREE.Scene(), new THREE.Vector3(), 0, { kind: 'carro', model: 'sedanPopular', traffic: true });
  t.after(() => car.dispose());
  character.drivePose(car.driver, car, 0, 0, null);
  car.group.updateMatrixWorld(true);
  const person = car.driver.children[1], eyes = person.getObjectByName('personajelow-poly');
  const front = car.driver.localToWorld(new THREE.Vector3(1.12, car.vehicle.driverHeight + .041, -.081));
  const p = new THREE.Vector3(), ray = new THREE.Raycaster();
  for (const sign of [-1, 1]) {
    const center = new THREE.Vector3();
    let count = 0;
    for (const i of new Set(eyes.geometry.index.array)) {
      if (eyes.geometry.attributes.position.getX(i) * sign < 0) continue;
      center.add(eyes.getVertexPosition(i, p).applyMatrix4(eyes.matrixWorld));
      count++;
    }
    ray.set(front, center.divideScalar(count).sub(front).normalize());
    assert.equal(ray.intersectObject(person, true)[0]?.object.material.userData.streetSurface, 'eyes');
  }
  character.leaveDriver(car.driver);
  detail.dispose();
  assert.equal(freed, 1);
});

test('los conductores cercanos que reaparecen conservan el rostro y ceden el volante al jugador', async t => {
  const { detail } = await trafficPortraits(t);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1.8, .01, 300);
  camera.position.set(3, 1.5, 0);
  camera.lookAt(0, 1.2, 0);
  const list = [-.1, 2.5, -2.5].map(z => ({
    car: new Car(scene, new THREE.Vector3(0, 0, z), 0, { kind: 'carro', model: 'citadino', traffic: true }),
    speed: 5
  }));
  t.after(() => list.forEach(v => v.car.dispose()));
  const [center, side, other] = list;
  side.car._civilDriver.geometry = center.car._civilDriver.geometry;
  const show = vehicles => detail.update(camera, vehicles, 'baja', 0);
  show([center]);
  const face = center.car.driver.children[1];
  assert.ok(face);
  show([side]);
  assert.ok(side.car.driver.children[1] === face);
  show([side, center, other]);
  assert.ok(center.car.driver.children[1] === face);
  assert.ok(side.car._civilDriver.visible && !other.car._civilDriver.visible);
  center.car.setPlayerDriver(true);
  show([center]);
  assert.ok(center.car._playerDriver.visible && !center.car.driver.visible);
  assert.equal(center.car.driver.children.length, 1);
  center.car.setPlayerDriver(false);
  show([center]);
  assert.ok(center.car.driver.children[1] === face);
  center.car.dispose();
  show([center, side]);
  assert.ok(side.car.driver.children[1] === face);
});

test('los conductores cercanos conservan la cadencia a 75 y 144 Hz y distinguen un roce de un choque', async t => {
  const { detail } = await trafficPortraits(t);
  const car = new Car(new THREE.Scene(), new THREE.Vector3(), 0, { kind: 'taxi', model: 'citadino', traffic: true });
  t.after(() => car.dispose());
  const camera = new THREE.PerspectiveCamera(60, 1.8, .01, 300), list = [{ car, speed: 4 }];
  camera.position.set(3, 1.5, 0);
  camera.lookAt(0, 1.2, 0);
  detail.update(camera, list, 'alta', 0);
  const { character } = detail.slots.find(slot => slot.car === car);
  const pose = t.mock.method(character, 'drivePose');
  for (const hz of [75, 144]) for (const [quality, expected] of [['alta', 60], ['media', 30], ['baja', 20]]) {
    pose.mock.resetCalls();
    for (let f = 0; f < hz; f++) detail.update(camera, list, quality, 1 / hz);
    assert.equal(pose.mock.callCount(), expected, quality + ' a ' + hz + ' Hz');
  }
  const strength = force => {
    car.recibirChoque({ u: car.length / 2, v: 0, a: -1, b: 0, ancho: car.width }, force);
    car.update(1 / 144);
    const count = pose.mock.callCount();
    detail.update(camera, list, 'baja', 1 / 144);
    assert.equal(pose.mock.callCount(), count + 1, 'el impacto se procesa en el primer cuadro');
    return pose.mock.calls.at(-1).arguments[4].fuerza;
  };
  assert.ok(strength(.12) < strength(1) * .05);
});

test('los conductores cercanos giran el volante con ambas manos en las diez cabinas y reaccionan al choque', async t => {
  const { detail } = await trafficPortraits(t);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1.8, .01, 300);
  const inverse = new THREE.Matrix4(), p = new THREE.Vector3(), grip = new THREE.Vector3();
  const drivers = detail.slots.map(({ character }) => {
    const root = character.group.children[0], rest = bonePose(root);
    const hands = ['Left', 'Right'].map(side => handSurfaces(character, side)
      .map(({ mesh, triangles }) => ({ mesh, ids: new Set(triangles.flat()) })));
    return { root, rest, hands };
  });
  for (const model of CAR_MODEL_IDS) {
    const kind = model === 'buseta' ? 'buseta' : 'carro';
    const car = new Car(scene, new THREE.Vector3(), 0, { kind, model, traffic: true, variant: 5 });
    const list = [{ car, speed: 7 }], cabin = car.vehicle.bodyVisual;
    const { wheel: w } = car.driverCabin;
    camera.position.set(w.x + 2.2, w.y + .3, w.z);
    camera.lookAt(w.x - .4, w.y + .2, w.z);
    const base = car.vehicle.trimMesh.geometry;
    const step = () => detail.update(camera, list, 'alta', 1 / 60);
    step();
    const i = detail.slots.findIndex(s => s.car === car);
    assert.ok(i >= 0, model);
    const { root, hands, rest } = drivers[i], head = joint(root, 'Head');
    const forward = head.quaternion.clone();
    car._steering = -.32;
    for (let f = 0; f < 16; f++) step();
    assert.ok(head.quaternion.angleTo(forward) > .06, model);
    assert.ok(car.vehicle.trimMesh.geometry !== base);
    car.group.updateMatrixWorld(true);
    inverse.copy(cabin.matrixWorld).invert();
    for (const sign of [1, -1]) {
      const turn = detail.slots[i].pose.steeringWheelTurn;
      const angle = sign * .28 - turn, rise = sign * w.radius * Math.sin(angle);
      grip.set(w.x - rise * Math.sin(w.tilt), w.y + rise * Math.cos(w.tilt), w.z - sign * w.radius * Math.cos(angle));
      let gap = Infinity;
      for (const { mesh, ids } of hands[sign === 1 ? 0 : 1]) for (const id of ids) {
        mesh.getVertexPosition(id, p).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
        gap = Math.min(gap, grip.distanceTo(p));
      }
      assert.ok(gap < .016, model + ' separación del aro ' + gap);
    }
    const before = head.getWorldPosition(p).x;
    car.recibirChoque({ u: car.length / 2, v: 0, a: -1, b: 0, ancho: car.width }, 1);
    car.update(.056);
    step();
    assert.ok(head.getWorldPosition(p).x > before + .045, model + ' inercia');
    detail.update(camera, [], 'alta', 0);
    assert.ok(car.driver.children.length === 1 && car.driver.children[0].visible);
    assert.deepEqual(bonePose(root), rest);
    car.dispose();
  }
});

// La coronilla puede ser piel, un rizo, el ala de un sombrero o un casco
// rígido. Medir la malla vestida después de aplicar todos los movimientos.
function dressedBounds(group, inspect) {
  const p = new THREE.Vector3(), bounds = new THREE.Box3();
  group.updateMatrixWorld(true);
  group.traverseVisible(mesh => {
    if (!mesh.isMesh) return;
    mesh.skeleton?.update();
    const { index, attributes } = mesh.geometry;
    const ids = index ? new Set(index.array) : Array.from({ length: attributes.position.count }, (_, i) => i);
    for (const id of ids) {
      bounds.expandByPoint(mesh.getVertexPosition(id, p).applyMatrix4(mesh.matrixWorld));
      inspect?.(p);
    }
  });
  return bounds;
}

test('al cruzar el dintel del cambuche caben el pelo, el casco y el sombrero sin encoger al personaje', async t => {
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async () => new THREE.Texture());
  const realista = await createRealisticCharacter({}, { andar: 'trote', acabadoCivil: true, costalJugador: true });
  const ligero = createCharacter();
  t.after(() => { realista.dispose(); ligero.dispose(); });
  for (const [character, look] of [
    [realista, { sexo: 'hombre', edad: 'adulto', ropa: 'chaqueta', pelo: 'crespo', calzado: 'tenis-rotos', talla: { alto: 1.06, ancho: .94 } }],
    [realista, { sexo: 'mujer', edad: 'mayor', ropa: 'blusa', cabeza: 'boina', calzado: 'tenis', talla: { alto: .94, ancho: 1.1 } }],
    [realista, { sexo: 'hombre', edad: 'joven', ropa: 'buzo', calzado: 'botas', accesorios: [{ id: 'casco' }], talla: { alto: 1.06, ancho: 1.1 } }],
    [ligero, { cabeza: 'nada', pelo: 'crespo', estatura: 1.08 }],
    [ligero, { cabeza: 'sombrero', estatura: 1.08 }],
    [ligero, { cabeza: 'gorra-atras', estatura: .92 }]
  ]) {
    const light = character === ligero;
    await character.setLook(light ? { v: 2, ...look } : { real: look });
    if (light) character.group.scale.multiplyScalar(CHARACTER_SCALE);
    const scale = character.group.scale.clone(), root = new THREE.Group();
    root.position.set(8, .24, -2);
    root.rotation.set(0, .78, 0, 'YXZ');
    root.add(character.group);
    const head = light ? character.ragdollRig.head : joint(character.group, 'Head');
    const hips = light ? character.ragdollRig.hips : joint(character.group, 'Hips');
    const motion = { movement: { grounded: true }, load: 1 };
    const advance = options => {
      for (let frame = 0; frame < 30; frame++) character.update(1 / 60, { ...motion, ...options });
    };
    const height = () => hips.getWorldPosition(new THREE.Vector3()).y;
    advance({});
    const standing = height();
    for (const espacioLibre of [2.05, 1.62, 1.37, 1.2, 1.48]) for (const speed of [0, 1.1]) {
      root.rotation.z = speed ? -.064 : 0;
      root.rotation.x = speed ? .038 : 0;
      advance({ speed, espacioLibre });
      const { min, max } = dressedBounds(root);
      const name = JSON.stringify(look) + ' ' + espacioLibre + ' m';
      assert.ok(max.y - root.position.y <= espacioLibre, name + ' sobresale ' + (max.y - root.position.y - espacioLibre));
      if (espacioLibre <= 1.37) {
        assert.ok(min.y >= root.position.y - .002 && min.y < root.position.y + .03, name + ' suelo ' + (min.y - root.position.y));
        assert.ok(height() < standing - .09, name + ' flexiona ambas piernas');
        const forward = new THREE.Vector3().setFromMatrixColumn(head.matrixWorld, 2).normalize();
        assert.ok(forward.y > -.54 && forward.y < .15, name + ' mantiene la vista hacia delante');
      }
      assert.deepEqual(character.group.scale, scale);
      assert.deepEqual(root.position.toArray(), [8, .24, -2]);
    }
    root.rotation.set(0, .78, 0, 'YXZ');
    advance({ espacioLibre: Infinity });
    assert.ok(Math.abs(height() - standing) < .035, 'se incorpora por completo');
    root.remove(character.group);
  }
});

test('los pasos agachados conservan el apoyo de cada pie al girar a 30, 60 y 120 Hz', async t => {
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async () => new THREE.Texture());
  for (const light of [false, true]) {
    const character = light ? createCharacter() : await createRealisticCharacter({}, { andar: 'trote', acabadoCivil: true });
    t.after(() => character.dispose());
    if (light) character.group.scale.setScalar(CHARACTER_SCALE);
    const root = new THREE.Group(), scale = character.group.scale.z;
    root.add(character.group);
    const feet = ['LeftFoot', 'RightFoot'].map(name => light ? character.ragdollRig[name[0].toLowerCase() + name.slice(1)]
      : joint(character.group, name));
    for (const hz of [30, 60, 120]) {
      const advance = () => {
        root.rotation.y += .33 / hz;
        root.translateZ(1.24 / hz);
        character.update(1 / hz, { speed: 1.24 / scale, espacioLibre: 1.29, movement: { grounded: true } });
      };
      for (let i = 0; i < hz; i++) advance();
      const last = feet.map(foot => foot.getWorldPosition(new THREE.Vector3()));
      const planted = [0, 0], raised = [0, 0], p = new THREE.Vector3();
      for (let i = 0; i < 2 * hz; i++) {
        advance();
        for (const side of [0, 1]) {
          const old = last[side];
          feet[side].getWorldPosition(p);
          const distance = Math.hypot(p.x - old.x, p.z - old.z);
          assert.ok(distance * hz < 7, 'el pie cambia de apoyo sin saltar entre cuadros');
          if (distance < .0015) planted[side]++;
          if (p.y > (light ? .09 : .14)) raised[side]++;
          old.copy(p);
        }
      }
      assert.ok(planted.every(n => n > .68 * hz), hz + ' Hz, apoyos ' + planted);
      assert.ok(raised.every(n => n > .16 * hz), hz + ' Hz, pasos ' + raised);
    }
  }
});

test('el borde de cartón y el colchón del cambuche permiten apoyar los pies a distintas alturas con y sin techo', async t => {
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async () => new THREE.Texture());
  for (const light of [false, true]) {
    const character = light ? createCharacter() : await createRealisticCharacter({}, { andar: 'trote', acabadoCivil: true });
    t.after(() => character.dispose());
    if (light) character.group.scale.setScalar(CHARACTER_SCALE);
    const root = new THREE.Group();
    root.add(character.group);
    root.rotation.y = Math.PI / 2;
    for (const gap of [.08, .26, .35]) for (const espacioLibre of [1.25, Infinity]) {
      root.position.set(11, .2 + gap / 2, -3);
      const apoyoCambuche = (x, z) => z < -3 ? .2 + gap : .2;
      for (let i = 0; i < 40; i++) character.update(1 / 60, { espacioLibre, movement: { grounded: true, apoyoCambuche } });
      const lows = [Infinity, Infinity];
      const bounds = dressedBounds(root, ({ x, y, z }) => {
        const side = z < -3 ? 0 : 1;
        lows[side] = Math.min(lows[side], y - apoyoCambuche(x, z));
      });
      assert.ok(lows.every(h => h >= -.002 && h < .017), 'separación de las suelas ' + lows);
      assert.ok(bounds.max.y <= root.position.y + espacioLibre);
      assert.equal(root.position.y, .2 + gap / 2);
    }
  }
});

test('los pasos agachados suben y bajan la cobija sin saltos en los tobillos ni inversión de rodillas', async t => {
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async () => new THREE.Texture());
  for (const light of [false, true]) {
    const character = light ? createCharacter({ v: 2, estatura: 1.08, cabeza: 'sombrero' })
      : await createRealisticCharacter({}, { andar: 'trote', acabadoCivil: true });
    t.after(() => character.dispose());
    if (light) character.group.scale.multiplyScalar(CHARACTER_SCALE);
    const root = new THREE.Group(), p = new THREE.Vector3();
    root.add(character.group);
    const joints = ['LeftFoot', 'RightFoot', 'LeftLeg', 'RightLeg'].map(name => light
      ? character.ragdollRig[name[0].toLowerCase() + name.slice(1)] : joint(character.group, name));
    for (const dir of [1, -1]) {
      const apoyoCambuche = (x, z) => .35 * THREE.MathUtils.smoothstep(z * dir, -.02, .02);
      const last = joints.map(() => new THREE.Vector3());
      for (let i = -60; i <= 60; i++) {
        root.position.z = i * 1.24 / 60;
        root.position.y = .35 * THREE.MathUtils.smoothstep(root.position.z * dir, -.16, .16);
        const espacioLibre = Math.max(1.2, 1.51 - root.position.y);
        character.update(1 / 60, { speed: 1.24 / character.group.scale.z, espacioLibre, movement: { grounded: true, apoyoCambuche } });
        joints.forEach((joint, index) => {
          joint.getWorldPosition(p);
          if (i > -36) {
            const distance = p.distanceTo(last[index]);
            assert.ok(distance < (index < 2 ? .125 : .2), 'salto a 60 Hz de ' + distance + ' m en ' + index);
          }
          last[index].copy(p);
        });
        if (!(i % 20)) assert.ok(dressedBounds(root).max.y <= root.position.y + espacioLibre);
      }
    }
  }
});
