import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Group, Vector3 } from 'three';
import { addComedorCounter, BANDEJA, BASKET_SHELF, CUCHARON } from '../src/entities/comedorMostrador.js';
import { ServicioAlmuerzo } from '../src/entities/ServicioAlmuerzo.js';

const menu = { active: false, open: true, near: true, distance: 1.75 };
const calle = { active: true, open: false, near: false, distance: 4 };

function puesto(t) {
  const grupo = new Group();
  addComedorCounter(grupo);
  const servicio = new ServicioAlmuerzo(grupo);
  const get = nombre => grupo.getObjectByName(nombre);
  t.after(() => {
    servicio.dispose();
    grupo.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  });
  return { grupo, servicio, get, bandeja: get('Bandeja de almuerzo'), cucharon: get('Cucharón') };
}

test('el cocinero tiene pasillo y las manos acompañan ambas asas sin atravesar olla, mesón ni canasta', t => {
  const { grupo, servicio, get, bandeja, cucharon } = puesto(t);
  const caja = malla => new Box3().setFromObject(malla, true);
  for (const m of grupo.children.filter(m => ['Azulejo y estantes', 'Víveres y menaje'].includes(m.name))) {
    assert.ok(caja(m).max.z <= -.63);
  }
  const cubiertos = caja(get('Bandeja de cubiertos')), limpias = caja(get('Bandejas limpias'));
  const olla = caja(get('Olla de aluminio'));
  const v = new Vector3(), puntos = cucharon.geometry.attributes.position;
  const anterior = servicio.pose.right.clone();
  assert.ok(servicio.serve());
  let despejo = false;
  for (let f = 0; f <= 384; f++) {
    const pose = servicio.update(f ? 1 / 120 : 0, menu);
    grupo.updateMatrixWorld(true);
    v.set(CUCHARON.agarre, CUCHARON.altura, 0).applyMatrix4(cucharon.matrixWorld);
    assert.ok(v.distanceTo(pose.right) < 1e-6);
    assert.ok(anterior.distanceTo(pose.right) < .012, 'el puño no salta entre muestras');
    anterior.copy(pose.right);
    v.set(BANDEJA.asaX, BANDEJA.asaY, BANDEJA.asaZ).applyMatrix4(bandeja.matrixWorld);
    assert.ok(v.distanceTo(pose.left) < 1e-6);
    const base = caja(bandeja);
    assert.ok(Math.abs(base.min.y - 1.02) < 1e-6 && base.min.z > -.056 && base.max.z < .678);
    assert.ok(base.max.z < BASKET_SHELF.z - .17);
    assert.ok(!base.intersectsBox(cubiertos) && !base.intersectsBox(limpias));
    for (let i = 0; i < puntos.count; i++) {
      v.fromBufferAttribute(puntos, i).applyMatrix4(cucharon.matrixWorld);
      const r = Math.hypot(v.x + .72, v.z - .34);
      if (r >= .293 && r <= .324) {
        assert.ok(v.y >= olla.max.y, 'el cucharón pasa por encima del reborde');
        if (v.y > olla.max.y + .04) despejo = true;
      }
      assert.ok(v.y > 1.12);
    }
  }
  assert.ok(despejo);
  assert.ok(bandeja.position.z > BANDEJA.z + .18);
});

test('el caldo se desprende del labio, acelera por gravedad y sólo sube en la taza después de caer', t => {
  const { servicio, get, cucharon } = puesto(t);
  const flujo = get('Chorro de caldo'), sopa = get('Sancocho servido');
  const pos = flujo.geometry.attributes.position;
  const vertice = i => new Vector3().fromBufferAttribute(pos, i);
  const labio = new Vector3();
  let chorro = 0, vacia = false, nivel = 0;
  servicio.serve();
  for (let f = 1; f <= 195; f++) {
    const tiempo = f / 60, pose = servicio.update(1 / 60, menu);
    if (flujo.visible) {
      chorro++;
      assert.ok(tiempo > 1.16 && tiempo < 2);
      assert.ok(pos.array.every(Number.isFinite));
      if (tiempo < 1.82) {
        labio.set(0, CUCHARON.alto, CUCHARON.radio).applyQuaternion(cucharon.quaternion).add(cucharon.position);
        assert.ok(vertice(0).lerp(vertice(4), .5).distanceTo(labio) < 1e-6);
      }
      const ultimo = vertice(pos.count - 8);
      if (tiempo < 1.35) {
        assert.ok(!sopa.visible && ultimo.y > BANDEJA.y + BANDEJA.tazaY);
        vacia = true;
      } else if (tiempo > 1.38) {
        assert.ok(sopa.visible);
        assert.ok(Math.hypot(ultimo.x - BANDEJA.x - BANDEJA.tazaX, ultimo.z - BANDEJA.z - BANDEJA.tazaZ) < .016);
        assert.ok(Math.abs(ultimo.y - sopa.position.y - BANDEJA.y) < .006);
        const medio = vertice((pos.count - 8) / 2);
        assert.ok(medio.y > (ultimo.y + vertice(0).y) / 2);
      }
    }
    if (sopa.visible) {
      assert.ok(sopa.position.y >= nivel && sopa.position.y < BANDEJA.tazaY + .078);
      nivel = sopa.position.y;
    }
    if (pose.push > 0) assert.ok(!flujo.visible && nivel > .07);
  }
  assert.ok(vacia && chorro > 44 && nivel > .07);
});

