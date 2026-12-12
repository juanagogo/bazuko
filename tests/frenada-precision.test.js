import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { Car } from './helpers/traffic-world.js';
import { entrada, escenario } from './helpers/carjack-fisica.js';
import { FrenadaPrecision, PISTA, limitesPista } from '../src/sala/frenadaPrecision.js';

function banco() {
  const car = { position: {}, length: 4, width: 2, group: { rotation: {} } };
  const juez = new FrenadaPrecision();
  function pasar(frente, speed, giro = 0, dt = .05) {
    const h = car.group.rotation.y = Math.PI / 2 + giro;
    car.position.z = frente + Math.sin(h) * car.length / 2;
    juez.medir(dt, { car, speed, velocidadLateral: 0 });
  }
  function parar(error, giro = 0) {
    pasar(0, 12);
    pasar(-11, 12);
    for (let i = 0; i < 6; i++) pasar(PISTA.meta + error, 0, giro);
  }
  return { juez, pasar, parar };
}

test('el mínimo se mide justo al cruzar la blanca y no al enviar el último cuadro', () => {
  const { juez, pasar } = banco();
  pasar(-6.9, PISTA.minima + .5);
  pasar(-7.9, PISTA.minima - 1.5);
  assert.ok(Math.abs(juez.velocidadControl - (PISTA.minima + .30)) < 1e-7);
  assert.equal(juez.paso, 'aproximar');
  juez.reiniciar();
  pasar(-6.9, PISTA.minima - .5);
  pasar(-7.9, PISTA.minima + 1.5);
  assert.equal(juez.paso, 'lento');
  pasar(-25, 15);
  assert.equal(juez.paso, 'lento');
  assert.equal(juez.mejor, undefined);
});

test('ambos extremos del parachoques deben entrar en la franja y un intento solo puntúa una vez', () => {
  const { juez, parar, pasar } = banco();
  parar(PISTA.margen);
  assert.equal(juez.paso, 'acierto');
  assert.equal(juez.mejor, PISTA.margen);
  pasar(PISTA.meta, 0, 0, .6);
  assert.equal(juez.mejor, PISTA.margen);
  juez.reiniciar();
  parar(PISTA.margen - .1, .25);
  assert.equal(juez.paso, 'corto');
  juez.reiniciar();
  parar(-1.5);
  assert.equal(juez.paso, 'largo');
  juez.reiniciar();
  parar(0, Math.PI);
  assert.equal(juez.paso, 'torcido');
  juez.reiniciar();
  pasar(0, 15);
  pasar(PISTA.control, 15);
  pasar(-23.6, 1);
  pasar(-23.1, -1);
  assert.equal(juez.paso, 'reversa');
  assert.equal(juez.mejor, PISTA.margen);
});

test('pausar detiene la medición. Cada suelo recuerda su mejor distancia aunque se cambie de piso', () => {
  const { juez, parar, pasar } = banco();
  pasar(0, 12); pasar(-20, 10);
  for (let i = 0; i < 20; i++) pasar(-23, 0, 0, 0);
  assert.equal(juez.resultado, null);
  assert.equal(juez.paso, 'frenar');
  for (const [mojado, error, record] of [[false, .72, true], [true, 1, true], [false, .91, false], [false, .35, true]]) {
    juez.reiniciar(mojado);
    parar(error);
    assert.equal(juez.resultado.record, record);
  }
  assert.ok(Math.abs(juez.mejor - .35) < .001);
  juez.reiniciar(true);
  assert.equal(juez.mejor, 1);
});

function recorrido(t, hz, mojado, reaccion) {
  const carro = new Car(new Scene(), new Vector3(0, 0, PISTA.salida), Math.PI / 2,
    { model: 'sedanNoventero', variant: 4, kind: 'carro' });
  t.after(() => carro.dispose());
  const ensayo = escenario(t, { carro, opciones: { fisica: false, tablero: false } });
  const { juego, sistema } = ensayo;
  juego.collisions = limitesPista();
  juego.weather = { wetness: mojado ? 1 : 0 };
  sistema.enter({ car: carro, alVolante: true });
  assert.equal(sistema.transition, null);
  assert.equal(juego.steal.buscado, 0);
  assert.equal(juego.player.atWheel, true);
  const juez = new FrenadaPrecision();
  juez.reiniciar(mojado);
  let aviso = Infinity, inicio;
  for (let i = 0; i < 9 * hz && !juez.resultado; i++) {
    const freno = i >= aviso + Math.round(reaccion * hz);
    juego.input = freno ? entrada(0, 0, true) : entrada(1);
    sistema.update(1 / hz, juego.input);
    juez.medir(1 / hz, sistema);
    if (juez.paso === 'frenar' && aviso === Infinity) { aviso = i; inicio = juez.distancia; }
  }
  return { juez, inicio, carro };
}

for (const hz of [30, 60, 144]) test('el sedán frena sobre la raya en seco y mojado a ' + hz + ' Hz', t => {
  const seco = recorrido(t, hz, false, .22);
  const mojado = recorrido(t, hz, true, .22);
  for (const vuelta of [seco, mojado]) {
    assert.equal(vuelta.juez.paso, 'acierto');
    assert.ok(vuelta.juez.mejor < .75);
    assert.equal(vuelta.juez.velocidadControl, 15);
    assert.ok(!vuelta.carro.danos);
  }
  assert.ok(mojado.inicio - seco.inicio > 2, 'avisa antes al perder agarre');
});

test('sin frenar se registra la abolladura del frente y no una reversa por el rebote', t => {
  const { juez, carro } = recorrido(t, 60, false, Infinity);
  assert.equal(juez.paso, 'choque');
  assert.equal(juez.mejor, undefined);
  assert.ok(carro.danos.frente > .3);
  assert.ok(carro.position.z - carro.length / 2 > PISTA.fondo - .01);
});
