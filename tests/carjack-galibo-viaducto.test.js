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
  const points = [], world = [], edges = [], p = new Vector3(), seen = new Map(), seenEdges = new Set();
  for (const mesh of [paint, paint.getObjectByName('Vidrios'), paint.getObjectByName('Lámparas y placas')]) {
    const vertices = mesh.geometry.attributes.position, index = mesh.geometry.index, ids = [];
    for (let i = 0; i < vertices.count; i++) {
      p.fromBufferAttribute(vertices, i);
      const key = p.toArray().join(',');
      if (!seen.has(key)) {
        seen.set(key, points.length);
        points.push(p.clone());
        world.push(new Vector3());
      }
      ids[i] = seen.get(key);
    }
    for (let i = 0; i < index.count; i += 3) for (let j = 0; j < 3; j++) {
      const a = ids[index.getX(i + j)], b = ids[index.getX(i + (j + 1) % 3)];
      if (Math.max(points[a].y, points[b].y) < .65 || a === b) continue;
      const key = Math.min(a, b) + '/' + Math.max(a, b);
      if (!seenEdges.has(key)) { edges.push([a, b]); seenEdges.add(key); }
    }
  }
  const gapAt = p => {
    const span = underside.get(Math.floor(p.z));
    if (!span || p.z < span.z0) return Infinity;
    return span.y0 + (span.y1 - span.y0) * (p.z - span.z0) / (span.z1 - span.z0) - p.y;
  };
  return () => {
    paint.updateWorldMatrix(true, false);
    let gap = Infinity;
    for (let i = 0; i < points.length; i++) {
      const q = world[i].copy(points[i]).applyMatrix4(paint.matrixWorld);
      if (q.x >= 68 && q.x <= 82) gap = Math.min(gap, gapAt(q));
    }
    // El concreto puede estar tocando una cara del parabrisas aun con sus vértices altos por fuera del puente.
    for (const [i, j] of edges) {
      const a = world[i], b = world[j];
      for (const edge of [68, 82]) if ((a.x < edge) !== (b.x < edge)) {
        p.lerpVectors(a, b, (edge - a.x) / (b.x - a.x));
        gap = Math.min(gap, gapAt(p));
      }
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
      assert.ok(minimum >= -.001 && minimum < .06, label);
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
    assert.ok(minimum >= -.001, label);
    if (blocked) {
      assert.ok(contactX !== undefined && Math.abs(contactX - (dir > 0 ? 68 : 82)) < e.carro.length / 2, label);
    } else {
      assert.ok((e.carro.position.x - x) * dir > 24 && e.juego.stats.salud === 100, label);
    }
  }
});

test('el canto del lago desliza el parabrisas por ambos costados y conserva el espacio para salir', t => {
  for (const [x, dir] of [[63, 1], [87, -1]]) for (const hz of [30, 60, 120]) {
    const e = drive(t, x, 306, dir > 0 ? 0 : Math.PI), gap = clearanceAt(e.carro);
    let minimum = Infinity;
    manejar(e, 4, entrada(1), hz, () => { minimum = Math.min(minimum, gap()); });
    assert.ok(minimum >= -.001 && minimum < .05, `desde X ${x} a ${hz} Hz, holgura ${minimum} m`);
    assert.ok(e.carro.position.z < 305, 'la pendiente lo desvía hacia la parte con mayor gálibo');
  }
});

test('un sedán que ya estaba bajo la cuña puede salir por donde el concreto sube', t => {
  const e = drive(t, 78.5, 20.86, -Math.PI / 2);
  assert.ok(e.sistema._bodyOverlap(78.5, 20.86, e.carro.position.y, -Math.PI / 2) > 0);
  manejar(e, 2.2, entrada(1));
  assert.ok(e.carro.position.z > 33 && e.carro.position.y < .15);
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
  car.vehicle.group.scale.setScalar(.05); // El GLB se normaliza una vez a sus dimensiones en metros.
  assert.ok(e.sistema._bodyOverlap(75, 24, .02, 0) > 0);
});
