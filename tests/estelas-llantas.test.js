import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Scene, Vector2, Vector3 } from 'three';
import { EstelasLlantas } from '../src/systems/EstelasLlantas.js';

function coche(z, rapidez = 11) {
  const group = new Group();
  group.position.z = z;
  const vehicle = { asientosRuedas: () => [[1.35, -.8], [1.35, .8], [-1.25, -.8], [-1.25, .8]] };
  return { car: { group, vehicle, position: group.position, width: 1.85, length: 4.2 }, speed: rapidez };
}

function escenario(t, calidad = 'baja') {
  const scene = new Scene(), estelas = new EstelasLlantas(scene);
  t.after(() => estelas.dispose());
  const distrito = { getGroundTypeAt: () => 'road', getMovementGroundHeight: (_x, _z, y) => y };
  return { estelas, distrito, juego: { player: { position: new Vector3() }, carjack: { car: null },
    world: { active: distrito }, weather: { wetness: .82, wind: new Vector2() }, renderer: { effectiveQuality: calidad },
    traffic: { vehicles: [] } } };
}

function avanzar(e, vehiculos, segundos, hz = 60) {
  const dt = 1 / hz;
  for (let i = 0; i < Math.round(segundos * hz); i++) {
    for (const v of vehiculos) v.car.position.x += v.speed * dt;
    e.estelas.update(dt, e.juego);
  }
}

function origenes(estelas) {
  const g = estelas.malla.geometry, p = g.attributes.aOrigen;
  return Array.from({ length: g.instanceCount }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)]);
}

for (const calidad of ['baja', 'alta']) {
  test(`el tráfico y el conductor dejan dos estelas sobre el piso todavía húmedo en ${calidad}`, t => {
    const e = escenario(t, calidad), taxi = coche(0), propio = coche(7);
    e.juego.traffic.vehicles = [taxi, propio];
    e.juego.carjack = propio;
    e.estelas.update(1 / 60, e.juego);
    avanzar(e, [taxi, propio], .5);
    const muestras = origenes(e.estelas);
    assert.ok(muestras.length >= 32);
    const bandas = new Set(muestras.map(([, , z]) => z.toFixed(1)));
    assert.deepEqual([...bandas].sort(), ['-0.8', '0.8', '6.2', '7.8']);
    assert.equal(new Set(muestras.map(([x, , z]) => x.toFixed(3) + '/' + z)).size, muestras.length,
      'un carro incorporado al tráfico y al volante emite una vez');
    assert.equal(e.estelas.malla.material.depthWrite, false);
    assert.equal(e.estelas.malla.geometry.drawRange.count, calidad === 'baja' ? 54 : 96);
    assert.ok(e.estelas.malla.visible);
    taxi.speed = propio.speed = 0;
    avanzar(e, [taxi, propio], 1);
    assert.equal(e.estelas.malla.visible, false);
    assert.equal(origenes(e.estelas).length, 0);
    e.juego.weather.wetness = 0; taxi.speed = propio.speed = 12;
    avanzar(e, [taxi, propio], .5);
    assert.equal(origenes(e.estelas).length, 0);
  });
}

test('la cubierta protege solo sus ruedas; un charco bajo el techo y el tablero mojado siguen lanzando agua', t => {
  const e = escenario(t), taxi = coche(0), barrio = e.distrito;
  e.juego.traffic.vehicles = [taxi];
  barrio.rainCover = { heightAt: () => 6 };
  barrio.streetPuddles = { surfaceAt: (_x, y, z) => y === 0 && z < 0 ? 1 : 0 };
  e.estelas.update(1 / 60, e.juego);
  avanzar(e, [taxi], .4);
  const bajo = origenes(e.estelas);
  assert.ok(bajo.length > 0 && bajo.every(([, y, z]) => y === 0 && z < 0));
  e.estelas.reset();
  barrio.streetPuddles.surfaceAt = () => 0;
  avanzar(e, [taxi], .4);
  assert.equal(origenes(e.estelas).length, 0);
  taxi.car.position.y = 6;
  barrio.getGroundTypeAt = () => 'grass';
  avanzar(e, [taxi], .4);
  const tablero = origenes(e.estelas);
  assert.ok(tablero.length > bajo.length && tablero.every(([, y]) => y === 6));
  e.estelas.reset();
  barrio.rainCover.heightAt = () => null;
  avanzar(e, [taxi], .4);
  assert.equal(origenes(e.estelas).length, 0, 'no levanta agua de asfalto sobre pasto');
});

