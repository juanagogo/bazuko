import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { Box3, Group, Scene, Vector3 } from 'three';
import { greetFromBench } from '../src/entities/npc/encounter.js';
import { StreetMinds, seededRandom } from '../src/entities/npc/mind.js';
import { BenchRest } from '../src/systems/BenchRest.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { InteractionSystem } from '../src/systems/InteractionSystem.js';

mock.module('../src/character/RealisticCharacter.js', { namedExports: {
  createRealisticCharacter: async () => ({ group: new Group(), update() {}, snapPose() {}, dispose() {} }),
  loadCatalog: async () => ({}), normalizeReal: (_catalog, look) => look, optionsFor: () => [], REALISTIC_SCALE: 1.08
} });
const { Npc } = await import('../src/entities/Npc.js');
const { Player } = await import('../src/entities/Player.js');

async function bench(t, { hz = 60, yaw = 0, side = 1, rain = false, seated = true } = {}) {
  const previous = globalThis.document;
  globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, remove() {} }), body: { appendChild() {} } };
  const npc = new Npc(new Scene(), new Vector3(20, .1, 20), {
    arquetipo: 'senora', fijo: { stance: 'banca' }, facing: yaw, personRandom: seededRandom(5)
  });
  const position = npc.position.clone().add(new Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(side * .72));
  const player = { position, game: { bench: { resting: true } }, stats: { higiene: 90, salud: 100 } };
  const minds = new StreetMinds({ npcs: [npc] }), lines = [];
  t.after(() => { npc.dispose(); minds.dispose(); globalThis.document = previous; });
  await npc.ready;
  await npc.preload();
  const say = npc.say.bind(npc);
  npc.say = (text, seconds) => { lines.push(text); say(text, seconds); };
  let pose;
  npc.lodChar.update = npc.fullChar.update = (_dt, p) => { pose = p; };
  function tick(seconds, check) {
    for (let i = 0; i < Math.round(seconds * hz); i++) {
      minds.beginFrame(1 / hz, position);
      npc.update(1 / hz, { player: position, isRaining: rain });
      check?.(pose);
    }
  }
  if (seated) tick(1.3);
  return { npc, player, minds, tick, lines, e: npc.mind?.encounter };
}

test('al llegar de frente y pulsar E, el vecino espera a que te sientes y recibe tu respuesta', async t => {
  const yaw = Math.PI / 2, dt = 1 / 60;
  const { npc, minds, lines } = await bench(t, { yaw, seated: false });
  const district = minds.district;
  district.benchSpots = [{ x: 19.9, y: .1, z: 20.36, rot: yaw }];
  const pressed = new Set(), input = { axis: { x: 0, z: 0 }, isDown: () => false, consumePress: key => pressed.delete(key) };
  const stats = { salud: 100, higiene: 90, energia: 14 };
  const player = new Player(new Scene(), input, stats);
  player.position.set(21.18, .16, 20.76);
  player.root.rotation.y = -yaw;
  const interaction = new InteractionSystem(player, {}, stats);
  const game = player.game = { input, player, stats, world: { active: district }, interaction, collisions: new CollisionSystem() };
  const rest = game.bench = interaction.bench = new BenchRest(game);
  let spokeAt, replied = false;
  for (let i = 0; i < 420; i++) {
    if (i === 45) pressed.add('KeyE');
    rest.update(dt);
    // Incluso si el peatón llegó a pensar antes de que apareciera la E.
    if (i >= 10) interaction.update(dt, input);
    district.playerBench = rest.seat ?? (interaction.currentTargetType === 'bench' ? rest.offered : null);
    district.playerFeet = rest.feet;
    minds.beginFrame(dt, player.position);
    npc.update(dt, { player: player.position });
    if (i === 44) assert.equal(npc.mind.encounter.kind, 'vistazo');
    if (lines.length && spokeAt == null) {
      assert.ok(rest.resting && rest.neighbor === npc);
      spokeAt = rest.time;
    }
    if (rest.pose.eye && rest.pose.nod > .1 && npc.mind.encounter.target()) replied = true;
  }
  assert.ok(spokeAt >= 1.3 && spokeAt < 1.3 + dt);
  assert.ok(replied);
  assert.equal(lines.length, 1);
  assert.equal(rest.pose.eye, null);
});

test('si deja atrás el puesto libre sin sentarse, aún puede recibir el saludo de paso', async t => {
  const { npc, player, minds, tick, lines } = await bench(t, { seated: false });
  minds.district.playerBench = player.position.clone();
  player.position.z += 1.2;
  tick(1);
  assert.equal(npc.mind.encounter.greeted, false);
  assert.equal(lines.length, 0);
  minds.district.playerBench = null;
  player.position.z += .8;
  tick(1.5);
  assert.equal(npc.mind.encounter.kind, 'saludo');
  assert.equal(lines.length, 1);
});

