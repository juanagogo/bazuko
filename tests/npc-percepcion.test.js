import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import * as THREE from 'three';
import { PedestrianNavigation } from '../src/world/bogota/PedestrianNavigation.js';
import { ALARM, SENSES, canSee, decayAlarm, levelFor, sightRange, strength } from '../src/entities/npc/perception.js';
import { STIMULI, StimulusBus } from '../src/entities/npc/stimuli.js';
import { TEMPERS, rollTemperament } from '../src/entities/npc/temperament.js';
import { FLIGHT, FlightPlanner } from '../src/entities/npc/flight.js';
import { REACT, REPORT_PHRASES, STAND_PHRASES } from '../src/entities/npc/awareness.js';
import { MIND, StreetMinds, seededRandom } from '../src/entities/npc/mind.js';
import { NpcConversations } from '../src/systems/NpcConversations.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { StreetResponse } from '../src/character/StreetResponse.js';
import { npcSexo } from '../src/systems/StreetVoices.js';
import { sightClear, solidAt } from '../src/entities/npc/room.js';
import { AVOID } from '../src/entities/npc/steering.js';
import { PLAYER_SPEED_RUN, PLAYER_SPEED_WALK } from '../src/utils/constants.js';

// Ver, oír y reaccionar por grados: el cono y el oído, la alerta con histéresis, los temperamentos, el canal de
// estímulos, la huida por la red y peatones de verdad (Npc real, red real) que ven un robo o una pelea.
mock.module('../src/character/RealisticCharacter.js', { namedExports: {
  createRealisticCharacter: async () => ({ group: new THREE.Group(), update() {}, snapPose() {}, dispose() {} }),
  loadCatalog: async () => ({}), normalizeReal: (_catalog, look) => look, optionsFor: () => [], REALISTIC_SCALE: 1.08
} });
const { Npc } = await import('../src/entities/Npc.js');

const realRandom = Math.random;
beforeEach(() => {
  globalThis.window = new EventTarget();
  globalThis.document = { getElementById() { return null; }, createElement() { return { style: {}, remove() {} }; }, body: { appendChild() {} } };
  Math.random = seededRandom(99);
});
afterEach(() => { Math.random = realRandom; });

/**
 * Red desde un dibujo: '.' andén, 'r' calzada que se puede cruzar (como una cebra), '#' muro. Cada carácter es una
 * baldosa de 2 m (x a la derecha, z hacia abajo).
 */
function navFrom(rows) {
  return new PedestrianNavigation(rows.map(row => [...row].map(c => (c === '.' ? 'sidewalk' : c === 'r' ? 'road' : 'building'))), 2,
    { isCrossing: (x, z) => rows[z][x] === 'r' });
}
const plaza = (w = 30, h = 20) => navFrom(Array.from({ length: h }, () => '.'.repeat(w)));

async function walker(at, navigation, arquetipo = 'oficinista', extra = {}) {
  const npc = new Npc(new THREE.Scene(), new THREE.Vector3(...at), {
    arquetipo, navigation, facing: 0, groundHeight: () => 0, isWalkable: (x, z) => navigation.isWalkableAt(x, z), ...extra
  });
  await npc.ready;
  npc.walkSpeed = 1.3;
  npc.person.pausa = 0;
  return npc;
}

function scene(npcs) {
  const district = { npcs, trafficPedestrians: [...npcs] };
  return { district, minds: new StreetMinds(district) };
}

function run({ district, minds }, seconds, player, onFrame = () => {}, dt = 1 / 30) {
  for (let t = 0; t < seconds; t += dt) {
    minds.beginFrame(dt, player);
    for (const npc of district.npcs) npc.update(dt, { player });
    if (onFrame(t) === false) return t;
  }
  return seconds;
}

/** Fija el temperamento (los demás rasgos quedan, como su impaciencia). */
function temper(npc, tipo) { npc.mind.temper = { ...npc.mind.temper, ...TEMPERS[tipo], tipo }; }

/** Cajas sólidas estáticas, con la consulta de CollisionSystem. */
function solids(boxes) {
  return {
    boxes,
    queryStatic(minX, minZ, maxX, maxZ, out) {
      out.length = 0;
      for (const box of boxes) if (box.max.x >= minX && box.min.x <= maxX && box.max.z >= minZ && box.min.z <= maxZ) out.push({ box });
      return out;
    }
  };
}
const box = (x0, z0, x1, z1, height = 2.5) => new THREE.Box3(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x1, height, z1));

/** Quieto en su sitio mirando hacia `yaw` (0 = +Z). */
function stand(npc, yaw = 0) { npc.target = null; npc.route = []; npc.wait = 1e9; npc.root.rotation.y = yaw; npc.stance = null; }

test('saluda una sola vez, deja de mirar y reconoce al vecino si de verdad se fue y volvió', async () => {
  const npc = await walker([20, 0, 20], plaza(), 'estudiante'), player = new THREE.Vector3(21, 0, 22);
  const s = scene([npc]), said = [];
  stand(npc);
  npc.style = {};
  npc.say = text => said.push(text);
  let waved = 0, looking = 0, pose;
  npc.lodChar.update = (_dt, p) => { pose = p; };
  await npc.preload();
  npc.fullChar.update = npc.lodChar.update;
  run(s, 25, player, t => {
    if (pose.action === 'saludo') waved++;
    if (pose.conversationEye) looking++;
    if (t > 3) {
      assert.equal(pose.action, null);
      assert.equal(pose.conversationEye, null);
      assert.equal(pose.look, 0, 'deja de seguir al jugador con la mirada');
    }
    assert.equal(npc.action, null, 'el gesto de paso no ocupa la acción física');
  });
  assert.ok(waved > 20 && waved < 35 && looking > 10);
  assert.equal(said.length, 1);
  player.z = 30; run(s, 1, player);
  player.z = 22; run(s, 1, player);
  assert.equal(npc.mind.encounter.kind, 'reencuentro');
  assert.equal(said.length, 2);
  assert.equal(npc.mind.refusesAlms(), false);
  assert.equal(npc.position.distanceTo(npc.home), 0);
  npc.dispose(); s.minds.dispose();
});

test('el protagonista responde con retardo a quien lo saluda, sin parar la marcha ni saludar a espaldas', async t => {
  const npc = await walker([20, 0, 20], plaza(), 'estudiante');
  const s = scene([npc]), respuesta = new StreetResponse();
  t.after(() => { npc.dispose(); s.minds.dispose(); });
  stand(npc); npc.style = {}; npc.say = () => {};
  const player = { position: new THREE.Vector3(21, 0, 22), root: new THREE.Group(), speed: 0, load: 0 };
  player.root.rotation.y = Math.PI;
  const inicio = player.position.clone();
  let alza = 0, asiente = 0, anterior = 0, primerGesto = Infinity;
  run(s, 3.1, player.position, () => {
    const respuestaActual = respuesta.update(player, s.minds);
    const tiempo = s.minds.time - npc.mind.encounter.since;
    if (tiempo > 2.1) assert.equal(respuestaActual, null);
    if (!respuestaActual) return;
    primerGesto = Math.min(primerGesto, tiempo);
    assert.equal(respuestaActual.eye.x, 20);
    assert.ok(respuestaActual.yaw > .25 && respuestaActual.yaw < .5);
    if (respuestaActual.nod > .15) asiente++;
    if (respuestaActual.hand > .75) alza++;
    assert.ok(Math.abs(respuestaActual.hand - anterior) < .21);
    anterior = respuestaActual.hand;
    if (!anterior) return;
    player.speed = 1.2;
    assert.equal(respuesta.update(player, s.minds).hand, 0);
    player.speed = 0;
    player.root.rotation.y = 0;
    assert.equal(respuesta.update(player, s.minds), null);
    player.root.rotation.y = Math.PI;
  });
  assert.ok(primerGesto >= .18 && primerGesto < .25);
  assert.ok(alza > 6 && asiente > 3);
  assert.ok(player.position.equals(inicio));
  assert.equal(s.minds.addressingPlayer, null);
});

test('un reclamo del peatón recibe una mirada sin sonrisa y el peligro cancela el contacto', async t => {
  const npc = await walker([20, 0, 20], plaza());
  const s = scene([npc]), respuesta = new StreetResponse();
  t.after(() => { npc.dispose(); s.minds.dispose(); });
  const player = { position: new THREE.Vector3(20, 0, 22), root: new THREE.Group(), speed: 0, load: 0 };
  player.root.rotation.y = Math.PI;
  stand(npc); npc.style = {}; npc.say = () => {};
  run(s, .6, player.position);
  npc.mind.encounter.bumped();
  run(s, .63, player.position);
  const actual = respuesta.update(player, s.minds);
  assert.ok(actual);
  assert.equal(actual.smile, false);
  assert.equal(actual.nod, 0);
  assert.equal(actual.hand, 0);
  npc.panicTimer = 1;
  assert.equal(respuesta.update(player, s.minds), null);
  s.minds.forgetNpc(npc);
  assert.equal(s.minds.addressingPlayer, null);
});

test('al acercarse y frenar ante un grupo solo uno levanta la mano aunque el jugador se quede un rato', async () => {
  const nav = plaza(), a = await walker([19, 0, 20], nav), b = await walker([21, 0, 20], nav);
  const s = scene([a, b]), player = new THREE.Vector3(20, 0, 25);
  const greetings = [], waved = new Set();
  for (const npc of [a, b]) {
    stand(npc); npc.style = {};
    npc.say = text => greetings.push(text);
  }
  run(s, 3 / PLAYER_SPEED_WALK, player, () => {
    player.z -= PLAYER_SPEED_WALK / 30;
    assert.equal(greetings.length, 0, 'primero lo miran acercarse');
  });
  run(s, 12, player, () => {
    for (const npc of [a, b]) if (npc.mind.encounter.wave() && npc.mind.encounter.target()) waved.add(npc);
  });
  assert.equal(greetings.length, 1);
  assert.equal(waved.size, 1);
  a.dispose(); b.dispose(); s.minds.dispose();
});

test('con carga o bajo el paraguas saluda con la cabeza sin levantar la mano ni soltar lo que lleva', async () => {
  for (const rain of [true, false]) {
    const npc = await walker([20, 0, 20], plaza(), 'estudiante');
    const s = scene([npc]), player = new THREE.Vector3(21, 0, 22);
    stand(npc);
    npc.person.paraguas = 0;
    npc.style = rain ? {} : { carry: 'derecha' };
    let nodded = false, said = false;
    npc.character.update = (_dt, pose) => {
      assert.notEqual(pose.action, 'saludo');
      if (rain) assert.equal(pose.stance, 'paraguas');
      else assert.equal(pose.style.carry, 'derecha');
      if (pose.conversationNod > .1 && pose.conversationEye) nodded = true;
      if (pose.speaking) said = true;
    };
    for (let frame = 0; frame < 60; frame++) {
      s.minds.beginFrame(1 / 30, player);
      npc.update(1 / 30, { player, isRaining: rain, rain: .8 });
    }
    assert.ok(nodded && said);
    if (rain) assert.match(npc._bubbleEl.textContent, /agua|resbaloso/);
    npc.dispose(); s.minds.dispose();
  }
});

test('sentado sigue los ojos y asiente sin deslizarse en la banca ni girar el asiento', async () => {
  for (const stance of ['banca', 'sentado']) {
    const npc = await walker([20, 0, 20], plaza(), 'senora', { fijo: { stance } });
    const s = scene([npc]), player = new THREE.Vector3(21, 0, 22);
    let nodded = false;
    npc.character.update = (_dt, pose) => {
      assert.equal(pose.stance, stance);
      assert.notEqual(pose.action, 'saludo');
      if (pose.conversationNod > .1 && pose.conversationEye?.y === 1.55) nodded = true;
    };
    run(s, 2, player, () => {
      assert.equal(npc.position.distanceTo(npc.home), 0);
      assert.equal(npc.root.rotation.y, 0);
      assert.equal(npc._bench?.advance ?? 0, 0);
    });
    assert.ok(nodded);
    npc.dispose(); s.minds.dispose();
  }
});

test('una emergencia interrumpe el saludo y conserva cualquier aviso urgente que ya lo haya sustituido', async () => {
  for (const replaced of [true, false]) {
    const npc = await walker([20, 0, 20], plaza()), player = new THREE.Vector3(20, 0, 22);
    const s = scene([npc]);
    stand(npc);
    npc.style = {};
    run(s, .65, player);
    assert.ok(npc._bubbleEl && npc.mind.encounter.wave());
    if (replaced) npc.say('¡Cuidado!');
    s.minds.emit('choque', 20, 24, 8, .42, null, 0);
    run(s, .28, player);
    assert.equal(npc.mind.encounter.target(), null);
    assert.equal(npc._bubbleEl?.textContent, replaced ? '¡Cuidado!' : undefined);
    npc.dispose(); s.minds.dispose();
  }
});

test('el olor no atraviesa la pared ni el puente y provoca una reacción al compartir el andén', async () => {
  for (const barrier of ['pared', 'puente']) {
    const collisions = solids(barrier === 'pared' ? [box(19, 21, 23, 21.2)] : []);
    const npc = await walker([20, 0, 20], plaza(), 'senora', { collisions });
    const player = new THREE.Vector3(20, barrier === 'puente' ? 5 : 0, 21.5);
    stand(npc);
    npc._noseCooldown = 0;
    npc._updateConduct(.1, { player, hygiene: 1 });
    assert.ok(!(npc._noseTimer > 0) && !npc.fleeTimer, barrier);
    collisions.boxes.length = 0; player.y = 0;
    npc._updateConduct(.1, { player, hygiene: 1 });
    assert.ok(npc._noseTimer > 0 && npc.fleeTimer > 0);
    npc.dispose();
  }
});

test('nadie saluda ni mira a través de una pared o del tablero del puente, al conductor o con la atención ocupada', async () => {
  for (const reason of ['muro', 'puente', 'carro', 'telefono', 'dormido', 'susto']) {
    const collisions = solids(reason === 'muro' ? [box(19, 21, 23, 21.2)] : []);
    const npc = await walker([20, 0, 20], plaza(), 'senora', { collisions });
    const player = new THREE.Vector3(21, reason === 'puente' ? 6 : 0, 22);
    const { minds } = scene([npc]), dt = 1 / 30;
    stand(npc);
    if (reason === 'telefono' || reason === 'dormido') npc.stance = reason;
    const driver = reason === 'carro' ? { car: { position: player }, speed: 0 } : null;
    let said = 0;
    npc.say = () => { said++; };
    for (let frame = 0; frame < 75; frame++) {
      minds.beginFrame(dt, player, [], driver);
      if (reason === 'susto') npc.mind.aware.noticeFall(new THREE.Vector3(22, 0, 22), null, false, true);
      if (frame === 20) window.dispatchEvent(new CustomEvent('beg-result', { detail: { success: true, money: 500 } }));
      npc.update(dt, { player });
      assert.equal(npc.mind.encounter.target(), null, reason);
    }
    assert.equal(said, 0, reason);
    npc.dispose(); minds.dispose();
  }
});

test('el modelo solo habla mientras tiene una frase pendiente, incluso si se corta a mitad', async () => {
  const npc = await walker([20, 0, 20], plaza()), player = new THREE.Vector3(20, 0, 31);
  const s = scene([npc]);
  stand(npc);
  let speaking;
  npc.character.update = (_dt, pose) => { speaking = pose.speaking; };
  run(s, .1, player);
  assert.equal(speaking, false);
  npc.say('Buenas.', 2);
  run(s, .1, player);
  assert.equal(speaking, true);
  npc.callar('Buenas.');
  run(s, .1, player);
  assert.equal(speaking, false);
  npc.say('Chao.', .15);
  run(s, .3, player);
  assert.equal(speaking, false);
  npc.dispose(); s.minds.dispose();
});