test('Rapier usa el contacto real de cada rueda y al retroceder pulveriza desde el eje que queda a la zaga', t => {
  const e = escenario(t), conductor = coche(0, -6), vistas = new Set();
  e.juego.carjack = conductor;
  conductor.chasis = { vehiculo: {
    wheelIsInContact(i) { vistas.add(i); return i === 1; },
    wheelContactPoint(_i, destino) { return destino.set(conductor.car.position.x + 1.35, .23, .81); }
  } };
  e.estelas.update(1 / 60, e.juego);
  avanzar(e, [conductor], .5);
  const muestras = origenes(e.estelas);
  assert.deepEqual([...vistas].sort(), [0, 1]);
  assert.ok(muestras.length > 0 && muestras.every(([x, y, z]) => x > conductor.car.position.x && Math.abs(y - .23) < 1e-6 && Math.abs(z - .81) < 1e-6));
  const salida = e.estelas.malla.geometry.attributes.aSalida;
  assert.equal(salida.getX(0), 1);
});

test('los metros emitidos son iguales a 15, 30 y 120 Hz y ningún teletransporte tiende una estela entre cuadras', t => {
  for (const rapidez of [15, 50]) {
    let esperado;
    for (const hz of [15, 30, 120]) {
      const e = escenario(t), conductor = coche(0, rapidez);
      e.juego.carjack = conductor;
      e.estelas.update(1 / hz, e.juego);
      avanzar(e, [conductor], .4, hz);
      const rastro = origenes(e.estelas).filter(([, , z]) => z > 0).map(([x]) => x.toFixed(3));
      assert.ok(rastro.length >= 9);
      esperado ??= rastro;
      assert.deepEqual(rastro, esperado);
      conductor.car.position.x += 80;
      avanzar(e, [conductor], .2, hz);
      assert.ok(origenes(e.estelas).every(([x]) => x < 30 || x > 75));
    }
  }
});

test('cambiar de calidad mantiene la fase de la rueda sin crear gotas duplicadas ni al otro lado del cuadro', t => {
  const e = escenario(t), conductor = coche(0, 12);
  e.juego.carjack = conductor;
  e.estelas.update(.05, e.juego);
  conductor.car.position.x = .6;
  e.estelas.update(.05, e.juego);
  assert.equal(origenes(e.estelas).length, 0);
  e.juego.renderer.effectiveQuality = 'alta';
  conductor.car.position.x = .8;
  e.estelas.update(1 / 60, e.juego);
  const posiciones = origenes(e.estelas);
  assert.equal(posiciones.length, 2);
  for (const [x] of posiciones) assert.ok(Math.abs(x - (.6 + (1 - .6 / .64) * .5 - 1.25)) < 1e-5);
});

test('crear, emitir y reiniciar conserva el azar de la partida; stop libera los dos recursos una vez', t => {
  const scene = new Scene(), conductor = coche(0), e = escenario(t);
  let sorteos = 0;
  t.mock.method(Math, 'random', () => { sorteos++; return .25; });
  const estelas = new EstelasLlantas(scene);
  e.estelas = estelas; e.juego.carjack = conductor;
  avanzar(e, [conductor], .5);
  const puntos = origenes(estelas);
  assert.ok(puntos.length > 0);
  estelas.update(0, e.juego);
  assert.deepEqual(origenes(estelas), puntos);
  estelas.reset();
  assert.equal(origenes(estelas).length, 0);
  assert.equal(sorteos, 0);
  let liberados = 0;
  for (const recurso of [estelas.malla.geometry, estelas.malla.material]) recurso.addEventListener('dispose', () => liberados++);
  estelas.dispose(); estelas.dispose();
  estelas.update(.1, e.juego);
  assert.equal(liberados, 2);
  assert.equal(scene.children.length, 0);
});
