import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { Car } from './helpers/traffic-world.js';
import { entrada, escenario } from './helpers/carjack-fisica.js';
import { actualizarCompresion, comprimirPaneles, registrarImpacto } from '../src/systems/impactoCarro.js';

function crear(t, model = 'sedanDeportivo', x = 0) {
  const carro = new Car(new Scene(), new Vector3(x, 0, 0), 0, { model, variant: 3, kind: 'carro' });
  t.after(() => carro.dispose());
  return carro;
}

const chapa = c => c.vehicle.bodyVisual.geometry.attributes;
function profundidad(c, base, sentido) {
  const { position } = chapa(c);
  let valor = 0;
  for (let i = 0; i < position.count; i++) valor = Math.max(valor, sentido * (base.position.getX(i) - position.getX(i)));
  return valor;
}

for (const fisica of [false, true]) {
  test('el alcance conserva el contacto inicial y las dos chapas se pliegan una sola vez por cuadro en ' +
    (fisica ? 'Rapier' : 'conducción habitual'), async t => {
    const a = crear(t), b = crear(t, 'hatchPopular', 8), carritos = [a, b];
    const { sistema, juego } = escenario(t, { carro: a, opciones: { fisica } });
    juego.cars.push(b);
    juego.collisions.setVehicles(juego.cars);
    sistema.enter({ car: a, alVolante: true });
    if (fisica) await sistema.fisicaLista;
    const paso = dt => {
      juego.collisions.setVehicles(juego.cars);
      a.update(dt); b.update(dt);
      sistema.update(dt, entrada());
    };
    for (let i = 0; i < 8; i++) paso(1 / 60);
    sistema.speed = 13;
    sistema.chasis?.chasis.setLinvel({ x: 13, y: 0, z: 0 }, true);
    const base = carritos.map(chapa);
    for (let i = 0; i < 80 && !a.danos; i++) paso(1 / 60);
    assert.ok(a.danos.frente > .3 && b.danos.atras > .3);
    assert.equal(b.vehicle.wheels.length, 0);
    for (const [j, carro] of carritos.entries()) {
      for (const nombre of ['position', 'normal', 'color']) {
        const antes = base[j][nombre].array, despues = chapa(carro)[nombre].array;
        assert.ok(despues.every((x, i) => x === antes[i]), carro.vehicle.model + ' ' + nombre);
      }
    }
    const medir = () => [profundidad(a, base[0], 1), profundidad(b, base[1], -1)];
    paso(.025);
    assert.equal(b.vehicle.wheels.length, 4);
    const inicio = medir();
    paso(0);
    a.update(.025); b.update(.025);
    assert.deepEqual(medir(), inicio);
    paso(.025);
    const mitad = medir();
    paso(.045);
    const pico = medir();
    for (let i = 0; i < 45; i++) paso(1 / 60);
    const final = medir();
    for (let i = 0; i < 2; i++) {
      assert.ok(inicio[i] > .25 * final[i] && inicio[i] < .6 * final[i]);
      assert.ok(mitad[i] > inicio[i] && mitad[i] < final[i]);
      assert.ok(pico[i] > final[i] && pico[i] < 1.07 * final[i]);
      assert.equal(carritos[i].danos.revision, 1);
    }
    assert.equal(b.vehicle.wheels.length, 0);
    assert.equal(sistema._panelesActivos.size, 0);
  });
}

const contacto = car => ({ u: car.length / 2, v: 0, a: -1, b: 0, ancho: car.width, nx: -1, nz: 0 });

test('reparar, descartar y reiniciar durante la compresión dejan en paz las demás partidas', t => {
  const juego = () => {
    const car = crear(t), e = escenario(t, { carro: car, opciones: { fisica: false } });
    e.sistema.car = car;
    registrarImpacto(e.sistema, contacto(car), 15);
    return e;
  };
  const base = chapa(crear(t)), a = juego(), b = juego(), c = juego();
  actualizarCompresion(a.sistema, .03);
  assert.ok(profundidad(a.carro, base, 1) > 0);
  assert.equal(profundidad(b.carro, base, 1), 0);
  assert.ok(a.carro.reparar());
  assert.equal(chapa(a.carro), base);
  b.carro.dispose();
  c.sistema.reset();
  assert.ok(profundidad(c.carro, base, 1) > .4);
  for (const e of [a, b, c]) {
    assert.equal(e.sistema._panelesActivos.size, 0);
    actualizarCompresion(e.sistema, 1);
  }
});

test('otro impacto en plena compresión acumula el daño sin sumar el rebote a la chapa ni al acabado', t => {
  const a = crear(t), b = crear(t), sistema = { car: a, game: {}, _emit() {} };
  for (const [v, rapidez] of [[0, 12], [.71, 11]]) {
    const punto = { ...contacto(a), v, ancho: .35 };
    registrarImpacto(sistema, punto, rapidez);
    b.recibirChoque(punto, rapidez / 13);
    actualizarCompresion(sistema, .023);
    b.update(1);
  }
  actualizarCompresion(sistema, 1);
  assert.deepEqual(a.danos, b.danos);
  for (const malla of ['bodyVisual', 'trimMesh']) {
    const atributos = c => c.vehicle[malla].geometry.attributes;
    for (const nombre of ['position', 'normal', 'color', 'roce']) {
      assert.deepEqual(atributos(a)[nombre].array, atributos(b)[nombre].array, malla + ' ' + nombre);
    }
  }
});

test('con movimiento reducido la abolladura queda asentada en los dos carros desde el contacto', t => {
  const anterior = globalThis.matchMedia, consulta = { matches: true };
  globalThis.matchMedia = () => consulta;
  t.after(() => {
    consulta.matches = false;
    if (anterior) globalThis.matchMedia = anterior;
    else delete globalThis.matchMedia;
  });
  const a = crear(t), b = crear(t, 'hatchPopular'), sala = {};
  const opuesto = { u: -b.length / 2, v: 0, a: 1, b: 0, ancho: b.width };
  comprimirPaneles(sala, a, { ...contacto(a), otro: b, opuesto }, 14, 1);
  assert.equal(sala._panelesActivos.size, 0);
  assert.ok(a.danos.frente > .3 && b.danos.atras > .3);
  for (const car of [a, b]) {
    const { position } = chapa(car), version = position.version;
    car.update(.03);
    actualizarCompresion(sala, .03);
    assert.equal(position.version, version);
  }
});