test('dos caminantes se miran y asienten por turnos sin detenerse ni cambiar de ruta', async () => {
  const nav = plaza(), a = await walker([16, 0, 20], nav), b = await walker([24, 0, 20], nav);
  const player = new THREE.Vector3(20, 0, 31), s = scene([a, b]);
  run(s, .1, player);
  const routes = [], nods = [null, null], eyes = [0, 0];
  for (const [index, npc] of [a, b].entries()) {
    const sign = index ? -1 : 1;
    npc.position.copy(npc.home);
    stand(npc, sign * Math.PI / 2);
    temper(npc, 'curioso');
    npc.route = [new THREE.Vector3(20 + 9 * sign, 0, 20)];
    npc.target = npc.route[0]; npc.routeIndex = 0; npc.wait = 0;
    routes.push(npc.route);
    npc.character.update = (_dt, pose) => {
      if (pose.conversationEye) eyes[index]++;
      if (pose.conversationNod > .1 && !nods[index]) nods[index] = s.minds.time;
    };
  }
  run(s, 5, player, () => {
    assert.ok(a.moving && b.moving);
    assert.ok(a.route === routes[0] && b.route === routes[1]);
    assert.ok(!a.talk && !b.talk);
  });
  assert.ok(eyes.every(n => n > 12));
  assert.ok(nods.every(Boolean) && Math.abs(nods[0] - nods[1]) > .25, JSON.stringify(nods));
  assert.ok(!a.mind.encounter.target() && !b.mind.encounter.target());
  a.dispose(); b.dispose(); s.minds.dispose();
});

test('los vecinos interrumpen el gesto si dejan de verse al pasar un obstáculo', async t => {
  const nav = plaza(), walls = solids([]), player = new THREE.Vector3(20, 0, 31);
  const a = await walker([18.2, 0, 20], nav, 'senora', { collisions: walls });
  const b = await walker([21.8, 0, 20], nav, 'oficinista', { collisions: walls });
  const s = scene([a, b]);
  t.after(() => { a.dispose(); b.dispose(); s.minds.dispose(); });
  for (const n of [a, b]) {
    const sign = n === a ? 1 : -1;
    stand(n, sign * Math.PI / 2);
    n.route = [new THREE.Vector3(20 + 9 * sign, 0, 20)];
    n.target = n.route[0]; n.routeIndex = 0; n.wait = 0;
  }
  run(s, .22, player);
  assert.ok(a.mind.encounter.target() === b);
  assert.ok(b.mind.encounter.target() === a);
  walls.boxes.push(box(19.8, 18, 20.2, 22));
  run(s, .28, player);
  assert.ok(!a.mind.encounter.target());
  assert.ok(!b.mind.encounter.target());
});

test('al cruzarse andando con el jugador asiente de paso y si el jugador va corriendo solo lo mira', async () => {
  for (const speed of [PLAYER_SPEED_WALK, PLAYER_SPEED_RUN]) {
    const n = await walker([20, 0, 14], plaza()), s = scene([n]), player = new THREE.Vector3(21.1, 0, 24);
    stand(n);
    n.route = [new THREE.Vector3(20, 0, 34)];
    n.target = n.route[0]; n.routeIndex = 0; n.wait = 0;
    let nodded = false, glanced = false;
    run(s, 13 / speed, player, () => {
      const gesture = n.mind.encounter;
      if (gesture.target()?.isPlayer) {
        glanced = true;
        if (gesture.nod(s.minds.time) > .1) nodded = true;
      }
      player.z -= speed / 30;
    });
    assert.ok(glanced);
    assert.equal(nodded, speed === PLAYER_SPEED_WALK);
    n.dispose(); s.minds.dispose();
  }
});

test('un recuerdo no identifica al jugador a través de un muro ni desde otro piso', async () => {
  for (const floor of [0, 6]) {
    const walls = floor ? [] : [box(18, 21, 23, 21.3)];
    const n = await walker([20, 0, 20], plaza(), 'senora', { collisions: solids(walls) });
    const player = new THREE.Vector3(21, floor, 24), s = scene([n]);
    stand(n);
    run(s, .2, player);
    temper(n, 'miedoso');
    n.mind.aware.memory.remember('robo', 1, s.minds.time, { victim: true });
    run(s, 2, player);
    assert.equal(n.mind.aware.level, 0);
    assert.equal(n.mind.aware.memory.recognizedAt, -Infinity);
    walls.length = 0; player.y = 0;
    run(s, 2, player);
    assert.ok(n.fleeTimer > 0);
    n.dispose(); s.minds.dispose();
  }
});

test('el cono de visión: de frente hasta su alcance, de lado hasta 57°, de espaldas solo muy cerca; de noche y con lluvia ve menos', () => {
  const range = sightRange();
  assert.equal(range, SENSES.sight);
  assert.equal(canSee(0, 0, 0, 0, 10, range), true, 'de frente');
  assert.equal(canSee(0, 0, 0, 0, 17, range), false, 'más allá del alcance');
  const at = deg => [Math.sin(deg * Math.PI / 180) * 10, Math.cos(deg * Math.PI / 180) * 10];
  assert.equal(canSee(0, 0, 0, ...at(50), range), true, 'a 50°');
  assert.equal(canSee(0, 0, 0, ...at(62), range), false, 'a 62°: fuera del cono de 115°');
  assert.equal(canSee(0, 0, 0, 0, -10, range), false, 'a la espalda');
  assert.equal(canSee(0, 0, 0, 0, -2, range), true, 'a la espalda pero encima');
  assert.equal(canSee(0, 0, Math.PI / 2, 10, 0, range), true, 'mirando a +X');
  assert.ok(sightRange(true) < range && sightRange(false, true) < range && sightRange(true, true) < sightRange(true));
  assert.ok(sightRange(true) >= 9 && sightRange(true) <= 10, 'de noche ve unos 10 m');
});

test('oír y ver: un grito se oye a la espalda, un robo callado solo se ve; con la distancia pesa menos', () => {
  const range = sightRange();
  assert.ok(strength('grito', 8, false, 1, 16, range) > 0, 'el grito se oye sin verlo');
  assert.equal(strength('robo', 5, false, 1, 16, range), 0, 'el robo no hace ruido');
  assert.ok(strength('robo', 5, true, 1, 16, range) > 0);
  assert.ok(strength('pelea', 3, true, 1, 16, range) > strength('pelea', 10, true, 1, 16, range));
  assert.equal(strength('pito', 40, false, 1, 22, range), 0, 'fuera de su radio no se oye');
  assert.ok(strength('pelea', 3, true, 1, 16, range) > strength('sirena', 3, false, 1, 35, range), 'una pelea asusta más que una sirena');
});

test('la alerta tiene histéresis: subir de nivel pide más que quedarse, y baja sola pasado el aguante', () => {
  let level = 0;
  const steps = [[.1, 0], [.16, 1], [.1, 1], [.07, 0], [.45, 2], [.35, 2], [.29, 1], [.75, 3], [.6, 3], [.54, 2], [1, 3], [0, 0]];
  for (const [alarm, expected] of steps) {
    level = levelFor(alarm, level);
    assert.equal(level, expected, `alerta ${alarm}`);
  }
  for (let k = 0; k < 3; k++) assert.ok(ALARM.exit[k] < ALARM.enter[k]);
  assert.equal(decayAlarm(.8, 1, 1), .8, 'recién asustado no baja');
  assert.ok(Math.abs(decayAlarm(.8, 1, ALARM.hold + 1) - (.8 - ALARM.decay)) < 1e-9);
  assert.ok(Math.abs(decayAlarm(.8, 3, ALARM.hold + 1) - (.8 - ALARM.decay)) < 1e-9, 'solo cuenta lo que pasó después del aguante');
  assert.equal(decayAlarm(.05, 10, 30), 0);
});

test('los temperamentos son umbrales: el miedoso se asusta más que el indiferente, el bravo planta cara y el avisador avisa', () => {
  assert.deepEqual(Object.keys(TEMPERS).sort(), ['avisador', 'bravo', 'curioso', 'indiferente', 'miedoso']);
  assert.ok(TEMPERS.miedoso.gain > TEMPERS.curioso.gain && TEMPERS.curioso.gain > TEMPERS.indiferente.gain);
  assert.ok(TEMPERS.curioso.watch > TEMPERS.indiferente.watch && TEMPERS.miedoso.watch === 0);
  assert.equal(TEMPERS.bravo.stand, 1); assert.equal(TEMPERS.avisador.report, 1);
  for (const t of Object.values(TEMPERS)) assert.deepEqual(Object.keys(t).sort(), ['far', 'fearReach', 'gain', 'glance', 'report', 'stand', 'watch']);
  assert.ok(TEMPERS.miedoso.fearReach > TEMPERS.curioso.fearReach && TEMPERS.curioso.fearReach < REACT.ring[0], 'el curioso mira desde el corrillo');
  // Ante una pelea: el miedoso la mira de lejos o se va, el indiferente no se arrima (la mira de paso).
  assert.ok(TEMPERS.miedoso.far > 0 && TEMPERS.miedoso.far < 1 && TEMPERS.indiferente.watch === 0 && TEMPERS.indiferente.glance);
  // Sale de su arquetipo y de su azar: el mismo azar da el mismo carácter.
  const count = arquetipo => {
    const random = seededRandom(5), seen = {};
    for (let i = 0; i < 400; i++) { const { tipo } = rollTemperament({ arquetipo, real: { edad: 'adulto' } }, random); seen[tipo] = (seen[tipo] ?? 0) + 1; }
    return seen;
  };
  const senora = count('senora'), obrero = count('obrero');
  assert.ok(senora.miedoso > (senora.bravo ?? 0), JSON.stringify(senora));
  assert.ok((obrero.bravo ?? 0) > (obrero.miedoso ?? 0), JSON.stringify(obrero));
  assert.deepEqual(rollTemperament({ arquetipo: 'abuelo' }, seededRandom(3)), rollTemperament({ arquetipo: 'abuelo' }, seededRandom(3)));
});

test('el canal guarda los últimos estímulos, los apaga con el tiempo y junta los golpes de una pelea en una escena', () => {
  const bus = new StimulusBus();
  const first = bus.emit('grito', 1, 1, 0, 1, null, 0);
  assert.equal(bus.alive(first, 1), true);
  assert.equal(bus.alive(first, STIMULI.grito.life + .1), false, 'un grito dura poco');
  for (let i = 0; i < 70; i++) bus.emit('pito', i, 0, 0, 1, null, 1);
  assert.equal(bus.alive(first, 1), false, 'pisado en el anillo');
  assert.equal(bus.oldest, bus.count - 64);
  bus.emit('pelea', 10, 10, 0, 1, null, 2);
  bus.emit('pelea', 13, 10, 0, 1, null, 3); // el mismo pleito, corrido 3 m
  bus.emit('pelea', 40, 10, 0, 1, null, 3); // otro
  const live = bus.scenes.filter(s => s.kind && s.until >= 3);
  assert.equal(live.length, 2);
  const near = bus.sceneNear(12, 12, 25, 3);
  assert.equal(near.x, 13);
  assert.equal(near.until, 3 + STIMULI.pelea.scene);
  assert.equal(bus.sceneNear(12, 12, 25, 3 + STIMULI.pelea.scene + .1), null, 'se acabó');
});

test('huir por la red: lejos de la amenaza, sin pasar cerca de ella, y −1 solo en un rincón de verdad', () => {
  // Plaza abierta: con la amenaza al este, termina al oeste y más lejos.
  const nav = plaza(), planner = new FlightPlanner(nav);
  const goal = planner.plan(30, 20, 36, 20);
  assert.ok(goal >= 0);
  const end = nav._point(goal), route = planner.route(goal);
  assert.ok(end.x < 30, `terminó en x=${end.x}`);
  assert.ok(Math.hypot(end.x - 36, end.z - 20) - 6 >= FLIGHT.gain);
  for (const p of route) assert.ok(Math.hypot(p.x - 36, p.z - 20) >= 3, 'el camino no pasa por encima de la amenaza');
  // Para cualquier lado de donde venga la amenaza, nunca hacia ella.
  for (let k = 0; k < 16; k++) {
    const a = k * Math.PI / 8, tx = 30 + Math.cos(a) * 5, tz = 20 + Math.sin(a) * 5;
    const g = planner.plan(30, 20, tx, tz), p = nav._point(g);
    assert.ok((p.x - 30) * (tx - 30) + (p.z - 20) * (tz - 20) < 0, `amenaza a ${k * 22.5}°`);
  }
  // Pasillo cerrado al oeste con la amenaza en la única salida: no hay a dónde.
  const rows = (branch) => Array.from({ length: 12 }, (_, z) => [...Array(20)].map((_, x) =>
    (z === 10 && x >= 1 && x <= 18) || (branch && x === 3 && z >= 1 && z <= 10) ? '.' : '#').join(''));
  const closed = new FlightPlanner(navFrom(rows(false)));
  assert.equal(closed.plan(4, 20, 18, 20), -1, 'rincón: se agacha');
  // Con una salida de lado, la toma aunque el primer paso sea hacia la amenaza lejana.
  const open = new FlightPlanner(navFrom(rows(true)));
  const out = open.plan(4, 20, 18, 20);
  assert.ok(out >= 0, 'hay salida');
  assert.equal(open.nav.nodes[out].x, 3, 'por el ramal del norte');
});

test('quien ve un robo de frente se asusta, retrocede un momento y huye por la red, lejos y sin chocar con nada', async () => {
  const nav = plaza();
  const victim = await walker([30, 0, 20], nav), witness = await walker([30, 0, 30], nav, 'senora');
  const s = scene([victim, witness]);
  const player = new THREE.Vector3(31, 0, 20);
  run(s, .2, player);
  stand(victim); stand(witness, Math.PI); // el testigo mira hacia el robo (−Z)
  temper(witness, 'miedoso');
  // Como steal.js: marca a la víctima y, si lo pilla, ella grita y huye.
  victim._robadoTimer = 10;
  victim.alarmedByTheft(player);
  let backed = false, routed = false, cowered = false, offNet = 0, farthest = 0;
  run(s, 8, player, () => {
    const a = witness.mind.aware;
    if (a.reaction === 1) backed = true;
    if (witness._fleeRouted) routed = true;
    if (witness._cowering) cowered = true;
    if (!nav.isWalkableAt(witness.position.x, witness.position.z)) offNet++;
    farthest = Math.max(farthest, Math.hypot(witness.position.x - player.x, witness.position.z - player.z));
  });
  assert.equal(witness.mind.aware.level >= 2 || witness.fleeTimer > 0 || farthest > 15, true);
  assert.ok(backed, 'retrocedió de frente antes de correr');
  assert.ok(routed, 'huyó por una ruta de la red');
  assert.equal(cowered, false, 'no se agachó en una plaza abierta');
  assert.equal(offNet, 0, 'se salió de la red');
  assert.ok(farthest > 16, `se alejó hasta ${farthest.toFixed(1)} m`);
  // La víctima también huye con cabeza.
  assert.ok(victim.mind.aware.level === 3 && victim.mind.aware.threat === s.minds._playerAgent);
});

test('reacciones por grados: el indiferente solo voltea a mirar el robo, sin huir', async () => {
  const nav = plaza();
  // A 10 m, con el robo a unos 50° de su frente: lo ve, y para mirarlo tiene que voltear la cabeza.
  const victim = await walker([30, 0, 20], nav), witness = await walker([38, 0, 26], nav);
  const s = scene([victim, witness]);
  const player = new THREE.Vector3(31, 0, 20);
  run(s, .2, player);
  stand(victim); stand(witness, Math.PI);
  temper(witness, 'indiferente');
  victim._robadoTimer = 10;
  victim.alarmedByTheft(player);
  let maxLevel = 0, looked = false;
  run(s, 5, player, () => {
    maxLevel = Math.max(maxLevel, witness.mind.aware.level);
    const g = witness.mind.gaze(null);
    if (g !== null && Math.abs(g) > .05) looked = true;
  });
  assert.equal(maxLevel, 1, 'curiosidad, no más');
  assert.equal(witness.fleeTimer, 0);
  assert.ok(looked, 'volteó la cabeza');
});

