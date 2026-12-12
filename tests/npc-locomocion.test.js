import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createRealisticCharacter } from '../src/character/RealisticCharacter.js';
import { Npc } from '../src/entities/Npc.js';
import { StreetMinds, seededRandom } from '../src/entities/npc/mind.js';
import { StreetMotion } from '../src/entities/npc/streetMotion.js';
import { PedestrianNavigation } from '../src/world/bogota/PedestrianNavigation.js';
import { churchStepHeight, CHURCH } from '../src/world/bogota/EastZones.js';
import { terminalGroundHeight } from '../src/world/bogota/TransitTerminal.js';

// Mallas, huesos y clips del juego. Solo se sustituyen la carga por HTTP y las texturas.
globalThis.ProgressEvent ??= class { constructor(type, values) { Object.assign(this, { type }, values); } };
const models = fileURLToPath(new URL('../public/models/', import.meta.url));
const originalFetch = globalThis.fetch;

async function parseAsset(url) {
  const file = path.join(models, url.replace(/^\/models\//, ''));
  const parser = new GLTFLoader();
  parser.register(() => ({ name: 'CHECK_TEXTURE', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  if (file.endsWith('.glb')) {
    const bytes = readFileSync(file);
    return parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  }
  const json = JSON.parse(readFileSync(file));
  json.extensionsUsed = (json.extensionsUsed ?? []).filter(name => name !== 'EXT_texture_webp');
  json.extensionsRequired = (json.extensionsRequired ?? []).filter(name => name !== 'EXT_texture_webp');
  for (const texture of json.textures ?? []) { texture.source = texture.extensions?.EXT_texture_webp?.source ?? texture.source; delete texture.extensions; }
  for (const buffer of json.buffers) buffer.uri = 'data:application/octet-stream;base64,' + readFileSync(path.join(path.dirname(file), buffer.uri)).toString('base64');
  return parser.parseAsync(JSON.stringify(json), '');
}

test.before(() => {
  mock.method(globalThis, 'fetch', (url, ...rest) => url === '/models/personaje/catalogo.json'
    ? Promise.resolve(new Response(readFileSync(path.join(models, 'personaje/catalogo.json'))))
    : originalFetch(url, ...rest));
  mock.method(GLTFLoader.prototype, 'loadAsync', parseAsset);
  mock.method(THREE.TextureLoader.prototype, 'loadAsync', async () => new THREE.Texture());
});
test.after(() => mock.restoreAll());

const LOOK = { real: { sexo: 'hombre', edad: 'adulto', pelo: 'corto', barba: 'ninguna', ropa: 'buzo', calzado: 'tenis', cabeza: 'sin-sombrero' } };

const point = (model, name) => model.group.getObjectByName('mixamorig' + name).getWorldPosition(new THREE.Vector3());

function walker() {
  return { root: { rotation: { y: 0 } }, andar: 'firme', mind: {
    system: { time: 0 }, crossing: { state: 2, hurry: false }, aware: {}, carAlert: 0
  } };
}

function measureStep(model, hurry, andar, speed) {
  const n = walker(), sample = new StreetMotion(), dt = 1 / 60;
  n.andar = andar;
  n.mind.crossing.hurry = hurry;
  const toes = [];
  let kneeBend = 0, cycles = 0, lastPhase = 0;
  for (let i = 0; i < 180; i++) {
    sample.add(0, speed * dt, 0, dt);
    sample.update(n, null, 0, 0);
    model.update(dt, { speed, pedestrianMotion: sample });
    sample.clear();
    const phase = model.motionState().phase;
    if (i >= 60) cycles += (phase - lastPhase + 1) % 1;
    lastPhase = phase;
    if (i < 60) continue;
    const hip = point(model, 'LeftUpLeg'), knee = point(model, 'LeftLeg'), foot = point(model, 'LeftFoot');
    kneeBend = Math.max(kneeBend, Math.PI - hip.sub(knee).angleTo(foot.sub(knee)));
    toes.push(point(model, 'LeftToeBase'));
  }
  const floor = Math.min(...toes.map(p => p.y)), onGround = [];
  for (let i = 1; i < toes.length; i++) {
    const a = toes[i - 1], b = toes[i];
    if (Math.max(a.y, b.y) < floor + .035 && a.z > b.z) onGround.push((a.z - b.z) / dt);
  }
  onGround.sort((a, b) => a - b);
  assert.ok(onGround.length > 22, 'hubo apoyo suficiente para medir la zancada');
  return { kneeBend, cadence: 2 * cycles / (toes.length * dt), lift: Math.max(...toes.map(p => p.y)) - floor,
    median: onGround[onGround.length >> 1], share: model.motionState().runShare };
}

test('a igual velocidad el trote del cruce flexiona más la rodilla y levanta el pie sin deslizar el apoyo en ninguna malla', async t => {
  for (const lod of [true, false]) for (const [andar, speed] of [['firme', 2.1], ['normal', 1.7]]) {
    const body = await createRealisticCharacter(LOOK, { andar, lod });
    t.after(() => body.dispose());
    const walk = measureStep(body, false, andar, speed), jog = measureStep(body, true, andar, speed);
    assert.ok(jog.share > walk.share + .13 && jog.share < .65);
    assert.ok(jog.kneeBend > walk.kneeBend + .11);
    assert.ok(jog.lift > walk.lift + .04);
    assert.ok(jog.cadence > walk.cadence * 1.14 && jog.cadence < 3, `pasos por segundo ${jog.cadence}`);
    assert.ok(Math.abs(jog.median - speed) < .12, `velocidad mediana del pie apoyado ${jog.median}`);
  }
});

test('con bastón en la cebra sigue usando su marcha y planta la contera al mirar hacia el tráfico', async t => {
  for (const lod of [true, false]) {
    const look = { real: { ...LOOK.real, edad: 'mayor', accesorios: [{ id: 'baston-calle', color: '#5f452e' }] } };
    const body = await createRealisticCharacter(look, { andar: 'lento', lod });
    t.after(() => body.dispose());
    const cane = body.group.getObjectByName('prop-baston-calle');
    const n = walker(), sample = new StreetMotion(), speed = 1.1, dt = 1 / 60;
    n.andar = 'lento'; n.style = { carry: 'derecha', stoop: .22 };
    n.mind.crossing.hurry = true;
    let stanceFrames = 0, lift = 0;
    for (let i = 0; i < 240; i++) {
      const look = Math.sin(i * dt * 4);
      sample.add(0, speed * dt, 0, dt);
      sample.update(n, null, look, 0);
      body.group.position.z += dt * speed;
      body.update(dt, { speed, style: n.style, look, pedestrianMotion: sample, caneGround: () => 0, caneYaw: 0 });
      assert.equal(sample.shorten, 0);
      sample.clear();
      if (i < 60) continue;
      const tip = cane.localToWorld(new THREE.Vector3(0, -.8, 0));
      assert.ok(tip.y >= 0, 'el bastón no atraviesa el andén');
      if (tip.y < .018) stanceFrames++;
      lift = Math.max(lift, tip.y);
    }
    assert.ok(stanceFrames > 70 && lift > .06);
    assert.equal(body.motionState().cane.runWeight, 0);
  }
});

test('la bolsa y el maletín cuelgan de la mano durante la huida aunque cambie la malla', async t => {
  for (const id of ['bolsa', 'maletin']) {
    const look = { real: { ...LOOK.real, accesorios: [{ id, color: '#5f452e' }] } };
    const npc = new Npc(new THREE.Scene(), new THREE.Vector3(), {
      arquetipo: 'oficinista', personRandom: seededRandom(42), andar: 'normal', style: { carry: 'izquierda' },
      facing: 0, speed: 1.15, createModel: (_look, opts) => createRealisticCharacter(look, opts)
    });
    const sys = new StreetMinds({ npcs: [npc] }), dt = 1 / 60;
    t.after(() => { npc.dispose(); sys.dispose(); });
    await npc.preload();
    npc._fleeFrom(new THREE.Vector3(0, 0, -4));
    for (const distance of [5, 12]) {
      const player = new THREE.Vector3(distance, 0, 0);
      for (let frame = 0; frame < 150; frame++) {
        sys.beginFrame(dt, player);
        npc.update(dt, { player });
        if (frame < 60) continue;
        assert.equal(npc.character === npc.lodChar, distance === 12);
        assert.ok(npc.moving && npc.fleeTimer > 0);
        const prop = npc.character.group.getObjectByName('prop-' + id);
        const hand = point(npc.character, 'LeftHand');
        const bottom = prop.localToWorld(new THREE.Vector3(0, -.3, 0));
        assert.ok(hand.y - bottom.y > .24, `${id} volcado en el cuadro ${frame}`);
      }
    }
  }
});

function shoulders(body) {
  const delta = point(body, 'LeftArm').sub(point(body, 'RightArm'));
  return Math.atan2(-delta.z, delta.x);
}

// Compara los vértices ya vestidos y animados, incluidos los dedos. La muñeca sola
// puede quedar afuera aunque el meñique atraviese la pretina.
function handRoom(body) {
  const pants = body.group.getObjectByName('personajecortu_cargo_pants');
  const skin = body.group.getObjectByName('personajebody') ?? body.group.getObjectByName('personajebody_lod');
  const vertex = new THREE.Vector3();
  const pantIds = [...new Set(pants.geometry.index.array)];
  const handIds = [...new Set(skin.geometry.index.array)].filter(i => {
    const a = skin.geometry.attributes;
    for (let j = 0; j < 4; j++) {
      const name = skin.skeleton.bones[a.skinIndex.getComponent(i, j)].name;
      if (a.skinWeight.getComponent(i, j) > .2 && /Hand/.test(name)) return true;
    }
    return false;
  });
  assert.ok(handIds.length > 10 && pantIds.length > 10);
  return () => {
    body.group.updateMatrixWorld(true);
    const belt = new THREE.Box3();
    const hip = point(body, 'Hips');
    for (const i of pantIds) {
      pants.getVertexPosition(i, vertex).applyMatrix4(pants.matrixWorld);
      if (vertex.y > hip.y - .3) belt.expandByPoint(vertex);
    }
    assert.ok(!belt.isEmpty());
    let room = Infinity;
    for (const i of handIds) {
      const { x } = skin.getVertexPosition(i, vertex).applyMatrix4(skin.matrixWorld);
      room = Math.min(room, Math.max(belt.min.x - x, x - belt.max.x));
    }
    return room;
  };
}

test('al descansar con saco y bolsa ambas manos libran la pretina sin volcar las asas', async t => {
  for (const lod of [true, false]) for (const edad of ['adulto', 'mayor']) {
    const real = { ...LOOK.real, sexo: 'mujer', edad, ropa: 'saco', calzado: 'zapatos',
      talla: { alto: .979, ancho: 1.033 }, accesorios: [{ id: 'bolsa', color: '#2e3036' }] };
    const body = await createRealisticCharacter({ real }, { andar: 'normal', lod });
    t.after(() => body.dispose());
    const room = handRoom(body), bag = body.group.getObjectByName('prop-bolsa');
    const style = { carry: 'izquierda', swing: .87, sway: .21 };
    for (let frame = 0; frame < 120; frame++) {
      body.update(.045, { speed: 0, style });
      if (frame < 7 || frame % 3 !== 1) continue;
      assert.ok(room() > .003, `mano dentro del pantalón, ${edad} lod ${lod} en ${frame}`);
      const bottom = bag.localToWorld(new THREE.Vector3(0, -.3, 0));
      assert.ok(point(body, 'LeftHand').y - bottom.y > .24);
    }
  }
});

test('el pecho acompaña la esquiva y vuelve a cero sin torcer los pies, incluso al cambiar de malla', async t => {
  const n = walker(), sample = new StreetMotion(), dt = 1 / 60;
  n.mind.stepping = true;
  n.mind.crossing.state = 0;
  const bodies = await Promise.all([true, false].map(lod => createRealisticCharacter(LOOK, { andar: 'firme', lod })));
  t.after(() => bodies.forEach(body => body.dispose()));
  for (let frame = 0; frame < 30; frame++) {
    sample.add(.5 * dt, 1.25 * dt, 0, dt);
    sample.update(n, null, 0, 0);
    sample.clear();
  }
  const [far, near] = bodies;
  for (const body of bodies) {
    if (body === near) near.applyMotion(far.motionState());
    body.update(0, { speed: 0 });
    const before = shoulders(body), foot = point(body, 'LeftFoot'), pose = body.motionState();
    body.update(0, { speed: 0, pedestrianMotion: sample });
    assert.ok(shoulders(body) - before > .11, 'el hombro del lado del paso se adelanta');
    assert.ok(foot.distanceTo(point(body, 'LeftFoot')) < .0001);
    assert.equal(body.motionState().phase, pose.phase);
    body.update(0, { speed: 0 });
    assert.ok(Math.abs(shoulders(body) - before) < .001, 'al retirar la pose vuelve al clip original');
  }
});

test('al cambiar de malla durante el trote conserva el apoyo, la fase y el regreso a la marcha', async t => {
  const look = { real: { ...LOOK.real, sexo: 'mujer', edad: 'joven', talla: { alto: .96, ancho: 1.04 } } };
  const full = await createRealisticCharacter(look, { andar: 'firme', lod: false });
  const light = await createRealisticCharacter(look, { andar: 'firme', lod: true });
  t.after(() => { full.dispose(); light.dispose(); });
  const n = walker(), sample = new StreetMotion(), dt = 1 / 60;
  for (let i = 0; i < 220; i++) {
    n.mind.crossing.hurry = i < 150;
    const speed = n.mind.crossing.hurry ? 2.1 : 1.4, look = Math.sin(i * .09);
    sample.add(0, speed * dt, 0, dt);
    sample.update(n, null, look, 0);
    if (i % 20 === 0) light.applyMotion(full.motionState());
    const pose = { speed, look, pedestrianMotion: sample };
    full.update(dt, pose); light.update(dt, pose);
    const a = full.motionState(), b = light.motionState();
    assert.equal(a.phase, b.phase);
    assert.equal(a.runShare, b.runShare);
    for (const bone of ['LeftToeBase', 'RightLeg']) {
      assert.ok(point(full, bone).distanceTo(point(light, bone)) < .006, `${bone} en el cuadro ${i}`);
    }
    if (i === 140) assert.ok(sample.shorten > .21);
    sample.clear();
  }
  assert.ok(sample.shorten < .001 && full.motionState().runShare < .1);
});

test('el trote se reserva para la urgencia real y conserva el paso del bastón, la carga y el abrigo', () => {
  function request({ speed = 2.1, carry, stance, slow, fixed, hurry = true, escape = false, rain = false }) {
    const n = walker(), sample = new StreetMotion();
    n.style = { carry };
    if (slow) n.andar = 'lento';
    if (fixed) n.fijo = { out: false };
    if (rain) { n._raining = true; n.person = { paraguas: stance === 'paraguas' ? 0 : null, correr: 1.2 }; }
    n.mind.crossing.hurry = hurry;
    n.mind.escapeSpeed = escape ? speed : 0;
    sample.add(0, speed * .1, 0, .1);
    sample.update(n, stance, .8, .5);
    return sample;
  }
  assert.equal(request({ hurry: false }).jog, 0);
  assert.equal(request({ speed: 1.1 }).jog, 0);
  assert.equal(request({ slow: true, carry: 'derecha' }).jog, 0);
  assert.equal(request({ rain: true, hurry: false, stance: 'paraguas' }).jog, 0);
  assert.ok(request({ rain: true, hurry: false, speed: 1.7, stance: 'cubrirse' }).jog > 0);
  assert.ok(request({ escape: true }).jog > request({}).jog);
  const plain = request({});
  for (const options of [{ carry: 'izquierda' }, { stance: 'paraguas' }, { stance: 'cubrirse' }]) {
    const loaded = request(options);
    assert.ok(loaded.jog < plain.jog && loaded.yaw < plain.yaw);
  }
  for (const options of [{ fixed: true }, { stance: 'banca' }, { stance: 'dormido' }]) {
    const rest = request(options);
    assert.ok(!rest.pose && !rest.jog);
  }
});

function sideways(body, hz, phase = .22) {
  const dt = 1 / hz, n = walker(), sample = new StreetMotion();
  n.mind.crossing.state = 0;
  n.position = body.group.position.set(0, 0, 0);
  n._playerDist = 5;
  body.applyMotion({ ...body.motionState(), phase });
  return {
    n, sample,
    step(u, v, evasive = true) {
      const angle = n.root.rotation.y, sin = Math.sin(angle), cos = Math.cos(angle);
      const dx = (u * cos + v * sin) * dt, dz = (v * cos - u * sin) * dt;
      n.position.x += dx; n.position.z += dz;
      n.position.y = n.groundHeight?.(n.position.x, n.position.z) ?? 0;
      n.mind.stepping = evasive && Math.abs(u) > 0;
      n.mind.system.time += dt;
      sample.add(dx, dz, 0, dt);
      sample.update(n, n.stance, 0, 0);
      body.update(dt, { speed: Math.hypot(u, v) / body.group.scale.z, style: n.style, stance: n.stance, pedestrianMotion: sample,
        movement: sample.reverse ? { guardBacking: true } : undefined });
      sample.clear();
    }
  };
}

// El cuerpo recorre exactamente el mismo trayecto en los dos casos. Se mide el
// desplazamiento absoluto de cada puntera en el mundo mientras está junto al suelo.
async function drag(lod, hz, u, v, evasive) {
  const body = await createRealisticCharacter(LOOK, { andar: 'firme', lod });
  const run = sideways(body, hz);
  run.n.groundHeight = () => 0;
  const toes = [[], []];
  let separation = 0;
  for (let frame = 0; frame < Math.round(3.6 * hz); frame++) {
    run.step(u, v, evasive);
    if (frame < hz) continue;
    const l = point(body, 'LeftToeBase'), r = point(body, 'RightToeBase');
    toes[0].push(l); toes[1].push(r);
    if (evasive) assert.ok(l.x > r.x + .055, 'no cruza los pies');
    separation = Math.max(separation, l.x - r.x);
  }
  body.dispose();
  let sx = 0, sz = 0, samples = 0;
  for (const foot of toes) {
    const floor = Math.min(...foot.map(p => p.y));
    assert.ok(Math.max(...foot.map(p => p.y)) - floor > .055, 'eleva ambos pies');
    for (let i = 1; i < foot.length; i++) {
      const a = foot[i - 1], b = foot[i];
      if (Math.max(a.y, b.y) > floor + .023) continue;
      sx += Math.abs(a.x - b.x); sz += Math.abs(a.z - b.z);
      samples++;
    }
  }
  assert.ok(samples > 1.4 * hz, 'hay suficientes apoyos en el intervalo medido');
  return { x: sx * hz / samples, z: sz * hz / samples, separation };
}

test('la esquiva reduce el arrastre lateral y frontal en ambas mallas a 20, 60 y 120 Hz', async () => {
  for (const lod of [false, true]) for (const hz of [20, 60, 120]) {
    for (const [x, z] of [[1.3, 0], [-.5, 1.3]]) {
      const straight = await drag(lod, hz, x, z, false);
      const step = await drag(lod, hz, x, z, true);
      const context = JSON.stringify({ lod, hz, x, z, straight, step });
      assert.ok(step.x < straight.x * .15 && step.z < straight.z * .5, context);
      assert.ok(step.x < .13 && step.z < .105, context);
      if (!z) assert.ok(step.separation > .55 && step.separation < .87, context);
    }
    const retreat = await drag(lod, hz, .75, -.65, true);
    assert.ok(retreat.x < .075 && retreat.z < .075, 'mantiene el apoyo también al esquivar hacia atrás');
  }
});

async function approachingPair(t, width = Infinity, offset = 0) {
  const navigation = new PedestrianNavigation(Array.from({ length: 9 }, () => Array(40).fill('sidewalk')), 2);
  const npcs = [];
  for (const dir of [1, -1]) {
    const x = 16 - dir * 4, z = 8 - dir * offset;
    const npc = new Npc(new THREE.Scene(), new THREE.Vector3(x, 0, z), {
      navigation, arquetipo: 'oficinista', personRandom: seededRandom(42), andar: 'firme',
      facing: dir * Math.PI / 2, groundHeight: () => 0,
      isWalkable: (x, z) => Math.abs(z - 8) < width / 2 && navigation.isWalkableAt(x, z),
      createModel: (_look, opts) => createRealisticCharacter(LOOK, opts)
    });
    t.after(() => npc.dispose());
    await npc.preload();
    npc.person.pausa = 0;
    npc.walkSpeed = 1.3;
    npc.style = npc.stance = null;
    npc.route = Array.from({ length: 5 }, (_, j) => new THREE.Vector3(x + dir * (j + 1) * 2, 0, z));
    npc.routeIndex = npc.wait = 0;
    npc.target = npc.route[0];
    npc.character.applyMotion({ ...npc.character.motionState(), phase: .22 });
    npcs.push(npc);
  }
  const minds = new StreetMinds({ npcs });
  t.after(() => minds.dispose());
  return { npcs, minds };
}

test('al cruzarse de frente conserva el apoyo al cambiar de malla y al regresar a la ruta', async t => {
  // El primero atraviesa el umbral de detalle de 7 m mientras abre el paso.
  const player = new THREE.Vector3(20.2, 0, 12);
  for (const hz of [20, 60, 120]) {
    const dt = 1 / hz, { npcs, minds } = await approachingPair(t);
    const first = npcs[0];
    let feet, previous = first.character, z = first.position.z;
    let sx = 0, sz = 0, peak = 0, count = 0, apart = 0, change = false;
    for (let i = 0; i < 6 * hz; i++) {
      minds.beginFrame(dt, player);
      for (const n of npcs) n.update(dt, { player });
      const body = first.character, toes = [point(body, 'LeftToeBase'), point(body, 'RightToeBase')];
      if (previous !== body) change = first._pedestrianMotion.side > .85;
      // Los caminantes van a lo largo de X y se apartan en Z.
      const lateral = Math.abs(first.position.z - z);
      apart += lateral;
      if (feet && i > .08 * hz) for (let j = 0; j < 2; j++) {
        const a = feet[j], b = toes[j];
        peak = Math.max(peak, a.distanceTo(b) * hz);
        if (lateral * hz <= .15 || Math.max(a.y, b.y) > .081) continue;
        sx += Math.abs(a.x - b.x); sz += Math.abs(a.z - b.z);
        count++;
      }
      feet = toes;
      previous = body;
      z = first.position.z;
    }
    assert.ok(change && count > 1.8 * hz && apart > .7);
    assert.ok(first.position.x > 19 && Math.abs(z - 8) < .015 && !first._pedestrianMotion.side);
    assert.ok(peak < 6 && sx * hz / count < .17 && sz * hz / count < .18, JSON.stringify({ hz, peak, sx, sz, count }));
  }
});

// Proyecta todos los vértices sobre la línea que une las copas vista desde arriba.
// Un hueco positivo entre las dos proyecciones asegura que ni los bordes se tocan.
function canopyGap(a, b) {
  const center = u => u.localToWorld(new THREE.Vector3(.104, .49, -.03));
  const axis = center(b).sub(center(a)).setY(0).normalize(), point = new THREE.Vector3();
  const edge = (u, dir) => {
    const vertices = u.geometry.attributes.position;
    let min = Infinity;
    for (let i = 0; i < vertices.count; i++) {
      point.fromBufferAttribute(vertices, i).applyMatrix4(u.matrixWorld);
      min = Math.min(min, dir * point.dot(axis));
    }
    return min;
  };
  return edge(a, -1) + edge(b, 1);
}

test('en un paso de un metro separan los paraguas, mantienen el agarre y vuelven a su ruta por ambos lados', async t => {
  for (const hz of [20, 60, 120]) for (const lod of [false, true]) for (const offset of [0, .23]) {
    const { npcs, minds } = await approachingPair(t, 1, offset), [a, b] = npcs;
    const dt = 1 / hz, player = new THREE.Vector3(16, 0, lod ? 20 : 12);
    for (const npc of npcs) npc.person.paraguas = 0;
    let gap = Infinity, samples = 0, paused = 0;
    for (let i = 0; i < 6.5 * hz; i++) {
      minds.beginFrame(dt, player);
      for (const n of npcs) {
        n.update(dt, { player, isRaining: true, rain: .75 });
        assert.ok(Math.abs(n.position.z - 8) < .5 && n.umbrellaOpen && n.umbrella?.visible);
      }
      const apart = Math.abs(a.position.x - b.position.x);
      if (!a.moving || !b.moving) paused++;
      if (apart > 2) continue;
      gap = Math.min(gap, canopyGap(a.umbrella, b.umbrella));
      for (const n of npcs) {
        assert.equal(n.character === n.lodChar, lod);
        const grip = n.umbrella.localToWorld(new THREE.Vector3(.06, -.006, .055));
        const top = n.umbrella.localToWorld(new THREE.Vector3(.123, .7, -.065));
        const face = point(n.character, 'Head').add(new THREE.Vector3(0, .09, 0));
        const shaft = new THREE.Line3(grip, top);
        assert.ok(grip.distanceTo(point(n.character, 'RightHand')) < .10);
        assert.ok(face.distanceTo(shaft.closestPointToPoint(face, true, new THREE.Vector3())) > .17);
        if (apart < .55) assert.ok(n._pedestrianMotion.umbrellaTilt * (offset ? -1 : 1) > .64);
      }
      samples++;
    }
    assert.ok(samples > 1.2 * hz && gap > .065, JSON.stringify({ hz, lod, offset, samples, gap }));
    assert.ok(paused <= 1, 'no se quedan esperando a que pase el otro');
    assert.ok(a.position.x > 19 && b.position.x < 13 && npcs.every(n => !n._pedestrianMotion.umbrellaTilt));
  }
});

test('al caminar con paraguas en la derecha y bolsa en la izquierda deja sitio al muslo', async t => {
  for (const lod of [false, true]) {
    const real = { ...LOOK.real, sexo: 'mujer', ropa: 'saco', calzado: 'zapatos', talla: { alto: .98, ancho: 1.03 },
      accesorios: [{ id: 'bolsa', color: '#2e3036' }] };
    const body = await createRealisticCharacter({ real }, { andar: 'normal', lod });
    t.after(() => body.dispose());
    const bag = body.group.getObjectByName('prop-bolsa');
    for (const lateral of [0, .5, -.5]) {
      const { n, step } = sideways(body, 60);
      n.andar = 'normal';
      n.stance = 'paraguas';
      n.style = { carry: 'izquierda', swing: .87, sway: .21 };
      for (let i = 0; i < 30; i++) step(0, 0);
      for (let i = 0; i < 120; i++) {
        step(lateral, 1.3);
        const thigh = new THREE.Line3(point(body, 'LeftUpLeg'), point(body, 'LeftLeg'));
        const center = bag.localToWorld(new THREE.Vector3(0, -.22, 0));
        const gap = center.distanceTo(thigh.closestPointToPoint(center, true, new THREE.Vector3()));
        assert.ok(gap > .155 && point(body, 'LeftHand').y - center.y > .18, JSON.stringify({ lod, lateral, gap }));
      }
    }
  }
});

test('anticipa con el pie del lado libre y al detenerse recoge la pierna sin chasquidos ni golpear la bolsa', async t => {
  for (const lod of [false, true]) {
    const real = { ...LOOK.real, sexo: 'mujer', ropa: 'saco', calzado: 'zapatos', talla: { alto: .98, ancho: 1.03 },
      accesorios: [{ id: 'bolsa', color: '#2e3036' }] };
    const body = await createRealisticCharacter({ real }, { andar: 'normal', lod });
    const bag = body.group.getObjectByName('prop-bolsa');
    t.after(() => body.dispose());
    for (const hz of [20, 60, 120]) for (const dir of [-1, 1]) {
      const { n, step, sample } = sideways(body, hz);
      n.andar = 'normal';
      n.style = { carry: 'izquierda', swing: .87, sway: .21 };
      for (let i = 0; i < hz; i++) step(0, 0);
      Object.assign(n.mind, { asideX: dir, asideZ: 0, asideRate: 1.3, asideLeft: .92 });
      step(0, 0);
      assert.equal(sample.lead, dir);
      assert.equal(body.motionState().phase, dir > 0 ? .5 : 0);
      let previous = null, peak = 0, minBag = Infinity;
      let spread = 0, shifted = 0, elbow = 0, supports = 0;
      for (let i = 0; i < 1.6 * hz; i++) {
        const u = n.mind.asideLeft > 0 ? 1.3 * dir : 0;
        n.mind.asideLeft = Math.max(0, n.mind.asideLeft - 1 / hz);
        step(u, 0);
        const toes = [point(body, 'LeftToeBase'), point(body, 'RightToeBase')];
        if (previous) for (let j = 0; j < 2; j++) peak = Math.max(peak, toes[j].distanceTo(previous[j]) * hz);
        previous = toes;
        const diff = toes[0].y - toes[1].y;
        if (i === Math.round(.11 * hz)) assert.ok(dir * diff > .04, 'primero descarga el pie que abre el paso');
        if (u) spread = Math.max(spread, toes[0].x - toes[1].x);
        if (u && i >= .08 * hz && Math.abs(diff) > .04) {
          const joint = point(body, 'RightForeArm');
          elbow += Math.PI - point(body, 'RightArm').sub(joint).angleTo(point(body, 'RightHand').sub(joint));
          shifted += Math.sign(diff) * (n.position.x - point(body, 'Hips').x);
          supports++;
        }
        const thigh = new THREE.Line3(point(body, 'LeftUpLeg'), point(body, 'LeftLeg'));
        const center = bag.localToWorld(new THREE.Vector3(0, -.22, 0));
        minBag = Math.min(minBag, center.distanceTo(thigh.closestPointToPoint(center, true, new THREE.Vector3())));
        assert.ok(point(body, 'LeftHand').y - center.y > .18, 'la bolsa sigue colgando');
      }
      assert.ok(peak < 5.9 && minBag > .16, JSON.stringify({ hz, dir, lod, peak, minBag }));
      assert.ok(supports > .33 * hz && spread < .76 && shifted / supports > .03 && elbow / supports > .67,
        JSON.stringify({ hz, dir, lod, supports, spread, hip: shifted / supports, elbow: elbow / supports }));
      assert.equal(sample.side, 0);
    }
  }
});

function shoesOf(body, distinguishSides = false) {
  let shoes;
  body.group.traverseVisible(o => {
    if (o.isSkinnedMesh && /shoe|sneak|tenis|boot/i.test(o.name)) shoes = o;
  });
  assert.ok(shoes);
  const vertices = [...new Set(shoes.geometry.index.array)];
  const left = distinguishSides && vertices.map(i => /Left/.test(shoes.skeleton.bones[shoes.geometry.attributes.skinIndex.getComponent(i, 0)].name));
  const pt = new THREE.Vector3();
  return visit => {
    body.group.updateMatrixWorld(true);
    for (let j = 0; j < vertices.length; j++) {
      visit(shoes.getVertexPosition(vertices[j], pt).applyMatrix4(shoes.matrixWorld), left && left[j]);
    }
  };
}

test('al recoger el pie no se pisan los zapatos, los tenis ni las botas', async t => {
  for (const calzado of ['zapatos', 'tenis', 'botas']) for (const lod of [false, true]) {
    const body = await createRealisticCharacter({ real: { ...LOOK.real, calzado } }, { andar: 'firme', lod });
    t.after(() => body.dispose());
    const { step, n } = sideways(body, 60);
    n.groundHeight = () => 0;
    const shoes = shoesOf(body, true);
    let gap = Infinity, joined = 0;
    for (let i = 0; i < 135; i++) {
      step(1.3, 0);
      if (i < 45 || point(body, 'LeftToeBase').x - point(body, 'RightToeBase').x > .22) continue;
      let l = Infinity, r = -Infinity;
      shoes(({ x, y }, left) => {
        if (y > .15) return;
        if (left) l = Math.min(l, x);
        else r = Math.max(r, x);
      });
      gap = Math.min(gap, l - r);
      joined++;
    }
    assert.ok(joined > 8 && gap > .002 && gap < .1, JSON.stringify({ calzado, lod, joined, gap }));
  }
});

test('la suela apoya por ambos bordes al hacer un paso lateral con zapatos', async t => {
  for (const lod of [true, false]) {
    const real = { ...LOOK.real, sexo: 'mujer', ropa: 'saco', calzado: 'zapatos' };
    const body = await createRealisticCharacter({ real }, { lod, andar: 'firme' });
    t.after(() => body.dispose());
    const { step } = sideways(body, 60);
    const shoes = shoesOf(body);
    let count = 0;
    for (let frame = 0; frame < 135; frame++) {
      step(1.3, 0);
      if (frame < 55) continue;
      const left = point(body, 'LeftFoot'), right = point(body, 'RightFoot');
      const edges = [[Infinity, Infinity], [Infinity, Infinity]];
      shoes(({ x, y }) => {
        const isLeft = x > (left.x + right.x) * .5;
        const gap = x - (isLeft ? left : right).x;
        if (Math.abs(gap) < .018) return;
        const side = edges[isLeft ? 0 : 1], index = gap > 0 ? 1 : 0;
        side[index] = Math.min(side[index], y);
      });
      for (const [lo, hi] of edges) if (Math.min(lo, hi) < .008) {
        assert.ok(Math.abs(lo - hi) < .014, 'el zapato no queda apoyado de canto');
        count++;
      }
    }
    assert.ok(count >= 65);
  }
});

test('al subir y bajar las gradas del atrio y cruzar la rampa del Portal planta la suela sin saltos de cadera', async () => {
  const front = CHURCH.x0 * 2 - 1, center = CHURCH.z0 + CHURCH.z1;
  const atrium = (x, z) => churchStepHeight(x, z) ?? .12;
  const cases = [
    [front - 6.3, center, 0, atrium, 1.3],
    [front - .65, center, 0, atrium, -1.3],
    [75, -3, Math.PI / 2, terminalGroundHeight, 1.3]
  ];
  for (const lod of [true, false]) for (const hz of [20, 60, 120]) {
    for (const [x, z, angle, height, speed] of cases) {
      const body = await createRealisticCharacter(LOOK, { andar: 'firme', lod });
      const { n, step } = sideways(body, hz);
      const shoes = shoesOf(body);
      n.position.set(x, height(x, z), z);
      n.root.rotation.y = body.group.rotation.y = angle;
      let previousY, queries = 0;
      n.groundHeight = (x, z) => { queries++; return height(x, z); };
      for (let frame = 0; frame < 2.5 * hz; frame++) {
        step(speed, 0);
        if (frame < hz * .7) continue;
        let gap = Infinity;
        shoes(p => { gap = Math.min(gap, p.y - height(p.x, p.z)); });
        const y = point(body, 'Hips').y;
        assert.ok(gap > -.004 && gap < .013, JSON.stringify({ x, z, hz, lod, gap, frame }));
        if (previousY != null) assert.ok(Math.abs(y - previousY) * hz < 3.4, 'transferencia de peso sin salto de cadera');
        previousY = y;
      }
      assert.ok(Math.abs(n.position.y - height(x, z)) >= .17, 'se atravesó un desnivel real');
      assert.ok(queries - 2.5 * hz < 40, 'conserva la cota de cada huella hasta que cambia el apoyo');
      body.dispose();
    }
  }
});

test('la orientación y el piso de la esquiva se reservan a quien realmente se está apartando', async t => {
  const body = await createRealisticCharacter(LOOK, { andar: 'firme' });
  t.after(() => body.dispose());
  const { n, step, sample } = sideways(body, 60);
  let queries = 0;
  n.groundHeight = () => { queries++; return 0; };
  for (let frame = 0; frame < 90; frame++) step(0, 1.3);
  assert.equal(sample.sideRate, 0);
  assert.equal(queries, 90);
  n._playerDist = 18;
  for (let frame = 0; frame < 90; frame++) step(.6, 1.3);
  assert.ok(sample.side > .98);
  assert.equal(queries, 180, 'lejos solo se mide la posición del peatón');
  n._playerDist = 5;
  n.andar = 'lento'; n.style = { carry: 'derecha' };
  sample.clear(true);
  for (let frame = 0; frame < 90; frame++) step(.6, 1.3);
  assert.equal(sample.sideRate, 0, 'el bastón conserva la marcha');
  assert.equal(queries, 270);
});
