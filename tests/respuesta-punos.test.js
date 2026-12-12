import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Group, Scene, Vector3 } from 'three';
import { createCharacter } from '../src/character/character.js';
import { HitLean } from '../src/character/HitLean.js';
import { Npc, NPC_COMBAT } from '../src/entities/Npc.js';
import { CrowdGrid } from '../src/entities/npc/crowd.js';
import { Guardia } from '../src/systems/Guardia.js';
import { MeleeCombat } from '../src/systems/MeleeCombat.js';
import { WEAPONS } from '../src/data/weapons.js';

const mundo = nodo => nodo.getWorldPosition(new Vector3());
const pared = z => [new Box3(new Vector3(-1, 0, z), new Vector3(1, 3, z + .1))];
function jugador() {
  return { position: new Vector3(), root: new Group(), stats: { energia: 100, salud: 100 },
    hitLean: new HitLean(), melee: new MeleeCombat(), guardia: new Guardia(), equippedWeapon: 'punos',
    movement: { grounded: true }, isGrounded: true, input: { isDown: code => code === 'KeyU' } };
}

function rival(x, z) {
  const position = new Vector3(x, 0, z), root = new Group(), hitLean = new HitLean();
  return { position, root, health: 100, hitLean,
    character: { pecho: p => p.copy(position).setY(1.17) },
    takeHit({ damage, dir }) { this.health -= damage; hitLean.kick(dir, root.rotation.y); return 0; } };
}

test('al cruzarse dos peatones el puño sigue su línea y puede interceptarlo quien entre en ella', () => {
  for (const caso of ['cruce', 'interpuesto', 'esquiva', 'pared']) {
    const p = jugador(), a = rival(.14, 1.14), b = rival(-.77, 1.14);
    const m = p.melee;
    m.start(p);
    m.update(WEAPONS.punos.windup * .7, p, [b, a]);
    const anterior = m.attack.contact.clone();
    b.position.z = .58;
    if (caso === 'interpuesto') b.position.x = .07;
    if (caso === 'esquiva') a.position.x = .72;
    if (caso === 'pared') p._lastCollisions = pared(.53);
    const hit = m.update(WEAPONS.punos.windup * .3, p, [b, a]);
    if (caso === 'cruce' || caso === 'interpuesto') {
      assert.equal(hit.target, caso === 'cruce' ? a : b);
      assert.equal(a.health + b.health, 200 - WEAPONS.punos.damage);
      assert.equal(m.attack.resultado, 'golpe');
    } else {
      assert.equal(hit, null);
      assert.equal(a.health + b.health, 200);
      assert.equal(m.enPausaDeImpacto, false);
      assert.equal(m.attack.resultado, caso);
      if (caso === 'esquiva') assert.deepEqual(m.attack.contact, anterior);
      else assert.ok(m.attack.contact.z > .38 && m.attack.contact.z < .49);
    }
  }
});

test('el roce sale por el lado del contacto sin aumentar el daño ni crear otro impacto', () => {
  for (const signo of [-1, 1]) {
    const p = jugador(), r = rival(signo * .94, .85);
    p.melee.start(p);
    const golpe = p.melee.update(.12, p, [r]);
    assert.equal(p.melee.attack.resultado, 'roce');
    assert.equal(p.melee.attack.desvio, signo);
    assert.ok(r.hitLean.vRoll * signo < 0);
    assert.equal(golpe.hits[0].damage, WEAPONS.punos.damage);
    assert.equal(p.melee.update(.14, p, [r]), null);
    assert.equal(r.health, 100 - WEAPONS.punos.damage);
  }
});

test('la base de la guardia absorbe el lado del contacto, se congela en pausa y se limpia al interrumpirla', () => {
  for (const lado of [-1, 1]) for (const justo of [false, true]) {
    const p = jugador(), g = p.guardia, m = p.movement;
    p.root.rotation.y = Math.PI / 2;
    g.update(justo ? .14 : .45, p);
    g.apoyos(.14, p, p.position);
    assert.equal(g.intercept(p, new Vector3(1, 0, -lado * .75), 12).perfect, justo);
    g.apoyos(.055, p, p.position);
    assert.ok(Math.abs(m.guardHitSide - lado * .6) < 1e-6);
    assert.equal(m.guardImpact, justo ? .45 : 1);
    const pico = m.guardImpact;
    g.apoyos(0, p, p.position);
    assert.equal(m.guardImpact, pico);
    g.apoyos(.08, p, p.position);
    assert.ok(m.guardImpact > 0 && m.guardImpact < pico);
    if (justo) p.isSwimming = true;
    g.apoyos(justo ? .01 : .1, p, p.position);
    assert.equal(m.guardImpact, 0);
    assert.equal(m.guardHitSide, 0);
  }
});

