import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { Car } from '../src/entities/Car.js';
import { InventorySystem } from '../src/systems/InventorySystem.js';
import { actualizarCompresion, comprimirPaneles } from '../src/systems/impactoCarro.js';
import { ITEMS } from '../src/data/items.js';
import { getCarGeometry } from '../src/world/bogota/VehicleBody.js';
import { GAS_STATION } from '../src/world/bogota/GasStation.js';
import { alVolante, completarTransicion, entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';

function auto(t, model = 'sedanNoventero') {
  const car = new Car(new Scene(), new Vector3(154, 0, 100), 0, { model, variant: 5, kind: 'carro' });
  t.after(() => car.dispose());
  return car;
}

const frente = car => ({ u: car.length / 2, v: 0, a: -1, b: 0, ancho: car.width });
const chapa = car => car.vehicle.bodyVisual.geometry;
const fisura = car => car.group.getObjectByName('Fisuras del vidrio');
const posicion = geo => geo.attributes.position.array;
const raspado = geo => {
  const { roce } = geo.attributes;
  let pico = 0;
  for (let i = 0; i < roce?.count; i++) pico = Math.max(pico, roce.getW(i));
  return pico;
};

function mantener(tecla) {
  const pulsada = new Set([tecla]);
  return { ...entrada(), isDown: k => k === tecla, consumePress: k => pulsada.delete(k) };
}

async function taller(t, model, fisica = false) {
  const e = escenario(t, { carro: auto(t, model), opciones: { fisica } });
  const g = e.juego;
  g.world.active.gasStation = GAS_STATION;
  g.inventory = new InventorySystem();
  g.inventory.add(ITEMS.chatarra, 2);
  g.stats.dinero = 1500;
  g.clock = { lightsOn: true };
  if (fisica) await alVolante(e);
  else subir(e);
  return e;
}

for (const [modelo, pago, hz, fisica] of [['sedanNoventero', 'KeyE', 30, false], ['hatchPopular', 'KeyQ', 120, true]]) {
  test('el taller de ' + modelo + ' cobra una vez al terminar y endereza sin rebote durante 420 ms', async t => {
    const e = await taller(t, modelo, fisica), { carro, juego, sistema } = e;
    const reparaciones = [];
    juego.mecanica = { confirmar: () => reparaciones.push([!!carro.danos?.ultimo, juego.stats.dinero, juego.inventory.count('chatarra')]) };
    const base = chapa(carro), luces = () => carro.vehicle.beam.material.userData.lucesActivas.toArray();
    const luzSana = luces(), metal = () => juego.inventory.count('chatarra');
    const punto = frente(carro);
    if (modelo === 'hatchPopular') { punto.u *= -1; punto.a = 1; }
    carro.recibirChoque(punto, 1);
    carro.update(.7);
    assert.notDeepEqual(luces(), luzSana);
    const rota = chapa(carro), antes = posicion(rota).slice(), rayas = raspado(rota), grieta = fisura(carro);
    assert.ok(rayas > 0 && grieta);
    let liberadas = 0;
    for (const g of [rota, grieta.geometry, grieta.material]) g.addEventListener('dispose', () => liberadas++);
    const tecla = mantener(pago);
    manejar(e, 1.4 - 1 / hz, tecla, hz);
    assert.deepEqual([metal(), juego.stats.dinero], [2, 1500]);
    assert.deepEqual(reparaciones, []);
    assert.ok(carro.danos?.ultimo);
    sistema.update(1 / hz, tecla);
    const saldo = pago === 'KeyE' ? [1, 1500] : [2, 600];
    assert.deepEqual(reparaciones, [[false, saldo[1], saldo[0]]], 'Luz confirma el arreglo después del pago');
    assert.deepEqual([metal(), juego.stats.dinero], saldo);
    assert.equal(carro.danos, null);
    assert.equal(carro.reparar(), false);
    assert.deepEqual(luces(), luzSana);
    assert.equal(sistema._panelesActivos.size, 1);
    sistema.update(0, tecla);
    carro.update(.21); // el reloj de la carrocería no puede avanzar dos veces
    assert.deepEqual(posicion(chapa(carro)), antes);
    let anterior = 1;
    for (let paso = 1; paso <= 5; paso++) {
      actualizarCompresion(sistema, .07);
      const u = paso / 6, resto = 1 - u * u * (3 - 2 * u);
      assert.equal(chapa(carro), rota);
      assert.ok(posicion(base).every((x, i) => Math.abs(posicion(rota)[i] - x - (antes[i] - x) * resto) < 1e-6));
      assert.ok(Math.abs(raspado(rota) - rayas * resto) < 1 / 255);
      assert.ok(grieta.material.opacity > 0 && grieta.material.opacity <= anterior);
      anterior = grieta.material.opacity;
      assert.equal(liberadas, 0);
    }
    assert.ok(anterior < .2);
    actualizarCompresion(sistema, .07);
    assert.equal(liberadas, 3);
    assert.equal(fisura(carro), undefined);
    assert.equal(chapa(carro), base);
    assert.equal(sistema._panelesActivos.size, 0);
    manejar(e, 1.5, tecla, hz);
    assert.deepEqual([metal(), juego.stats.dinero], saldo);
    assert.equal(reparaciones.length, 1, 'mantener la tecla no duplica la confirmación');
  });
}

test('al bajarse durante el arreglo se conserva el hueco de la puerta hasta el cierre', async t => {
  const e = await taller(t), { carro, sistema, juego } = e;
  const base = chapa(carro), vecino = auto(t), v = carro.vehicle;
  const sano = posicion(base).slice();
  carro.recibirChoque(frente(carro), 1);
  carro.recibirChoque({ u: v.driverHandle.x, v: -carro.width / 2, a: 0, b: 1, ancho: .61 }, .86);
  manejar(e, 1.4, mantener('KeyE'));
  actualizarCompresion(sistema, .075);
  const parcial = posicion(chapa(carro)).slice();
  assert.ok(sistema.exit());
  const hoja = carro.puerta.pivote.children[0], fija = chapa(carro);
  assert.deepEqual(posicion(fija).subarray(0, parcial.length), parcial);
  assert.equal(hoja.geometry.attributes.position, fija.attributes.position);
  manejar(e, .12);
  const enCurso = posicion(fija).slice(0, parcial.length);
  assert.notDeepEqual(enCurso, parcial);
  assert.notDeepEqual(enCurso, sano);
  manejar(e, .3);
  assert.equal(sistema._panelesActivos.size, 0);
  assert.equal(chapa(carro), fija);
  assert.equal(hoja.parent, carro.puerta.pivote);
  assert.deepEqual(posicion(fija).subarray(0, sano.length), sano);
  assert.equal(raspado(fija), 0);
  completarTransicion(e);
  assert.equal(chapa(carro), base);
  assert.equal(v.trimMesh.geometry, vecino.vehicle.trimMesh.geometry);
  assert.deepEqual(posicion(chapa(vecino)), sano);
  assert.equal(juego.inventory.count('chatarra'), 1);
});

test('la hoja, el marco y las esquinas cortadas siguen cada cuadro del choque sin saltar al cerrar', t => {
  for (const modelo of ['hatchPopular', 'sedanNoventero']) for (const lado of [-1, 1]) {
    const car = auto(t, modelo), v = car.vehicle, reloj = {};
    car.setPlayerDriver(true);
    const punto = lado < 0 ? frente(car) : { u: v.driverHandle.x, v: car.width / 2, a: 0, b: -1, ancho: .91 };
    comprimirPaneles(reloj, car, punto, 15, 1);
    actualizarCompresion(reloj, .015);
    car.setPlayerDriver(false);
    const original = chapa(car), puerta = car.abrirPuerta(lado);
    puerta.mover(.6);
    const hoja = puerta.pivote.children[0].geometry, antes = posicion(hoja).slice();
    actualizarCompresion(reloj, .035);
    assert.notDeepEqual(posicion(hoja), antes);
    assert.deepEqual(posicion(hoja).subarray(0, posicion(original).length), posicion(original));
    actualizarCompresion(reloj, .65);
    const terminada = posicion(hoja).slice(), pintura = hoja.attributes.roce.array.slice();
    car.cerrarPuerta();
    assert.equal(chapa(car), original);
    assert.deepEqual(terminada.subarray(0, posicion(original).length), posicion(original));
    // Recortar de nuevo a partir del panel ya asentado debe dar las mismas esquinas.
    const otra = car.abrirPuerta(lado).pivote.children[0].geometry;
    assert.ok(terminada.every((x, i) => Math.abs(posicion(otra)[i] - x) < 1e-6));
    assert.ok(pintura.every((x, i) => Math.abs(otra.attributes.roce.array[i] - x) <= 1));
    car.cerrarPuerta();
    car.setPlayerDriver(true);
    assert.ok(car.danos?.ultimo);
    assert.equal(chapa(car), original);
    assert.ok(car.reparar());
  }
});

test('la dirección y la aguja de cabina siguen libres al arrancar antes de que termine el arreglo', t => {
  for (const modelo of ['sedanNoventero', 'hatchPopular']) {
    const car = auto(t, modelo), sano = auto(t, modelo), reloj = { _panelesActivos: new Set() };
    for (const c of [car, sano]) c.setPlayerDriver(true);
    const { start, end } = getCarGeometry(modelo).batches.trim.wheel;
    const aro = c => posicion(c.vehicle.trimMesh.geometry).slice(start * 3, (end + 4) * 3);
    const molde = sano.vehicle.trimMesh.geometry;
    car.recibirChoque(frente(car), .94);
    car.vehicle.girarVolante(.31, 5);
    const azar = Math.random;
    try {
      Math.random = () => { throw new Error('azar de la ciudad'); };
      assert.ok(car.reparar(reloj._panelesActivos));
      for (const [angulo, rapidez] of [[.31, 5], [-.22, 8], [-.22, 11]]) {
        for (const c of [car, sano]) c.vehicle.girarVolante(angulo, rapidez);
        actualizarCompresion(reloj, .14);
        assert.deepEqual(aro(car), aro(sano));
      }
    } finally { Math.random = azar; }
    assert.equal(reloj._panelesActivos.size, 0);
    car.vehicle.girarVolante(0);
    assert.equal(car.vehicle.trimMesh.geometry, molde);
  }
});

test('un choque posterior al pago solo deja su propia marca y no se vuelve a cobrar', async t => {
  const e = await taller(t), { carro, juego, sistema } = e;
  const control = auto(t);
  carro.recibirChoque(frente(carro), 1);
  const tecla = mantener('KeyE');
  manejar(e, 1.5, tecla);
  assert.ok(carro.vehicle.reparando);
  const punto = { u: -carro.length / 2, v: .1, a: 1, b: 0, ancho: .45 };
  comprimirPaneles(sistema, carro, punto, 14, .7);
  control.recibirChoque(punto, .7);
  control.update(.7);
  manejar(e, 1.6, tecla);
  assert.deepEqual(carro.danos, control.danos);
  assert.deepEqual(posicion(chapa(carro)), posicion(chapa(control)));
  assert.equal(fisura(carro), undefined);
  assert.equal(sistema._panelesActivos.size, 0);
  assert.equal(juego.inventory.count('chatarra'), 1);
});

test('pagar en pleno choque, reiniciar y descargar mantienen separados los paneles de cada partida', t => {
  const simular = () => {
    const carro = auto(t), e = escenario(t, { carro, opciones: { fisica: false } });
    const base = chapa(carro);
    comprimirPaneles(e.sistema, carro, frente(carro), 15, 1);
    actualizarCompresion(e.sistema, .015);
    const antes = posicion(chapa(carro)).slice();
    assert.ok(carro.reparar(e.sistema._panelesActivos));
    assert.deepEqual(posicion(chapa(carro)), antes);
    return { ...e, antes, base };
  };
  const a = simular(), b = simular(), c = simular();
  a.sistema.reset();
  b.carro.dispose();
  assert.equal(chapa(a.carro), a.base);
  for (const e of [a, b]) assert.equal(e.sistema._panelesActivos.size, 0);
  assert.deepEqual(posicion(chapa(c.carro)), c.antes);
  actualizarCompresion(c.sistema, .21);
  assert.ok(posicion(c.base).every((x, i) => Math.abs(posicion(chapa(c.carro))[i] - .5 * (x + c.antes[i])) < 1e-6));
  actualizarCompresion(c.sistema, Infinity);
  assert.equal(chapa(c.carro), c.base);
});

test('el movimiento reducido conserva el pago completo y devuelve las piezas de inmediato', async t => {
  const e = await taller(t), { carro, juego, sistema } = e;
  const anterior = globalThis.matchMedia, consulta = { matches: true };
  globalThis.matchMedia = () => consulta;
  t.after(() => {
    consulta.matches = false;
    if (anterior) globalThis.matchMedia = anterior;
    else delete globalThis.matchMedia;
  });
  const base = chapa(carro);
  carro.recibirChoque(frente(carro), 1);
  manejar(e, 1.4, mantener('KeyQ'));
  assert.equal(chapa(carro), base);
  assert.equal(fisura(carro), undefined);
  assert.equal(juego.stats.dinero, 600);
  assert.equal(juego.inventory.count('chatarra'), 2);
  assert.ok(!sistema._panelesActivos?.size);
});
