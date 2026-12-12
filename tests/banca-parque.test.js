import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Box3, Scene, Vector3 } from 'three';
import { Player } from '../src/entities/Player.js';
import { BenchRest } from '../src/systems/BenchRest.js';
import { StealSystem } from '../src/features/steal.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { InteractionSystem } from '../src/systems/InteractionSystem.js';
import { textoDelPrompt } from '../src/ui/HUD.js';

function park(rot = 0) {
  const spot = { x: 34, y: .12, z: 7, rot };
  const c = Math.cos(rot), s = Math.sin(rot);
  const point = (u, v) => new Vector3(spot.x + c * u + s * v, spot.y, spot.z - s * u + c * v);
  const fwd = p => (p.x - spot.x) * s + (p.z - spot.z) * c;
  const side = p => (p.x - spot.x) * c - (p.z - spot.z) * s;
  const w = .83 * Math.abs(c) + .3 * Math.abs(s), d = .83 * Math.abs(s) + .3 * Math.abs(c);
  const collisions = new CollisionSystem();
  collisions.addFallObstacle(spot.x - w, spot.z - d, spot.x + w, spot.z + d, spot.y, spot.y + .9, 0, spot);
  const pressed = new Set();
  const input = { axis: { x: 0, z: 0 }, isDown: () => false, consumePress: k => pressed.delete(k) };
  const stats = { energia: 14, salud: 100, hambre: 90, higiene: 75 };
  const player = new Player(new Scene(), input, stats);
  const at = (u, v) => {
    player.position.copy(point(u, v));
    player.root.position.copy(player.position);
    player.root.rotation.y = rot + Math.PI;
  };
  at(.28, 1.38);
  const npcs = [];
  const interaction = new InteractionSystem(player, {}, stats);
  const game = player.game = { input, player, stats, collisions, world: { active: { benchSpots: [spot], npcs } }, interaction };
  const bench = game.bench = interaction.bench = new BenchRest(game);
  const tick = (key, dt = 1 / 60) => {
    if (key) pressed.add(key);
    bench.update(dt);
    interaction.update(dt, input);
    pressed.clear();
  };
  return { at, tick, point, side, fwd, input, player, bench, game, stats, collision: collisions, npcs, interaction };
}

test('la banca de madera respeta el cuerpo al caminar y al buscar ruta, incluso girada', () => {
  for (const yaw of [0, Math.PI, .35, Math.PI / 2, -2.18]) {
    const { point, fwd, side, collision: c } = park(yaw);
    for (const sign of [-1, 1]) {
      const a = point(.22, 2 * sign), b = point(.22, -2 * sign);
      const end = c.resolveMove(a, b.clone().sub(a), .4);
      assert.ok(Math.abs(fwd(end) - sign * .7) < 1e-6);
      assert.ok(Math.abs(side(end) - .22) < 1e-6);
      assert.ok(c.postBlocksGroundPath(a.x, a.z, b.x, b.z, a.y));
      assert.ok(!c.postBlocksGroundPath(a.x, a.z, b.x, b.z, a.y + 3), 'el puente queda libre');
    }
  }
});

test('solo se ofrece por delante, en el mismo piso y con acceso a un lado libre', () => {
  const { game, point, at, bench, tick, player, collision, interaction, npcs } = park(.69);
  for (const [u, v] of [[0, -.8], [-.7, -1.32], [1.3, 0], [0, 1.9]]) {
    at(u, v); tick();
    assert.equal(interaction.currentTarget, null);
  }
  at(0, 1.25);
  player.position.y += 3;
  tick(); assert.equal(interaction.currentTarget, null);
  at(0, 1.25); tick();
  assert.match(textoDelPrompt(interaction), /Sentarme/);
  game.dog = { _pet: {} };
  tick(); assert.equal(interaction.currentTarget, null);
  game.dog = null;
  npcs.push({ position: point(-.36, .1), stance: 'banca' });
  tick(); assert.equal(bench.offered.side, 1);
  npcs.push({ position: point(.36, 4), fijo: { stance: 'banca', out: true }, home: point(.36, .1) });
  tick(); assert.equal(interaction.currentTarget, null, 'el vecino puede volver a su lugar');
  npcs.pop();
  collision.colliders.push({ box: new Box3().setFromCenterAndSize(point(.36, .54), new Vector3(.13, 2, .13)) });
  tick(); assert.equal(interaction.currentTarget, null, 'poste en el espacio de las piernas');
});