test('el bravo le planta cara al que pelea en vez de huir, y lo dice', async () => {
  const nav = plaza();
  const brave = await walker([30, 0, 26], nav, 'obrero');
  const s = scene([brave]);
  const player = new THREE.Vector3(30, 0, 21);
  run(s, .2, player);
  stand(brave, Math.PI);
  temper(brave, 'bravo');
  const said = [];
  brave.say = text => said.push(text);
  // Dos golpes del jugador a alguien, a 5 m del bravo.
  window.dispatchEvent(new CustomEvent('street-fight', { detail: { attacker: { position: player } } }));
  run(s, .5, player);
  window.dispatchEvent(new CustomEvent('street-fight', { detail: { attacker: { position: player } } }));
  let stood = false;
  run(s, 3, player, () => { if (brave.mind.aware.reaction === 2) stood = true; });
  assert.ok(stood, 'se plantó');
  assert.equal(brave.fleeTimer, 0, 'no huyó');
  assert.ok(said.some(t => STAND_PHRASES.includes(t)), said.join(' / '));
  // De cara al jugador.
  const yaw = brave.root.rotation.y, toPlayer = Math.atan2(player.x - brave.position.x, player.z - brave.position.z);
  assert.ok(Math.abs(Math.atan2(Math.sin(yaw - toPlayer), Math.cos(yaw - toPlayer))) < .3);
});

test('el avisador grita que llamen a la policía y deja el aviso para quien quiera oírlo', async () => {
  const nav = plaza();
  const victim = await walker([30, 0, 20], nav), witness = await walker([30, 0, 28], nav, 'vendedor');
  const s = scene([victim, witness]);
  const player = new THREE.Vector3(31, 0, 20);
  run(s, .2, player);
  stand(victim); stand(witness, Math.PI);
  temper(witness, 'avisador');
  const said = [], reports = [];
  witness.say = text => said.push(text);
  window.addEventListener('npc-police-report', e => reports.push(e.detail));
  victim._robadoTimer = 10;
  victim.alarmedByTheft(player);
  run(s, 3, player);
  assert.equal(reports.length, 1, 'un aviso, no uno por cuadro');
  assert.equal(reports[0].tipo, 'robo');
  assert.equal(reports[0].npc, witness);
  assert.ok(said.some(t => REPORT_PHRASES.includes(t)));
});

test('lo que el juego da por no visto no lo ve nadie: ni robo, ni grito, ni aviso, ni recuerdo', async () => {
  // steal.js marca a la víctima (`_robadoTimer`) sin alarmarla en los dos casos en que dice que nadie se dio cuenta:
  // «Cosquilleo limpio: nadie se dio cuenta.» y «Fallé el cosquilleo, pero disimulé.». Lo que dice el juego manda.
  const nav = plaza();
  const victim = await walker([30, 0, 20], nav), witness = await walker([30, 0, 23.5], nav, 'vendedor');
  const s = scene([victim, witness]);
  const player = new THREE.Vector3(31, 0, 20);
  run(s, .2, player);
  stand(victim); stand(witness, Math.PI); // a 3,5 m, de cara al cosquilleo
  temper(witness, 'avisador');
  const said = [], reports = [];
  witness.say = text => said.push(text);
  victim.say = text => said.push(text);
  window.addEventListener('npc-police-report', e => reports.push(e.detail));
  const emitted = s.minds.bus.count;
  victim._robadoTimer = 10;
  run(s, 3, player);
  assert.equal(s.minds.bus.count, emitted, 'no dejó ningún estímulo');
  assert.equal(reports.length, 0, 'nadie avisó a la policía');
  assert.deepEqual(said, []);
  assert.equal(witness.mind.aware.level, 0);
  assert.equal(witness.mind.aware.memory.grudge(s.minds.time), 0);
  assert.equal(witness.mind.refusesAlms(), false);
  assert.equal(victim.mind.aware.memory.grudge(s.minds.time), 0);
  assert.equal(victim.fleeTimer, 0);
});

/** Pelea del jugador en `fight`: un golpe por segundo durante `seconds` (lo que avisa el juego con `street-fight`). */
function fighting(seconds, player) {
  let next = 0;
  return t => {
    if (t < seconds && t >= next) { next += 1; window.dispatchEvent(new CustomEvent('street-fight', { detail: { attacker: { position: player } } })); }
  };
}

const angleTo = (npc, p) => {
  const a = npc.root.rotation.y - Math.atan2(p.x - npc.position.x, p.z - npc.position.z);
  return Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
};

test('corrillo: voltean la cabeza a los 0,3-0,8 s, llegan a paso vivo y escalonados en 3 a 6 s, y quedan en arco a 4-6 m, de cara, repartidos (nadie pegado al de al lado) y sin nada que les tape', async () => {
  const nav = plaza(40, 30);
  const fight = new THREE.Vector3(40, 0, 30);
  // Un puesto de 1,2 m de lado a 2,5 m de la pelea: desde detrás de él no se vería nada.
  const kiosk = box(39.4, 26.3, 40.6, 27.5);
  const collisions = solids([kiosk]);
  // Seis curiosos a 9-11 m, a los dos lados de la pelea, mirando de lado (para mirar tienen que voltear la cabeza).
  const spots = [[30, 0, 30], [31, 0, 34], [30.5, 0, 26], [50, 0, 30], [49, 0, 34], [49.5, 0, 25.5]];
  const people = [];
  for (const at of spots) people.push(await walker(at, nav, 'estudiante', { collisions }));
  const s = scene(people);
  const player = fight; // el jugador es el que pelea
  run(s, .2, player);
  for (const npc of people) { stand(npc, Math.atan2(fight.x - npc.position.x, fight.z - npc.position.z) + Math.PI / 2); temper(npc, 'curioso'); }
  const head = new Map(), arrived = new Map(), last = new Map(people.map(n => [n, n.position.clone()])), walked = new Map(), moving = new Map();
  const joined = new Map(); // orden en que se arrimaron
  const blow = fighting(12, player);
  run(s, 12, player, t => {
    blow(t);
    for (const n of people) {
      const g = n.mind.gaze(null);
      if (!head.has(n) && g !== null && Math.abs(g) >= REACT.gazeMax / 2) head.set(n, t);
      const a = n.mind.aware;
      if (a.watching && !joined.has(n)) joined.set(n, joined.size);
      // El paso: lo andado en los cuadros en que anda hacia su puesto, entre el tiempo que anduvo.
      const step = n.position.distanceTo(last.get(n));
      last.get(n).copy(n.position);
      if (a.watching && n.target && step > 1e-4) { walked.set(n, (walked.get(n) ?? 0) + step); moving.set(n, (moving.get(n) ?? 0) + 1 / 30); }
      if (a.watching && !n.target && Math.hypot(n.position.x - a.watchX, n.position.z - a.watchZ) < .05 && !arrived.has(n)) arrived.set(n, t);
    }
  });
  const heads = [...head.values()].sort((a, b) => a - b), times = [...arrived.values()].sort((a, b) => a - b);
  assert.equal(heads.length, people.length, 'todos voltearon la cabeza');
  assert.ok(heads[0] >= .3 && heads[0] <= .8 && heads.at(-1) <= 1.05, `cabezas a los ${heads.map(t => t.toFixed(2)).join(', ')} s`);
  assert.ok(times.length >= 5, `${times.length} llegaron a su puesto`);
  assert.ok(times[0] >= 2.5 && times.at(-1) <= 6.2, `llegaron a los ${times.map(t => t.toFixed(1)).join(', ')} s`);
  assert.ok(times.at(-1) - times[0] >= .6, `escalonados, no todos a la vez: ${times.map(t => t.toFixed(1)).join(', ')}`);
  for (const n of arrived.keys()) {
    const speed = walked.get(n) / moving.get(n);
    assert.ok(speed >= REACT.briskSpeed - .15, `a paso vivo: ${speed.toFixed(2)} m/s`);
  }
  const watchers = people.filter(n => arrived.has(n));
  for (const n of watchers) {
    const d = Math.hypot(n.position.x - fight.x, n.position.z - fight.z);
    assert.ok(d >= 4 && d <= 6, `a ${d.toFixed(2)} m`);
    assert.ok(angleTo(n, fight) < .35, `de cara a la pelea (${angleTo(n, fight).toFixed(2)} rad)`);
    assert.ok(sightClear(collisions, 0, n.position.x, n.position.z, fight.x, fight.z), `detrás del puesto en (${n.position.x.toFixed(1)}, ${n.position.z.toFixed(1)})`);
    // Repartidos: dejan un puesto libre de por medio (2,1 m en la primera fila); quien no alcanza a tanto se queda en
    // la segunda fila, entre dos de la primera, y aun así a metro y medio o más.
    const others = watchers.filter(o => o !== n).map(o => o.position.distanceTo(n.position));
    assert.ok(Math.min(...others) >= 1.5, `al de al lado a ${Math.min(...others).toFixed(2)} m`);
  }
  // Se acaba (8 s después del último golpe) y se dispersan de a pocos: cada uno entre 9 y 12 s después del golpe (de 1
  // a 4 s después de acabarse), en franjas por el orden en que se arrimaron (el 1.º y el 5.º en los primeros 0,75 s, el
  // 2.º y el 6.º en los siguientes...).
  const lastBlow = s.minds.time - 1 - 1 / 30, left = new Map();
  run(s, 16, player, () => {
    for (const n of watchers) if (!left.has(n) && !n.mind.aware.watching) left.set(n, s.minds.time - lastBlow);
  });
  assert.equal(people.filter(n => n.mind.aware.watching).length, 0, 'se fueron');
  const gone = [...left.values()].sort((a, b) => a - b);
  assert.ok(gone[0] >= 8.9 && gone.at(-1) <= 12.7, `se fueron a los ${gone.map(t => t.toFixed(1)).join(', ')} s del último golpe`);
  assert.ok(gone.at(-1) - gone[0] >= 1.5, `de a pocos, no todos a la vez: ${gone.map(t => t.toFixed(1)).join(', ')}`);
  // Lo nota en un turno de pensar y se va en otro: hasta 0,6 s más que su franja.
  const band = (REACT.leave[1] - REACT.leave[0]) / 4, think = .6;
  const bands = [...joined.entries()].filter(([n]) => left.has(n)).map(([n, k]) => ({ k, at: +(left.get(n) - 8 - REACT.leave[0]).toFixed(2) }));
  assert.ok(bands.every(({ k, at }) => at >= (k % 4) * band - .05 && at <= (k % 4 + 1) * band + think), `fuera de su franja: ${JSON.stringify(bands)}`);
});

test('corrillo: quien llega justo por detrás de un kiosco no se para donde el kiosco le tapa; se corre hasta donde ve', async () => {
  const nav = plaza(40, 30);
  const fight = new THREE.Vector3(40, 0, 30);
  // El kiosco de 1,2 m a 2,5 m de la pelea, y dos curiosos que llegan por detrás de él: su puesto más a mano (el de su
  // lado de la primera fila) queda a la sombra del kiosco.
  const collisions = solids([box(39.4, 26.3, 40.6, 27.5)]);
  const people = [await walker([40, 0, 19], nav, 'estudiante', { collisions }), await walker([41, 0, 18.5], nav, 'estudiante', { collisions })];
  const s = scene(people);
  run(s, .2, fight);
  for (const n of people) { stand(n, Math.atan2(fight.x - n.position.x, fight.z - n.position.z)); temper(n, 'curioso'); }
  const arrived = new Set(), blow = fighting(10, fight);
  run(s, 9, fight, t => {
    blow(t);
    for (const n of people) if (n.mind.aware.watching && !n.target) arrived.add(n);
  });
  assert.equal(arrived.size, people.length, 'los dos llegaron a su puesto');
  for (const n of people) {
    const d = Math.hypot(n.position.x - fight.x, n.position.z - fight.z);
    assert.ok(d >= 4 && d <= 6, `a ${d.toFixed(2)} m`);
    assert.ok(sightClear(collisions, 0, n.position.x, n.position.z, fight.x, fight.z), `el kiosco le tapa desde (${n.position.x.toFixed(1)}, ${n.position.z.toFixed(1)})`);
  }
  for (const n of people) n.dispose();
});

test('corrillo: trabado camino a su puesto (alguien quieto encima), no da media vuelta: busca otro puesto o se queda mirando desde ahí', async () => {
  const nav = plaza(40, 30);
  const fight = new THREE.Vector3(40, 0, 30);
  const curious = await walker([30, 0, 30], nav, 'estudiante'), still = await walker([20, 0, 50], nav, 'oficinista');
  const s = scene([curious, still]);
  run(s, .2, fight);
  stand(curious, Math.PI / 2); temper(curious, 'curioso');
  stand(still, 0); temper(still, 'indiferente');
  const a = curious.mind.aware, blow = fighting(14, fight);
  let spot = null, turned = false, blocked = 0, closest = Infinity;
  const routes = new Set();
  run(s, 12, fight, t => {
    blow(t);
    // En cuanto elige su puesto, alguien se le planta encima y no se mueve de ahí.
    if (!spot && a.watching) spot = new THREE.Vector3(a.watchX, 0, a.watchZ);
    if (spot) { still.position.copy(spot); still.target = null; still.route = []; still.wait = 1e9; }
    else still.position.set(20, 0, 50);
    if (spot) closest = Math.min(closest, curious.position.distanceTo(still.position));
    if (curious.mind.blockedFor > 0) blocked = Math.max(blocked, curious.mind.blockedFor);
    if (a.watching && curious.target && !routes.has(curious.route)) {
      routes.add(curious.route);
      if (Math.hypot(curious.route.at(-1).x - fight.x, curious.route.at(-1).z - fight.z) > 6.5) turned = true;
    }
  });
  assert.ok(spot, 'eligió un puesto');
  assert.ok(blocked > AVOID.stuckYield, `quedó trabado (${blocked.toFixed(2)} s): la prueba tiene sentido`);
  assert.ok(!turned, 'no dio media vuelta');
  assert.ok(a.watching && !curious.target, 'sigue en el corrillo, quieto en un puesto');
  const d = Math.hypot(curious.position.x - fight.x, curious.position.z - fight.z);
  assert.ok(d >= 4 && d <= 6, `mira desde ${d.toFixed(2)} m`);
  assert.ok(closest >= .5, `no se le echó encima (${closest.toFixed(2)} m)`);
  curious.dispose(); still.dispose();
});

test('corrillo con gente que llega cruzándose, a pasos distintos: llegan a su puesto en 3 a 6 s (alguno, de malas, a 9), sin dar media vuelta ni quedarse trabado', async () => {
  // Seis curiosos a 10 m, tres de cada lado de la pelea. Para quedar juntos unos se cruzan con otros; el último trecho
  // hasta el puesto lo van derecho, y quien queda trabado se queda donde está o busca otro puesto, no se devuelve.
  const nav = plaza(40, 30);
  const fight = new THREE.Vector3(40, 0, 30);
  const rel = [[9.4, -3.4], [10, 0], [-9.4, 3.4], [-10, 0], [9.4, 3.4], [-9.4, -3.4]];
  for (const walks of [[.77, 1, 1.39, 1.17, .74, 1.24], [.6, .6, .6, .6, .6, .6], [1.3, .6, 1, .9, 1.25, .7]]) {
    const people = [];
    for (const [k, [x, z]] of rel.entries()) {
      const n = await walker([fight.x + x, 0, fight.z + z], nav, 'estudiante');
      n.walkSpeed = walks[k];
      people.push(n);
    }
    const s = scene(people);
    run(s, .2, fight);
    for (const n of people) { stand(n, Math.atan2(fight.x - n.position.x, fight.z - n.position.z)); temper(n, 'curioso'); }
    const arrived = new Map(), routes = new Map();
    let turned = 0;
    const blow = fighting(12, fight);
    run(s, 9, fight, t => {
      blow(t);
      for (const n of people) {
        const a = n.mind.aware;
        if (a.watching && n.target) {
          // Media vuelta: la ruta nueva lo aleja de la pelea.
          if (routes.has(n) && routes.get(n) !== n.route && Math.hypot(n.route.at(-1).x - fight.x, n.route.at(-1).z - fight.z) > 6.5) turned++;
          routes.set(n, n.route);
        }
        if (a.watching && !n.target && !arrived.has(n)) arrived.set(n, t);
      }
    });
    const times = people.map(n => arrived.get(n));
    assert.equal(turned, 0, `${walks}: alguien dio media vuelta`);
    const said = `${walks}: llegaron a los ${times.map(t => t?.toFixed(1)).join(', ')} s`;
    assert.ok(times.every(t => t !== undefined && t >= 2.5 && t <= 9), said);
    assert.ok(times.filter(t => t <= 6.2).length >= 5, said);
    for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) {
      const gap = people[i].position.distanceTo(people[j].position);
      assert.ok(gap >= .9, `${walks}: dos mirones a ${gap.toFixed(2)} m`);
    }
    for (const n of people) n.dispose();
  }
});

