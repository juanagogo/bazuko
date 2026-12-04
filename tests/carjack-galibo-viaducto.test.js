import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { Bogota, Car, CollisionSystem } from './helpers/traffic-world.js';
import { carroDePrueba, entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';
import { buildColpatriaViaduct, VIADUCT, viaductSurface } from '../src/world/bogota/ColpatriaViaduct.js';

const city = new Bogota(), streets = new CollisionSystem();
city.map = city._layout();
city._buildCollisions(city.map, streets);
const bridge = buildColpatriaViaduct(city.map, { collisions: streets });
// Medición independiente contra los vértices inferiores del concreto que se ve en las dos rampas rectas.
const underside = new Map();
for (const mesh of bridge.children) {
  if (mesh.name !== 'Tablero de concreto') continue;
  const p = mesh.geometry.attributes.position, station = mesh.userData.stationStart;
  if (station >= VIADUCT.crestStart && station < VIADUCT.crestEnd) continue;
  underside.set(Math.floor(station), { z0: p.getZ(4), z1: p.getZ(6), y0: p.getY(4), y1: p.getY(6) });
}

function clearanceAt(car) {
  const paint = car.vehicle.bodyVisual;
  const points = [], p = new Vector3(), seen = new Set();
  for (const mesh of [paint, paint.getObjectByName('Vidrios'), paint.getObjectByName('Lámparas y placas')]) {
    const vertices = mesh.geometry.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      p.fromBufferAttribute(vertices, i);
      if (p.y < .65) continue;
      const key = p.toArray().join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      points.push(p.clone());
    }
  }
  return () => {
    paint.updateWorldMatrix(true, false);
    let gap = Infinity;
    for (const q of points) {
      p.copy(q).applyMatrix4(paint.matrixWorld);
      if (p.x < 68 || p.x > 82) continue;
      const span = underside.get(Math.floor(p.z));
      if (!span || p.z < span.z0) continue;
      const ceiling = span.y0 + (span.y1 - span.y0) * (p.z - span.z0) / (span.z1 - span.z0);
      gap = Math.min(gap, ceiling - p.y);
    }
    return gap;
  };
}

function drive(t, x, z, heading, { model = 'sedanPopular', kind = 'carro', onDeck = false } = {}) {
  const y = onDeck ? viaductSurface(x, z) ?? city._streetHeight(x, z) : city._streetHeight(x, z);
  const car = new Car(new Scene(), new Vector3(x, y, z), heading, { model, kind, variant: 3 });
  t.after(() => car.dispose());
  const e = escenario(t, { carro: car, opciones: { fisica: false } });
  e.juego.world.active = city;
  e.juego.collisions = streets;
  subir(e);
  return e;
}

test('la losa detiene la chapa del sedán en la calle inferior, con el capó o el baúl por delante', t => {
  for (const [start, dir] of [[36, -1], [292, 1]]) {
    for (const gear of [1, -1]) {
      const e = drive(t, 78.5, start, -dir * gear * Math.PI / 2), gap = clearanceAt(e.carro);
      let minimum = Infinity;
      manejar(e, gear > 0 ? 4 : 6, entrada(gear), 60, () => { minimum = Math.min(minimum, gap()); });
      const label = `Z inicial ${start}, marcha ${gear}, Z final ${e.carro.position.z}, holgura ${minimum} m`;
      assert.ok(minimum >= -.008 && minimum < .06, label);
      assert.ok(Math.abs(e.sistema.speed) < .5 && (e.carro.position.z - start) * dir > 9, label);
      if (gear > 0) assert.ok(e.juego.stats.salud < 100 && e.avisos.includes('¡Me estrellé!'), label);
      const stopped = e.carro.position.z;
      manejar(e, 1.5, entrada(-gear));
      assert.ok((stopped - e.carro.position.z) * dir > 1.5, 'vuelve hacia la parte alta de la losa');
    }
  }
});

test('el canto permite entrar el capó desde ambos costados y deja cruzar al sedán cuando cabe la cabina', t => {
  for (const [z, x, dir, model, blocked] of [
    [22, 59, 1, 'sedanPopular', true], [22, 91, -1, 'sedanPopular', true],
    [23.5, 63, 1, 'sedanPopular', false], [23.5, 87, -1, 'sedanPopular', false],
    [23.5, 59, 1, 'furgon', true]
  ]) {
    const e = drive(t, x, z, dir > 0 ? 0 : Math.PI, { model }), gap = clearanceAt(e.carro);
    let minimum = Infinity, contactX;
    manejar(e, 3.2, entrada(1), 60, () => {
      minimum = Math.min(minimum, gap());
      if (contactX === undefined && e.juego.stats.salud < 100) contactX = e.carro.position.x;
    });
    const label = `${model}, desde X ${x} a Z ${z}, golpe en ${contactX}, holgura ${minimum} m`;
    assert.ok(minimum >= -.01, label);
    if (blocked) {
      assert.ok(contactX !== undefined && Math.abs(contactX - (dir > 0 ? 68 : 82)) < e.carro.length / 2, label);
    } else {
      assert.ok((e.carro.position.x - x) * dir > 24 && e.juego.stats.salud === 100, label);
    }
  }
});

test('el carro entra por el pie de la rampa, corona y baja por el mismo tablero', t => {
  for (const [z, dir, finish] of [[10, 1, 45], [45, -1, 10], [315, -1, 278], [278, 1, 315]]) {
    const e = drive(t, 78.5, z, -dir * Math.PI / 2, { onDeck: true }), throttle = entrada(1);
    for (let i = 0; i < 360 && (finish - e.carro.position.z) * dir > 0; i++) {
      e.sistema.update(1 / 60, throttle);
      const deck = viaductSurface(e.carro.position.x, e.carro.position.z);
      if (deck !== null) assert.ok(Math.abs(e.carro.position.y - deck) < .001);
    }
    assert.ok((e.carro.position.z - finish) * dir >= 0 && e.juego.stats.salud === 100, `desde Z ${z}, llegó a ${e.carro.position.z}`);
  }
});

test('un modelo particular pasa donde el capacete del mismo taxi toca el concreto', t => {
  const h = Math.PI / 12;
  for (const [model, z] of [['sedanPopular', 22.75], ['citadino', 22.65]]) {
    for (const kind of ['carro', 'taxi']) {
      const e = drive(t, 75, 36, h, { model, kind });
      const overlap = e.sistema._bodyOverlap(75, z, 0, h);
      assert.equal(overlap > 0, kind === 'taxi', `${kind} ${model}, profundidad ${overlap}`);
      e.carro.position.set(75, 0, z);
      assert.equal(clearanceAt(e.carro)() < 0, kind === 'taxi', 'lámparas y chapa medidas directamente contra la losa');
    }
  }
});

test('un carro sin perfil de modelo usa su huella y la altura de la carrocería habitual', t => {
  const car = carroDePrueba(), e = escenario(t, { carro: car, opciones: { fisica: false } });
  e.juego.world.active = city;
  e.sistema.car = car;
  assert.ok(e.sistema._bodyOverlap(75, 22, .02, 0) > 0);
  assert.equal(e.sistema._bodyOverlap(75, 24, .02, 0), 0);
  car.vehicle.height = 2.35;
  assert.ok(e.sistema._bodyOverlap(75, 24, .02, 0) > 0);
});
