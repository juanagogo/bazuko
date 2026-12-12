import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Group, Scene, Vector3 } from 'three';
import { createCharacter } from '../src/character/character.js';
import { Npc } from '../src/entities/Npc.js';
import { CrowdGrid } from '../src/entities/npc/crowd.js';
import { MeleeCombat } from '../src/systems/MeleeCombat.js';
import { Guardia } from '../src/systems/Guardia.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';

const mundo = nodo => nodo.getWorldPosition(new Vector3());
function jugador(t, altura = 0) {
  const position = new Vector3(0, altura, 0), character = createCharacter(), root = new Group();
  root.add(character.group);
  root.position.copy(position);
  t.after(() => character.dispose());
  const p = { position, root, character, stats: { salud: 100, energia: 100 }, equippedWeapon: 'punos',
    isGrounded: true, input: { isDown: code => code === 'KeyU' }, movement: { grounded: true },
    guardia: new Guardia(), melee: new MeleeCombat(), hitLean: { kick() {} } };
  p.guardia.update(.4, p);
  p.guardia.apoyos(.4, p, position);
  character.update(.4, { combatGuard: true, movement: p.movement });
  return p;
}

async function duelo(t, distancia, altura = 0) {
  const p = jugador(t, altura);
  const n = new Npc(new Scene(), new Vector3(0, 0, distancia), { facing: Math.PI, look: {}, defenseResolve: 1,
    createModel: async () => createCharacter(), idleRandom: () => 0 });
  await n.ready;
  t.after(() => n.dispose());
  n.fullChar = n.lodChar;
  const grid = new CrowdGrid();
  grid.add(n, n.position, 0);
  grid.pinned = grid.add({ position: p.position }, p.position, 0);
  n.mind = { system: { grid }, gaze: () => 0 };
  assert.ok(n.defendAgainstTheft(p, 10, 1));
  return { n, p, grid };
}

function avanzar(n, hz, observar) {
  for (let i = 0; i <= hz * .7 && n._counterPose?.phase !== 'active'; i++) {
    n.update(1 / hz);
    observar?.(i / hz);
  }
  assert.equal(n._counterPose?.phase, 'active');
  const mano = mundo(n.character.anclaGolpe('L', 'punos'));
  return mano.distanceTo(n._counterPose.contact);
}

test('al quedar muy cerca cede un solo paso sin darse la vuelta ni empujar al jugador', async t => {
  for (const hz of [30, 60, 144]) for (const d of [.12, .32, .59, .8]) {
    const { n, p } = await duelo(t, d);
    let retrocede = false, anterior = d;
    const error = avanzar(n, hz, () => {
      assert.ok(n.position.z >= anterior - 1e-8);
      anterior = n.position.z;
      assert.ok(Math.cos(n.root.rotation.y) < -.98);
      if (n.moving) {
        assert.equal(n._counter.apoyo.guardBacking, true);
        retrocede = true;
      }
    });
    assert.equal(n._counter.apoyo.guardBacking, false);
    assert.equal(retrocede, d < .7);
    const final = d < .7 ? Math.min(d + .58, .87) : d;
    assert.ok(Math.abs(n.position.z - final) < 1e-6);
    assert.equal(p.position.lengthSq(), 0);
    assert.equal(p.stats.salud, 97);
    assert.ok(error < .05, `separación de ${error} m a ${hz} Hz`);
  }
});

test('en esquina, cede por el único costado libre sin atravesar el muro ni al vecino', async t => {
  for (const signo of [-1, 1]) {
    const { n, grid } = await duelo(t, .32);
    const vecino = new Vector3(signo * .69, 0, .38);
    grid.add({ position: vecino }, vecino, 0);
    n.collisions = new CollisionSystem();
    n.collisions.colliders.push({ box: new Box3(new Vector3(-2, 0, .69), new Vector3(2, 3, .95)) });
    const error = avanzar(n, 60, () => {
      assert.ok(n.position.z < .38);
      assert.ok(n.position.distanceTo(vecino) >= .54);
    });
    assert.ok(n.position.x * signo < -.48);
    assert.ok(error < .09);
  }
});