test('quien va al corrillo de una pelea del jugador no le saca el cuerpo al que pelea: va derecho a su puesto, sin abrirse', async () => {
  // Al jugador que pelea le tiene recelo y se acuerda de lo que hizo: andando por ahí le deja 3 m o más. Camino a su
  // puesto en el corrillo (a 4,4 m) eso no cuenta: la ruta ya pasa lejos y abrirse lo sacaría de su camino.
  const nav = plaza(40, 30);
  const fight = new THREE.Vector3(40, 0, 30);
  const people = [];
  for (const [x, z] of [[30, 27], [50, 33], [37, 40]]) people.push(await walker([x, 0, z], nav, 'estudiante'));
  const s = scene(people);
  run(s, .2, fight);
  for (const n of people) { stand(n, Math.atan2(fight.x - n.position.x, fight.z - n.position.z)); temper(n, 'curioso'); }
  const blow = fighting(10, fight), widest = new Map(), arrived = new Map();
  run(s, 8, fight, t => {
    blow(t);
    for (const n of people) {
      const a = n.mind.aware;
      if (a.watching && n.target) widest.set(n, Math.max(widest.get(n) ?? 0, Math.abs(n.mind.side)));
      if (a.watching && !n.target && !arrived.has(n)) arrived.set(n, t);
    }
  });
  assert.ok(people.every(n => n.mind.aware.level >= 2 && n.mind.aware.threat === s.minds._playerAgent), 'le tienen recelo al que pelea');
  for (const n of people) {
    assert.ok(arrived.has(n), 'llegó a su puesto');
    assert.ok((widest.get(n) ?? 0) < .1, `se abrió ${(widest.get(n) ?? 0).toFixed(2)} m de su camino`);
  }
});

test('corrillo junto a la calle: nadie se para en la calzada, todos miran desde el andén, a 4-6 m y a 0,9 m o más del de al lado', async () => {
  // Andén arriba, calzada de 8 m que se puede cruzar (baldosas 14 a 17: z de 27 a 35) y andén abajo. La pelea, a 1 m
  // del borde: la mitad del anillo cae en la calzada. Dos curiosos están en el otro andén, a 1,5 m del borde y a 11 m
  // de la pelea: los puestos de su lado, los que tienen más cerca, caen todos en la calzada, y a los del otro lado no
  // alcanzan a llegar a tiempo. No toman ninguno.
  const nav = navFrom(Array.from({ length: 30 }, (_, row) => (row >= 14 && row < 18 ? 'r' : '.').repeat(40)));
  const fight = new THREE.Vector3(40, 0, 26);
  const spots = [[30, 0, 16], [50, 0, 16], [40, 0, 14], [31, 0, 22], [49, 0, 22], [38, 0, 36.5], [42, 0, 36.5]];
  const people = [];
  for (const at of spots) people.push(await walker(at, nav, 'estudiante'));
  const s = scene(people);
  const player = fight;
  run(s, .2, player);
  for (const npc of people) { stand(npc, Math.atan2(fight.x - npc.position.x, fight.z - npc.position.z)); temper(npc, 'curioso'); }
  // Pelea larga (20 s).
  let t0 = -1, onRoad = 0, standingOnRoad = 0;
  run(s, 20, player, t => {
    if (t - t0 >= 1) { t0 = t; window.dispatchEvent(new CustomEvent('street-fight', { detail: { attacker: { position: player } } })); }
    for (const n of people) {
      const a = n.mind.aware;
      if (a.watching && nav.nodes[nav.nodeAt(a.watchX, a.watchZ)]?.crossing) onRoad++;
      if (a.watching && !n.target && nav.nodes[nav.nodeAt(n.position.x, n.position.z)]?.crossing) standingOnRoad++;
    }
  });
  // Los que ya están en su puesto (los demás todavía van llegando).
  const watchers = people.filter(n => n.mind.aware.watching && !n.target);
  assert.ok(watchers.length >= 3, `${watchers.length} mirando`);
  assert.equal(onRoad, 0, 'ningún puesto del corrillo en la calzada');
  assert.equal(standingOnRoad, 0, 'nadie se queda mirando parado en la calzada');
  for (const n of people.slice(5)) {
    assert.ok(n.mind.aware.level >= 1, 'los del otro andén la notaron');
    assert.ok(n.position.z > 35, `uno del otro andén quedó en (${n.position.x.toFixed(1)}, ${n.position.z.toFixed(1)})`);
  }
  for (const n of watchers) {
    const id = nav.nodeAt(n.position.x, n.position.z);
    assert.ok(id >= 0 && !nav.nodes[id].crossing, `parado en la calzada en (${n.position.x.toFixed(1)}, ${n.position.z.toFixed(1)})`);
    const d = Math.hypot(n.position.x - fight.x, n.position.z - fight.z);
    assert.ok(d >= 3.9 && d <= 6.1, `a ${d.toFixed(1)} m`);
  }
  for (let i = 0; i < watchers.length; i++) for (let j = i + 1; j < watchers.length; j++) {
    const gap = watchers[i].position.distanceTo(watchers[j].position);
    assert.ok(gap >= .9, `${gap.toFixed(2)} m entre dos mirones`);
  }
});

test('reacción en cadena: primero la cabeza, después el cuerpo y después los pies; el miedoso de una, el curioso un rato después', async () => {
  const results = {};
  for (const tipo of ['miedoso', 'curioso']) {
    const nav = plaza();
    // El testigo, al otro lado del jugador: la víctima huye hacia −X, lejos de él (si no, se quitaría de su camino).
    const victim = await walker([30, 0, 20], nav), witness = await walker([33, 0, 22], nav);
    const s = scene([victim, witness]);
    const player = new THREE.Vector3(31, 0, 20);
    run(s, .2, player);
    stand(victim); stand(witness, Math.atan2(30 - 33, 20 - 22)); // de cara a la víctima: ve el robo
    temper(witness, tipo);
    victim._robadoTimer = 10;
    victim.alarmedByTheft(player);
    const x0 = witness.position.x, z0 = witness.position.z, yaw0 = witness.root.rotation.y;
    let noticed = null, body = null, feet = null;
    run(s, 2, player, t => {
      const a = witness.mind.aware;
      if (noticed === null && a.reaction !== 0) noticed = t;
      if (body === null && Math.abs(Math.atan2(Math.sin(witness.root.rotation.y - yaw0), Math.cos(witness.root.rotation.y - yaw0))) > .02) body = t;
      if (feet === null && Math.hypot(witness.position.x - x0, witness.position.z - z0) > .02) feet = t;
    });
    assert.ok(noticed !== null && body !== null && feet !== null, `${tipo}: ${noticed} ${body} ${feet}`);
    // Mientras tanto la cabeza ya mira al peligro: `gaze` apunta a la amenaza desde que lo notó.
    assert.ok(noticed < body && body < feet, `${tipo}: notó ${noticed.toFixed(2)}, cuerpo ${body.toFixed(2)}, pies ${feet.toFixed(2)}`);
    results[tipo] = feet - noticed;
  }
  assert.ok(results.miedoso >= .12 && results.miedoso <= .22, `miedoso: ${results.miedoso.toFixed(2)} s`);
  assert.ok(results.curioso >= .3 && results.curioso <= .45, `curioso: ${results.curioso.toFixed(2)} s`);
  assert.ok(REACT.startle[0] >= .15 && REACT.startle[1] <= .6);
});

test('huyendo mira atrás cada tanto al principio, sigue mientras el peligro está cerca y para lejos cuando deja de verlo', async () => {
  const nav = plaza();
  const victim = await walker([16, 0, 20], nav);
  victim.walkSpeed = .9; // corre a 2,2 m/s: en los 8 s de siempre no alcanzaría a alejarse 25 m
  const s = scene([victim]);
  const player = new THREE.Vector3(15, 0, 20);
  run(s, .2, player);
  stand(victim);
  victim._robadoTimer = 10;
  victim.alarmedByTheft(player);
  const looks = [];
  let looking = false, stoppedAt = null, stopDistance = null;
  run(s, 25, player, t => {
    const a = victim.mind.aware, now = victim.fleeTimer > 0 && s.minds.time < a.lookBackUntil;
    if (now && !looking) looks.push(t);
    looking = now;
    const d = Math.hypot(victim.position.x - player.x, victim.position.z - player.z);
    if (stoppedAt === null && t > .5 && !(victim.fleeTimer > 0)) { stoppedAt = t; stopDistance = d; }
  });
  assert.ok(looks.length >= 2 && looks[0] < 1.6, `miradas atrás a los ${looks.map(x => x.toFixed(1)).join(', ')} s`);
  for (let k = 1; k < looks.length; k++) assert.ok(looks[k] - looks[k - 1] >= 1.4 && looks[k] - looks[k - 1] <= 2.8, `cada ~2 s: ${looks.map(x => x.toFixed(1)).join(', ')}`);
  assert.ok(looks.at(-1) <= REACT.lookBacks + .5, 'solo al principio');
  assert.ok(stoppedAt !== null, 'no paró de huir');
  assert.ok(stopDistance >= REACT.safe - .5 && stopDistance <= 32, `paró a ${stopDistance?.toFixed(1)} m (a los ${stoppedAt?.toFixed(1)} s)`);
});

test('al huir arranca a correr en 0,3 a 0,5 s, no de golpe', async () => {
  const nav = plaza();
  const victim = await walker([16, 0, 20], nav);
  const s = scene([victim]);
  const player = new THREE.Vector3(15, 0, 20);
  run(s, .2, player);
  stand(victim);
  victim._robadoTimer = 10;
  victim.alarmedByTheft(player);
  const full = victim.walkSpeed * 2.4, speeds = [];
  let last = victim.position.clone();
  run(s, 1, player, t => {
    speeds.push([t, victim.position.distanceTo(last) * 30]);
    last = victim.position.clone();
  }, 1 / 30);
  const first = speeds.find(([, v]) => v > .05), fast = speeds.find(([, v]) => v >= full * .95);
  assert.ok(first && fast, JSON.stringify(speeds.slice(0, 20)));
  assert.ok(first[1] < full * .6, `arrancó a ${first[1].toFixed(2)} m/s de ${full.toFixed(2)}`);
  const ramp = fast[0] - first[0];
  assert.ok(ramp >= .25 && ramp <= .55, `llegó a correr en ${ramp.toFixed(2)} s`);
});

test('al perder de vista a quien lo asustó no adivina sus movimientos detrás de la esquina', async () => {
  const nav = plaza(), collisions = solids([]);
  const npc = await walker([18, 0, 20], nav, 'obrero', { collisions });
  const s = scene([npc]), player = new THREE.Vector3(18, 0, 23);
  stand(npc); run(s, .2, player);
  temper(npc, 'bravo');
  const a = npc.mind.aware;
  a.victim('robo', player.x, player.z);
  run(s, .8, player);
  assert.equal(a.reaction, 2);
  const last = a.threatAt;
  collisions.boxes.push(box(19, 18, 19.3, 24));
  player.set(21, 0, 21);
  run(s, .9, player);
  assert.equal(a.threatAt, last);
  assert.equal(a.threatX, 18);
  assert.ok(Math.abs(npc.root.rotation.y) < .1, 'de frente al último lugar conocido');
  collisions.boxes.length = 0;
  player.set(20, 0, 23);
  run(s, .65, player);
  assert.ok(a.threatAt > last && a.threatX === player.x);
  assert.ok(npc.root.rotation.y > .3, 'al volverlo a ver se gira hacia él');
  npc.dispose(); s.minds.dispose();
});

test('tras ponerse a salvo toma aire, comprueba de dónde venía el peligro y vuelve a caminar', async () => {
  for (const carry of [null, 'derecha']) {
    const nav = plaza(48, 30), victim = await walker([20, 0, 20], nav);
    const s = scene([victim]), player = new THREE.Vector3(19, 0, 20);
    stand(victim);
    victim.style = { carry };
    run(s, .3, player);
    victim._robadoTimer = 10;
    victim.alarmedByTheft(player);
    let start = null, stop = null, lookedBack = false, walking = false;
    run(s, 24, player, t => {
      const a = victim.mind.aware;
      if (a.restUntil > s.minds.time) {
        if (start === null) {
          start = t; stop = victim.position.clone();
          assert.ok(nav.isSidewalkAt(stop) && stop.distanceTo(player) >= REACT.safe - .2);
        } else {
          assert.ok(!victim.moving && victim.position.distanceTo(stop) < .01 && victim.mind.busy());
          if (s.minds.time < a.checkAt) assert.equal(victim._stanceNow(), carry ? 'cambiar-peso' : 'sin-aire');
          else {
            const angle = Math.atan2(a.threatX - stop.x, a.threatZ - stop.z);
            if (Math.cos(victim.root.rotation.y - angle) > .93) lookedBack = true;
          }
        }
      } else if (start !== null && victim.moving) {
        walking = victim.fleeTimer <= 0 && victim.target && t - start > 2 && t - start < 5;
        return false;
      }
    });
    assert.ok(start !== null && lookedBack && walking);
    victim.dispose(); s.minds.dispose();
  }
});

test('el descanso no retiene a nadie en la calzada ni cuando vuelve a aparecer un peligro', async () => {
  const nav = navFrom(Array.from({ length: 15 }, (_, i) => (i === 5 ? 'r' : '.').repeat(30)));
  const n = await walker([20, 0, 10], nav), player = new THREE.Vector3(45, 0, 10);
  const s = scene([n]);
  stand(n);
  run(s, 5, player);
  const a = n.mind.aware;
  a.threatX = player.x; a.threatZ = player.z; a._startFlight(0);
  a.finishFlight();
  assert.ok(a.restUntil < s.minds.time, 'debe despejar el cruce');
  run(s, 2, player, () => {
    if (nav.isSidewalkAt(n.position)) return false;
    assert.ok(n.moving && !n.mind.waiting, 'se dirige al andén aunque estuviera esperando antes del susto');
  });
  assert.ok(nav.isSidewalkAt(n.position), 'salió de la calzada antes de retomar el paseo');
  stand(n);
  a._startFlight(0); a.finishFlight();
  assert.ok(a.restUntil > s.minds.time);
  s.minds.emit('choque', 20, 17, 10, 1, null, 0);
  run(s, .28, player);
  assert.ok(a.restUntil < s.minds.time, 'el nuevo peligro cancela el descanso');
  n.dispose(); s.minds.dispose();
});

test('al retroceder mueve los pies hacia atrás sin empujar al vecino ni cruzar por encima de él', async () => {
  const nav = plaza(), n = await walker([20, 0, 20], nav), neighbor = await walker([20, 0, 19.3], nav);
  const s = scene([n, neighbor]), player = new THREE.Vector3(20, 0, 25);
  stand(n); stand(neighbor);
  run(s, .2, player);
  temper(n, 'miedoso'); temper(neighbor, 'indiferente');
  n.style = {};
  let step = 0, startled = false;
  n.character.update = (_dt, pose) => {
    if (pose.movement?.guardBacking && pose.speed > 0) step++;
    if (pose.startle > 0) startled = true;
  };
  s.minds.emit('robo', 20, 25, 0, 1, s.minds._playerAgent);
  run(s, 1.2, player, () => {
    assert.ok(neighbor.position.distanceTo(n.position) >= 2 * AVOID.body);
    return n.fleeTimer <= 0;
  });
  assert.ok(startled && step > 10, `sobresalto ${startled}, pasos ${step}`);
  assert.ok(Math.abs(n.position.x - 20) > .2, 'encontró un lado libre');
  n.dispose(); neighbor.dispose(); s.minds.dispose();
});