async function respuesta(t, z, filas = []) {
  const p = jugador(), grid = new CrowdGrid();
  p.input.isDown = () => false;
  p.character = { pecho: v => v.copy(p.position).setY(1.2) };
  const n = new Npc(new Scene(), new Vector3(0, 0, z), { facing: Math.PI, look: {}, defenseResolve: 1,
    createModel: async () => ({ group: new Group(), update(dt, pose) { this.pose = pose; }, dispose() {} }) });
  await n.ready;
  t.after(() => n.dispose());
  n.fullChar = n.lodChar;
  n.mind = { system: { grid }, gaze: () => 0 };
  grid.add(n, n.position, 0);
  grid.pinned = grid.add({ position: p.position }, p.position, 0);
  for (const position of filas) grid.add({ position }, position, 0);
  assert.ok(n.defendAgainstTheft(p, 10, 1));
  return { p, n, grid };
}

test('el rival se asoma a un lado del vecino, anuncia el gesto y planta los dos pies antes de conectar', async t => {
  for (const hz of [30, 60, 144]) {
    const otro = new Vector3(0, 0, .83);
    const { p, n } = await respuesta(t, 1.55, [otro]);
    let pico = 0, quieto = null;
    for (let i = 0; i < hz * .62 && p.stats.salud === 100; i++) {
      n.update(1 / hz);
      const pose = n.character.pose;
      pico = Math.max(pico, pose.movement.avisoPuno);
      assert.ok(n.position.distanceTo(otro) >= .54);
      if (n._counter.step.t === 1 && pose.speed === 0) quieto ??= n.position.clone();
    }
    assert.ok(pico > .94);
    assert.ok(Math.abs(n.position.x) > .46 && Math.abs(n.position.x) < .59);
    assert.ok(n._counter.recorrido <= NPC_COMBAT.counterStep + 1e-6);
    assert.deepEqual(n.position, quieto);
    assert.equal(n._counterPose.pasoDado, 1);
    assert.equal(p.stats.salud, 90);
  }
});

test('si los dos costados están ocupados la fila no atraviesa al primero', async t => {
  const { p, n } = await respuesta(t, 1.55, [new Vector3(0, 0, .83), new Vector3(.65, 0, 1.5), new Vector3(-.65, 0, 1.5)]);
  for (let i = 0; i < 50; i++) n._updateCounterAttack(1 / 60);
  assert.equal(n._counter, null);
  assert.equal(n.position.z, 1.55);
  assert.equal(p.stats.salud, 100);
});

test('el rival comprueba los dos costados antes de moverse y no tantea al otro lado de la pared', async t => {
  for (const signo of [-1, 1]) {
    const { n, p } = await respuesta(t, 1.55, [new Vector3(0, 0, .83)]);
    n.isWalkable = x => signo * x >= 0;
    for (let i = 0; i < 35; i++) {
      n._updateCounterAttack(1 / 60);
      assert.ok(n.position.x * signo >= 0);
    }
    assert.ok(n.position.x * signo > .46);
    assert.equal(p.stats.salud, 90);
  }
  const { n, p } = await respuesta(t, 1.55, [new Vector3(0, 0, .83)]);
  n.collisions = pared(.44);
  for (let i = 0; i < 35; i++) n._updateCounterAttack(1 / 60);
  assert.equal(n.position.z, 1.55);
  assert.equal(n._counter, null);
  assert.equal(p.stats.salud, 100);
});

test('al terminar el aviso todavía se puede esquivar o quedar separado por un vecino o una pared', async t => {
  for (const caso of ['esquiva', 'peatón', 'pared']) {
    const { p, n, grid } = await respuesta(t, 1.13);
    for (let i = 0; i < 28; i++) n._updateCounterAttack(1 / 60);
    assert.ok(n._counterPose.contact);
    if (caso === 'esquiva') p.position.x = .42;
    if (caso === 'pared') n.collisions = pared(.46);
    if (caso === 'peatón') {
      const position = new Vector3(0, 0, .56);
      grid.add({ position }, position, 0);
    }
    for (let i = 0; i < 6; i++) n._updateCounterAttack(1 / 60);
    assert.equal(p.stats.salud, 100);
    assert.equal(n._counter.resultado, 'fuera');
    if (caso === 'pared') {
      assert.equal(n._counterPose.resultado, 'pared');
      assert.ok(n._counterPose.contact.z > .56);
    } else if (caso === 'peatón') {
      assert.equal(n._counterPose.resultado, 'interrumpido');
      assert.ok(n._counterPose.contact.z > .83);
    }
  }
});

