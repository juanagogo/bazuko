import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene, Fog, Vector2 } from 'three';
import { SalpicadurasLlantas } from '../src/systems/SalpicadurasLlantas.js';
import { perfilSalpicadura } from '../src/systems/perfilSalpicadura.js';

const intensidad = rapidez => .12 + .5 * Math.min(1, rapidez / 15);
const cerca = (real, esperado, margen = 1e-5) => assert.ok(Math.abs(real - esperado) < margen, `${real} ≈ ${esperado}`);

function escenario(t) {
  const escena = new Scene();
  escena.fog = new Fog(0x42515d, 10, 120);
  const agua = new SalpicadurasLlantas(escena);
  t.after(() => agua.dispose());
  return { escena, agua, g: agua.malla.geometry };
}

test('el alcance corresponde al cruce descendente por encima del andén', () => {
  let ultimo = 0;
  for (const [velocidad, metros] of [[4.5, .64], [6, 1.20], [8.5, 2.13], [10, 2.62], [12, 3.12], [15, 3.42]]) {
    const { lateral, vertical, alcance, duracion } = perfilSalpicadura(intensidad(velocidad));
    cerca(alcance, metros, .006);
    cerca(alcance, lateral * duracion);
    cerca(.04 + vertical * duracion - 4.905 * duracion ** 2, .20);
    assert.ok(9.81 * duracion > vertical && alcance > ultimo);
    ultimo = alcance;
  }
  assert.deepEqual(perfilSalpicadura(1), perfilSalpicadura(.62));
  const { lateral, vertical } = perfilSalpicadura(intensidad(8.57));
  const t = (76.27 - 74.45) / lateral;
  const altura = .04 + vertical * t - 4.905 * t ** 2 - .12;
  assert.ok(altura > .18 && altura < .45, 'a 31 km/h alcanza la pantorrilla en el andén de La Candelaria');
});

test('el agua nace bajo la rueda y se abre hacia afuera en los dos costados y en reversa', t => {
  const { agua, g } = escenario(t);
  assert.equal(agua.malla.visible, false);
  const casos = [
    [298.68, 0, 76.27, 8.57, 0, -2.1, 1, -1, 0],
    [310.13, 0, 33.75, 11.9, 0, 2.55, 1, 1, 0],
    [176.75, 0, 162.18, 7, 1.87, 0, -1, 0, 1],
    [176.75, .12, 162.18, 5, 1.87, 0, 1, 0, -1],
  ];
  const { aOrigen, aLado, aChorro } = g.attributes;
  for (const [i, [x, y, z, rapidez, dx, dz, lado, fx, fz]] of casos.entries()) {
    assert.equal(agua.spray(x, y, z, intensidad(rapidez), dx, dz, lado), true);
    const { lateral, vertical } = perfilSalpicadura(intensidad(rapidez));
    cerca(aOrigen.getX(i), x, .0001); cerca(aOrigen.getY(i), y); cerca(aOrigen.getZ(i), z, .0001);
    cerca(Math.hypot(aLado.getX(i), aLado.getY(i)), 1);
    cerca(aLado.getY(i) * aLado.getZ(i), fx); cerca(-aLado.getX(i) * aLado.getZ(i), fz);
    cerca(aChorro.getY(i), lateral); cerca(aChorro.getZ(i), vertical);
    assert.equal(aChorro.getX(i), 0);
  }
  assert.equal(g.instanceCount, casos.length);
  assert.equal(new Set(casos.map((_, i) => aChorro.getW(i))).size, casos.length);
  assert.equal(agua.malla.visible, true);
});

test('la trayectoria se mantiene a 15, 30 y 120 Hz y cada golpe acaba según su velocidad', t => {
  const { agua, g } = escenario(t);
  for (const hz of [15, 30, 120]) {
    agua.reset();
    agua.spray(10, 0, 1, intensidad(4.5), 0, -1);
    agua.spray(22, 0, 8, intensidad(15), 0, 1);
    for (let i = 0; i < hz * .4; i++) agua.update(1 / hz);
    assert.equal(g.instanceCount, 2);
    cerca(g.attributes.aChorro.getX(1), .4);
    for (const dt of [0, -1, NaN, Infinity]) agua.update(dt);
    cerca(g.attributes.aChorro.getX(1), .4);
    for (let i = 0; i < hz * .4; i++) agua.update(1 / hz);
    assert.equal(g.instanceCount, 1);
    cerca(g.attributes.aChorro.getX(0), .8);
    assert.equal(g.attributes.aOrigen.getX(0), 22);
    assert.equal(g.attributes.aLado.getY(0), 1);
    agua.update(.2);
    assert.equal(g.instanceCount, 0);
    assert.equal(agua.malla.visible, false);
  }
});