test('con recelo del jugador lo rodea a 3 m o más en vez de pasarle rozando', async () => {
  const nav = plaza();
  const npc = await walker([20, 0, 20], nav);
  const s = scene([npc]);
  const player = new THREE.Vector3(30, 0, 20);
  run(s, .1, player);
  const route = [];
  for (let x = 22; x <= 50; x += 2) route.push(new THREE.Vector3(x, 0, 20));
  npc.route = route; npc.routeIndex = 0; npc.target = route[0]; npc.wait = 0;
  // Lo vio hacer algo malo hace un momento.
  const a = npc.mind.aware;
  a.alarm = .5; a.level = 2; a.threat = s.minds._playerAgent; a.threatAt = 0; a.lastStimulus = s.minds.time;
  npc.mind.playerRoom = REACT.wary;
  let closest = Infinity;
  run(s, 40, player, () => { closest = Math.min(closest, Math.hypot(npc.position.x - player.x, npc.position.z - player.z)); return npc.position.x < 49; });
  assert.ok(closest >= 2.8, `pasó a ${closest.toFixed(2)} m`);
});

test('de noche ve menos: el robo a 12 m de frente lo nota de día y no de noche', async () => {
  const results = {};
  for (const night of [false, true]) {
    const nav = plaza();
    const victim = await walker([30, 0, 20], nav), witness = await walker([30, 0, 32], nav);
    const district = { npcs: [victim, witness], trafficPedestrians: [victim, witness], busServices: [{ night }] };
    const s = { district, minds: new StreetMinds(district) };
    const player = new THREE.Vector3(31, 0, 20);
    run(s, .2, player);
    stand(victim); stand(witness, Math.PI);
    temper(witness, 'curioso');
    // Algo que no hace ruido y solo se ve: un robo que el juego da por visto, sin el grito de la víctima.
    s.minds.emit('robo', victim.position.x, victim.position.z, 0, 1, s.minds._playerAgent);
    run(s, 2, player);
    results[night ? 'noche' : 'dia'] = witness.mind.aware.level;
  }
  assert.ok(results.dia >= 1, JSON.stringify(results));
  assert.equal(results.noche, 0, JSON.stringify(results));
});

test('la mirada gira suave, no pasa de 70° y vuelve al frente al acabar', async () => {
  const nav = plaza();
  const npc = await walker([30, 0, 20], nav);
  const s = scene([npc]);
  const player = new THREE.Vector3(30, 0, 50);
  run(s, .1, player);
  stand(npc, 0);
  const a = npc.mind.aware;
  a.lookAt(40, 21, 1.5); // casi 90° a la izquierda
  let max = 0, jump = 0, last = 0;
  const values = [];
  run(s, 3, player, () => {
    const g = npc.mind.gaze(null) ?? 0;
    values.push(g);
    max = Math.max(max, Math.abs(g));
    jump = Math.max(jump, Math.abs(g - last));
    last = g;
  });
  assert.ok(max <= REACT.gazeMax + .02, `giró ${max.toFixed(2)} rad`);
  assert.ok(max > 1, 'llegó a mirar');
  assert.ok(jump < .15, `saltó ${jump.toFixed(3)} rad en un cuadro`);
  assert.equal(npc.mind.gaze(null), null, 'volvió al frente');
});

test('a lo lejos, animado cada 0,1 s, la cabeza va y vuelve igual de rápido que de cerca', async () => {
  const times = {};
  for (const every of [1, 6]) {
    const nav = plaza();
    const npc = await walker([30, 0, 20], nav);
    const s = scene([npc]);
    const player = new THREE.Vector3(30, 0, 50);
    run(s, .1, player);
    stand(npc, 0);
    npc.mind.aware.lookAt(40, 21, 1); // casi 90° a la izquierda, un segundo
    // Npc pide la mirada solo cuando se anima: de cerca cada cuadro; pasados 20 m de la cámara, cada 6 cuadros.
    let frame = 0, peak = 0, back = null;
    run(s, 4, player, t => {
      if (frame++ % every) return;
      const g = npc.mind.gaze(null);
      peak = Math.max(peak, Math.abs(g ?? 0));
      if (back === null && t > 1 && g === null) back = t;
    }, 1 / 60);
    times[every] = { peak, back };
  }
  assert.ok(times[6].peak > 1, `de lejos llegó a girar ${times[6].peak.toFixed(2)} rad`);
  assert.ok(times[1].back !== null && times[6].back !== null, JSON.stringify(times));
  assert.ok(Math.abs(times[6].back - times[1].back) < .35, `volvió al frente a los ${times[1].back.toFixed(2)} s de cerca y ${times[6].back.toFixed(2)} s de lejos`);
});

test('percibir y reaccionar no gastan el azar del juego', async () => {
  const nav = plaza();
  const victim = await walker([30, 0, 20], nav), witness = await walker([30, 0, 28], nav);
  const s = scene([victim, witness]);
  const player = new THREE.Vector3(31, 0, 20);
  run(s, .2, player);
  stand(victim); stand(witness, Math.PI);
  temper(witness, 'miedoso');
  let calls = 0;
  const seeded = Math.random;
  const wrap = (obj, name) => {
    const original = obj[name].bind(obj);
    obj[name] = (...args) => { Math.random = () => { calls++; return seeded(); }; try { return original(...args); } finally { Math.random = seeded; } };
  };
  wrap(witness.mind.aware, 'perceive'); wrap(witness.mind.aware, 'hold'); wrap(witness.mind.aware, 'fleeSmart');
  victim._robadoTimer = 10;
  victim.alarmedByTheft(player);
  run(s, 4, player);
  assert.ok(witness.mind.aware.level >= 2 || witness.fleeTimer > 0, 'reaccionó');
  assert.equal(calls, 0, `${calls} llamadas a Math.random`);
});

test('la sirena suena solo si la patrulla persigue con ella prendida (car.pursuit), no por estar en persecución', () => {
  const s = scene([]);
  const sirens = () => { let n = 0; for (let i = 0; i < Math.min(s.minds.bus.count, 64); i++) if (s.minds.bus.kind[i] === 'sirena') n++; return n; };
  const patrol = (x, pursuit) => ({ police: true, state: 'chase', car: { position: new THREE.Vector3(x, 0, 0), pursuit } });
  // Los agentes se bajaron a pie: sigue en persecución, pero con la sirena apagada.
  const parked = patrol(10, false);
  s.minds.beginFrame(1, null, [parked]);
  s.minds.beginFrame(1, null, [parked]);
  assert.equal(sirens(), 0, 'sin sirena prendida no hay nada que oír');
  // La que persigue con la sirena prendida suena una vez por segundo.
  const chasing = patrol(20, true);
  s.minds.beginFrame(1, null, [parked, chasing]);
  assert.equal(sirens(), 1);
  assert.equal(s.minds.bus.x[0], 20);
  assert.equal(s.minds.bus.origin[0], chasing);
  // Un carro particular nunca suena, aunque algo le marque `pursuit`.
  s.minds.beginFrame(1, null, [{ police: false, state: 'patrol', car: { position: new THREE.Vector3(30, 0, 0), pursuit: true } }]);
  assert.equal(sirens(), 1);
});

test('una subclase de Npc (un agente a pie, el escuadrón) no tiene mente: no huye, no recela ni se entera del chisme', async () => {
  const nav = plaza();
  class Agente extends Npc {}
  const agent = new Agente(new THREE.Scene(), new THREE.Vector3(30, 0, 20), {
    navigation: nav, facing: 0, groundHeight: () => 0, isWalkable: (x, z) => nav.isWalkableAt(x, z)
  });
  await agent.ready;
  const witness = await walker([31, 0, 20], nav);
  const s = scene([agent, witness]);
  const player = new THREE.Vector3(34, 0, 20);
  run(s, .2, player);
  assert.equal(agent.person, null, 'una subclase no tiene arquetipo');
  assert.equal(agent.mind, null, 'sin arquetipo no hay mente');
  assert.ok(witness.mind, 'el peatón de al lado sí piensa');
  assert.equal(s.minds.minds.length, 1);
  // Al lado de alguien que se acuerda de un robo, el agente no se entera; sigue siendo un obstáculo para los demás.
  witness.mind.aware.memory.remember('robo', 1, s.minds.time);
  stand(witness);
  run(s, 3, player);
  assert.equal(agent.mind, null);
  assert.ok(s.minds.grid.agents.includes(agent), 'los demás lo ven y lo esquivan');
});

test('los turnos de pensar siguen repartidos tras los tirones: nunca más de 16 en un cuadro y nadie pasa dos turnos sin pensar', () => {
  const npcs = Array.from({ length: 80 }, (_, i) => ({
    person: { arquetipo: 'oficinista' }, position: new THREE.Vector3(i % 10, 0, Math.floor(i / 10)), root: { rotation: { y: 0 } }
  }));
  const minds = new StreetMinds({ npcs, trafficPedestrians: npcs });
  const player = new THREE.Vector3(5, 0, 5); // todos cerca: piensan 4,5 veces por segundo
  const last = new Map();
  let most = 0, steady = 0, longest = 0;
  for (let frame = 0; frame < 60 * 30; frame++) {
    // A 60 cuadros por segundo, con un cuadro de 0,1 s cada 3 s (otra pestaña, un modelo que carga, un GC grande).
    minds.beginFrame(frame % 180 === 179 ? .1 : 1 / 60, player);
    let thinking = 0;
    for (const mind of minds.minds) {
      if (!mind.thinking) continue;
      thinking++;
      if (last.has(mind)) longest = Math.max(longest, minds.time - last.get(mind));
      last.set(mind, minds.time);
    }
    most = Math.max(most, thinking);
    // Pasados unos cuadros del tirón, cada uno vuelve a su turno: se reparten como antes (80 en 0,22 s, unos 6 por cuadro).
    if (frame > 180 && (frame + 1) % 180 > 4) steady = Math.max(steady, thinking);
  }
  assert.equal(last.size, 80, 'todos pensaron');
  assert.ok(most <= MIND.perFrame && MIND.perFrame <= 16, `${most} pensaron en un mismo cuadro`);
  assert.ok(steady <= 10, `lejos de los tirones, ${steady} pensaron en un mismo cuadro: se amontonaron`);
  assert.ok(longest <= 2 * MIND.tick, `alguien pasó ${longest.toFixed(2)} s sin pensar`);
});

test('sentado en la banca no se mueve por miedo: mira desde su sitio, sin meterse en el espaldar ni salir corriendo', async () => {
  const nav = plaza();
  // Mira hacia +Z; el espaldar le queda 20 cm detrás.
  const collisions = solids([box(29, 19.6, 31, 19.8, 1.1)]);
  const seated = await walker([30, 0, 20], nav, 'senora', { fijo: { stance: 'banca' }, collisions });
  const victim = await walker([33, 0, 24], nav);
  const s = scene([seated, victim]);
  const player = new THREE.Vector3(34, 0, 24);
  run(s, .3, player);
  stand(victim);
  victim.position.set(33, 0, 24);
  temper(seated, 'miedoso');
  const home = seated.position.clone();
  // Un raponazo a 5 m, de frente y algo a la derecha: lo ve y lo oye.
  victim._robadoTimer = 10;
  victim.alarmedByTheft(player);
  let moved = 0, inside = 0, scared = false, looked = 0;
  run(s, 4, player, () => {
    moved = Math.max(moved, Math.hypot(seated.position.x - home.x, seated.position.z - home.z));
    if (solidAt(collisions, seated.position.x, 0, seated.position.z)) inside++;
    if (seated.mind.aware.level === 3) scared = true;
    looked = Math.max(looked, Math.abs(seated.mind.gaze(seated.stance) ?? 0));
  });
  assert.ok(scared, 'se asustó');
  assert.ok(moved < .02, `se corrió ${moved.toFixed(2)} m sentado`);
  assert.equal(inside, 0, 'se metió en el espaldar');
  assert.equal(seated.stance, 'banca');
  assert.equal(seated.fleeTimer, 0, 'no salió corriendo');
  assert.ok(looked > .3, `volteó a mirar ${looked.toFixed(2)} rad`);
});

test('de pie, el paso atrás no atraviesa un poste: se aparta hacia el lado libre; sin sitio a ningún lado, se queda', async () => {
  for (const boxed of [false, true]) {
    const nav = plaza();
    // Mira hacia +Z, hacia el robo. Un poste de 24 cm le queda 35 cm detrás; encajonado, también hay muros a los lados.
    const list = [box(29.88, 19.53, 30.12, 19.77)];
    if (boxed) list.push(box(29.3, 18, 29.5, 21), box(30.5, 18, 30.7, 21));
    const collisions = solids(list);
    const witness = await walker([30, 0, 20], nav, 'senora', { collisions });
    const victim = await walker([30, 0, 26], nav);
    const s = scene([witness, victim]);
    const player = new THREE.Vector3(31, 0, 26);
    run(s, .3, player);
    stand(witness, 0); stand(victim);
    witness.position.set(30, 0, 20); victim.position.set(30, 0, 26);
    temper(witness, 'miedoso');
    const start = witness.position.clone();
    victim._robadoTimer = 10;
    victim.alarmedByTheft(player);
    let backed = false, moved = 0, inside = 0;
    run(s, 3, player, () => {
      if (witness.mind.aware.reaction !== 1) return;
      backed = true;
      moved = Math.max(moved, Math.hypot(witness.position.x - start.x, witness.position.z - start.z));
      if (solidAt(collisions, witness.position.x, 0, witness.position.z)) inside++;
    });
    assert.ok(backed, 'reaccionó con el paso atrás');
    assert.equal(inside, 0, `${boxed ? 'encajonado' : 'con el poste'}: ${inside} cuadros dentro de algo sólido`);
    if (boxed) assert.ok(moved < .02, `encajonado se movió ${moved.toFixed(2)} m`);
    else assert.ok(moved > .3, `no se apartó (${moved.toFixed(2)} m)`);
  }
});

test('en cada apoyo comprueba el poste, la caneca y las bolsas del sardinel, incluso fuera de las cajas de paredes', async () => {
  for (const kind of ['farola', 'caneca', 'bolsas', 'arriba']) for (const hz of [20, 120]) {
    const collisions = new CollisionSystem(), dt = 1 / hz;
    const n = await walker([20, 0, 20], plaza(), 'estudiante', { collisions });
    const s = scene([n]), player = new THREE.Vector3(30, 0, 20);
    const farol = kind === 'farola', y = kind === 'arriba' ? 4 : 0;
    const halfX = farol ? .14 : kind === 'caneca' ? .4 : .9, halfZ = farol ? .14 : .18;
    collisions.addFallObstacle(20-halfX, 19.47-halfZ, 20+halfX, 19.47+halfZ, y,
      y + (farol ? 5 : kind === 'bolsas' ? .46 : 1.08), farol ? .14 : 0);
    stand(n); run(s, .2, player, undefined, dt);
    temper(n, 'miedoso'); n.style = {};
    s.minds.emit('choque', 20, 24, 25, 1, null, 0);
    run(s, 1.7, player, () => {
      const dx = Math.abs(n.position.x-20), dz = Math.abs(n.position.z-19.47);
      const clearance = farol ? Math.hypot(dx, dz)-.14 : Math.hypot(Math.max(0,dx-halfX), Math.max(0,dz-halfZ));
      if (y === 0) assert.ok(clearance >= AVOID.body - 1e-6, `${kind}, ${hz} Hz, margen ${clearance}`);
      return n.fleeTimer <= 0;
    }, dt);
    assert.ok(n.fleeTimer > 0, 'encontró la salida');
    if (y === 0) assert.ok(Math.abs(n.position.x - 20) > .3, 'se apartó del objeto');
    else assert.ok(n.position.z < 19.5 && n.position.x === 20, 'el objeto de arriba no le impide retroceder');
    n.dispose(); s.minds.dispose();
  }
});