test('una banca a la espalda cede ante una persona de frente, cercana y alcanzable', () => {
  for (const yaw of [0, -.84, Math.PI]) {
    const { game, player, bench, tick, at, npcs, point, interaction } = park(yaw);
    const s = game.steal = new StealSystem(game);
    const facing = () => { player.root.rotation.y = yaw; };
    at(0, 1.56); facing(); tick();
    assert.equal(interaction.currentTargetType, 'bench');
    const vecino = { position: point(0, 2.46), stance: 'quieto' };
    npcs.push(vecino);
    tick();
    assert.equal(bench.offered, null);
    assert.equal(interaction.currentTargetType, null);
    s.update(.016);
    assert.equal(s.targetNpc, vecino);
    player.root.rotation.y = yaw + Math.PI;
    tick();
    assert.equal(interaction.currentTargetType, 'bench');
    s.update(.016);
    assert.equal(s.targetNpc, null);
    facing();
    for (const args of [{ stance: 'banca' }, { stance: 'quieto', _robadoTimer: 3 },
      { _robadoTimer: 0, isVendor: true }, { isVendor: false, position: point(0, 3.25) },
      { position: point(1.1, 1.56) }]) {
      Object.assign(vecino, args); tick();
      assert.equal(interaction.currentTargetType, 'bench');
    }
  }
});

for (const hz of [20, 60, 144]) {
  test(`sentarse, descansar y levantarse con movimiento continuo a ${hz} Hz`, () => {
    const dt = 1 / hz;
    const { tick, bench, point, at, input, player, stats, interaction, npcs } = park(-1.75);
    npcs.push({ position: point(.36, .1), stance: 'banca' });
    at(-.1, 1.37);
    tick('KeyE', dt);
    assert.ok(bench.active);
    assert.equal(bench.feet, null);
    assert.equal(bench.seat.side, -1);
    const last = player.position.clone();
    const step = key => {
      tick(key, dt);
      assert.ok(player.position.distanceTo(last) * hz < 2.01);
      assert.ok(player.root.position.equals(player.position));
      assert.ok(player.position.distanceTo(npcs[0].position) > .67);
      last.copy(player.position);
    };
    for (let i = 0; i < 2.25 * hz; i++) step();
    assert.ok(bench.resting);
    assert.ok(bench.feet.distanceTo(point(-.385, .74)) < 1e-6);
    assert.ok(player.position.distanceTo(point(-.385, .1)) < 1e-6);
    assert.match(textoDelPrompt(interaction), /Levantarme .* energía/);
    const n = stats.energia;
    for (let i = 0; i < hz * 3; i++) step();
    assert.ok(Math.abs(stats.energia - n - 1.26) < 1e-6);
    stats.isFreezing = true;
    const before = stats.energia;
    step(); assert.equal(stats.energia, before);
    stats.isFreezing = false;
    stats.energia = 29.9999;
    step(); assert.equal(stats.energia, 30);
    stats.energia = 45;
    step(); assert.equal(stats.energia, 45);
    input.axis.z = -1;
    for (let i = 0; i < hz; i++) step();
    assert.ok(!bench.active);
    assert.equal(bench.feet, null);
    assert.ok(player.position.distanceTo(point(-.385, .74)) < 1e-6);
  });
}

test('E durante la bajada invierte el gesto, el siguiente paso recupera el control', () => {
  const { player, tick, bench, at } = park();
  at(.385, .74);
  tick('KeyE');
  for (let i = 0; i < 64; i++) tick();
  const rise = bench.pose.rise, p = player.position.clone();
  assert.ok(rise > .18 && rise < .65);
  tick('KeyE');
  assert.ok(bench.pose.rise > rise);
  assert.ok(p.distanceTo(player.position) < .025);
  for (let i = 0; i < 55; i++) tick();
  assert.ok(!bench.active);
});

test('la reserva se libera ante un obstáculo imprevisto, un tropiezo o un cambio de barrio', () => {
  const { bench, tick, player, point, npcs, game } = park(.25);
  tick('KeyE');
  npcs.push({ position: point(.42, .6) });
  tick(); assert.ok(!bench.active);
  npcs.length = 0;
  tick('KeyE'); tick();
  player._impactTime = .25;
  tick(); assert.ok(!bench.active);
  player._impactTime = 0;
  tick('KeyE'); tick();
  game.world.active = { benchSpots: [] };
  player.position.set(10, 2, 10);
  tick(); assert.ok(!bench.active);
  assert.deepEqual(player.position.toArray(), [10, 2, 10]);
});
