import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

test('la conducción habitual completa la misma maniobra con la física omitida o apagada y nunca carga Rapier', async t => {
  const cargas = new Int32Array(new SharedArrayBuffer(4));
  const observador = `
    let cargas;
    export function initialize(datos) { cargas = datos; }
    export function resolve(ruta, contexto, siguiente) {
      if (ruta.includes('@dimforge/rapier3d-compat')) Atomics.add(cargas, 0, 1);
      return siguiente(ruta, contexto);
    }
  `;
  register('data:text/javascript,' + encodeURIComponent(observador), { parentURL: import.meta.url, data: cargas });
  await import('../src/core/game.js');
  const { escenario, carroDePrueba, subir, manejar, entrada, estado } = await import('./helpers/carjack-fisica.js');
  const suelo = (x, z) => .04 * x - .02 * z;
  const maniobra = [
    [3, 30, entrada(1)], [.5, 60, entrada(1, 1)], [.5, 144, entrada(0, -1)],
    [.5, 30, entrada(0, 0, true)], [2, 60, entrada(-1)], [1, 144, entrada(-1, 1)], [.5, 60, entrada(1)]
  ];
  // XYZ, rumbo y velocidad del manejo estándar de 38383bf medidos a 120 Hz en los siete tramos.
  const referencia = [
    [28.876551242431876, 1.3957932692500592, -12.036560977639208, .37, 15],
    [35.60420, 1.73035, -15.30890, .59533, 15],
    [41.34423, 2.05078, -19.85066, .65494, 14.3],
    [45.11127, 2.25716, -22.63531, .63457, 4.6],
    [42.20905, 2.09834, -20.49889, .63457, -5],
    [37.61415, 1.88132, -18.83748, -.04332, -5],
    [36.67700, 1.84545, -18.91846, -.09947, 0]
  ];
  let sinOpcion;
  for (const opciones of [{}, { fisica: false }]) {
    const carro = carroDePrueba({ x: 3, y: suelo(3, -2), z: -2, rumbo: .37 });
    const escena = escenario(t, { opciones, suelo, carro });
    subir(escena);
    const muestras = [];
    for (const [segundos, hz, mando] of maniobra) {
      manejar(escena, segundos, mando, hz);
      muestras.push(estado(escena));
    }
    await escena.sistema.fisicaLista;
    assert.deepEqual(muestras[0], referencia[0]);
    if (sinOpcion) assert.deepEqual(muestras, sinOpcion);
    else sinOpcion = muestras;
    for (let i = 1; i < muestras.length; i++) {
      assert.ok(muestras[i].every((v, j) => Math.abs(v - referencia[i][j]) < .00001), `tramo ${i}: ${muestras[i]}`);
    }
  }
  assert.equal(Atomics.load(cargas, 0), 0, 'ningún módulo intentó importar Rapier');
});
