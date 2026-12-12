import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { Bogota, Car, CollisionSystem } from './helpers/traffic-world.js';
import { entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';
import { Game } from '../src/core/game.js';
import { buildColpatriaViaduct } from '../src/world/bogota/ColpatriaViaduct.js';

const ciudad = new Bogota(), calles = new CollisionSystem(), bajos = new Map();
ciudad.map = ciudad._layout();
ciudad._buildCollisions(ciudad.map, calles);
for (const malla of buildColpatriaViaduct(ciudad.map, { collisions: calles }).children) {
  if (malla.name !== 'Tablero de concreto') continue;
  const p = malla.geometry.attributes.position;
  bajos.set(Math.floor(malla.userData.stationStart),
    { izq: p.getX(4), der: p.getX(5), z0: p.getZ(4), z1: p.getZ(6), y0: p.getY(4), y1: p.getY(6) });
}

function montar(t, x, z, rumbo) {
  const scene = new Scene(), opciones = { kind: 'carro', model: 'sedanPopular', variant: 3 };
  const carro = new Car(scene, new Vector3(x, ciudad._streetHeight(x, z), z), rumbo, opciones);
  const vecino = new Car(scene, new Vector3(50, 0, 35), 0, { ...opciones, traffic: true });
  t.after(() => { carro.dispose(); vecino.dispose(); });
  const pista = escenario(t, { carro, opciones: { fisica: false } }), { juego } = pista;
  Object.setPrototypeOf(juego, Game.prototype);
  Object.assign(juego, { collisions: calles, world: { active: ciudad }, sceneMgr: { scene },
    _effectiveQuality: 'baja', localLights: { update() {} }, performanceHUD: { update: () => false },
    renderer: { effectiveQuality: 'baja', resolution: { resetWindow() {} } } });
  const parqueada = carro.vehicle.trimMesh.geometry;
  subir(pista);
  const malla = carro.vehicle.trimMesh, original = vecino.vehicle.trimMesh.geometry;
  assert.equal(malla.geometry, original);
  let ms = 0;
  function dibujar(observar = () => {}) {
    juego.renderer.render = () => { scene.updateMatrixWorld(); observar(); };
    juego._renderFrame(ms += 1000 / 60, true);
  }
  return { ...pista, malla, original, parqueada, vecino, dibujar };
}

// Medición contra la cara inferior de la malla dibujada en las dos rampas rectas.
function holgura(malla, geometria) {
  const p = new Vector3(), { inicio, fin } = geometria.userData.antena;
  let minimo = Infinity;
  for (let i = inicio; i < fin; i++) {
    p.fromBufferAttribute(geometria.attributes.position, i).applyMatrix4(malla.matrixWorld);
    const b = bajos.get(Math.floor(p.z));
    if (b && p.x >= b.izq && p.x <= b.der) {
      const y = b.y0 + (b.y1 - b.y0) * (p.z - b.z0) / (b.z1 - b.z0);
      minimo = Math.min(minimo, y - p.y);
    }
  }
  return minimo;
}

test('en reversa bajo ambas rampas la antena cede en la pose dibujada y recupera su forma al salir', t => {
  for (const [z, rumbo] of [[36, -Math.PI / 2], [292, Math.PI / 2]]) {
    const e = montar(t, 78.5, z, rumbo);
    let antes = Infinity, despues = Infinity;
    manejar(e, 6, entrada(-1), 60, () => e.dibujar(() => {
      antes = Math.min(antes, holgura(e.malla, e.original));
      despues = Math.min(despues, holgura(e.malla, e.malla.geometry));
    }));
    assert.ok(antes < -.08 && despues >= -.001, `desde Z ${z}: original ${antes} m, dibujada ${despues} m`);
    assert.notEqual(e.malla.geometry, e.original);
    manejar(e, 2, entrada(1), 60, () => e.dibujar());
    assert.equal(e.malla.geometry, e.original);
  }
});

test('la antena se pliega durante un cruce completo y sigue erguida donde tiene gálibo', t => {
  for (const [z, pliega] of [[22.85, true], [23.5, false]]) {
    const e = montar(t, 63, z, 0);
    let toco = false, minimo = Infinity;
    manejar(e, 3.2, entrada(1), 60, () => e.dibujar(() => {
      toco ||= e.malla.geometry !== e.original;
      minimo = Math.min(minimo, holgura(e.malla, e.malla.geometry));
    }));
    assert.equal(toco, pliega);
    assert.ok(minimo >= -.001 && e.carro.position.x > 87 && e.juego.stats.salud === 100,
      `Z ${z}: X final ${e.carro.position.x}, holgura ${minimo} m, salud ${e.juego.stats.salud}`);
    assert.equal(e.malla.geometry, e.original);
  }
});

test('solo giran los vértices de la varilla que toca techo aunque el jugador cambie de carro', t => {
  const e = montar(t, 75, 22.85, 0), vecino = e.vecino.vehicle.trimMesh;
  const posiciones = e.original.attributes.position.array, antes = posiciones.slice();
  const { inicio, fin } = e.original.userData.antena, piezas = e.malla.parent.children.length;
  e.dibujar();
  const propia = e.malla.geometry, dibujada = propia.attributes.position.array;
  assert.notEqual(propia, e.original);
  assert.equal(e.malla.parent.children.length, piezas);
  assert.equal(vecino.geometry, e.original);
  assert.deepEqual(posiciones, antes);
  assert.deepEqual(dibujada.subarray(0, inicio * 3), antes.subarray(0, inicio * 3));
  assert.deepEqual(dibujada.subarray(fin * 3), antes.subarray(fin * 3));
  assert.notDeepEqual(dibujada.subarray(inicio * 3, fin * 3), antes.subarray(inicio * 3, fin * 3));
  let liberadas = 0;
  propia.addEventListener('dispose', () => liberadas++);
  e.sistema.car = e.vecino;
  e.dibujar();
  assert.equal(e.malla.geometry, propia);
  assert.equal(vecino.geometry, e.original);
  assert.equal(liberadas, 0);
  e.carro.position.x = 55;
  e.dibujar();
  assert.equal(e.malla.geometry, e.original);
  assert.equal(liberadas, 1);
});

test('al bajarse en ambas rampas la antena sigue plegada hasta que el parqueado vuelve a su puesto', t => {
  const consulta = t.mock.method(ciudad, 'getFallDeckTriangles');
  for (const [z, rumbo] of [[36, -Math.PI / 2], [292, Math.PI / 2]]) {
    const e = montar(t, 78.5, z, rumbo);
    const vecino = new Car(e.juego.sceneMgr.scene, new Vector3(55, .02, z), 0, { kind: 'carro', model: 'sedanPopular' });
    t.after(() => vecino.dispose());
    assert.equal(vecino.vehicle.trimMesh.geometry, e.parqueada);
    manejar(e, 6, entrada(-1), 60, () => e.dibujar());
    let liberadas = 0, holguraMinima = Infinity;
    e.malla.geometry.addEventListener('dispose', () => liberadas++);
    assert.ok(e.sistema.exit());
    for (let i = 0; i < 120; i++) {
      e.sistema.update(1 / 60, entrada());
      e.carro.update(1 / 60, e.juego.player.position);
      e.dibujar(() => { holguraMinima = Math.min(holguraMinima, holgura(e.malla, e.malla.geometry)); });
    }
    assert.ok(holguraMinima >= -.001 && holgura(e.malla, e.parqueada) < -.19);
    assert.equal(liberadas, 1, 'libera la moldura del conductor al integrar las ruedas');
    assert.notEqual(e.malla.geometry, e.parqueada);
    assert.equal(e.malla.geometry.index.count, e.parqueada.index.count);
    assert.equal(vecino.vehicle.trimMesh.geometry, e.parqueada);
    const consultas = consulta.mock.callCount();
    e.dibujar();
    assert.equal(consulta.mock.callCount(), consultas, 'el parqueado quieto conserva la pose sin consultar la losa');
    e.malla.geometry.addEventListener('dispose', () => liberadas++);
    e.juego.player.position.x += 120;
    manejar(e, 1.1, entrada(), 60, () => e.dibujar());
    assert.equal(e.carro.position.z, z);
    assert.equal(e.malla.geometry, e.parqueada);
    assert.equal(liberadas, 2, 'libera la moldura de parqueado cuando su puesto tiene espacio');
  }
});