test('los nudillos llegan al mismo punto antes de rebotar, desviarse o seguir de largo', t => {
  const figura = createCharacter();
  t.after(() => figura.dispose());
  const mano = figura.anclaGolpe('L', 'punos'), punto = new Vector3(.07, .92, .62);
  const attack = { id: 1, weapon: 'punos', step: 0, phase: 'active', contact: punto, pasoDado: 1 };
  const muestra = (resultado, progress, desvio = 1, phase = 'active') => {
    Object.assign(attack, { resultado, progress, desvio, phase });
    figura.update(0, { action: 'golpear', movement: { grounded: true }, attack });
    return mundo(mano);
  };
  const salida = {}, contacto = muestra('golpe', 0);
  assert.ok(contacto.distanceTo(punto) < .04);
  for (const resultado of ['golpe', 'roce', 'esquiva', 'justo', 'cubierto', 'pared']) {
    assert.ok(muestra(resultado, 0).distanceTo(contacto) < 1e-7);
    salida[resultado] = muestra(resultado, 1);
    assert.ok(muestra(resultado, 0, 1, 'recovery').distanceTo(salida[resultado]) < 1e-7);
  }
  assert.ok(salida.justo.z < salida.cubierto.z - .05);
  assert.ok(salida.cubierto.z < salida.golpe.z - .05);
  assert.ok(salida.pared.z < contacto.z - .09);
  assert.ok(salida.esquiva.z > salida.golpe.z + .06 && salida.esquiva.y < salida.golpe.y - .07);
  assert.ok(salida.roce.x - muestra('roce', 1, -1).x > .2);
  assert.deepEqual(punto.toArray(), [.07, .92, .62], 'la animación no modifica el punto de contacto');
});

test('con la guardia puesta la cadera absorbe el impacto sin arrastrar pies ni trasladar al personaje', t => {
  const figura = createCharacter();
  t.after(() => figura.dispose());
  const { hips, leftFoot, rightFoot } = figura.ragdollRig;
  const muestra = (guardHitSide, guardImpact) => {
    figura.update(0, { combatGuard: true, movement: { grounded: true, guardWeight: 1, guardHitSide, guardImpact } });
    return [hips, leftFoot, rightFoot].map(mundo);
  };
  figura.update(.25, { combatGuard: true, movement: { grounded: true, guardWeight: 1 } });
  const neutra = muestra(0, 0);
  for (const lado of [-1, 1]) {
    const pico = muestra(lado, 1);
    assert.ok((pico[0].x - neutra[0].x) * lado < -.04);
    assert.ok(pico[0].z < neutra[0].z - .05 && pico[0].y < neutra[0].y - .03);
    for (const pie of [1, 2]) assert.ok(pico[pie].distanceTo(neutra[pie]) < 1e-6);
    assert.ok(muestra(lado, 0)[0].distanceTo(neutra[0]) < 1e-6);
    assert.equal(figura.group.position.lengthSq(), 0);
  }
});

test('si ya se dio el paso, el pie adelantado no repite la zancada al extender el brazo', t => {
  for (const estatura of [.92, 1, 1.08]) {
    const figura = createCharacter({ estatura });
    t.after(() => figura.dispose());
    const { leftFoot, rightFoot } = figura.ragdollRig;
    const attack = { id: 1, weapon: 'punos', step: 0, phase: 'windup', contact: new Vector3(.04, .92, .83), pasoDado: 1 };
    const muestra = progress => {
      attack.progress = progress;
      figura.update(0, { action: 'golpear', movement: { grounded: true }, attack });
      return [leftFoot, rightFoot].map(mundo);
    };
    const apoyo = muestra(0);
    let arrastre = 0;
    for (let i = 1; i <= 100; i++) {
      const pies = muestra(i / 100);
      for (let j = 0; j < 2; j++) arrastre = Math.max(arrastre, pies[j].distanceTo(apoyo[j]));
    }
    assert.ok(arrastre < .005, `arrastre de ${arrastre} m con talla ${estatura}`);
  }
});

test('la reacción del rival respeta el resultado de U y el daño de la guardia de calle', async t => {
  for (const [duracion, resultado, vida, energia] of [[.15, 'justo', 100, 96], [.4, 'cubierto', 97, 94]]) {
    const { n, p } = await respuesta(t, 1.1);
    p.input.isDown = code => code === 'KeyU';
    p.guardia.update(duracion, p);
    p.guardia.apoyos(duracion, p, p.position);
    for (let i = 0; i < 35; i++) n._updateCounterAttack(1 / 60);
    assert.equal(n._counter.resultado, resultado);
    assert.equal(n._counterPose.resultado, resultado);
    assert.equal(p.stats.salud, vida);
    assert.equal(p.stats.energia, energia);
  }
});
