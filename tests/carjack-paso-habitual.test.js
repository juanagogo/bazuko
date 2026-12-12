import assert from 'node:assert/strict';
import { test } from 'node:test';
import { carroDePrueba, entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';

test('a 54 km/h cada imagen recorre su distancia a 75, 144 y 240 Hz mientras el jugador sigue la posición física', t => {
  for (const hz of [75, 144, 240]) {
    const e = escenario(t, { opciones: { fisica: false } });
    subir(e);
    const mando = entrada(1);
    manejar(e, 4, mando, hz);
    let antes = e.sistema.posicionVisual.x;
    manejar(e, 1, mando, hz, () => {
      const x = e.sistema.posicionVisual.x;
      assert.ok(Math.abs(x - antes - 15 / hz) < 1e-8, `${hz} Hz: avanzó ${x - antes} m`);
      assert.ok(e.carro.position.x - x >= -1e-8 && e.carro.position.x - x <= 15 / 120 + 1e-8);
      assert.ok(e.juego.player.position.equals(e.carro.position));
      antes = x;
    });
  }
});

test('la pausa y el cambio de carro conservan cada paso en su sesión', t => {
  const e = escenario(t, { opciones: { fisica: false } }), mando = entrada(1);
  subir(e);
  assert.equal(e.sistema.posicionVisual, null);
  e.sistema.update(1 / 240, mando);
  assert.ok(e.sistema.posicionVisual.equals(e.carro.position));
  e.sistema.update(0, mando);
  assert.equal(e.sistema.speed, 0);
  e.sistema.reset();
  assert.equal(e.sistema.posicionVisual, null);
  assert.equal(e.sistema.rumboVisual, null);

  const segundo = carroDePrueba({ x: 7, rumbo: 1 });
  e.juego.cars.push(segundo);
  e.juego.player.position.set(7, 0, -1.5);
  subir({ ...e, carro: segundo });
  e.sistema.update(1 / 240, mando);
  assert.equal(e.sistema.speed, 0, 'el medio paso del primer carro se descartó');
  assert.ok(e.sistema.posicionVisual.equals(segundo.position));
  assert.equal(e.sistema.rumboVisual, 1);
  e.sistema.update(1 / 240, mando);
  assert.ok(e.sistema.speed > 0, 'los dos medios pasos del segundo carro lo ponen en marcha');
});

test('al entrar el chasis experimental deja de usarse la interpolación del manejo habitual', async t => {
  const carga = Promise.withResolvers();
  const e = escenario(t, { opciones: { fisica: true, cargarFisica: () => carga.promise } });
  subir(e);
  e.sistema.update(1 / 144, entrada(1));
  assert.ok(e.sistema.posicionVisual);
  carga.resolve(() => ({ liberar() {} }));
  await e.sistema.fisicaLista;
  assert.equal(e.sistema.posicionVisual, null);
  assert.equal(e.sistema.rumboVisual, null);
});
