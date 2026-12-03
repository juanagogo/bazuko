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
  // XYZ, rumbo y velocidad. La recta conserva la trayectoria de e704d59; en curva manda el eje delantero.
  const referencia = [
    [29.05077991514195, 1.4041139538354306, -12.104137861487631, .37, 15],
    [35.77843, 1.73867, -15.37655, .59529, 15],
    [41.51901, 2.05913, -19.91840, .65488, 14.3],
    [45.18866, 2.26016, -22.63082, .63432, 4.6],
    [42.28745, 2.10142, -20.49624, .63432, -5],
    [37.69212, 1.88441, -18.83603, -.04359, -5],
    [36.77563, 1.84932, -18.91493, -.09927, 0]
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