test('el grupo reserva el saludo solo cuando el vecino está en la misma banca', async t => {
  const { npc, player, minds, tick } = await bench(t, { seated: false });
  const other = new Npc(new Scene(), new Vector3(20.72, .1, 19.1), {
    arquetipo: 'estudiante', fijo: { stance: 'bolsillos' }, facing: 0, personRandom: seededRandom(4)
  });
  t.after(() => other.dispose());
  await other.ready;
  minds.district.npcs.unshift(other);
  minds.district.playerBench = player.position.clone();
  player.position.z += 1.2;
  tick(1);
  assert.equal(minds.benchNeighbor, npc);
  assert.equal(other.mind.encounter.greeted, false);
  assert.equal(minds.greetAfter, 0);
  minds.district.playerBench.y += 3;
  tick(.4);
  assert.equal(minds.benchNeighbor, null);
  assert.ok(minds.greetAfter > minds.time);
});

for (const hz of [30, 144]) test(`en la banca saluda una vez, asiente y suelta la mirada sin moverse a ${hz} Hz`, async t => {
  const yaw = hz === 30 ? 0 : -Math.PI / 2;
  const { npc, player, minds, tick, lines, e } = await bench(t, { hz, yaw, side: hz === 30 ? 1 : -1 });
  const route = npc.route, eye = player.position.clone().add(new Vector3(.02, 1.18, -.03));
  player.character = { eyePosition: target => target.copy(eye) };
  assert.equal(lines.length, 0, 'espera a que el jugador se acomode');
  assert.ok(greetFromBench(npc, player));
  assert.equal(minds.addressingPlayer, null, 'el saludo sentado tiene su propia respuesta');
  assert.equal(greetFromBench(npc, player), false);
  let nodded = false, gaze = 0;
  tick(3, pose => {
    assert.equal(pose.stance, 'banca');
    assert.equal(pose.action, null);
    assert.equal(npc.root.rotation.y, yaw);
    assert.ok(npc.position.equals(npc.home));
    assert.equal(npc.route, route);
    if (pose.conversationEye) {
      assert.ok(pose.conversationEye.equals(eye));
      assert.ok(pose.speaking);
      if (pose.conversationNod > .1) nodded = true;
      gaze = minds.time - e.since;
    }
  });
  assert.ok(nodded && Math.abs(gaze - 2.1) < .04);
  assert.equal(lines.length, 1);
  assert.equal(npc._bubbleEl, null);
  assert.equal(e.target(), null);
});

test('con lluvia cambia la frase y reconoce al vecino solo al volver tras el descanso', async t => {
  const { npc, player, tick, lines, e } = await bench(t, { rain: true });
  delete player.game;
  assert.ok(greetFromBench(npc, player));
  assert.match(lines[0], /escampa|lluvia/);
  const eye = e.target().character.eyePosition(new Vector3());
  assert.ok(eye.y - player.position.y > 1 && eye.y - player.position.y < 1.4);
  const start = player.position.clone();
  player.position.x += 10; tick(4);
  player.position.copy(start); tick(1);
  assert.equal(greetFromBench(npc, player), false);
  tick(12);
  assert.ok(greetFromBench(npc, player));
  assert.match(lines[1], /Volvió|siguió|volver/);
  tick(18);
  assert.equal(greetFromBench(npc, player), false, 'no se repite por seguir en la misma banca');
  assert.equal(lines.length, 2);
});

test('respeta el lugar, el aseo, la memoria, otras voces y los sustos sin gastar el saludo', async t => {
  const { npc, player, minds, lines } = await bench(t);
  assert.equal(greetFromBench(null, player), false);
  assert.equal(greetFromBench(npc, null), false);
  for (const [object, key, value] of [
    [player.game.bench, 'resting', false], [player.stats, 'higiene', 29], [player, 'action', 'dormir'],
    [player.position, 'x', 22], [player.position, 'y', .8], [player.position, 'z', 20.7],
    [npc, 'talk', {}], [npc, 'panicTimer', 1], [npc, 'deathResponse', 'auxiliar'], [npc, '_bubbleTimer', .5],
    [npc.fijo, 'out', true], [npc._bench, 'portal', true], [npc.mind, 'startledUntil', minds.time + 1],
    [minds, 'greetAfter', minds.time + 1],
    [npc, 'collisions', { queryStatic: () => [{ box: new Box3(new Vector3(20.2, 0, 19), new Vector3(20.3, 1.28, 21)) }] }]
  ]) {
    const before = object[key];
    object[key] = value;
    assert.equal(greetFromBench(npc, player), false, key);
    object[key] = before;
  }
  npc.mind.aware.memory.remember('robo', .22, minds.time);
  assert.equal(greetFromBench(npc, player), false);
  npc.mind.aware.memory.age(180);
  assert.equal(lines.length, 0);
  assert.ok(greetFromBench(npc, player));
  player.game.bench.resting = false;
  assert.equal(npc.mind.encounter.target(), null);
});

test('el aviso de un choque corta el saludo y conserva la frase urgente que lo reemplaza', async t => {
  const { npc, player, minds, tick, e } = await bench(t);
  assert.ok(greetFromBench(npc, player));
  npc.say('¡Cuidado!');
  minds.emit('choque', 20, 24, 8, .42, null, .1);
  tick(.3);
  assert.equal(e.target(), null);
  assert.equal(npc._bubbleEl.textContent, '¡Cuidado!');
});