test('de pie en el borde del andén, el paso atrás no se sale de la red: se aparta de lado', async () => {
  // La fila de arriba (z < 1) no es andén; el testigo está a 30 cm del borde, de espaldas a él.
  const nav = navFrom(['#'.repeat(30), ...Array.from({ length: 19 }, () => '.'.repeat(30))]);
  const witness = await walker([30, 0, 1.3], nav, 'senora');
  const victim = await walker([30, 0, 7], nav);
  const s = scene([witness, victim]);
  const player = new THREE.Vector3(31, 0, 7);
  run(s, .3, player);
  stand(witness, 0); stand(victim);
  witness.position.set(30, 0, 1.3); victim.position.set(30, 0, 7);
  temper(witness, 'miedoso');
  const start = witness.position.clone();
  victim._robadoTimer = 10;
  victim.alarmedByTheft(player);
  let backed = false, moved = 0, offNet = 0;
  run(s, 3, player, () => {
    if (witness.mind.aware.reaction !== 1) return;
    backed = true;
    moved = Math.max(moved, Math.hypot(witness.position.x - start.x, witness.position.z - start.z));
    if (!nav.isWalkableAt(witness.position.x, witness.position.z)) offNet++;
  });
  assert.ok(backed);
  assert.equal(offNet, 0, 'se salió de la red');
  assert.ok(moved > .3, `no se apartó (${moved.toFixed(2)} m)`);
});

test('el vendedor atiende su puesto: no tiene mente aunque tenga arquetipo', async () => {
  const nav = plaza();
  const seller = await walker([30, 0, 20], nav, 'vendedor', { fijo: { stance: 'atender' } });
  seller.isVendor = true; // como Bogota._vendor
  const other = await walker([34, 0, 20], nav);
  const s = scene([seller, other]);
  run(s, .2, new THREE.Vector3(32, 0, 22));
  assert.ok(seller.person, 'tiene arquetipo');
  assert.equal(seller.mind, null);
  assert.deepEqual(s.minds.minds.map(m => m.npc), [other]);
});

/** Un audio de mentira con lo que usa NpcConversations: cargado, suena hasta que se para. */
class FakeSound {
  constructor() { this.id = 0; this.playingId = null; this.unloaded = false; }
  state() { return 'loaded'; }
  play() { this.playingId = ++this.id; return this.playingId; }
  playing(id) { return this.playingId === id; }
  stop(id) { if (this.playingId === id) this.playingId = null; }
  volume() {}
  duration() { return 3; }
  unload() { this.unloaded = true; }
}

test('quien ya está conversando mira a los ojos del otro y puede retomar el vistazo de paso', async () => {
  const nav = plaza();
  const a = await walker([20, 0, 20], nav), b = await walker([21.1, .12, 20], nav);
  const s = scene([a, b]);
  const player = new THREE.Vector3(20, 0, 28);
  run(s, .2, player);
  stand(a, Math.PI / 2); stand(b, -Math.PI / 2);
  const eyes = b.position.clone().add(new THREE.Vector3(-.084, 1.69, 0));
  b.character.eyePosition = target => target.copy(eyes);
  let pose;
  a.character.update = (_dt, params) => { pose = params; };
  a.mind.gaze = () => .62;
  a.talk = { partner: b, ready: true };
  b.talk = { partner: a, ready: false };
  a.update(1 / 30, { player });
  assert.equal(pose.conversationEye, null);
  assert.equal(pose.look, .62);

  b.talk.ready = true;
  a.update(1 / 30, { player });
  assert.ok(pose.conversationEye.equals(eyes), 'también llega al modelo liviano');
  assert.equal(pose.look, 0);

  a.mind.leaveTalk();
  a.update(1 / 30, { player });
  assert.equal(pose.conversationEye, null);
  assert.equal(pose.look, .62);
  a.dispose(); b.dispose();
});

test('quien conversa y reacciona (se asusta o se arrima a mirar) deja la charla: se corta para los dos, se calla la voz y nadie sigue hablando solo', async () => {
  for (const caso of ['susto', 'corrillo']) {
    const nav = plaza();
    const a = await walker([20, 0, 20], nav), b = await walker([22, 0, 20], nav);
    const s = scene([a, b]);
    const player = new THREE.Vector3(20, 0, 26);
    run(s, .2, player);
    stand(a, Math.PI / 2); stand(b, -Math.PI / 2);
    temper(a, caso === 'susto' ? 'miedoso' : 'curioso'); temper(b, 'indiferente');
    a._voz = 'conversa_a'; b._voz = 'conversa_b';
    const conversation = {
      id: 'prueba', hablantes: { A: { voz: a._voz, sexo: npcSexo(a) }, B: { voz: b._voz, sexo: npcSexo(b) } },
      lineas: [{ hablante: 'A', texto: 'Uno.', file: 'a1' }, { hablante: 'B', texto: 'Dos.', file: 'b1' }, { hablante: 'A', texto: 'Tres.', file: 'a2' }]
    };
    const sounds = [];
    const talks = new NpcConversations({ conversations: [conversation], random: () => 0, load: () => { const x = new FakeSound(); sounds.push(x); return x; } });
    let ms = 0;
    const talking = () => { ms += 1000 / 30; talks.update(player, [a, b], ms); };
    run(s, 2.5, player, talking);
    const speaker = [a, b].find(n => n._bubbleTimer > 0);
    assert.ok(a.talk && b.talk && sounds.some(x => x.playingId) && speaker, `${caso}: conversan y uno tiene la palabra, con su frase en pantalla`);
    // Una pelea: a 3 m del miedoso, o a 12 m del curioso (se arrima a mirar cuando ve que el primer golpe no fue el
    // único: para llegar a tiempo a uno solo le queda lejos). Al indiferente, a 12 m, no le hace nada.
    const fighter = { position: caso === 'susto' ? new THREE.Vector3(17, 0, 20) : new THREE.Vector3(21, 0, 32) };
    let reactedAt = null, endedAt = null, backed = false, frames = 0, alone = false;
    run(s, 3, player, t => {
      if (frames++ % 30 === 0) window.dispatchEvent(new CustomEvent('street-fight', { detail: { attacker: fighter } }));
      // Ya en el cuadro en que se va, antes de que el sistema de conversaciones lo note, el otro no queda en la charla.
      if (!a.talk && b.talk) alone = true;
      talking();
      const aware = a.mind.aware;
      if (aware.reaction === 1) backed = true;
      if (reactedAt === null && (aware.reaction !== 0 || aware.watching)) reactedAt = t;
      if (endedAt === null && !talks.busy) endedAt = t;
    });
    assert.ok(reactedAt !== null, `${caso}: reaccionó`);
    assert.ok(endedAt !== null && endedAt - reactedAt <= 1 / 15 + 1e-9, `${caso}: la charla siguió ${(endedAt - reactedAt).toFixed(2)} s después de reaccionar`);
    assert.equal(a.talk, null); assert.equal(b.talk, null);
    assert.ok(!alone, `${caso}: el otro se quedó un cuadro en la charla, hablando solo`);
    assert.ok(sounds.every(x => x.playingId === null && x.unloaded), `${caso}: la voz se calló y se soltaron los audios`);
    assert.ok(!(speaker._bubbleTimer > 0), `${caso}: la frase de quien hablaba se borró`);
    if (caso === 'susto') {
      assert.ok(backed, 'retrocedió de cara al peligro');
      assert.ok(a.fleeTimer > 0 || Math.hypot(a.position.x - 17, a.position.z - 20) > 6, 'y se fue');
    } else {
      assert.ok(a.mind.aware.watching, 'se fue a mirar la pelea');
      assert.ok(a.target && Math.hypot(a.position.x - 21, a.position.z - 32) < 11.5, 'y ya va para allá');
    }
    // El otro no se queda en la charla: sigue con lo suyo.
    assert.notEqual(b.stance, 'hablar');
    a.dispose(); b.dispose();
  }
});

test('quien va a mirar una pelea o ya la está mirando no se pone a conversar: está pendiente de otra cosa', async () => {
  const nav = plaza(40, 30);
  const fight = new THREE.Vector3(40, 0, 30);
  // Dos curiosos juntos a 10 m de la pelea; el jugador es quien pelea y los tiene a menos de 8 m al llegar.
  const a = await walker([30, 0, 30], nav), b = await walker([30, 0, 32], nav);
  const s = scene([a, b]);
  run(s, .2, fight);
  for (const n of [a, b]) { stand(n, Math.PI / 2); temper(n, 'curioso'); }
  const conversation = {
    id: 'prueba', hablantes: { A: { sexo: npcSexo(a) }, B: { sexo: npcSexo(b) } },
    lineas: [{ hablante: 'A', texto: 'Uno.', file: 'a1' }, { hablante: 'B', texto: 'Dos.', file: 'b1' }]
  };
  const talks = new NpcConversations({ conversations: [conversation], random: () => 0, load: () => new FakeSound() });
  let ms = 0, talkedWatching = 0, watched = 0;
  const blow = fighting(10, fight);
  run(s, 10, fight, t => {
    blow(t);
    ms += 1000 / 30;
    talks.update(fight, [a, b], ms);
    for (const n of [a, b]) if (n.mind.aware.watching) { watched++; if (n.talk) talkedWatching++; }
  });
  assert.ok(watched > 0 && a.mind.aware.watching && b.mind.aware.watching, 'los dos se fueron a mirar');
  assert.equal(talkedWatching, 0, 'nadie conversó mientras miraba');
  assert.ok(!talks.busy, 'no arrancó ninguna charla');
  a.dispose(); b.dispose();
});

test('el miedoso ante una pelea la mira de lejos, a 8 a 10 m, o se va; el indiferente que pasa a menos de 10 m afloja el paso y voltea a mirarla, y el que no se detiene sigue su camino', async (t) => {
  // De los indiferentes que pasan, una parte se detiene unos segundos (tests/npc-corrillo.test.js): aquí, ninguno.
  const passStop = REACT.passStop;
  REACT.passStop = 0;
  t.after(() => { REACT.passStop = passStop; });
  const nav = plaza(40, 30);
  const fight = new THREE.Vector3(40, 0, 30);
  // Dos miedosos a 9 y 13 m que la miran de lejos, uno a 6 m que también querría pero le queda cerca, y uno que se va.
  const far9 = await walker([31, 0, 30], nav, 'senora'), far13 = await walker([40, 0, 43], nav, 'senora');
  const near6 = await walker([46, 0, 30], nav, 'senora'), leaves = await walker([40, 0, 19], nav, 'senora');
  // El indiferente pasa caminando a 7 m.
  const passer = await walker([30, 0, 37], nav, 'oficinista');
  const people = [far9, far13, near6, leaves, passer];
  const s = scene(people);
  run(s, .2, fight);
  for (const n of [far9, far13, near6, leaves]) {
    stand(n, Math.atan2(fight.x - n.position.x, fight.z - n.position.z));
    n.mind.temper = { ...n.mind.temper, ...TEMPERS.miedoso, tipo: 'miedoso', far: n === leaves ? 0 : 1 };
  }
  temper(passer, 'indiferente');
  const route = [];
  for (let x = 32; x <= 56; x += 2) route.push(new THREE.Vector3(x, 0, 37));
  passer.route = route; passer.routeIndex = 0; passer.target = route[0]; passer.wait = 0; passer.stance = null;
  const blow = fighting(10, fight);
  let closest = { far9: Infinity, far13: Infinity }, near = 0, looking = 0, slowed = 0, farPace = 0, passerWatched = false, stopped = 0, lastX = passer.position.x;
  const fled = new Set();
  run(s, 10, fight, t => {
    blow(t);
    for (const [key, n] of [['far9', far9], ['far13', far13]]) {
      const a = n.mind.aware;
      if (a.watching && !n.target) closest[key] = Math.min(closest[key], Math.hypot(n.position.x - fight.x, n.position.z - fight.z));
    }
    for (const n of people) if (n.fleeTimer > 0) fled.add(n);
    // El que pasa: lejos va a su paso; desde que la tiene a menos de 10 m (y un momento para notarlo), afloja y la mira.
    const g = passer.mind.gaze(null), d = Math.hypot(passer.position.x - fight.x, passer.position.z - fight.z);
    if (d > REACT.passBy + .5) farPace = Math.max(farPace, passer.mind.paceFactor());
    else if (d < REACT.passBy - 1) {
      near++;
      if (g !== null && Math.abs(g) > .3) looking++;
      if (passer.mind.paceFactor() === REACT.slow) slowed++;
    }
    if (t > .5 && passer.position.x - lastX < 1e-4) stopped++;
    lastX = passer.position.x;
    if (passer.mind.aware.watching) passerWatched = true;
  });
  for (const [key, n] of [['far9', far9], ['far13', far13]]) {
    const a = n.mind.aware, d = Math.hypot(n.position.x - fight.x, n.position.z - fight.z);
    assert.ok(a.watching && a.watchFar && !n.target, `${key}: mira de lejos`);
    assert.ok(d >= 8 && d <= 10 && closest[key] >= 8, `${key}: a ${d.toFixed(1)} m (lo más cerca, ${closest[key].toFixed(1)})`);
    assert.ok(angleTo(n, fight) < .35, `${key}: de cara a la pelea`);
    assert.ok(!fled.has(n), `${key}: no huyó`);
  }
  assert.ok(fled.has(near6) && !near6.mind.aware.watching, 'a 6 m no se queda: huye');
  assert.ok(fled.has(leaves) && Math.hypot(leaves.position.x - fight.x, leaves.position.z - fight.z) > 14, 'el que no quiere mirar se va');
  assert.equal(passerWatched, false, 'el indiferente no se arrima ni toma puesto');
  assert.equal(farPace, 1, 'a más de 10 m va a su paso');
  assert.ok(near > 60 && slowed >= near * .9, `a menos de 10 m afloja el paso (${slowed} de ${near} cuadros)`);
  assert.ok(looking >= near * .8, `y la mira mientras pasa, no de reojo (${looking} de ${near} cuadros)`);
  assert.equal(stopped, 0, 'sin detenerse');
  assert.ok(passer.target && passer.position.x > 36, `sigue su camino (x = ${passer.position.x.toFixed(1)})`);
});

test('asustado en plena calzada no se queda ahí: sale al andén que no lo acerca al peligro (sigue o se devuelve) y ahí reacciona', async () => {
  // Andén arriba (z 0..6), calzada que se cruza (z 8..16) y andén abajo (z 18..). Cruza de arriba abajo por x = 20.
  const map = Array.from({ length: 14 }, (_, z) => Array.from({ length: 30 }, () => (z >= 4 && z <= 8 ? 'road' : 'sidewalk')));
  // La pelea, a 4 m de la cebra: a unos 9 m de él en mitad de la calzada y a menos de 16 m del andén por el que sale.
  for (const [caso, fighterZ, exitZ] of [['peligro adelante', 20, 'atras'], ['peligro atrás', 4, 'adelante']]) {
    const nav = new PedestrianNavigation(map, 2, { isCrossing: x => x === 10 });
    const npc = await walker([20, 0, 2], nav, 'senora');
    const route = [];
    for (let z = 4; z <= 24; z += 2) route.push(new THREE.Vector3(20, 0, z));
    npc.route = route; npc.routeIndex = 0; npc.target = route[0]; npc.wait = 0; npc.stance = null;
    const s = scene([npc]);
    const player = new THREE.Vector3(24, 0, fighterZ);
    run(s, 1 / 30, player);
    temper(npc, 'miedoso');
    npc.mind.temper.far = 0;
    const onRoad = () => nav.nodes[nav.nodeAt(npc.position.x, npc.position.z)]?.crossing;
    // Cruza hasta la mitad de la calzada.
    run(s, 20, player, () => npc.position.z < 12);
    assert.ok(onRoad() && npc.mind.crossing.state === 2, `${caso}: va cruzando`);
    const z0 = npc.position.z;
    let still = 0, worstStill = 0, reactedOnRoad = false, reacted = null, last = npc.position.clone(), frames = 0;
    run(s, 6, player, t => {
      if (frames++ % 30 === 0) window.dispatchEvent(new CustomEvent('street-fight', { detail: { attacker: { position: player } } }));
      const step = npc.position.distanceTo(last);
      last.copy(npc.position);
      if (onRoad()) {
        still = step < .2 / 30 ? still + 1 / 30 : 0;
        worstStill = Math.max(worstStill, still);
        if (npc.mind.aware.reaction !== 0) reactedOnRoad = true;
      } else if (reacted === null && (npc.mind.aware.reaction !== 0 || npc.fleeTimer > 0)) reacted = { t, z: npc.position.z };
    });
    assert.ok(worstStill < .1, `${caso}: quieto en la calzada ${worstStill.toFixed(2)} s`);
    assert.equal(reactedOnRoad, false, `${caso}: reaccionó en plena calzada`);
    assert.ok(reacted, `${caso}: ya en el andén, reaccionó`);
    // Salió por el lado que no lo acerca al peligro.
    if (exitZ === 'atras') assert.ok(reacted.z < z0 && reacted.z <= 7.5, `${caso}: se devolvió (salió en z = ${reacted.z.toFixed(1)})`);
    else assert.ok(reacted.z > z0 && reacted.z >= 16.5, `${caso}: terminó de cruzar (salió en z = ${reacted.z.toFixed(1)})`);
    npc.dispose();
  }
});