test('espuma, cortina y gotas usan una sola pasada, con viento y luz del cielo', t => {
  const { agua, escena, g } = escenario(t);
  assert.equal(escena.children.length, 1);
  assert.equal(g.isInstancedBufferGeometry, true);
  assert.equal(g.groups.length, 0);
  const { material } = agua.malla;
  assert.ok(material.transparent && material.forceSinglePass && material.depthTest && !material.depthWrite);
  const juego = { weather: { wind: new Vector2(1, -2) } };
  agua.spray(0, 0, 0, .45, -1, 1);
  agua.update(.05, juego);
  const { uViento, uAgua } = material.uniforms;
  assert.ok(uViento.value.equals(juego.weather.wind));
  const dia = uAgua.value.clone();
  escena.userData.environmentDay = 0;
  agua.update(.05, juego);
  assert.ok(uAgua.value.g < dia.g);
});

test('las gotas se dispersan sin alinear el grosor ni el instante de salida con su posición', t => {
  const { g } = escenario(t);
  const { position, aClave, aForma } = g.attributes;
  const demora = new Set(), ancho = new Set();
  const bloque = valor => Math.min(7, Math.floor(valor * 8));
  for (let i = 0; i < position.count; i++) {
    if (position.getZ(i) !== 3 || position.getX(i) !== -1 || position.getY(i) !== -1) continue;
    for (let j = 1; j < 4; j++) {
      for (const atributo of [aClave, aForma]) {
        for (let k = 0; k < 4; k++) assert.equal(atributo.getComponent(i, k), atributo.getComponent(i + j, k));
      }
    }
    // Con la vieja progresión lineal, la demora recorría dos bandas diagonales.
    const lado = bloque(aClave.getX(i));
    demora.add(lado * 8 + bloque(aClave.getW(i)));
    ancho.add(lado * 8 + bloque(aForma.getX(i)));
  }
  assert.ok(demora.size >= 56 && ancho.size >= 56, 'cada combinación ocupa casi todo el cuadro de 8 por 8');
});

test('la reserva es fija, no cambia el azar y se libera una sola vez al salir', t => {
  const escena = new Scene();
  let sorteos = 0;
  t.mock.method(Math, 'random', () => { sorteos++; return .25; });
  const agua = new SalpicadurasLlantas(escena), g = agua.malla.geometry;
  const reserva = g.attributes.aOrigen;
  assert.equal(agua.spray(0, 0, 0, .55, 0, 0), false);
  assert.equal(agua.spray(1, NaN, 0, .55, 0, 1), false);
  assert.equal(g.instanceCount, 0);
  for (let i = 0; i < 100; i++) assert.equal(agua.spray(i, 0, 0, .55, 1, 0), i < reserva.count);
  agua.update(.1);
  assert.equal(g.instanceCount, reserva.count);
  assert.equal(g.attributes.aOrigen, reserva);
  const bytes = Object.values(g.attributes).reduce((sum, attr) => sum + attr.array.byteLength, g.index.array.byteLength);
  assert.ok(bytes < 48 * 1024);
  agua.reset();
  assert.equal(g.instanceCount, 0);
  assert.equal(agua.malla.visible, false);
  assert.equal(sorteos, 0);
  let liberados = 0;
  for (const recurso of [g, agua.malla.material]) recurso.addEventListener('dispose', () => liberados++);
  agua.dispose(); agua.dispose();
  assert.equal(agua.spray(1, 0, 1, .55, 1, 0), false);
  agua.update(.1);
  assert.equal(liberados, 2);
  assert.equal(escena.children.length, 0);
  assert.equal(agua.malla.visible, false);
});
