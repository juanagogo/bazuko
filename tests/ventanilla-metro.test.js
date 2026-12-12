import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Raycaster, Vector2 } from 'three';
import { crearVentanillaMetro } from '../src/world/bogota/VentanillaMetro.js';

function montaje(aspect = 1.6) {
  const camara = new PerspectiveCamera(58, aspect, .03, 500);
  const vista = crearVentanillaMetro();
  camara.add(vista.group);
  const mallas = [];
  vista.group.traverse(p => { if (p.isMesh) mallas.push(p); });
  return { ...vista, mallas, camara };
}

function ocupar(camara, mallas) {
  const rayo = new Raycaster(), cursor = new Vector2();
  const opacas = mallas.filter(p => !p.material.transparent);
  return (u, v) => {
    rayo.setFromCamera(cursor.set(u * 2 - 1, 1 - v * 2), camara);
    return rayo.intersectObjects(opacas, false)[0]?.object.name;
  };
}

test('la ventanilla deja ver la ciudad en 1024×640, 1920×1080 y 4:3, con placa, manija y asiento en los bordes', () => {
  const { camara, group, mallas, update, dispose } = montaje();
  const objeto = ocupar(camara, mallas);
  for (const aspecto of [1024 / 640, 1920 / 1080, 4 / 3]) {
    camara.aspect = aspecto;
    camara.updateProjectionMatrix();
    update(1.4, 13, .8, .5, 1);
    camara.updateMatrixWorld(true);
    for (const u of [.15, .26, .5, .74, .83]) for (const v of [.34, .5, .66]) {
      assert.equal(objeto(u, v), undefined, `hueco ocupado en ${u}, ${v} para aspecto ${aspecto}`);
    }
    assert.match(objeto(.50, .05), /Itinerario esmaltado/);
    assert.match(objeto(.50, .95), /Cerco de aluminio/);
    assert.match(objeto(.04, .56), /Cerco de aluminio/);
    assert.match(objeto(.93, .89), /Respaldo tejido/);
    const zona = (u, v, ancho, alto, nombre) => {
      for (let i = 0; i < 16; i++) for (let j = 0; j < 8; j++) {
        if (objeto(u + i * ancho / 16, v + j * alto / 8)?.includes(nombre)) return true;
      }
      return false;
    };
    assert.ok(zona(.045, .1, .135, .20, 'Manija'));
    assert.ok(zona(.88, .3, .09, .3, 'Pasamanos'));
  }
  assert.equal(group.parent, camara);
  dispose();
});

test('el marco y el interior cuestan como máximo doce dibujos y no alteran la aleatoriedad de la partida', t => {
  const camara = new PerspectiveCamera(58, 1.6, .03, 500);
  const azar = t.mock.method(Math, 'random');
  const { group, update, dispose } = crearVentanillaMetro();
  camara.add(group);
  const mallas = [];
  group.traverse(p => {
    assert.ok(!p.isLight && !p.isCamera && !p.isSprite);
    if (!p.isMesh) return;
    mallas.push(p);
    assert.ok(!p.castShadow);
    assert.ok(!Array.isArray(p.material));
    const g = p.geometry;
    const cantidad = g.attributes.position.count;
    for (const a of Object.values(g.attributes)) {
      assert.equal(a.count, cantidad);
      assert.ok(a.array.every(Number.isFinite), p.name);
    }
    assert.ok(g.index.array.every(i => i < cantidad));
    assert.ok(g.groups.length <= 1);
    if (p.material.transparent) assert.equal(p.material.depthWrite, false);
  });
  assert.ok(mallas.length <= 12);
  const recursos = mallas.map(p => [p.material, p.geometry, p.material.version, p.material.map?.version]);
  for (let i = 0; i <= 162; i++) {
    update(i / 30, 14 * Math.sin(i / 162 * Math.PI), i / 162, i / 162, 1);
    camara.updateMatrixWorld(true);
    for (const objeto of mallas) assert.ok(objeto.matrixWorld.elements.every(Number.isFinite));
  }
  mallas.forEach((m, i) => {
    assert.equal(m.material, recursos[i][0]);
    assert.equal(m.geometry, recursos[i][1]);
    assert.equal(m.material.version, recursos[i][2]);
    assert.equal(m.material.map?.version, recursos[i][3]);
  });
  dispose();
  assert.equal(azar.mock.callCount(), 0);
});