test('huyendo a su paso de siempre, para lejos: pasados 25 m y 3 s sin ver el peligro, no sigue corriendo hasta que se le acabe la huida', async () => {
  const nav = plaza();
  const victim = await walker([16, 0, 20], nav); // 1,3 m/s: corre a 3,1 m/s
  const s = scene([victim]);
  const player = new THREE.Vector3(15, 0, 20);
  run(s, .2, player);
  stand(victim);
  victim._robadoTimer = 10;
  victim.alarmedByTheft(player);
  run(s, .5, player);
  victim.fleeTimer = 30; // una huida larga: si para, es por la distancia
  let stoppedAt = null, stopDistance = null;
  run(s, 25, player, t => {
    if (stoppedAt === null && !(victim.fleeTimer > 0)) { stoppedAt = t; stopDistance = Math.hypot(victim.position.x - player.x, victim.position.z - player.z); }
  });
  assert.ok(stoppedAt !== null, 'siguió huyendo los 30 s');
  assert.ok(stopDistance >= REACT.safe - .5 && stopDistance <= 36, `paró a ${stopDistance.toFixed(1)} m (a los ${stoppedAt.toFixed(1)} s)`);
  assert.ok(stoppedAt < 15, `paró a los ${stoppedAt.toFixed(1)} s`);
});

test('quien se está parando del piso cuando se asusta no retrocede ni huye todavía: mira desde ahí', async () => {
  const nav = plaza();
  const victim = await walker([30, 0, 20], nav), witness = await walker([30, 0, 25], nav, 'senora');
  const s = scene([victim, witness]);
  const player = new THREE.Vector3(31, 0, 20);
  run(s, .2, player);
  stand(victim); stand(witness, Math.PI);
  temper(witness, 'miedoso');
  // Se estaba levantando de agacharse (Npc._stopCowering): todavía no tiene la cadera arriba.
  witness._riseLeft = 5;
  const start = witness.position.clone();
  victim._robadoTimer = 10;
  victim.alarmedByTheft(player);
  let flinched = false, backed = false;
  run(s, REACT.flinch - .2, player, () => {
    if (witness.mind.aware.reaction === 3) flinched = true;
    if (witness.mind.aware.reaction === 1) backed = true;
  });
  assert.ok(flinched && !backed, 'se quedó mirando');
  assert.ok(witness.position.distanceTo(start) < .02, 'no se movió');
});

test('de pie, el paso atrás mira cada cuadro: si algo se le atraviesa a medio retroceso, no se mete en ello', async () => {
  const nav = plaza();
  const boxes = [];
  const collisions = solids(boxes);
  const victim = await walker([30, 0, 20], nav), witness = await walker([30, 0, 24], nav, 'senora', { collisions });
  const s = scene([victim, witness]);
  const player = new THREE.Vector3(31, 0, 20);
  run(s, .2, player);
  stand(victim); stand(witness, Math.PI);
  temper(witness, 'miedoso');
  witness.mind.temper.far = 0;
  victim._robadoTimer = 10;
  victim.alarmedByTheft(player);
  run(s, 2, player, () => witness.mind.aware.reaction !== 1 || witness.mind.system.time < witness.mind.aware.reactionAt);
  assert.equal(witness.mind.aware.reaction, 1, 'empezó a retroceder');
  // Ya decidido hacia dónde, aparece algo justo detrás (un carro que se parquea, otro puesto).
  const a = witness.mind.aware, p = witness.position;
  const cx = p.x + a.backX * .75, cz = p.z + a.backZ * .75;
  boxes.push(box(cx - .3, cz - .3, cx + .3, cz + .3));
  assert.ok(!solidAt(collisions, p.x, 0, p.z), 'todavía no lo toca');
  let inside = 0;
  run(s, 1, player, () => { if (solidAt(collisions, witness.position.x, 0, witness.position.z)) inside++; });
  assert.equal(inside, 0, 'se metió en lo que se le atravesó');
});

test('empujado dentro de un poste, el paso atrás lo saca: estar ya dentro no le cierra la salida', async () => {
  const nav = plaza();
  // El poste le queda justo encima: lo empujaron dentro (el cuerpo mide 20 cm de radio).
  const collisions = solids([box(29.9, 24.1, 30.1, 24.3)]);
  const victim = await walker([30, 0, 20], nav), witness = await walker([30, 0, 24], nav, 'senora', { collisions });
  const s = scene([victim, witness]);
  const player = new THREE.Vector3(31, 0, 20);
  run(s, .2, player);
  stand(victim); stand(witness, Math.PI);
  temper(witness, 'miedoso');
  witness.mind.temper.far = 0;
  assert.ok(solidAt(collisions, witness.position.x, 0, witness.position.z), 'empieza dentro del poste');
  victim._robadoTimer = 10;
  victim.alarmedByTheft(player);
  let backed = false;
  run(s, 2, player, () => { if (witness.mind.aware.reaction === 1) backed = true; });
  assert.ok(backed, 'retrocedió');
  assert.ok(!solidAt(collisions, witness.position.x, 0, witness.position.z) || witness.fleeTimer > 0, 'salió del poste');
  assert.ok(Math.hypot(witness.position.x - 30, witness.position.z - 24) > .3, 'se movió');
});

test('un atropello no es culpa del jugador que pasaba al lado: solo cuenta como suyo el golpe que dio él', async () => {
  for (const by of ['carro', 'jugador']) {
    const nav = plaza();
    const hit = await walker([30, 0, 20], nav), witness = await walker([30, 0, 26], nav, 'vendedor');
    const s = scene([hit, witness]);
    const player = new THREE.Vector3(31.5, 0, 20); // a 1,5 m del golpeado
    run(s, .2, player);
    stand(hit, Math.PI / 2); stand(witness, Math.PI);
    temper(witness, 'avisador');
    const reports = [];
    window.addEventListener('npc-police-report', e => reports.push(e.detail));
    // Como TrafficSystem al atropellar (sin atacante) o como el golpe del jugador (MeleeCombat, con atacante).
    if (by === 'carro') hit.takeHit({ damage: 10, dir: { x: -1, z: 0 }, knockback: 2, weapon: 'carro' });
    else hit.takeHit({ damage: 10, attacker: { position: player }, weapon: 'punos', attackId: 1 });
    // El avisador, a 6 m, se queda mirando un momento antes de avisar (de 3 a 5 s, o hasta que se acaba).
    run(s, by === 'carro' ? 2 : 7, player);
    const victimGrudge = hit.mind.aware.memory.grudge(s.minds.time), witnessGrudge = witness.mind.aware.memory.grudge(s.minds.time);
    if (by === 'carro') {
      assert.equal(victimGrudge, 0, 'el atropellado no culpa al jugador');
      assert.equal(witnessGrudge, 0, 'el testigo tampoco');
      assert.equal(reports.length, 0, 'nadie llama a la policía por el jugador');
    } else {
      assert.ok(victimGrudge > .5 && witnessGrudge > 0, 'el golpe del jugador sí se recuerda');
      assert.equal(reports.length, 1);
    }
    hit.dispose(); witness.dispose();
  }
});

test('reciclado en otra calle (relocate) la mente vuelve a empezar: sin corrillo, susto ni cruce a medias; recuerda lo que vio', async () => {
  const nav = plaza(40, 30);
  const fight = new THREE.Vector3(40, 0, 30);
  const npc = await walker([31, 0, 30], nav, 'estudiante');
  const s = scene([npc]);
  run(s, .2, fight);
  stand(npc, Math.PI / 2);
  temper(npc, 'curioso');
  const blow = fighting(6, fight);
  run(s, 6, fight, blow);
  const a = npc.mind.aware, scene0 = a.watching;
  assert.ok(scene0 && scene0.watchers === 1, 'mira la pelea');
  npc.mind.aware.memory.remember('pelea', 1, s.minds.time);
  // Lo que haría PedestrianCrowd al reciclarlo: lo pone en otra parte con otra ruta y le reinicia la mente.
  npc.position.set(10, 0, 10);
  npc.route = [new THREE.Vector3(12, 0, 10), new THREE.Vector3(20, 0, 10)]; npc.routeIndex = 0; npc.target = npc.route[0]; npc.wait = 0;
  npc.mind.reset();
  assert.equal(a.watching, null);
  assert.equal(scene0.watchers, 0, 'soltó su puesto del corrillo');
  assert.equal(a.reaction, 0); assert.equal(a.level, 0); assert.equal(npc.mind.side, 0); assert.equal(npc.mind.crossing.state, 0);
  assert.ok(a.memory.grudge(s.minds.time) > 0, 'es la misma persona: se acuerda');
  run(s, 3, fight);
  assert.ok(npc.position.x > 13, `sigue su ruta nueva (x = ${npc.position.x.toFixed(1)})`);
});

test('reciclado mientras conversa: la charla se corta para los dos, sin nadie hablando solo', async () => {
  const nav = plaza();
  const a = await walker([20, 0, 20], nav), b = await walker([22, 0, 20], nav);
  const s = scene([a, b]);
  const player = new THREE.Vector3(20, 0, 26);
  run(s, .2, player);
  stand(a, Math.PI / 2); stand(b, -Math.PI / 2);
  const conversation = {
    id: 'prueba', hablantes: { A: { sexo: npcSexo(a) }, B: { sexo: npcSexo(b) } },
    lineas: [{ hablante: 'A', texto: 'Uno.', file: 'a1' }, { hablante: 'B', texto: 'Dos.', file: 'b1' }, { hablante: 'A', texto: 'Tres.', file: 'a2' }]
  };
  const sounds = [];
  const talks = new NpcConversations({ conversations: [conversation], random: () => 0, load: () => { const x = new FakeSound(); sounds.push(x); return x; } });
  let ms = 0;
  const talking = () => { ms += 1000 / 30; talks.update(player, [a, b], ms); };
  run(s, 2.5, player, talking);
  assert.ok(a.talk && b.talk && talks.busy, 'conversan');
  // PedestrianCrowd lo recicla en otra calle.
  a.position.set(10, 0, 10);
  a.route = [new THREE.Vector3(12, 0, 10), new THREE.Vector3(20, 0, 10)]; a.routeIndex = 0; a.target = a.route[0]; a.wait = 0;
  a.mind.reset();
  assert.equal(a.talk, null); assert.equal(b.talk, null, 'el otro no se queda hablando solo');
  assert.ok(!(a._bubbleTimer > 0) && !(b._bubbleTimer > 0), 'las frases se borraron');
  talking();
  assert.ok(!talks.busy, 'la conversación terminó');
  assert.ok(sounds.every(x => x.playingId === null), 'la voz se calló');
  a.dispose(); b.dispose();
});

test('escondido (fuera de district.npcs) no piensa ni ocupa un puesto del corrillo; al volver piensa otra vez', async () => {
  const nav = plaza(40, 30);
  const fight = new THREE.Vector3(40, 0, 30);
  const a = await walker([31, 0, 30], nav, 'estudiante'), b = await walker([49, 0, 30], nav, 'estudiante');
  const s = scene([a, b]);
  run(s, .2, fight);
  for (const n of [a, b]) { stand(n, Math.atan2(fight.x - n.position.x, fight.z - n.position.z)); temper(n, 'curioso'); }
  const blow = fighting(10, fight);
  run(s, 2, fight, blow);
  const scene0 = a.mind.aware.watching;
  assert.ok(scene0 && b.mind.aware.watching === scene0 && scene0.watchers === 2);
  // PedestrianCrowd.hide lo saca de la lista de la calle.
  s.district.npcs.splice(s.district.npcs.indexOf(b), 1);
  const nextTick = b.mind.nextTick;
  run(s, 2, fight, t => blow(t + 2));
  assert.equal(b.mind.aware.watching, null, 'soltó su puesto');
  assert.equal(scene0.watchers, 1);
  assert.equal(b.mind.nextTick, nextTick, 'no pensó escondido');
  s.district.npcs.push(b);
  run(s, 1, fight);
  assert.ok(b.mind.nextTick > nextTick, 'de vuelta en la calle, piensa');
});

test('el golpe de carro crea una escena en su piso, el roce no y una pelea al lado sigue siendo independiente', async () => {
  const npc = await walker([20, 0, 20], plaza());
  const s = scene([npc]), sys = s.minds, player = new THREE.Vector3(38, 0, 20);
  run(s, .2, player);
  stand(npc); temper(npc, 'curioso');
  const crash = (severity, y) => window.dispatchEvent(new CustomEvent('vehicle-impact', { detail: { x: 20, y, z: 26, severity } }));
  const start = sys.bus.count;
  crash(.19, 0); crash(NaN, 0);
  assert.equal(sys.bus.count, start);
  crash(.28, 0);
  assert.equal(sys.bus.sceneNear(20, 26, 4, sys.time), null);
  sys.bus.clear();
  npc.mind.aware.seen = 0;
  crash(1, 5);
  run(s, .32, player);
  assert.equal(npc.mind.aware.level, 0);
  assert.equal(sys.bus.sceneNear(20, 26, 4, sys.time, 0), null);
  crash(1, 0);
  run(s, .32, player);
  assert.ok(npc.mind.aware.level >= 1);
  assert.equal(npc.mind.aware.threatKind, 'choque');
  assert.equal(npc.mind.aware.threat, null);
  assert.ok(npc.mind.startledUntil > sys.time);
  const accident = sys.bus.sceneNear(20, 26, 4, sys.time, 0);
  assert.equal(accident.kind, 'choque');
  sys.emit('pelea', 21, 26, 12, .8, sys._playerAgent, 0);
  assert.equal(sys.bus.sceneNear(21, 26, 4, sys.time, 0).kind, 'pelea');
  assert.equal(accident.hits, 1);
  assert.equal(accident.origin, null);
  const n = sys.bus.count;
  sys.dispose();
  crash(1, 0);
  assert.equal(sys.bus.count, 0);
  assert.ok(n > 0);
});

