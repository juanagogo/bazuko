import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Box3, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { crearVentanillaB12 } from '../src/world/bogota/VentanillaB12.js';

function viaje(t, aspecto = 1.6) {
  const camara = new PerspectiveCamera(58, aspecto, .03, 500);
  const toma = crearVentanillaB12();
  t.after(toma.dispose);
  camara.add(toma.group);
  camara.position.set(115, 9.92, 180);
  camara.lookAt(119, 9.92, 181);
  const pieza = nombre => toma.group.getObjectByName(nombre);
  return { ...toma, camara, pieza };
}

function proyeccion(malla, camara, soloImpreso = false) {
  const { position, uv } = malla.geometry.attributes;
  const v = new Vector3();
  const bordes = new Box3();
  for (let i = 0; i < position.count; i++) {
    if (soloImpreso && uv.getX(i) <= 0) continue;
    v.fromBufferAttribute(position, i).applyMatrix4(malla.matrixWorld).project(camara);
    bordes.expandByPoint(v);
  }
  return bordes;
}

for (const [ancho, alto] of [[1024, 640], [1920, 1080], [1024, 768]]) {
  test(`B12: paisaje despejado, placa y timbre completos desde la silla en ${ancho}×${alto}`, t => {
    const { camara, group, pieza, update } = viaje(t, ancho / alto);
    const rayo = new Raycaster();
    const vidrio = pieza('Vidrio lateral B12');
    const solidos = group.children.filter(m => !m.material.transparent);
    let tapados = 0, muestras = 0;
    for (const s of [0, 1.29, 2.75, 4.08, 5.4]) {
      update(s, 11.5, .7, .35, -1);
      camara.updateMatrixWorld(true);
      const placa = proyeccion(pieza('Placa de ruta B12'), camara);
      assert.ok(placa.min.x > -.29 && placa.max.x < .54, 'la placa deja los dos extremos libres para el boleto y el salto');
      assert.ok(placa.min.y > -1 && placa.max.y < -.7);
      assert.ok((placa.max.y - placa.min.y) * alto / 2 > 30, 'altura de la placa en píxeles');
      const parada = proyeccion(pieza('Timbre de parada'), camara, true);
      assert.ok(parada.min.x > .66 && parada.max.x < .93 && parada.min.y > -.25 && parada.max.y < 0);
      assert.ok((parada.max.y - parada.min.y) * alto / 2 > 12, 'altura de PARADA en píxeles');
      for (let i = 0; i <= 12; i++) for (let j = 0; j <= 10; j++) {
        const x = .15 + .68 * i / 12, y = .12 + .69 * j / 10;
        rayo.setFromCamera({ x: 2 * x - 1, y: 1 - 2 * y }, camara);
        assert.ok(rayo.intersectObject(vidrio).length, 'el vidrio ocupa el vano');
        const tapado = rayo.intersectObjects(solidos).length > 0;
        if (x > .2 && x < .81 && y > .13 && y < .75) assert.ok(!tapado, `interior en ${x}, ${y}`);
        if (tapado) tapados++;
        muestras++;
      }
    }
    assert.ok(tapados / muestras < .04, 'al menos el 96 % de la zona central deja ver la calle');
  });
}

test('la manija se atrasa al arrancar, se adelanta al frenar y vuelve a su apoyo sin acumular viajes', t => {
  function recorrido(fps) {
    const { pieza, update } = viaje(t);
    const asa = pieza('Manija colgante');
    const angulos = [];
    for (let i = 0; i <= fps * 5; i++) {
      const tiempo = i / fps, velocidad = tiempo <= 2.5 ? 7 + 2 * tiempo : 17 - 2 * tiempo;
      update(tiempo, velocidad, 1, 0, 1);
      assert.ok(asa.position.equals(pieza('Barra de techo').position));
      assert.ok(Math.abs(asa.rotation.z) <= .24);
      if (i % fps === 0) angulos.push(asa.rotation.z);
    }
    assert.ok(angulos[1] < -.07 && angulos[4] > .07);
    update(0, 7, 1, 0, -1);
    assert.equal(asa.rotation.z, angulos[0]);
    return angulos;
  }
  const a = recorrido(24), b = recorrido(60);
  a.forEach((angulo, i) => assert.ok(Math.abs(angulo - b[i]) < .005));
});

test('la lluvia y el sentido de la luz cambian sin alterar el azar ni volver a crear los recursos', t => {
  const original = Math.random;
  let llamadas = 0;
  Math.random = () => { llamadas++; return .2; };
  try {
    const { group, update, dispose } = crearVentanillaB12();
    t.after(dispose);
    const lluvia = group.getObjectByName('Gotas en el vidrio del B12');
    const placa = group.getObjectByName('Placa de ruta B12').material;
    const piezas = group.children.map(m => [m, m.geometry, m.material, m.material.version]);
    assert.ok(piezas.length <= 12);
    assert.ok(piezas.reduce((s, [, g]) => s + g.index.count / 3, 0) < 10000);
    for (const [, g] of piezas) {
      for (const atributo of Object.values(g.attributes)) assert.ok(atributo.array.every(Number.isFinite));
      assert.ok(g.index.array.every(i => i < g.attributes.position.count));
    }
    update(0, 8, 1, 0, -1);
    const norte = placa.uniforms.sentido.value;
    assert.equal(lluvia.visible, false);
    for (let i = 0; i <= 162; i++) update(i / 30, 9, 0, .86, 1);
    assert.equal(lluvia.visible, true);
    assert.equal(lluvia.material.uniforms.humedad.value, .86);
    assert.equal(placa.uniforms.dia.value, 0);
    assert.notEqual(placa.uniforms.sentido.value, norte);
    for (const [m, geometria, material, version] of piezas) {
      assert.equal(m.geometry, geometria);
      assert.equal(m.material, material);
      assert.equal(m.material.version, version);
    }
    assert.equal(llamadas, 0);
  } finally {
    Math.random = original;
  }
});

test('cerrar o saltar libera cada recurso de la ventanilla una sola vez y la separa de la cámara', t => {
  const { group, dispose, camara } = viaje(t);
  const recursos = new Set();
  for (const malla of group.children) {
    recursos.add(malla.geometry);
    recursos.add(malla.material);
    for (const { value } of Object.values(malla.material.uniforms)) if (value?.isTexture) recursos.add(value);
  }
  const cuentas = new Map();
  for (const r of recursos) r.addEventListener('dispose', () => cuentas.set(r, (cuentas.get(r) ?? 0) + 1));
  dispose();
  dispose();
  assert.equal(group.parent, null);
  assert.equal(group.children.length, 0);
  assert.equal(camara.children.length, 0);
  for (const r of recursos) assert.equal(cuentas.get(r), 1, r.name);
});