test('cerrar al empezar deja terminar la entrega y la recogida suave, sin volver a verter', t => {
  const { servicio, bandeja } = puesto(t);
  servicio.serve();
  servicio.update(.22, menu);
  assert.equal(servicio.serve(), false);
  let anterior = bandeja.position.z, entregas = 0, entregada = false;
  for (let f = 1; f <= 360; f++) {
    const pose = servicio.update(1 / 60, calle);
    if (pose.delivered && !entregada) {
      assert.equal(pose.push, 1);
      entregas++;
    }
    entregada = pose.delivered;
    assert.ok(Math.abs(bandeja.position.z - anterior) < .006);
    anterior = bandeja.position.z;
  }
  assert.equal(entregas, 1);
  assert.equal(anterior, BANDEJA.z);
  assert.ok(servicio.serve());
});

test('el plato queda servido en el menú y se recoge incluso si el jugador aguarda los cinco minutos', t => {
  const { servicio, get } = puesto(t);
  const sopa = get('Sancocho servido');
  servicio.serve();
  assert.ok(servicio.update(3.3, menu).delivered && sopa.visible);
  assert.equal(servicio.serve(), false);
  assert.ok(servicio.update(11, menu).delivered && sopa.visible);
  assert.equal(servicio.update(2, menu).delivered, false);
  assert.equal(sopa.visible, false);
  assert.equal(servicio.update(300, menu).serving, false);
  assert.ok(servicio.serve());
  assert.equal(servicio.update(1.5, menu).serving, true);
});

for (const reduced of [false, true]) {
  test(`tras suspender el juego sólo un turno confirmado reinicia el plato con movimiento ${reduced ? 'reducido' : 'normal'}`, t => {
    const { servicio, bandeja, get } = puesto(t);
    const ctx = { ...menu, reduced };
    const sopa = get('Sancocho servido'), flujo = get('Chorro de caldo');
    const { pose } = servicio;
    const mano = pose.right.clone(), asa = pose.left.clone();
    assert.ok(servicio.serve());
    servicio.update(3.5, ctx);
    assert.ok(sopa.visible && pose.delivered && pose.push === 1);
    // No transcurren cuadros mientras el jugador tiene la pestaña suspendida.
    const anterior = servicio.t;
    assert.equal(servicio.serve(), false);
    assert.equal(servicio.serve(1), false);
    assert.equal(servicio.t, anterior);
    assert.ok(servicio.serve(true));
    assert.equal(servicio.t, 0);
    assert.equal(servicio.reloj, 0);
    assert.ok(pose.serving && !pose.delivered && !sopa.visible && !flujo.visible);
    assert.ok(pose.progress === 0 && pose.push === 0 && pose.pour === 0);
    assert.ok(pose.right.equals(mano) && pose.left.equals(asa));
    assert.equal(bandeja.position.z, BANDEJA.z);
    servicio.update(1.5, ctx);
    assert.equal(flujo.visible, !reduced);
    assert.equal(pose.delivered, reduced);
    assert.equal(servicio.serve(), false);
    assert.ok(servicio.serve(true), 'otro turno confirmado también sustituye un vertido pendiente');
    assert.ok(!flujo.visible && !sopa.visible);
    servicio.update(3.5, ctx);
    assert.ok(sopa.visible && pose.delivered);
    servicio.dispose();
    assert.equal(servicio.serve(true), false);
    assert.equal(servicio.serve(), false);
  });
}

test('en pausa no avanza, de lejos descansa y con movimiento reducido presenta directamente la comida', t => {
  const { servicio, get } = puesto(t);
  const vapor = get('Vapor del sancocho');
  servicio.update(.03, calle);
  assert.ok(vapor.visible);
  servicio.update(.03, { ...calle, distance: 31 });
  assert.equal(vapor.visible, false);
  servicio.serve();
  servicio.update(.3, menu);
  const ahora = servicio.pose.progress;
  assert.equal(servicio.update(2, { active: false }).progress, ahora);
  const pose = servicio.update(.01, { ...menu, reduced: true });
  assert.ok(pose.delivered && !pose.serving && pose.push === 1);
  assert.ok(get('Sancocho servido').visible);
  assert.ok(!get('Chorro de caldo').visible && !vapor.visible);
});

test('servir no altera el azar ni crea recursos por cuadro y libera una sola vez los suyos', t => {
  const grupo = new Group();
  addComedorCounter(grupo);
  const anteriores = new Set(grupo.children);
  const azar = t.mock.method(Math, 'random', Math.random);
  const servicio = new ServicioAlmuerzo(grupo);
  const recursos = new Set(), liberados = new Map();
  grupo.traverse(m => {
    if (!m.isMesh || anteriores.has(m)) return;
    recursos.add(m.material);
    recursos.add(m.geometry);
  });
  assert.equal(recursos.size, 6, 'cuatro mallas, un material de vapor y otro de sopa');
  for (const recurso of recursos) {
    recurso.addEventListener('dispose', () => liberados.set(recurso, (liberados.get(recurso) ?? 0) + 1));
  }
  servicio.serve();
  for (let i = 0; i < 360; i++) servicio.update(1 / 60, calle);
  servicio.dispose();
  servicio.dispose();
  assert.equal(azar.mock.callCount(), 0);
  for (const recurso of recursos) assert.equal(liberados.get(recurso), 1);
  grupo.traverse(m => {
    if (m.isMesh) {
      assert.ok(anteriores.has(m));
      m.geometry.dispose();
      m.material.dispose();
    }
  });
});