test('al oír un choque detrás mira, cambia el peso, frena el retroceso y pivota hacia la salida de la red', async () => {
  for (const hz of [20, 60, 120]) {
    const npc = await walker([20, 0, 20], plaza(), 'estudiante'), dt = 1 / hz;
    const s = scene([npc]), player = new THREE.Vector3(28, 0, 20);
    stand(npc);
    run(s, .15, player, undefined, dt);
    stand(npc); temper(npc, 'miedoso'); npc.style = {};
    let pose;
    await npc.preload();
    npc.lodChar.update = npc.fullChar.update = (_dt, p) => { pose = p; };
    const a = npc.mind.aware;
    let looked = false, backed = false, peak = 0, distance = 0, jog = 0;
    let before = 20, yaw = 0, minPitch = 0, maxPitch = 0;
    window.dispatchEvent(new CustomEvent('vehicle-impact', { detail: { x: 20, y: 0, z: 16, severity: 1 } }));
    run(s, 1.85, player, () => {
      const sample = pose.pedestrianMotion, speed = (npc.position.z - before) / dt;
      if (pose.startle && pose.look > .025 && !npc.root.rotation.y) looked = true;
      if (a.backing) {
        minPitch = Math.min(minPitch, sample.pitch);
        peak = Math.max(peak, speed);
        if (pose.movement?.guardBacking && Math.cos(npc.root.rotation.y) < 0) backed = true;
        if (a.reactionUntil - s.minds.time < .15) {
          assert.ok(speed < .48, 'descarga el paso antes de salir');
          maxPitch = Math.max(maxPitch, sample.pitch);
        }
      }
      if (npc.fleeTimer > 0) {
        if (!distance) distance = npc.position.z - 20;
        assert.ok(Math.abs(npc.root.rotation.y - yaw) <= 12 * dt + 1e-6, 'sin media vuelta de un solo cuadro');
        if (a.launching && npc.target) {
          const goalYaw = Math.atan2(npc.target.x - npc.position.x, npc.target.z - npc.position.z);
          assert.ok(Math.abs(npc.root.rotation.y - goalYaw) <= Math.abs(yaw - goalYaw) + .001,
            'el primer giro ya apunta a su primera baldosa de salida');
        }
        jog = Math.max(jog, sample.jog);
      }
      before = npc.position.z; yaw = npc.root.rotation.y;
    }, dt);
    assert.ok(looked && backed, `a ${hz} Hz miró ${looked} y retrocedió ${backed}`);
    assert.ok(minPitch < -.045 && maxPitch > .025);
    assert.ok(peak > 1.5 && peak < 1.75);
    assert.ok(Math.abs(distance - REACT.back * REACT.backSpeed) < .002);
    assert.ok(jog > .6 && npc.moving && npc.fleeTimer > 0);
    assert.equal(a.memory.grudge(s.minds.time), 0, 'oír el choque no identifica al jugador');
    npc.dispose(); s.minds.dispose();
  }
});

test('mira y prepara los hombros antes de la esquiva y protege las manos ocupadas durante el susto', async () => {
  for (const hz of [20, 60, 120]) for (const hands of ['libres', 'bolsa', 'paraguas']) {
    const npc = await walker([20, 0, 20], plaza(), 'estudiante'), dt = 1 / hz;
    const { minds } = scene([npc]), player = new THREE.Vector3(0, 0, 20);
    const driver = { car: { position: player }, speed: 13 };
    stand(npc);
    npc.style = hands === 'bolsa' ? { carry: 'derecha' } : {};
    npc.person.paraguas = hands === 'paraguas' ? 0 : null;
    let pose, noticed, moved, look = 0, turn = 0, jog = 0, startled = false;
    await npc.preload();
    npc.lodChar.update = npc.fullChar.update = (_dt, p) => { pose = p; };
    for (let i = 0; i < hz * 2; i++) {
      minds.beginFrame(dt, player, [], driver);
      npc.update(dt, { player, isRaining: hands === 'paraguas', rain: .8 });
      const sample = npc._pedestrianMotion;
      if (npc.mind.carAlert) {
        noticed ??= minds.time;
        assert.equal(npc.position.distanceTo(npc.home), 0, 'primero mira');
        look = Math.min(look, pose.look);
        turn = Math.min(turn, sample.yaw);
      }
      if (npc.mind.escapeSide) {
        moved ??= minds.time;
        if (hands === 'paraguas') assert.equal(pose.stance, 'paraguas');
        if (pose.startle) startled = true;
        jog = Math.max(jog, sample.jog);
      }
      player.x += driver.speed * dt;
    }
    assert.ok(moved - noticed > .3 && moved - noticed < .5);
    assert.ok(look < -.6 && turn < -.05);
    assert.equal(startled, hands === 'libres', 'solo levanta los brazos con las manos libres');
    assert.ok(jog > .35 && Math.abs(npc.position.z - 20) > 1.4);
    assert.ok(!npc.mind.carAlert && !npc.mind.escapeSide && !npc._pedestrianMotion.jog);
    npc.dispose(); minds.dispose();
  }
});

test('la anticipación requiere un carro visible que se acerca, o un aviso si llega por detrás', async () => {
  const n = await walker([20, 0, 20], plaza()), { minds } = scene([n]);
  const position = new THREE.Vector3(2, 0, 20), driver = { car: { position }, speed: 13 };
  const alert = () => {
    minds.beginFrame(1 / 60, position, [], driver);
    assert.equal(n.mind.dodgeCar(1 / 60), false);
    return n.mind.carAlert > 0;
  };
  stand(n);
  assert.equal(alert(), true);
  position.y = 5; assert.equal(alert(), false);
  position.y = 0; driver.speed = -13; assert.equal(alert(), false);
  driver.speed = 13; n.collisions = solids([box(10, 19, 11, 21)]);
  assert.equal(alert(), false);
  n.collisions = null; stand(n, Math.PI / 2);
  assert.equal(alert(), false);
  // Pita por detrás. El umbral de esquiva también se anticipa con el pito.
  position.x = .15; driver.speed = 10; driver.avisoPito = .2;
  assert.equal(alert(), true);
  driver.speed = 0; assert.equal(alert(), false);
  assert.equal(n.position.distanceTo(n.home), 0);
  n.dispose(); minds.dispose();
});

test('esquiva el frente sin teletransportarse, mira el carro y retoma su ruta cuando pasa el baúl a 30 y 144 Hz', async () => {
  for (const hz of [30, 144]) {
    const npc = await walker([20, 0, 20], plaza());
    const { minds } = scene([npc]), dt = 1 / hz;
    const player = new THREE.Vector3(8, 0, 20);
    const driver = { car: { position: player }, speed: 13 };
    const target = new THREE.Vector3(20, 0, 30);
    npc.target = target; npc.route = [target]; npc.wait = 0;
    let active = false, cleared = false, maxStep = 0;
    for (let i = 0; i < hz * 2; i++) {
      minds.beginFrame(dt, player, [], driver);
      const old = npc.position.clone();
      npc.update(dt, { player });
      if (npc.mind.escapeSide) {
        active = true;
        assert.equal(npc.target, target);
        maxStep = Math.max(maxStep, old.distanceTo(npc.position));
      }
      if (Math.abs(player.x - 20) < 2.2) {
        assert.ok(npc.position.z > 21.3);
        cleared = true;
      }
      player.x += dt * driver.speed;
    }
    assert.ok(active && cleared);
    assert.ok(maxStep > 2 * dt && maxStep <= 3.8 * dt + 1e-6);
    assert.equal(npc.mind.escapeSide, 0);
    assert.ok(npc.position.z > 22, 'sigue andando hacia su destino');
    minds.dispose();
  }
});

test('esquiva por el lado libre y no sale corriendo ante un carro que se aleja, está parado, oculto o en el viaducto', async () => {
  const npc = await walker([20, 0, 20], plaza()), { minds } = scene([npc]);
  const pos = new THREE.Vector3(10, 0, 20);
  const driver = { car: { position: pos }, speed: 0 };
  function step() { minds.beginFrame(1 / 60, pos, [], driver); return npc.mind.dodgeCar(1 / 60); }
  stand(npc);
  assert.equal(step(), false);
  driver.speed = -13;
  assert.equal(step(), false);
  driver.speed = 13; pos.y = 5;
  assert.equal(step(), false);
  pos.y = 0;
  npc.collisions = solids([box(14, 19, 15, 21)]);
  assert.equal(step(), false);
  npc.collisions = solids([box(19, 20.6, 21, 21)]);
  assert.equal(step(), true);
  assert.ok(npc.position.z < 20);
  npc.mind.reset();
  assert.equal(npc.mind.escapeSpeed, 0);
  assert.equal(npc.mind.escapeSide, 0);
  minds.dispose();
});

test('con el pito del conductor el peatón en la trayectoria se aparta antes, sin cambiar de andén', async () => {
  const npc = await walker([20, 0, 20], plaza()), { minds } = scene([npc]), pos = new THREE.Vector3(5, 0, 20);
  const driver = { car: { position: pos }, speed: 10, avisoPito: 0 };
  stand(npc);
  minds.beginFrame(1 / 60, pos, [], driver);
  assert.equal(npc.mind.dodgeCar(1 / 60), false);
  driver.avisoPito = .85;
  minds.beginFrame(1 / 60, pos, [], driver);
  assert.equal(npc.mind.dodgeCar(1 / 60), true);
  assert.ok(npc.navigation.isSidewalkAt(npc.position));
  minds.dispose();
});

test('antes de correr comprueba todo el trayecto hasta salir del carril, incluso los obstáculos a más de un paso', async () => {
  for (const obstaculo of ['peatón', 'peatón sin cajas', 'carro', 'desnivel', 'otro piso']) {
    const nav = plaza(), npc = await walker([20, 0, 20], nav);
    const vecinos = [npc];
    const collisions = npc.collisions = new CollisionSystem();
    if (obstaculo.startsWith('peatón') || obstaculo === 'otro piso') {
      const otro = await walker([20, 0, 21.6], nav);
      stand(otro);
      if (obstaculo === 'peatón sin cajas') npc.collisions = null;
      if (obstaculo === 'otro piso') otro.position.y = 5;
      vecinos.push(otro);
    } else if (obstaculo === 'carro') {
      collisions.setVehicles([{ position: new THREE.Vector3(20, 0, 22.1), length: 4.4, width: 1.9, group: new THREE.Group() }]);
    } else npc.groundHeight = (_x, z) => z > 20.6 && z < 21.2 ? 2 : 0;
    const { minds } = scene(vecinos), dt = 1 / 60;
    const player = new THREE.Vector3(8, 0, 20), driver = { car: { position: player }, speed: 12 };
    npc.target = new THREE.Vector3(20, 0, 28); npc.route = [npc.target]; npc.wait = 0;
    for (let i = 0; i < 50; i++) {
      minds.beginFrame(dt, player, [], driver);
      for (const n of vecinos) n.update(dt, { player });
      player.x += driver.speed * dt;
    }
    const sentido = obstaculo === 'otro piso' ? 1 : -1;
    assert.ok((npc.position.z - 20) * sentido > 1.3, `${obstaculo}: quedó en z=${npc.position.z}`);
    minds.dispose();
  }
});

test('si el conductor frena o da reversa a su altura, no vuelve a meterse al lado del carro', async () => {
  for (const speed of [-2, 1, 0]) {
    const npc = await walker([20, 0, 20.45], plaza());
    const { minds } = scene([npc]), dt = 1 / 60;
    const player = new THREE.Vector3(11, 0, 20), driver = { car: { position: player }, speed: 12 };
    npc.target = new THREE.Vector3(20, 0, 12); npc.route = [npc.target]; npc.wait = 0;
    for (let i = 0; i < 260; i++) {
      if (i === 42) driver.speed = speed;
      if (i === 102 && speed === 0) driver.speed = -2;
      minds.beginFrame(dt, player, [], driver);
      npc.update(dt, { player });
      if (Math.abs(player.x - 20) < 2.2) assert.ok(npc.position.z >= 21.3, `velocidad ${speed}, z=${npc.position.z}`);
      player.x += driver.speed * dt;
    }
    assert.ok(npc.position.z < 21.3, 'retomó la ruta una vez libre');
    minds.dispose();
  }
});

test('si el carro frena cuando ya intentaba salir por un lado bloqueado, aprovecha el tiempo para tomar el otro', async () => {
  const { PasoPeatones } = await import('../src/systems/PasoPeatones.js');
  const npc = await walker([20, 0, 20.45], plaza());
  const { district, minds } = scene([npc]), car = { position: new THREE.Vector3(17.55, 0, 20), length: 4.2, width: 1.8 };
  const sistema = { car, speed: 12, game: { world: { active: district } } };
  const paso = new PasoPeatones(), dt = 1 / 60;
  stand(npc);
  npc.collisions = solids([box(19, 20.73, 21, 21)]);
  minds.beginFrame(dt, car.position, [], sistema);
  npc.update(dt, { player: car.position });
  assert.ok(npc.mind.escapeSide);
  paso.preparar(sistema, dt);
  car.position.x += .2 * paso.limite(17.55, 20, 1, 0, 17.75, 20, 1, 0, dt);
  sistema.speed = 0;
  for (let i = 0; i < 40; i++) {
    minds.beginFrame(dt, car.position, [], sistema);
    npc.update(dt, { player: car.position });
  }
  assert.ok(npc.position.z <= 18.7, `quedó en z=${npc.position.z}`);
  minds.dispose();
});

test('si el conductor queda detenido junto al cruce, el peatón espera un rato y busca otra ruta', async () => {
  const npc = await walker([20, 0, 20.45], plaza());
  const { minds } = scene([npc]), dt = 1 / 30;
  const player = new THREE.Vector3(11, 0, 20), driver = { car: { position: player }, speed: 12 };
  const target = npc.target = new THREE.Vector3(20, 0, 12);
  npc.route = [target]; npc.wait = 0;
  for (let i = 0; i < 21 + (AVOID.deadEnd + .5) * 30; i++) {
    if (i === 21) driver.speed = 0;
    minds.beginFrame(dt, player, [], driver);
    npc.update(dt, { player });
    if (i >= 21 && i < 21 + (AVOID.deadEnd - .1) * 30) assert.equal(npc.target, target);
    if (i >= 21) assert.ok(npc.position.z > 21.2);
    player.x += driver.speed * dt;
  }
  assert.notEqual(npc.target, target);
  assert.equal(npc.mind.escapeSide, 0);
  minds.dispose();
});

test('tras una pared oye el pito pero no confunde al conductor con alguien que se le viene corriendo', async () => {
  const npc = await walker([20, 0, 20], plaza()), { minds } = scene([npc]);
  const player = new THREE.Vector3(12.8, 0, 20), driver = { car: { position: player }, speed: 7, avisoPito: .85 };
  stand(npc);
  npc.collisions = solids([box(17.2, 19, 17.8, 21)]);
  minds.beginFrame(1 / 60, player, [], driver);
  window.dispatchEvent(new CustomEvent('car-honk', { detail: { x: player.x, y: 0, z: 20, driver: driver.car } }));
  for (let i = 0; i < 18; i++) {
    minds.beginFrame(1 / 60, player, [], driver);
    npc.update(1 / 60, { player });
    player.x += driver.speed / 60;
  }
  assert.equal(npc.mind.aware.threatKind, 'pito');
  assert.equal(npc.position.z, 20);
  assert.equal(npc.mind.asideLeft, 0);
  minds.dispose();
});

test('al frenar de golpe el caminante termina de apartarse y si está encerrado no atraviesa la pared', async () => {
  const { PasoPeatones } = await import('../src/systems/PasoPeatones.js');
  for (const libre of [true, false]) {
    const npc = await walker([20, 0, 20], plaza());
    const { district, minds } = scene([npc]), car = { position: new THREE.Vector3(17.55, 0, 20), length: 4.2, width: 1.8 };
    const sistema = { car, speed: 0, game: { world: { active: district } } };
    const paso = new PasoPeatones(), dt = 1 / 60;
    stand(npc);
    if (!libre) npc.collisions = solids([box(19, 20.28, 21, 21), box(19, 19, 21, 19.72)]);
    minds.beginFrame(dt, car.position, [], sistema);
    paso.preparar(sistema, dt);
    const k = paso.limite(17.55, 20, 1, 0, 17.75, 20, 1, 0, dt);
    assert.ok(k > .35 && k < .45);
    assert.ok(npc.hitLean.active && npc.mind.despejar);
    car.position.x += k * .2;
    for (let i = 0; i < 40; i++) {
      minds.beginFrame(dt, car.position, [], sistema);
      npc.update(dt, { player: car.position });
    }
    const distancia = Math.abs(npc.position.z - 20);
    if (libre) assert.ok(distancia >= 1.4);
    else assert.ok(distancia <= .08);
    assert.equal(npc.health, 100);
    assert.equal(npc.looted, false);
    npc.mind.reset();
    assert.equal(npc.mind.despejar, null);
    minds.dispose();
  }
});