test('encerrado entre otros peatones recoge el codo y no atraviesa la guardia', async t => {
  for (const d of [.12, .32, .47]) {
    const { n, grid } = await duelo(t, d);
    for (const position of [new Vector3(.56, 0, d), new Vector3(-.56, 0, d), new Vector3(0, 0, d + .56)]) {
      grid.add({ position }, position, 0);
    }
    const error = avanzar(n, 60);
    assert.equal(n.position.z, d);
    assert.ok(n._counterPose.contact.z < d);
    assert.ok(error < .06, `el brazo se pasó ${error} m cuando quedaban ${d} m`);
  }
});

test('si el jugador se acerca después de que apoyó los pies, recoge el gesto sin perseguirlo', async t => {
  const { n, p } = await duelo(t, .85);
  const error = avanzar(n, 60, tiempo => {
    p.position.z = Math.min(.52, Math.max(0, (tiempo - .28) * 2.6));
    p.root.position.copy(p.position);
    p.character.update(1 / 60, { combatGuard: true, movement: p.movement });
  });
  assert.equal(n.position.z, .85);
  assert.ok(error < .06, `error de ${error} m al cerrar espacio`);
  assert.equal(p.stats.salud, 97);
});

test('al seguir andando durante una esquiva en corto, el brazo se recoge delante del cuerpo', t => {
  const p = jugador(t), m = p.melee;
  p.guardia.bajar(p.movement);
  const r = { position: new Vector3(0, 0, .39), character: { pecho: v => v.set(0, .86, .39) },
    takeHit() { assert.fail('la esquiva tuvo daño'); } };
  m.start(p);
  m.update(.085, p, [r]);
  p.position.z = .21;
  p.root.position.copy(p.position);
  r.position.x = .55;
  m.update(.035, p, [r]);
  assert.equal(m.attack.resultado, 'esquiva');
  p.character.update(.035, { action: 'golpear', movement: p.movement, attack: m.attack });
  const mano = mundo(p.character.anclaGolpe('L', 'punos'));
  assert.ok(mano.distanceTo(m.attack.contact) < .06, `error al avanzar de ${mano.distanceTo(m.attack.contact)} m`);
  assert.ok(m.attack.contact.z > p.position.z + .1);
  assert.equal(m.attack.contact.x, 0);
});

test('a distinta altura el gesto se detiene antes de la pared baja desde el primer cuadro', t => {
  for (const inicio of ['entrada', 'tarde', 'cuadro largo']) {
    const p = jugador(t, .35), m = p.melee;
    p.guardia.bajar(p.movement);
    const r = { position: new Vector3(0, 0, 1.2), character: { pecho: v => v.set(0, 1.2, 1.2) }, takeHit: () => 0 };
    const pared = [new Box3(new Vector3(-1, 0, .65), new Vector3(.5, 1.27, .7))];
    if (inicio === 'entrada') p._lastCollisions = pared;
    else if (inicio === 'cuadro largo') r.collisions = pared;
    m.start(p);
    if (inicio !== 'cuadro largo') m.update(.1, p, [r]);
    if (inicio === 'tarde') p._lastCollisions = pared;
    const hit = m.update(inicio === 'cuadro largo' ? .12 : .02, p, [r]);
    assert.equal(hit, null);
    assert.equal(m.attack.resultado, 'pared', inicio);
    assert.ok(m.attack.contact.z < .65 && m.attack.contact.z > .5);
    assert.ok(m.attack.contact.y < 1.27);
  }
});