test('la placa apunta a la próxima estación en ambos sentidos y al anochecer se enciende el piloto', t => {
  const anterior = globalThis.document, rotulos = [];
  t.after(() => {
    if (anterior === undefined) delete globalThis.document;
    else globalThis.document = anterior;
  });
  const ctx = new Proxy({ fillText(nombre) { rotulos.push(nombre); } }, {
    get: (objetivo, clave) => objetivo[clave] ?? (() => {})
  });
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  const { group, update, dispose } = montaje();
  const placa = group.getObjectByName('Itinerario esmaltado de la Línea 1').material.map;
  const lampara = group.getObjectByName('Piloto de la próxima estación').material;
  const lluvia = group.getObjectByName('Lluvia en la ventanilla del Metro');
  const cristal = group.getObjectByName('Cristal laminado del Metro');
  update(0, 12, 1, 0, 1);
  assert.equal(placa.offset.y, .5);
  assert.equal(placa.repeat.y, .5);
  assert.equal(lluvia.visible, false);
  const diurna = lampara.color.r;
  update(0, -12, 0, .84, -1);
  assert.equal(placa.offset.y, 0);
  assert.ok(lampara.color.r > diurna);
  assert.equal(lluvia.visible, true);
  assert.equal(cristal.material.uniforms.agua.value, .84);
  assert.equal(lluvia.material.uniforms.dia.value, 0);
  assert.ok(lluvia.material.uniforms.viento.value > 0, 'el frente siempre queda a la derecha');
  assert.deepEqual(rotulos, ['Calle 72', 'Calle 26', 'Calle 26', 'Calle 72'], 'se imprime una sola vez cada cara');
  dispose();
});

test('la manija acompaña el arranque y al frenar se adelanta sin saltos a distintas tasas de cuadros', () => {
  const angulos = [];
  for (const fps of [24, 60, 120]) {
    const { group, update, dispose } = montaje();
    const manija = group.getObjectByName('Manija suspendida del Metro');
    let previo = 0;
    for (let i = 0; i <= 5 * fps; i++) {
      const t = i / fps, speed = Math.min(t * 10, 14, (5 - t) * 10);
      update(t, speed, 1, 0, 1);
      const a = manija.rotation.z;
      assert.ok(Math.abs(a) <= .27 && Math.abs(a - previo) < .067);
      if (t === 1) assert.ok(a < -.12);
      if (t === 4.5) { assert.ok(a > .12); angulos.push(a); }
      previo = a;
    }
    update(0, 0, 1, 0, -1);
    assert.equal(Math.abs(manija.rotation.z), 0);
    dispose();
  }
  assert.ok(Math.max(...angulos) - Math.min(...angulos) < .02);
});

test('saltar la escena suelta geometrías, materiales y mapas una única vez, sin afectar al siguiente viaje', () => {
  const primero = montaje(), otro = montaje();
  const recursos = new Set();
  for (const m of primero.mallas) {
    recursos.add(m.geometry);
    recursos.add(m.material);
    if (m.material.map) recursos.add(m.material.map);
  }
  for (const m of otro.mallas) {
    assert.ok(!recursos.has(m.geometry) && !recursos.has(m.material) && !recursos.has(m.material.map));
  }
  let liberados = 0;
  for (const p of recursos) p.addEventListener('dispose', () => { liberados++; });
  primero.dispose();
  primero.dispose();
  assert.equal(primero.group.parent, null);
  assert.equal(liberados, recursos.size);
  otro.update(.1, 10, .4, .7, -1);
  assert.equal(otro.group.parent, otro.camara);
  otro.dispose();
});
