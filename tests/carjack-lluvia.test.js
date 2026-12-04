import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Mesh, PlaneGeometry, Scene } from 'three';
import { CARJACK } from '../src/systems/CarjackSystem.js';
import { WaterEffects } from '../src/systems/WaterEffects.js';
import { buildRainCover } from '../src/world/RainCover.js';
import { curbRuns } from '../src/world/bogota/StreetDetails.js';
import { addStreetPuddles, setPuddles } from '../src/world/bogota/StreetPuddles.js';
import { alVolante, carroDePrueba, entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';

async function recorrido(t, fisica, humedad, maniobra, cubierta, piso = 0) {
  const carro = carroDePrueba({ y: piso });
  const escena = escenario(t, { carro, suelo: () => piso, opciones: { fisica } });
  escena.juego.weather = { wetness: humedad, isRaining: false }; // La lluvia ya paró.
  escena.juego.world.active.rainCover = cubierta;
  if (fisica) await alVolante(escena);
  else subir(escena);
  manejar(escena, 4, entrada(1));
  assert.ok(Math.abs(escena.sistema.speed - CARJACK.maxSpeed) < .01);
  const inicio = carro.position.clone();
  if (maniobra === 'giro') {
    manejar(escena, .6, entrada(1, 1));
    return Math.abs(carro.position.z - inicio.z);
  }
  const mando = maniobra === 'mano' ? entrada(0, 0, true) : entrada(-1);
  for (let i = 0; i < 240 && escena.sistema.speed > .2; i++) escena.sistema.update(1 / 60, mando);
  assert.ok(escena.sistema.speed <= .2, 'el carro se detuvo');
  return carro.position.x - inicio.x;
}

for (const fisica of [true, false]) {
  const modelo = fisica ? 'Rapier' : 'normal';
  test(`freno y giro del sedán ${modelo} con los mismos mandos desde 54 km/h, en seco y con humedad residual`, async t => {
    // Referencias en metros: Rapier a 60 Hz y el manejo habitual original a 120 Hz.
    for (const [mando, referenciaSeco] of [['pedal', fisica ? 8.51 : 8.59], ['mano', fisica ? 10.97 : 5.74],
      ['giro', fisica ? 1.33 : 1.00]]) {
      const seco = await recorrido(t, fisica, 0, mando);
      const humedo = await recorrido(t, fisica, .5, mando);
      const mojado = await recorrido(t, fisica, 1, mando);
      assert.ok(Math.abs(seco - referenciaSeco) < .06, `${mando} en seco: ${seco} m`);
      if (mando === 'giro') {
        assert.ok(mojado < humedo && humedo < seco && mojado < seco * .85, `desplazamiento lateral: ${[seco, humedo, mojado]}`);
      } else {
        assert.ok(mojado > humedo && humedo > seco && mojado > seco * 1.2, `frenado con ${mando}: ${[seco, humedo, mojado]}`);
      }
    }
  });

  test(`el sedán ${modelo} recupera el agarre bajo la cubierta y vuelve a patinar encima del tablero`, async t => {
    const tablero = new Mesh(new PlaneGeometry(260, 24).rotateX(-Math.PI / 2));
    tablero.position.y = 6;
    tablero.userData.rainCover = true;
    const cubierta = buildRainCover(tablero);
    t.after(() => { cubierta.dispose(); tablero.geometry.dispose(); tablero.material.dispose(); });
    const seco = await recorrido(t, fisica, 0, 'pedal');
    const bajo = await recorrido(t, fisica, 1, 'pedal', cubierta);
    const encima = await recorrido(t, fisica, 1, 'pedal', cubierta, 6);
    assert.ok(Math.abs(seco - bajo) < .02, `seco ${seco} m, bajo el tablero ${bajo} m`);
    assert.ok(encima > bajo * 1.4, `frenado sobre el tablero: ${encima} m`);
  });
}

test('la misma cuneta estrecha recibe las cuatro ruedas y un sonido a 30, 60 y 120 Hz', async t => {
  const calle = { group: new Group(), getGroundHeight: () => 0,
    map: Array.from({ length: 24 }, () => ['sidewalk', 'road', 'road', 'road', 'sidewalk']) };
  addStreetPuddles(calle.group, calle, curbRuns(calle.map));
  setPuddles(1);
  t.after(() => setPuddles(0));
  const charcos = calle.streetPuddles, cuneta = charcos.surfaceAt(1.12, 0, 20);
  assert.ok(cuneta);
  const paso = charcos.step.bind(charcos);
  for (const fisica of [true, false]) for (const hz of [30, 60, 120]) {
    const carro = carroDePrueba({ x: -4.07, z: 20 });
    const escena = escenario(t, { carro, opciones: { fisica } });
    const { juego, sistema } = escena;
    juego.world.active.streetPuddles = charcos;
    juego.weather = { wetness: 1 };
    const agua = juego.waterEffects = new WaterEffects(new Scene());
    t.after(() => agua.dispose());
    const impactos = [], sonidos = [];
    let ultimaSuperficie;
    charcos.step = (x, y, z, id) => {
      assert.equal(id, charcos.surfaceAt(x, y, z));
      ultimaSuperficie = id;
      impactos.push(id);
      return paso(x, y, z, id);
    };
    juego.audio = { playWaterSplash: () => sonidos.push(ultimaSuperficie) };
    if (fisica) (await alVolante(escena)).chasis.setLinvel({ x: CARJACK.maxSpeed, y: 0, z: 0 }, true);
    else subir(escena);
    sistema.speed = CARJACK.maxSpeed;
    manejar(escena, .85, entrada(1), hz);
    assert.equal(impactos.filter(id => id === cuneta).length, 4, `${hz} Hz, físico ${fisica}`);
    assert.equal(sonidos.filter(id => id === cuneta).length, 1);
    assert.ok(agua.dropPool.some(gota => gota.active), 'las llantas lanzaron gotas del depósito del juego');
    const total = sonidos.length;
    sistema.speed = 0;
    sistema.chasis?.chasis.setLinvel({ x: 0, y: 0, z: 0 }, true);
    manejar(escena, 1, entrada(0, 0, true), hz);
    assert.equal(sonidos.length, total, 'el coche quieto conserva los efectos que ya emitió');
  }
});
