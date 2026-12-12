import { strict as assert } from 'node:assert';
import { mock, test } from 'node:test';
import { Box3, Group, Scene, Vector3 } from 'three';
import { StreetMinds, seededRandom } from '../src/entities/npc/mind.js';
import { AguaLlantas } from '../src/systems/AguaLlantas.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { perfilSalpicadura } from '../src/systems/perfilSalpicadura.js';
import { PedestrianNavigation } from '../src/world/bogota/PedestrianNavigation.js';

// El NPC, la red, las ruedas y la rejilla del barrio usan el orden de actualización del juego.
// En vez de dibujar las dos mallas observamos qué le pide el NPC a cada una.
mock.module('../src/character/RealisticCharacter.js', { namedExports: {
  createRealisticCharacter: async () => ({ group: new Group(), update(_dt, pose) { this.pose = pose; }, snapPose() {}, dispose() {} }),
  loadCatalog: async () => ({}), normalizeReal: (_catalog, look) => look, optionsFor: () => [], REALISTIC_SCALE: 1.08
} });
const { Npc } = await import('../src/entities/Npc.js');

async function calle(t, { hz = 60, lejos = false, alVolante = false, paraguas = false } = {}) {
  const doc = globalThis.document;
  globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, remove() {} }), body: { appendChild() {} } };
  const scene = new Scene(), dt = 1 / hz, collisions = new CollisionSystem();
  const nav = new PedestrianNavigation(Array.from({ length: 8 }, () => Array(44).fill('sidewalk')), 2);
  const npc = new Npc(scene, new Vector3(12, .12, 6), {
    arquetipo: 'estudiante', personRandom: seededRandom(51), facing: Math.PI / 2, speed: 1.2, collisions
  });
  const district = { npcs: [npc] }, minds = district.minds = new StreetMinds(district);
  const agua = new AguaLlantas(scene, 15);
  t.after(() => { agua.dispose(); minds.dispose(); npc.dispose(); globalThis.document = doc; });
  await npc.ready;
  await npc.preload();
  npc.navigation = nav;
  npc.person.paraguas = paraguas ? 0 : null;
  npc.style = {};
  npc.stance = null;
  npc.route = [new Vector3(72, .12, 6)];
  npc.target = npc.route[0];
  const player = { position: new Vector3(lejos ? 0 : 8, 0, 4) };
  const car = { position: player.position, group: new Group(), length: 4.3, width: 1.8 };
  const game = { world: { active: district }, player, collisions, aguaLlantas: agua, carjack: alVolante ? { car, speed: 15 } : null };
  const step = () => {
    minds.beginFrame(dt, player.position, game.traffic?.vehicles, game.carjack);
    for (const n of district.npcs) n.update(dt, { player: player.position, isRaining: paraguas });
    agua.update(dt, game);
    return npc.character.pose;
  };
  step();
  const spray = (intensity = .62, side = 1, y = 0) => agua.lanzar(car, npc.position.x, y, 4.4, intensity, 0, side, side);
  return { npc, minds, district, collisions, game, step, spray, dt, e: npc.mind.encounter };
}

for (const hz of [30, 120]) test(`la salpicadura llega al caminante y le deja seguir su ruta a ${hz} Hz`, async t => {
  const lejos = hz === 30;
  const { npc, minds, step, spray, dt, e } = await calle(t, { hz, lejos, alVolante: !lejos });
  const at = npc.position.clone(), route = npc.route, health = npc.health, arrival = 1.6 / perfilSalpicadura(.62).lateral;
  const random = () => assert.fail('el gesto y la frase no sortean nada');
  t.mock.method(Math, 'random', random);
  t.mock.method(npc.mind, 'random', random);
  t.mock.method(e, 'random', random);
  spray();
  let startled = false, looked = false, said = false;
  for (let i = 1; i <= hz * 2.5; i++) {
    const pose = step(), elapsed = i * dt;
    assert.equal(npc.character, lejos ? npc.lodChar : npc.fullChar);
    assert.equal(npc.route, route);
    assert.equal(npc.target, route[0]);
    assert.ok(npc.moving && Math.abs(npc.position.x - at.x - elapsed * 1.2) < 1e-6);
    assert.equal(npc.position.z, at.z);
    if (elapsed < arrival) assert.equal(npc._bubbleEl, null);
    if (!said && npc._bubbleEl) {
      assert.ok(elapsed >= arrival && elapsed < arrival + dt);
      assert.match(npc._bubbleEl.textContent, /sopa|baño|mojé/);
      said = true;
      spray(); // el segundo eje llega mientras sigue caminando
    }
    if (pose.startle > .5) startled = true;
    if (pose.speaking && pose.conversationEye?.z === 4.4) looked = true;
  }
  assert.ok(startled && looked && said);
  assert.equal(npc._bubbleEl, null);
  assert.equal(e.target(), null);
  assert.equal(e.lastHello, -Infinity);
  assert.equal(e.room(minds.time), 0);
  assert.equal(minds.greetAfter, 0);
  assert.equal(minds.addressingPlayer, null);
  assert.equal(minds.bus.count, 0);
  assert.equal(npc.health, health);
  assert.equal(npc.mind.aware.alarm, 0);
  assert.equal(npc.mind.aware.memory.grudge(minds.time), 0);
});