test('la posición detrás del muro no desvía la mano ni quita prioridad a alguien visible', t => {
  function ensayar(x, z, visible) {
    const p = jugador(t, .35), m = p.melee;
    p.guardia.bajar(p.movement);
    p._lastCollisions = [new Box3(new Vector3(-.18, 0, .65), new Vector3(.82, 1.27, .7))];
    const npcs = [];
    if (x != null) npcs.push({ position: new Vector3(x, 0, z),
      character: { pecho() { assert.fail('leyó el modelo oculto'); } }, takeHit() { assert.fail('atravesó el muro'); } });
    if (visible) npcs.push(visible);
    m.start(p);
    m.update(.09, p, npcs);
    const golpe = m.update(.03, p, npcs);
    assert.equal(golpe?.target, visible);
    return { resultado: m.attack.resultado, punto: m.attack.contact };
  }
  const vacio = ensayar();
  assert.deepEqual(ensayar(.63, .84), vacio);
  assert.deepEqual(ensayar(0, -.95), vacio);
  const izq = ensayar(-.12, .92), der = ensayar(.12, .92);
  assert.equal(izq.resultado, 'pared');
  assert.equal(izq.punto.x, 0);
  assert.deepEqual(izq, der);
  const visible = { position: new Vector3(-.62, 0, 1.04), takeHit: () => 0 };
  assert.equal(ensayar(.12, .92, visible).resultado, 'golpe');
});

test('el paso se frena si se cruza un peatón detrás, incluso al saltarse cuadros', async t => {
  for (const hz of [5, 30, 60, 144]) {
    const { n, grid } = await duelo(t, .32);
    n.update(1 / hz);
    const vecino = new Vector3(0, 0, 1.12);
    grid.add({ position: vecino }, vecino, 0);
    for (let i = 0; i < hz * .45; i++) {
      n.update(1 / hz);
      assert.ok(n.position.distanceTo(vecino) >= .54 - 1e-6, `a ${hz} Hz pasó a ${n.position.distanceTo(vecino)} m`);
    }
    assert.ok(Math.abs(n.position.z - .58) < .015, `a ${hz} Hz quedó en ${n.position.z}`);
  }
});

test('si quien se cubre se aparta se acorta la retirada y el rival no vuelve a perseguirlo', async t => {
  for (const hz of [30, 60, 144]) {
    const { n, p } = await duelo(t, .32);
    n.update(1 / hz);
    n.update(.09);
    p.position.z = -.37;
    p.root.position.copy(p.position);
    avanzar(n, hz);
    assert.ok(Math.abs(n.position.z - .5) < 1e-6);
    assert.equal(n._counter.apoyo.guardBacking, false);
  }
});

test('en desnivel los apoyos siguen el piso y se frena antes de una caída', async t => {
  for (const hz of [30, 144]) for (const abismo of [false, true]) {
    const { n } = await duelo(t, .32);
    n.groundHeight = (_x, z) => abismo && z > .57 ? -1.25 : (z - .32) * .42;
    n.isWalkable = x => Math.abs(x) < .3;
    const error = avanzar(n, hz, () => {
      assert.ok(n.position.y >= 0);
      assert.equal(n.position.y, n.groundHeight(n.position.x, n.position.z));
    });
    if (abismo) assert.ok(n.position.z <= .57);
    else assert.ok(n.position.y > .2);
    assert.ok(error < .075);
  }
});

test('un golpe que interrumpe la retirada cancela el contragolpe y permite enlazar la siguiente acción', async t => {
  const { p, n } = await duelo(t, .32);
  for (let i = 0; i < 7; i++) n.update(1 / 60);
  assert.ok(n._counter.apoyo.guardBacking);
  const espera = n._counter;
  p.guardia.bajar(p.movement);
  assert.ok(p.melee.start(p));
  const golpe = p.melee.update(.12, p, [n]);
  assert.equal(golpe.target, n);
  assert.equal(n._counter, null);
  assert.equal(n._counterPose, null);
  assert.equal(n.action, 'recibirGolpe');
  assert.ok(p.melee.queue(p));
  for (let i = 0; i < 35 && p.melee.attack?.step === 0; i++) {
    n.update(1 / 60);
    p.melee.update(1 / 60, p, [n]);
  }
  assert.equal(p.melee.attack.step, 1);
  assert.equal(p.melee.attack.phase, 'windup');
  assert.equal(p.stats.salud, 100);
  assert.equal(espera.resultado, undefined);
  assert.equal(p.stats.energia, 92);
});