test('las ruedas del tráfico levantan agua por el mismo costado y el vecino comenta una sola vez', async t => {
  const { game, district, npc, e, step, dt } = await calle(t);
  const car = { position: new Vector3(10, 0, 3.6), length: 4.3, width: 1.8, group: new Group() };
  game.traffic = { vehicles: [{ car, speed: 12 }] };
  game.weather = { wetness: 1 };
  const stepWater = t.mock.fn(), say = t.mock.method(npc, 'say');
  district.streetPuddles = { surfaceAt: (x, y, z) => x >= 12.5 && x < 12.8 && z > 4 ? 3 : 0, step: stepWater };
  for (let i = 0; i < 120; i++) {
    car.position.x += 12 * dt;
    step();
  }
  assert.equal(stepWater.mock.callCount(), 2);
  assert.equal(say.mock.callCount(), 1);
  assert.equal(e.splashed(npc.position.x, 4.4), false);
  for (let i = 0; i < 180; i++) step();
  assert.equal(e.canReactToSplash(), false, 'la misma persona espera más que el grupo');
  for (let i = 0; i < 720; i++) step();
  assert.ok(e.canReactToSplash());
});

test('entre dos caminantes habla uno y el otro conserva su turno para más adelante', async t => {
  const { npc, district, step, e } = await calle(t);
  const other = new Npc(new Scene(), new Vector3(20, .12, 6), {
    arquetipo: 'estudiante', personRandom: seededRandom(64), facing: Math.PI / 2, speed: 1.2
  });
  t.after(() => other.dispose());
  await other.ready;
  other.navigation = npc.navigation;
  other.route = [npc.target.clone()];
  other.target = other.route[0];
  other.stance = null;
  district.npcs.push(other);
  step();
  const peer = other.mind.encounter;
  assert.ok(peer.canReactToSplash() && e.splashed(12, 4.4));
  assert.equal(peer.splashed(20, 4.4), false);
  for (let i = 0; i < 275; i++) step();
  assert.ok(peer.splashed(other.position.x, 4.4));
  assert.equal(e.canReactToSplash(), false);
});

test('ni el otro costado, ni una pared, ni el puente ni el chorro corto alcanzan las piernas', async t => {
  const { e, npc, spray, step, collisions } = await calle(t);
  spray(.62, -1);
  spray(.62, 1, 5);
  spray(.27);
  for (let i = 0; i < 60; i++) step();
  assert.equal(e.lastSplash, -Infinity);
  collisions.colliders.push({ box: new Box3(new Vector3(10, 0, 5), new Vector3(20, 2, 5.1)) });
  spray();
  for (let i = 0; i < 60; i++) step();
  assert.equal(e.lastSplash, -Infinity);
  assert.equal(npc._bubbleEl, null);
});

test('respeta charla, avisos, acciones y cruces al llegar el agua, sin gastar el gesto', async t => {
  const { npc, e, minds, district } = await calle(t);
  const m = npc.mind;
  assert.ok(e.canReactToSplash());
  for (const [obj, field, value] of [
    [npc, 'talk', {}], [npc, '_bubbleTimer', 1], [npc, 'moving', false], [npc, 'stance', 'celular'],
    [npc, 'stance', 'banca'], [npc, 'deathResponse', 'auxiliar'], [npc, 'fleeTimer', 1], [npc, 'action', 'dormir'],
    [m, 'carAlert', .1], [m, 'escapeSide', 1], [m, 'asideLeft', .1], [m, 'startledUntil', 1],
    [m.crossing, 'state', 1], [m.crossing, 'state', 2], [m.crossing, 'approach', true], [m.aware, 'level', 1]
  ]) {
    const before = obj[field];
    obj[field] = value;
    assert.equal(e.splashed(12, 4.4), false, field);
    obj[field] = before;
  }
  assert.equal(e.splashed(NaN, 4.4), false);
  assert.equal(minds.splashAfter, 0);
  district.npcs.length = 0;
  minds.beginFrame(.05, new Vector3());
  assert.equal(e.splashed(12, 4.4), false);
});

test('con paraguas recoge el pecho sin alzar las manos, un peligro desplaza la queja', async t => {
  const { npc, e, step, minds } = await calle(t, { paraguas: true });
  assert.ok(e.splashed(12, 4.4));
  for (let i = 0; i < 12; i++) {
    const pose = step();
    assert.equal(pose.stance, 'paraguas');
    assert.equal(pose.startle, 0);
  }
  assert.ok(npc.character.pose.pedestrianMotion.pitch > .04);
  npc.say('¡Pilas!');
  minds.emit('choque', 14, 6, 5, .5, null, .12);
  for (let i = 0; i < 14; i++) step();
  assert.equal(e.target(), null);
  assert.equal(npc._bubbleEl.textContent, '¡Pilas!');
});

test('tras un saludo reciente recoge los hombros en silencio y le da paso al carro que se aproxima', async t => {
  const { game, npc, e, step, minds } = await calle(t);
  minds.greetAfter = minds.time + 1;
  assert.ok(e.splashed(12, 4.4));
  assert.equal(npc._bubbleEl, null);
  assert.ok(step().startle > 0);
  const car = { position: game.player.position.set(9, 0, 6), group: new Group() };
  game.carjack = { car, speed: 8 };
  step();
  assert.ok(npc.mind.escapeSide);
  assert.equal(e.target(), null);
  assert.ok(npc.mind.startledUntil > minds.time, 'la esquiva conserva su propio sobresalto');
});
